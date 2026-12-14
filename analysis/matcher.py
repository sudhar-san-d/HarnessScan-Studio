"""Graph-based harness matching using VF2 isomorphism and WL+LAP fallback."""

from __future__ import annotations

from collections import defaultdict
from typing import Dict, List, Optional, Tuple

import networkx as nx
from networkx.algorithms.isomorphism import GraphMatcher
import numpy as np
from scipy.optimize import linear_sum_assignment

from contracts.models import (
    ConnectorSpec,
    HarnessSpec,
    MatchResult,
    MatchStatus,
    NetInfo,
    NetMatchEntry,
    NetlistResult,
    PinMappingEntry,
)


def _derive_nets_from_harness(harness: HarnessSpec) -> List[NetInfo]:
    """Derive connected-component nets from a HarnessSpec when no NetlistResult is given."""
    adj: Dict[int, set[int]] = defaultdict(set)
    pin_circuits: Dict[int, str] = {}

    for wire in harness.wires:
        adj[wire.from_pin].add(wire.to_pin)
        adj[wire.to_pin].add(wire.from_pin)
        if not wire.is_redundant:
            pin_circuits.setdefault(wire.from_pin, wire.circuit_name)
            pin_circuits.setdefault(wire.to_pin, wire.circuit_name)

    splice_pin_sets = [set(group) for group in harness.splices if len(group) >= 2]
    for group in harness.splices:
        for i in range(len(group) - 1):
            a, b = group[i], group[i + 1]
            adj[a].add(b)
            adj[b].add(a)

    visited: set[int] = set()
    nets: List[NetInfo] = []
    for pin in sorted(adj.keys()):
        if pin in visited:
            continue
        comp: List[int] = []
        stack = [pin]
        visited.add(pin)
        while stack:
            curr = stack.pop()
            comp.append(curr)
            for nxt in adj[curr]:
                if nxt not in visited:
                    visited.add(nxt)
                    stack.append(nxt)
        comp.sort()
        comp_set = set(comp)
        is_explicit_splice = any(sg.issubset(comp_set) for sg in splice_pin_sets)
        circuit_name = next((pin_circuits[p] for p in comp if p in pin_circuits), "")
        nets.append(
            NetInfo(
                id=f"NET_{len(nets) + 1}",
                pins=comp,
                is_splice=is_explicit_splice or (len(comp) >= 3 and not harness.splices),
                circuit_name=circuit_name,
            )
        )
    return nets


def _pin_to_connector_map(harness: HarnessSpec) -> Dict[int, ConnectorSpec]:
    mapping: Dict[int, ConnectorSpec] = {}
    for conn in harness.connectors:
        for pin in conn.pins:
            mapping[pin] = conn
    return mapping


def _build_bipartite_graph(
    harness: HarnessSpec, nets: List[NetInfo]
) -> nx.Graph:
    """Build bipartite graph between connector nodes and net nodes."""
    graph = nx.Graph()
    pin_conn = _pin_to_connector_map(harness)

    for conn in harness.connectors:
        graph.add_node(
            ("C", conn.id),
            node_type="connector",
            cavity_count=conn.cavity_count,
            net_size=0,
            is_splice=False,
        )

    for net in nets:
        graph.add_node(
            ("N", net.id),
            node_type="net",
            cavity_count=0,
            net_size=len(net.pins),
            is_splice=net.is_splice,
        )
        for pin in net.pins:
            conn = pin_conn.get(pin)
            if conn is not None:
                graph.add_edge(("C", conn.id), ("N", net.id))

    return graph


def _node_match(attrs_a: dict, attrs_b: dict) -> bool:
    if attrs_a.get("node_type") != attrs_b.get("node_type"):
        return False
    if attrs_a.get("node_type") == "connector":
        return attrs_a.get("cavity_count") == attrs_b.get("cavity_count")
    return (
        attrs_a.get("net_size") == attrs_b.get("net_size")
        and attrs_a.get("is_splice") == attrs_b.get("is_splice")
    )


def _circuit_gauge_map(harness: HarnessSpec) -> Dict[str, float]:
    gauges: Dict[str, float] = {}
    for wire in harness.wires:
        if wire.is_redundant:
            continue
        gauges[wire.circuit_name] = max(gauges.get(wire.circuit_name, 0.0), wire.gauge_mm2)
    return gauges


def _has_heavier_gauges(
    ref: HarnessSpec,
    target: HarnessSpec,
    matched_net_pairs: List[Tuple[NetInfo, NetInfo]],
) -> bool:
    ref_gauges = _circuit_gauge_map(ref)
    target_gauges = _circuit_gauge_map(target)
    for r_net, t_net in matched_net_pairs:
        r_g = ref_gauges.get(r_net.circuit_name, 0.0)
        t_g = target_gauges.get(t_net.circuit_name, 0.0)
        if r_g > 0.0 and t_g > r_g:
            return True
    return max((w.gauge_mm2 for w in target.wires), default=0.0) > max(
        (w.gauge_mm2 for w in ref.wires), default=0.0
    )


