"""Decision support, wire sizing audit, and batch QC simulation for HarnessScan Studio."""

from __future__ import annotations

import csv
import io
from collections import Counter
from typing import Any, Dict, List, Optional

import numpy as np

from analysis.benchmark import COPPER_DENSITY_G_PER_MM3, compute_benchmark
from analysis.faults import classify_faults
from analysis.matcher import match_harnesses
from analysis.suggestions import generate_suggestions
from contracts.models import (
    BenchmarkSettings,
    FaultConfig,
    FaultType,
    HarnessSpec,
    MatchStatus,
)
from sim.scanner import apply_faults, scan_harness

ESTIMATE_DISCLAIMER = "Estimate, not a validated design"

DEFAULT_CIRCUIT_CURRENTS: Dict[str, float] = {
    "PWR_12V": 12.0,
    "GND": 12.0,
    "ACT_PWM": 4.0,
    "CAN_H": 0.5,
    "CAN_L": 0.5,
    "SIG_SPD": 0.2,
    "SIG_TEMP": 0.2,
}

# Editable ampacity lookup table (mm2 -> max continuous current in A, approximate)
GAUGE_AMPACITY_A: Dict[float, float] = {
    0.35: 4.5,
    0.5: 7.0,
    0.75: 10.0,
    1.0: 13.5,
    1.5: 18.0,
    2.5: 25.0,
    4.0: 35.0,
}


def compute_verdict(
    ref: HarnessSpec,
    candidate: HarnessSpec,
    settings: BenchmarkSettings,
) -> dict[str, Any]:
    """Compare reference vs candidate harness and return an explainable verdict."""
    match_res = match_harnesses(ref, candidate)
    ref_bench = compute_benchmark(ref, settings)
    cand_bench = compute_benchmark(candidate, settings)
    ref_suggestions = generate_suggestions(ref, settings)
    cand_suggestions = generate_suggestions(candidate, settings)

    cost_delta_rs = round(cand_bench.total_cost_rs - ref_bench.total_cost_rs, 2)
    cost_delta_pct = round(
        (cost_delta_rs / ref_bench.total_cost_rs * 100.0)
        if ref_bench.total_cost_rs > 0.0
        else 0.0,
        2,
    )
    mass_delta_g = round(cand_bench.copper_mass_g - ref_bench.copper_mass_g, 2)
    complexity_delta = round(
        cand_bench.complexity_score - ref_bench.complexity_score, 2
    )
    ref_potential_savings_rs = round(
        sum(max(0.0, s.savings_rs) for s in ref_suggestions), 2
    )
    cand_potential_savings_rs = round(
        sum(max(0.0, s.savings_rs) for s in cand_suggestions), 2
    )

    is_compatible = match_res.overall_status in {
        MatchStatus.MATCHED,
        MatchStatus.MATCHED_WITH_EXTRAS,
    }

    if (
        is_compatible
        and cand_bench.total_cost_rs < ref_bench.total_cost_rs * 0.95
        and cand_bench.complexity_score <= ref_bench.complexity_score + 1.0
    ):
        verdict = "Adopt candidate"
    elif (
        cand_bench.total_cost_rs < ref_bench.total_cost_rs
        or cand_bench.complexity_score < ref_bench.complexity_score
        or cand_bench.copper_mass_g < ref_bench.copper_mass_g
    ):
        verdict = "Copy specific ideas"
    elif (
        ref_potential_savings_rs > 0.0
        and (ref_bench.total_cost_rs - ref_potential_savings_rs)
        <= cand_bench.total_cost_rs
    ):
        verdict = "Improve our design"
    else:
        verdict = "Keep ours"

    cost_dir = "cheaper" if cost_delta_rs < 0 else "more expensive"
    mass_dir = "lighter" if mass_delta_g < 0 else "heavier"
    reasons = [
        {
            "title": "Cost & Copper Mass Delta",
            "detail": (
                f"Candidate is {abs(cost_delta_rs):.2f} Rs ({abs(cost_delta_pct):.1f}%) "
                f"{cost_dir} ({cand_bench.total_cost_rs:.2f} vs {ref_bench.total_cost_rs:.2f} Rs) "
                f"and {abs(mass_delta_g):.2f} g {mass_dir} in copper mass."
            ),
            "numbers": {
                "ref_cost_rs": round(ref_bench.total_cost_rs, 2),
                "candidate_cost_rs": round(cand_bench.total_cost_rs, 2),
                "cost_delta_rs": cost_delta_rs,
                "cost_delta_pct": cost_delta_pct,
                "mass_delta_g": mass_delta_g,
            },
        },
        {
            "title": "Topological Equivalence & Complexity",
            "detail": (
                f"Graph match status is {match_res.overall_status.value} "
                f"(isomorphic={match_res.is_isomorphic}, method={match_res.method}); "
                f"complexity score is {cand_bench.complexity_score:.1f} vs {ref_bench.complexity_score:.1f} "
                f"(splices: {cand_bench.splices_count} vs {ref_bench.splices_count})."
            ),
            "numbers": {
                "match_status": match_res.overall_status.value,
                "is_isomorphic": match_res.is_isomorphic,
                "ref_complexity": round(ref_bench.complexity_score, 2),
                "candidate_complexity": round(cand_bench.complexity_score, 2),
                "complexity_delta": complexity_delta,
            },
        },
        {
            "title": "Internal Optimization Headroom",
            "detail": (
                f"Our design has {len(ref_suggestions)} optimization suggestion(s) worth "
                f"{ref_potential_savings_rs:.2f} Rs; candidate has {len(cand_suggestions)} "
                f"suggestion(s) worth {cand_potential_savings_rs:.2f} Rs."
            ),
            "numbers": {
                "ref_suggestions_count": len(ref_suggestions),
                "ref_potential_savings_rs": ref_potential_savings_rs,
                "candidate_suggestions_count": len(cand_suggestions),
                "candidate_potential_savings_rs": cand_potential_savings_rs,
            },
        },
    ]

    return {
        "verdict": verdict,
        "disclaimer": ESTIMATE_DISCLAIMER,
        "is_estimate": True,
        "is_simulated": ref.is_simulated or candidate.is_simulated,
        "ref_harness_id": ref.id,
        "candidate_harness_id": candidate.id,
        "reasons": reasons,
        "metrics": {
            "ref_cost_rs": round(ref_bench.total_cost_rs, 2),
            "candidate_cost_rs": round(cand_bench.total_cost_rs, 2),
            "cost_delta_rs": cost_delta_rs,
            "cost_delta_pct": cost_delta_pct,
            "mass_delta_g": mass_delta_g,
            "complexity_delta": complexity_delta,
            "match_status": match_res.overall_status.value,
            "is_isomorphic": match_res.is_isomorphic,
            "ref_potential_savings_rs": ref_potential_savings_rs,
        },
    }


