import React, { useMemo, useState } from 'react';
import { Copy, Layers, Sparkles } from 'lucide-react';
import { COPPER_DENSITY_G_PER_MM3 } from '../store/iso6722';
import { LIBRARY_CARS, TIER_META } from '../store/libraryData';
import { useAppStore } from '../store/useAppStore';

interface ScatterPoint {
  id: string;
  name: string;
  car: string;
  tier: 1 | 2 | 3 | 4 | 5;
  copperG: number;
  costRs: number;
  wiresCount: number;
  splicesCount: number;
  isPareto: boolean;
}

export const FleetBenchmarkView: React.FC = () => {
  const {
    libraryItems,
    harnesses,
    settings,
    loadedHarnessId,
    loadLibraryHarnessOnBench,
    setCompareA,
    setCompareB,
    addToast,
  } = useAppStore();

  const [crossCar, setCrossCar] = useState(false);
  const [selectedCar, setSelectedCar] = useState<string>(LIBRARY_CARS[0]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [annualVolume, setAnnualVolume] = useState<number>(10000);
  const [copperPricePerG, setCopperPricePerG] = useState<number>(settings.copper_price_per_g);

  // Build scatter points from libraryItems (adjusting copper cost if copperPricePerG edited)
  const scatterPoints = useMemo<ScatterPoint[]>(() => {
    const priceDelta = copperPricePerG - settings.copper_price_per_g;
    const raw = libraryItems.map((item) => ({
      id: item.id,
      name: item.name,
      car: item.car,
      tier: item.tier,
      copperG: item.copper_mass_g,
      costRs: Number((item.total_cost_rs + item.copper_mass_g * priceDelta).toFixed(2)),
      wiresCount: item.wires_count,
      splicesCount: item.splices_count,
      isPareto: false,
    }));

    // Compute Pareto frontier (minimize copperG, minimize costRs)
    for (const p of raw) {
      const dominated = raw.some(
        (q) =>
          q.id !== p.id &&
          q.copperG <= p.copperG &&
          q.costRs <= p.costRs &&
          (q.copperG < p.copperG || q.costRs < p.costRs)
      );
      p.isPareto = !dominated;
    }
    return raw;
  }, [libraryItems, copperPricePerG, settings.copper_price_per_g]);

  const paretoFrontier = useMemo(
    () =>
      scatterPoints
        .filter((p) => p.isPareto)
        .sort((a, b) => a.copperG - b.copperG),
    [scatterPoints]
  );

  // SVG chart scales
  const width = 680;
  const height = 270;
  const pad = { top: 20, right: 24, bottom: 38, left: 56 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const minCu = Math.min(...scatterPoints.map((p) => p.copperG), 0) * 0.92;
  const maxCu = Math.max(...scatterPoints.map((p) => p.copperG), 100) * 1.06;
  const minCost = Math.min(...scatterPoints.map((p) => p.costRs), 0) * 0.92;
  const maxCost = Math.max(...scatterPoints.map((p) => p.costRs), 100) * 1.06;

  const xOf = (cu: number) =>
    pad.left + ((cu - minCu) / Math.max(maxCu - minCu, 1)) * plotW;
  const yOf = (cost: number) =>
    pad.top + plotH - ((cost - minCost) / Math.max(maxCost - minCost, 1)) * plotH;

  const hoveredPoint = scatterPoints.find((p) => p.id === hoveredId) ?? null;
  const selectedPoint = scatterPoints.find((p) => p.id === selectedPointId) ?? null;

  // Per-circuit table columns (same-car tiers OR cross-car T3/best representative)
  const tableColumns = useMemo(() => {
    if (!crossCar) {
      return libraryItems
        .filter((i) => i.car === selectedCar)
        .sort((a, b) => a.tier - b.tier);
    }
    return LIBRARY_CARS.map(
      (car) =>
        libraryItems.find((i) => i.car === car && i.tier === 3) ??
        libraryItems.find((i) => i.car === car)
    ).filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [crossCar, libraryItems, selectedCar]);

  // Per-circuit cost rows
  const circuitRows = useMemo(() => {
    const colSpecs = tableColumns.map((col) => ({
      col,
      spec: harnesses.find((h) => h.id === col.id),
    }));

    const circuitNames = Array.from(
      new Set(
        colSpecs.flatMap((c) => c.spec?.wires.map((w) => w.circuit_name) ?? [])
      )
    ).slice(0, 12);

    return circuitNames.map((circuitName) => {
      const cells = colSpecs.map(({ col, spec }) => {
        const wires = spec?.wires.filter((w) => w.circuit_name === circuitName) ?? [];
        if (wires.length === 0) return null;
        const totalLengthM = wires.reduce((s, w) => s + w.length_mm, 0) / 1000;
        const cuG = wires.reduce(
          (s, w) => s + w.gauge_mm2 * w.length_mm * COPPER_DENSITY_G_PER_MM3,
          0
        );
        const costRs = cuG * copperPricePerG + wires.length * settings.wire_termination_cost_rs;
        const metricCost = crossCar ? costRs / Math.max(totalLengthM, 0.1) : costRs;
        const metricCu = crossCar ? cuG / Math.max(totalLengthM, 0.1) : cuG;
        return {
          colId: col.id,
          cost: Number(metricCost.toFixed(2)),
          cuG: Number(metricCu.toFixed(2)),
          rawCost: Number(costRs.toFixed(2)),
          rawCuG: Number(cuG.toFixed(2)),
        };
      });

      const validCosts = cells.filter((c): c is NonNullable<typeof c> => c !== null);
      const minCostVal =
        validCosts.length > 0 ? Math.min(...validCosts.map((c) => c.cost)) : Infinity;

      return { circuitName, cells, minCostVal };
    });
  }, [tableColumns, harnesses, copperPricePerG, settings.wire_termination_cost_rs, crossCar]);

  // Recommendation savings vs baseline (Standard T3 or loaded harness)
  const recommendation = useMemo(() => {
    const baselineCol =
      tableColumns.find((c) => c.id === loadedHarnessId) ??
      tableColumns.find((c) => c.tier === 3) ??
      tableColumns[0];
    if (!baselineCol || circuitRows.length === 0) {
      return { baselineName: 'baseline', saveG: 0, saveRs: 0 };
    }
    const baseIdx = tableColumns.findIndex((c) => c.id === baselineCol.id);
    let saveG = 0;
    let saveRs = 0;
    for (const row of circuitRows) {
      const baseCell = row.cells[baseIdx];
      const valid = row.cells.filter((c): c is NonNullable<typeof c> => c !== null);
      if (!baseCell || valid.length === 0) continue;
      const bestCell = valid.reduce((best, c) => (c.cost < best.cost ? c : best), valid[0]);
      saveG += Math.max(0, baseCell.rawCuG - bestCell.rawCuG);
      saveRs += Math.max(0, baseCell.rawCost - bestCell.rawCost);
    }
    return {
      baselineName: baselineCol.name,
      saveG: Number(saveG.toFixed(1)),
      saveRs: Number(saveRs.toFixed(2)),
    };
  }, [tableColumns, circuitRows, loadedHarnessId]);

  const annualSavingsRs = recommendation.saveRs * annualVolume;

  const handleCopyFleetSummary = () => {
    const text = `Combining the best per-circuit choices would save about ${recommendation.saveG} g and Rs ${recommendation.saveRs} per vehicle versus ${recommendation.baselineName} (Rs ${annualSavingsRs.toLocaleString()} / yr @ ${annualVolume} units). Estimate, not a validated design.`;
    void navigator.clipboard?.writeText(text);
    addToast({
      type: 'success',
      title: 'Fleet Summary Copied',
      message: 'Copied recommendation banner to clipboard.',
    });
  };

  return (
    <div className="space-y-4">
      {/* Recommendation Banner */}
      <div className="rounded-lg border border-[#3DDC97]/45 bg-[#111722] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#3DDC97]" />
            <div className="text-[13px] font-medium text-[#E6EAF0]">
              Combining the best per-circuit choices would save about{' '}
              <span className="font-mono-num font-bold text-[#FFB020]">
                {recommendation.saveG.toFixed(1)} g
              </span>{' '}
              and{' '}
              <span className="font-mono-num font-bold text-[#3DDC97]">
                Rs {recommendation.saveRs.toFixed(2)}
              </span>{' '}
              per vehicle versus{' '}
              <span className="font-mono text-[#22D3EE]">{recommendation.baselineName}</span>.{' '}
              <span className="rounded border border-[#FFB020]/45 bg-[#FFB020]/10 px-2 py-0.5 font-mono text-[12px] text-[#FFB020]">
                Estimate, not a validated design.
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyFleetSummary}
            className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-3 py-1.5 text-[12px] font-medium text-[#E6EAF0] hover:border-[#22D3EE] cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5 text-[#22D3EE]" />
            Copy summary
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 border-t border-[#232A33] pt-2.5 text-[12px]">
          <label className="flex items-center gap-2">
            <span className="text-[#9AA7B8]">Annual volume:</span>
            <input
              type="number"
              min={1}
              step={500}
              value={annualVolume}
              onChange={(e) => setAnnualVolume(Math.max(1, Number(e.target.value) || 1))}
              className="w-28 rounded border border-[#232A33] bg-[#0E1116] px-2 py-1 font-mono-num text-[#E6EAF0] outline-none focus:border-[#22D3EE]"
            />
            <span className="text-[#9AA7B8]">veh/yr</span>
          </label>

          <label className="flex items-center gap-2">
            <span className="text-[#9AA7B8]">Copper price:</span>
            <input
              type="number"
              min={0.1}
              step={0.05}
              value={copperPricePerG}
              onChange={(e) => setCopperPricePerG(Math.max(0.05, Number(e.target.value) || 0.85))}
              className="w-24 rounded border border-[#232A33] bg-[#0E1116] px-2 py-1 font-mono-num text-[#FFB020] outline-none focus:border-[#FFB020]"
            />
            <span className="text-[#9AA7B8]">Rs/g</span>
          </label>

          <div className="ml-auto font-mono-num text-[#3DDC97]">
            Est. Annual Impact: <strong>Rs {annualSavingsRs.toLocaleString(undefined, { maximumFractionDigits: 0 })}</strong> / yr
          </div>
        </div>
      </div>

      {/* Interactive SVG Scatter Plot */}
      <div className="rounded-lg border border-[#232A33] bg-[#151A21] p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#22D3EE]" />
            <h3 className="text-[13px] font-semibold text-[#E6EAF0]">
              Fleet Copper Mass (g) vs BOM Cost (Rs) — Pareto Frontier
            </h3>
          </div>
          <div className="flex items-center gap-3 text-[12px] text-[#9AA7B8]">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-[#3DDC97] bg-transparent" />
              Pareto optimal
            </span>
            <span>Click any point to Load or Set A/B</span>
          </div>
        </div>

        <div className="relative">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-[260px] w-full rounded border border-[#232A33] bg-[#0E1116]"
          >
            {/* Grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = pad.top + plotH * (1 - t);
              const val = minCost + (maxCost - minCost) * t;
              return (
                <g key={t}>
                  <line
                    x1={pad.left}
                    y1={y}
                    x2={width - pad.right}
                    y2={y}
                    stroke="#232A33"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#9AA7B8"
                    fontSize="12"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {val.toFixed(0)}
                  </text>
                </g>
              );
            })}

            {/* Axes labels */}
            <text
              x={pad.left + plotW / 2}
              y={height - 8}
              textAnchor="middle"
              fill="#9AA7B8"
              fontSize="12"
            >
              Copper Mass (g)
            </text>
            <text
              x={14}
              y={pad.top + plotH / 2}
              textAnchor="middle"
              fill="#9AA7B8"
              fontSize="12"
              transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
            >
              Cost (Rs)
            </text>

            {/* Pareto Frontier Polyline */}
            {paretoFrontier.length > 1 && (
              <polyline
                fill="none"
                stroke="#3DDC97"
                strokeWidth="1.75"
                strokeDasharray="5 4"
                points={paretoFrontier
                  .map((p) => `${xOf(p.copperG).toFixed(1)},${yOf(p.costRs).toFixed(1)}`)
                  .join(' ')}
              />
            )}

            {/* Scatter Points */}
            {scatterPoints.map((p) => {
              const cx = xOf(p.copperG);
              const cy = yOf(p.costRs);
              const color = TIER_META[p.tier]?.color ?? '#22D3EE';
              const isSelected = selectedPointId === p.id;
              return (
                <g
                  key={p.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredId(p.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => setSelectedPointId(p.id)}
                >
                  {p.isPareto && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={9}
                      fill="none"
                      stroke="#3DDC97"
                      strokeWidth="1.5"
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isSelected ? 6.5 : 5}
                    fill={color}
                    stroke={isSelected ? '#FFFFFF' : '#0E1116'}
                    strokeWidth={isSelected ? 2 : 1.5}
                  />
                </g>
              );
            })}
          </svg>

          {/* Hover Tooltip */}
          {hoveredPoint && (
            <div className="pointer-events-none absolute right-3 top-3 rounded-md border border-[#22D3EE]/50 bg-[#151A21]/95 px-3 py-2 text-[12px] shadow-xl">
              <div className="font-semibold text-[#E6EAF0]">{hoveredPoint.name}</div>
              <div className="font-mono text-[#9AA7B8]">
                {hoveredPoint.car} • T{hoveredPoint.tier}
                {hoveredPoint.isPareto ? ' • Pareto' : ''}
              </div>
              <div className="mt-1 font-mono-num text-[#FFB020]">
                {hoveredPoint.copperG.toFixed(1)} g Cu •{' '}
                <span className="text-[#3DDC97]">Rs {hoveredPoint.costRs.toFixed(2)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Selected Point Actions */}
        {selectedPoint && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#232A33] bg-[#0E1116] px-3 py-2 text-[12px]">
            <div>
              <span className="font-semibold text-[#E6EAF0]">{selectedPoint.name}</span>{' '}
              <span className="font-mono text-[#9AA7B8]">
                ({selectedPoint.copperG.toFixed(1)} g, Rs {selectedPoint.costRs.toFixed(2)})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadLibraryHarnessOnBench(selectedPoint.id)}
                className="rounded bg-[#3DDC97] px-2.5 py-1 font-semibold text-[#0E1116] hover:bg-[#3DDC97]/90 cursor-pointer"
              >
                Load on Bench
              </button>
              <button
                type="button"
                onClick={() => setCompareA(selectedPoint.id)}
                className="rounded border border-[#22D3EE] px-2.5 py-1 font-mono text-[#22D3EE] hover:bg-[#22D3EE]/15 cursor-pointer"
              >
                Set A
              </button>
              <button
                type="button"
                onClick={() => setCompareB(selectedPoint.id)}
                className="rounded border border-[#FF8A3D] px-2.5 py-1 font-mono text-[#FF8A3D] hover:bg-[#FF8A3D]/15 cursor-pointer"
              >
                Set B
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Per-Circuit Cost Table */}
      <div className="rounded-lg border border-[#232A33] bg-[#151A21] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-semibold text-[#E6EAF0]">
              Per-Circuit Cost Matrix {crossCar ? '(Normalized Rs/m across cars)' : `(Same-car: ${selectedCar})`}
            </h3>
            <p className="text-[12px] text-[#9AA7B8]">
              Cheapest cell per circuit is highlighted in green.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            {!crossCar && (
              <select
                aria-label="Select Car for Per-Circuit Table"
                value={selectedCar}
                onChange={(e) => setSelectedCar(e.target.value)}
                className="rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1 font-medium text-[#E6EAF0] outline-none cursor-pointer"
              >
                {LIBRARY_CARS.map((car) => (
                  <option key={car} value={car}>
                    {car}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setCrossCar((v) => !v)}
              className={`rounded border px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                crossCar
                  ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#22D3EE]'
                  : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
              }`}
            >
              {crossCar ? 'Cross-car (/m): ON' : 'Cross-car (/m): OFF'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[#232A33] font-mono text-[#9AA7B8]">
                <th className="py-2 text-left">Circuit / Net</th>
                {tableColumns.map((col) => (
                  <th key={col.id} className="py-2 text-right">
                    {crossCar ? col.car : col.tier_label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {circuitRows.map((row) => (
                <tr key={row.circuitName} className="border-b border-[#232A33]/60 font-mono-num">
                  <td className="py-2 font-semibold text-[#E6EAF0]">{row.circuitName}</td>
                  {row.cells.map((cell, idx) => {
                    if (!cell) {
                      return (
                        <td key={idx} className="py-2 text-right text-[#9AA7B8]">
                          —
                        </td>
                      );
                    }
                    const isCheapest = Math.abs(cell.cost - row.minCostVal) < 0.01;
                    return (
                      <td key={cell.colId} className="py-2 text-right">
                        <span
                          className={`inline-block rounded px-2 py-0.5 ${
                            isCheapest
                              ? 'border border-[#3DDC97]/50 bg-[#3DDC97]/15 font-semibold text-[#3DDC97]'
                              : 'text-[#E6EAF0]'
                          }`}
                        >
                          Rs {cell.cost.toFixed(2)}
                          {crossCar ? '/m' : ''}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
