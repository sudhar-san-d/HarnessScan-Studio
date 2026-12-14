# HarnessScan Studio — Datasets Specification

All datasets strictly fit within **16 test points (`0..15`)** corresponding to the 16-channel multiplexer rig.
Every number below is identical across `/sim`, `/analysis`, `/contracts/fixtures`, the UI, and CSV/JSON exports.

## 1. Golden Harness A (`golden_a`)
- **Connectors (4 total, 16 pins)**:
  - `C1` (6 pins): `0..5` (`C1.1..C1.6`)
  - `C2` (4 pins): `6..9` (`C2.1..C2.4`)
  - `C3` (4 pins): `10..13` (`C3.1..C3.4`)
  - `C4` (2 pins): `14..15` (`C4.1..C4.2`)
- **Topology**: 7 nets total = **2 splices** (3+ pins) + **5 two-pin circuits**.
- **Wires (9 physical wire segments)**:
  1. `W1` (`PWR_12V`, Splice S1): `0 -> 6` (`C1.1 -> C2.1`), Red `#EF4444`, `1.5 mm2`, `450 mm`, `12 A`
  2. `W2` (`PWR_12V`, Splice S1): `0 -> 10` (`C1.1 -> C3.1`), Red `#EF4444`, `1.5 mm2`, `620 mm`, `12 A`
  3. `W3` (`GND`, Splice S2): `1 -> 7` (`C1.2 -> C2.2`), Black `#64748B`, `1.5 mm2`, `480 mm`, `12 A`
  4. `W4` (`GND`, Splice S2): `1 -> 14` (`C1.2 -> C4.1`), Black `#64748B`, `1.5 mm2`, `710 mm`, `12 A`
  5. `W5` (`CAN_H`): `2 -> 8` (`C1.3 -> C2.3`), Yellow `#EAB308`, `0.5 mm2`, `500 mm`, `0.5 A`
  6. `W6` (`CAN_L`): `3 -> 9` (`C1.4 -> C2.4`), Green `#22C55E`, `0.5 mm2`, `500 mm`, `0.5 A`
  7. `W7` (`SIG_SPD`): `4 -> 11` (`C1.5 -> C3.2`), Blue `#3B82F6`, `0.35 mm2`, `650 mm`, `0.2 A`
  8. `W8` (`SIG_TEMP`): `5 -> 12` (`C1.6 -> C3.3`), White `#E2E8F0`, `0.35 mm2`, `640 mm`, `0.2 A`
  9. `W9` (`ACT_PWM`): `13 -> 15` (`C3.4 -> C4.2`), Orange `#F97316`, `0.75 mm2`, `380 mm`, `4.0 A`

## 2. Competitor Harness B (`competitor_b`)
- **Same electrical function as A**, **different pin numbering** across `C1..C4`:
  - `C1` (6 pins): `0..5` (pins permuted relative to A)
  - `C2` (4 pins): `6..9` (pins permuted relative to A)
  - `C3` (4 pins): `10..13` (pins permuted relative to A)
  - `C4` (2 pins): `14..15` (pins swapped relative to A)
- **Structural differences ("matched with extras")**:
  - `PWR_12V` is **not** spliced inline: B runs separate full-length home-run wires (`580 mm` and `740 mm`) plus **1 redundant parallel wire** (`is_redundant: true`, `580 mm`), increasing copper mass and triggering the `"Remove redundant parallel wire"` and `"Share a splice"` suggestions.
  - **Two heavier gauges**: `PWR_12V` and `GND` use `2.5 mm2` instead of `1.5 mm2`, and `SIG_SPD` uses `0.75 mm2` instead of `0.35 mm2` (low-current `0.2 A`), triggering `"Reduce gauge on low-current circuit"`.
- **Wires (10 physical wire segments)**:
  1. `WB1` (`PWR_12V`): `5 -> 9` (`C1.6 -> C2.4`), Red `#EF4444`, `2.5 mm2`, `580 mm`, `12 A`
  2. `WB2` (`PWR_12V`): `5 -> 13` (`C1.6 -> C3.4`), Red `#EF4444`, `2.5 mm2`, `740 mm`, `12 A`
  3. `WB3` (`PWR_12V_REDUNDANT`, redundant): `5 -> 9` (`C1.6 -> C2.4`), Red `#EF4444`, `2.5 mm2`, `580 mm`, `12 A`, `is_redundant: true`
  4. `WB4` (`GND`, Splice S2): `4 -> 8` (`C1.5 -> C2.3`), Black `#64748B`, `2.5 mm2`, `510 mm`, `12 A`
  5. `WB5` (`GND`, Splice S2): `4 -> 15` (`C1.5 -> C4.2`), Black `#64748B`, `2.5 mm2`, `730 mm`, `12 A`
  6. `WB6` (`CAN_H`): `3 -> 7` (`C1.4 -> C2.2`), Yellow `#EAB308`, `0.5 mm2`, `520 mm`, `0.5 A`
  7. `WB7` (`CAN_L`): `2 -> 6` (`C1.3 -> C2.1`), Green `#22C55E`, `0.5 mm2`, `520 mm`, `0.5 A`
  8. `WB8` (`SIG_SPD`): `1 -> 12` (`C1.2 -> C3.3`), Blue `#3B82F6`, `0.75 mm2`, `670 mm`, `0.2 A`
  9. `WB9` (`SIG_TEMP`): `0 -> 11` (`C1.1 -> C3.2`), White `#E2E8F0`, `0.35 mm2`, `660 mm`, `0.2 A`
  10. `WB10` (`ACT_PWM`): `10 -> 14` (`C3.1 -> C4.1`), Orange `#F97316`, `0.75 mm2`, `400 mm`, `4.0 A`

## 3. Fault Variants of A & Isomorphic Relabelling
- **Fault variants**: toggleable/combinable `open_wire_ids`, `short_pin_pairs`, `swap_pin_pairs`, `extra_splice_pins`.
- **Isomorphic relabelled copy of A**: random permutation of pins `0..15` preserving connector grouping and net connectivity.
