"""CSV and ZIP parser/exporter for HarnessScan Studio harness library."""

from __future__ import annotations

import csv
import io
import re
import zipfile
from collections import defaultdict
from typing import Any, Dict, List, Optional, Tuple

from contracts.models import ConnectorSpec, HarnessSpec, WireSpec

MAX_IMPORT_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_IMPORT_ROWS = 2000

SYNTHETIC_CSV_HEADER = (
    "# Synthetic data, illustrative only, not OEM data - Simulated data"
)

COLOR_HEX_MAP: Dict[str, str] = {
    "red": "#EF4444",
    "black": "#64748B",
    "yellow": "#EAB308",
    "green": "#22C55E",
    "blue": "#3B82F6",
    "white": "#E2E8F0",
    "orange": "#F97316",
    "brown": "#92400E",
    "purple": "#A855F7",
    "violet": "#A855F7",
    "pink": "#EC4899",
    "gray": "#94A3B8",
    "grey": "#94A3B8",
    "tan": "#D97706",
}

FLAT_CSV_COLUMNS = [
    "harness_id",
    "car",
    "tier_label",
    "wire_id",
    "from_node",
    "to_node",
    "color",
    "gauge_mm2",
    "length_mm",
    "net_name",
]

FLAT_OPTIONAL_COLUMNS = {
    "test_port_from",
    "test_port_to",
    "color_hex",
    "current_a",
    "is_redundant",
    "name",
    "description",
}

HARNESSES_CSV_KNOWN = {
    "harness_id",
    "id",
    "name",
    "car",
    "tier_label",
    "description",
    "is_simulated",
}

CONNECTORS_CSV_KNOWN = {
    "harness_id",
    "connector_id",
    "id",
    "name",
    "cavity_count",
    "cavities",
    "pins",
    "test_ports",
}

WIRES_CSV_KNOWN = {
    "harness_id",
    "wire_id",
    "id",
    "from_node",
    "to_node",
    "test_port_from",
    "test_port_to",
    "color",
    "color_hex",
    "gauge_mm2",
    "length_mm",
    "net_name",
    "circuit_name",
    "current_a",
    "is_redundant",
}

_NODE_RE = re.compile(r"^([A-Za-z0-9_-]+)\.(\d+)$")
_SPLICE_RE = re.compile(r"^(S\d+|SPLICE[_-]?\d+)$", re.IGNORECASE)
_PORT_RE = re.compile(r"^P(\d+)$", re.IGNORECASE)


def _issue(file: str, row: int, column: str, message: str) -> Dict[str, Any]:
    return {"file": file, "row": row, "column": column, "message": message}


def _color_to_hex(color: str, explicit_hex: str = "") -> str:
    if explicit_hex and explicit_hex.strip().startswith("#"):
        return explicit_hex.strip()
    return COLOR_HEX_MAP.get(color.strip().lower(), "#94A3B8")


def _parse_bool(val: Any, default: bool = False) -> bool:
    if val is None or str(val).strip() == "":
        return default
    return str(val).strip().lower() in {"1", "true", "yes", "y"}


def _parse_port(val: str) -> Optional[int]:
    """Parse 'P1'..'P16' (1-based) or '0'..'15' (0-based) into 0..15. Returns None if invalid."""
    s = val.strip()
    if not s:
        return None
    m = _PORT_RE.match(s)
    if m:
        idx = int(m.group(1)) - 1
        return idx if 0 <= idx < 16 else -1
    if s.isdigit():
        idx = int(s)
        return idx if 0 <= idx < 16 else -1
    return -1


def _is_splice_node(node: str) -> bool:
    return bool(_SPLICE_RE.match(node.strip()))


def _parse_conn_node(node: str) -> Optional[Tuple[str, int]]:
    m = _NODE_RE.match(node.strip())
    if not m:
        return None
    return m.group(1), int(m.group(2))


