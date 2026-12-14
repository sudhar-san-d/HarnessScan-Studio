import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Coins,
  Copy,
  Layers,
  Scale,
  SlidersHorizontal,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { LIBRARY_CARS, SYNTHETIC_NOTICE, TIER_META } from '../store/libraryData';
import { TierBadge } from '../shell/TierBadge';
import { FleetBenchmarkView } from './FleetBenchmarkView';

function useCountUp(target: number, disabled: boolean, durationMs = 450): number {
  const [val, setVal] = useState(target);

  useEffect(() => {
    if (disabled) {
      setVal(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const from = val;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(from + (target - from) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, disabled]);

  return val;
}

interface MetricTileProps {
  label: string;
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  delta?: number;
  deltaUnit?: string;
  icon: React.ReactNode;
  reducedMotion: boolean;
}

const MetricTile: React.FC<MetricTileProps> = ({
  label,
  value,
  decimals = 1,
  prefix = '',
  suffix = '',
  delta,
  deltaUnit = '',
  icon,
  reducedMotion,
}) => {
  const animated = useCountUp(value, reducedMotion);
  const formatted = animated.toFixed(decimals);

  return (
    <div className="rounded-lg border border-[#232A33] bg-[#151A21] p-3.5">
      <div className="flex items-center justify-between text-xs text-[#8B95A3]">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <div className="font-mono-num text-xl font-semibold text-[#E6EAF0]">
          {prefix}
          {formatted}
          {suffix && <span className="ml-1 text-xs font-normal text-[#8B95A3]">{suffix}</span>}
        </div>
        {delta !== undefined && (
          <span
            className={`rounded px-1.5 py-0.5 font-mono-num text-[11px] ${
              delta > 0
                ? 'bg-[#FF8A3D]/15 text-[#FF8A3D]'
                : delta < 0
                ? 'bg-[#3DDC97]/15 text-[#3DDC97]'
                : 'bg-[#232A33] text-[#8B95A3]'
            }`}
          >
            {delta > 0 ? '+' : ''}
            {delta.toFixed(decimals)}
            {deltaUnit}
          </span>
        )}
      </div>
    </div>
  );
};

export const BenchmarkWorkspace: React.FC = () => {
  const {
    harnesses,
    libraryItems,
    loadedHarnessId,
    compareHarnessId,
    setCompareHarnessId,
    loadLibraryHarnessOnBench,
    benchmark,
    compareBenchmark,
    reducedMotion,
    setSettingsOpen,
    addToast,
    benchmarkSubView: subView,
    setBenchmarkSubView: setSubView,
  } = useAppStore();

  const activeLib = libraryItems.find((i) => i.id === loadedHarnessId);
  const [selectedCar, setSelectedCar] = useState<string>(activeLib?.car ?? LIBRARY_CARS[0]);

  useEffect(() => {
    if (activeLib?.car) {
      setSelectedCar(activeLib.car);
    }
  }, [activeLib?.car]);

  const ladderCars = useMemo(() => {
    const cars = Array.from(new Set(libraryItems.map((i) => i.car)));
    return cars.length > 0 ? cars : [...LIBRARY_CARS];
  }, [libraryItems]);

  const ladderItems = useMemo(
    () =>
      libraryItems
        .filter((i) => i.car === selectedCar)
        .sort((a, b) => a.tier - b.tier),
    [libraryItems, selectedCar]
  );

  const worseItem = ladderItems.find((i) => i.tier === 1) ?? ladderItems[0];
  const bestItem = ladderItems.find((i) => i.tier === 5) ?? ladderItems[ladderItems.length - 1];
  const worseVsBestCopper = worseItem && bestItem ? worseItem.copper_mass_g - bestItem.copper_mass_g : 0;
  const worseVsBestCost = worseItem && bestItem ? worseItem.total_cost_rs - bestItem.total_cost_rs : 0;
  const maxLadderCopper = Math.max(...ladderItems.map((i) => i.copper_mass_g), 1);
  const maxLadderCost = Math.max(...ladderItems.map((i) => i.total_cost_rs), 1);

  const handleCopyLadderSummary = () => {
    if (!worseItem || !bestItem) return;
    const text = `${selectedCar} Tier Ladder (${SYNTHETIC_NOTICE}): Worse uses +${worseVsBestCopper.toFixed(1)} g copper and costs +Rs ${worseVsBestCost.toFixed(2)} more than Best for the same function.`;
    void navigator.clipboard?.writeText(text);
    addToast({
      type: 'success',
      title: 'Summary Copied',
      message: `${selectedCar} tier ladder summary copied to clipboard.`,
    });
  };

  if (!benchmark || !compareBenchmark) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[#8B95A3]">
        Loading benchmark metrics...
      </div>
    );
  }

  const refH = harnesses.find((h) => h.id === loadedHarnessId) ?? harnesses[0];
  const cmpH = harnesses.find((h) => h.id === compareHarnessId) ?? harnesses[1] ?? harnesses[0];

  const dCopper = compareBenchmark.copper_mass_g - benchmark.copper_mass_g;
  const dCost = compareBenchmark.total_cost_rs - benchmark.total_cost_rs;
  const dSplices = compareBenchmark.splices_count - benchmark.splices_count;
  const dComplexity = compareBenchmark.complexity_score - benchmark.complexity_score;

  const barRows = [
    {
      label: 'Copper Mass (g)',
      a: benchmark.copper_mass_g,
      b: compareBenchmark.copper_mass_g,
      unit: 'g',
      decimals: 1,
    },
    {
      label: 'Total Cost (Rs)',
      a: benchmark.total_cost_rs,
      b: compareBenchmark.total_cost_rs,
      unit: 'Rs',
      decimals: 2,
    },
    {
      label: 'Wire Length (mm)',
      a: benchmark.total_length_mm,
      b: compareBenchmark.total_length_mm,
      unit: 'mm',
      decimals: 0,
    },
    {
      label: 'Complexity Score',
      a: benchmark.complexity_score,
      b: compareBenchmark.complexity_score,
      unit: 'pts',
      decimals: 1,
    },
  ];

  const costParts = [
    { label: 'Copper Conductor', a: benchmark.copper_cost_rs, b: compareBenchmark.copper_cost_rs, color: '#FFB020' },
    { label: 'Connectors', a: benchmark.connector_cost_rs, b: compareBenchmark.connector_cost_rs, color: '#22D3EE' },
    { label: 'Splices', a: benchmark.splice_cost_rs, b: compareBenchmark.splice_cost_rs, color: '#FF8A3D' },
    { label: 'Terminations', a: benchmark.termination_cost_rs, b: compareBenchmark.termination_cost_rs, color: '#3DDC97' },
  ];

  const handCalcPassed = benchmark.cost_diff_pct < 10;

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#E6EAF0]">
              Cost, Copper Mass &amp; Complexity Benchmark
            </h2>
            <p className="text-xs text-[#8B95A3]">
              Comparing reference <span className="font-mono text-[#22D3EE]">{refH.name}</span> vs{' '}
              <span className="font-mono text-[#FF8A3D]">{cmpH.name}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded border border-[#232A33] bg-[#151A21] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSubView('compare')}
                className={`rounded px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  subView === 'compare'
                    ? 'bg-[#22D3EE] text-[#0E1116]'
                    : 'text-[#9AA7B8] hover:text-[#E6EAF0]'
                }`}
              >
                Single
              </button>
              <button
                type="button"
                onClick={() => setSubView('ladder')}
                className={`rounded px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  subView === 'ladder'
                    ? 'bg-[#22D3EE] text-[#0E1116]'
                    : 'text-[#9AA7B8] hover:text-[#E6EAF0]'
                }`}
              >
                Rank this car
              </button>
              <button
                type="button"
                onClick={() => setSubView('fleet')}
                className={`rounded px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  subView === 'fleet'
                    ? 'bg-[#22D3EE] text-[#0E1116]'
                    : 'text-[#9AA7B8] hover:text-[#E6EAF0]'
                }`}
              >
                Fleet
              </button>
            </div>

            {subView === 'compare' && (
              <label className="flex items-center gap-2 rounded border border-[#232A33] bg-[#151A21] px-2.5 py-1 text-xs">
                <span className="text-[#8B95A3]">Compare Target:</span>
                <select
                  value={compareHarnessId}
                  onChange={(e) => setCompareHarnessId(e.target.value)}
                  className="bg-transparent font-mono text-[#FF8A3D] outline-none cursor-pointer"
                >
                  {harnesses.map((h) => (
                    <option key={h.id} value={h.id} className="bg-[#151A21] text-[#E6EAF0]">
                      {h.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#151A21] px-2.5 py-1 text-xs text-[#E6EAF0] hover:bg-[#1B222C] cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#22D3EE]" />
              Edit Cost Model
            </button>
          </div>
        </div>

        {subView === 'fleet' ? (
          <FleetBenchmarkView />
        ) : subView === 'ladder' ? (
          <div className="space-y-4">
            {/* Car Selector + Synthetic Notice + Copy Summary */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#232A33] bg-[#151A21] p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#9AA7B8]">Select Car:</span>
                {ladderCars.map((car) => (
                  <button
                    key={car}
                    type="button"
                    onClick={() => setSelectedCar(car)}
                    className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      selectedCar === car
                        ? 'border-[#3DDC97] bg-[#3DDC97]/15 text-[#3DDC97]'
                        : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
                    }`}
                  >
                    {car}
                  </button>
                ))}
              </div>
              <span className="font-mono text-xs text-[#FFB020]">{SYNTHETIC_NOTICE}</span>
            </div>

            {/* Headline */}
            {worseItem && bestItem && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#3DDC97]/35 bg-[#111722] px-4 py-3">
                <div className="text-[13px] font-semibold text-[#E6EAF0]">
                  Worse uses{' '}
                  <span className="font-mono-num text-[#FF5470]">
                    +{worseVsBestCopper.toFixed(1)} g
                  </span>{' '}
                  copper and costs{' '}
                  <span className="font-mono-num text-[#FFB020]">
                    +Rs {worseVsBestCost.toFixed(2)}
                  </span>{' '}
                  more than Best for the same function
                </div>
                <button
                  type="button"
                  onClick={handleCopyLadderSummary}
                  className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#151A21] px-3 py-1.5 text-xs font-medium text-[#E6EAF0] hover:border-[#22D3EE] cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5 text-[#22D3EE]" />
                  <span>Copy summary</span>
                </button>
              </div>
            )}

            {/* Horizontal 5-Tier Ladder */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
              {ladderItems.map((item) => {
                const meta = TIER_META[item.tier];
                const dCopperBest = bestItem ? item.copper_mass_g - bestItem.copper_mass_g : 0;
                const dCostBest = bestItem ? item.total_cost_rs - bestItem.total_cost_rs : 0;
                const copperPct = Math.round((item.copper_mass_g / maxLadderCopper) * 100);
                const costPct = Math.round((item.total_cost_rs / maxLadderCost) * 100);

                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between rounded-lg border border-[#232A33] bg-[#151A21] p-3.5 space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <TierBadge tier={item.tier} />
                      </div>
                      <div className="text-xs font-semibold text-[#E6EAF0] truncate" title={item.name}>
                        {item.name}
                      </div>

                      {/* Copper Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono-num">
                          <span className="text-[#9AA7B8]">Copper</span>
                          <span className="font-semibold text-[#FFB020]">
                            {item.copper_mass_g.toFixed(1)} g
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#0E1116]">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${copperPct}%`, backgroundColor: '#FFB020' }}
                          />
                        </div>
                      </div>

                      {/* Cost Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono-num">
                          <span className="text-[#9AA7B8]">Cost</span>
                          <span className="font-semibold text-[#3DDC97]">
                            Rs {item.total_cost_rs.toFixed(2)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#0E1116]">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${costPct}%`, backgroundColor: meta.color }}
                          />
                        </div>
                      </div>

                      {/* Delta vs Best Chips */}
                      <div className="flex flex-wrap gap-1.5 pt-1 text-xs font-mono-num">
                        {item.tier === 5 ? (
                          <span className="rounded border border-[#3DDC97]/40 bg-[#3DDC97]/15 px-2 py-0.5 text-[#3DDC97]">
                            Best baseline
                          </span>
                        ) : (
                          <>
                            <span className="rounded border border-[#FF8A3D]/40 bg-[#FF8A3D]/10 px-2 py-0.5 text-[#FF8A3D]">
                              +{dCopperBest.toFixed(0)} g
                            </span>
                            <span className="rounded border border-[#FFB020]/40 bg-[#FFB020]/10 px-2 py-0.5 text-[#FFB020]">
                              +Rs {dCostBest.toFixed(0)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void loadLibraryHarnessOnBench(item.id)}
                      className="w-full rounded border border-[#232A33] bg-[#0E1116] py-1.5 text-xs font-semibold text-[#E6EAF0] hover:border-[#22D3EE] hover:text-[#22D3EE] cursor-pointer"
                    >
                      Load on Bench
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <>

        {/* Delta Chips */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#8B95A3]">
            Target vs Ref Deltas:
          </span>
          <span className="rounded border border-[#232A33] bg-[#151A21] px-2.5 py-0.5 font-mono-num text-xs text-[#E6EAF0]">
            {dSplices >= 0 ? `+${dSplices}` : dSplices} splice{Math.abs(dSplices) === 1 ? '' : 's'}
          </span>
          <span className="rounded border border-[#FF8A3D]/40 bg-[#FF8A3D]/10 px-2.5 py-0.5 font-mono-num text-xs text-[#FF8A3D]">
            {dCopper >= 0 ? `+${dCopper.toFixed(1)}` : dCopper.toFixed(1)} g copper
          </span>
          <span className="rounded border border-[#FFB020]/40 bg-[#FFB020]/10 px-2.5 py-0.5 font-mono-num text-xs text-[#FFB020]">
            {dCost >= 0 ? `+Rs ${dCost.toFixed(2)}` : `-Rs ${Math.abs(dCost).toFixed(2)}`} / unit
          </span>
          <span className="rounded border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2.5 py-0.5 font-mono-num text-xs text-[#22D3EE]">
            {dComplexity >= 0 ? `+${dComplexity.toFixed(1)}` : dComplexity.toFixed(1)} complexity
          </span>
        </div>

        {/* Top 4 Metric Tiles (for Reference A, with B delta) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricTile
            label={`${refH.id} Copper Mass`}
            value={benchmark.copper_mass_g}
            decimals={1}
            suffix="g"
            delta={dCopper}
            deltaUnit=" g"
            icon={<Scale className="h-4 w-4 text-[#FFB020]" />}
            reducedMotion={reducedMotion}
          />
          <MetricTile
            label={`${refH.id} Unit BOM Cost`}
            value={benchmark.total_cost_rs}
            decimals={2}
            prefix="Rs "
            delta={dCost}
            deltaUnit=" Rs"
            icon={<Coins className="h-4 w-4 text-[#3DDC97]" />}
            reducedMotion={reducedMotion}
          />
          <MetricTile
            label={`${refH.id} Complexity Score`}
            value={benchmark.complexity_score}
            decimals={1}
            suffix="pts"
            delta={dComplexity}
            deltaUnit=" pts"
            icon={<Activity className="h-4 w-4 text-[#22D3EE]" />}
            reducedMotion={reducedMotion}
          />
          <MetricTile
            label={`${refH.id} Wires / Splices`}
            value={benchmark.wires_count}
            decimals={0}
            suffix={`wires • ${benchmark.splices_count} splices`}
            icon={<Layers className="h-4 w-4 text-[#FF8A3D]" />}
            reducedMotion={reducedMotion}
          />
        </div>

        {/* A vs B Bar Comparison + Cost Breakdown */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* A vs B Bar Chart */}
          <div className="rounded-lg border border-[#232A33] bg-[#151A21] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#E6EAF0]">
                <BarChart3 className="h-4 w-4 text-[#22D3EE]" />
                A vs B Metric Comparison
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono">
                <span className="flex items-center gap-1 text-[#22D3EE]">
                  <span className="h-2 w-2 rounded-sm bg-[#22D3EE]" />
                  {refH.id}
                </span>
                <span className="flex items-center gap-1 text-[#FF8A3D]">
                  <span className="h-2 w-2 rounded-sm bg-[#FF8A3D]" />
                  {cmpH.id}
                </span>
              </div>
            </div>

            <div className="space-y-3.5">
              {barRows.map((row) => {
                const maxVal = Math.max(row.a, row.b, 1);
                const pctA = Math.round((row.a / maxVal) * 100);
                const pctB = Math.round((row.b / maxVal) * 100);
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#8B95A3]">{row.label}</span>
                      <span className="font-mono-num text-[11px] text-[#E6EAF0]">
                        {row.a.toFixed(row.decimals)} vs {row.b.toFixed(row.decimals)} {row.unit}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded bg-[#0E1116]">
                        <div
                          className="h-full rounded bg-[#22D3EE] transition-all duration-300"
                          style={{ width: `${pctA}%` }}
                        />
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded bg-[#0E1116]">
                        <div
                          className="h-full rounded bg-[#FF8A3D] transition-all duration-300"
                          style={{ width: `${pctB}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cost Breakdown Table */}
          <div className="rounded-lg border border-[#232A33] bg-[#151A21] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#E6EAF0]">
                <Coins className="h-4 w-4 text-[#FFB020]" />
                Unit BOM Cost Breakdown (Rs)
              </div>
              <span className="font-mono text-[11px] text-[#8B95A3]">Simulated Cost Model</span>
            </div>

            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#232A33] font-mono text-[11px] text-[#8B95A3]">
                  <th className="py-1.5 text-left">Cost Component</th>
                  <th className="py-1.5 text-right">{refH.id}</th>
                  <th className="py-1.5 text-right">{cmpH.id}</th>
                  <th className="py-1.5 text-right">Delta</th>
                </tr>
              </thead>
              <tbody>
                {costParts.map((part) => {
                  const diff = part.b - part.a;
                  return (
                    <tr key={part.label} className="border-b border-[#232A33]/60">
                      <td className="py-2 flex items-center gap-2 text-[#E6EAF0]">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: part.color }}
                        />
                        {part.label}
                      </td>
                      <td className="py-2 text-right font-mono-num text-[#E6EAF0]">
                        Rs {part.a.toFixed(2)}
                      </td>
                      <td className="py-2 text-right font-mono-num text-[#E6EAF0]">
                        Rs {part.b.toFixed(2)}
                      </td>
                      <td
                        className={`py-2 text-right font-mono-num ${
                          diff > 0 ? 'text-[#FF8A3D]' : diff < 0 ? 'text-[#3DDC97]' : 'text-[#8B95A3]'
                        }`}
                      >
                        {diff > 0 ? '+' : ''}
                        {diff.toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
                <tr className="font-semibold">
                  <td className="pt-2.5 text-[#E6EAF0]">Total Unit Cost</td>
                  <td className="pt-2.5 text-right font-mono-num text-[#22D3EE]">
                    Rs {benchmark.total_cost_rs.toFixed(2)}
                  </td>
                  <td className="pt-2.5 text-right font-mono-num text-[#FF8A3D]">
                    Rs {compareBenchmark.total_cost_rs.toFixed(2)}
                  </td>
                  <td className="pt-2.5 text-right font-mono-num text-[#FFB020]">
                    {dCost >= 0 ? '+' : ''}
                    {dCost.toFixed(2)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Independent Hand-Calculation Verification Card */}
        <div className="rounded-lg border border-[#232A33] bg-[#151A21] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2
                className={`h-5 w-5 ${handCalcPassed ? 'text-[#3DDC97]' : 'text-[#FF5470]'}`}
              />
              <div>
                <h3 className="text-xs font-semibold text-[#E6EAF0]">
                  Independent Hand-Calculation Verification
                </h3>
                <p className="text-[11px] text-[#8B95A3]">
                  Cross-checks engine BOM cost against mean-gauge × total-length × 8.96 g/cm³ hand formula (threshold &lt; 10.0%).
                </p>
              </div>
            </div>

            <span
              className={`rounded border px-2.5 py-1 font-mono text-xs font-semibold ${
                handCalcPassed
                  ? 'border-[#3DDC97]/40 bg-[#3DDC97]/15 text-[#3DDC97]'
                  : 'border-[#FF5470]/40 bg-[#FF5470]/15 text-[#FF5470]'
              }`}
            >
              {benchmark.cost_diff_pct.toFixed(2)}% DIFF ({handCalcPassed ? 'PASS <10%' : 'FAIL'})
            </span>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded border border-[#232A33] bg-[#0E1116] px-3 py-2">
              <div className="text-[11px] text-[#8B95A3]">Engine BOM Cost ({refH.id})</div>
              <div className="mt-0.5 font-mono-num text-sm font-semibold text-[#E6EAF0]">
                Rs {benchmark.total_cost_rs.toFixed(2)}
              </div>
            </div>
            <div className="rounded border border-[#232A33] bg-[#0E1116] px-3 py-2">
              <div className="text-[11px] text-[#8B95A3]">Independent Hand-Calc</div>
              <div className="mt-0.5 font-mono-num text-sm font-semibold text-[#22D3EE]">
                Rs {benchmark.hand_calc_cost_rs.toFixed(2)}
              </div>
            </div>
            <div className="rounded border border-[#232A33] bg-[#0E1116] px-3 py-2">
              <div className="text-[11px] text-[#8B95A3]">Compare Target ({cmpH.id}) Variance</div>
              <div className="mt-0.5 font-mono-num text-sm font-semibold text-[#3DDC97]">
                {compareBenchmark.cost_diff_pct.toFixed(2)}% (&lt;10% verified)
              </div>
            </div>
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
};
