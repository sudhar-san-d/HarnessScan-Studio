import io
import zipfile
from fastapi.testclient import TestClient

from app.library.parser import parse_import_files
from app.server import app
from analysis.benchmark import compute_benchmark
from contracts.models import BenchmarkSettings, HarnessSpec
from sim.scanner import scan_harness


def test_library_25_harnesses_scan_and_compare():
    client = TestClient(app)
    r = client.get("/library")
    assert r.status_code == 200
    data = r.json()
    assert "Synthetic data" in data["notice"]
    items = data["items"]
    assert len(items) >= 25

    builtin_items = [it for it in items if it["is_builtin"]]
    assert len(builtin_items) == 25
    for it in builtin_items:
        hid = it["id"]
        sr = client.post("/api/scan", json={"harness_id": hid, "seed": 42})
        assert sr.status_code == 200
        sdata = sr.json()
        assert sdata["faults"]["total_faults"] == 0, f"{hid} had faults: {sdata['faults']}"
        assert len(sdata["netlist"]["nets"]) == 7

    # Compare Worse vs Best for same car -> matched, clear copper/cost delta
    cr = client.post("/api/compare", json={"ref_id": "swift_t5_best", "target_id": "swift_t1_worse"})
    assert cr.status_code == 200
    cdata = cr.json()
    assert cdata["bench_b"]["copper_mass_g"] > cdata["bench_a"]["copper_mass_g"]
    assert cdata["bench_b"]["total_cost_rs"] > cdata["bench_a"]["total_cost_rs"]

    # Compare same tier across two cars (different pin numbering) -> matched
    cr2 = client.post("/api/compare", json={"ref_id": "swift_t5_best", "target_id": "creta_t5_best"})
    assert cr2.status_code == 200
    assert cr2.json()["match"]["is_isomorphic"] is True


def test_csv_loader_validation_and_errors():
    # 1. Broken node C9.2 in 3-file CSV
    h_csv = b"harness_id,car,model_year,tier_rank,tier_label,description,source,notes\nbad_1,TestCar,2025,3,T3 Good,desc,synthetic,\n"
    c_csv = b"harness_id,connector_id,name,cavity_count,cost_inr\nbad_1,C1,ECU,2,45\n"
    w_csv = b"harness_id,wire_id,from_node,to_node,color,gauge_mm2,length_mm,net_name,test_port_from,test_port_to\nbad_1,W1,C1.1,C9.2,Red,0.5,300,PWR_12V,P1,P2\n"
    res_bad = parse_import_files([("harnesses.csv", h_csv), ("connectors.csv", c_csv), ("wires.csv", w_csv)])
    assert any("C9.2" in e["message"] for e in res_bad["errors"])

    # 2. >16 test points rejected
    rows = ["harness_id,car,tier_label,wire_id,from_node,to_node,color,gauge_mm2,length_mm,net_name"]
    for idx in range(1, 18):
        rows.append(f"big_1,BigCar,T3 Good,W{idx},C1.{idx},C2.1,Red,0.5,300,NET_{idx}")
    res_17 = parse_import_files([("big.csv", ("\n".join(rows)).encode("utf-8"))])
    assert len(res_17["errors"]) > 0
    assert len(res_17["harnesses"]) == 0

    # 3. Oversized (> 2 MB) rejected
    oversized = b"x" * (2 * 1024 * 1024 + 10)
    res_big = parse_import_files([("huge.csv", oversized)])
    assert len(res_big["errors"]) > 0

    # 4. Valid flat CSV with missing gauge/length -> soft warnings + defaults
    valid_flat = (
        "harness_id,car,tier_label,wire_id,from_node,to_node,color,gauge_mm2,length_mm,net_name\n"
        "custom_1,TestCar,T4 Better,W1,C1.1,C2.1,Red,,,PWR_12V\n"
        "custom_1,TestCar,T4 Better,W2,C1.2,C2.2,Black,1.0,400,GND\n"
    ).encode("utf-8")
    res_ok = parse_import_files([("valid.csv", valid_flat)])
    assert len(res_ok["errors"]) == 0
    assert len(res_ok["harnesses"]) == 1
    assert len(res_ok["warnings"]) >= 1


def test_csv_roundtrip_identical_netlist_and_benchmark():
    client = TestClient(app)
    r_csv = client.get("/harness/swift_t5_best/csv")
    assert r_csv.status_code == 200
    assert "Synthetic data" in r_csv.text

    parsed = parse_import_files([("swift_t5_best.csv", r_csv.content)])
    assert len(parsed["errors"]) == 0
    assert len(parsed["harnesses"]) == 1
    item0 = parsed["harnesses"][0]
    spec_dict = item0.get("spec") or item0.get("harness") or item0
    reimported = HarnessSpec.model_validate(spec_dict)

    orig_items = [it for it in client.get("/library").json()["items"] if it["id"] == "swift_t5_best"]
    assert len(orig_items) == 1

    nl_re = scan_harness(reimported, seed=42)
    assert len(nl_re.nets) == 7
    b_re = compute_benchmark(reimported, BenchmarkSettings())
    assert abs(b_re.copper_mass_g - orig_items[0]["benchmark"]["copper_mass_g"]) < 0.05
    assert abs(b_re.total_cost_rs - orig_items[0]["benchmark"]["total_cost_rs"]) < 0.05


def test_template_zip_endpoint():
    client = TestClient(app)
    r = client.get("/api/library/template")
    assert r.status_code == 200
    zf = zipfile.ZipFile(io.BytesIO(r.content))
    names = set(zf.namelist())
    assert {"harnesses.csv", "connectors.csv", "wires.csv"}.issubset(names)
