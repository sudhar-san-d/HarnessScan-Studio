"""Persistence and benchmark enrichment for built-in and user-imported harnesses."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import HTTPException

from analysis.benchmark import compute_benchmark
from app.library.parser import parse_import_files
from contracts.models import BenchmarkSettings, HarnessSpec

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
BUILTIN_LIBRARY_DIR = ROOT_DIR / "data" / "library"
USER_LIBRARY_DIR = ROOT_DIR / "data" / "user_library"
USER_LIBRARY_FILE = USER_LIBRARY_DIR / "library.json"

CORE_FIXTURE_IDS = {"golden_a", "competitor_b"}


def _enrich_item(
    spec: HarnessSpec,
    meta: Dict[str, Any],
    is_builtin: bool,
    settings: Optional[BenchmarkSettings] = None,
) -> Dict[str, Any]:
    bench_settings = settings or BenchmarkSettings()
    benchmark = compute_benchmark(spec, bench_settings)
    return {
        "id": spec.id,
        "name": spec.name,
        "car": meta.get("car", ""),
        "tier_label": meta.get("tier_label", "Built-in" if is_builtin else "Imported"),
        "description": spec.description,
        "is_builtin": is_builtin,
        "is_simulated": spec.is_simulated,
        "spec": spec.model_dump(),
        "benchmark": benchmark.model_dump(),
    }


def _parse_json_entry(raw: Dict[str, Any]) -> tuple[HarnessSpec, Dict[str, Any]]:
    if "spec" in raw and isinstance(raw["spec"], dict):
        spec = HarnessSpec.model_validate(raw["spec"])
        meta = {
            "car": raw.get("car", ""),
            "tier_label": raw.get("tier_label", ""),
            "name": raw.get("name", spec.name),
            "description": raw.get("description", spec.description),
        }
        return spec, meta
    spec = HarnessSpec.model_validate(raw)
    meta = {
        "car": raw.get("car", ""),
        "tier_label": raw.get("tier_label", ""),
        "name": spec.name,
        "description": spec.description,
    }
    return spec, meta


def load_builtin_library(
    settings: Optional[BenchmarkSettings] = None,
) -> List[Dict[str, Any]]:
    """Load built-in library harnesses from data/library/ if present."""
    if not BUILTIN_LIBRARY_DIR.exists():
        return []

    items: List[Dict[str, Any]] = []
    lib_json = BUILTIN_LIBRARY_DIR / "library.json"
    if lib_json.is_file():
        data = json.loads(lib_json.read_text(encoding="utf-8"))
        entries = data.get("items", data) if isinstance(data, dict) else data
        if isinstance(entries, list):
            for entry in entries:
                spec, meta = _parse_json_entry(entry)
                items.append(_enrich_item(spec, meta, is_builtin=True, settings=settings))
        return items

    csv_names = ("harnesses.csv", "connectors.csv", "wires.csv")
    csv_files: List[tuple[str, bytes]] = []
    for name in csv_names:
        p = BUILTIN_LIBRARY_DIR / name
        if p.is_file():
            csv_files.append((name, p.read_bytes()))
    if csv_files:
        parsed = parse_import_files(csv_files)
        for h in parsed["harnesses"]:
            spec = HarnessSpec.model_validate(h["spec"])
            items.append(_enrich_item(spec, h.get("meta", {}), is_builtin=True, settings=settings))
        return items

    for path in sorted(BUILTIN_LIBRARY_DIR.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and "wires" in data:
            spec, meta = _parse_json_entry(data)
            items.append(_enrich_item(spec, meta, is_builtin=True, settings=settings))
    return items


def load_user_library(
    settings: Optional[BenchmarkSettings] = None,
) -> List[Dict[str, Any]]:
    """Load user-imported harnesses from data/user_library/library.json."""
    if not USER_LIBRARY_FILE.is_file():
        return []
    try:
        data = json.loads(USER_LIBRARY_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return []
    entries = data.get("items", data) if isinstance(data, dict) else data
    if not isinstance(entries, list):
        return []

    items: List[Dict[str, Any]] = []
    for entry in entries:
        spec, meta = _parse_json_entry(entry)
        items.append(_enrich_item(spec, meta, is_builtin=False, settings=settings))
    return items


def _builtin_id_set() -> set[str]:
    ids = set(CORE_FIXTURE_IDS)
    for item in load_builtin_library():
        ids.add(item["id"])
    return ids


def save_user_harnesses(
    harnesses: List[Dict[str, Any]],
    settings: Optional[BenchmarkSettings] = None,
) -> List[Dict[str, Any]]:
    """Persist validated user harnesses to data/user_library/library.json."""
    USER_LIBRARY_DIR.mkdir(parents=True, exist_ok=True)
    builtin_ids = _builtin_id_set()

    existing = {item["id"]: item for item in load_user_library(settings)}
    saved: List[Dict[str, Any]] = []

    for raw in harnesses:
        spec, meta = _parse_json_entry(raw)
        if spec.id in builtin_ids:
            raise HTTPException(
                status_code=403,
                detail=f"Cannot overwrite built-in harness '{spec.id}'.",
            )
        enriched = _enrich_item(spec, meta, is_builtin=False, settings=settings)
        existing[spec.id] = enriched
        saved.append(enriched)

    payload = [
        {
            "id": item["id"],
            "name": item["name"],
            "car": item["car"],
            "tier_label": item["tier_label"],
            "description": item["description"],
            "spec": item["spec"],
        }
        for item in existing.values()
    ]
    USER_LIBRARY_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return saved


def delete_user_harness(harness_id: str) -> Dict[str, Any]:
    """Delete a user-imported harness by ID; rejects built-in harnesses with 403."""
    if harness_id in _builtin_id_set():
        raise HTTPException(
            status_code=403,
            detail=f"Cannot delete built-in harness '{harness_id}'.",
        )

    existing = load_user_library()
    remaining = [item for item in existing if item["id"] != harness_id]
    if len(remaining) == len(existing):
        raise HTTPException(
            status_code=404,
            detail=f"Imported harness '{harness_id}' not found.",
        )

    USER_LIBRARY_DIR.mkdir(parents=True, exist_ok=True)
    payload = [
        {
            "id": item["id"],
            "name": item["name"],
            "car": item["car"],
            "tier_label": item["tier_label"],
            "description": item["description"],
            "spec": item["spec"],
        }
        for item in remaining
    ]
    USER_LIBRARY_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return {"deleted": harness_id, "remaining": len(remaining)}


def get_all_library_items(
    settings: Optional[BenchmarkSettings] = None,
) -> List[Dict[str, Any]]:
    """Return built-in library items followed by user-imported items."""
    return load_builtin_library(settings) + load_user_library(settings)


def get_library_harnesses_map() -> Dict[str, HarnessSpec]:
    """Return {harness_id: HarnessSpec} for all built-in and user-imported library harnesses."""
    result: Dict[str, HarnessSpec] = {}
    for item in get_all_library_items():
        spec = HarnessSpec.model_validate(item["spec"])
        result[spec.id] = spec
    return result
