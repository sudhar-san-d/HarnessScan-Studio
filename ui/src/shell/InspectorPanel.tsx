import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Grid3x3,
  Gauge,
  RotateCcw,
} from 'lucide-react';
import type { FaultItem, FaultType } from '@contracts/types';
import { InspectorTabId, useAppStore } from '../store/useAppStore';
import { AdcGauges } from '../bench/AdcGauges';
import { ScanMatrix } from '../bench/ScanMatrix';
import { getNetIdForPin } from '../bench/benchUtils';

const TAB_ITEMS: Array<{
  id: InspectorTabId;
  label: string;
  hint: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'live',
    label: 'Live',
    hint: 'Live 12-bit ADC gauge, resistance & pin-map table',
    icon: <Gauge className="h-3.5 w-3.5" />,
  },
  {
    id: 'matrix',
    label: 'Matrix',
    hint: '16×16 continuity matrix heatmap',
    icon: <Grid3x3 className="h-3.5 w-3.5" />,
  },
  {
    id: 'faults',
    label: 'Faults',
    hint: 'Detected & injected faults grouped by type',
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
  },
];

const FAULT_GROUP_META: Record<
  FaultType,
  { label: string; color: string; badgeCls: string }
> = {
  OPEN: {
    label: 'Open Circuits',
    color: '#FF5470',
    badgeCls: 'bg-[#FF5470]/15 text-[#FF5470] border-[#FF5470]/40',
  },
  SHORT: {
    label: 'Short Circuits',
    color: '#FF5470',
    badgeCls: 'bg-[#FF5470]/15 text-[#FF5470] border-[#FF5470]/40',
  },
  SWAP: {
    label: 'Swapped Pins',
    color: '#FF8A3D',
    badgeCls: 'bg-[#FF8A3D]/15 text-[#FF8A3D] border-[#FF8A3D]/40',
  },
  EXTRA_SPLICE: {
    label: 'Extra Splices',
    color: '#FF8A3D',
    badgeCls: 'bg-[#FF8A3D]/15 text-[#FF8A3D] border-[#FF8A3D]/40',
  },
};

const GROUP_ORDER: FaultType[] = ['OPEN', 'SHORT', 'SWAP', 'EXTRA_SPLICE'];
const DEFAULT_VISIBLE_PER_GROUP = 3;

