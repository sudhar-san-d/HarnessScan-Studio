"""Fault classification comparing target netlist against reference netlist."""

from __future__ import annotations

from collections import defaultdict
from typing import Dict, List, Set, Tuple

import numpy as np
from scipy.optimize import linear_sum_assignment

from contracts.models import (
    FaultItem,
    FaultReport,
    FaultType,
    HarnessSpec,
    NetInfo,
    NetlistResult,
)


def _format_pins(pins: List[int], harness: HarnessSpec) -> str:
    return ", ".join(harness.pin_labels.get(p, str(p)) for p in pins)


def classify_faults(
    ref_netlist: NetlistResult,
    target_netlist: NetlistResult,
    ref_harness: HarnessSpec,
    target_harness: HarnessSpec,
) -> FaultReport:
    """Classify OPEN, SHORT, SWAP, and EXTRA_SPLICE faults between ref and target netlists."""
    faults: List[FaultItem] = []

    ref_pin_to_net: Dict[int, NetInfo] = {}
    for net in ref_netlist.nets:
        for pin in net.pins:
            ref_pin_to_net[pin] = net

    target_pin_to_net: Dict[int, NetInfo] = {}
    for net in target_netlist.nets:
        for pin in net.pins:
            target_pin_to_net[pin] = net

    # 1. Detect SWAP: find 1-to-1 net pairing by maximum pin overlap,
    #    then find pins that exchanged nets between two ref_nets.
    ref_best_target: Dict[str, str] = {}
    target_best_ref: Dict[str, str] = {}
    if ref_netlist.nets and target_netlist.nets:
        n_r = len(ref_netlist.nets)
        n_t = len(target_netlist.nets)
        overlap_matrix = np.zeros((n_r, n_t), dtype=float)
        for i, r_net in enumerate(ref_netlist.nets):
            r_pins = set(r_net.pins)
            for j, t_net in enumerate(target_netlist.nets):
                overlap_matrix[i, j] = -len(r_pins & set(t_net.pins))
        row_ind, col_ind = linear_sum_assignment(overlap_matrix)
        for i, j in zip(row_ind, col_ind):
            if overlap_matrix[i, j] < 0:
                r_id = ref_netlist.nets[i].id
                t_id = target_netlist.nets[j].id
                ref_best_target[r_id] = t_id
                target_best_ref[t_id] = r_id

    swapped_pins: Set[int] = set()
    misplaced: Dict[Tuple[str, str], List[int]] = defaultdict(list)
    for r_net in ref_netlist.nets:
        expected_t_id = ref_best_target.get(r_net.id)
        for p in r_net.pins:
            t_net = target_pin_to_net.get(p)
            if t_net is None:
                continue
            if expected_t_id is not None and t_net.id != expected_t_id:
                other_r_id = target_best_ref.get(t_net.id)
                if other_r_id is not None and other_r_id != r_net.id:
                    misplaced[(r_net.id, other_r_id)].append(p)

    seen_swap_pairs: Set[Tuple[int, int]] = set()
    for (r_a, r_b), pins_a_to_b in misplaced.items():
        pins_b_to_a = misplaced.get((r_b, r_a), [])
        for pa, pb in zip(sorted(pins_a_to_b), sorted(pins_b_to_a)):
            pair = (min(pa, pb), max(pa, pb))
            if pair in seen_swap_pairs:
                continue
            seen_swap_pairs.add(pair)
            swapped_pins.update(pair)
            faults.append(
                FaultItem(
                    fault_type=FaultType.SWAP,
                    description=(
                        f"Pins {ref_harness.pin_labels.get(pair[0], pair[0])} and "
                        f"{ref_harness.pin_labels.get(pair[1], pair[1])} are swapped between nets"
                    ),
                    pins=list(pair),
                    net_id=r_a,
                )
            )

    merged_ref_nets: Set[str] = set()
    for t_net in target_netlist.nets:
        contributing_refs: Set[str] = set()
        new_pins: List[int] = []
        for p in t_net.pins:
            if p in swapped_pins:
                continue
            r_net = ref_pin_to_net.get(p)
            if r_net is not None:
                contributing_refs.add(r_net.id)
            else:
                new_pins.append(p)

        if len(contributing_refs) >= 2:
            merged_ref_nets.update(contributing_refs)
            faults.append(
                FaultItem(
                    fault_type=FaultType.SHORT,
                    description=(
                        f"Short circuit merging reference nets {sorted(contributing_refs)} "
                        f"on pins [{_format_pins(t_net.pins, target_harness)}]"
                    ),
                    pins=list(t_net.pins),
                    net_id=t_net.id,
                )
            )
            if len(t_net.pins) >= 3 and len(target_harness.splices) > len(ref_harness.splices):
                faults.append(
                    FaultItem(
                        fault_type=FaultType.EXTRA_SPLICE,
                        description=(
                            f"Extra splice detected on {t_net.id} "
                            f"(pins [{_format_pins(t_net.pins, target_harness)}])"
                        ),
                        pins=list(t_net.pins),
                        net_id=t_net.id,
                    )
                )
        elif len(t_net.pins) >= 3:
            if len(contributing_refs) == 1:
                r_id = next(iter(contributing_refs))
                r_net = next(n for n in ref_netlist.nets if n.id == r_id)
                if len(t_net.pins) > len(r_net.pins) or new_pins:
                    faults.append(
                        FaultItem(
                            fault_type=FaultType.EXTRA_SPLICE,
                            description=(
                                f"Extra splice detected on {t_net.id} "
                                f"(pins [{_format_pins(t_net.pins, target_harness)}])"
                            ),
                            pins=list(t_net.pins),
                            net_id=t_net.id,
                        )
                    )
            elif len(contributing_refs) == 0:
                faults.append(
                    FaultItem(
                        fault_type=FaultType.EXTRA_SPLICE,
                        description=(
                            f"New unexpected 3+ pin splice {t_net.id} "
                            f"(pins [{_format_pins(t_net.pins, target_harness)}])"
                        ),
                        pins=list(t_net.pins),
                        net_id=t_net.id,
                    )
                )

    for r_net in ref_netlist.nets:
        if r_net.id in merged_ref_nets:
            continue
        non_swapped_pins = [p for p in r_net.pins if p not in swapped_pins]
        if len(non_swapped_pins) < 2:
            continue

        target_groups: Set[str] = set()
        missing_pins: List[int] = []
        for p in non_swapped_pins:
            t_net = target_pin_to_net.get(p)
            if t_net is None or len(t_net.pins) < 2:
                missing_pins.append(p)
            else:
                target_groups.add(t_net.id)

        if missing_pins or len(target_groups) > 1:
            faults.append(
                FaultItem(
                    fault_type=FaultType.OPEN,
                    description=(
                        f"Open circuit on {r_net.circuit_name or r_net.id} "
                        f"(pins [{_format_pins(r_net.pins, ref_harness)}])"
                    ),
                    pins=list(r_net.pins),
                    net_id=r_net.id,
                )
            )

    return FaultReport(
        ref_harness_id=ref_harness.id,
        target_harness_id=target_harness.id,
        faults=faults,
        total_faults=len(faults),
        is_simulated=ref_harness.is_simulated or target_harness.is_simulated,
    )