def _select_recommended_gauge(
    current_a: float,
    length_m: float,
    rho: float,
    drop_limit_pct: float,
    system_v: float,
    ampacity_table: Dict[float, float],
) -> float:
    """Pick smallest standard gauge meeting both ampacity and voltage-drop limits."""
    sorted_gauges = sorted(ampacity_table.keys())
    for gauge in sorted_gauges:
        if ampacity_table[gauge] < current_a:
            continue
        r_ohm = rho * length_m / gauge
        drop_pct = (current_a * r_ohm / system_v) * 100.0 if system_v > 0 else 0.0
        if drop_pct <= drop_limit_pct:
            return gauge
    return sorted_gauges[-1]


def check_wire_sizing(
    harness: HarnessSpec,
    circuit_currents: dict[str, float] | None = None,
    rho: float = 0.0172,
    drop_limit_pct: float = 3.0,
    system_v: float = 12.0,
    settings: BenchmarkSettings | None = None,
) -> dict[str, Any]:
    """Audit each wire for ampacity and voltage drop, flagging OVERSIZED / UNDERSIZED."""
    eff_settings = settings or BenchmarkSettings()
    currents_map = dict(DEFAULT_CIRCUIT_CURRENTS)
    if circuit_currents:
        currents_map.update(circuit_currents)

    rows: List[Dict[str, Any]] = []
    ok_count = 0
    oversized_count = 0
    undersized_count = 0
    total_savings_g = 0.0
    total_savings_rs = 0.0

    for wire in harness.wires:
        current_a = float(currents_map.get(wire.circuit_name, wire.current_a))
        length_m = wire.length_mm / 1000.0
        r_ohm = rho * length_m / wire.gauge_mm2 if wire.gauge_mm2 > 0 else 0.0
        v_drop = current_a * r_ohm
        drop_pct = (v_drop / system_v) * 100.0 if system_v > 0 else 0.0
        ampacity_a = GAUGE_AMPACITY_A.get(wire.gauge_mm2, wire.gauge_mm2 * 10.0)

        recommended = _select_recommended_gauge(
            current_a=current_a,
            length_m=length_m,
            rho=rho,
            drop_limit_pct=drop_limit_pct,
            system_v=system_v,
            ampacity_table=GAUGE_AMPACITY_A,
        )

        savings_g = 0.0
        savings_rs = 0.0
        if current_a > ampacity_a or drop_pct > drop_limit_pct:
            status = "UNDERSIZED"
            undersized_count += 1
            note = (
                f"Safety/drop risk: {current_a:.1f} A (limit {ampacity_a:.1f} A) or "
                f"{drop_pct:.2f}% drop (limit {drop_limit_pct:.1f}%). Upgrade to {recommended} mm2."
            )
        elif recommended < wire.gauge_mm2:
            status = "OVERSIZED"
            oversized_count += 1
            savings_g = (
                (wire.gauge_mm2 - recommended)
                * wire.length_mm
                * COPPER_DENSITY_G_PER_MM3
            )
            savings_rs = savings_g * eff_settings.copper_price_per_g
            total_savings_g += savings_g
            total_savings_rs += savings_rs
            note = f"Can downsize from {wire.gauge_mm2} to {recommended} mm2."
        else:
            status = "OK"
            ok_count += 1
            recommended = wire.gauge_mm2
            note = "Gauge matches current and voltage-drop limits."

        rows.append(
            {
                "wire_id": wire.id,
                "circuit_name": wire.circuit_name,
                "from_label": harness.pin_labels.get(wire.from_pin, str(wire.from_pin)),
                "to_label": harness.pin_labels.get(wire.to_pin, str(wire.to_pin)),
                "gauge_mm2": wire.gauge_mm2,
                "length_mm": wire.length_mm,
                "current_a": round(current_a, 3),
                "ampacity_a": round(ampacity_a, 2),
                "resistance_ohm": round(r_ohm, 5),
                "v_drop": round(v_drop, 4),
                "drop_pct": round(drop_pct, 3),
                "status": status,
                "recommended_gauge": recommended,
                "savings_g": round(savings_g, 4),
                "savings_rs": round(savings_rs, 4),
                "note": note,
            }
        )

    return {
        "harness_id": harness.id,
        "disclaimer": ESTIMATE_DISCLAIMER,
        "is_estimate": True,
        "is_simulated": harness.is_simulated,
        "system_v": system_v,
        "drop_limit_pct": drop_limit_pct,
        "rho": rho,
        "ampacity_table": GAUGE_AMPACITY_A,
        "default_currents": currents_map,
        "summary": {
            "total_wires": len(rows),
            "ok_count": ok_count,
            "oversized_count": oversized_count,
            "undersized_count": undersized_count,
            "total_potential_savings_g": round(total_savings_g, 4),
            "total_potential_savings_rs": round(total_savings_rs, 4),
        },
        "wires": rows,
    }


