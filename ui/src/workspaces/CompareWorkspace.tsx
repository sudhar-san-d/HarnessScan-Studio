import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Eye, EyeOff, GitCompare, ShieldCheck } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { LIBRARY_CARS, SYNTHETIC_NOTICE } from '../store/libraryData';
import { GraphControls } from '../graph/GraphControls';
import { CompareDiffSvgCanvas } from '../graph/CompareDiffSvgCanvas';
import { MATCH_STATUS_STYLE } from '../graph/graphLayout';

export const CompareWorkspace: React.FC = () => {
  const {
    harnesses,
    libraryItems,
    loadedHarnessId,
    compareHarnessId,
    netlist,
    compareNetlist,
    matchResult,
    benchmark,
    compareBenchmark,
    hoveredNetId,
    selectedNetId,
    hoveredPin,
    setCompareA,
    setCompareB,
    setHoveredNetId,
    setSelectedNetId,
    setHoveredPin,
    runCompare,
  } = useAppStore();

  const [hidePinNumbers, setHidePinNumbers] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  useEffect(() => {
    void runCompare();
  }, [loadedHarnessId, compareHarnessId, runCompare]);

  const refHarness = useMemo(
    () => harnesses.find((h) => h.id === loadedHarnessId) ?? harnesses[0] ?? null,
    [harnesses, loadedHarnessId],
  );

  const targetHarness = useMemo(() => {
    if (!refHarness) return null;
    return (
      harnesses.find((h) => h.id === compareHarnessId) ??
      harnesses.find((h) => h.id !== refHarness.id) ??
      refHarness
    );
  }, [harnesses, compareHarnessId, refHarness]);

  const hasPinPermutation = useMemo(() => {
    if (!matchResult) return true;
    return matchResult.pin_mapping.some((m) => m.ref_pin !== m.target_pin);
  }, [matchResult]);

  const overallStyle = matchResult ? MATCH_STATUS_STYLE[matchResult.overall_status] : null;

  const handleReset = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const applyPresetWorseVsBest = () => {
    const activeItem = libraryItems.find((i) => i.id === loadedHarnessId);
    const car = activeItem?.car ?? LIBRARY_CARS[0];
    const worse = libraryItems.find((i) => i.car === car && i.tier === 1);
    const best = libraryItems.find((i) => i.car === car && i.tier === 5);
    if (worse && best) {
      setCompareA(worse.id);
      setCompareB(best.id);
    }
  };

  const applyPresetSameTierAcrossCars = () => {
    const t3Swift = libraryItems.find((i) => i.car === 'Maruti Swift' && i.tier === 3);
    const t3Creta = libraryItems.find((i) => i.car === 'Hyundai Creta' && i.tier === 3);
    if (t3Swift && t3Creta) {
      setCompareA(t3Swift.id);
      setCompareB(t3Creta.id);
    }
  };

  const applyPresetGoldenVsB = () => {
    setCompareA('golden_a');
    setCompareB('competitor_b');
  };

  const renderPicker = (
    label: string,
    selectedId: string,
    onSelect: (id: string) => void,
    accentClass: string
  ) => {
    const selectedLib = libraryItems.find((i) => i.id === selectedId);
    const selectedCar = selectedLib?.car ?? 'Built-in';
    const cars = Array.from(new Set(libraryItems.map((i) => i.car)));
    const carBuilds = libraryItems
      .filter((i) => i.car === selectedCar)
      .sort((a, b) => a.tier - b.tier);

    return (
      <div className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-950/80 px-2 py-1 text-xs">
        <span className={`font-mono font-semibold ${accentClass}`}>{label}:</span>
        <select
          aria-label={`${label} Car`}
          value={selectedCar}
          onChange={(e) => {
            const nextCar = e.target.value;
            if (nextCar === 'Built-in') {
              onSelect(label === 'A' ? 'golden_a' : 'competitor_b');
            } else {
              const first = libraryItems.find((i) => i.car === nextCar);
              if (first) onSelect(first.id);
            }
          }}
          className="bg-transparent text-slate-200 outline-none cursor-pointer"
        >
          <option value="Built-in" className="bg-[#151A21] text-slate-200">
            Built-in Fixtures
          </option>
          {cars.map((car) => (
            <option key={car} value={car} className="bg-[#151A21] text-slate-200">
              {car}
            </option>
          ))}
        </select>

        {selectedCar === 'Built-in' ? (
          <select
            aria-label={`${label} Fixture`}
            value={selectedId}
            onChange={(e) => onSelect(e.target.value)}
            className={`bg-transparent font-mono font-semibold outline-none cursor-pointer ${accentClass}`}
          >
            <option value="golden_a" className="bg-[#151A21] text-slate-200">
              Golden A
            </option>
            <option value="competitor_b" className="bg-[#151A21] text-slate-200">
              Competitor B
            </option>
          </select>
        ) : (
          <select
            aria-label={`${label} Tier`}
            value={selectedId}
            onChange={(e) => onSelect(e.target.value)}
            className={`bg-transparent font-mono font-semibold outline-none cursor-pointer ${accentClass}`}
          >
            {carBuilds.map((item) => (
              <option key={item.id} value={item.id} className="bg-[#151A21] text-slate-200">
                {item.tier_label}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  };

  const dCopper =
    benchmark && compareBenchmark
      ? compareBenchmark.copper_mass_g - benchmark.copper_mass_g
      : 0;
  const dCost =
    benchmark && compareBenchmark
      ? compareBenchmark.total_cost_rs - benchmark.total_cost_rs
      : 0;

  if (!refHarness || !targetHarness) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0B0F17] text-sm text-slate-400">
        Load two harnesses to compare their netlist structures.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#0B0F17] text-slate-100">
      {/* Top Compare Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-800 bg-slate-900/80 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold tracking-tight text-slate-100">Structural Compare</h2>
          </div>

          {/* Prominent structural match badge */}
          {(hasPinPermutation || matchResult?.is_isomorphic) && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 shadow-sm">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>Pin numbers differ — matched by structure</span>
            </div>
          )}

          {overallStyle && matchResult && (
            <span
              className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold"
              style={{
                color: overallStyle.color,
                backgroundColor: overallStyle.badgeBg,
                borderColor: overallStyle.badgeBorder,
              }}
            >
              <span>{matchResult.overall_status}</span>
              {matchResult.method && <span className="text-slate-400">· {matchResult.method}</span>}
              {matchResult.extra_wires_count > 0 && (
                <span>· +{matchResult.extra_wires_count} extra</span>
              )}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {renderPicker('A', loadedHarnessId, setCompareA, 'text-[#22D3EE]')}
          {renderPicker('B', compareHarnessId, setCompareB, 'text-[#FF8A3D]')}

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={applyPresetWorseVsBest}
              className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              Worse vs Best (same car)
            </button>
            <button
              type="button"
              onClick={applyPresetSameTierAcrossCars}
              className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              Same tier across two cars
            </button>
            <button
              type="button"
              onClick={applyPresetGoldenVsB}
              className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              Golden A vs B
            </button>
          </div>

          {/* Hide Pin Numbers toggle */}
          <button
            type="button"
            onClick={() => setHidePinNumbers((prev) => !prev)}
            aria-pressed={hidePinNumbers}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              hidePinNumbers
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
            }`}
          >
            {hidePinNumbers ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>Hide Pin Numbers</span>
          </button>

          {/* Synchronized Pan/Zoom Controls */}
          <GraphControls
            zoom={zoom}
            onZoomIn={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
            onZoomOut={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
            onReset={handleReset}
          />
        </div>
      </div>

      {/* Headline Result Banner */}
      {benchmark && compareBenchmark && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#111722] px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded bg-[#3DDC97]/15 border border-[#3DDC97]/40 px-2 py-0.5 font-mono font-semibold text-[#3DDC97]">
              HEADLINE RESULT
            </span>
            <span className="font-mono-num font-semibold text-slate-100">
              B vs A: {dCopper >= 0 ? `+${dCopper.toFixed(1)}` : dCopper.toFixed(1)} g copper ·{' '}
              {dCost >= 0 ? `+Rs ${dCost.toFixed(2)}` : `-Rs ${Math.abs(dCost).toFixed(2)}`} / unit
            </span>
            <span className="text-slate-300">— same electrical function, different build</span>
          </div>
          <span className="font-mono text-xs text-[#FFB020]">{SYNTHETIC_NOTICE}</span>
        </div>
      )}

      {/* Main Split Diff SVG + Pin-Mapping Table */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1">
          <CompareDiffSvgCanvas
            refHarness={refHarness}
            targetHarness={targetHarness}
            refNetlist={netlist}
            targetNetlist={compareNetlist}
            matchResult={matchResult}
            hidePinNumbers={hidePinNumbers}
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

        {/* Pin-Mapping Table below */}
        <div className="h-48 shrink-0 overflow-hidden border-t border-slate-800 bg-slate-950/90 flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-800/80 bg-slate-900/60 px-4 py-1.5">
            <span className="font-mono text-[11px] font-semibold tracking-wider text-slate-300 uppercase">
              Structural Pin Mapping ({matchResult?.pin_mapping.length ?? 0} Pins)
            </span>
            {hidePinNumbers && (
              <span className="font-mono text-[11px] text-amber-300">
                Pin labels hidden on graph for structural verification
              </span>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-auto">
            {matchResult && matchResult.pin_mapping.length > 0 ? (
              <table className="w-full border-collapse text-left font-mono text-xs">
                <thead className="sticky top-0 bg-slate-900/95 text-[11px] text-slate-400">
                  <tr className="border-b border-slate-800">
                    <th className="px-4 py-1.5 font-medium">Net / Circuit</th>
                    <th className="px-4 py-1.5 font-medium">Ref Pin ({refHarness.id})</th>
                    <th className="px-2 py-1.5 text-center font-medium">Map</th>
                    <th className="px-4 py-1.5 font-medium">Target Pin ({targetHarness.id})</th>
                    <th className="px-4 py-1.5 font-medium">Permutation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {matchResult.pin_mapping.map((entry) => {
                    const isHovered = hoveredPin === entry.ref_pin;
                    const isPermuted = entry.ref_pin !== entry.target_pin;

                    return (
                      <tr
                        key={`${entry.ref_pin}-${entry.target_pin}`}
                        onMouseEnter={() => setHoveredPin(entry.ref_pin)}
                        onMouseLeave={() => setHoveredPin(null)}
                        className={`cursor-pointer transition-colors ${
                          isHovered ? 'bg-sky-500/15 text-white' : 'text-slate-300 hover:bg-slate-900/80'
                        }`}
                      >
                        <td className="px-4 py-1.5 font-semibold text-slate-200">{entry.net_name}</td>
                        <td className="px-4 py-1.5">
                          <span className="text-sky-300">{entry.ref_label}</span>
                          <span className="ml-1.5 text-slate-500">#{entry.ref_pin}</span>
                        </td>
                        <td className="px-2 py-1.5 text-center text-slate-500">
                          <ArrowRight className="inline h-3 w-3" />
                        </td>
                        <td className="px-4 py-1.5">
                          <span className="text-amber-300">{entry.target_label}</span>
                          <span className="ml-1.5 text-slate-500">#{entry.target_pin}</span>
                        </td>
                        <td className="px-4 py-1.5">
                          {isPermuted ? (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                              Remapped ({entry.ref_pin} → {entry.target_pin})
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-500">Direct</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="flex h-full items-center justify-center font-mono text-xs text-slate-500">
                Waiting for structural comparison result…
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CompareWorkspace;
