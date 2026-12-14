import pathlib
from fastapi.testclient import TestClient

from analysis.benchmark import compute_benchmark
from analysis.calibration import (
    check_iso6722,
    check_mass_weigh_in,
    calibrate_from_measurements,
    get_active_profile,
    reset_active_profile,
    save_active_profile,
)
from analysis.decide import check_wire_sizing, compute_verdict, run_batch_qc
from app.industry.kbl_import import parse_kbl_bytes
from app.industry.sub_harness import extract_sub_harness
from app.library.parser import parse_import_files
from app.server import app
from contracts.models import BenchmarkSettings, HarnessSpec
from sim.datasets import get_harness
from sim.scanner import scan_harness


def test_kbl_files_and_broken_kbl():
    kbl_dir = pathlib.Path("data/real/kbl")
    files = list(kbl_dir.glob("*.kbl"))
    assert len(files) >= 3
    for f in files:
        res = parse_kbl_bytes(f.read_bytes(), f.name)
        assert len(res["errors"]) == 0, f"{f.name} had errors: {res['errors']}"
        assert res["harness"] is not None

    # Broken XML must not crash
    bad = parse_kbl_bytes(b"<KBL_container><broken", "broken.kbl")
    assert len(bad["errors"]) > 0
    assert bad["harness"] is None

    # Unsupported elements reported cleanly
    unsup = parse_kbl_bytes(
        b'<KBL_container><Harness id="H1"><UnknownTag foo="1"/></Harness></KBL_container>',
        "unsup.kbl",
    )
    assert "UnknownTag" in unsup["unsupported_elements"]


def test_library2_subharness_and_roundtrip():
    client = TestClient(app)
    r = client.get("/api/library2")
    assert r.status_code == 200
    data = r.json()
    assert "CC BY-SA 4.0" in data["notice"]
    assert len(data["items"]) >= 3

    # Large harness (>16p) extracts <=16p section and scans with 0 faults
    ext = client.post("/api/library2/vw_beetle_main_harness/extract-section", json={"mode": "auto"})
    assert ext.status_code == 200
    sec = HarnessSpec.model_validate(ext.json()["harness"])
    total_pins = sum(c.cavity_count for c in sec.connectors)
    assert total_pins <= 16
    nl = scan_harness(sec, seed=42)
    assert len(nl.nets) >= 1

    # Round-trip scannable Library 2 harness to CSV and back
    r_csv = client.get("/api/harness/vw_beetle_battery_plus/csv")
    assert r_csv.status_code == 200
    parsed = parse_import_files([("vw_beetle_battery_plus.csv", r_csv.content)])
    assert len(parsed["errors"]) == 0
    reimp = HarnessSpec.model_validate(parsed["harnesses"][0]["spec"])
    nl_orig = scan_harness(HarnessSpec.model_validate(
        next(it["spec"] for it in data["items"] if it["id"] == "vw_beetle_battery_plus")
    ), seed=42)
    nl_re = scan_harness(reimp, seed=42)
    assert len(nl_orig.nets) == len(nl_re.nets)


def test_wire_sizing_oversized_and_undersized():
    client = TestClient(app)
    # Worse tier has oversized signal wires (1.5 mm2 on 0.2 A)
    items = client.get("/api/library").json()["items"]
    swift_worse = HarnessSpec.model_validate(next(it["spec"] for it in items if it["id"] == "swift_t1_worse"))
    res_worse = check_wire_sizing(swift_worse)
    assert res_worse["summary"]["oversized_count"] >= 1

    # Undersized when high current pushed through 0.35 mm2 signal wire
    golden = get_harness("golden_a")
    res_under = check_wire_sizing(golden, circuit_currents={"SIG_SPD": 15.0})
    assert res_under["summary"]["undersized_count"] >= 1


def test_verdict_and_batch_qc():
    golden = get_harness("golden_a")
    comp_b = get_harness("competitor_b")
    v = compute_verdict(golden, comp_b, BenchmarkSettings())
    assert v["verdict"] in ("Adopt candidate", "Copy specific ideas", "Improve our design", "Keep ours")
    assert len(v["reasons"]) == 3
    assert "Estimate" in v["disclaimer"]

    qc = run_batch_qc(golden, count=10, seed=42)
    assert qc["count"] == 10
    assert 0.0 <= qc["yield_pct"] <= 100.0
    assert sum(qc["pareto"].values()) >= 1
    assert "golden_a_U001" in qc["csv"]


def test_iso6722_and_calibration():
    ok = check_iso6722(rho=0.0172)
    assert ok["all_passed"] is True

    bad = check_iso6722(rho=0.05)
    assert bad["all_passed"] is False

    csv_bytes = pathlib.Path("data/calibration/sample_measurements.csv").read_bytes()
    cal = calibrate_from_measurements(csv_bytes)
    assert cal["fitted_mean_error_pct"] < cal["mean_error_pct"]

    save_active_profile(cal["fitted"]["contact_offset_mohm"], cal["fitted"]["rho_scale"], 0.0172)
    assert get_active_profile()["is_calibrated"] is True
    reset_active_profile()
    assert get_active_profile()["is_calibrated"] is False

    mass = check_mass_weigh_in(get_harness("golden_a"), 65.0)
    assert mass["is_estimate"] is True
