"""Optimization suggestion generation and application."""

from __future__ import annotations

from collections import defaultdict
from typing import Dict, List, Tuple

from analysis.benchmark import COPPER_DENSITY_G_PER_MM3, compute_benchmark
from contracts.models import (
    BenchmarkMetrics,
    BenchmarkSettings,
    HarnessSpec,
    SuggestionItem,
    WireSpec,
)

SPLICE_LENGTH_SAVING_FRACTION = 0.25
TARGET_LOW_CURRENT_GAUGE_MM2 = 0.35


def _wire_mass_g(wire: WireSpec) -> float:
    return wire.gauge_mm2 * wire.length_mm * COPPER_DENSITY_G_PER_MM3


def generate_suggestions(
    harness: HarnessSpec, settings: BenchmarkSettings
) -> list[SuggestionItem]:
    """Generate actionable cost/weight optimization suggestions for a harness."""
    suggestions: List[SuggestionItem] = []

    # 1. REMOVE_REDUNDANT: is_redundant=True or duplicate (from_pin, to_pin)
    seen_pin_pairs: set[Tuple[int, int]] = set()
    redundant_wires: List[WireSpec] = []
    for wire in harness.wires:
        pair = (min(wire.from_pin, wire.to_pin), max(wire.from_pin, wire.to_pin))
        if wire.is_redundant or pair in seen_pin_pairs:
            redundant_wires.append(wire)
        else:
            seen_pin_pairs.add(pair)

    for wire in redundant_wires:
        savings_g = _wire_mass_g(wire)
        savings_rs = (
            savings_g * settings.copper_price_per_g
            + settings.wire_termination_cost_rs
        )
        suggestions.append(
            SuggestionItem(
                id=f"SUG_REMOVE_REDUNDANT_{wire.id}",
                rule="REMOVE_REDUNDANT",
                title=f"Remove redundant parallel wire {wire.id} ({wire.circuit_name})",
                description=(
                    f"Wire {wire.id} ({wire.gauge_mm2} mm2, {wire.length_mm:.0f} mm) "
                    f"duplicates an existing path between pins {wire.from_pin} and {wire.to_pin}."
                ),
                affected_wire_ids=[wire.id],
                savings_g=round(savings_g, 4),
                savings_rs=round(savings_rs, 4),
            )
        )

    # 2. SHARE_SPLICE: separate non-redundant wires on same circuit_name without splice
    splice_sets = [set(group) for group in harness.splices]
    wires_by_circuit: Dict[str, List[WireSpec]] = defaultdict(list)
    for wire in harness.wires:
        if not wire.is_redundant:
            wires_by_circuit[wire.circuit_name].append(wire)

    for circuit_name, c_wires in wires_by_circuit.items():
        if len(c_wires) < 2:
            continue
        circuit_pins = {p for w in c_wires for p in (w.from_pin, w.to_pin)}
        already_spliced = any(circuit_pins.issubset(s) for s in splice_sets)
        if already_spliced:
            continue

        total_mass_g = sum(_wire_mass_g(w) for w in c_wires)
        savings_g = total_mass_g * SPLICE_LENGTH_SAVING_FRACTION
        savings_rs = (
            savings_g * settings.copper_price_per_g - settings.splice_cost_rs
        )
        suggestions.append(
            SuggestionItem(
                id=f"SUG_SHARE_SPLICE_{circuit_name}",
                rule="SHARE_SPLICE",
                title=f"Share an inline splice for {circuit_name}",
                description=(
                    f"Circuit {circuit_name} uses {len(c_wires)} separate home-run wires "
                    f"({', '.join(w.id for w in c_wires)}). Sharing a splice trims trunk length "
                    f"by ~{int(SPLICE_LENGTH_SAVING_FRACTION * 100)}%."
                ),
                affected_wire_ids=[w.id for w in c_wires],
                savings_g=round(savings_g, 4),
                savings_rs=round(savings_rs, 4),
            )
        )

    # 3. REDUCE_GAUGE: current_a <= 1.0 and gauge_mm2 > 0.35
    for wire in harness.wires:
        if wire.is_redundant:
            continue
        if wire.current_a <= 1.0 and wire.gauge_mm2 > TARGET_LOW_CURRENT_GAUGE_MM2:
            savings_g = (
                (wire.gauge_mm2 - TARGET_LOW_CURRENT_GAUGE_MM2)
                * wire.length_mm
                * COPPER_DENSITY_G_PER_MM3
            )
            savings_rs = savings_g * settings.copper_price_per_g
            suggestions.append(
                SuggestionItem(
                    id=f"SUG_REDUCE_GAUGE_{wire.id}",
                    rule="REDUCE_GAUGE",
                    title=f"Reduce gauge on low-current circuit {wire.circuit_name} ({wire.id})",
                    description=(
                        f"Wire {wire.id} carries {wire.current_a:.2f} A on {wire.gauge_mm2} mm2; "
                        f"downsizing to {TARGET_LOW_CURRENT_GAUGE_MM2} mm2 saves copper mass."
                    ),
                    affected_wire_ids=[wire.id],
                    savings_g=round(savings_g, 4),
                    savings_rs=round(savings_rs, 4),
                )
            )

    return suggestions


def apply_suggestion(
    harness: HarnessSpec, suggestion_id: str, settings: BenchmarkSettings
) -> tuple[HarnessSpec, BenchmarkMetrics]:
    """Apply a suggestion by ID to a deep copy of the harness and recompute benchmark."""
    suggestions = generate_suggestions(harness, settings)
    target = next((s for s in suggestions if s.id == suggestion_id), None)
    if target is None:
        raise ValueError(f"Unknown suggestion id: {suggestion_id}")

    updated = harness.model_copy(deep=True)
    affected = set(target.affected_wire_ids)

    if target.rule == "REMOVE_REDUNDANT":
        updated.wires = [w for w in updated.wires if w.id not in affected]
    elif target.rule == "SHARE_SPLICE":
        splice_pins: set[int] = set()
        for wire in updated.wires:
            if wire.id in affected:
                splice_pins.add(wire.from_pin)
                splice_pins.add(wire.to_pin)
                wire.length_mm = round(
                    wire.length_mm * (1.0 - SPLICE_LENGTH_SAVING_FRACTION), 2
                )
        if splice_pins:
            updated.splices.append(sorted(splice_pins))
    elif target.rule == "REDUCE_GAUGE":
        for wire in updated.wires:
            if wire.id in affected:
                wire.gauge_mm2 = TARGET_LOW_CURRENT_GAUGE_MM2

    metrics = compute_benchmark(updated, settings)
    return updated, metrics
