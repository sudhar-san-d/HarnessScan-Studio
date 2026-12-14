"""Safe KBL 2.3/2.4 XML parser for HarnessScan Studio."""

from __future__ import annotations

import io
import re
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from xml.etree.ElementTree import Element

import defusedxml.ElementTree as ET
from defusedxml.common import DefusedXmlException

from app.library.parser import COLOR_HEX_MAP
from contracts.models import ConnectorSpec, HarnessSpec, WireSpec

MAX_KBL_BYTES = 20 * 1024 * 1024  # 20 MB limit
DEFAULT_GAUGE_MM2 = 0.5
DEFAULT_LENGTH_MM = 300.0
DEFAULT_COLOR = "Gray"

# DIN 47002 / KBL common colour codes -> English colour names
KBL_COLOR_CODES: Dict[str, str] = {
    "rt": "Red",
    "red": "Red",
    "sw": "Black",
    "blk": "Black",
    "black": "Black",
    "ge": "Yellow",
    "yel": "Yellow",
    "yellow": "Yellow",
    "gn": "Green",
    "grn": "Green",
    "green": "Green",
    "bl": "Blue",
    "blu": "Blue",
    "blue": "Blue",
    "ws": "White",
    "wht": "White",
    "white": "White",
    "or": "Orange",
    "org": "Orange",
    "orange": "Orange",
    "br": "Brown",
    "brn": "Brown",
    "brown": "Brown",
    "vi": "Purple",
    "vio": "Purple",
    "violet": "Purple",
    "purple": "Purple",
    "rs": "Pink",
    "pnk": "Pink",
    "pink": "Pink",
    "gr": "Gray",
    "gry": "Gray",
    "gray": "Gray",
    "grey": "Gray",
    "tan": "Tan",
}

KNOWN_KBL_TAGS = {
    "KBL_container",
    "Part",
    "General_wire",
    "Harness",
    "Part_number",
    "Description",
    "Connector_occurrence",
    "Contact_point",
    "Wire_occurrence",
    "Wire_number",
    "Length_information",
    "Length_type",
    "Length_value",
    "Value_component",
    "Unit_component",
    "Cross_section_area",
    "Wire_colour",
    "Colour_type",
    "Colour_value",
    "Connection",
    "Signal_name",
    "Net_name",
    "Wire",
    "Extremities",
    "Node",
    "Id",
    "Cavity_number",
    "Position_on_wire",
}


def _local_tag(tag: str) -> str:
    """Strip XML namespace prefix from an element tag."""
    if "}" in tag:
        return tag.split("}", 1)[1]
    if ":" in tag:
        return tag.split(":", 1)[1]
    return tag


def _find_child(elem: Element, name: str) -> Optional[Element]:
    for child in elem:
        if _local_tag(child.tag) == name:
            return child
    return None


def _find_children(elem: Element, name: str) -> List[Element]:
    return [child for child in elem if _local_tag(child.tag) == name]


def _child_text(elem: Element, names: Tuple[str, ...]) -> str:
    for name in names:
        child = _find_child(elem, name)
        if child is not None and child.text and child.text.strip():
            return child.text.strip()
    return ""


def _natural_cavity_key(label: str) -> Tuple[int, Any]:
    s = label.strip()
    if s.isdigit():
        return (0, int(s))
    m = re.search(r"(\d+)$", s)
    if m:
        return (1, int(m.group(1)), s)
    return (2, s)


def _extract_float_value(elem: Optional[Element]) -> Optional[float]:
    if elem is None:
        return None
    val_el = _find_child(elem, "Value_component")
    raw = val_el.text.strip() if (val_el is not None and val_el.text) else (elem.text or "").strip()
    if not raw:
        return None
    try:
        val = float(raw)
        return val if val > 0 else None
    except ValueError:
        return None


def _extract_color(elem: Optional[Element]) -> Optional[str]:
    if elem is None:
        return None
    for sub in ("Colour_type", "Colour_value", "Color_type", "Color_value"):
        txt = _child_text(elem, (sub,))
        if txt:
            mapped = KBL_COLOR_CODES.get(txt.lower())
            if mapped:
                return mapped
            return txt.title()
    if elem.text and elem.text.strip():
        txt = elem.text.strip()
        return KBL_COLOR_CODES.get(txt.lower(), txt.title())
    return None


def _color_hex(color_name: str) -> str:
    return COLOR_HEX_MAP.get(color_name.strip().lower(), "#94A3B8")


