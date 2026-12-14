from __future__ import annotations

import json
import random
from pathlib import Path

from contracts.models import ConnectorSpec, HarnessSpec, WireSpec

_FIXTURES_DIR = Path(__file__).resolve().parent.parent / "contracts" / "fixtures"
_FIXTURE_FILES = ("golden_a.json", "competitor_b.json")


def load_fixture_harnesses() -> dict[str, HarnessSpec]:
    """Load golden_a and competitor_b fixture harnesses from contracts/fixtures."""
    harnesses: dict[str, HarnessSpec] = {}
    for filename in _FIXTURE_FILES:
        path = _FIXTURES_DIR / filename
        data = json.loads(path.read_text(encoding="utf-8"))
        # JSON object keys for pin_labels are strings; Pydantic coerces them to int keys.
        spec = HarnessSpec.model_validate(data)
        harnesses[spec.id] = spec
    return harnesses


def get_harness(harness_id: str) -> HarnessSpec:
    """Return a fixture HarnessSpec by id, raising KeyError if not found."""
    harnesses = load_fixture_harnesses()
    if harness_id not in harnesses:
        raise KeyError(f"Unknown harness_id: {harness_id!r}")
    return harnesses[harness_id]


def list_harnesses() -> list[HarnessSpec]:
    """Return all fixture harnesses in deterministic order."""
    return list(load_fixture_harnesses().values())


def relabel_harness(harness: HarnessSpec, seed: int) -> tuple[HarnessSpec, dict[int, int]]:
    """Randomly permute pins 0..15 while keeping connector cavity counts and electrical connectivity isomorphic.

    Returns:
        Tuple of (relabelled HarnessSpec, pin_map dict[old_pin, new_pin]).
    """
    rng = random.Random(seed)
    shuffled = list(range(16))
    rng.shuffle(shuffled)
    pin_map: dict[int, int] = {old_pin: shuffled[old_pin] for old_pin in range(16)}

    new_connectors = [
        ConnectorSpec(
            id=conn.id,
            name=conn.name,
            pins=[pin_map[p] for p in conn.pins],
            cavity_count=conn.cavity_count,
        )
        for conn in harness.connectors
    ]

    new_wires = [
        WireSpec(
            id=wire.id,
            from_pin=pin_map[wire.from_pin],
            to_pin=pin_map[wire.to_pin],
            color=wire.color,
            color_hex=wire.color_hex,
            gauge_mm2=wire.gauge_mm2,
            length_mm=wire.length_mm,
            circuit_name=wire.circuit_name,
            current_a=wire.current_a,
            is_redundant=wire.is_redundant,
        )
        for wire in harness.wires
    ]

    new_splices = [[pin_map[p] for p in group] for group in harness.splices]
    new_pin_labels = {
        pin_map[old_pin]: label for old_pin, label in harness.pin_labels.items()
    }

    relabelled = HarnessSpec(
        id=f"{harness.id}_relabelled_{seed}",
        name=f"{harness.name} (Relabelled #{seed})",
        description=harness.description,
        connectors=new_connectors,
        wires=new_wires,
        splices=new_splices,
        pin_labels=new_pin_labels,
        is_simulated=harness.is_simulated,
    )
    return relabelled, pin_map
