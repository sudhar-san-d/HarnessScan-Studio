"""FastAPI + WebSocket server for HarnessScan Studio."""

from __future__ import annotations

import asyncio
import csv
import importlib
import inspect
import io
import json
import random
import time
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.decide_router import decide_router
from app.industry.router import industry_router
from app.industry.storage import get_library2_harnesses_map
from app.library.router import library_router
from app.library.storage import get_library_harnesses_map
from app.state import state
from contracts.models import (
    BenchmarkMetrics,
    BenchmarkSettings,
    ConnectorSpec,
    FaultConfig,
    FaultReport,
    FaultType,
    HarnessSpec,
    MatchResult,
    NetlistResult,
    SuggestionItem,
    ValidationCheckRow,
    ValidationReport,
    WireSpec,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
FIXTURES_DIR = ROOT_DIR / "contracts" / "fixtures"
UI_DIST_DIR = ROOT_DIR / "ui" / "dist"
FIRMWARE_VERSION = "v0.9-sim"


# ---------------------------------------------------------------------------
# Request / Response Models
# ---------------------------------------------------------------------------


class ScanRequest(BaseModel):
    harness_id: str = "golden_a"
    faults: Optional[FaultConfig] = None
    seed: int = 42
    speed: str = "instant"


class CompareRequest(BaseModel):
    ref_id: Optional[str] = None
    target_id: Optional[str] = None
    ref_harness_id: Optional[str] = None
    target_harness_id: Optional[str] = None

    def resolved_ids(self) -> Tuple[str, str]:
        ref = self.ref_id or self.ref_harness_id or "golden_a"
        target = self.target_id or self.target_harness_id or "competitor_b"
        return ref, target


class ApplySuggestionRequest(BaseModel):
    suggestion_id: str
    harness_id: Optional[str] = None


# ---------------------------------------------------------------------------
# Lazy-import adapters for /sim and /analysis (parallel-build safe)
# ---------------------------------------------------------------------------


def _import_attr(module_names: Iterable[str], attr_names: Iterable[str]) -> Optional[Any]:
    """Return the first matching attribute from candidate modules, or None."""
    for mod_name in module_names:
        try:
            mod = importlib.import_module(mod_name)
        except ImportError:
            continue
        for attr in attr_names:
            if hasattr(mod, attr):
                return getattr(mod, attr)
    return None


def _call_adapted(fn: Any, **kwargs: Any) -> Any:
    """Call a function passing only keyword arguments it accepts."""
    sig = inspect.signature(fn)
    params = sig.parameters
    if any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values()):
        return fn(**kwargs)
    filtered = {k: v for k, v in kwargs.items() if k in params}
    return fn(**filtered)


def _load_fixture_harnesses() -> Dict[str, HarnessSpec]:
    """Fallback loader using /contracts/fixtures/*.json when sim.datasets is unavailable."""
    harnesses: Dict[str, HarnessSpec] = {}
    if FIXTURES_DIR.exists():
        for path in sorted(FIXTURES_DIR.glob("*.json")):
            data = json.loads(path.read_text(encoding="utf-8"))
            spec = HarnessSpec.model_validate(data)
            harnesses[spec.id] = spec
    return harnesses


def get_harnesses_map() -> Dict[str, HarnessSpec]:
    """Load all harnesses from sim.datasets (falling back to fixtures) plus library harnesses."""
    harnesses: Dict[str, HarnessSpec] = {}
    list_fn = _import_attr(["sim.datasets", "sim"], ["list_harnesses", "get_all_harnesses"])
    if callable(list_fn):
        items = list_fn()
        if isinstance(items, dict):
            harnesses = {k: HarnessSpec.model_validate(v) for k, v in items.items()}
        else:
            harnesses = {h.id: HarnessSpec.model_validate(h) for h in items}
    else:
        registry = _import_attr(["sim.datasets", "sim"], ["HARNESSES", "DATASETS"])
        if isinstance(registry, dict):
            harnesses = {k: HarnessSpec.model_validate(v) for k, v in registry.items()}
        else:
            harnesses = _load_fixture_harnesses()

    for hid, spec in get_library_harnesses_map().items():
        harnesses.setdefault(hid, spec)
    for hid, spec in get_library2_harnesses_map().items():
        harnesses.setdefault(hid, spec)
    return harnesses


