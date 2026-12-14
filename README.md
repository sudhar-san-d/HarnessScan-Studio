# HarnessScan Studio

A fully local, offline, software-only **SIMULATION** of an ESP32 + dual-mux wiring-harness continuity scanner, structural topology matcher, fault detector, and cost/copper benchmarking workstation.

> **Disclaimer:** No hardware is connected or required. All ADC readings, multiplexer sweeps, netlists, and exports are simulated (`SIMULATION` badge + `"Simulated data"` watermarks).

## 3-Line Quick Start
```bash
# Windows: double-click or run
run.bat
# Linux / macOS:
./run.sh
```

## Features
- **Bench (Workspace 1):** Interactive ESP32-S3 + dual CD74HC4067 mux + 16-channel bus + C1–C4 fixture rig, drag-and-snap harness loading, 60fps scan pulse animation, live 12-bit ADC gauges, 16×16 scan matrix, and Sabotage fault injection (Open, Short, Swap, Extra Splice).
- **Netlist Graph (Workspace 2):** Clustered bipartite netlist graph with splice junctions and cross-view linked selection.
- **Compare (Workspace 3):** Diff-tool split view with synchronized pan/zoom, structural VF2 + WL/LAP matching, ribbon links, pin-mapping table, and "Hide Pin Numbers" toggle.
- **Benchmark (Workspace 4):** Copper mass, wire length, cost breakdown, complexity score, editable Settings drawer, and independent hand-calculation verification (<10% diff).
- **Report (Workspace 5):** Fault summary, rule-based optimization suggestions with live "Apply & Recompute", plain-English summary, CSV/JSON export, and 1-page printable report.
- **Validation & Judge Tour:** One-click validation suite (10/10 scans, 50× random relabellings, fault matrix, <10% hand-calc, <10s timing) and 3-minute guided Judge Tour.