def _decode_csv_bytes(filename: str, raw: bytes) -> Tuple[List[str], List[Tuple[int, Dict[str, str]]]]:
    """Decode CSV bytes, skipping '#' comment lines, returning (headers, [(row_num, row_dict)])."""
    text = raw.decode("utf-8-sig", errors="replace")
    lines = text.splitlines()
    # Filter out comment lines and blank lines while tracking original 1-based line numbers
    non_comment: List[Tuple[int, str]] = []
    for idx, line in enumerate(lines, start=1):
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        non_comment.append((idx, line))

    if not non_comment:
        return [], []

    header_line_num, header_text = non_comment[0]
    header_reader = csv.reader([header_text])
    headers = [h.strip() for h in next(header_reader, [])]

    rows: List[Tuple[int, Dict[str, str]]] = []
    for line_num, line_text in non_comment[1:]:
        vals = next(csv.reader([line_text]), [])
        row_dict: Dict[str, str] = {}
        for i, h in enumerate(headers):
            if h:
                row_dict[h] = vals[i].strip() if i < len(vals) else ""
        rows.append((line_num, row_dict))
    return headers, rows


def _unpack_files(
    files: List[Tuple[str, bytes]],
) -> Tuple[Dict[str, bytes], List[Dict[str, Any]]]:
    """Unpack uploaded CSVs or a single ZIP archive while enforcing size limits."""
    errors: List[Dict[str, Any]] = []
    total_bytes = sum(len(data) for _, data in files)
    if total_bytes > MAX_IMPORT_BYTES:
        errors.append(
            _issue(
                files[0][0] if files else "upload",
                0,
                "",
                f"Total upload size {total_bytes} bytes exceeds 2 MB limit ({MAX_IMPORT_BYTES} bytes).",
            )
        )
        return {}, errors

    if not files:
        errors.append(_issue("upload", 0, "", "No files provided."))
        return {}, errors

    unpacked: Dict[str, bytes] = {}
    if len(files) == 1 and files[0][0].lower().endswith(".zip"):
        zip_name, zip_bytes = files[0]
        try:
            with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
                infos = [info for info in zf.infolist() if not info.is_dir()]
                uncompressed_total = sum(info.file_size for info in infos)
                if uncompressed_total > MAX_IMPORT_BYTES:
                    errors.append(
                        _issue(
                            zip_name,
                            0,
                            "",
                            f"ZIP uncompressed size ({uncompressed_total} bytes) exceeds 2 MB limit.",
                        )
                    )
                    return {}, errors
                for info in infos:
                    base = info.filename.replace("\\", "/").split("/")[-1]
                    if not base or base.startswith(".") or not base.lower().endswith(".csv"):
                        continue
                    unpacked[base.lower()] = zf.read(info.filename)
        except zipfile.BadZipFile:
            errors.append(_issue(zip_name, 0, "", f"{zip_name}: invalid ZIP archive."))
            return {}, errors
    else:
        for fname, data in files:
            base = fname.replace("\\", "/").split("/")[-1].lower()
            if not base.endswith(".csv"):
                errors.append(
                    _issue(fname, 0, "", f"{fname}: only .csv or .zip files are supported.")
                )
                return {}, errors
            unpacked[base] = data

    if not unpacked:
        errors.append(_issue("upload", 0, "", "No CSV files found in upload."))
    elif len(unpacked) > 3:
        errors.append(
            _issue("upload", 0, "", f"Too many CSV files ({len(unpacked)}); maximum is 3.")
        )
    return unpacked, errors


def _warn_unknown_columns(
    filename: str,
    headers: List[str],
    known: set[str],
    warnings: List[Dict[str, Any]],
) -> None:
    for col in headers:
        if col and col not in known:
            warnings.append(
                _issue(
                    filename,
                    1,
                    col,
                    f"{filename}: unknown column '{col}' ignored.",
                )
            )