def get_harness_by_id(harness_id: str) -> HarnessSpec:
    """Resolve a HarnessSpec by ID or raise 404."""
    harnesses = get_harnesses_map()
    if harness_id not in harnesses:
        raise HTTPException(status_code=404, detail=f"Harness '{harness_id}' not found")
    return harnesses[harness_id].model_copy(deep=True)


def _run_scan_harness(harness: HarnessSpec, faults: FaultConfig, seed: int) -> NetlistResult:
    scan_fn = _import_attr(
        ["sim.scanner", "sim.mux_sim", "sim.simulator", "sim"],
        ["scan_harness", "run_scan"],
    )
    if not callable(scan_fn):
        raise HTTPException(status_code=503, detail="Simulation scanner module (sim) not available")
    result = _call_adapted(
        scan_fn,
        harness=harness,
        spec=harness,
        faults=faults,
        fault_config=faults,
        seed=seed,
    )
    return NetlistResult.model_validate(result)


def _run_compute_benchmark(harness: HarnessSpec, settings: BenchmarkSettings) -> BenchmarkMetrics:
    bench_fn = _import_attr(
        ["analysis.benchmark", "analysis"],
        ["compute_benchmark", "benchmark_harness"],
    )
    if not callable(bench_fn):
        raise HTTPException(status_code=503, detail="Analysis benchmark module not available")
    result = _call_adapted(bench_fn, harness=harness, spec=harness, settings=settings)
    return BenchmarkMetrics.model_validate(result)


def _run_classify_faults(
    ref_harness: HarnessSpec,
    netlist: NetlistResult,
    target_harness: Optional[HarnessSpec] = None,
) -> FaultReport:
    fault_fn = _import_attr(
        ["analysis.faults", "analysis.fault_classifier", "analysis"],
        ["classify_faults"],
    )
    if not callable(fault_fn):
        raise HTTPException(status_code=503, detail="Analysis fault classifier module not available")
    ref_netlist = _run_scan_harness(ref_harness, FaultConfig(), 42)
    result = _call_adapted(
        fault_fn,
        ref_netlist=ref_netlist,
        target_netlist=netlist,
        ref_harness=ref_harness,
        golden=ref_harness,
        netlist=netlist,
        measured=netlist,
        target_harness=target_harness or ref_harness,
    )
    return FaultReport.model_validate(result)


def _run_match_harnesses(ref_harness: HarnessSpec, target_harness: HarnessSpec) -> MatchResult:
    match_fn = _import_attr(
        ["analysis.matcher", "analysis.graph_match", "analysis"],
        ["match_harnesses", "compare_harnesses"],
    )
    if not callable(match_fn):
        raise HTTPException(status_code=503, detail="Analysis matcher module not available")
    result = _call_adapted(
        match_fn,
        ref_harness=ref_harness,
        ref=ref_harness,
        harness_a=ref_harness,
        target_harness=target_harness,
        target=target_harness,
        harness_b=target_harness,
    )
    return MatchResult.model_validate(result)


def _run_generate_suggestions(
    harness: HarnessSpec, settings: BenchmarkSettings
) -> List[SuggestionItem]:
    sug_fn = _import_attr(
        ["analysis.suggestions", "analysis"],
        ["generate_suggestions", "get_suggestions"],
    )
    if not callable(sug_fn):
        return []
    items = _call_adapted(sug_fn, harness=harness, spec=harness, settings=settings)
    return [SuggestionItem.model_validate(item) for item in items]


