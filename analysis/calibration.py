"""Calibration checks (ISO 6722 resistance limits, measurement fitting, and mass weigh-in)."""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

from analysis.benchmark import compute_benchmark
from contracts.models import BenchmarkSettings, HarnessSpec

ROOT_DIR = Path(__file__).resolve().parent.parent
CALIBRATION_DIR = ROOT_DIR / "data" / "calibration"
ISO6722_PATH = CALIBRATION_DIR / "iso6722.json"
SAMPLE_MEASUREMENTS_PATH = CALIBRATION_DIR / "sample_measurements.csv"
ACTIVE_PROFILE_PATH = CALIBRATION_DIR / "active_profile.json"
FIXTURES_DIR = ROOT_DIR / "contracts" / "fixtures"


def check_iso6722(rho: float = 0.0172) -> dict[str, Any]:
    """Compare model DC resistance per meter against editable ISO 6722 limits."""
    data = json.loads(ISO6722_PATH.read_text(encoding="utf-8"))
    limits: Dict[str, float] = data.get("limits_mohm_per_m", {})

    rows: List[Dict[str, Any]] = []
    all_passed = True
    for gauge_str, limit_mohm_m in sorted(limits.items(), key=lambda kv: float(kv[0])):
        gauge_mm2 = float(gauge_str)
        model_mohm_m = (rho / gauge_mm2) * 1000.0
        margin_pct = ((limit_mohm_m - model_mohm_m) / limit_mohm_m) * 100.0
        passed = model_mohm_m <= limit_mohm_m
        if not passed:
            all_passed = False
        rows.append(
            {
                "gauge_mm2": gauge_mm2,
                "limit_mohm_m": round(limit_mohm_m, 3),
                "model_mohm_m": round(model_mohm_m, 3),
                "margin_pct": round(margin_pct, 2),
                "passed": passed,
            }
        )

    return {
        "note": data.get("note", ""),
        "reference_temp_c": data.get("reference_temp_c", 20),
        "rho": rho,
        "all_passed": all_passed,
        "rows": rows,
    }


def _load_known_harnesses() -> Dict[str, HarnessSpec]:
    """Load fixture/dataset harnesses for looking up wire gauge and length."""
    harnesses: Dict[str, HarnessSpec] = {}
    if FIXTURES_DIR.exists():
        for path in sorted(FIXTURES_DIR.glob("*.json")):
            spec = HarnessSpec.model_validate(
                json.loads(path.read_text(encoding="utf-8"))
            )
            harnesses[spec.id] = spec
    try:
        from sim.datasets import list_harnesses

        for item in list_harnesses():
            spec = HarnessSpec.model_validate(item)
            harnesses[spec.id] = spec
    except ImportError:
        pass
    return harnesses


def _find_wire_params(
    harness: Optional[HarnessSpec],
    pair_from: int,
    pair_to: int,
    fallback_length_mm: float,
) -> Tuple[float, float]:
    """Return (gauge_mm2, length_mm) for a pin pair in a harness, or sensible defaults."""
    if harness is not None:
        for w in harness.wires:
            if (w.from_pin == pair_from and w.to_pin == pair_to) or (
                w.from_pin == pair_to and w.to_pin == pair_from
            ):
                length = fallback_length_mm if fallback_length_mm > 0 else w.length_mm
                return w.gauge_mm2, length
    return 1.0, (fallback_length_mm if fallback_length_mm > 0 else 500.0)


