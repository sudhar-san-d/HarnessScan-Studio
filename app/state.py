"""Session state for HarnessScan Studio backend."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import List, Optional

from contracts.models import (
    BenchmarkMetrics,
    BenchmarkSettings,
    FaultConfig,
    FaultReport,
    HarnessSpec,
    MatchResult,
    NetlistResult,
    SuggestionItem,
)


@dataclass
class SessionState:
    """In-memory session state for the active HarnessScan Studio workstation."""

    settings: BenchmarkSettings = field(default_factory=BenchmarkSettings)
    active_harness_id: str = "golden_a"
    active_harness: Optional[HarnessSpec] = None
    faults: FaultConfig = field(default_factory=FaultConfig)
    last_seed: int = 42
    last_netlist: Optional[NetlistResult] = None
    last_benchmark: Optional[BenchmarkMetrics] = None
    last_fault_report: Optional[FaultReport] = None
    last_suggestions: List[SuggestionItem] = field(default_factory=list)
    last_summary: str = ""
    last_match: Optional[MatchResult] = None
    last_compare_bench_a: Optional[BenchmarkMetrics] = None
    last_compare_bench_b: Optional[BenchmarkMetrics] = None
    applied_suggestion_ids: List[str] = field(default_factory=list)

    def clear_scan_cache(self) -> None:
        """Clear cached scan and suggestion state when starting a fresh scan."""
        self.last_netlist = None
        self.last_benchmark = None
        self.last_fault_report = None
        self.last_suggestions = []
        self.last_summary = ""
        self.applied_suggestion_ids = []


state = SessionState()