def _run_plain_english_summary(
    harness: HarnessSpec,
    netlist: NetlistResult,
    benchmark: BenchmarkMetrics,
    faults: FaultReport,
    suggestions: List[SuggestionItem],
) -> str:
    sum_fn = _import_attr(
        ["analysis.summary", "analysis.report", "analysis"],
        ["generate_plain_english_summary", "plain_english_summary"],
    )
    if callable(sum_fn):
        return str(
            _call_adapted(
                sum_fn,
                harness=harness,
                netlist=netlist,
                benchmark=benchmark,
                faults=faults,
                fault_report=faults,
                suggestions=suggestions,
            )
        )
    return (
        f"[SIMULATION] Scanned {harness.name}: {len(netlist.nets)} nets detected, "
        f"{faults.total_faults} fault(s) found, estimated cost Rs {benchmark.total_cost_rs:.2f}."
    )


def _apply_suggestion_what_if(harness: HarnessSpec, suggestion: SuggestionItem) -> HarnessSpec:
    """Apply a suggestion either via analysis.suggestions.apply_suggestion or local rule."""
    apply_fn = _import_attr(
        ["analysis.suggestions", "analysis"],
        ["apply_suggestion"],
    )
    if callable(apply_fn):
        updated = _call_adapted(
            apply_fn,
            harness=harness,
            spec=harness,
            suggestion=suggestion,
            suggestion_id=suggestion.id,
        )
        return HarnessSpec.model_validate(updated)

    updated = harness.model_copy(deep=True)
    affected = set(suggestion.affected_wire_ids)
    if suggestion.rule == "REMOVE_REDUNDANT":
        updated.wires = [w for w in updated.wires if w.id not in affected]
    elif suggestion.rule == "REDUCE_GAUGE":
        gauge_steps = [2.5, 1.5, 1.0, 0.75, 0.5, 0.35]
        for w in updated.wires:
            if w.id in affected:
                smaller = [g for g in gauge_steps if g < w.gauge_mm2]
                if smaller:
                    w.gauge_mm2 = smaller[0]
    elif suggestion.rule == "SHARE_SPLICE":
        target_wires = [w for w in updated.wires if w.id in affected]
        if len(target_wires) >= 2:
            pins = sorted({p for w in target_wires for p in (w.from_pin, w.to_pin)})
            if pins not in updated.splices:
                updated.splices.append(pins)
    return updated


def _execute_full_scan(
    harness_id: str,
    faults: Optional[FaultConfig] = None,
    seed: int = 42,
) -> Dict[str, Any]:
    """Run scan + benchmark + fault classification + suggestions + summary and update state."""
    harness = get_harness_by_id(harness_id)
    fault_cfg = faults or FaultConfig()

    from sim.scanner import apply_faults
    faulted_harness = apply_faults(harness, fault_cfg)
    netlist = _run_scan_harness(harness, fault_cfg, seed)
    benchmark = _run_compute_benchmark(harness, state.settings)
    fault_report = _run_classify_faults(harness, netlist, target_harness=faulted_harness)
    suggestions = _run_generate_suggestions(harness, state.settings)
    summary = _run_plain_english_summary(harness, netlist, benchmark, fault_report, suggestions)

    state.active_harness_id = harness_id
    state.active_harness = harness
    state.faults = fault_cfg
    state.last_seed = seed
    state.last_netlist = netlist
    state.last_benchmark = benchmark
    state.last_fault_report = fault_report
    state.last_suggestions = suggestions
    state.last_summary = summary
    state.applied_suggestion_ids = []

    return {
        "netlist": netlist.model_dump(),
        "benchmark": benchmark.model_dump(),
        "faults": fault_report.model_dump(),
        "suggestions": [s.model_dump() for s in suggestions],
        "summary": summary,
    }


# ---------------------------------------------------------------------------
# Validation Suite Helpers
# ---------------------------------------------------------------------------


