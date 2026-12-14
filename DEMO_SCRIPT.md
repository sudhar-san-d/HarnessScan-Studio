# HarnessScan Studio — 3-Minute Judge Demo Script

> **Setup:** Launch `run.bat` (or `./run.sh`). Keep the app in full screen (`1920x1080` or `1366x768`). Click **Judge Tour** in the titlebar to step through automatically, or narrate live below.

---

### 0:00 – 0:25 | Hook & Simulation Honesty
> "Wiring harnesses are still tested pin-by-pin against fixed pin tables—so if a competitor or supplier renumbers a connector, naive testers fail. **HarnessScan Studio** is a local, offline software simulation of a 16-channel ESP32 + dual-mux continuity scanner that extracts netlists, matches harnesses by **electrical topology**, and benchmarks copper and cost. Notice the permanent **SIMULATION** badge in the header—no hardware is claimed."

### 0:25 – 0:55 | Workspace 1: Bench & Live Scan
> "Here on the **Bench**, we have our simulated ESP32-S3, two 16:1 multiplexers, a 100 mA constant-current source, and a 12-bit ADC. I'll snap **Golden Harness A** onto the C1–C4 fixture and hit **Space** to scan. As the mux sweeps all 120 pin pairs, you can watch the pulse travel along the actual colored wires, the ADC gauge read low milliohms for connected paths, and the 16×16 scan matrix populate in real time."

### 0:55 – 1:20 | Workspace 4: Benchmark & Hand-Calc Check
> "From the scan, HarnessScan builds the netlist—7 nets, 2 splices—and computes our **Benchmark**: 41.5 g of copper, Rs 311.24 total cost, complexity score 15. Every assumption is editable in Settings, and our independent hand-calculation check confirms 0.00% discrepancy."

### 1:20 – 2:00 | Workspace 3: Topology Compare (A vs B)
> "Now let's load **Competitor Harness B**. B has the *same electrical function* as A, but completely different pin numbering, heavier gauges, and separate home-run wires instead of a 12V splice. In **Compare**, our VF2 / Weisfeiler-Lehman + linear-assignment matcher aligns them structurally—green for matched, orange for matched-with-extras. Even if I toggle **Hide Pin Numbers**, you can see the structural correspondence is exact."

### 2:00 – 2:35 | Live Fault Injection & Optimization Report
> "Back on the Bench, let's use the **Sabotage** tool to cut a wire (`OPEN`) and rescan. Instantly, the fault is flagged in the Inspector and **Report** tab. Here we also get rule-based optimization suggestions—like removing Competitor B's redundant wire or sharing a splice—with **Apply & Recompute** updating mass and cost live. Exports to CSV and JSON are watermarked *Simulated data*."

### 2:35 – 3:00 | Validation Suite (Proof)
> "Finally, in the bottom **Validation** dock, one click runs our automated proof: **10/10** scan accuracy, **50/50** random pin relabellings matched via VF2 isomorphism, all 4 planted fault types detected, cost within 10% of hand calculation, and full scan-plus-report under 10 seconds. Thank you!"