def _build_planted_fault(
    harness: HarnessSpec,
    fault_kind: Optional[str],
    rng: np.random.Generator,
) -> Optional[FaultConfig]:
    """Create a valid FaultConfig for the given harness and fault_kind."""
    if fault_kind is None or not harness.wires:
        return None

    wires = harness.wires
    if fault_kind == FaultType.OPEN.value:
        wire = wires[int(rng.integers(0, len(wires)))]
        return FaultConfig(open_wire_ids=[wire.id])

    # Collect distinct pins used in the harness for pin-based faults
    used_pins = sorted({p for w in wires for p in (w.from_pin, w.to_pin)})
    if len(used_pins) < 2:
        return None

    if fault_kind == FaultType.SHORT.value:
        # Pick two pins not on the same wire
        wire_pairs = {(min(w.from_pin, w.to_pin), max(w.from_pin, w.to_pin)) for w in wires}
        for _ in range(12):
            p1, p2 = rng.choice(used_pins, size=2, replace=False)
            pair = (int(min(p1, p2)), int(max(p1, p2)))
            if pair not in wire_pairs:
                return FaultConfig(short_pin_pairs=[[pair[0], pair[1]]])
        return FaultConfig(short_pin_pairs=[[int(used_pins[0]), int(used_pins[-1])]])

    if fault_kind == FaultType.SWAP.value:
        # Swap two pins from different circuits if possible
        for _ in range(12):
            w1, w2 = rng.choice(wires, size=2, replace=False) if len(wires) >= 2 else (wires[0], wires[0])
            if w1.circuit_name != w2.circuit_name and w1.to_pin != w2.to_pin:
                return FaultConfig(swap_pin_pairs=[[w1.to_pin, w2.to_pin]])
        return FaultConfig(swap_pin_pairs=[[int(used_pins[0]), int(used_pins[1])]])

    if fault_kind == FaultType.EXTRA_SPLICE.value and len(used_pins) >= 3:
        chosen = sorted(int(p) for p in rng.choice(used_pins, size=3, replace=False))
        return FaultConfig(extra_splice_pins=[chosen])

    return None


