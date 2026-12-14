"""Benchmark calculations for mass, cost, and complexity."""

from __future__ import annotations

from contracts.models import BenchmarkMetrics, BenchmarkSettings, HarnessSpec

COPPER_DENSITY_G_PER_MM3 = 0.00896


def hand_calc_cost(harness: HarnessSpec, settings: BenchmarkSettings) -> float:
    """Independent plain-arithmetic loop for cross-checking total cost."""
    total_mass = 0.0
    for wire in harness.wires:
        wire_mass = wire.gauge_mm2 * wire.length_mm * COPPER_DENSITY_G_PER_MM3
        total_mass = total_mass + wire_mass

    copper_cost = total_mass * settings.copper_price_per_g
    conn_cost = len(harness.connectors) * settings.connector_cost_rs
    splice_cost = len(harness.splices) * settings.splice_cost_rs
    term_cost = len(harness.wires) * settings.wire_termination_cost_rs
    return round(copper_cost + conn_cost + splice_cost + term_cost, 4)


def compute_benchmark(
    harness: HarnessSpec, settings: BenchmarkSettings
) -> BenchmarkMetrics:
    """Compute mass, cost breakdown, hand-calc verification, and complexity score."""
    circuits_count = len({w.circuit_name for w in harness.wires})
    connectors_count = len(harness.connectors)
    splices_count = len(harness.splices)
    wires_count = len(harness.wires)

    copper_mass_g = sum(
        w.gauge_mm2 * w.length_mm * COPPER_DENSITY_G_PER_MM3 for w in harness.wires
    )
    total_length_mm = sum(w.length_mm for w in harness.wires)

    copper_cost_rs = copper_mass_g * settings.copper_price_per_g
    connector_cost_rs = connectors_count * settings.connector_cost_rs
    splice_cost_rs = splices_count * settings.splice_cost_rs
    termination_cost_rs = wires_count * settings.wire_termination_cost_rs
    total_cost_rs = (
        copper_cost_rs + connector_cost_rs + splice_cost_rs + termination_cost_rs
    )

    hand_cost = hand_calc_cost(harness, settings)
    cost_diff_pct = (
        abs(total_cost_rs - hand_cost) / total_cost_rs * 100.0
        if total_cost_rs > 0.0
        else 0.0
    )

    complexity_score = (
        circuits_count * settings.weight_circuits
        + splices_count * settings.weight_splices
        + connectors_count * settings.weight_connectors
    )

    return BenchmarkMetrics(
        harness_id=harness.id,
        circuits_count=circuits_count,
        connectors_count=connectors_count,
        splices_count=splices_count,
        wires_count=wires_count,
        copper_mass_g=round(copper_mass_g, 4),
        total_length_mm=round(total_length_mm, 2),
        copper_cost_rs=round(copper_cost_rs, 4),
        connector_cost_rs=round(connector_cost_rs, 4),
        splice_cost_rs=round(splice_cost_rs, 4),
        termination_cost_rs=round(termination_cost_rs, 4),
        total_cost_rs=round(total_cost_rs, 4),
        hand_calc_cost_rs=hand_cost,
        cost_diff_pct=round(cost_diff_pct, 6),
        complexity_score=round(complexity_score, 4),
        is_simulated=harness.is_simulated,
    )
