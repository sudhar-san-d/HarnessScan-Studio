# Engineering Decisions

1. **Default Stack**: Using Python 3.12 (installed) with FastAPI, WebSockets, networkx, scipy, pydantic, pandas, pywebview, and React + TypeScript + Vite + Tailwind + Zustand + Lucide icons.
2. **Fonts & Icons**: Bundling Inter and JetBrains Mono locally (or `@fontsource/inter` and `@fontsource/jetbrains-mono`) and Lucide icons (`lucide-react`) so zero external network calls are made at runtime.
3. **Graph & Rig Rendering**: Using custom SVG + CSS/Framer Motion for the Bench hero rig (16 channels + 4 connectors is lightweight for SVG at 60fps) and custom interactive SVG / Cytoscape or force-layout for Netlist Graph & Compare ribbons so linked selection and synchronized pan/zoom work reliably offline.
4. **Data & Currency**: All costs use INR (`Rs`) with editable defaults in Settings (copper price Rs 0.85/g, connector Rs 45, splice Rs 12, wire termination Rs 8).
5. **16-Pin Convention**: Pins are 0-indexed internally (`0..15`) and labelled `P1..P16` or `C1.1..C4.2` in the UI, strictly <= 16 pins per harness.
6. **Simulation Honesty**: Every screen displays a permanent `SIMULATION` badge, and all CSV/JSON/printable exports include `"Simulated data"` watermarks/fields.