def _expected_pin_groups(harness: HarnessSpec) -> List[Tuple[int, ...]]:
    """Compute ground-truth connected pin sets (>=2 pins) from HarnessSpec wires + splices."""
    parent = list(range(16))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for w in harness.wires:
        union(w.from_pin, w.to_pin)
    for splice_pins in harness.splices:
        for p in splice_pins[1:]:
            union(splice_pins[0], p)

    groups: Dict[int, List[int]] = {}
    for p in range(16):
        root = find(p)
        groups.setdefault(root, []).append(p)
    return sorted(tuple(sorted(pins)) for pins in groups.values() if len(pins) >= 2)


def _relabel_harness(harness: HarnessSpec, perm: List[int]) -> HarnessSpec:
    """Return a copy of harness with all pin indices remapped via perm[old] -> new."""
    inv = {old: new for old, new in enumerate(perm)}
    new_connectors = [
        ConnectorSpec(
            id=c.id,
            name=c.name,
            pins=[inv[p] for p in c.pins],
            cavity_count=c.cavity_count,
        )
        for c in harness.connectors
    ]
    new_wires = [
        WireSpec(
            id=w.id,
            from_pin=inv[w.from_pin],
            to_pin=inv[w.to_pin],
            color=w.color,
            color_hex=w.color_hex,
            gauge_mm2=w.gauge_mm2,
            length_mm=w.length_mm,
            circuit_name=w.circuit_name,
            current_a=w.current_a,
            is_redundant=w.is_redundant,
        )
        for w in harness.wires
    ]
    new_splices = [[inv[p] for p in grp] for grp in harness.splices]
    new_labels = {inv[int(k)]: v for k, v in harness.pin_labels.items()}
    return HarnessSpec(
        id=f"{harness.id}_relabelled",
        name=f"{harness.name} (Relabelled)",
        description=harness.description,
        connectors=new_connectors,
        wires=new_wires,
        splices=new_splices,
        pin_labels=new_labels,
        is_simulated=harness.is_simulated,
    )


def _run_validation_check_1() -> ValidationCheckRow:
    t0 = time.perf_counter()
    harnesses = list(get_harnesses_map().values())
    passed_count = 0
    total = 10
    for idx in range(total):
        h = harnesses[idx % len(harnesses)]
        netlist = _run_scan_harness(h, FaultConfig(), seed=100 + idx)
        measured = sorted(tuple(sorted(n.pins)) for n in netlist.nets if len(n.pins) >= 2)
        expected = _expected_pin_groups(h)
        if measured == expected:
            passed_count += 1
    dt = (time.perf_counter() - t0) * 1000.0
    return ValidationCheckRow(
        name="10/10 Scan Accuracy",
        target="10/10 exact netlist match",
        measured=f"{passed_count}/{total}",
        passed=passed_count == total,
        duration_ms=round(dt, 2),
    )


def _run_validation_check_2() -> ValidationCheckRow:
    t0 = time.perf_counter()
    golden_a = get_harness_by_id("golden_a")
    rng = random.Random(42)
    passed_count = 0
    total = 50
    for _ in range(total):
        perm = list(range(16))
        rng.shuffle(perm)
        relabelled = _relabel_harness(golden_a, perm)
        match = _run_match_harnesses(golden_a, relabelled)
        if match.is_isomorphic:
            passed_count += 1
    dt = (time.perf_counter() - t0) * 1000.0
    return ValidationCheckRow(
        name="50x Random Relabelling Isomorphism",
        target="50/50 isomorphic",
        measured=f"{passed_count}/{total}",
        passed=passed_count == total,
        duration_ms=round(dt, 2),
    )


