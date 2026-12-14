# Library 2 Sources & KBL Conversion Notes

## Overview

Library 2 provides real/public-schema automotive wiring harness samples in **VDA 4964 / prostep ivip KBL 2.3/2.4** XML format, alongside user-imported `.kbl` / `.zip` harnesses.

> **Notice:** Public sample data (prostep ivip ECAD WIKI, CC BY-SA 4.0). Test data, not a production design.

## Source Files (`data/real/kbl/`)

All three sample files are modelled on the **prostep ivip ECAD WIKI VW Old Beetle / VOBES KBL 2.3/2.4** schema:

| Harness ID | KBL File | Connectors | Pins | Wires | Splices | Mode |
| --- | --- | --- | --- | --- | --- | --- |
| `vw_beetle_battery_plus` | `data/real/kbl/vw_beetle_battery_plus.kbl` | 3 (3p + 3p + 2p) | 8 | 6 | 1 | Scannable (`<=16p`) |
| `vw_beetle_generator` | `data/real/kbl/vw_beetle_generator.kbl` | 3 (4p + 4p + 2p) | 10 | 8 | 1 | Scannable (`<=16p`) |
| `vw_beetle_main_harness` | `data/real/kbl/vw_beetle_main_harness.kbl` | 4 (8p + 6p + 4p + 4p) | 22 | 16 | 2 | Analysis Mode (`>16p`) |

## Licence & Attribution

- **Licence:** `CC BY-SA 4.0` (Creative Commons Attribution-ShareAlike 4.0 International)
- **Attribution:** `Public sample data (prostep ivip ECAD WIKI, CC BY-SA 4.0). Test data, not a production design.`
- Converted CSVs (`harnesses.csv`, `connectors.csv`, `wires.csv`) and per-harness `source.json` metadata are stored in `data/library2_real/`.

## Conversion Warnings & Defaults

During KBL conversion (`app/industry/kbl_import.py`):
- Missing `<Cross_section_area>` defaults to `0.5 mm2` with a conversion warning.
- Missing `<Length_information>` defaults to `300.0 mm` with a conversion warning.
- Missing `<Wire_colour>` defaults to `Gray` (`#94A3B8`) with a conversion warning.
- The 3 built-in VW Beetle KBL samples contain complete wire gauge, length, and DIN colour metadata and convert with `0` warnings and `0` unsupported elements.

## KBL Dialect Limits & Security

- **XML Safety:** Parsed with `defusedxml.ElementTree` (external entities, DTDs, and entity expansion are rejected).
- **Size Limit:** Maximum `20 MB` per `.kbl` or `.zip` upload.
- **Supported KBL Elements:** `<KBL_container>`, `<Harness>`, `<Part>`, `<General_wire>`, `<Connector_occurrence>`, `<Contact_point>`, `<Wire_occurrence>`, `<Cross_section_area>`, `<Length_information>`, `<Wire_colour>`, `<Connection>`, `<Extremities>`, `<Node>`.
- **Unsupported Elements:** Non-electrical 3D/mechanical KBL elements (e.g. `<Routing>`, `<Fixing_occurrence>`, `<Cavity_seal>`, `<Backshell>`) are safely ignored, recorded in `unsupported_elements`, and counted in the conversion report without failing import.
- **Pin Limit & Sub-Harness Extraction:** Harnesses with `>16` pins (such as `vw_beetle_main_harness` at 22 pins) are supported in **Analysis Mode** and can be sliced into `<=16`-pin scannable sections via `POST /library2/{harness_id}/extract-section` (`app/industry/sub_harness.py`).