def _resolve_splices_and_wires(
    harness_id: str,
    raw_wires: List[Dict[str, Any]],
    node_to_pin: Dict[str, int],
    errors: List[Dict[str, Any]],
) -> Tuple[List[WireSpec], List[List[int]]]:
    """Convert raw wire rows (including S1/S2 splice nodes) into WireSpecs and HarnessSpec.splices."""
    wire_specs: List[WireSpec] = []
    splices: List[List[int]] = []

    splice_edges: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    direct_wires: List[Dict[str, Any]] = []

    for w in raw_wires:
        fn = w["from_node"]
        tn = w["to_node"]
        fn_is_sp = _is_splice_node(fn)
        tn_is_sp = _is_splice_node(tn)
        if fn_is_sp and tn_is_sp:
            # Splice-to-splice bridge: attach to first splice group
            splice_edges[fn.upper()].append(w)
            splice_edges[tn.upper()].append(w)
        elif fn_is_sp:
            splice_edges[fn.upper()].append(w)
        elif tn_is_sp:
            splice_edges[tn.upper()].append(w)
        else:
            direct_wires.append(w)

    for w in direct_wires:
        from_pin = node_to_pin[w["from_node"]]
        to_pin = node_to_pin[w["to_node"]]
        wire_specs.append(
            WireSpec(
                id=w["wire_id"],
                from_pin=from_pin,
                to_pin=to_pin,
                color=w["color"],
                color_hex=w["color_hex"],
                gauge_mm2=w["gauge_mm2"],
                length_mm=w["length_mm"],
                circuit_name=w["net_name"],
                current_a=w["current_a"],
                is_redundant=w["is_redundant"],
            )
        )

    # Group connected splice nodes together
    visited_splices: set[str] = set()
    for sp_name in sorted(splice_edges.keys()):
        if sp_name in visited_splices:
            continue
        # BFS over splice-to-splice links
        queue = [sp_name]
        comp_splices: set[str] = set()
        comp_wires: List[Dict[str, Any]] = []
        seen_wire_indices: set[int] = set()
        while queue:
            cur = queue.pop(0)
            if cur in comp_splices:
                continue
            comp_splices.add(cur)
            visited_splices.add(cur)
            for w in splice_edges[cur]:
                wid_idx = w["_idx"]
                if wid_idx not in seen_wire_indices:
                    seen_wire_indices.add(wid_idx)
                    comp_wires.append(w)
                for end_node in (w["from_node"], w["to_node"]):
                    if _is_splice_node(end_node) and end_node.upper() not in comp_splices:
                        queue.append(end_node.upper())

        # Collect pin branches attached to this splice component
        # Each branch has (pin, wire_dict)
        branches: List[Tuple[int, Dict[str, Any]]] = []
        extra_length = 0.0
        for w in comp_wires:
            fn, tn = w["from_node"], w["to_node"]
            fn_sp, tn_sp = _is_splice_node(fn), _is_splice_node(tn)
            if not fn_sp and tn_sp:
                branches.append((node_to_pin[fn], w))
            elif fn_sp and not tn_sp:
                branches.append((node_to_pin[tn], w))
            else:
                # Splice-to-splice segment: preserve its copper length
                extra_length += w["length_mm"]

        unique_pins = sorted({pin for pin, _ in branches})
        if len(unique_pins) < 2:
            first_w = comp_wires[0]
            errors.append(
                _issue(
                    first_w["file"],
                    first_w["row"],
                    "from_node",
                    f"{first_w['file']} row {first_w['row']}: splice {sp_name} in harness '{harness_id}' connects fewer than 2 pins.",
                )
            )
            continue

        for _ in comp_splices:
            splices.append(unique_pins)

        # Build k-1 WireSpec segments from hub pin to each other pin, preserving total copper length
        # Group branches by pin (in case multiple branches hit same pin)
        hub_pin, hub_w = branches[0]
        hub_len = hub_w["length_mm"] + extra_length
        other_branches = branches[1:]
        for idx, (target_pin, bw) in enumerate(other_branches):
            seg_len = bw["length_mm"] + (hub_len if idx == 0 else 0.0)
            if target_pin == hub_pin:
                # Same pin parallel branch; still preserve length on first valid segment if any
                if idx == 0 and len(other_branches) > 1:
                    hub_len = seg_len
                continue
            wire_specs.append(
                WireSpec(
                    id=bw["wire_id"],
                    from_pin=hub_pin,
                    to_pin=target_pin,
                    color=bw["color"],
                    color_hex=bw["color_hex"],
                    gauge_mm2=bw["gauge_mm2"],
                    length_mm=round(seg_len, 4),
                    circuit_name=bw["net_name"],
                    current_a=bw["current_a"],
                    is_redundant=bw["is_redundant"],
                )
            )

    # Also infer splices for 3+ pin connected components in flat cavity-to-cavity CSVs
    if wire_specs:
        adj: Dict[int, set[int]] = {}
        for w in wire_specs:
            adj.setdefault(w.from_pin, set()).add(w.to_pin)
            adj.setdefault(w.to_pin, set()).add(w.from_pin)
        seen_pins: set[int] = set()
        existing_splice_sets = [set(sp) for sp in splices]
        for start in sorted(adj.keys()):
            if start in seen_pins:
                continue
            comp: List[int] = []
            stack = [start]
            while stack:
                cur = stack.pop()
                if cur in seen_pins:
                    continue
                seen_pins.add(cur)
                comp.append(cur)
                stack.extend(adj.get(cur, ()))
            if len(comp) >= 3:
                comp_sorted = sorted(comp)
                if set(comp_sorted) not in existing_splice_sets:
                    splices.append(comp_sorted)
                    existing_splice_sets.append(set(comp_sorted))

    return wire_specs, splices


