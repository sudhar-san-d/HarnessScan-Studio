from __future__ import annotations

import math
from collections.abc import Iterator

import numpy as np

from contracts.models import (
    FaultConfig,
    HarnessSpec,
    NetlistResult,
    ScanPairEvent,
    WireSpec,
)
from sim.netlist import NUM_PINS, build_netlist

RHO_COPPER_OHM_MM2_PER_M = 0.0172
TEST_CURRENT_A = 0.100  # 100 mA constant-current source
ADC_MAX = 4095  # 12-bit ADC (0..4095)
ADC_PER_OHM = 200.0  # 0.5 mV/LSB at 100 mA (2.048 V full-scale)
CONNECTED_THRESH_OHM = 2.5

_CONTACT_RES_MIN = 0.005
_CONTACT_RES_MAX = 0.020
_SPLICE_RES_MIN = 0.010
_SPLICE_RES_MAX = 0.025
_MUX_RES_MIN = 0.060
_MUX_RES_MAX = 0.110
_SUSPECT_ADD_MIN = 3.0
_SUSPECT_ADD_MAX = 7.5


def _wire_resistance_ohm(wire: WireSpec) -> float:
    """Compute DC resistance of a copper wire segment: R = rho * L(m) / A(mm2)."""
    return RHO_COPPER_OHM_MM2_PER_M * (wire.length_mm / 1000.0) / wire.gauge_mm2


def apply_faults(harness: HarnessSpec, faults: FaultConfig) -> HarnessSpec:
    """Return a modified copy of harness with the requested faults injected."""
    open_ids = set(faults.open_wire_ids)
    wires = [
        wire.model_copy() for wire in harness.wires if wire.id not in open_ids
    ]
    splices = [list(group) for group in harness.splices]

    # Swap pin pairs across wires and splices (connector cavities remain fixed on fixture).
    for pair in faults.swap_pin_pairs:
        if len(pair) != 2:
            continue
        p1, p2 = pair[0], pair[1]
        for wire in wires:
            if wire.from_pin == p1:
                wire.from_pin = p2
            elif wire.from_pin == p2:
                wire.from_pin = p1
            if wire.to_pin == p1:
                wire.to_pin = p2
            elif wire.to_pin == p2:
                wire.to_pin = p1
        splices = [
            [p2 if p == p1 else (p1 if p == p2 else p) for p in group]
            for group in splices
        ]

    # Inject pin-to-pin shorts as low-resistance fault wires.
    for idx, pair in enumerate(faults.short_pin_pairs):
        if len(pair) != 2:
            continue
        p1, p2 = pair[0], pair[1]
        wires.append(
            WireSpec(
                id=f"FAULT_SHORT_{idx}_{p1}_{p2}",
                from_pin=p1,
                to_pin=p2,
                color="Red",
                color_hex="#EF4444",
                gauge_mm2=1.5,
                length_mm=50.0,
                circuit_name="FAULT_SHORT",
                current_a=1.0,
                is_redundant=False,
            )
        )

    # Inject extra splice pin groups by star-connecting them and recording the splice.
    for idx, group in enumerate(faults.extra_splice_pins):
        if len(group) < 2:
            continue
        anchor = group[0]
        for target in group[1:]:
            wires.append(
                WireSpec(
                    id=f"FAULT_SPLICE_{idx}_{anchor}_{target}",
                    from_pin=anchor,
                    to_pin=target,
                    color="Purple",
                    color_hex="#A855F7",
                    gauge_mm2=1.5,
                    length_mm=80.0,
                    circuit_name="FAULT_EXTRA_SPLICE",
                    current_a=1.0,
                    is_redundant=False,
                )
            )
        splices.append(list(group))

    return HarnessSpec(
        id=harness.id,
        name=harness.name,
        description=harness.description,
        connectors=[c.model_copy() for c in harness.connectors],
        wires=wires,
        splices=splices,
        pin_labels=dict(harness.pin_labels),
        is_simulated=harness.is_simulated,
    )


def _compute_resistance_graph(
    harness: HarnessSpec,
    suspect_wire_ids: set[str],
    rng: np.random.Generator,
) -> tuple[list[list[float]], list[list[int]], list[list[bool]]]:
    """Compute 16x16 shortest-path wire resistances, hop counts, and suspect flags."""
    conductance: list[list[float]] = [[0.0] * NUM_PINS for _ in range(NUM_PINS)]
    edge_suspect: list[list[bool]] = [[False] * NUM_PINS for _ in range(NUM_PINS)]

    for wire in harness.wires:
        u, v = wire.from_pin, wire.to_pin
        if u == v or not (0 <= u < NUM_PINS and 0 <= v < NUM_PINS):
            continue
        r_wire = _wire_resistance_ohm(wire)
        if wire.id in suspect_wire_ids:
            r_wire += float(rng.uniform(_SUSPECT_ADD_MIN, _SUSPECT_ADD_MAX))
            edge_suspect[u][v] = True
            edge_suspect[v][u] = True
        g = 1.0 / max(r_wire, 1e-6)
        conductance[u][v] += g
        conductance[v][u] += g

    dist: list[list[float]] = [[math.inf] * NUM_PINS for _ in range(NUM_PINS)]
    hops: list[list[int]] = [[0] * NUM_PINS for _ in range(NUM_PINS)]
    path_suspect: list[list[bool]] = [[False] * NUM_PINS for _ in range(NUM_PINS)]

    for i in range(NUM_PINS):
        dist[i][i] = 0.0
        for j in range(NUM_PINS):
            if i != j and conductance[i][j] > 0.0:
                dist[i][j] = 1.0 / conductance[i][j]
                hops[i][j] = 1
                path_suspect[i][j] = edge_suspect[i][j]

    for k in range(NUM_PINS):
        for i in range(NUM_PINS):
            if math.isinf(dist[i][k]):
                continue
            for j in range(NUM_PINS):
                alt = dist[i][k] + dist[k][j]
                if alt < dist[i][j]:
                    dist[i][j] = alt
                    hops[i][j] = hops[i][k] + hops[k][j]
                    path_suspect[i][j] = path_suspect[i][k] or path_suspect[k][j]

    return dist, hops, path_suspect


