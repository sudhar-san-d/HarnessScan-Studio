import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FlaskConical,
  GitBranchPlus,
  Play,
  Scale,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  computeLocalBenchmark,
  buildLocalSuggestions,
} from '../store/fixtures';
import { evaluateWireSizing } from '../store/iso6722';
import { type DecideTabId, useAppStore } from '../store/useAppStore';

interface BatchUnitRow {
  unitId: string;
  seed: number;
  maxResistanceOhm: number;
  faultType: 'NONE' | 'OPEN' | 'SHORT' | 'SWAP' | 'HIGH_R';
  passed: boolean;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export const DecideWorkspace: React.FC = () => {
  const {
    harnesses,
    loadedHarnessId,
    compareHarnessId,
    settings,
    decideTab,
    setDecideTab,
    appliedSuggestionIds,
    applySuggestion,
    focusedWireId,
    setFocusedWireId,
    setSelectedNetId,
    netlist,
    addToast,
  } = useAppStore();

  const [refId, setRefId] = useState(loadedHarnessId);
  const [candId, setCandId] = useState(compareHarnessId);

  useEffect(() => {
    setRefId(loadedHarnessId);
  }, [loadedHarnessId]);

  useEffect(() => {
    setCandId(compareHarnessId);
  }, [compareHarnessId]);

  const refHarness = useMemo(
    () => harnesses.find((h) => h.id === refId) ?? harnesses[0],
    [harnesses, refId]
  );
  const candHarness = useMemo(
    () => harnesses.find((h) => h.id === candId) ?? harnesses[1] ?? harnesses[0],
    [harnesses, candId]
  );

  // Per-wire editable current overrides
  const [currentOverrides, setCurrentOverrides] = useState<Record<string, number>>({});
  useEffect(() => {
    setCurrentOverrides({});
  }, [refHarness?.id]);

  // Verdict calculations
  const verdictData = useMemo(() => {
    if (!refHarness || !candHarness) return null;
    const bmRef = computeLocalBenchmark(refHarness, settings, appliedSuggestionIds);
    const bmCand = computeLocalBenchmark(candHarness, settings, appliedSuggestionIds);
    const dCost = bmCand.total_cost_rs - bmRef.total_cost_rs; // negative = candidate cheaper
    const dCopper = bmCand.copper_mass_g - bmRef.copper_mass_g; // negative = candidate lighter
    const dSplices = bmCand.splices_count - bmRef.splices_count;

    const candSizing = candHarness.wires.map((w) =>
      evaluateWireSizing(w, w.current_a, settings.copper_price_per_g)
    );
    const candUndersized = candSizing.filter((s) => s.status === 'UNDERSIZED').length;
    const refSizing = refHarness.wires.map((w) =>
      evaluateWireSizing(w, w.current_a, settings.copper_price_per_g)
    );
    const refOversized = refSizing.filter((s) => s.status === 'OVERSIZED').length;

    let label: 'Adopt candidate' | 'Copy specific ideas' | 'Improve our design' | 'Keep ours' =
      'Keep ours';
    let tone = '#22D3EE';

    if (candUndersized === 0 && dCost < -15 && dCopper <= 0) {
      label = 'Adopt candidate';
      tone = '#3DDC97';
    } else if (candUndersized === 0 && (dCost < 0 || dCopper < -5 || dSplices < 0)) {
      label = 'Copy specific ideas';
      tone = '#22D3EE';
    } else if (refOversized > 0 || bmRef.splices_count > bmCand.splices_count) {
      label = 'Improve our design';
      tone = '#FFB020';
    } else {
      label = 'Keep ours';
      tone = '#3DDC97';
    }

    const reasons = [
      `Unit BOM cost delta: ${dCost >= 0 ? '+' : ''}Rs ${dCost.toFixed(2)} (${candHarness.name} Rs ${bmCand.total_cost_rs.toFixed(2)} vs ${refHarness.name} Rs ${bmRef.total_cost_rs.toFixed(2)}).`,
      `Copper mass delta: ${dCopper >= 0 ? '+' : ''}${dCopper.toFixed(1)} g (${bmCand.copper_mass_g.toFixed(1)} g vs ${bmRef.copper_mass_g.toFixed(1)} g) with ${dSplices >= 0 ? '+' : ''}${dSplices} splice(s).`,
      candUndersized > 0
        ? `Safety gate: candidate has ${candUndersized} undersized wire(s) exceeding ISO 6722 ampacity.`
        : `ISO 6722 ampacity: 0 undersized wires in candidate; ${refOversized} oversized wire(s) in reference can be downsized.`,
    ];

    return { label, tone, reasons, bmRef, bmCand };
  }, [refHarness, candHarness, settings, appliedSuggestionIds]);

  // Wire Sizing rows for active reference harness
  const sizingRows = useMemo(() => {
    if (!refHarness) return [];
    return refHarness.wires.map((w) => {
      const currentA = currentOverrides[w.id] ?? w.current_a;
      return evaluateWireSizing(w, currentA, settings.copper_price_per_g);
    });
  }, [refHarness, currentOverrides, settings.copper_price_per_g]);

  // Removable splices & parallel wires
  const spliceSuggestions = useMemo(() => {
    if (!refHarness) return [];
    return buildLocalSuggestions(refHarness, settings, appliedSuggestionIds);
  }, [refHarness, settings, appliedSuggestionIds]);

  // Batch QC state (10-unit seeded batch)
  const [batchSeed, setBatchSeed] = useState(4201);
  const [batchUnits, setBatchUnits] = useState<BatchUnitRow[]>([]);

  const runBatchQc = (seedVal: number) => {
    const rng = seededRand(seedVal);
    const units: BatchUnitRow[] = [];
    for (let i = 1; i <= 10; i++) {
      const r = rng();
      const baseR = 0.14 + rng() * 0.08;
      let faultType: BatchUnitRow['faultType'] = 'NONE';
      let maxResistanceOhm = Number(baseR.toFixed(3));
      let passed = true;

      if (r > 0.88) {
        faultType = 'OPEN';
        maxResistanceOhm = 9999;
        passed = false;
      } else if (r > 0.82) {
        faultType = 'HIGH_R';
        maxResistanceOhm = Number((0.85 + rng() * 0.4).toFixed(3));
        passed = false;
      } else if (r > 0.78) {
        faultType = 'SWAP';
        passed = false;
      }

      units.push({
        unitId: `U-${String(i).padStart(2, '0')}`,
        seed: seedVal + i,
        maxResistanceOhm,
        faultType,
        passed,
      });
    }
    setBatchUnits(units);
  };

  useEffect(() => {
    if (batchUnits.length === 0) {
      runBatchQc(batchSeed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const batchSummary = useMemo(() => {
    const total = batchUnits.length || 1;
    const passed = batchUnits.filter((u) => u.passed).length;
    const yieldPct = (passed / total) * 100;
    const counts = new Map<string, number>();
    for (const u of batchUnits) {
      if (!u.passed) {
        counts.set(u.faultType, (counts.get(u.faultType) ?? 0) + 1);
      }
    }
    const pareto = Array.from(counts.entries())
      .map(([fault, count]) => ({ fault, count }))
      .sort((a, b) => b.count - a.count);
    return { passed, total: batchUnits.length, yieldPct, pareto };
  }, [batchUnits]);

  const exportBatchCsv = () => {
    const header = 'unit_id,seed,max_resistance_ohm,fault_type,status\n';
    const body = batchUnits
      .map(
        (u) =>
          `${u.unitId},${u.seed},${u.maxResistanceOhm},${u.faultType},${u.passed ? 'PASS' : 'FAIL'}`
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `batch-qc-${refHarness?.id ?? 'harness'}-seed${batchSeed}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addToast({ type: 'success', title: 'Batch QC Exported', message: 'CSV downloaded.' });
  };

  const handleRowFocusWire = (wireId: string, fromPin: number) => {
    setFocusedWireId(wireId);
    const matchingNet = netlist?.nets.find((n) => n.pins.includes(fromPin));
    if (matchingNet) {
      setSelectedNetId(matchingNet.id);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Header + Sub-tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-semibold text-[#E6EAF0]">
                Engineering Decision Studio
              </h2>
              <span className="rounded border border-[#FFB020]/45 bg-[#FFB020]/10 px-2 py-0.5 font-mono text-[12px] text-[#FFB020]">
                Estimate, not a validated design
              </span>
            </div>
            <p className="text-xs text-[#9AA7B8]">
              Actionable build verdict, ISO 6722 wire sizing, splice pruning, and seeded batch QC.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#232A33] bg-[#151A21] p-1 text-[12px]">
            {(
              [
                { id: 'verdict', label: 'Verdict', icon: Scale },
                { id: 'sizing', label: 'Wire Sizing', icon: Zap },
                { id: 'splices', label: 'Removable Splices & Wires', icon: GitBranchPlus },
                { id: 'batch', label: 'Batch QC', icon: FlaskConical },
              ] as Array<{ id: DecideTabId; label: string; icon: React.ComponentType<{ className?: string }> }>
            ).map((t) => {
              const Icon = t.icon;
              const active = decideTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDecideTab(t.id)}
                  className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#22D3EE] text-[#0E1116]'
                      : 'text-[#9AA7B8] hover:text-[#E6EAF0]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* SUB-TAB 1: VERDICT */}
        {decideTab === 'verdict' && verdictData && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#232A33] bg-[#151A21] p-4 sm:grid-cols-2">
              <label className="space-y-1 text-[12px]">
                <span className="font-medium text-[#9AA7B8]">Our Reference Design</span>
                <select
                  value={refId}
                  onChange={(e) => setRefId(e.target.value)}
                  className="w-full rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1.5 font-mono text-[12px] text-[#22D3EE] outline-none"
                >
                  {harnesses.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.id})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-[12px]">
                <span className="font-medium text-[#9AA7B8]">Candidate Harness</span>
                <select
                  value={candId}
                  onChange={(e) => setCandId(e.target.value)}
                  className="w-full rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1.5 font-mono text-[12px] text-[#FF8A3D] outline-none"
                >
                  {harnesses.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.id})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div
              className="rounded-lg border bg-[#151A21] p-5 space-y-4"
              style={{ borderColor: `${verdictData.tone}66` }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className="rounded-md px-3 py-1.5 text-[14px] font-bold tracking-tight text-[#0E1116]"
                    style={{ backgroundColor: verdictData.tone }}
                  >
                    {verdictData.label}
                  </span>
                  <span className="text-[13px] font-medium text-[#E6EAF0]">
                    {candHarness.name} vs {refHarness.name}
                  </span>
                </div>
                <span className="rounded border border-[#FFB020]/45 bg-[#FFB020]/10 px-2.5 py-1 font-mono text-[12px] text-[#FFB020]">
                  Estimate, not a validated design
                </span>
              </div>

              <div className="space-y-2">
                <div className="text-[12px] font-semibold uppercase tracking-wider text-[#9AA7B8]">
                  3 Explainable Engineering Reasons
                </div>
                <ol className="space-y-2">
                  {verdictData.reasons.map((reason, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 rounded border border-[#232A33] bg-[#0E1116] px-3 py-2 text-[12px] text-[#E6EAF0]"
                    >
                      <span className="font-mono font-semibold text-[#22D3EE]">
                        0{idx + 1}
                      </span>
                      <span>{reason}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 2: WIRE SIZING */}
        {decideTab === 'sizing' && refHarness && (
          <div className="rounded-lg border border-[#232A33] bg-[#151A21] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13px] font-semibold text-[#E6EAF0]">
                  Per-Circuit ISO 6722 Wire Sizing Audit — {refHarness.name}
                </h3>
                <p className="text-[12px] text-[#9AA7B8]">
                  Edit load current (A) to check ampacity margin, V_drop %, and downsizing savings. Click a row to focus the wire.
                </p>
              </div>
              <span className="rounded border border-[#FFB020]/45 bg-[#FFB020]/10 px-2 py-0.5 font-mono text-[12px] text-[#FFB020]">
                Estimate, not a validated design
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[#232A33] font-mono text-[#9AA7B8]">
                    <th className="py-2 text-left">Wire / Circuit</th>
                    <th className="py-2 text-right">Gauge (mm²)</th>
                    <th className="py-2 text-right">Current (A)</th>
                    <th className="py-2 text-right">V_drop %</th>
                    <th className="py-2 text-center">Status</th>
                    <th className="py-2 text-right">Action / Savings</th>
                  </tr>
                </thead>
                <tbody>
                  {sizingRows.map((row) => {
                    const isFocused = focusedWireId === row.wire.id;
                    return (
                      <tr
                        key={row.wire.id}
                        onClick={() => handleRowFocusWire(row.wire.id, row.wire.from_pin)}
                        className={`border-b border-[#232A33]/60 cursor-pointer transition-colors ${
                          isFocused ? 'bg-[#22D3EE]/10' : 'hover:bg-[#1B222C]'
                        }`}
                      >
                        <td className="py-2 pr-2">
                          <div className="font-semibold text-[#E6EAF0]">
                            {row.wire.circuit_name}
                          </div>
                          <div className="font-mono text-[12px] text-[#9AA7B8]">
                            {row.wire.id} • {row.wire.length_mm} mm
                          </div>
                        </td>
                        <td className="py-2 text-right font-mono-num text-[#E6EAF0]">
                          {row.wire.gauge_mm2.toFixed(2)}
                        </td>
                        <td
                          className="py-2 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="number"
                            min={0.5}
                            max={60}
                            step={0.5}
                            aria-label={`Current for ${row.wire.id}`}
                            value={row.currentA}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isFinite(val) && val >= 0) {
                                setCurrentOverrides((prev) => ({
                                  ...prev,
                                  [row.wire.id]: val,
                                }));
                              }
                            }}
                            className="w-20 rounded border border-[#232A33] bg-[#0E1116] px-2 py-0.5 text-right font-mono-num text-[12px] text-[#22D3EE] outline-none focus:border-[#22D3EE]"
                          />
                        </td>
                        <td className="py-2 text-right font-mono-num text-[#E6EAF0]">
                          {row.vDropPct.toFixed(2)}%
                        </td>
                        <td className="py-2 text-center">
                          {row.status === 'OK' && (
                            <span className="rounded border border-[#3DDC97]/40 bg-[#3DDC97]/15 px-2 py-0.5 font-mono text-[12px] text-[#3DDC97]">
                              OK
                            </span>
                          )}
                          {row.status === 'OVERSIZED' && (
                            <span className="rounded border border-[#22D3EE]/40 bg-[#22D3EE]/15 px-2 py-0.5 font-mono text-[12px] text-[#22D3EE]">
                              OVERSIZED
                            </span>
                          )}
                          {row.status === 'UNDERSIZED' && (
                            <span className="inline-flex items-center gap-1 rounded border border-[#FF5470]/50 bg-[#FF5470]/15 px-2 py-0.5 font-mono text-[12px] text-[#FF5470]">
                              <AlertTriangle className="h-3 w-3" />
                              UNDERSIZED
                            </span>
                          )}
                        </td>
                        <td className="py-2 text-right font-mono-num">
                          {row.status === 'OVERSIZED' ? (
                            <span className="text-[#3DDC97]">
                              → {row.neededRow.gauge_mm2}mm² (save {row.savingsG}g / Rs {row.savingsRs})
                            </span>
                          ) : row.status === 'UNDERSIZED' ? (
                            <span className="text-[#FF5470]">
                              Safety risk — need ≥{row.neededRow.gauge_mm2}mm²
                            </span>
                          ) : (
                            <span className="text-[#9AA7B8]">+{row.marginPct}% margin</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUB-TAB 3: REMOVABLE SPLICES & PARALLEL WIRES */}
        {decideTab === 'splices' && (
          <div className="rounded-lg border border-[#232A33] bg-[#151A21] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#3DDC97]" />
                <h3 className="text-[13px] font-semibold text-[#E6EAF0]">
                  Removable Splices, Redundant Parallel Wires &amp; Gauge Optimizations
                </h3>
              </div>
              <span className="rounded border border-[#FFB020]/45 bg-[#FFB020]/10 px-2 py-0.5 font-mono text-[12px] text-[#FFB020]">
                Estimate, not a validated design
              </span>
            </div>

            <div className="space-y-2.5">
              {spliceSuggestions.map((sug) => {
                const isApplied = appliedSuggestionIds.includes(sug.id);
                return (
                  <div
                    key={sug.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5 ${
                      isApplied
                        ? 'border-[#3DDC97]/50 bg-[#3DDC97]/10'
                        : 'border-[#232A33] bg-[#0E1116]'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="rounded border border-[#232A33] bg-[#151A21] px-2 py-0.5 font-mono text-[12px] text-[#22D3EE]">
                          {sug.rule}
                        </span>
                        <span className="text-[13px] font-semibold text-[#E6EAF0]">
                          {sug.title}
                        </span>
                      </div>
                      <p className="text-[12px] text-[#9AA7B8]">{sug.description}</p>
                      <div className="font-mono-num text-[12px] text-[#3DDC97]">
                        Est. savings: {sug.savings_g.toFixed(1)} g copper • Rs {sug.savings_rs.toFixed(2)} / unit
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void applySuggestion(sug.id)}
                      className={`rounded px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                        isApplied
                          ? 'border border-[#3DDC97] bg-transparent text-[#3DDC97] hover:bg-[#3DDC97]/15'
                          : 'bg-[#3DDC97] text-[#0E1116] hover:bg-[#3DDC97]/90'
                      }`}
                    >
                      {isApplied ? 'Applied (Revert)' : 'Apply & Recompute'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SUB-TAB 4: BATCH QC */}
        {decideTab === 'batch' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#232A33] bg-[#151A21] p-4">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-[12px]">
                  <span className="text-[#9AA7B8]">Seed:</span>
                  <input
                    type="number"
                    value={batchSeed}
                    onChange={(e) => setBatchSeed(Number(e.target.value) || 4201)}
                    className="w-24 rounded border border-[#232A33] bg-[#0E1116] px-2 py-1 font-mono-num text-[12px] text-[#E6EAF0] outline-none"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => runBatchQc(batchSeed)}
                  className="flex items-center gap-1.5 rounded bg-[#22D3EE] px-3 py-1.5 text-[12px] font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Run 10-Unit Batch
                </button>
              </div>

              <div className="flex items-center gap-3">
                <div className="rounded border border-[#3DDC97]/40 bg-[#3DDC97]/15 px-3 py-1 font-mono-num text-[13px] font-semibold text-[#3DDC97]">
                  Yield: {batchSummary.yieldPct.toFixed(1)}% ({batchSummary.passed}/{batchSummary.total} PASS)
                </div>

                <button
                  type="button"
                  onClick={exportBatchCsv}
                  className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-3 py-1.5 text-[12px] text-[#E6EAF0] hover:border-[#22D3EE] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#22D3EE]" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* 10-unit table */}
              <div className="lg:col-span-2 rounded-lg border border-[#232A33] bg-[#151A21] p-4">
                <h3 className="mb-2 text-[13px] font-semibold text-[#E6EAF0]">
                  10-Unit Seeded Production QC Log
                </h3>
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr className="border-b border-[#232A33] font-mono text-[#9AA7B8]">
                      <th className="py-1.5 text-left">Unit</th>
                      <th className="py-1.5 text-right">Seed</th>
                      <th className="py-1.5 text-right">Max R (Ω)</th>
                      <th className="py-1.5 text-left pl-3">Fault</th>
                      <th className="py-1.5 text-right">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batchUnits.map((u) => (
                      <tr key={u.unitId} className="border-b border-[#232A33]/60 font-mono-num">
                        <td className="py-1.5 font-semibold text-[#E6EAF0]">{u.unitId}</td>
                        <td className="py-1.5 text-right text-[#9AA7B8]">{u.seed}</td>
                        <td className="py-1.5 text-right text-[#E6EAF0]">
                          {u.maxResistanceOhm >= 9999 ? 'OPEN' : u.maxResistanceOhm.toFixed(3)}
                        </td>
                        <td className="py-1.5 pl-3 text-[#9AA7B8]">{u.faultType}</td>
                        <td className="py-1.5 text-right">
                          {u.passed ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#3DDC97]/15 px-2 py-0.5 text-[#3DDC97]">
                              <CheckCircle2 className="h-3 w-3" /> PASS
                            </span>
                          ) : (
                            <span className="rounded bg-[#FF5470]/15 px-2 py-0.5 text-[#FF5470]">
                              FAIL
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Fault Pareto Bar Chart */}
              <div className="rounded-lg border border-[#232A33] bg-[#151A21] p-4 space-y-3">
                <h3 className="text-[13px] font-semibold text-[#E6EAF0]">Fault Pareto</h3>
                {batchSummary.pareto.length === 0 ? (
                  <div className="flex h-36 items-center justify-center rounded border border-dashed border-[#232A33] bg-[#0E1116] text-[12px] text-[#3DDC97]">
                    0 defects in this 10-unit batch
                  </div>
                ) : (
                  <div className="space-y-3">
                    {batchSummary.pareto.map((row) => {
                      const pct = Math.round((row.count / batchSummary.total) * 100);
                      return (
                        <div key={row.fault} className="space-y-1 text-[12px]">
                          <div className="flex justify-between font-mono-num">
                            <span className="text-[#E6EAF0]">{row.fault}</span>
                            <span className="text-[#FF5470]">
                              {row.count} unit{row.count > 1 ? 's' : ''} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded bg-[#0E1116]">
                            <div
                              className="h-full rounded bg-[#FF5470]"
                              style={{ width: `${Math.max(12, pct * 2)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