def _build_harness(
    harness_id: str,
    meta: Dict[str, Any],
    conn_defs: Optional[Dict[str, Dict[str, Any]]],
    raw_wires: List[Dict[str, Any]],
    warnings: List[Dict[str, Any]],
    errors: List[Dict[str, Any]],
    auto_assigned_ports: Dict[str, Dict[str, str]],
) -> Optional[Dict[str, Any]]:
    """Validate and build one HarnessSpec + metadata, returning None if harness has errors."""
    harness_errors: List[Dict[str, Any]] = []

    # 1. Validate nodes in raw_wires
    referenced_nodes: List[Tuple[str, int]] = []  # (conn_id, cavity)
    seen_nodes: set[str] = set()
    explicit_ports: Dict[str, int] = {}

    for w in raw_wires:
        for side, node_col, port_col in (
            ("from", "from_node", "test_port_from"),
            ("to", "to_node", "test_port_to"),
        ):
            node = w[node_col]
            if not node:
                harness_errors.append(
                    _issue(
                        w["file"],
                        w["row"],
                        node_col,
                        f"{w['file']} row {w['row']}: missing {node_col}.",
                    )
                )
                continue

            if _is_splice_node(node):
                continue

            parsed = _parse_conn_node(node)
            if parsed is None:
                harness_errors.append(
                    _issue(
                        w["file"],
                        w["row"],
                        node_col,
                        f"{w['file']} row {w['row']}: unknown node {node}",
                    )
                )
                continue

            conn_id, cavity = parsed
            if cavity < 1:
                harness_errors.append(
                    _issue(
                        w["file"],
                        w["row"],
                        node_col,
                        f"{w['file']} row {w['row']}: invalid cavity in node {node}",
                    )
                )
                continue

            if conn_defs is not None:
                cdef = conn_defs.get(conn_id)
                if cdef is None or cavity > cdef["cavity_count"]:
                    harness_errors.append(
                        _issue(
                            w["file"],
                            w["row"],
                            node_col,
                            f"{w['file']} row {w['row']}: unknown node {node}",
                        )
                    )
                    continue

            canonical = f"{conn_id}.{cavity}"
            if node_col == "from_node":
                w["from_node"] = canonical
            else:
                w["to_node"] = canonical

            if canonical not in seen_nodes:
                seen_nodes.add(canonical)
                referenced_nodes.append((conn_id, cavity))

            port_str = w.get(port_col, "")
            if port_str:
                p_idx = _parse_port(port_str)
                if p_idx is None or p_idx < 0:
                    harness_errors.append(
                        _issue(
                            w["file"],
                            w["row"],
                            port_col,
                            f"{w['file']} row {w['row']}: invalid test port '{port_str}' (must be P1..P16).",
                        )
                    )
                elif canonical in explicit_ports and explicit_ports[canonical] != p_idx:
                    harness_errors.append(
                        _issue(
                            w["file"],
                            w["row"],
                            port_col,
                            f"{w['file']} row {w['row']}: conflicting test port for {canonical}.",
                        )
                    )
                else:
                    explicit_ports[canonical] = p_idx

    if harness_errors:
        errors.extend(harness_errors)
        return None

    # 2. Build connector list & cavity ordering
    if conn_defs is not None:
        ordered_conns = list(conn_defs.keys())
        all_cavities: List[Tuple[str, int]] = []
        for cid in ordered_conns:
            for cav in range(1, conn_defs[cid]["cavity_count"] + 1):
                all_cavities.append((cid, cav))
        # Also include any explicit ports from connectors.csv
        for cid, cdef in conn_defs.items():
            for cav, p_idx in cdef.get("explicit_ports", {}).items():
                explicit_ports.setdefault(f"{cid}.{cav}", p_idx)
    else:
        # Infer connectors from wires
        conn_max_cav: Dict[str, int] = {}
        for cid, cav in referenced_nodes:
            conn_max_cav[cid] = max(conn_max_cav.get(cid, 0), cav)
        ordered_conns = sorted(conn_max_cav.keys())
        all_cavities = []
        for cid in ordered_conns:
            for cav in range(1, conn_max_cav[cid] + 1):
                all_cavities.append((cid, cav))

    if len(all_cavities) > 16:
        first_w = raw_wires[0] if raw_wires else {"file": "wires.csv", "row": 1}
        errors.append(
            _issue(
                first_w["file"],
                first_w["row"],
                "from_node",
                f"Harness '{harness_id}' has {len(all_cavities)} test points (>16 test points max).",
            )
        )
        return None

    # 3. Assign test ports P1..P16 (0..15)
    used_pins = set(explicit_ports.values())
    next_pin = 0
    node_to_pin: Dict[str, int] = {}
    auto_map: Dict[str, str] = {}

    for cid, cav in all_cavities:
        label = f"{cid}.{cav}"
        if label in explicit_ports:
            node_to_pin[label] = explicit_ports[label]
        else:
            while next_pin in used_pins:
                next_pin += 1
            if next_pin >= 16:
                first_w = raw_wires[0] if raw_wires else {"file": "wires.csv", "row": 1}
                errors.append(
                    _issue(
                        first_w["file"],
                        first_w["row"],
                        "test_port_from",
                        f"Harness '{harness_id}' exceeds 16 test points.",
                    )
                )
                return None
            node_to_pin[label] = next_pin
            used_pins.add(next_pin)
            auto_map[label] = f"P{next_pin + 1}"
            next_pin += 1

    if auto_map and raw_wires:
        auto_assigned_ports[harness_id] = auto_map
        first_w = raw_wires[0]
        warnings.append(
            _issue(
                first_w["file"],
                first_w["row"],
                "test_port_from",
                f"Harness '{harness_id}': auto-assigned test ports P1..P{len(all_cavities)} by cavity order.",
            )
        )

    # 4. Build ConnectorSpec list and pin_labels
    connectors: List[ConnectorSpec] = []
    pin_labels: Dict[int, str] = {}
    for cid in ordered_conns:
        cav_count = (
            conn_defs[cid]["cavity_count"]
            if conn_defs is not None
            else max(cav for c, cav in all_cavities if c == cid)
        )
        cname = conn_defs[cid]["name"] if conn_defs is not None else cid
        pins = [node_to_pin[f"{cid}.{cav}"] for cav in range(1, cav_count + 1)]
        for cav, pin in zip(range(1, cav_count + 1), pins):
            pin_labels[pin] = f"{cid}.{cav}"
        connectors.append(
            ConnectorSpec(
                id=cid,
                name=cname,
                pins=pins,
                cavity_count=cav_count,
            )
        )

    # 5. Resolve splices and build WireSpec list
    wire_specs, splices = _resolve_splices_and_wires(
        harness_id, raw_wires, node_to_pin, harness_errors
    )
    if harness_errors:
        errors.extend(harness_errors)
        return None

    name = meta.get("name") or (
        f"{meta['car']} ({meta['tier_label']})"
        if meta.get("car") and meta.get("tier_label")
        else meta.get("car") or harness_id
    )
    description = meta.get("description") or (
        f"Imported harness {name}: {len(connectors)} connectors, {len(wire_specs)} wires, {len(splices)} splices."
    )

    spec = HarnessSpec(
        id=harness_id,
        name=name,
        description=description,
        connectors=connectors,
        wires=wire_specs,
        splices=splices,
        pin_labels=pin_labels,
        is_simulated=_parse_bool(meta.get("is_simulated"), default=True),
    )

    return {
        "id": spec.id,
        "name": spec.name,
        "car": meta.get("car", ""),
        "tier_label": meta.get("tier_label", "Imported"),
        "description": spec.description,
        "spec": spec.model_dump(),
        "meta": meta,
    }


