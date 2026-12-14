"""Sub-harness extractor to slice >16-pin harnesses into <=16-pin scannable sections."""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Set

from contracts.models import ConnectorSpec, HarnessSpec, WireSpec

MAX_BENCH_PINS = 16


def _select_connectors_auto(harness: HarnessSpec) -> List[ConnectorSpec]:
    """Greedily select connected connectors up to MAX_BENCH_PINS."""
    if not harness.connectors:
        return []

    pin_to_conn: Dict[int, str] = {}
    conn_by_id: Dict[str, ConnectorSpec] = {}
    for conn in harness.connectors:
        conn_by_id[conn.id] = conn
        for p in conn.pins:
            pin_to_conn[p] = conn.id

    adj: Dict[str, Set[str]] = {c.id: set() for c in harness.connectors}
    for w in harness.wires:
        ca = pin_to_conn.get(w.from_pin)
        cb = pin_to_conn.get(w.to_pin)
        if ca and cb and ca != cb:
            adj[ca].add(cb)
            adj[cb].add(ca)

    selected: List[ConnectorSpec] = []
    selected_ids: Set[str] = set()
    used_pins = 0

    # Start from the first connector and expand via BFS over connected connectors
    for start_conn in harness.connectors:
        if start_conn.id in selected_ids:
            continue
        queue = [start_conn.id]
        while queue:
            cid = queue.pop(0)
            if cid in selected_ids:
                continue
            conn = conn_by_id[cid]
            if used_pins + len(conn.pins) <= MAX_BENCH_PINS:
                selected.append(conn)
                selected_ids.add(cid)
                used_pins += len(conn.pins)
                for nb in sorted(adj.get(cid, set())):
                    if nb not in selected_ids:
                        queue.append(nb)
        if selected:
            break

    # Fallback if even the first connector has > 16 pins
    if not selected and harness.connectors:
        selected.append(harness.connectors[0])

    return selected


