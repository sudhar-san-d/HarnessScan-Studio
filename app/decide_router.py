"""FastAPI router for Part C (Decision Features) and Part E2 (Calibration)."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

from analysis.calibration import (
    SAMPLE_MEASUREMENTS_PATH,
    calibrate_from_measurements,
    check_iso6722,
    check_mass_weigh_in,
    get_active_profile,
    reset_active_profile,
    save_active_profile,
)
from analysis.decide import check_wire_sizing, compute_verdict, run_batch_qc
from app.library.router import _resolve_any_harness
from app.state import state
from contracts.models import BenchmarkSettings, HarnessSpec

decide_router = APIRouter(tags=["decide", "calibration"])


class VerdictRequest(BaseModel):
    ref_id: Optional[str] = None
    candidate_id: Optional[str] = None
    ref_harness_id: Optional[str] = None
    target_id: Optional[str] = None
    target_harness_id: Optional[str] = None
    settings: Optional[BenchmarkSettings] = None

    def resolved_ids(self) -> tuple[str, str]:
        ref = self.ref_id or self.ref_harness_id or "golden_a"
        cand = (
            self.candidate_id
            or self.target_id
            or self.target_harness_id
            or "competitor_b"
        )
        return ref, cand


class WireSizingRequest(BaseModel):
    harness_id: str = "golden_a"
    circuit_currents: Optional[Dict[str, float]] = None
    rho: float = 0.0172
    drop_limit_pct: float = 3.0
    system_v: float = 12.0


class BatchQCRequest(BaseModel):
    harness_id: str = "golden_a"
    count: int = Field(default=10, ge=1, le=200)
    seed: int = 42


class CalibrationApplyRequest(BaseModel):
    contact_offset_mohm: float = Field(ge=0.0)
    rho_scale: float = Field(gt=0.0)
    base_rho: float = Field(default=0.0172, gt=0.0)


class MassCheckRequest(BaseModel):
    harness_id: str = "golden_a"
    measured_total_g: float = Field(gt=0.0)


def _get_harness(harness_id: str) -> HarnessSpec:
    if state.active_harness is not None and state.active_harness.id == harness_id:
        return state.active_harness
    spec, _ = _resolve_any_harness(harness_id)
    return spec


@decide_router.post("/decide/verdict")
def post_decide_verdict(req: VerdictRequest) -> Dict[str, Any]:
    ref_id, cand_id = req.resolved_ids()
    ref_spec = _get_harness(ref_id)
    cand_spec = _get_harness(cand_id)
    return compute_verdict(ref_spec, cand_spec, req.settings or state.settings)


@decide_router.post("/decide/wire-sizing")
def post_decide_wire_sizing(req: WireSizingRequest) -> Dict[str, Any]:
    spec = _get_harness(req.harness_id)
    return check_wire_sizing(
        harness=spec,
        circuit_currents=req.circuit_currents,
        rho=req.rho,
        drop_limit_pct=req.drop_limit_pct,
        system_v=req.system_v,
        settings=state.settings,
    )


@decide_router.post("/decide/batch-qc")
def post_decide_batch_qc(req: BatchQCRequest) -> Dict[str, Any]:
    spec = _get_harness(req.harness_id)
    return run_batch_qc(harness=spec, count=req.count, seed=req.seed)


@decide_router.get("/calibration/iso6722")
def get_calibration_iso6722(rho: float = 0.0172) -> Dict[str, Any]:
    if rho <= 0:
        raise HTTPException(status_code=400, detail="rho must be positive")
    res = check_iso6722(rho=rho)
    res["active_profile"] = get_active_profile()
    return res


@decide_router.post("/calibration/measure")
async def post_calibration_measure(request: Request) -> Dict[str, Any]:
    content_type = (request.headers.get("content-type") or "").lower()
    base_rho = 0.0172
    base_contact_mohm = 12.5
    csv_bytes: Optional[bytes] = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        upload = form.get("file")
        if isinstance(upload, UploadFile):
            csv_bytes = await upload.read()
        if "base_rho" in form:
            base_rho = float(form["base_rho"])
        if "base_contact_mohm" in form:
            base_contact_mohm = float(form["base_contact_mohm"])
    else:
        body_bytes = await request.body()
        if body_bytes:
            payload = await request.json()
            if isinstance(payload, dict):
                base_rho = float(payload.get("base_rho", base_rho))
                base_contact_mohm = float(
                    payload.get("base_contact_mohm", base_contact_mohm)
                )
                csv_text = payload.get("csv_text")
                if isinstance(csv_text, str) and csv_text.strip():
                    csv_bytes = csv_text.encode("utf-8")

    if csv_bytes is None:
        if not SAMPLE_MEASUREMENTS_PATH.exists():
            raise HTTPException(
                status_code=404, detail="Sample measurements CSV not found"
            )
        csv_bytes = SAMPLE_MEASUREMENTS_PATH.read_bytes()

    try:
        return calibrate_from_measurements(
            csv_bytes=csv_bytes,
            base_rho=base_rho,
            base_contact_mohm=base_contact_mohm,
        )
    except (ValueError, KeyError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid CSV data: {exc}") from exc


@decide_router.post("/calibration/apply")
def post_calibration_apply(req: CalibrationApplyRequest) -> Dict[str, Any]:
    profile = save_active_profile(
        contact_offset_mohm=req.contact_offset_mohm,
        rho_scale=req.rho_scale,
        base_rho=req.base_rho,
    )
    return {"status": "applied", "profile": profile}


@decide_router.post("/calibration/reset")
def post_calibration_reset() -> Dict[str, Any]:
    profile = reset_active_profile()
    return {"status": "reset", "profile": profile}


@decide_router.post("/calibration/mass-check")
def post_calibration_mass_check(req: MassCheckRequest) -> Dict[str, Any]:
    spec = _get_harness(req.harness_id)
    return check_mass_weigh_in(harness=spec, measured_total_g=req.measured_total_g)
