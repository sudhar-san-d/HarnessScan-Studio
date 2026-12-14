"""Deterministic synthetic harness library generator for HarnessScan Studio."""

from __future__ import annotations

import csv
import random
import sys
from pathlib import Path
from typing import Dict, List, Tuple

# Ensure sibling import works whether run as `python data/generator/make_library.py` or module
_THIS_DIR = Path(__file__).resolve().parent
if str(_THIS_DIR) not in sys.path:
    sys.path.insert(0, str(_THIS_DIR))

from validate_library import validate_library  # noqa: E402

SEED = 20261214
REPO_ROOT = _THIS_DIR.parents[1]
LIBRARY_DIR = REPO_ROOT / "data" / "library"
TEMPLATE_DIR = LIBRARY_DIR / "TEMPLATE"

CARS: List[Tuple[str, str, int, float]] = [
    ("Maruti Swift", "swift", 2024, 1.00),
    ("Hyundai Creta", "creta", 2024, 1.12),
    ("Tata Nexon", "nexon", 2024, 1.06),
    ("Mahindra Thar", "thar", 2024, 1.18),
    ("Toyota Innova", "innova", 2024, 1.28),
]

TIERS: List[Tuple[int, str, str, float, str]] = [
    (
        1,
        "t1_worse",
        "T1 Worse",
        1.38,
        "Oversized gauges (1.5/2.5 mm2), ~38% slack, redundant parallel PWR/GND wires, 4 splices.",
    ),
    (
        2,
        "t2_bad",
        "T2 Bad",
        1.25,
        "Oversized gauges, ~25% slack, 1 redundant PWR_12V wire, 3 splices.",
    ),
    (
        3,
        "t3_good",
        "T3 Good",
        1.15,
        "Mostly right-sized gauges, ~15% slack, no redundant wires, 1 avoidable splice (3 splices).",
    ),
    (
        4,
        "t4_better",
        "T4 Better",
        1.08,
        "Right-sized gauges, ~8% slack, tidy 2-splice strategy.",
    ),
    (
        5,
        "t5_best",
        "T5 Best",
        1.03,
        "Right-sized gauges per current, ~3% slack, minimum 2 splices, shortest routing.",
    ),
]

CONNECTORS: List[Tuple[str, str, int, float]] = [
    ("C1", "ECU", 6, 45.0),
    ("C2", "Front", 4, 45.0),
    ("C3", "Sensors", 4, 45.0),
    ("C4", "Actuator", 2, 45.0),
]

# Gauge table per tier_rank -> net_name -> mm2
TIER_GAUGES: Dict[int, Dict[str, float]] = {
    1: {
        "PWR_12V": 2.5,
        "GND": 2.5,
        "ACT_PWM": 2.5,
        "CAN_H": 1.5,
        "CAN_L": 1.5,
        "SIG_SPD": 1.5,
        "SIG_TEMP": 1.5,
    },
    2: {
        "PWR_12V": 2.5,
        "GND": 2.5,
        "ACT_PWM": 1.5,
        "CAN_H": 0.75,
        "CAN_L": 0.75,
        "SIG_SPD": 0.75,
        "SIG_TEMP": 0.75,
    },
    3: {
        "PWR_12V": 1.5,
        "GND": 1.5,
        "ACT_PWM": 0.75,
        "CAN_H": 0.5,
        "CAN_L": 0.5,
        "SIG_SPD": 0.5,  # slightly oversized vs 0.35
        "SIG_TEMP": 0.35,
    },
    4: {
        "PWR_12V": 1.5,
        "GND": 1.5,
        "ACT_PWM": 0.75,
        "CAN_H": 0.5,
        "CAN_L": 0.5,
        "SIG_SPD": 0.35,
        "SIG_TEMP": 0.35,
    },
    5: {
        "PWR_12V": 1.5,
        "GND": 1.5,
        "ACT_PWM": 0.75,
        "CAN_H": 0.5,
        "CAN_L": 0.5,
        "SIG_SPD": 0.35,
        "SIG_TEMP": 0.35,
    },
}


