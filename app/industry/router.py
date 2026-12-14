"""FastAPI router for Industry KBL import, Library 2, and sub-harness extraction."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from analysis.benchmark import compute_benchmark
from app.industry.kbl_import import parse_kbl_import_files
from app.industry.storage import (
    LIBRARY2_NOTICE,
    delete_user_library2_harness,
    get_all_library2_items,
    get_library2_harnesses_map,
    register_extracted_section,
    save_user_library2_harnesses,
)
from app.industry.sub_harness import extract_sub_harness
from app.state import state
from contracts.models import HarnessSpec

industry_router = APIRouter(tags=["industry"])


class KblCommitRequest(BaseModel):
    harnesses: List[Dict[str, Any]] = Field(default_factory=list)


class ExtractSectionRequest(BaseModel):
    mode: str = "auto"
    connector_ids: Optional[List[str]] = None
    net_names: Optional[List[str]] = None


@industry_router.get("/library2")
def list_library2() -> Dict[str, Any]:
    items = get_all_library2_items(state.settings)
    return {
        "items": items,
        "notice": LIBRARY2_NOTICE,
    }


@industry_router.post("/industry/kbl/import")
async def import_kbl_preview(files: List[UploadFile] = File(...)) -> Dict[str, Any]:
    file_tuples: List[tuple[str, bytes]] = []
    for f in files:
        content = await f.read()
        file_tuples.append((f.filename or "upload.kbl", content))

    result = parse_kbl_import_files(file_tuples)
    for h in result["harnesses"]:
        spec = HarnessSpec.model_validate(h["spec"])
        pins = sum(c.cavity_count for c in spec.connectors)
        h["benchmark"] = compute_benchmark(spec, state.settings).model_dump()
        h["is_builtin"] = False
        h["is_simulated"] = spec.is_simulated
        h["pin_count"] = pins
        h["scannable"] = pins <= 16

    return result


@industry_router.post("/industry/kbl/commit")
def commit_kbl_import(req: KblCommitRequest) -> Dict[str, Any]:
    if not req.harnesses:
        raise HTTPException(status_code=400, detail="No harnesses provided to commit.")
    saved = save_user_library2_harnesses(req.harnesses, state.settings)
    return {
        "committed": len(saved),
        "ids": [item["id"] for item in saved],
        "items": saved,
    }


@industry_router.delete("/library2/{harness_id}")
def delete_library2_harness(harness_id: str) -> Dict[str, Any]:
    return delete_user_library2_harness(harness_id)


@industry_router.post("/library2/{harness_id}/extract-section")
def extract_library2_section(
    harness_id: str,
    req: Optional[ExtractSectionRequest] = Body(default=None),
) -> Dict[str, Any]:
    harnesses = get_library2_harnesses_map()
    if harness_id not in harnesses:
        raise HTTPException(status_code=404, detail=f"Library 2 harness '{harness_id}' not found")

    parent_spec = harnesses[harness_id]
    params = req or ExtractSectionRequest()
    extracted = extract_sub_harness(
        parent_spec,
        mode=params.mode,
        connector_ids=params.connector_ids,
        net_names=params.net_names,
    )
    sec_spec = HarnessSpec.model_validate(extracted["harness"])
    register_extracted_section(sec_spec)
    extracted["benchmark"] = compute_benchmark(sec_spec, state.settings).model_dump()
    return extracted
