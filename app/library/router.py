"""FastAPI router for HarnessScan Studio harness library and CSV import/export."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path
from typing import Any, Dict, List

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from analysis.benchmark import compute_benchmark
from app.library.parser import (
    SYNTHETIC_CSV_HEADER,
    harness_to_flat_csv,
    parse_import_files,
)
from app.library.storage import (
    BUILTIN_LIBRARY_DIR,
    ROOT_DIR,
    delete_user_harness,
    get_all_library_items,
    save_user_harnesses,
)
from app.state import state
from contracts.models import HarnessSpec

LIBRARY_NOTICE = "Synthetic data, illustrative only, not OEM data"
TEMPLATE_DIR = BUILTIN_LIBRARY_DIR / "TEMPLATE"
FIXTURES_DIR = ROOT_DIR / "contracts" / "fixtures"

library_router = APIRouter(tags=["library"])


class CommitImportRequest(BaseModel):
    harnesses: List[Dict[str, Any]] = Field(default_factory=list)


def _resolve_any_harness(harness_id: str) -> tuple[HarnessSpec, Dict[str, Any]]:
    """Resolve a HarnessSpec + metadata from library, user library, sim.datasets, or fixtures."""
    for item in get_all_library_items(state.settings):
        if item["id"] == harness_id:
            spec = HarnessSpec.model_validate(item["spec"])
            return spec, {"car": item.get("car", ""), "tier_label": item.get("tier_label", "")}

    try:
        from app.industry.storage import get_library2_harnesses_map

        lib2 = get_library2_harnesses_map()
        if harness_id in lib2:
            return lib2[harness_id], {"car": "Public KBL Sample", "tier_label": "CC BY-SA 4.0"}
    except Exception:
        pass

    try:
        from sim.datasets import list_harnesses

        for h in list_harnesses():
            spec = HarnessSpec.model_validate(h)
            if spec.id == harness_id:
                return spec, {"car": "Reference", "tier_label": "Fixture"}
    except ImportError:
        pass

    if FIXTURES_DIR.exists():
        for path in sorted(FIXTURES_DIR.glob("*.json")):
            data = json.loads(path.read_text(encoding="utf-8"))
            spec = HarnessSpec.model_validate(data)
            if spec.id == harness_id:
                return spec, {"car": "Reference", "tier_label": "Fixture"}

    raise HTTPException(status_code=404, detail=f"Harness '{harness_id}' not found")


@library_router.get("/library")
def list_library() -> Dict[str, Any]:
    items = get_all_library_items(state.settings)
    return {
        "items": items,
        "notice": LIBRARY_NOTICE,
    }


@library_router.post("/library/import")
async def import_library_preview(files: List[UploadFile] = File(...)) -> Dict[str, Any]:
    file_tuples: List[tuple[str, bytes]] = []
    for f in files:
        content = await f.read()
        file_tuples.append((f.filename or "upload.csv", content))

    result = parse_import_files(file_tuples)
    for h in result["harnesses"]:
        spec = HarnessSpec.model_validate(h["spec"])
        h["benchmark"] = compute_benchmark(spec, state.settings).model_dump()
        h["is_builtin"] = False
        h["is_simulated"] = spec.is_simulated

    return result


@library_router.post("/library/import/commit")
def commit_library_import(req: CommitImportRequest) -> Dict[str, Any]:
    if not req.harnesses:
        raise HTTPException(status_code=400, detail="No harnesses provided to commit.")
    saved = save_user_harnesses(req.harnesses, state.settings)
    return {
        "committed": len(saved),
        "ids": [item["id"] for item in saved],
        "items": saved,
    }


@library_router.get("/library/template")
def download_template_zip() -> Response:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        if TEMPLATE_DIR.exists() and any(TEMPLATE_DIR.iterdir()):
            for path in sorted(TEMPLATE_DIR.rglob("*")):
                if path.is_file():
                    zf.write(path, arcname=path.relative_to(TEMPLATE_DIR).as_posix())
        else:
            zf.writestr(
                "harnesses.csv",
                f"{SYNTHETIC_CSV_HEADER}\n"
                "harness_id,name,car,tier_label,description,is_simulated\n"
                "sample_car_mid,Sample Car (Mid),Sample Car,Mid,Illustrative 3-connector harness,true\n",
            )
            zf.writestr(
                "connectors.csv",
                f"{SYNTHETIC_CSV_HEADER}\n"
                "harness_id,connector_id,name,cavity_count\n"
                "sample_car_mid,C1,C1 (ECU),4\n"
                "sample_car_mid,C2,C2 (Front),2\n"
                "sample_car_mid,C3,C3 (Rear),2\n",
            )
            zf.writestr(
                "wires.csv",
                f"{SYNTHETIC_CSV_HEADER}\n"
                "harness_id,wire_id,from_node,to_node,test_port_from,test_port_to,color,gauge_mm2,length_mm,net_name\n"
                "sample_car_mid,W1,C1.1,S1,,,Red,1.5,220,PWR_12V\n"
                "sample_car_mid,W2,S1,C2.1,,,Red,1.5,280,PWR_12V\n"
                "sample_car_mid,W3,S1,C3.1,,,Red,1.5,410,PWR_12V\n"
                "sample_car_mid,W4,C1.2,C2.2,,,Black,1.5,500,GND\n"
                "sample_car_mid,W5,C1.3,C3.2,,,Yellow,0.5,620,CAN_H\n",
            )
            zf.writestr(
                "flat_template.csv",
                f"{SYNTHETIC_CSV_HEADER}\n"
                "harness_id,car,tier_label,wire_id,from_node,to_node,color,gauge_mm2,length_mm,net_name\n"
                "sample_flat,Sample Car,Budget,W1,C1.1,C2.1,Red,1.5,450,PWR_12V\n"
                "sample_flat,Sample Car,Budget,W2,C1.2,C2.2,Black,1.5,480,GND\n",
            )

    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="harness_template.zip"'},
    )


@library_router.delete("/library/{harness_id}")
def delete_library_harness(harness_id: str) -> Dict[str, Any]:
    return delete_user_harness(harness_id)


@library_router.get("/harness/{harness_id}/csv")
def export_harness_csv(harness_id: str) -> Response:
    spec, meta = _resolve_any_harness(harness_id)
    csv_text = harness_to_flat_csv(spec, meta)
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{harness_id}.csv"'},
    )
