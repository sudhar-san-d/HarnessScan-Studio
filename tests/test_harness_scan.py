import json
import time
from fastapi.testclient import TestClient
from contracts.models import BenchmarkSettings, FaultConfig, FaultType
from sim.datasets import get_harness, relabel_harness
from sim.scanner import scan_harness
from analysis.matcher import match_harnesses
from analysis.faults import classify_faults
from analysis.benchmark import compute_benchmark, hand_calc_cost
from analysis.suggestions import generate_suggestions, apply_suggestion
from analysis.exporter import export_csv, export_json
from app.server import app


def test_10_of_10_scans_golden_a():
    golden = get_harness("golden_a")
    for seed in range(1, 11):
        res = scan_harness(golden, seed=seed)
        assert len(res.nets) == 7, f"seed {seed}: expected 7 nets, got {len(res.nets)}"
        splices = [n for n in res.nets if n.is_splice]
        assert len(splices) == 2, f"seed {seed}: expected 2 splices, got {len(splices)}"
        assert res.is_simulated is True


def test_50_random_relabellings_isomorphic():
    golden = get_harness("golden_a")
    for seed in range(100, 150):
        relabelled, _perm = relabel_harness(golden, seed=seed)
        match = match_harnesses(golden, relabelled)
        assert match.is_isomorphic is True, f"seed {seed} failed isomorphism"
        assert match.method == "VF2"
        assert len(match.pin_mapping) == 16


def test_competitor_b_matched_with_extras():
    golden = get_harness("golden_a")
    comp_b = get_harness("competitor_b")
    match = match_harnesses(golden, comp_b)
    assert match.overall_status.value in ("MATCHED_WITH_EXTRAS", "MATCHED")
    assert match.extra_wires_count >= 1
    assert len(match.pin_mapping) == 16


def test_planted_fault_matrix():
    golden = get_harness("golden_a")
    ref_nl = scan_harness(golden, seed=42)

    # OPEN
    nl_open = scan_harness(golden, faults=FaultConfig(open_wire_ids=["W5"]), seed=42)
    rep_open = classify_faults(ref_nl, nl_open, golden, golden)
    assert any(f.fault_type == FaultType.OPEN for f in rep_open.faults)

    # SHORT
    nl_short = scan_harness(golden, faults=FaultConfig(short_pin_pairs=[[2, 3]]), seed=42)
    rep_short = classify_faults(ref_nl, nl_short, golden, golden)
    assert any(f.fault_type == FaultType.SHORT for f in rep_short.faults)

    # SWAP
    nl_swap = scan_harness(golden, faults=FaultConfig(swap_pin_pairs=[[8, 9]]), seed=42)
    rep_swap = classify_faults(ref_nl, nl_swap, golden, golden)
    assert any(f.fault_type == FaultType.SWAP for f in rep_swap.faults)

    # EXTRA_SPLICE
    nl_splice = scan_harness(golden, faults=FaultConfig(extra_splice_pins=[[2, 8, 13]]), seed=42)
    rep_splice = classify_faults(ref_nl, nl_splice, golden, golden)
    assert any(f.fault_type in (FaultType.EXTRA_SPLICE, FaultType.SHORT) for f in rep_splice.faults)


def test_benchmark_within_10_pct_hand_calc():
    settings = BenchmarkSettings()
    for hid in ("golden_a", "competitor_b"):
        h = get_harness(hid)
        b = compute_benchmark(h, settings)
        hc = hand_calc_cost(h, settings)
        diff_pct = abs(b.total_cost_rs - hc) / hc * 100.0
        assert diff_pct < 10.0
        assert b.cost_diff_pct < 10.0


def test_suggestions_and_what_if():
    settings = BenchmarkSettings()
    comp_b = get_harness("competitor_b")
    b_before = compute_benchmark(comp_b, settings)
    sugs = generate_suggestions(comp_b, settings)
    assert len(sugs) >= 2
    updated_h, b_after = apply_suggestion(comp_b, sugs[0].id, settings)
    assert b_after.total_cost_rs < b_before.total_cost_rs


def test_exports_watermarked():
    settings = BenchmarkSettings()
    h = get_harness("golden_a")
    nl = scan_harness(h, seed=42)
    b = compute_benchmark(h, settings)
    rep = classify_faults(nl, nl, h, h)
    sugs = generate_suggestions(h, settings)
    csv_text = export_csv(h, nl, b, rep, sugs)
    json_text = export_json(h, nl, b, rep, sugs)
    assert "Simulated data" in csv_text
    data = json.loads(json_text)
    assert "Simulated data" in data.get("watermark", "")


def test_api_end_to_end_under_10s():
    client = TestClient(app)
    t0 = time.perf_counter()
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/harnesses").status_code == 200
    r_scan = client.post("/api/scan", json={"harness_id": "golden_a", "seed": 42})
    assert r_scan.status_code == 200
    r_cmp = client.post("/api/compare", json={"ref_id": "golden_a", "target_id": "competitor_b"})
    assert r_cmp.status_code == 200
    r_val = client.post("/api/validation/run")
    assert r_val.status_code == 200
    val_data = r_val.json()
    assert val_data["all_passed"] is True
    elapsed = time.perf_counter() - t0
    assert elapsed < 10.0
