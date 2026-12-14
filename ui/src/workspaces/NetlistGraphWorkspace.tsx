import React, { useMemo, useState } from 'react';
import { GitFork, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { GraphControls } from '../graph/GraphControls';
import { NetlistSvgCanvas } from '../graph/NetlistSvgCanvas';
import { deriveNetsFromHarness } from '../graph/graphLayout';

export const NetlistGraphWorkspace: React.FC = () => {
  const {
    harnesses,
    loadedHarnessId,
    netlist,
    hoveredNetId,
    selectedNetId,
    hoveredPin,
    setHoveredNetId,
    setSelectedNetId,
    setHoveredPin,
  } = useAppStore();

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const activeHarness = useMemo(
    () => harnesses.find((h) => h.id === loadedHarnessId) ?? harnesses[0] ?? null,
    [harnesses, loadedHarnessId],
  );

  const stats = useMemo(() => {
    if (!activeHarness) return { connectors: 0, nets: 0, splices: 0, pins: 0 };
    const nets = netlist && netlist.nets.length > 0 ? netlist.nets : deriveNetsFromHarness(activeHarness);
    const splices = nets.filter((n) => n.is_splice || n.pins.length >= 3).length;
    const pins = activeHarness.connectors.reduce((acc, c) => acc + c.pins.length, 0);
    return {
      connectors: activeHarness.connectors.length,
      nets: nets.length,
      splices,
      pins,
    };
  }, [activeHarness, netlist]);

  const handleReset = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  if (!activeHarness) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0B0F17] text-sm text-slate-400">
        No harness loaded. Select or load a harness to view its netlist graph.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#0B0F17] text-slate-100">
      {/* Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/70 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <GitFork className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold tracking-tight text-slate-100">Netlist Graph</h2>
          </div>
          <span className="rounded-md border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 font-mono text-xs text-slate-300">
            {activeHarness.name}
          </span>
          <div className="hidden items-center gap-2 font-mono text-[11px] text-slate-400 md:flex">
            <span>{stats.connectors} Connectors</span>
            <span>·</span>
            <span>{stats.pins} Pins</span>
            <span>·</span>
            <span>{stats.nets} Nets</span>
            <span>·</span>
            <span className="text-amber-300">{stats.splices} Splices</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Color-blind safe legend */}
          <div className="hidden items-center gap-3 rounded-md border border-slate-800 bg-slate-950/60 px-2.5 py-1 text-[11px] text-slate-300 lg:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-400" />
              <span>2-Pin Net</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rotate-45 bg-amber-400 ring-1 ring-white/50" />
              <span>Splice (3+ Pins)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500 ring-1 ring-slate-900" />
              <span>Suspect Joint</span>
            </span>
          </div>

          {selectedNetId && (
            <button
              type="button"
              onClick={() => setSelectedNetId(null)}
              className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-1 font-mono text-[11px] font-medium text-sky-300 transition-colors hover:bg-sky-500/25"
            >
              <span>Selected: {selectedNetId}</span>
              <X className="h-3 w-3" />
            </button>
          )}

          <GraphControls
            zoom={zoom}
            onZoomIn={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
            onZoomOut={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
            onReset={handleReset}
          />
        </div>
      </div>

      {/* Interactive SVG Canvas */}
      <div className="relative min-h-0 flex-1">
        <NetlistSvgCanvas
          harness={activeHarness}
          netlist={netlist}
          hoveredNetId={hoveredNetId}
          selectedNetId={selectedNetId}
          hoveredPin={hoveredPin}
          setHoveredNetId={setHoveredNetId}
          setSelectedNetId={setSelectedNetId}
          setHoveredPin={setHoveredPin}
          zoom={zoom}
          pan={pan}
          onZoomChange={setZoom}
          onPanChange={setPan}
        />
      </div>
    </div>
  );
};

export default NetlistGraphWorkspace;