def _run_validation_check_3() -> ValidationCheckRow:
    t0 = time.perf_counter()
    golden_a = get_harness_by_id("golden_a")
    first_wire_id = golden_a.wires[0].id if golden_a.wires else "W1"
    matrix: List[Tuple[FaultType, FaultConfig]] = [
        (FaultType.OPEN, FaultConfig(open_wire_ids=[first_wire_id])),
        (FaultType.SHORT, FaultConfig(short_pin_pairs=[[2, 3]])),
        (FaultType.SWAP, FaultConfig(swap_pin_pairs=[[4, 5]])),
        (FaultType.EXTRA_SPLICE, FaultConfig(extra_splice_pins=[[2, 4, 8]])),
    ]
    detected = 0
    for expected_type, fcfg in matrix:
        from sim.scanner import apply_faults
        faulted_h = apply_faults(golden_a, fcfg)
        netlist = _run_scan_harness(golden_a, fcfg, seed=7)
        report = _run_classify_faults(golden_a, netlist, target_harness=faulted_h)
        if any(item.fault_type == expected_type for item in report.faults):
            detected += 1
    dt = (time.perf_counter() - t0) * 1000.0
    return ValidationCheckRow(
        name="Planted Fault Matrix (OPEN/SHORT/SWAP/EXTRA_SPLICE)",
        target="4/4 fault types detected",
        measured=f"{detected}/4",
        passed=detected == 4,
        duration_ms=round(dt, 2),
    )


def _run_validation_check_4() -> ValidationCheckRow:
    t0 = time.perf_counter()
    golden_a = get_harness_by_id("golden_a")
    bench = _run_compute_benchmark(golden_a, state.settings)
    diff_pct = abs(bench.cost_diff_pct)
    dt = (time.perf_counter() - t0) * 1000.0
    return ValidationCheckRow(
        name="Hand-Calc Cost Agreement",
        target="<= 10.0% diff",
        measured=f"{diff_pct:.2f}%",
        passed=diff_pct <= 10.0,
        duration_ms=round(dt, 2),
    )


def _run_validation_check_5() -> ValidationCheckRow:
    t0 = time.perf_counter()
    _execute_full_scan("golden_a", FaultConfig(), seed=42)
    _build_json_export()
    dt = (time.perf_counter() - t0) * 1000.0
    return ValidationCheckRow(
        name="Full Scan + Report Latency",
        target="< 10000 ms",
        measured=f"{dt:.1f} ms",
        passed=dt < 10000.0,
        duration_ms=round(dt, 2),
    )


def _run_all_validations() -> ValidationReport:
    t0 = time.perf_counter()
    rows = [
        _run_validation_check_1(),
        _run_validation_check_2(),
        _run_validation_check_3(),
        _run_validation_check_4(),
        _run_validation_check_5(),
    ]
    total_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return ValidationReport(
        rows=rows,
        all_passed=all(r.passed for r in rows),
        total_duration_ms=total_ms,
        is_simulated=True,
    )


# ---------------------------------------------------------------------------
# Export Helpers
# ---------------------------------------------------------------------------


def _ensure_cached_scan() -> None:
    if state.last_netlist is None or state.last_benchmark is None:
        _execute_full_scan(state.active_harness_id or "golden_a", state.faults, state.last_seed)


def _build_json_export() -> Dict[str, Any]:
    _ensure_cached_scan()
    return {
        "watermark": "Simulated data - HarnessScan Studio [SIMULATION]",
        "is_simulated": True,
        "firmware": FIRMWARE_VERSION,
        "harness_id": state.active_harness_id,
        "settings": state.settings.model_dump(),
        "netlist": state.last_netlist.model_dump() if state.last_netlist else None,
        "benchmark": state.last_benchmark.model_dump() if state.last_benchmark else None,
        "faults": state.last_fault_report.model_dump() if state.last_fault_report else None,
        "suggestions": [s.model_dump() for s in state.last_suggestions],
        "applied_suggestion_ids": state.applied_suggestion_ids,
        "summary": state.last_summary,
        "match": state.last_match.model_dump() if state.last_match else None,
    }


