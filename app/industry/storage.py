"""Storage, conversion, and caching for Library 2 (real/KBL harnesses & extracted sections)."""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import HTTPException

from analysis.benchmark import compute_benchmark
from app.industry.kbl_import import parse_kbl_bytes
from contracts.models import BenchmarkSettings, HarnessSpec

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
REAL_KBL_DIR = ROOT_DIR / "data" / "real" / "kbl"
LIBRARY2_REAL_DIR = ROOT_DIR / "data" / "library2_real"
USER_LIBRARY2_DIR = ROOT_DIR / "data" / "user_library2"
USER_LIBRARY2_FILE = USER_LIBRARY2_DIR / "library2.json"

LIBRARY2_NOTICE = (
    "Public sample data (prostep ivip ECAD WIKI, CC BY-SA 4.0). "
    "Test data, not a production design."
)
LIBRARY2_LICENCE = "CC BY-SA 4.0"

# Session cache for extracted <=16p sub-harness sections so they can be scanned on Bench
_EXTRACTED_SECTIONS_CACHE: Dict[str, HarnessSpec] = {}


def register_extracted_section(spec: HarnessSpec) -> None:
    """Register an extracted <=16p HarnessSpec in the session cache."""
    _EXTRACTED_SECTIONS_CACHE[spec.id] = spec


def get_extracted_sections_cache() -> Dict[str, HarnessSpec]:
    """Return all session-cached extracted sub-harness sections."""
    return dict(_EXTRACTED_SECTIONS_CACHE)


def _pin_count(spec: HarnessSpec) -> int:
    return sum(c.cavity_count for c in spec.connectors)


def _enrich_library2_item(
    spec: HarnessSpec,
    meta: Dict[str, Any],
    is_builtin: bool,
    source_info: Optional[Dict[str, Any]] = None,
    settings: Optional[BenchmarkSettings] = None,
) -> Dict[str, Any]:
    bench_settings = settings or BenchmarkSettings()
    benchmark = compute_benchmark(spec, bench_settings)
    pins = _pin_count(spec)
    return {
        "id": spec.id,
        "name": spec.name,
        "car": meta.get("car", "VW Old Beetle" if is_builtin else "KBL Import"),
        "tier_label": meta.get(
            "tier_label",
            "Analysis (>16p)" if pins > 16 else "Scannable (<=16p)",
        ),
        "description": spec.description,
        "is_builtin": is_builtin,
        "is_simulated": spec.is_simulated,
        "pin_count": pins,
        "scannable": pins <= 16,
        "source": source_info or {},
        "spec": spec.model_dump(),
        "benchmark": benchmark.model_dump(),
    }