def _empty_result(
    errors: List[str],
    warnings: Optional[List[str]] = None,
    unsupported: Optional[List[str]] = None,
) -> Dict[str, Any]:
    unsup = sorted(set(unsupported or []))
    return {
        "harness": None,
        "meta": {},
        "warnings": warnings or [],
        "errors": errors,
        "unsupported_elements": unsup,
        "report": {
            "connectors": 0,
            "wires": 0,
            "nets": 0,
            "splices": 0,
            "pins": 0,
            "unsupported_elements": len(unsup),
        },
    }


class _UnionFind:
    def __init__(self) -> None:
        self.parent: Dict[int, int] = {}

    def find(self, x: int) -> int:
        if x not in self.parent:
            self.parent[x] = x
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            if ra < rb:
                self.parent[rb] = ra
            else:
                self.parent[ra] = rb


def parse_kbl_bytes(raw: bytes, filename: str = "upload.kbl") -> Dict[str, Any]:
    """Safely parse a KBL 2.3/2.4 XML document into a HarnessSpec + conversion report.

    Never crashes on malformed or unsupported KBLs. Enforces a 20 MB limit and disables
    external entities via ``defusedxml.ElementTree``.
    """
    if len(raw) > MAX_KBL_BYTES:
        return _empty_result(
            [f"{filename}: file size {len(raw)} bytes exceeds 20 MB limit ({MAX_KBL_BYTES} bytes)."]
        )
    if not raw.strip():
        return _empty_result([f"{filename}: empty KBL file."])

    try:
        root = ET.fromstring(raw)
    except DefusedXmlException as exc:
        return _empty_result([f"{filename}: unsafe XML rejected ({exc})."])
    except ET.ParseError as exc:
        return _empty_result([f"{filename}: malformed XML ({exc})."])
    except Exception as exc:
        return _empty_result([f"{filename}: failed to parse XML ({exc})."])

    warnings: List[str] = []
    errors: List[str] = []
    unsupported: set[str] = set()

    # Collect unsupported elements anywhere in the document
    for elem in root.iter():
        tag = _local_tag(elem.tag)
        if tag not in KNOWN_KBL_TAGS:
            unsupported.add(tag)

    root_tag = _local_tag(root.tag)
    if root_tag == "Harness":
        harness_el = root
    elif root_tag == "KBL_container":
        harness_el = _find_child(root, "Harness")
    else:
        return _empty_result(
            [f"{filename}: root element <{root_tag}> is not <KBL_container> or <Harness>."],
            unsupported=list(unsupported),
        )

    if harness_el is None:
        return _empty_result(
            [f"{filename}: no <Harness> element found inside <KBL_container>."],
            unsupported=list(unsupported),
        )

    # Index <Part> / <General_wire> definitions
    parts_by_id: Dict[str, Element] = {}
    for tag_name in ("Part", "General_wire"):
        for pel in _find_children(root, tag_name):
            pid = pel.attrib.get("id") or _child_text(pel, ("Id",))
            if pid:
                parts_by_id[pid] = pel

    raw_hid = harness_el.attrib.get("id") or _child_text(harness_el, ("Id", "Part_number")) or Path(filename).stem
    harness_id = re.sub(r"[^A-Za-z0-9_-]+", "_", raw_hid).strip("_") or "kbl_harness"
    part_number = _child_text(harness_el, ("Part_number",)) or harness_id
    description = _child_text(harness_el, ("Description",)) or f"Imported KBL harness ({part_number})"

    # 1. Connectors & Contact_points -> assign global pins 0..N-1 by cavity order
    connectors: List[ConnectorSpec] = []
    cp_id_to_pin: Dict[str, int] = {}
    pin_labels: Dict[int, str] = {}
    next_pin = 0

    conn_elems = _find_children(harness_el, "Connector_occurrence")
    if not conn_elems:
        return _empty_result(
            [f"{filename}: harness '{harness_id}' has no <Connector_occurrence> elements."],
            warnings=warnings,
            unsupported=list(unsupported),
        )

    for c_idx, cel in enumerate(conn_elems, start=1):
        cid = _child_text(cel, ("Id",)) or cel.attrib.get("id") or f"C{c_idx}"
        cname = _child_text(cel, ("Part_number", "Description")) or cid
        cp_elems = _find_children(cel, "Contact_point")
        if not cp_elems:
            warnings.append(f"Connector '{cid}' has no <Contact_point> entries; skipped.")
            continue

        cp_records: List[Tuple[str, str]] = []
        for p_idx, cp_el in enumerate(cp_elems, start=1):
            cp_xml_id = cp_el.attrib.get("id") or f"cp_{cid}_{p_idx}"
            cav_label = _child_text(cp_el, ("Id", "Cavity_number")) or str(p_idx)
            cp_records.append((cp_xml_id, cav_label))

        cp_records.sort(key=lambda item: _natural_cavity_key(item[1]))

        conn_pins: List[int] = []
        for cp_xml_id, cav_label in cp_records:
            pin = next_pin
            next_pin += 1
            cp_id_to_pin[cp_xml_id] = pin
            cp_id_to_pin[f"{cid}.{cav_label}"] = pin
            pin_labels[pin] = f"{cid}.{cav_label}"
            conn_pins.append(pin)

        connectors.append(
            ConnectorSpec(
                id=cid,
                name=cname,
                pins=conn_pins,
                cavity_count=len(conn_pins),
            )
        )

    total_pins = next_pin
    if total_pins == 0:
        return _empty_result(
            [f"{filename}: no contact points extracted from connectors."],
            warnings=warnings,
            unsupported=list(unsupported),
        )

    # 2. Nodes (splices / junctions)
    node_ids: set[str] = set()
    for nel in _find_children(harness_el, "Node"):
        nid = nel.attrib.get("id") or _child_text(nel, ("Id",))
        if nid:
            node_ids.add(nid)

    # 3. Wire occurrences
    wire_defs: Dict[str, Dict[str, Any]] = {}
    for w_idx, wel in enumerate(_find_children(harness_el, "Wire_occurrence"), start=1):
        wid_key = wel.attrib.get("id") or _child_text(wel, ("Wire_number", "Id")) or f"W{w_idx}"
        wire_num = _child_text(wel, ("Wire_number", "Id")) or wid_key
        part_ref = _child_text(wel, ("Part",))
        part_el = parts_by_id.get(part_ref) if part_ref else None

        # Cross-section area
        gauge = _extract_float_value(_find_child(wel, "Cross_section_area"))
        if gauge is None and part_el is not None:
            gauge = _extract_float_value(_find_child(part_el, "Cross_section_area"))
        if gauge is None:
            gauge = DEFAULT_GAUGE_MM2
            warnings.append(
                f"Wire '{wire_num}' missing <Cross_section_area>; defaulted to {DEFAULT_GAUGE_MM2} mm2."
            )

        # Length
        length_mm: Optional[float] = None
        len_info = _find_child(wel, "Length_information")
        if len_info is not None:
            length_mm = _extract_float_value(_find_child(len_info, "Length_value"))
            if length_mm is None:
                length_mm = _extract_float_value(len_info)
        if length_mm is None:
            length_mm = _extract_float_value(_find_child(wel, "Length_value"))
        if length_mm is None:
            length_mm = DEFAULT_LENGTH_MM
            warnings.append(
                f"Wire '{wire_num}' missing <Length_information>; defaulted to {DEFAULT_LENGTH_MM} mm."
            )

        # Colour
        color = _extract_color(_find_child(wel, "Wire_colour"))
        if color is None and part_el is not None:
            color = _extract_color(_find_child(part_el, "Wire_colour"))
        if color is None:
            color = DEFAULT_COLOR
            warnings.append(f"Wire '{wire_num}' missing <Wire_colour>; defaulted to {DEFAULT_COLOR}.")

        wire_defs[wid_key] = {
            "id": wire_num,
            "gauge_mm2": gauge,
            "length_mm": length_mm,
            "color": color,
            "color_hex": _color_hex(color),
            "signal_name": _child_text(wel, ("Signal_name",)),
        }

    # 4. Connections -> resolve endpoints (Contact_point or Node)
    raw_connections: List[Dict[str, Any]] = []
    node_edges: Dict[str, List[Dict[str, Any]]] = defaultdict(list)

    for c_idx, con_el in enumerate(_find_children(harness_el, "Connection"), start=1):
        wire_ref = _child_text(con_el, ("Wire",))
        wdef = wire_defs.get(wire_ref)
        if wdef is None:
            warnings.append(f"Connection #{c_idx} references unknown wire '{wire_ref}'; skipped.")
            continue

        signal_name = _child_text(con_el, ("Signal_name", "Net_name")) or wdef["signal_name"] or wdef["id"]
        endpoints: List[Tuple[str, str]] = []  # ("cp"|"node", id)

        for ext in _find_children(con_el, "Extremities"):
            cp_ref = _child_text(ext, ("Contact_point",))
            node_ref = _child_text(ext, ("Node",))
            if cp_ref:
                endpoints.append(("cp", cp_ref))
            elif node_ref:
                endpoints.append(("node", node_ref))

        if len(endpoints) < 2:
            for cp_el in _find_children(con_el, "Contact_point"):
                if cp_el.text and cp_el.text.strip():
                    endpoints.append(("cp", cp_el.text.strip()))
            for n_el in _find_children(con_el, "Node"):
                if n_el.text and n_el.text.strip():
                    endpoints.append(("node", n_el.text.strip()))

        if len(endpoints) < 2:
            warnings.append(
                f"Connection '{wdef['id']}' has fewer than 2 endpoints; skipped."
            )
            continue

        ep_a, ep_b = endpoints[0], endpoints[1]
        entry = {
            "idx": c_idx,
            "wire": wdef,
            "signal_name": signal_name,
            "ep_a": ep_a,
            "ep_b": ep_b,
        }
        raw_connections.append(entry)
        if ep_a[0] == "node":
            node_ids.add(ep_a[1])
            node_edges[ep_a[1]].append(entry)
        if ep_b[0] == "node":
            node_ids.add(ep_b[1])
            node_edges[ep_b[1]].append(entry)

    # 5. Build WireSpec list & Splice groups
    wire_specs: List[WireSpec] = []
    splices: List[List[int]] = []
    uf = _UnionFind()
    for p in range(total_pins):
        uf.find(p)

    # Direct pin-to-pin connections
    for entry in raw_connections:
        ep_a, ep_b = entry["ep_a"], entry["ep_b"]
        if ep_a[0] == "cp" and ep_b[0] == "cp":
            pin_a = cp_id_to_pin.get(ep_a[1])
            pin_b = cp_id_to_pin.get(ep_b[1])
            if pin_a is None or pin_b is None:
                warnings.append(
                    f"Wire '{entry['wire']['id']}' references unknown contact point; skipped."
                )
                continue
            w = entry["wire"]
            wire_specs.append(
                WireSpec(
                    id=w["id"],
                    from_pin=pin_a,
                    to_pin=pin_b,
                    color=w["color"],
                    color_hex=w["color_hex"],
                    gauge_mm2=w["gauge_mm2"],
                    length_mm=w["length_mm"],
                    circuit_name=entry["signal_name"],
                )
            )
            uf.union(pin_a, pin_b)

    # Node / splice connected components
    visited_nodes: set[str] = set()
    for nid in sorted(node_edges.keys()):
        if nid in visited_nodes:
            continue
        queue = [nid]
        comp_nodes: set[str] = set()
        comp_entries: List[Dict[str, Any]] = []
        seen_idx: set[int] = set()
        while queue:
            cur = queue.pop(0)
            if cur in comp_nodes:
                continue
            comp_nodes.add(cur)
            visited_nodes.add(cur)
            for entry in node_edges[cur]:
                if entry["idx"] not in seen_idx:
                    seen_idx.add(entry["idx"])
                    comp_entries.append(entry)
                for kind, ref in (entry["ep_a"], entry["ep_b"]):
                    if kind == "node" and ref not in comp_nodes:
                        queue.append(ref)

        branches: List[Tuple[int, Dict[str, Any]]] = []
        extra_length = 0.0
        for entry in comp_entries:
            ep_a, ep_b = entry["ep_a"], entry["ep_b"]
            if ep_a[0] == "cp" and ep_b[0] == "node":
                pin = cp_id_to_pin.get(ep_a[1])
                if pin is not None:
                    branches.append((pin, entry))
            elif ep_b[0] == "cp" and ep_a[0] == "node":
                pin = cp_id_to_pin.get(ep_b[1])
                if pin is not None:
                    branches.append((pin, entry))
            elif ep_a[0] == "node" and ep_b[0] == "node":
                extra_length += entry["wire"]["length_mm"]

        unique_pins = sorted({pin for pin, _ in branches})
        if len(unique_pins) < 2:
            warnings.append(f"Splice/Node '{nid}' connects fewer than 2 valid pins; skipped.")
            continue

        # Splice = 3+ endpoints (or 3+ branches)
        if len(branches) >= 3 or len(unique_pins) >= 3:
            splices.append(unique_pins)

        hub_pin, hub_entry = branches[0]
        hub_len = hub_entry["wire"]["length_mm"] + extra_length
        other_branches = [(p, e) for p, e in branches[1:] if p != hub_pin]
        if not other_branches:
            continue

        for idx_b, (target_pin, b_entry) in enumerate(other_branches):
            w = b_entry["wire"]
            seg_len = w["length_mm"] + (hub_len if idx_b == 0 else 0.0)
            wire_specs.append(
                WireSpec(
                    id=w["id"],
                    from_pin=hub_pin,
                    to_pin=target_pin,
                    color=w["color"],
                    color_hex=w["color_hex"],
                    gauge_mm2=w["gauge_mm2"],
                    length_mm=round(seg_len, 2),
                    circuit_name=b_entry["signal_name"],
                )
            )
            uf.union(hub_pin, target_pin)

    # Active electrical nets from Union-Find (2+ pins)
    comp_map: Dict[int, List[int]] = defaultdict(list)
    for p in range(total_pins):
        comp_map[uf.find(p)].append(p)

    active_nets = [sorted(pins) for pins in comp_map.values() if len(pins) >= 2]

    spec = HarnessSpec(
        id=harness_id,
        name=part_number if part_number != harness_id else harness_id.replace("_", " ").title(),
        description=description,
        connectors=connectors,
        wires=wire_specs,
        splices=splices,
        pin_labels=pin_labels,
        is_simulated=True,
    )

    unsup_list = sorted(unsupported)
    meta = {
        "car": "VW Old Beetle" if "beetle" in harness_id.lower() else "KBL Import",
        "tier_label": "Analysis (>16p)" if total_pins > 16 else "Scannable (<=16p)",
        "part_number": part_number,
        "source_file": filename,
        "pin_count": total_pins,
        "scannable": total_pins <= 16,
    }
    report = {
        "connectors": len(connectors),
        "wires": len(raw_connections) if raw_connections else len(wire_specs),
        "nets": len(active_nets),
        "splices": len(splices),
        "pins": total_pins,
        "unsupported_elements": len(unsup_list),
    }

    return {
        "harness": spec.model_dump(),
        "meta": meta,
        "warnings": warnings,
        "errors": errors,
        "unsupported_elements": unsup_list,
        "report": report,
    }