def _build_car_pin_maps(rng: random.Random) -> Dict[str, Dict[str, str]]:
    """Create a distinct seeded cavity->test_port (P1..P16) mapping for each car."""
    maps: Dict[str, Dict[str, str]] = {}
    seen_tuples = set()

    for _, car_slug, _, _ in CARS:
        while True:
            c1_ports = [f"P{i}" for i in range(1, 7)]
            c2_ports = [f"P{i}" for i in range(7, 11)]
            c3_ports = [f"P{i}" for i in range(11, 15)]
            c4_ports = [f"P{i}" for i in range(15, 17)]
            rng.shuffle(c1_ports)
            rng.shuffle(c2_ports)
            rng.shuffle(c3_ports)
            rng.shuffle(c4_ports)

            mapping: Dict[str, str] = {}
            for idx, p in enumerate(c1_ports, start=1):
                mapping[f"C1.{idx}"] = p
            for idx, p in enumerate(c2_ports, start=1):
                mapping[f"C2.{idx}"] = p
            for idx, p in enumerate(c3_ports, start=1):
                mapping[f"C3.{idx}"] = p
            for idx, p in enumerate(c4_ports, start=1):
                mapping[f"C4.{idx}"] = p

            sig = tuple(sorted(mapping.items()))
            if sig not in seen_tuples:
                seen_tuples.add(sig)
                maps[car_slug] = mapping
                break

    return maps


def _build_wires_for_tier(
    tier_rank: int,
    car_scale: float,
    slack_mult: float,
    pin_map: Dict[str, str],
) -> List[Tuple[str, str, str, str, float, int, str, str, str]]:
    """Return list of (wire_id, from_node, to_node, color, gauge, length_mm, net, pf, pt)."""
    gauges = TIER_GAUGES[tier_rank]
    factor = car_scale * slack_mult

    def L(base_mm: float) -> int:
        return int(round(base_mm * factor))

    def P(node: str) -> str:
        return "" if node.startswith("S") else pin_map[node]

    raw_wires: List[Tuple[str, str, str, float, int, str]] = []

    # 1. PWR_12V (C1.1, C2.1, C3.1)
    if tier_rank in (1, 2):
        # 2 splices (S1, S3) + 1 redundant parallel wire C1.1->S3
        raw_wires.extend(
            [
                ("C1.1", "S1", "Red", gauges["PWR_12V"], L(210), "PWR_12V"),
                ("S1", "C2.1", "Red", gauges["PWR_12V"], L(260), "PWR_12V"),
                ("S1", "S3", "Red", gauges["PWR_12V"], L(160), "PWR_12V"),
                ("S3", "C3.1", "Red", gauges["PWR_12V"], L(280), "PWR_12V"),
                ("C1.1", "S3", "Red", gauges["PWR_12V"], L(360), "PWR_12V"),
            ]
        )
    else:
        # 1 splice (S1) with 3 wires
        raw_wires.extend(
            [
                ("C1.1", "S1", "Red", gauges["PWR_12V"], L(200), "PWR_12V"),
                ("S1", "C2.1", "Red", gauges["PWR_12V"], L(250), "PWR_12V"),
                ("S1", "C3.1", "Red", gauges["PWR_12V"], L(420), "PWR_12V"),
            ]
        )

    # 2. GND (C1.2, C2.2, C4.1)
    if tier_rank == 1:
        # 2 splices (S2, S4) + 1 redundant parallel wire C1.2->S4
        raw_wires.extend(
            [
                ("C1.2", "S2", "Black", gauges["GND"], L(220), "GND"),
                ("S2", "C2.2", "Black", gauges["GND"], L(280), "GND"),
                ("S2", "S4", "Black", gauges["GND"], L(180), "GND"),
                ("S4", "C4.1", "Black", gauges["GND"], L(340), "GND"),
                ("C1.2", "S4", "Black", gauges["GND"], L(390), "GND"),
            ]
        )
    else:
        # 1 splice (S2) with 3 wires
        raw_wires.extend(
            [
                ("C1.2", "S2", "Black", gauges["GND"], L(210), "GND"),
                ("S2", "C2.2", "Black", gauges["GND"], L(270), "GND"),
                ("S2", "C4.1", "Black", gauges["GND"], L(500), "GND"),
            ]
        )

    # 3. CAN_H, CAN_L
    raw_wires.append(("C1.3", "C2.3", "Yellow", gauges["CAN_H"], L(500), "CAN_H"))
    raw_wires.append(("C1.4", "C2.4", "Green", gauges["CAN_L"], L(500), "CAN_L"))

    # 4. SIG_SPD
    if tier_rank == 3:
        # 1 avoidable inline splice S3
        raw_wires.extend(
            [
                ("C1.5", "S3", "Blue", gauges["SIG_SPD"], L(330), "SIG_SPD"),
                ("S3", "C3.2", "Blue", gauges["SIG_SPD"], L(330), "SIG_SPD"),
            ]
        )
    else:
        raw_wires.append(("C1.5", "C3.2", "Blue", gauges["SIG_SPD"], L(650), "SIG_SPD"))

    # 5. SIG_TEMP & ACT_PWM
    raw_wires.append(("C1.6", "C3.3", "White", gauges["SIG_TEMP"], L(640), "SIG_TEMP"))
    raw_wires.append(("C3.4", "C4.2", "Orange", gauges["ACT_PWM"], L(380), "ACT_PWM"))

    result = []
    for idx, (u, v, color, gauge, length_mm, net) in enumerate(raw_wires, start=1):
        result.append(
            (f"W{idx}", u, v, color, gauge, length_mm, net, P(u), P(v))
        )
    return result


