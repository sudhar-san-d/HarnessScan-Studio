"""Watermarked CSV and JSON exporters for HarnessScan Studio."""

from __future__ import annotations

import csv
import io
import json
from typing import List, Optional

from contracts.models import (
    BenchmarkMetrics,
    FaultReport,
    HarnessSpec,
    NetlistResult,
    SuggestionItem,
)

CSV_WATERMARK = "# Simulated data - HarnessScan Studio"
JSON_WATERMARK = "Simulated data - HarnessScan Studio"


def export_csv(
    harness: HarnessSpec,
    netlist: Optional[NetlistResult],
    benchmark: BenchmarkMetrics,
    faults: Optional[FaultReport],
    suggestions: Optional[List[SuggestionItem]],
) -> str:
    """Export analysis artifacts as a watermarked CSV string."""
    buf = io.StringIO()
    buf.write(f"{CSV_WATERMARK}\n")
    writer = csv.writer(buf, lineterminator="\n")

    writer.writerow(["[BENCHMARK]"])
    writer.writerow(
        [
            "harness_id",
            "circuits_count",
            "connectors_count",
            "splices_count",
            "wires_count",
            "copper_mass_g",
            "total_length_mm",
            "total_cost_rs",
            "hand_calc_cost_rs",
            "cost_diff_pct",
            "complexity_score",
        ]
    )
    writer.writerow(
        [
            benchmark.harness_id,
            benchmark.circuits_count,
            benchmark.connectors_count,
            benchmark.splices_count,
            benchmark.wires_count,
            benchmark.copper_mass_g,
            benchmark.total_length_mm,
            benchmark.total_cost_rs,
            benchmark.hand_calc_cost_rs,
            benchmark.cost_diff_pct,
            benchmark.complexity_score,
        ]
    )

    writer.writerow([])
    writer.writerow(["[WIRES]"])
    writer.writerow(
        [
            "id",
            "circuit_name",
            "from_pin",
            "to_pin",
            "gauge_mm2",
            "length_mm",
            "current_a",
            "is_redundant",
        ]
    )
    for w in harness.wires:
        writer.writerow(
            [
                w.id,
                w.circuit_name,
                w.from_pin,
                w.to_pin,
                w.gauge_mm2,
                w.length_mm,
                w.current_a,
                w.is_redundant,
            ]
        )

    if netlist is not None:
        writer.writerow([])
        writer.writerow(["[NETLIST]"])
        writer.writerow(["net_id", "circuit_name", "is_splice", "pins", "avg_resistance_ohm"])
        for n in netlist.nets:
            writer.writerow(
                [
                    n.id,
                    n.circuit_name,
                    n.is_splice,
                    ";".join(str(p) for p in n.pins),
                    n.avg_resistance_ohm,
                ]
            )

    if faults is not None:
        writer.writerow([])
        writer.writerow(["[FAULTS]"])
        writer.writerow(["fault_type", "net_id", "pins", "description"])
        for f in faults.faults:
            writer.writerow(
                [
                    f.fault_type.value,
                    f.net_id or "",
                    ";".join(str(p) for p in f.pins),
                    f.description,
                ]
            )

    if suggestions is not None:
        writer.writerow([])
        writer.writerow(["[SUGGESTIONS]"])
        writer.writerow(["id", "rule", "title", "affected_wire_ids", "savings_g", "savings_rs", "applied"])
        for s in suggestions:
            writer.writerow(
                [
                    s.id,
                    s.rule,
                    s.title,
                    ";".join(s.affected_wire_ids),
                    s.savings_g,
                    s.savings_rs,
                    s.applied,
                ]
            )

    return buf.getvalue()


def export_json(
    harness: HarnessSpec,
    netlist: Optional[NetlistResult],
    benchmark: BenchmarkMetrics,
    faults: Optional[FaultReport],
    suggestions: Optional[List[SuggestionItem]],
) -> str:
    """Export analysis artifacts as a watermarked JSON string."""
    payload = {
        "watermark": JSON_WATERMARK,
        "is_simulated": True,
        "harness": harness.model_dump(),
        "netlist": netlist.model_dump() if netlist is not None else None,
        "benchmark": benchmark.model_dump(),
        "faults": faults.model_dump() if faults is not None else None,
        "suggestions": [s.model_dump() for s in suggestions] if suggestions is not None else None,
    }
    return json.dumps(payload, indent=2)
