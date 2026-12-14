"""Tests for KBL 2.4 parser, Library 2 storage, sub-harness extractor, and industry endpoints."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.industry.kbl_import import MAX_KBL_BYTES, parse_kbl_bytes
from app.industry.sub_harness import extract_sub_harness
from app.server import app
from contracts.models import HarnessSpec

ROOT_DIR = Path(__file__).resolve().parent.parent
KBL_DIR = ROOT_DIR / "data" / "real" / "kbl"


def test_builtin_kbl_samples_parse_exact_counts() -> None:
    expected = {
        "vw_beetle_battery_plus.kbl": {"connectors": 3, "pins": 8, "wires": 6, "splices": 1, "scannable": True},
        "vw_beetle_generator.kbl": {"connectors": 3, "pins": 10, "wires": 8, "splices": 1, "scannable": True},
        "vw_beetle_main_harness.kbl": {"connectors": 4, "pins": 22, "wires": 16, "splices": 2, "scannable": False},
    }
    for fname, exp in expected.items():
        res = parse_kbl_bytes((KBL_DIR / fname).read_bytes(), filename=fname)
        assert res["errors"] == [], f"{fname} had errors: {res['errors']}"
        assert res["harness"] is not None
        assert res["report"]["connectors"] == exp["connectors"]
        assert res["report"]["pins"] == exp["pins"]
        assert res["report"]["wires"] == exp["wires"]
        assert res["report"]["splices"] == exp["splices"]
        assert res["meta"]["scannable"] is exp["scannable"]


def test_kbl_parser_rejects_xxe_and_malformed_and_oversized() -> None:
    xxe = b"""<?xml version="1.0"?>
    <!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
    <KBL_container><Harness id="h1"><Description>&xxe;</Description></Harness></KBL_container>"""
    res_xxe = parse_kbl_bytes(xxe, "xxe.kbl")
    assert res_xxe["harness"] is None
    assert len(res_xxe["errors"]) == 1

    res_bad = parse_kbl_bytes(b"<KBL_container><unclosed>", "bad.kbl")
    assert res_bad["harness"] is None
    assert len(res_bad["errors"]) == 1

    res_big = parse_kbl_bytes(b"x" * (MAX_KBL_BYTES + 1), "big.kbl")
    assert res_big["harness"] is None
    assert "20 MB" in res_big["errors"][0]


def test_kbl_parser_defaults_and_unsupported_elements() -> None:
    minimal_kbl = b"""<?xml version="1.0" encoding="UTF-8"?>
    <KBL_container version_id="2.4">
      <Harness id="min_h">
        <Routing>ignored_3d</Routing>
        <Connector_occurrence id="C1"><Id>C1</Id><Contact_point id="cp1"><Id>1</Id></Contact_point></Connector_occurrence>
        <Connector_occurrence id="C2"><Id>C2</Id><Contact_point id="cp2"><Id>1</Id></Contact_point></Connector_occurrence>
        <Wire_occurrence id="W1"><Wire_number>W1</Wire_number></Wire_occurrence>
        <Connection id="c1">
          <Signal_name>SIG_A</Signal_name>
          <Wire>W1</Wire>
          <Extremities><Contact_point>cp1</Contact_point></Extremities>
          <Extremities><Contact_point>cp2</Contact_point></Extremities>
        </Connection>
      </Harness>
    </KBL_container>"""
    res = parse_kbl_bytes(minimal_kbl, "minimal.kbl")
    assert res["errors"] == []
    assert "Routing" in res["unsupported_elements"]
    assert res["report"]["unsupported_elements"] == 1
    assert len(res["warnings"]) == 3  # missing gauge, length, colour
    wire = res["harness"]["wires"][0]
    assert wire["gauge_mm2"] == 0.5
    assert wire["length_mm"] == 300.0
    assert wire["color"] == "Gray"


def test_extract_sub_harness_modes() -> None:
    main_res = parse_kbl_bytes((KBL_DIR / "vw_beetle_main_harness.kbl").read_bytes(), "vw_beetle_main_harness.kbl")
    main_spec = HarnessSpec.model_validate(main_res["harness"])

    auto_sec = extract_sub_harness(main_spec, mode="auto")
    assert auto_sec["pin_count"] <= 16
    assert auto_sec["parent_id"] == "vw_beetle_main_harness"
    assert auto_sec["harness"]["id"] == "vw_beetle_main_harness__sec"
    assert "/ section:" in auto_sec["harness"]["name"]

    conn_sec = extract_sub_harness(main_spec, mode="connectors", connector_ids=["C1", "C3"])
    assert conn_sec["pin_count"] == 12
    assert conn_sec["section_label"] == "C1+C3"

    net_sec = extract_sub_harness(main_spec, mode="nets", net_names=["TERM_30", "IGN_COIL_15"])
    assert 2 <= net_sec["pin_count"] <= 16


def test_industry_router_endpoints_and_bench_scan() -> None:
    client = TestClient(app)

    # 1. GET /api/library2
    r_list = client.get("/api/library2")
    assert r_list.status_code == 200
    body = r_list.json()
    assert "CC BY-SA 4.0" in body["notice"]
    ids = {item["id"] for item in body["items"]}
    assert {"vw_beetle_battery_plus", "vw_beetle_generator", "vw_beetle_main_harness"}.issubset(ids)

    # 2. Cannot delete built-in
    r_del_builtin = client.delete("/api/library2/vw_beetle_battery_plus")
    assert r_del_builtin.status_code == 403

    # 3. Import ZIP -> Commit -> Delete
    sample_kbl = b"""<?xml version="1.0" encoding="UTF-8"?>
    <KBL_container version_id="2.4">
      <Harness id="test_user_kbl_h1">
        <Connector_occurrence id="C1"><Id>C1</Id><Contact_point id="p1"><Id>1</Id></Contact_point></Connector_occurrence>
        <Connector_occurrence id="C2"><Id>C2</Id><Contact_point id="p2"><Id>1</Id></Contact_point></Connector_occurrence>
        <Wire_occurrence id="W1"><Wire_number>W1</Wire_number></Wire_occurrence>
        <Connection id="c1"><Signal_name>TEST_NET</Signal_name><Wire>W1</Wire>
          <Extremities><Contact_point>p1</Contact_point></Extremities>
          <Extremities><Contact_point>p2</Contact_point></Extremities>
        </Connection>
      </Harness>
    </KBL_container>"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("test_user.kbl", sample_kbl)

    r_imp = client.post(
        "/api/industry/kbl/import",
        files=[("files", ("test_user.zip", buf.getvalue(), "application/zip"))],
    )
    assert r_imp.status_code == 200
    imp_data = r_imp.json()
    assert len(imp_data["harnesses"]) == 1

    r_com = client.post("/api/industry/kbl/commit", json={"harnesses": imp_data["harnesses"]})
    assert r_com.status_code == 200
    assert "test_user_kbl_h1" in r_com.json()["ids"]

    r_del = client.delete("/api/library2/test_user_kbl_h1")
    assert r_del.status_code == 200

    # 4. Extract <=16p section from 22p main harness and scan it on Bench
    r_ext = client.post("/api/library2/vw_beetle_main_harness/extract-section", json={"mode": "auto"})
    assert r_ext.status_code == 200
    ext_data = r_ext.json()
    assert ext_data["pin_count"] <= 16
    assert ext_data["harness"]["id"] == "vw_beetle_main_harness__sec"

    r_scan_sec = client.post("/api/scan", json={"harness_id": "vw_beetle_main_harness__sec", "seed": 42})
    assert r_scan_sec.status_code == 200
    assert r_scan_sec.json()["netlist"]["harness_id"] == "vw_beetle_main_harness__sec"

    # 5. Scan scannable KBL sample directly
    r_scan_batt = client.post("/api/scan", json={"harness_id": "vw_beetle_battery_plus", "seed": 42})
    assert r_scan_batt.status_code == 200
    assert r_scan_batt.json()["netlist"]["harness_id"] == "vw_beetle_battery_plus"