def iter_scan_pairs(
    harness: HarnessSpec,
    seed: int = 42,
    suspect_wire_ids: list[str] | None = None,
) -> Iterator[ScanPairEvent]:
    """Yield all 120 upper-triangle pair measurements (i < j) from the 16-point simulator."""
    rng = np.random.default_rng(seed)
    suspect_set = set(suspect_wire_ids) if suspect_wire_ids else set()
    dist, hops, path_suspect = _compute_resistance_graph(harness, suspect_set, rng)

    splice_pins: set[int] = set()
    for group in harness.splices:
        splice_pins.update(group)

    pair_idx = 0
    for i in range(NUM_PINS):
        for j in range(i + 1, NUM_PINS):
            t_virtual = round(pair_idx * 1.5, 2)
            pair_idx += 1

            base_r = dist[i][j]
            if math.isinf(base_r):
                r_meas = float(rng.uniform(1200.0, 5000.0))
                adc = int(rng.integers(4040, ADC_MAX + 1))
                yield ScanPairEvent(
                    i=i,
                    j=j,
                    adc=adc,
                    resistance_ohm=round(r_meas, 2),
                    connected=False,
                    suspect=False,
                    t_virtual=t_virtual,
                )
                continue

            is_suspect = path_suspect[i][j]
            contact_r = float(
                rng.uniform(_CONTACT_RES_MIN, _CONTACT_RES_MAX)
                + rng.uniform(_CONTACT_RES_MIN, _CONTACT_RES_MAX)
            )
            mux_r = float(rng.uniform(_MUX_RES_MIN, _MUX_RES_MAX))
            splice_r = (
                float(rng.uniform(_SPLICE_RES_MIN, _SPLICE_RES_MAX))
                if (hops[i][j] > 1 or i in splice_pins or j in splice_pins)
                else 0.0
            )
            noise_sigma = 0.04 if is_suspect else 0.002
            r_meas = max(
                0.01,
                base_r + contact_r + mux_r + splice_r + float(rng.normal(0.0, noise_sigma)),
            )

            adc_raw = r_meas * ADC_PER_OHM + float(rng.normal(0.0, 1.5))
            if is_suspect:
                adc = int(np.clip(round(adc_raw), 600, 1600))
            else:
                adc = int(np.clip(round(adc_raw), 15, 250))

            yield ScanPairEvent(
                i=i,
                j=j,
                adc=adc,
                resistance_ohm=round(r_meas, 4),
                connected=True,
                suspect=is_suspect,
                t_virtual=t_virtual,
            )


def scan_harness(
    harness: HarnessSpec,
    faults: FaultConfig | None = None,
    seed: int = 42,
    suspect_wire_ids: list[str] | None = None,
) -> NetlistResult:
    """Simulate a full 16-point scan of a harness and reconstruct its netlist."""
    effective_harness = apply_faults(harness, faults) if faults is not None else harness

    adc_matrix: list[list[int]] = [[0] * NUM_PINS for _ in range(NUM_PINS)]
    res_matrix: list[list[float]] = [[0.0] * NUM_PINS for _ in range(NUM_PINS)]
    suspect_pairs: list[list[int]] = []
    last_t_virtual = 0.0

    for event in iter_scan_pairs(
        effective_harness, seed=seed, suspect_wire_ids=suspect_wire_ids
    ):
        adc_matrix[event.i][event.j] = event.adc
        adc_matrix[event.j][event.i] = event.adc
        res_matrix[event.i][event.j] = event.resistance_ohm
        res_matrix[event.j][event.i] = event.resistance_ohm
        if event.suspect:
            suspect_pairs.append([event.i, event.j])
        last_t_virtual = event.t_virtual

    pin_to_circuit: dict[int, str] = {}
    for wire in effective_harness.wires:
        pin_to_circuit.setdefault(wire.from_pin, wire.circuit_name)
        pin_to_circuit.setdefault(wire.to_pin, wire.circuit_name)

    return build_netlist(
        harness_id=effective_harness.id,
        adc_matrix=adc_matrix,
        res_matrix=res_matrix,
        suspect_pairs=suspect_pairs,
        scan_duration_ms=last_t_virtual + 1.5,
        seed=seed,
        connected_thresh_ohm=CONNECTED_THRESH_OHM,
        pin_to_circuit=pin_to_circuit,
    )