def parse_kbl_import_files(files: List[Tuple[str, bytes]]) -> Dict[str, Any]:
    """Parse one or more `.kbl` / `.xml` files or a single `.zip` containing KBL files."""
    if not files:
        return {"harnesses": [], "warnings": [], "errors": ["No files provided."], "reports": []}

    total_bytes = sum(len(data) for _, data in files)
    if total_bytes > MAX_KBL_BYTES:
        return {
            "harnesses": [],
            "warnings": [],
            "errors": [f"Total upload size {total_bytes} bytes exceeds 20 MB limit."],
            "reports": [],
        }

    kbl_entries: List[Tuple[str, bytes]] = []
    if len(files) == 1 and files[0][0].lower().endswith(".zip"):
        zip_name, zip_bytes = files[0]
        try:
            with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
                infos = [info for info in zf.infolist() if not info.is_dir()]
                uncompressed = sum(info.file_size for info in infos)
                if uncompressed > MAX_KBL_BYTES:
                    return {
                        "harnesses": [],
                        "warnings": [],
                        "errors": [f"{zip_name}: uncompressed size ({uncompressed} bytes) exceeds 20 MB limit."],
                        "reports": [],
                    }
                for info in infos:
                    base = info.filename.replace("\\", "/").split("/")[-1]
                    if not base or base.startswith("."):
                        continue
                    if base.lower().endswith((".kbl", ".xml")):
                        kbl_entries.append((base, zf.read(info.filename)))
        except zipfile.BadZipFile:
            return {
                "harnesses": [],
                "warnings": [],
                "errors": [f"{zip_name}: invalid ZIP archive."],
                "reports": [],
            }
    else:
        for fname, data in files:
            base = fname.replace("\\", "/").split("/")[-1]
            if not base.lower().endswith((".kbl", ".xml")):
                return {
                    "harnesses": [],
                    "warnings": [],
                    "errors": [f"{fname}: only .kbl, .xml, or .zip files are supported."],
                    "reports": [],
                }
            kbl_entries.append((base, data))

    if not kbl_entries:
        return {
            "harnesses": [],
            "warnings": [],
            "errors": ["No .kbl or .xml files found in upload."],
            "reports": [],
        }

    harnesses: List[Dict[str, Any]] = []
    all_warnings: List[str] = []
    all_errors: List[str] = []
    reports: List[Dict[str, Any]] = []

    for fname, data in kbl_entries:
        parsed = parse_kbl_bytes(data, filename=fname)
        all_warnings.extend(parsed["warnings"])
        all_errors.extend(parsed["errors"])
        reports.append({"file": fname, **parsed["report"], "unsupported_elements_list": parsed["unsupported_elements"]})
        if parsed["harness"] is not None:
            harnesses.append(
                {
                    "spec": parsed["harness"],
                    "meta": parsed["meta"],
                    "report": parsed["report"],
                    "warnings": parsed["warnings"],
                    "unsupported_elements": parsed["unsupported_elements"],
                }
            )

    return {
        "harnesses": harnesses,
        "warnings": all_warnings,
        "errors": all_errors,
        "reports": reports,
    }