def _wl_signature(
    net: NetInfo, pin_conn: Dict[int, ConnectorSpec]
) -> Tuple[int, int, Tuple[int, ...]]:
    """Weisfeiler-Lehman-style neighbourhood signature for a net node."""
    conn_cavities = sorted(
        pin_conn[p].cavity_count for p in net.pins if p in pin_conn
    )
    return (len(net.pins), 1 if net.is_splice else 0, tuple(conn_cavities))


def _signature_cost(
    sig_r: Tuple[int, int, Tuple[int, ...]],
    sig_t: Tuple[int, int, Tuple[int, ...]],
    r_net: NetInfo,
    t_net: NetInfo,
) -> float:
    deg_r, splice_r, cav_r = sig_r
    deg_t, splice_t, cav_t = sig_t
    cost = abs(deg_r - deg_t) * 2.0 + abs(splice_r - splice_t) * 1.5

    all_cavs = set(cav_r) | set(cav_t)
    for c in all_cavs:
        cost += abs(cav_r.count(c) - cav_t.count(c)) * 1.0

    if r_net.circuit_name and t_net.circuit_name:
        if r_net.circuit_name == t_net.circuit_name:
            cost -= 0.25
    return cost


def _build_pin_mapping_from_nets(
    ref: HarnessSpec,
    target: HarnessSpec,
    matched_pairs: List[Tuple[NetInfo, NetInfo]],
    conn_map: Optional[Dict[str, str]] = None,
) -> List[PinMappingEntry]:
    ref_pin_conn = _pin_to_connector_map(ref)
    target_pin_conn = _pin_to_connector_map(target)
    entries: List[PinMappingEntry] = []
    used_target_pins: set[int] = set()

    for r_net, t_net in matched_pairs:
        t_pins_by_conn: Dict[str, List[int]] = defaultdict(list)
        for tp in t_net.pins:
            tc = target_pin_conn.get(tp)
            if tc is not None:
                t_pins_by_conn[tc.id].append(tp)

        for rp in r_net.pins:
            rc = ref_pin_conn.get(rp)
            matched_tp: Optional[int] = None
            if rc is not None:
                target_cid = conn_map.get(rc.id, rc.id) if conn_map else rc.id
                candidates = [
                    p for p in t_pins_by_conn.get(target_cid, []) if p not in used_target_pins
                ]
                if candidates:
                    matched_tp = candidates[0]
            if matched_tp is None:
                remaining = [p for p in t_net.pins if p not in used_target_pins]
                if remaining:
                    matched_tp = remaining[0]
            if matched_tp is not None:
                used_target_pins.add(matched_tp)
                entries.append(
                    PinMappingEntry(
                        ref_pin=rp,
                        ref_label=ref.pin_labels.get(rp, str(rp)),
                        target_pin=matched_tp,
                        target_label=target.pin_labels.get(matched_tp, str(matched_tp)),
                        net_name=r_net.circuit_name or r_net.id,
                    )
                )

    entries.sort(key=lambda e: e.ref_pin)
    return entries