def _write_csv(path: Path, headers: List[str], rows: List[List[object]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(headers)
        writer.writerows(rows)


def _write_readme(
    harnesses_rows: List[List[object]],
    connectors_rows: List[List[object]],
    wires_rows: List[List[object]],
) -> None:
    def fmt_csv(row: List[object]) -> str:
        return ",".join(str(x) for x in row)

    content = f"""# HarnessScan Synthetic Harness Library

> **Notice:** Synthetic data, illustrative only, not OEM data.

This directory contains a 25-harness synthetic benchmark library across 5 Indian market vehicles (`Maruti Swift`, `Hyundai Creta`, `Tata Nexon`, `Mahindra Thar`, `Toyota Innova`) and 5 engineering quality tiers (`T1 Worse` through `T5 Best`).

Every harness shares the 7-net, 4-connector (`C1` ECU 6p, `C2` Front 4p, `C3` Sensors 4p, `C4` Actuator 2p), 16-test-pin (`P1..P16`) architecture of Golden Harness A. Within each car, net membership is identical across `T1..T5`; across cars, pin numbering (`cavity -> test_port`) is uniquely permuted.

## Tier Recipe

| Tier | Label | Gauges | Length Slack | Redundant Wires | Splices |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `T1 Worse` | Oversized (`1.5 mm2` signal, `2.5 mm2` power/GND/PWM) | ~38% | 2 (`PWR_12V`, `GND`) | 4 (`S1..S4`) |
| 2 | `T2 Bad` | Oversized (`0.75/1.5/2.5 mm2`) | ~25% | 1 (`PWR_12V`) | 3 (`S1..S3`) |
| 3 | `T3 Good` | Mostly right-sized (`SIG_SPD` `0.5 mm2`) | ~15% | 0 | 3 (`S1..S3`, 1 avoidable) |
| 4 | `T4 Better` | Right-sized per current | ~8% | 0 | 2 (`S1, S2`) |
| 5 | `T5 Best` | Right-sized (`0.35/0.5/0.75/1.5 mm2`) | ~3% | 0 | 2 (`S1, S2`) |

## CSV Schemas & Examples

### `harnesses.csv`
Columns: `harness_id,car,model_year,tier_rank,tier_label,description,source,notes`

```csv
harness_id,car,model_year,tier_rank,tier_label,description,source,notes
{fmt_csv(harnesses_rows[0])}
{fmt_csv(harnesses_rows[4])}
```

### `connectors.csv`
Columns: `harness_id,connector_id,name,cavity_count,cost_inr`

```csv
harness_id,connector_id,name,cavity_count,cost_inr
{fmt_csv(connectors_rows[0])}
{fmt_csv(connectors_rows[1])}
```

### `wires.csv`
Columns: `harness_id,wire_id,from_node,to_node,color,gauge_mm2,length_mm,net_name,test_port_from,test_port_to`

```csv
harness_id,wire_id,from_node,to_node,color,gauge_mm2,length_mm,net_name,test_port_from,test_port_to
{fmt_csv(wires_rows[0])}
{fmt_csv(wires_rows[1])}
```
"""
    (LIBRARY_DIR / "README.md").write_text(content, encoding="utf-8")


def _write_template() -> None:
    hid = "example_car_t5"
    _write_csv(
        TEMPLATE_DIR / "harnesses.csv",
        [
            "harness_id",
            "car",
            "model_year",
            "tier_rank",
            "tier_label",
            "description",
            "source",
            "notes",
        ],
        [
            [
                hid,
                "Example Car",
                2026,
                5,
                "T5 Best",
                "Clean 7-net 4-connector template harness.",
                "user_template",
                "Synthetic data, illustrative only, not OEM data.",
            ]
        ],
    )
    _write_csv(
        TEMPLATE_DIR / "connectors.csv",
        ["harness_id", "connector_id", "name", "cavity_count", "cost_inr"],
        [[hid, cid, name, cnt, cost] for cid, name, cnt, cost in CONNECTORS],
    )
    identity_map = {
        **{f"C1.{i}": f"P{i}" for i in range(1, 7)},
        **{f"C2.{i}": f"P{i + 6}" for i in range(1, 5)},
        **{f"C3.{i}": f"P{i + 10}" for i in range(1, 5)},
        **{f"C4.{i}": f"P{i + 14}" for i in range(1, 3)},
    }
    ex_wires = _build_wires_for_tier(5, 1.0, 1.03, identity_map)
    _write_csv(
        TEMPLATE_DIR / "wires.csv",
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
        [[hid, *w] for w in ex_wires],
    )


def generate_library() -> None:
    rng = random.Random(SEED)
    pin_maps = _build_car_pin_maps(rng)

    harnesses_rows: List[List[object]] = []
    connectors_rows: List[List[object]] = []
    wires_rows: List[List[object]] = []

    for car_name, car_slug, year, car_scale in CARS:
        pin_map = pin_maps[car_slug]
        for tier_rank, tier_slug, tier_label, slack_mult, tier_desc in TIERS:
            hid = f"{car_slug}_{tier_slug}"
            harnesses_rows.append(
                [
                    hid,
                    car_name,
                    year,
                    tier_rank,
                    tier_label,
                    f"{car_name} — {tier_desc}",
                    "synthetic_generator_v1",
                    "Synthetic data, illustrative only, not OEM data.",
                ]
            )
            for cid, cname, cnt, cost in CONNECTORS:
                connectors_rows.append([hid, cid, cname, cnt, cost])

            for w in _build_wires_for_tier(tier_rank, car_scale, slack_mult, pin_map):
                wires_rows.append([hid, *w])

    _write_csv(
        LIBRARY_DIR / "harnesses.csv",
        [
            "harness_id",
            "car",
            "model_year",
            "tier_rank",
            "tier_label",
            "description",
            "source",
            "notes",
        ],
        harnesses_rows,
    )
    _write_csv(
        LIBRARY_DIR / "connectors.csv",
        ["harness_id", "connector_id", "name", "cavity_count", "cost_inr"],
        connectors_rows,
    )
    _write_csv(
        LIBRARY_DIR / "wires.csv",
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
        wires_rows,
    )
    _write_readme(harnesses_rows, connectors_rows, wires_rows)
    _write_template()
    print(f"Generated {len(harnesses_rows)} harnesses in {LIBRARY_DIR}")


if __name__ == "__main__":
    generate_library()
    print()
    ok = validate_library(LIBRARY_DIR)
    sys.exit(0 if ok else 1)
