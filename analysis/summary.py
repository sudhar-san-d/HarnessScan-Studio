"""Local template-based plain-English summary generator."""

from __future__ import annotations

from typing import List, Optional

from contracts.models import (
    BenchmarkMetrics,
    FaultReport,
    HarnessSpec,
    MatchResult,
    SuggestionItem,
)


def generate_plain_english_summary(
    harness: HarnessSpec,
    benchmark: BenchmarkMetrics,
    match: Optional[MatchResult] = None,
    faults: Optional[FaultReport] = None,
    suggestions: Optional[List[SuggestionItem]] = None,
) -> str:
    """Generate a concise, template-based plain-English engineering summary."""
    lines: List[str] = [
        f"Harness Summary: {harness.name} ({harness.id})",
        (
            f"- Topology & BOM: {benchmark.connectors_count} connectors, "
            f"{benchmark.circuits_count} circuits, {benchmark.splices_count} splices, "
            f"{benchmark.wires_count} wire segments ({benchmark.total_length_mm:.0f} mm total)."
        ),
        (
            f"- Mass & Cost: {benchmark.copper_mass_g:.2f} g copper, "
            f"total cost Rs. {benchmark.total_cost_rs:.2f} "
            f"(hand-calc check: Rs. {benchmark.hand_calc_cost_rs:.2f}, "
            f"diff {benchmark.cost_diff_pct:.3f}%), "
            f"complexity score {benchmark.complexity_score:.1f}."
        ),
    ]

    if match is not None:
        lines.append(
            f"- Structural Match vs {match.ref_harness_id}: {match.overall_status.value} "
            f"(method={match.method}, isomorphic={match.is_isomorphic}, "
            f"extra wires={match.extra_wires_count})."
        )

    if faults is not None:
        if faults.total_faults == 0:
            lines.append("- Continuity Faults: None detected (0 faults).")
        else:
            fault_types = ", ".join(f.fault_type.value for f in faults.faults)
            lines.append(
                f"- Continuity Faults: {faults.total_faults} detected ({fault_types})."
            )

    if suggestions:
        total_g = sum(s.savings_g for s in suggestions)
        total_rs = sum(s.savings_rs for s in suggestions)
        top_titles = "; ".join(s.title for s in suggestions[:3])
        lines.append(
            f"- Optimization Opportunities ({len(suggestions)}): Potential savings of "
            f"{total_g:.2f} g copper and Rs. {total_rs:.2f}. Top items: {top_titles}."
        )
    elif suggestions is not None:
        lines.append("- Optimization Opportunities: No cost/weight reductions flagged.")

    lines.append(
        "Note: All measurements, costs, and diagnostics above are generated from "
        "simulated harness data in HarnessScan Studio."
    )
    return "\n".join(lines)