def run_batch_qc(
    harness: HarnessSpec,
    count: int = 10,
    seed: int = 42,
) -> dict[str, Any]:
    """Run a seeded batch QC simulation with clean and planted-fault units."""
    count = max(1, min(int(count), 200))
    rng = np.random.default_rng(seed)
    ref_netlist = scan_harness(harness, seed=seed)

    fault_cycle = [
        None,
        None,
        FaultType.OPEN.value,
        None,
        FaultType.SHORT.value,
        None,
        FaultType.SWAP.value,
        None,
        FaultType.EXTRA_SPLICE.value,
        None,
    ]

    units: List[Dict[str, Any]] = []
    pareto_counter: Counter[str] = Counter()
    passed_count = 0

    for idx in range(1, count + 1):
        unit_seed = seed + idx
        planted_kind = fault_cycle[(idx - 1) % len(fault_cycle)]
        fault_cfg = _build_planted_fault(harness, planted_kind, rng)
        target_netlist = scan_harness(harness, faults=fault_cfg, seed=unit_seed)
        target_harness = apply_faults(harness, fault_cfg) if fault_cfg else harness

        report = classify_faults(ref_netlist, target_netlist, harness, target_harness)
        passed = report.total_faults == 0
        if passed:
            passed_count += 1

        detected_types = sorted({f.fault_type.value for f in report.faults})
        for f in report.faults:
            pareto_counter[f.fault_type.value] += 1

        units.append(
            {
                "unit_id": f"{harness.id}_U{idx:03d}",
                "seed": unit_seed,
                "passed": passed,
                "planted_fault": planted_kind or "CLEAN",
                "detected_faults": detected_types,
                "total_faults": report.total_faults,
                "details": "; ".join(f.description for f in report.faults) or "PASS",
            }
        )

    yield_pct = round((passed_count / count) * 100.0, 2)
    pareto = {
        ft.value: pareto_counter.get(ft.value, 0) for ft in FaultType
    }

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "unit_id",
            "seed",
            "passed",
            "planted_fault",
            "detected_faults",
            "total_faults",
            "details",
        ]
    )
    for u in units:
        writer.writerow(
            [
                u["unit_id"],
                u["seed"],
                u["passed"],
                u["planted_fault"],
                "|".join(u["detected_faults"]),
                u["total_faults"],
                u["details"],
            ]
        )

    return {
        "harness_id": harness.id,
        "count": count,
        "seed": seed,
        "passed_count": passed_count,
        "failed_count": count - passed_count,
        "yield_pct": yield_pct,
        "pareto": pareto,
        "units": units,
        "csv": buf.getvalue(),
        "is_simulated": True,
        "note": "Simulated batch QC run (synthetic fault injection)",
    }