export const InspectorPanel: React.FC = () => {
  const {
    harnesses,
    loadedHarnessId,
    netlist,
    selectedNetId,
    hoveredNetId,
    selectedPin,
    hoveredPin,
    focusedWireId,
    faultReport,
    inspectorTab,
    setInspectorTab,
    setSelectedNetId,
    setHoveredNetId,
    setSelectedPin,
    setHoveredPin,
    setFocusedWireId,
    clearFaults,
  } = useAppStore();

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const harness = harnesses.find((h) => h.id === loadedHarnessId) ?? harnesses[0];
  const activeNetId = selectedNetId ?? hoveredNetId;
  const activeNet = netlist?.nets.find((n) => n.id === activeNetId) ?? null;
  const activePin = selectedPin ?? hoveredPin;
  const totalFaults = faultReport?.total_faults ?? 0;

  const pinWires =
    activePin !== null
      ? harness.wires.filter((w) => w.from_pin === activePin || w.to_pin === activePin)
      : [];

  const groupedFaults = useMemo(() => {
    const groups: Record<FaultType, FaultItem[]> = {
      OPEN: [],
      SHORT: [],
      SWAP: [],
      EXTRA_SPLICE: [],
    };
    if (!faultReport?.faults) return groups;
    for (const f of faultReport.faults) {
      groups[f.fault_type]?.push(f);
    }
    return groups;
  }, [faultReport]);

  const resolveFaultTargets = (fault: FaultItem) => {
    const pinSet = new Set(fault.pins);
    const matchingWire = harness.wires.find(
      (w) => pinSet.has(w.from_pin) || pinSet.has(w.to_pin)
    );
    const netId =
      fault.net_id ??
      (fault.pins.length > 0
        ? getNetIdForPin(fault.pins[0], netlist, harness)
        : null);
    return {
      wireId: matchingWire?.id ?? null,
      netId,
      primaryPin: fault.pins[0] ?? null,
    };
  };

  return (
    <aside className="flex h-full w-[360px] shrink-0 flex-col border-l border-[#232A33] bg-[#151A21] no-print">
      {/* Header + Tabs */}
      <div className="shrink-0 border-b border-[#232A33] px-3 pt-2 pb-0">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[12px] font-mono font-semibold uppercase tracking-wider text-[#9AA7B8]">
            Inspector
          </span>
          {totalFaults > 0 ? (
            <span
              title={`${totalFaults} active fault(s) detected`}
              className="rounded border border-[#FF5470]/40 bg-[#FF5470]/15 px-2 py-0.5 text-[12px] font-mono font-semibold text-[#FF5470]"
            >
              {totalFaults} FAULT{totalFaults > 1 ? 'S' : ''}
            </span>
          ) : (
            <span
              title="No active faults"
              className="rounded border border-[#3DDC97]/40 bg-[#3DDC97]/15 px-2 py-0.5 text-[12px] font-mono font-semibold text-[#3DDC97]"
            >
              NOMINAL
            </span>
          )}
        </div>

        {/* 3-Tab Bar: Live | Matrix | Faults */}
        <div className="grid grid-cols-3 gap-1">
          {TAB_ITEMS.map((tab) => {
            const active = inspectorTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                title={tab.hint}
                onClick={() => setInspectorTab(tab.id)}
                className={`flex items-center justify-center gap-1.5 border-b-2 py-2 text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-white text-[#E6EAF0] bg-[#1B222C]/70 rounded-t'
                    : 'border-transparent text-[#9AA7B8] hover:text-[#E6EAF0] hover:bg-[#1B222C]/40 rounded-t'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.id === 'faults' && totalFaults > 0 && (
                  <span className="rounded-full bg-[#FF5470]/20 px-1.5 text-[11px] font-mono-num text-[#FF5470]">
                    {totalFaults}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content (only one tab visible at a time, scrolls internally) */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {inspectorTab === 'live' && (
          <>
            <AdcGauges />

            {/* Compact Selection Telemetry */}
            {(activeNet || activePin !== null) && (
              <section className="rounded-lg border border-white/60 bg-[#0E1116] p-2.5">
                <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-mono uppercase tracking-wider text-[#E6EAF0]">
                  <Cable className="h-3.5 w-3.5 text-[#3DDC97]" />
                  Selection Telemetry
                </div>

                {activeNet ? (
                  <div className="space-y-1.5 text-[13px]">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] text-[#9AA7B8]">Net</span>
                      <span className="font-mono font-semibold text-[#E6EAF0]">
                        {activeNet.id} ({activeNet.circuit_name})
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] text-[#9AA7B8]">Topology</span>
                      <span className="font-mono text-[12px] text-[#E6EAF0]">
                        {activeNet.is_splice ? 'Splice (3+ pins)' : 'Point-to-Point'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] text-[#9AA7B8]">Avg Resistance</span>
                      <span className="font-mono-num text-[13px] font-semibold text-[#3DDC97]">
                        {activeNet.avg_resistance_ohm.toFixed(3)} Ω
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {activeNet.pins.map((p) => (
                        <span
                          key={p}
                          className="rounded border border-[#232A33] bg-[#151A21] px-1.5 py-0.5 font-mono-num text-[12px] text-[#E6EAF0]"
                        >
                          P{p + 1} ({harness.pin_labels[p] ?? '-'})
                        </span>
                      ))}
                    </div>
                  </div>
                ) : activePin !== null ? (
                  <div className="space-y-1.5 text-[13px]">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] text-[#9AA7B8]">Port / Cavity</span>
                      <span className="font-mono-num font-semibold text-[#E6EAF0]">
                        P{activePin + 1} ↔ {harness.pin_labels[activePin] ?? 'Unlabeled'}
                      </span>
                    </div>
                    {pinWires.length > 0 ? (
                      <div className="space-y-1 pt-1">
                        {pinWires.map((w) => (
                          <div
                            key={w.id}
                            className="flex items-center justify-between rounded border border-[#232A33] bg-[#151A21] px-2 py-1 text-[12px]"
                          >
                            <span className="flex items-center gap-1.5 font-mono text-[#E6EAF0]">
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: w.color_hex }}
                              />
                              {w.id} {w.circuit_name}
                            </span>
                            <span className="font-mono-num text-[#9AA7B8]">
                              {w.gauge_mm2}mm² · {w.length_mm}mm
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[12px] text-[#9AA7B8]">
                        No wires terminated on this pin.
                      </div>
                    )}
                  </div>
                ) : null}
              </section>
            )}
          </>
        )}

        {inspectorTab === 'matrix' && <ScanMatrix />}

        {inspectorTab === 'faults' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[#E6EAF0]">
                Fault Diagnostics
              </span>
              {totalFaults > 0 && (
                <button
                  type="button"
                  title="Clear all injected sabotage faults"
                  onClick={clearFaults}
                  className="flex items-center gap-1 rounded border border-[#232A33] bg-[#0E1116] px-2 py-1 text-[12px] text-[#9AA7B8] hover:border-[#3A4658] hover:text-[#E6EAF0] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear All
                </button>
              )}
            </div>

            {totalFaults === 0 ? (
              <div className="rounded-lg border border-[#3DDC97]/40 bg-[#3DDC97]/10 p-3 flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-[#3DDC97] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[13px] font-semibold text-[#E6EAF0]">
                    0 Faults Detected
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#9AA7B8]">
                    Continuity scan for {harness.name} matches nominal topology. Use the Bench sabotage tools to inject faults.
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {GROUP_ORDER.map((type) => {
                  const items = groupedFaults[type];
                  if (!items || items.length === 0) return null;
                  const meta = FAULT_GROUP_META[type];
                  const isExpanded = Boolean(expandedGroups[type]);
                  const visibleItems = isExpanded
                    ? items
                    : items.slice(0, DEFAULT_VISIBLE_PER_GROUP);
                  const hiddenCount = items.length - visibleItems.length;

                  return (
                    <section
                      key={type}
                      className="rounded-lg border border-[#232A33] bg-[#0E1116] p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] font-semibold uppercase tracking-wider text-[#E6EAF0]">
                          {meta.label}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 text-[12px] font-mono-num font-semibold ${meta.badgeCls}`}
                        >
                          {items.length}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {visibleItems.map((fault, idx) => {
                          const target = resolveFaultTargets(fault);
                          const isSelected =
                            (target.wireId !== null && focusedWireId === target.wireId) ||
                            (target.netId !== null && selectedNetId === target.netId);

                          return (
                            <button
                              key={`${type}-${idx}`}
                              type="button"
                              title="Click to focus this wire/net on the bench"
                              onMouseEnter={() => {
                                setHoveredNetId(target.netId);
                                setHoveredPin(target.primaryPin);
                              }}
                              onMouseLeave={() => {
                                setHoveredNetId(null);
                                setHoveredPin(null);
                              }}
                              onClick={() => {
                                setFocusedWireId(target.wireId);
                                setSelectedNetId(target.netId);
                                setHoveredNetId(target.netId);
                                setSelectedPin(target.primaryPin);
                              }}
                              className={`w-full text-left rounded border px-2.5 py-2 text-[13px] leading-snug transition-colors cursor-pointer ${
                                isSelected
                                  ? 'border-white bg-white/10 text-[#E6EAF0]'
                                  : 'border-[#232A33] bg-[#151A21] text-[#E6EAF0] hover:bg-[#1B222C]'
                              }`}
                            >
                              {fault.description}
                            </button>
                          );
                        })}
                      </div>

                      {items.length > DEFAULT_VISIBLE_PER_GROUP && (
                        <button
                          type="button"
                          title={isExpanded ? 'Collapse list' : `Show all ${items.length} issues`}
                          onClick={() =>
                            setExpandedGroups((prev) => ({
                              ...prev,
                              [type]: !prev[type],
                            }))
                          }
                          className="flex items-center gap-1 text-[12px] font-medium text-[#9AA7B8] hover:text-[#E6EAF0] cursor-pointer"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronDown className="h-3.5 w-3.5" />
                              Show less
                            </>
                          ) : (
                            <>
                              <ChevronRight className="h-3.5 w-3.5" />
                              Show all ({hiddenCount} more)
                            </>
                          )}
                        </button>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
