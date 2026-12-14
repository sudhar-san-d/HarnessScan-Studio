"""Analysis module for HarnessScan Studio."""

from analysis.benchmark import compute_benchmark, hand_calc_cost
from analysis.exporter import export_csv, export_json
from analysis.faults import classify_faults
from analysis.matcher import match_harnesses
from analysis.suggestions import apply_suggestion, generate_suggestions
from analysis.summary import generate_plain_english_summary

__all__ = [
    "match_harnesses",
    "classify_faults",
    "compute_benchmark",
    "hand_calc_cost",
    "generate_suggestions",
    "apply_suggestion",
    "generate_plain_english_summary",
    "export_csv",
    "export_json",
]