def _build_csv_export() -> str:
    _ensure_cached_scan()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["# HarnessScan Studio - Simulated data (v0.9-sim)"])
    writer.writerow(["watermark", "Simulated data", "is_simulated", "True"])
    writer.writerow([])
    writer.writerow(["SECTION", "KEY_OR_ID", "VALUE_1", "VALUE_2", "VALUE_3", "IS_SIMULATED"])

    if state.last_benchmark:
        b = state.last_benchmark
        for k, v in b.model_dump().items():
            writer.writerow(["BENCHMARK", k, v, "", "", "True"])

    if state.last_netlist:
        for net in state.last_netlist.nets:
            writer.writerow(
                [
                    "NET",
                    net.id,
                    ",".join(str(p) for p in net.pins),
                    net.circuit_name,
                    f"{net.avg_resistance_ohm:.4f}",
                    "True",
                ]
            )

    if state.last_fault_report:
        for f in state.last_fault_report.faults:
            writer.writerow(
                [
                    "FAULT",
                    f.fault_type.value,
                    ",".join(str(p) for p in f.pins),
                    f.net_id or "",
                    f.description,
                    "True",
                ]
            )

    for s in state.last_suggestions:
        writer.writerow(
            [
                "SUGGESTION",
                s.id,
                s.rule,
                f"savings_g={s.savings_g}",
                f"savings_rs={s.savings_rs}",
                "True",
            ]
        )
    return buf.getvalue()


# ---------------------------------------------------------------------------
# FastAPI App & Routes
# ---------------------------------------------------------------------------

app = FastAPI(title="HarnessScan Studio API", version=FIRMWARE_VERSION)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(library_router)
app.include_router(library_router, prefix="/api")
app.include_router(industry_router)
app.include_router(industry_router, prefix="/api")
app.include_router(decide_router)
app.include_router(decide_router, prefix="/api")


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {"status": "ok", "simulation": True, "firmware": FIRMWARE_VERSION}


@app.get("/api/harnesses", response_model=List[HarnessSpec])
def list_harnesses() -> List[HarnessSpec]:
    return list(get_harnesses_map().values())


@app.get("/api/settings", response_model=BenchmarkSettings)
def get_settings() -> BenchmarkSettings:
    return state.settings


@app.post("/api/settings", response_model=BenchmarkSettings)
def update_settings(new_settings: BenchmarkSettings) -> BenchmarkSettings:
    state.settings = new_settings
    if state.active_harness is not None:
        try:
            state.last_benchmark = _run_compute_benchmark(state.active_harness, state.settings)
        except HTTPException:
            pass
    return state.settings


@app.post("/api/scan")
def scan_endpoint(req: Optional[ScanRequest] = None) -> Dict[str, Any]:
    payload = req or ScanRequest()
    return _execute_full_scan(
        harness_id=payload.harness_id,
        faults=payload.faults,
        seed=payload.seed,
    )


@app.post("/api/compare")
def compare_endpoint(req: Optional[CompareRequest] = None) -> Dict[str, Any]:
    payload = req or CompareRequest()
    ref_id, target_id = payload.resolved_ids()
    ref_harness = get_harness_by_id(ref_id)
    target_harness = get_harness_by_id(target_id)

    match = _run_match_harnesses(ref_harness, target_harness)
    bench_a = _run_compute_benchmark(ref_harness, state.settings)
    bench_b = _run_compute_benchmark(target_harness, state.settings)

    state.last_match = match
    state.last_compare_bench_a = bench_a
    state.last_compare_bench_b = bench_b

    return {
        "match": match.model_dump(),
        "bench_a": bench_a.model_dump(),
        "bench_b": bench_b.model_dump(),
    }