def _parse_wire_rows(
    filename: str,
    rows: List[Tuple[int, Dict[str, str]]],
    default_harness_id: Optional[str],
    warnings: List[Dict[str, Any]],
    errors: List[Dict[str, Any]],
) -> Dict[str, List[Dict[str, Any]]]:
    wires_by_harness: Dict[str, List[Dict[str, Any]]] = defaultdict(list)

    for idx, (row_num, row) in enumerate(rows):
        hid = row.get("harness_id") or default_harness_id or ""
        if not hid:
            errors.append(
                _issue(filename, row_num, "harness_id", f"{filename} row {row_num}: missing harness_id.")
            )
            continue

        wire_id = row.get("wire_id") or row.get("id") or f"W{idx + 1}"
        from_node = row.get("from_node", "")
        to_node = row.get("to_node", "")
        color = row.get("color", "").strip()
        if not color:
            color = "Gray"
            warnings.append(
                _issue(filename, row_num, "color", f"{filename} row {row_num}: missing color, defaulted to Gray.")
            )
        color_hex = _color_to_hex(color, row.get("color_hex", ""))

        gauge_raw = row.get("gauge_mm2", "").strip()
        if not gauge_raw:
            gauge_mm2 = 0.5
            warnings.append(
                _issue(
                    filename,
                    row_num,
                    "gauge_mm2",
                    f"{filename} row {row_num}: missing gauge_mm2, defaulted to 0.5 mm2.",
                )
            )
        else:
            try:
                gauge_mm2 = float(gauge_raw)
                if gauge_mm2 <= 0:
                    raise ValueError("non-positive")
            except ValueError:
                errors.append(
                    _issue(
                        filename,
                        row_num,
                        "gauge_mm2",
                        f"{filename} row {row_num}: invalid gauge_mm2 '{gauge_raw}'.",
                    )
                )
                continue

        length_raw = row.get("length_mm", "").strip()
        if not length_raw:
            length_mm = 300.0
            warnings.append(
                _issue(
                    filename,
                    row_num,
                    "length_mm",
                    f"{filename} row {row_num}: missing length_mm, defaulted to 300 mm.",
                )
            )
        else:
            try:
                length_mm = float(length_raw)
                if length_mm <= 0:
                    raise ValueError("non-positive")
            except ValueError:
                errors.append(
                    _issue(
                        filename,
                        row_num,
                        "length_mm",
                        f"{filename} row {row_num}: invalid length_mm '{length_raw}'.",
                    )
                )
                continue

        current_raw = row.get("current_a", "").strip()
        try:
            current_a = float(current_raw) if current_raw else 1.0
        except ValueError:
            current_a = 1.0

        net_name = row.get("net_name") or row.get("circuit_name") or wire_id

        wires_by_harness[hid].append(
            {
                "_idx": idx,
                "file": filename,
                "row": row_num,
                "harness_id": hid,
                "wire_id": wire_id,
                "from_node": from_node,
                "to_node": to_node,
                "test_port_from": row.get("test_port_from", ""),
                "test_port_to": row.get("test_port_to", ""),
                "color": color,
                "color_hex": color_hex,
                "gauge_mm2": gauge_mm2,
                "length_mm": length_mm,
                "net_name": net_name,
                "current_a": current_a,
                "is_redundant": _parse_bool(row.get("is_redundant"), default=False),
            }
        )

    return wires_by_harness