def calibrate_from_measurements(
    csv_bytes: bytes,
    base_rho: float = 0.0172,
    base_contact_mohm: float = 12.5,
) -> dict[str, Any]:
    """Compare simulated vs measured pair resistances and fit (contact_offset_mohm, rho_scale)."""
    text = csv_bytes.decode("utf-8-sig")
    filtered_lines = [
        line
        for line in text.splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    reader = csv.DictReader(io.StringIO("\n".join(filtered_lines)))

    harnesses = _load_known_harnesses()
    records: List[Dict[str, Any]] = []
    x_wire_r: List[float] = []
    y_meas_r: List[float] = []

    for row in reader:
        harness_id = (row.get("harness_id") or "golden_a").strip()
        p_from = int(row["pair_from"])
        p_to = int(row["pair_to"])
        meas_ohm = float(row["measured_ohm"])
        meas_mass_g = float(row.get("measured_mass_g") or 0.0)
        meas_len_mm = float(row.get("measured_length_mm") or 0.0)

        harness = harnesses.get(harness_id)
        gauge_mm2, length_mm = _find_wire_params(harness, p_from, p_to, meas_len_mm)
        r_wire_base = base_rho * (length_mm / 1000.0) / gauge_mm2
        sim_base_ohm = r_wire_base + (base_contact_mohm / 1000.0)
        err_pct = (
            abs(sim_base_ohm - meas_ohm) / meas_ohm * 100.0 if meas_ohm > 0 else 0.0
        )

        x_wire_r.append(r_wire_base)
        y_meas_r.append(meas_ohm)
        records.append(
            {
                "harness_id": harness_id,
                "pair_from": p_from,
                "pair_to": p_to,
                "gauge_mm2": gauge_mm2,
                "length_mm": length_mm,
                "measured_mass_g": meas_mass_g,
                "measured_ohm": round(meas_ohm, 5),
                "r_wire_base": r_wire_base,
                "sim_base_ohm": round(sim_base_ohm, 5),
                "error_pct": round(err_pct, 2),
            }
        )

    if not records:
        raise ValueError("No measurement rows found in CSV.")

    x_arr = np.array(x_wire_r, dtype=float)
    y_arr = np.array(y_meas_r, dtype=float)

    if len(records) >= 2 and float(np.var(x_arr)) > 1e-12:
        slope, intercept = np.polyfit(x_arr, y_arr, 1)
        rho_scale = float(np.clip(slope, 0.5, 2.0))
        contact_offset_mohm = max(0.0, float(intercept) * 1000.0)
    else:
        rho_scale = 1.0
        contact_offset_mohm = max(0.0, float(np.mean(y_arr - x_arr)) * 1000.0)

    rho_scale = round(rho_scale, 4)
    contact_offset_mohm = round(contact_offset_mohm, 3)

    scatter: List[Dict[str, Any]] = []
    base_errors: List[float] = []
    fitted_errors: List[float] = []

    for rec in records:
        sim_fitted_ohm = (
            rho_scale * rec["r_wire_base"] + (contact_offset_mohm / 1000.0)
        )
        fitted_err_pct = (
            abs(sim_fitted_ohm - rec["measured_ohm"]) / rec["measured_ohm"] * 100.0
            if rec["measured_ohm"] > 0
            else 0.0
        )
        rec["sim_fitted_ohm"] = round(sim_fitted_ohm, 5)
        rec["fitted_error_pct"] = round(fitted_err_pct, 2)
        del rec["r_wire_base"]

        base_errors.append(rec["error_pct"])
        fitted_errors.append(rec["fitted_error_pct"])
        scatter.append(
            {
                "pair": f"{rec['pair_from']}->{rec['pair_to']}",
                "measured_ohm": rec["measured_ohm"],
                "sim_base_ohm": rec["sim_base_ohm"],
                "sim_fitted_ohm": rec["sim_fitted_ohm"],
            }
        )

    return {
        "note": "Estimated calibration fit from measurements (verify against bench fixture).",
        "is_estimate": True,
        "count": len(records),
        "base": {
            "base_rho": base_rho,
            "base_contact_mohm": base_contact_mohm,
        },
        "mean_error_pct": round(float(np.mean(base_errors)), 2),
        "max_error_pct": round(float(np.max(base_errors)), 2),
        "fitted_mean_error_pct": round(float(np.mean(fitted_errors)), 2),
        "fitted_max_error_pct": round(float(np.max(fitted_errors)), 2),
        "fitted": {
            "contact_offset_mohm": contact_offset_mohm,
            "rho_scale": rho_scale,
            "effective_rho": round(base_rho * rho_scale, 6),
        },
        "rows": records,
        "scatter": scatter,
    }


def check_mass_weigh_in(
    harness: HarnessSpec, measured_total_g: float
) -> dict[str, Any]:
    """Compare measured total harness mass against modeled copper mass and estimate non-copper gap."""
    bench = compute_benchmark(harness, BenchmarkSettings())
    copper_mass_g = bench.copper_mass_g
    diff_g = measured_total_g - copper_mass_g
    diff_pct = (diff_g / copper_mass_g * 100.0) if copper_mass_g > 0 else 0.0

    # Explicit assumptions for non-copper mass breakdown
    assumed_insulation_g = copper_mass_g * 0.28
    assumed_connector_g = len(harness.connectors) * 8.5
    assumed_non_copper_g = assumed_insulation_g + assumed_connector_g
    estimated_total_g = copper_mass_g + assumed_non_copper_g
    unexplained_gap_g = measured_total_g - estimated_total_g

    return {
        "harness_id": harness.id,
        "measured_total_g": round(measured_total_g, 2),
        "copper_mass_g": round(copper_mass_g, 2),
        "diff_g": round(diff_g, 2),
        "diff_pct": round(diff_pct, 2),
        "estimated_insulation_g": round(assumed_insulation_g, 2),
        "estimated_connector_g": round(assumed_connector_g, 2),
        "estimated_total_g": round(estimated_total_g, 2),
        "unexplained_gap_g": round(unexplained_gap_g, 2),
        "is_estimate": True,
        "assumption": (
            "Estimate/assumption: non-copper mass assumes ~28% insulation-to-copper "
            "mass ratio and ~8.5 g per connector housing/terminals."
        ),
    }


def get_active_profile() -> dict[str, Any]:
    """Return the active calibration profile from disk, or defaults."""
    if ACTIVE_PROFILE_PATH.exists():
        return json.loads(ACTIVE_PROFILE_PATH.read_text(encoding="utf-8"))
    return {
        "is_calibrated": False,
        "base_rho": 0.0172,
        "rho_scale": 1.0,
        "effective_rho": 0.0172,
        "contact_offset_mohm": 12.5,
        "note": "Default uncalibrated simulation parameters",
    }


def save_active_profile(
    contact_offset_mohm: float,
    rho_scale: float,
    base_rho: float = 0.0172,
) -> dict[str, Any]:
    """Persist fitted calibration parameters to data/calibration/active_profile.json."""
    CALIBRATION_DIR.mkdir(parents=True, exist_ok=True)
    profile = {
        "is_calibrated": True,
        "base_rho": base_rho,
        "rho_scale": round(rho_scale, 4),
        "effective_rho": round(base_rho * rho_scale, 6),
        "contact_offset_mohm": round(contact_offset_mohm, 3),
        "note": "Active fitted calibration profile (estimate from sample/uploaded measurements)",
    }
    ACTIVE_PROFILE_PATH.write_text(json.dumps(profile, indent=2), encoding="utf-8")
    return profile


def reset_active_profile() -> dict[str, Any]:
    """Reset active calibration profile by removing active_profile.json."""
    if ACTIVE_PROFILE_PATH.exists():
        ACTIVE_PROFILE_PATH.unlink()
    return get_active_profile()