@app.post("/api/suggestions/apply")
def apply_suggestion_endpoint(req: ApplySuggestionRequest) -> Dict[str, Any]:
    harness = (
        state.active_harness.model_copy(deep=True)
        if state.active_harness and (not req.harness_id or req.harness_id == state.active_harness.id)
        else get_harness_by_id(req.harness_id or state.active_harness_id)
    )

    suggestions = state.last_suggestions or _run_generate_suggestions(harness, state.settings)
    target_sug = next((s for s in suggestions if s.id == req.suggestion_id), None)
    if target_sug is None:
        raise HTTPException(status_code=404, detail=f"Suggestion '{req.suggestion_id}' not found")

    updated_harness = _apply_suggestion_what_if(harness, target_sug)
    if req.suggestion_id not in state.applied_suggestion_ids:
        state.applied_suggestion_ids.append(req.suggestion_id)

    updated_benchmark = _run_compute_benchmark(updated_harness, state.settings)
    updated_suggestions = _run_generate_suggestions(updated_harness, state.settings)
    applied_set = set(state.applied_suggestion_ids)
    for item in updated_suggestions:
        if item.id in applied_set:
            item.applied = True
    if not any(item.id == req.suggestion_id for item in updated_suggestions):
        applied_copy = target_sug.model_copy(update={"applied": True})
        updated_suggestions.append(applied_copy)

    state.active_harness = updated_harness
    state.last_benchmark = updated_benchmark
    state.last_suggestions = updated_suggestions

    return {
        "harness": updated_harness.model_dump(),
        "benchmark": updated_benchmark.model_dump(),
        "suggestions": [s.model_dump() for s in updated_suggestions],
    }


@app.get("/api/export/{fmt}")
def export_report(fmt: str) -> Response:
    fmt_lower = fmt.lower()
    if fmt_lower == "json":
        payload = _build_json_export()
        return JSONResponse(
            content=payload,
            headers={
                "Content-Disposition": 'attachment; filename="harnessscan_report.json"'
            },
        )
    if fmt_lower == "csv":
        csv_text = _build_csv_export()
        return Response(
            content=csv_text,
            media_type="text/csv",
            headers={
                "Content-Disposition": 'attachment; filename="harnessscan_report.csv"'
            },
        )
    raise HTTPException(status_code=400, detail="Unsupported format. Use 'csv' or 'json'.")


@app.post("/api/validation/run", response_model=ValidationReport)
def run_validation_endpoint() -> ValidationReport:
    return _run_all_validations()


# ---------------------------------------------------------------------------
# WebSocket Streaming Endpoint
# ---------------------------------------------------------------------------

SPEED_DELAY_SECONDS = {
    "instant": 0.0,
    "10x": 0.004,
    "1x": 0.035,
}


async def _handle_ws_scan(websocket: WebSocket, msg: Dict[str, Any]) -> None:
    harness_id = str(msg.get("harness_id") or state.active_harness_id or "golden_a")
    speed = str(msg.get("speed") or "10x")
    seed = int(msg.get("seed") if msg.get("seed") is not None else 42)
    faults_raw = msg.get("faults")
    faults = FaultConfig.model_validate(faults_raw) if faults_raw else FaultConfig()

    harness = get_harness_by_id(harness_id)
    golden_a = get_harness_by_id("golden_a")
    netlist = _run_scan_harness(harness, faults, seed)

    total_pairs = 120  # 16 * 15 / 2
    await websocket.send_json(
        {
            "type": "scan.started",
            "harness_id": harness_id,
            "speed": speed,
            "total_pairs": total_pairs,
        }
    )

    delay = SPEED_DELAY_SECONDS.get(speed, 0.004)
    suspect_set = {tuple(sorted((p[0], p[1]))) for p in netlist.suspect_pairs if len(p) >= 2}
    completed = 0

    for i in range(16):
        for j in range(i + 1, 16):
            adc = netlist.adc_matrix[i][j]
            res = netlist.resistance_matrix[i][j]
            connected = res < 10.0
            suspect = (i, j) in suspect_set
            completed += 1

            await websocket.send_json(
                {
                    "type": "scan.pair",
                    "i": i,
                    "j": j,
                    "adc": int(adc),
                    "resistance_ohm": float(res),
                    "connected": bool(connected),
                    "suspect": bool(suspect),
                    "t_virtual": round(completed * 0.012, 3),
                }
            )

            if completed % 6 == 0 or completed == total_pairs:
                await websocket.send_json(
                    {
                        "type": "scan.progress",
                        "completed": completed,
                        "total": total_pairs,
                        "pct": round((completed / total_pairs) * 100.0, 1),
                    }
                )

            if delay > 0:
                await asyncio.sleep(delay)
            elif completed % 20 == 0:
                await asyncio.sleep(0)

    benchmark = _run_compute_benchmark(harness, state.settings)
    from sim.scanner import apply_faults
    faulted_harness = apply_faults(harness, fault_cfg)
    fault_report = _run_classify_faults(harness, netlist, target_harness=faulted_harness)
    suggestions = _run_generate_suggestions(harness, state.settings)
    summary = _run_plain_english_summary(harness, netlist, benchmark, fault_report, suggestions)

    state.active_harness_id = harness_id
    state.active_harness = harness
    state.faults = faults
    state.last_seed = seed
    state.last_netlist = netlist
    state.last_benchmark = benchmark
    state.last_fault_report = fault_report
    state.last_suggestions = suggestions
    state.last_summary = summary
    state.applied_suggestion_ids = []

    await websocket.send_json(
        {
            "type": "scan.done",
            "netlist": netlist.model_dump(),
            "benchmark": benchmark.model_dump(),
            "faults": fault_report.model_dump(),
            "suggestions": [s.model_dump() for s in suggestions],
            "summary": summary,
        }
    )