def convert_kbl_samples_to_library2() -> List[Dict[str, Any]]:
    """Convert all `data/real/kbl/*.kbl` files into `data/library2_real/` CSVs and `source.json`s."""
    LIBRARY2_REAL_DIR.mkdir(parents=True, exist_ok=True)
    if not REAL_KBL_DIR.exists():
        return []

    harness_rows: List[List[Any]] = []
    connector_rows: List[List[Any]] = []
    wire_rows: List[List[Any]] = []
    manifest_items: List[Dict[str, Any]] = []

    for kbl_path in sorted(REAL_KBL_DIR.glob("*.kbl")):
        parsed = parse_kbl_bytes(kbl_path.read_bytes(), filename=kbl_path.name)
        if parsed["harness"] is None:
            continue
        spec = HarnessSpec.model_validate(parsed["harness"])
        meta = parsed["meta"]
        source_info = {
            "harness_id": spec.id,
            "file_name": kbl_path.name,
            "licence": LIBRARY2_LICENCE,
            "attribution": LIBRARY2_NOTICE,
            "conversion_warnings": parsed["warnings"],
            "unsupported_elements": parsed["unsupported_elements"],
            "report": parsed["report"],
        }

        # Write per-harness source.json
        h_dir = LIBRARY2_REAL_DIR / spec.id
        h_dir.mkdir(parents=True, exist_ok=True)
        (h_dir / "source.json").write_text(
            json.dumps(source_info, indent=2),
            encoding="utf-8",
        )

        harness_rows.append(
            [
                spec.id,
                spec.name,
                meta.get("car", "VW Old Beetle"),
                meta.get("tier_label", ""),
                spec.description,
                "true" if spec.is_simulated else "false",
            ]
        )
        for conn in spec.connectors:
            connector_rows.append([spec.id, conn.id, conn.name, conn.cavity_count])

        for w in spec.wires:
            from_label = spec.pin_labels.get(w.from_pin, f"P{w.from_pin + 1}")
            to_label = spec.pin_labels.get(w.to_pin, f"P{w.to_pin + 1}")
            wire_rows.append(
                [
                    spec.id,
                    w.id,
                    from_label,
                    to_label,
                    w.color,
                    w.gauge_mm2,
                    w.length_mm,
                    w.circuit_name,
                    f"P{w.from_pin + 1}",
                    f"P{w.to_pin + 1}",
                ]
            )

        manifest_items.append(
            {
                "id": spec.id,
                "meta": meta,
                "source": source_info,
                "spec": spec.model_dump(),
            }
        )

    def _write_csv(path: Path, headers: List[str], rows: List[List[Any]]) -> None:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([f"# {LIBRARY2_NOTICE}"])
        writer.writerow(headers)
        writer.writerows(rows)
        path.write_text(buf.getvalue(), encoding="utf-8")

    _write_csv(
        LIBRARY2_REAL_DIR / "harnesses.csv",
        ["harness_id", "name", "car", "tier_label", "description", "is_simulated"],
        harness_rows,
    )
    _write_csv(
        LIBRARY2_REAL_DIR / "connectors.csv",
        ["harness_id", "connector_id", "name", "cavity_count"],
        connector_rows,
    )
    _write_csv(
        LIBRARY2_REAL_DIR / "wires.csv",
        [
            "harness_id",
            "wire_id",
            "from_node",
            "to_node",
            "color",
            "gauge_mm2",
            "length_mm",
            "net_name",
            "test_port_from",
            "test_port_to",
        ],
        wire_rows,
    )
    (LIBRARY2_REAL_DIR / "library2_manifest.json").write_text(
        json.dumps(manifest_items, indent=2),
        encoding="utf-8",
    )
    return manifest_items