def extract_sub_harness(
    harness: HarnessSpec,
    mode: str = "auto",
    connector_ids: Optional[List[str]] = None,
    net_names: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Extract a <=16-pin scannable sub-harness section from a HarnessSpec.

    Modes:
    - ``"auto"``: greedily selects connected connectors fitting within 16 pins.
    - ``"connectors"``: selects the requested ``connector_ids`` (capped at 16 pins).
    - ``"nets"``: selects pins/connectors participating in ``net_names`` (capped at 16 pins).
    """
    warnings: List[str] = []
    conn_by_id = {c.id: c for c in harness.connectors}
    selected_pins_ordered: List[int] = []
    selected_conns: List[ConnectorSpec] = []
    section_label = ""

    resolved_mode = mode.strip().lower() if mode else "auto"
    if net_names and resolved_mode == "auto":
        resolved_mode = "nets"
    elif connector_ids and resolved_mode == "auto":
        resolved_mode = "connectors"

    if resolved_mode == "nets" and net_names:
        target_nets = {n.strip().lower() for n in net_names if n.strip()}
        touched_pins: Set[int] = set()
        for w in harness.wires:
            if w.circuit_name.strip().lower() in target_nets:
                touched_pins.add(w.from_pin)
                touched_pins.add(w.to_pin)

        for conn in harness.connectors:
            matching = [p for p in conn.pins if p in touched_pins]
            if not matching:
                continue
            remaining = MAX_BENCH_PINS - len(selected_pins_ordered)
            if remaining <= 0:
                warnings.append(f"Pin cap ({MAX_BENCH_PINS}) reached; remaining pins omitted.")
                break
            take = matching[:remaining]
            if len(take) < len(matching):
                warnings.append(
                    f"Connector '{conn.id}' truncated from {len(matching)} to {len(take)} pins to fit {MAX_BENCH_PINS}p limit."
                )
            selected_conns.append(
                ConnectorSpec(
                    id=conn.id,
                    name=conn.name,
                    pins=take,
                    cavity_count=len(take),
                )
            )
            selected_pins_ordered.extend(take)
        section_label = ", ".join(net_names)

    elif resolved_mode == "connectors" and connector_ids:
        for cid in connector_ids:
            conn = conn_by_id.get(cid)
            if conn is None:
                warnings.append(f"Connector '{cid}' not found; skipped.")
                continue
            remaining = MAX_BENCH_PINS - len(selected_pins_ordered)
            if remaining <= 0:
                warnings.append(f"Pin cap ({MAX_BENCH_PINS}) reached; connector '{cid}' omitted.")
                break
            take = conn.pins[:remaining]
            if len(take) < len(conn.pins):
                warnings.append(
                    f"Connector '{cid}' truncated from {len(conn.pins)} to {len(take)} pins to fit {MAX_BENCH_PINS}p limit."
                )
            selected_conns.append(
                ConnectorSpec(
                    id=conn.id,
                    name=conn.name,
                    pins=take,
                    cavity_count=len(take),
                )
            )
            selected_pins_ordered.extend(take)
        section_label = "+".join(c.id for c in selected_conns)

    else:
        chosen = _select_connectors_auto(harness)
        for conn in chosen:
            remaining = MAX_BENCH_PINS - len(selected_pins_ordered)
            if remaining <= 0:
                break
            take = conn.pins[:remaining]
            if len(take) < len(conn.pins):
                warnings.append(
                    f"Connector '{conn.id}' truncated from {len(conn.pins)} to {len(take)} pins to fit {MAX_BENCH_PINS}p limit."
                )
            selected_conns.append(
                ConnectorSpec(
                    id=conn.id,
                    name=conn.name,
                    pins=take,
                    cavity_count=len(take),
                )
            )
            selected_pins_ordered.extend(take)
        section_label = "+".join(c.id for c in selected_conns)

    if not selected_pins_ordered:
        section_label = "empty"

    # Remap selected pins -> 0..K-1
    old_to_new: Dict[int, int] = {old_p: idx for idx, old_p in enumerate(selected_pins_ordered)}

    remapped_conns: List[ConnectorSpec] = []
    for conn in selected_conns:
        new_pins = [old_to_new[p] for p in conn.pins if p in old_to_new]
        remapped_conns.append(
            ConnectorSpec(
                id=conn.id,
                name=conn.name,
                pins=new_pins,
                cavity_count=len(new_pins),
            )
        )

    remapped_wires: List[WireSpec] = []
    for w in harness.wires:
        if w.from_pin in old_to_new and w.to_pin in old_to_new:
            remapped_wires.append(
                WireSpec(
                    id=w.id,
                    from_pin=old_to_new[w.from_pin],
                    to_pin=old_to_new[w.to_pin],
                    color=w.color,
                    color_hex=w.color_hex,
                    gauge_mm2=w.gauge_mm2,
                    length_mm=w.length_mm,
                    circuit_name=w.circuit_name,
                    current_a=w.current_a,
                    is_redundant=w.is_redundant,
                )
            )

    remapped_splices: List[List[int]] = []
    for sp in harness.splices:
        mapped_sp = sorted({old_to_new[p] for p in sp if p in old_to_new})
        if len(mapped_sp) >= 2:
            remapped_splices.append(mapped_sp)

    remapped_labels: Dict[int, str] = {}
    for old_p, new_p in old_to_new.items():
        remapped_labels[new_p] = harness.pin_labels.get(old_p, f"P{new_p + 1}")

    sec_spec = HarnessSpec(
        id=f"{harness.id}__sec",
        name=f"{harness.name} / section: {section_label}",
        description=(
            f"Extracted <=16p scannable section ({section_label}, {len(old_to_new)} pins) "
            f"from {harness.name}."
        ),
        connectors=remapped_conns,
        wires=remapped_wires,
        splices=remapped_splices,
        pin_labels=remapped_labels,
        is_simulated=harness.is_simulated,
    )

    return {
        "harness": sec_spec.model_dump(),
        "parent_id": harness.id,
        "section_label": section_label,
        "pin_count": len(old_to_new),
        "connector_ids": [c.id for c in remapped_conns],
        "warnings": warnings,
    }