def match_harnesses(
    ref: HarnessSpec,
    target: HarnessSpec,
    ref_netlist: NetlistResult | None = None,
    target_netlist: NetlistResult | None = None,
) -> MatchResult:
    """Match a target harness against a reference harness via VF2 or WL+LAP."""
    ref_nets = list(ref_netlist.nets) if ref_netlist is not None else _derive_nets_from_harness(ref)
    target_nets = (
        list(target_netlist.nets)
        if target_netlist is not None
        else _derive_nets_from_harness(target)
    )

    extra_wires_count = max(0, len(target.wires) - len(ref.wires))
    redundant_count = sum(1 for w in target.wires if w.is_redundant)
    if redundant_count > extra_wires_count:
        extra_wires_count = redundant_count

    g_ref = _build_bipartite_graph(ref, ref_nets)
    g_target = _build_bipartite_graph(target, target_nets)

    gm = GraphMatcher(g_ref, g_target, node_match=_node_match)
    if gm.is_isomorphic():
        mapping = gm.mapping
        ref_net_by_id = {n.id: n for n in ref_nets}
        target_net_by_id = {n.id: n for n in target_nets}
        conn_map = {
            node[1]: mapped[1]
            for node, mapped in mapping.items()
            if node[0] == "C" and mapped[0] == "C"
        }
        matched_pairs: List[Tuple[NetInfo, NetInfo]] = []
        for node, mapped in mapping.items():
            if node[0] == "N" and mapped[0] == "N":
                matched_pairs.append((ref_net_by_id[node[1]], target_net_by_id[mapped[1]]))

        heavier_gauges = _has_heavier_gauges(ref, target, matched_pairs)
        if extra_wires_count == 0 and not heavier_gauges:
            net_matches = [
                NetMatchEntry(
                    ref_net_id=r_net.id,
                    target_net_id=t_net.id,
                    status=MatchStatus.MATCHED,
                    confidence=1.0,
                    note="Exact VF2 graph isomorphism",
                )
                for r_net, t_net in matched_pairs
            ]
            pin_mapping = _build_pin_mapping_from_nets(
                ref, target, matched_pairs, conn_map=conn_map
            )
            return MatchResult(
                ref_harness_id=ref.id,
                target_harness_id=target.id,
                overall_status=MatchStatus.MATCHED,
                is_isomorphic=True,
                method="VF2",
                net_matches=net_matches,
                pin_mapping=pin_mapping,
                extra_wires_count=0,
                is_simulated=ref.is_simulated or target.is_simulated,
            )

    ref_pin_conn = _pin_to_connector_map(ref)
    target_pin_conn = _pin_to_connector_map(target)

    ref_sigs = [_wl_signature(n, ref_pin_conn) for n in ref_nets]
    target_sigs = [_wl_signature(n, target_pin_conn) for n in target_nets]

    n_ref = len(ref_nets)
    n_target = len(target_nets)
    net_matches: List[NetMatchEntry] = []
    matched_pairs = []
    matched_ref_indices: set[int] = set()
    matched_target_indices: set[int] = set()

    if n_ref > 0 and n_target > 0:
        cost_matrix = np.zeros((n_ref, n_target), dtype=float)
        for i, r_net in enumerate(ref_nets):
            for j, t_net in enumerate(target_nets):
                cost_matrix[i, j] = _signature_cost(
                    ref_sigs[i], target_sigs[j], r_net, t_net
                )

        row_ind, col_ind = linear_sum_assignment(cost_matrix)
        ref_gauges = _circuit_gauge_map(ref)
        target_gauges = _circuit_gauge_map(target)
        redundant_circuits = {w.circuit_name for w in target.wires if w.is_redundant}

        for r_idx, t_idx in zip(row_ind, col_ind):
            r_net = ref_nets[r_idx]
            t_net = target_nets[t_idx]
            raw_cost = cost_matrix[r_idx, t_idx]
            if len(r_net.pins) != len(t_net.pins) and raw_cost >= 4.0:
                continue

            matched_ref_indices.add(r_idx)
            matched_target_indices.add(t_idx)
            matched_pairs.append((r_net, t_net))

            r_g = ref_gauges.get(r_net.circuit_name, 0.0)
            t_g = target_gauges.get(t_net.circuit_name, 0.0)
            has_extra_on_net = (
                (r_g > 0.0 and t_g > r_g)
                or r_net.is_splice != t_net.is_splice
                or f"{r_net.circuit_name}_REDUNDANT" in redundant_circuits
                or r_net.circuit_name in redundant_circuits
                or len(t_net.pins) > len(r_net.pins)
            )
            status = (
                MatchStatus.MATCHED_WITH_EXTRAS
                if has_extra_on_net
                else MatchStatus.MATCHED
            )
            confidence = max(0.0, min(1.0, 1.0 - max(0.0, raw_cost) / 6.0))
            note = (
                "Matched with structural/gauge extras"
                if status == MatchStatus.MATCHED_WITH_EXTRAS
                else "Matched via WL+LAP"
            )
            net_matches.append(
                NetMatchEntry(
                    ref_net_id=r_net.id,
                    target_net_id=t_net.id,
                    status=status,
                    confidence=round(confidence, 3),
                    note=note,
                )
            )

    for i, r_net in enumerate(ref_nets):
        if i not in matched_ref_indices:
            net_matches.append(
                NetMatchEntry(
                    ref_net_id=r_net.id,
                    target_net_id=None,
                    status=MatchStatus.MISSING,
                    confidence=0.0,
                    note="Reference net missing in target",
                )
            )

    for j, t_net in enumerate(target_nets):
        if j not in matched_target_indices:
            net_matches.append(
                NetMatchEntry(
                    ref_net_id=None,
                    target_net_id=t_net.id,
                    status=MatchStatus.EXTRA,
                    confidence=0.0,
                    note="Extra net in target",
                )
            )

    pin_mapping = _build_pin_mapping_from_nets(ref, target, matched_pairs)
    heavier_gauges = _has_heavier_gauges(ref, target, matched_pairs)

    has_missing = any(m.status == MatchStatus.MISSING for m in net_matches)
    has_extras = (
        extra_wires_count > 0
        or heavier_gauges
        or any(
            m.status in (MatchStatus.EXTRA, MatchStatus.MATCHED_WITH_EXTRAS)
            for m in net_matches
        )
    )

    if has_missing:
        overall_status = MatchStatus.MISSING
    elif has_extras:
        overall_status = MatchStatus.MATCHED_WITH_EXTRAS
    else:
        overall_status = MatchStatus.MATCHED

    return MatchResult(
        ref_harness_id=ref.id,
        target_harness_id=target.id,
        overall_status=overall_status,
        is_isomorphic=False,
        method="WL+LAP",
        net_matches=net_matches,
        pin_mapping=pin_mapping,
        extra_wires_count=extra_wires_count,
        is_simulated=ref.is_simulated or target.is_simulated,
    )