def load_builtin_library2(
    settings: Optional[BenchmarkSettings] = None,
) -> List[Dict[str, Any]]:
    """Load built-in Library 2 harnesses from `data/library2_real/` (converting KBLs if needed)."""
    manifest_file = LIBRARY2_REAL_DIR / "library2_manifest.json"
    if not manifest_file.is_file():
        entries = convert_kbl_samples_to_library2()
    else:
        try:
            entries = json.loads(manifest_file.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            entries = convert_kbl_samples_to_library2()

    items: List[Dict[str, Any]] = []
    for entry in entries:
        spec = HarnessSpec.model_validate(entry["spec"])
        items.append(
            _enrich_library2_item(
                spec=spec,
                meta=entry.get("meta", {}),
                is_builtin=True,
                source_info=entry.get("source", {}),
                settings=settings,
            )
        )
    return items


def load_user_library2(
    settings: Optional[BenchmarkSettings] = None,
) -> List[Dict[str, Any]]:
    """Load user-imported KBL harnesses from `data/user_library2/library2.json`."""
    if not USER_LIBRARY2_FILE.is_file():
        return []
    try:
        data = json.loads(USER_LIBRARY2_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return []
    entries = data.get("items", data) if isinstance(data, dict) else data
    if not isinstance(entries, list):
        return []

    items: List[Dict[str, Any]] = []
    for entry in entries:
        raw_spec = entry["spec"] if "spec" in entry and isinstance(entry["spec"], dict) else entry
        spec = HarnessSpec.model_validate(raw_spec)
        meta = {
            "car": entry.get("car", "KBL Import"),
            "tier_label": entry.get("tier_label", ""),
        }
        items.append(
            _enrich_library2_item(
                spec=spec,
                meta=meta,
                is_builtin=False,
                source_info=entry.get("source", {}),
                settings=settings,
            )
        )
    return items


def _builtin_library2_ids() -> set[str]:
    return {item["id"] for item in load_builtin_library2()}


def save_user_library2_harnesses(
    harnesses: List[Dict[str, Any]],
    settings: Optional[BenchmarkSettings] = None,
) -> List[Dict[str, Any]]:
    """Persist user-imported KBL harnesses to `data/user_library2/library2.json`."""
    USER_LIBRARY2_DIR.mkdir(parents=True, exist_ok=True)
    builtin_ids = _builtin_library2_ids()
    existing = {item["id"]: item for item in load_user_library2(settings)}
    saved: List[Dict[str, Any]] = []

    for raw in harnesses:
        raw_spec = raw["spec"] if "spec" in raw and isinstance(raw["spec"], dict) else raw
        spec = HarnessSpec.model_validate(raw_spec)
        if spec.id in builtin_ids:
            raise HTTPException(
                status_code=403,
                detail=f"Cannot overwrite built-in Library 2 harness '{spec.id}'.",
            )
        meta = raw.get("meta", {})
        if not meta:
            meta = {
                "car": raw.get("car", "KBL Import"),
                "tier_label": raw.get("tier_label", ""),
            }
        source_info = raw.get("source") or {
            "file_name": meta.get("source_file", ""),
            "conversion_warnings": raw.get("warnings", []),
            "unsupported_elements": raw.get("unsupported_elements", []),
            "report": raw.get("report", {}),
        }
        enriched = _enrich_library2_item(
            spec=spec,
            meta=meta,
            is_builtin=False,
            source_info=source_info,
            settings=settings,
        )
        existing[spec.id] = enriched
        saved.append(enriched)

    payload = [
        {
            "id": item["id"],
            "name": item["name"],
            "car": item["car"],
            "tier_label": item["tier_label"],
            "description": item["description"],
            "source": item.get("source", {}),
            "spec": item["spec"],
        }
        for item in existing.values()
    ]
    USER_LIBRARY2_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return saved


def delete_user_library2_harness(harness_id: str) -> Dict[str, Any]:
    """Delete a user-imported Library 2 harness by ID; rejects built-in harnesses with 403."""
    if harness_id in _builtin_library2_ids():
        raise HTTPException(
            status_code=403,
            detail=f"Cannot delete built-in Library 2 harness '{harness_id}'.",
        )

    existing = load_user_library2()
    remaining = [item for item in existing if item["id"] != harness_id]
    if len(remaining) == len(existing):
        raise HTTPException(
            status_code=404,
            detail=f"Library 2 harness '{harness_id}' not found.",
        )

    USER_LIBRARY2_DIR.mkdir(parents=True, exist_ok=True)
    payload = [
        {
            "id": item["id"],
            "name": item["name"],
            "car": item["car"],
            "tier_label": item["tier_label"],
            "description": item["description"],
            "source": item.get("source", {}),
            "spec": item["spec"],
        }
        for item in remaining
    ]
    USER_LIBRARY2_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return {"deleted": harness_id, "remaining": len(remaining)}


def get_all_library2_items(
    settings: Optional[BenchmarkSettings] = None,
) -> List[Dict[str, Any]]:
    """Return built-in Library 2 items followed by user-imported Library 2 items."""
    return load_builtin_library2(settings) + load_user_library2(settings)


def get_library2_harnesses_map() -> Dict[str, HarnessSpec]:
    """Return {harness_id: HarnessSpec} for Library 2 harnesses and extracted sections."""
    result: Dict[str, HarnessSpec] = {}
    for item in get_all_library2_items():
        spec = HarnessSpec.model_validate(item["spec"])
        result[spec.id] = spec
    for sec_id, sec_spec in _EXTRACTED_SECTIONS_CACHE.items():
        result[sec_id] = sec_spec
    return result
