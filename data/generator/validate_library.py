"""Validator for the HarnessScan synthetic harness library."""

from __future__ import annotations

import csv
import sys
from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Set, Tuple

COPPER_DENSITY_G_PER_MM3 = 0.00896
COPPER_PRICE_PER_G = 0.85
CONNECTOR_COST_RS = 45.0
SPLICE_COST_RS = 12.0
WIRE_TERM_COST_RS = 8.0

EXPECTED_NETS = {
    "PWR_12V",
    "GND",
    "CAN_H",
    "CAN_L",
    "SIG_SPD",
    "SIG_TEMP",
    "ACT_PWM",
}
VALID_PORTS = {f"P{i}" for i in range(1, 17)}


def _load_csv(path: Path) -> List[Dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def _connected_components(edges: List[Tuple[str, str]]) -> List[Set[str]]:
    adj: Dict[str, Set[str]] = defaultdict(set)
    nodes: Set[str] = set()
    for u, v in edges:
        adj[u].add(v)
        adj[v].add(u)
        nodes.add(u)
        nodes.add(v)
    visited: Set[str] = set()
    comps: List[Set[str]] = []
    for n in nodes:
        if n in visited:
            continue
        stack = [n]
        comp: Set[str] = set()
        while stack:
            cur = stack.pop()
            if cur in visited:
                continue
            visited.add(cur)
            comp.add(cur)
            stack.extend(adj[cur] - visited)
        comps.append(comp)
    return comps


def validate_library(library_dir: Path | None = None) -> bool:
    """Validate all CSVs in data/library/, print summary table, and return True if all pass."""
    if library_dir is None:
        library_dir = Path(__file__).resolve().parents[1] / "library"

    harnesses_path = library_dir / "harnesses.csv"
    connectors_path = library_dir / "connectors.csv"
    wires_path = library_dir / "wires.csv"

    for p in (harnesses_path, connectors_path, wires_path):
        if not p.exists():
            print(f"[FAIL] Missing required file: {p}")
            return False

    harnesses = _load_csv(harnesses_path)
    connectors = _load_csv(connectors_path)
    wires = _load_csv(wires_path)

    conn_by_h: Dict[str, List[Dict[str, str]]] = defaultdict(list)
    for row in connectors:
        conn_by_h[row["harness_id"]].append(row)

    wires_by_h: Dict[str, List[Dict[str, str]]] = defaultdict(list)
    for row in wires:
        wires_by_h[row["harness_id"]].append(row)

    errors: List[str] = []
    car_tiers: Dict[str, List[Tuple[int, str, float, float]]] = defaultdict(list)
    car_net_cavities: Dict[str, Dict[str, Dict[str, Set[str]]]] = defaultdict(dict)
    car_net_ports: Dict[str, Dict[str, Dict[str, Set[str]]]] = defaultdict(dict)
    car_pin_maps: Dict[str, Dict[str, str]] = {}

    summary_rows: List[Tuple[str, int, int, float, float, float]] = []

    for h in harnesses:
        hid = h["harness_id"]
        car = h["car"]
        tier_rank = int(h["tier_rank"])
        h_conns = conn_by_h.get(hid, [])
        h_wires = wires_by_h.get(hid, [])

        # Build valid cavities set
        valid_cavities: Set[str] = set()
        total_pins = 0
        for c in h_conns:
            cid = c["connector_id"]
            cnt = int(c["cavity_count"])
            total_pins += cnt
            for idx in range(1, cnt + 1):
                valid_cavities.add(f"{cid}.{idx}")

        if total_pins > 16:
            errors.append(f"{hid}: total connector cavities {total_pins} > 16")

        used_cavities: Set[str] = set()
        used_ports: Set[str] = set()
        splice_nodes: Set[str] = set()
        node_degree: Dict[str, int] = defaultdict(int)
        cavity_to_port: Dict[str, str] = {}
        net_edges: Dict[str, List[Tuple[str, str]]] = defaultdict(list)
        net_cavities: Dict[str, Set[str]] = defaultdict(set)
        net_ports: Dict[str, Set[str]] = defaultdict(set)

        copper_mass_g = 0.0

        for w in h_wires:
            wid = w["wire_id"]
            u = w["from_node"]
            v = w["to_node"]
            pu = w["test_port_from"].strip()
            pv = w["test_port_to"].strip()
            net = w["net_name"]
            gauge = float(w["gauge_mm2"])
            length = float(w["length_mm"])

            copper_mass_g += gauge * length * COPPER_DENSITY_G_PER_MM3
            node_degree[u] += 1
            node_degree[v] += 1
            net_edges[net].append((u, v))

            for node, port in ((u, pu), (v, pv)):
                if node.startswith("S"):
                    splice_nodes.add(node)
                    if port != "":
                        errors.append(
                            f"{hid}/{wid}: splice node {node} should not have test_port '{port}'"
                        )
                else:
                    if node not in valid_cavities:
                        errors.append(f"{hid}/{wid}: endpoint '{node}' does not exist")
                    else:
                        used_cavities.add(node)
                        net_cavities[net].add(node)
                    if port not in VALID_PORTS:
                        errors.append(
                            f"{hid}/{wid}: invalid test port '{port}' for cavity {node}"
                        )
                    else:
                        used_ports.add(port)
                        net_ports[net].add(port)
                        if node in cavity_to_port and cavity_to_port[node] != port:
                            errors.append(
                                f"{hid}/{wid}: inconsistent port for {node}: "
                                f"{cavity_to_port[node]} vs {port}"
                            )
                        cavity_to_port[node] = port

        if len(used_ports) > 16:
            errors.append(f"{hid}: uses {len(used_ports)} > 16 test ports")

        orphans = valid_cavities - used_cavities
        if orphans:
            errors.append(f"{hid}: orphan cavities {sorted(orphans)}")

        # Check nets
        if set(net_edges.keys()) != EXPECTED_NETS:
            errors.append(
                f"{hid}: net set mismatch: {sorted(net_edges.keys())} != {sorted(EXPECTED_NETS)}"
            )
        for net, edges in net_edges.items():
            comps = _connected_components(edges)
            if len(comps) != 1:
                errors.append(f"{hid}: net {net} is disconnected ({len(comps)} components)")

        # Check splice degrees (must be >= 2; >= 3 for non-inline splices)
        for s in splice_nodes:
            if node_degree[s] < 2:
                errors.append(f"{hid}: splice {s} has degree {node_degree[s]} < 2")

        # Cost & complexity
        splices_count = len(splice_nodes)
        wires_count = len(h_wires)
        connectors_count = len(h_conns)
        circuits_count = len(net_edges)
        total_cost_rs = (
            copper_mass_g * COPPER_PRICE_PER_G
            + connectors_count * CONNECTOR_COST_RS
            + splices_count * SPLICE_COST_RS
            + wires_count * WIRE_TERM_COST_RS
        )
        complexity = (
            circuits_count * 1.0 + splices_count * 2.0 + connectors_count * 1.0
        )

        car_tiers[car].append((tier_rank, hid, copper_mass_g, total_cost_rs))
        car_net_cavities[car][hid] = dict(net_cavities)
        car_net_ports[car][hid] = dict(net_ports)

        if car not in car_pin_maps:
            car_pin_maps[car] = cavity_to_port
        elif car_pin_maps[car] != cavity_to_port:
            errors.append(f"{hid}: pin mapping differs within same car '{car}'")

        summary_rows.append(
            (hid, wires_count, splices_count, copper_mass_g, total_cost_rs, complexity)
        )

    # Check identical net membership across T1..T5 per car & strictly decreasing mass/cost
    for car, tiers in car_tiers.items():
        tiers_sorted = sorted(tiers, key=lambda x: x[0])
        if [t[0] for t in tiers_sorted] != [1, 2, 3, 4, 5]:
            errors.append(f"Car '{car}' missing tiers: {[t[0] for t in tiers_sorted]}")

        ref_hid = tiers_sorted[0][1]
        ref_cav = car_net_cavities[car][ref_hid]
        ref_prt = car_net_ports[car][ref_hid]
        for _, hid, _, _ in tiers_sorted[1:]:
            if car_net_cavities[car][hid] != ref_cav:
                errors.append(f"{hid}: cavity net membership differs from {ref_hid}")
            if car_net_ports[car][hid] != ref_prt:
                errors.append(f"{hid}: port net membership differs from {ref_hid}")

        for idx in range(len(tiers_sorted) - 1):
            r1, h1, m1, c1 = tiers_sorted[idx]
            r2, h2, m2, c2 = tiers_sorted[idx + 1]
            if not (m2 < m1):
                errors.append(
                    f"Car '{car}': copper mass not strictly decreasing T{r1}->T{r2}: "
                    f"{h1}={m1:.4f}g -> {h2}={m2:.4f}g"
                )
            if not (c2 < c1):
                errors.append(
                    f"Car '{car}': cost not strictly decreasing T{r1}->T{r2}: "
                    f"{h1}=Rs {c1:.2f} -> {h2}=Rs {c2:.2f}"
                )

    # Check different pin numbering across cars
    cars_list = list(car_pin_maps.keys())
    for i in range(len(cars_list)):
        for j in range(i + 1, len(cars_list)):
            c_i, c_j = cars_list[i], cars_list[j]
            if car_pin_maps[c_i] == car_pin_maps[c_j]:
                errors.append(f"Pin numbering identical between '{c_i}' and '{c_j}'")

    # Print summary table
    header = (
        f"{'harness':<20} | {'wires':>5} | {'splices':>7} | "
        f"{'copper g':>9} | {'cost Rs':>9} | {'complexity':>10}"
    )
    print(header)
    print("-" * len(header))
    for hid, w_cnt, s_cnt, mass_g, cost_rs, comp in summary_rows:
        print(
            f"{hid:<20} | {w_cnt:>5} | {s_cnt:>7} | "
            f"{mass_g:>9.2f} | {cost_rs:>9.2f} | {comp:>10.1f}"
        )

    print()
    if errors:
        print(f"VALIDATION FAILED ({len(errors)} error(s)):")
        for err in errors:
            print(f"  - {err}")
        return False

    print(f"VALIDATION PASSED: {len(summary_rows)} harnesses, all checks OK.")
    return True


if __name__ == "__main__":
    ok = validate_library()
    sys.exit(0 if ok else 1)