async def _handle_ws_validate(websocket: WebSocket) -> None:
    t0 = time.perf_counter()
    steps = [
        ("10/10 Scan Accuracy", _run_validation_check_1),
        ("50x Random Relabelling Isomorphism", _run_validation_check_2),
        ("Planted Fault Matrix", _run_validation_check_3),
        ("Hand-Calc Cost Agreement", _run_validation_check_4),
        ("Full Scan + Report Latency", _run_validation_check_5),
    ]
    rows: List[ValidationCheckRow] = []
    for idx, (label, fn) in enumerate(steps):
        await websocket.send_json(
            {
                "type": "validation.progress",
                "step": f"Running {label}...",
                "pct": round((idx / len(steps)) * 100.0, 1),
            }
        )
        row = await asyncio.to_thread(fn)
        rows.append(row)

    await websocket.send_json(
        {"type": "validation.progress", "step": "Complete", "pct": 100.0}
    )
    report = ValidationReport(
        rows=rows,
        all_passed=all(r.passed for r in rows),
        total_duration_ms=round((time.perf_counter() - t0) * 1000.0, 2),
        is_simulated=True,
    )
    await websocket.send_json({"type": "validation.done", "report": report.model_dump()})


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_json({"type": "error", "message": "Invalid JSON payload"})
                continue

            action = msg.get("action")
            try:
                if action == "scan":
                    await _handle_ws_scan(websocket, msg)
                elif action == "validate":
                    await _handle_ws_validate(websocket)
                else:
                    await websocket.send_json(
                        {"type": "error", "message": f"Unknown action: {action}"}
                    )
            except HTTPException as exc:
                await websocket.send_json({"type": "error", "message": exc.detail})
            except Exception as exc:
                await websocket.send_json({"type": "error", "message": str(exc)})
    except WebSocketDisconnect:
        pass


# ---------------------------------------------------------------------------
# Static UI Mount + SPA Fallback
# ---------------------------------------------------------------------------

if UI_DIST_DIR.exists():
    assets_dir = UI_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def spa_fallback(full_path: str) -> FileResponse:
        if full_path.startswith("api/") or full_path == "ws":
            raise HTTPException(status_code=404, detail="Not found")
        candidate = UI_DIST_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        index_file = UI_DIST_DIR / "index.html"
        if index_file.exists():
            return FileResponse(index_file)
        raise HTTPException(status_code=404, detail="UI dist index.html not found")