def parse_import_files(files: List[Tuple[str, bytes]]) -> Dict[str, Any]:
    """Parse 1 flat CSV, up to 3 relational CSVs, or 1 ZIP into validated HarnessSpecs."""
    warnings: List[Dict[str, Any]] = []
    errors: List[Dict[str, Any]] = []
    auto_assigned_ports: Dict[str, Dict[str, str]] = {}

    unpacked, unpack_errors = _unpack_files(files)
    if unpack_errors:
        return {
            "harnesses": [],
            "warnings": warnings,
            "errors": unpack_errors,
            "auto_assigned_ports": auto_assigned_ports,
        }

    # Check total row count <= 2000
    decoded: Dict[str, Tuple[List[str], List[Tuple[int, Dict[str, str]]]]] = {}
    total_rows = 0
    for fname, raw in unpacked.items():
        headers, rows = _decode_csv_bytes(fname, raw)
        decoded[fname] = (headers, rows)
        total_rows += len(rows)

    if total_rows > MAX_IMPORT_ROWS:
        errors.append(
            _issue(
                next(iter(unpacked.keys())),
                0,
                "",
                f"Total row count ({total_rows}) exceeds maximum allowed ({MAX_IMPORT_ROWS}).",
            )
        )
        return {
            "harnesses": [],
            "warnings": warnings,
            "errors": errors,
            "auto_assigned_ports": auto_assigned_ports,
        }

    harnesses_out: List[Dict[str, Any]] = []

    # Determine mode: single flat CSV vs 3-file schema
    is_single_flat = len(decoded) == 1 and "wires.csv" not in decoded and "harnesses.csv" not in decoded and "connectors.csv" not in decoded

    if is_single_flat:
        fname, (headers, rows) = next(iter(decoded.items()))
        known = set(FLAT_CSV_COLUMNS) | FLAT_OPTIONAL_COLUMNS
        _warn_unknown_columns(fname, headers, known, warnings)

        if not rows:
            errors.append(_issue(fname, 0, "", f"{fname}: CSV contains no data rows."))
            return {
                "harnesses": [],
                "warnings": warnings,
                "errors": errors,
                "auto_assigned_ports": auto_assigned_ports,
            }

        meta_by_hid: Dict[str, Dict[str, Any]] = {}
        for _, row in rows:
            hid = row.get("harness_id", "").strip()
            if hid and hid not in meta_by_hid:
                meta_by_hid[hid] = {
                    "car": row.get("car", ""),
                    "tier_label": row.get("tier_label", "") or "Imported",
                    "name": row.get("name", ""),
                    "description": row.get("description", ""),
                }

        wires_by_hid = _parse_wire_rows(fname, rows, None, warnings, errors)
        for hid, raw_wires in wires_by_hid.items():
            built = _build_harness(
                hid,
                meta_by_hid.get(hid, {"tier_label": "Imported"}),
                None,
                raw_wires,
                warnings,
                errors,
                auto_assigned_ports,
            )
            if built is not None:
                harnesses_out.append(built)
    else:
        # Relational 3-file mode (harnesses.csv, connectors.csv, wires.csv)
        if "wires.csv" not in decoded:
            errors.append(
                _issue("upload", 0, "", "Multi-file import requires wires.csv.")
            )
            return {
                "harnesses": [],
                "warnings": warnings,
                "errors": errors,
                "auto_assigned_ports": auto_assigned_ports,
            }

        meta_by_hid: Dict[str, Dict[str, Any]] = {}
        if "harnesses.csv" in decoded:
            h_headers, h_rows = decoded["harnesses.csv"]
            _warn_unknown_columns("harnesses.csv", h_headers, HARNESSES_CSV_KNOWN, warnings)
            for row_num, row in h_rows:
                hid = (row.get("harness_id") or row.get("id") or "").strip()
                if not hid:
                    errors.append(
                        _issue("harnesses.csv", row_num, "harness_id", "harnesses.csv: missing harness_id.")
                    )
                    continue
                meta_by_hid[hid] = {
                    "name": row.get("name", ""),
                    "car": row.get("car", ""),
                    "tier_label": row.get("tier_label", "") or "Imported",
                    "description": row.get("description", ""),
                    "is_simulated": row.get("is_simulated", "true"),
                }

        default_hid = next(iter(meta_by_hid.keys())) if len(meta_by_hid) == 1 else None

        conn_by_hid: Optional[Dict[str, Dict[str, Dict[str, Any]]]] = None
        if "connectors.csv" in decoded:
            c_headers, c_rows = decoded["connectors.csv"]
            _warn_unknown_columns("connectors.csv", c_headers, CONNECTORS_CSV_KNOWN, warnings)
            conn_by_hid = defaultdict(dict)
            for row_num, row in c_rows:
                hid = (row.get("harness_id") or default_hid or "").strip()
                cid = (row.get("connector_id") or row.get("id") or "").strip()
                if not hid or not cid:
                    errors.append(
                        _issue(
                            "connectors.csv",
                            row_num,
                            "connector_id",
                            f"connectors.csv row {row_num}: missing harness_id or connector_id.",
                        )
                    )
                    continue
                cav_raw = (row.get("cavity_count") or row.get("cavities") or "").strip()
                try:
                    cav_count = int(cav_raw)
                    if cav_count <= 0:
                        raise ValueError("non-positive")
                except ValueError:
                    errors.append(
                        _issue(
                            "connectors.csv",
                            row_num,
                            "cavity_count",
                            f"connectors.csv row {row_num}: invalid cavity_count '{cav_raw}'.",
                        )
                    )
                    continue

                explicit_ports: Dict[int, int] = {}
                ports_raw = (row.get("test_ports") or row.get("pins") or "").strip()
                if ports_raw:
                    for cav_idx, p_tok in enumerate(ports_raw.split(","), start=1):
                        p_val = _parse_port(p_tok)
                        if p_val is not None and p_val >= 0:
                            explicit_ports[cav_idx] = p_val

                conn_by_hid[hid][cid] = {
                    "name": row.get("name") or cid,
                    "cavity_count": cav_count,
                    "explicit_ports": explicit_ports,
                }

        w_headers, w_rows = decoded["wires.csv"]
        _warn_unknown_columns("wires.csv", w_headers, WIRES_CSV_KNOWN, warnings)
        wires_by_hid = _parse_wire_rows("wires.csv", w_rows, default_hid, warnings, errors)

        all_hids = list(dict.fromkeys(list(meta_by_hid.keys()) + list(wires_by_hid.keys())))
        for hid in all_hids:
            raw_wires = wires_by_hid.get(hid, [])
            if not raw_wires:
                errors.append(
                    _issue("wires.csv", 0, "harness_id", f"Harness '{hid}' has no wires.")
                )
                continue
            conn_defs = conn_by_hid.get(hid) if conn_by_hid is not None else None
            built = _build_harness(
                hid,
                meta_by_hid.get(hid, {"tier_label": "Imported"}),
                conn_defs,
                raw_wires,
                warnings,
                errors,
                auto_assigned_ports,
            )
            if built is not None:
                harnesses_out.append(built)

    return {
        "harnesses": harnesses_out,
        "warnings": warnings,
        "errors": errors,
        "auto_assigned_ports": auto_assigned_ports,
    }


def harness_to_flat_csv(harness: HarnessSpec, meta: Optional[Dict[str, Any]] = None) -> str:
    """Export a HarnessSpec as flat CSV with the synthetic data header comment."""
    meta = meta or {}
    car = meta.get("car", "")
    tier_label = meta.get("tier_label", "Simulated")

    buf = io.StringIO()
    buf.write(f"{SYNTHETIC_CSV_HEADER}\n")
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(FLAT_CSV_COLUMNS)

    for w in harness.wires:
        from_node = harness.pin_labels.get(w.from_pin, f"P{w.from_pin + 1}")
        to_node = harness.pin_labels.get(w.to_pin, f"P{w.to_pin + 1}")
        writer.writerow(
            [
                harness.id,
                car,
                tier_label,
                w.id,
                from_node,
                to_node,
                w.color,
                w.gauge_mm2,
                w.length_mm,
                w.circuit_name,
            ]
        )
    return buf.getvalue()
