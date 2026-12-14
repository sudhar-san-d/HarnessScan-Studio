import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConnectorSpec, HarnessSpec, ScanPairEvent, WireSpec } from '@contracts/types';
import { useAppStore } from '../store/useAppStore';
import {
  type Point2D,
  type SabotageTool,
  buildRoundedOrthoPath,
  formatPinIdentity,
  formatPortLabel,
  formatResistance,
  getCavityLabel,
  getConnectorIdForPin,
  getNetIdForPin,
  getNetIdForWire,
  isWireOpen,
  normalizeHarnesses,
  resolveSwappedPin,
} from './benchUtils';
import {
  type CavityCoordInfo,
  type PortCoordInfo,
  type SpliceCoordInfo,
  type WirePathInfo,
  computeProbePath,
} from './probePath';

export interface ScannerRigSvgProps {
  sabotageTool: SabotageTool;
  pendingShortWire: WireSpec | null;
  pendingSwapPin: number | null;
  pendingSpliceWire: WireSpec | null;
  unplugged?: boolean;
  bundleMode?: boolean;
  showInternalWiring?: boolean;
  fitTrigger?: number;
  onWireClick: (wire: WireSpec, shiftKey: boolean) => void;
  onPinClick: (pin: number) => void;
}

interface CavityLayout {
  pin: number;
  cavityLabel: string;
  connectorId: string;
  side: 'left' | 'right';
  /** Outer edge where adapter lead enters */
  adapterX: number;
  /** Facing inner edge where harness wire exits */
  wireX: number;
  y: number;
}

interface ConnectorBoxLayout {
  spec: ConnectorSpec;
  side: 'left' | 'right';
  x: number;
  y: number;
  w: number;
  h: number;
}

const VIEW_W = 1200;
const VIEW_H = 620;
const CHANNELS = Array.from({ length: 16 }, (_, i) => i);

const DEFAULT_CONNECTORS: ConnectorSpec[] = [
  { id: 'C1', name: 'C1 (ECU)', pins: [0, 1, 2, 3, 4, 5], cavity_count: 6 },
  { id: 'C2', name: 'C2 (Front)', pins: [6, 7, 8, 9], cavity_count: 4 },
  { id: 'C3', name: 'C3 (Sensors)', pins: [10, 11, 12, 13], cavity_count: 4 },
  { id: 'C4', name: 'C4 (Actuator)', pins: [14, 15], cavity_count: 2 },
];

// Scanner Zone Coordinates
const MCU_RECT = { x: 34, y: 82, w: 124, h: 86 };
const I_SRC_RECT = { x: 184, y: 82, w: 124, h: 86 };
const ADC_RECT = { x: 184, y: 196, w: 124, h: 86 };
const DRV_MUX_RECT = { x: 34, y: 326, w: 124, h: 106 };
const SNS_MUX_RECT = { x: 34, y: 464, w: 124, h: 106 };

function portY(pin: number): number {
  return 76 + pin * 33;
}

const PORT_SOCKET_X = 382;
const PORT_EXIT_X = 398;

export const ScannerRigSvg: React.FC<ScannerRigSvgProps> = ({
  sabotageTool,
  pendingShortWire,
  pendingSwapPin,
  pendingSpliceWire,
  unplugged = false,
  bundleMode = false,
  showInternalWiring = false,
  fitTrigger = 0,
  onWireClick,
  onPinClick,
}) => {
  const store = useAppStore();
  const {
    harnesses,
    loadedHarnessId,
    netlist,
    faultConfig,
    isScanning,
    scanSpeed,
    livePairs,
    hoveredNetId,
    selectedNetId,
    hoveredPin,
    selectedPin,
    reducedMotion,
    setHoveredNetId,
    setSelectedNetId,
    setHoveredPin,
  } = store;

  // Optional fields added by pacing_agent
  const extStore = store as typeof store & {
    activePair?: ScanPairEvent | null;
    isPaused?: boolean;
    discoveredNetIds?: string[];
    changedPairKeys?: string[];
    previewPair?: { i: number; j: number } | null;
    replayPairNonce?: number;
  };

  const activePair: ScanPairEvent | null =
    extStore.activePair !== undefined
      ? extStore.activePair
      : isScanning && livePairs.length > 0
        ? livePairs[livePairs.length - 1]
        : null;
  const isPaused = extStore.isPaused ?? false;
  const discoveredNetIds = extStore.discoveredNetIds ?? [];
  const changedPairKeys = extStore.changedPairKeys ?? [];
  const previewPair = extStore.previewPair ?? null;
  const replayPairNonce = extStore.replayPairNonce ?? 0;

  const [isReplaying, setIsReplaying] = useState(false);
  const prevReplayNonceRef = useRef(replayPairNonce);

  useEffect(() => {
    if (isScanning) {
      setIsReplaying(false);
      return;
    }
    if (replayPairNonce > 0 && replayPairNonce !== prevReplayNonceRef.current) {
      prevReplayNonceRef.current = replayPairNonce;
      setIsReplaying(true);
      const timer = setTimeout(() => setIsReplaying(false), 2400);
      return () => clearTimeout(timer);
    }
    prevReplayNonceRef.current = replayPairNonce;
  }, [replayPairNonce, isScanning]);

  const showProbeOverlay = Boolean(activePair) && (isScanning || isPaused || isReplaying);
  const scanSpeedStr: string = scanSpeed;
  const isHighSpeedContinuous =
    isScanning &&
    !isPaused &&
    !isReplaying &&
    (scanSpeedStr === '10x' || scanSpeedStr === 'instant');
  const drawFullLoop = !isHighSpeedContinuous;

  const [hoveredWire, setHoveredWire] = useState<WireSpec | null>(null);
  const [pulsePos, setPulsePos] = useState<Point2D | null>(null);
  const activeScanPathRef = useRef<SVGPathElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Pan & Zoom state
  const [viewTransform, setViewTransform] = useState<{ x: number; y: number; scale: number }>({
    x: 0,
    y: 0,
    scale: 1,
  });
  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const activeHarness: HarnessSpec | null = useMemo(() => {
    if (unplugged) return null;
    const list = normalizeHarnesses(harnesses);
    return list.find((h) => h.id === loadedHarnessId) ?? null;
  }, [harnesses, loadedHarnessId, unplugged]);

  // Auto-fit on load, harness switch, or explicit Fit button trigger
  useEffect(() => {
    setViewTransform({ x: 0, y: 0, scale: 1 });
  }, [loadedHarnessId, unplugged, fitTrigger]);

  // 60fps charge-dot animation loop while probe overlay is active
  useEffect(() => {
    if (!showProbeOverlay || !drawFullLoop || reducedMotion) {
      setPulsePos(null);
      return;
    }
    if (isPaused) {
      // Keep a static midpoint dot when paused
      if (activeScanPathRef.current) {
        try {
          const len = activeScanPathRef.current.getTotalLength();
          if (len > 0) {
            const pt = activeScanPathRef.current.getPointAtLength(len * 0.5);
            setPulsePos({ x: pt.x, y: pt.y });
          }
        } catch {
          // ignore
        }
      }
      return;
    }
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = ((now - start) / 750) % 1;
      if (activeScanPathRef.current) {
        try {
          const len = activeScanPathRef.current.getTotalLength();
          if (len > 0) {
            const pt = activeScanPathRef.current.getPointAtLength(len * elapsed);
            setPulsePos({ x: pt.x, y: pt.y });
          }
        } catch {
          // ignore if path not yet laid out
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [showProbeOverlay, drawFullLoop, reducedMotion, isPaused, activePair]);

  // Compute connector & cavity layouts in two facing columns
  const { connectorBoxes, cavityMap } = useMemo(() => {
    const specs = activeHarness?.connectors?.length ? activeHarness.connectors : DEFAULT_CONNECTORS;
    const splitIdx = Math.ceil(specs.length / 2);
    const leftSpecs = specs.slice(0, splitIdx);
    const rightSpecs = specs.slice(splitIdx);

    const boxes: ConnectorBoxLayout[] = [];
    const cavities = new Map<number, CavityLayout>();

    const rowH = 32;
    const headerH = 32;
    const boxW = 148;

    let leftY = 82;
    for (const c of leftSpecs) {
      const h = headerH + c.pins.length * rowH + 10;
      const x = 496;
      boxes.push({ spec: c, side: 'left', x, y: leftY, w: boxW, h });
      c.pins.forEach((pin, idx) => {
        const cy = leftY + headerH + idx * rowH + rowH / 2;
        cavities.set(pin, {
          pin,
          cavityLabel: getCavityLabel(pin, activeHarness),
          connectorId: c.id,
          side: 'left',
          adapterX: x,
          wireX: x + boxW,
          y: cy,
        });
      });
      leftY += h + 26;
    }

    let rightY = 104;
    for (const c of rightSpecs) {
      const h = headerH + c.pins.length * rowH + 10;
      const x = 956;
      boxes.push({ spec: c, side: 'right', x, y: rightY, w: boxW, h });
      c.pins.forEach((pin, idx) => {
        const cy = rightY + headerH + idx * rowH + rowH / 2;
        cavities.set(pin, {
          pin,
          cavityLabel: getCavityLabel(pin, activeHarness),
          connectorId: c.id,
          side: 'right',
          adapterX: x + boxW,
          wireX: x,
          y: cy,
        });
      });
      rightY += h + 38;
    }

    return { connectorBoxes: boxes, cavityMap: cavities };
  }, [activeHarness]);

  // Adapter lead paths from P1..P16 to connector cavities (clean non-overlapping lanes for P1..P16)
  const adapterLeads = useMemo(() => {
    if (!activeHarness) return [];
    let rightBusIdx = 0;
    let leftBusIdx = 0;
    return CHANNELS.map((pin) => {
      const cav = cavityMap.get(pin);
      const py = portY(pin);
      if (!cav) return null;

      if (cav.side === 'left') {
        const laneX = 448 + (leftBusIdx % 10) * 4.6;
        leftBusIdx += 1;
        const pts: Point2D[] = [
          { x: PORT_EXIT_X, y: py },
          { x: laneX, y: py },
          { x: laneX, y: cav.y },
          { x: cav.adapterX, y: cav.y },
        ];
        return {
          pin,
          pts,
          d: buildRoundedOrthoPath(pts, 10),
        };
      } else {
        // Dedicated outer lanes for P11..P16 (right-side connectors C3, C4)
        const dropX = 406 + rightBusIdx * 6.5;
        const bottomY = 524 + rightBusIdx * 12;
        const riseX = 1118 + rightBusIdx * 10;
        rightBusIdx += 1;
        const pts: Point2D[] = [
          { x: PORT_EXIT_X, y: py },
          { x: dropX, y: py },
          { x: dropX, y: bottomY },
          { x: riseX, y: bottomY },
          { x: riseX, y: cav.y },
          { x: cav.adapterX, y: cav.y },
        ];
        return {
          pin,
          pts,
          d: buildRoundedOrthoPath(pts, 12),
        };
      }
    }).filter((item): item is { pin: number; pts: Point2D[]; d: string } => item !== null);
  }, [activeHarness, cavityMap]);

  // Harness wire orthogonal geometries (1 lane per wire, 10px lane spacing, 12px rounded corners)
  const wireGeometries = useMemo(() => {
    if (!activeHarness) return [];
    let crossLane = 0;
    let leftTurnLane = 0;
    let rightTurnLane = 0;

    return activeHarness.wires.map((wire) => {
      const effFrom = resolveSwappedPin(wire.from_pin, faultConfig);
      const effTo = resolveSwappedPin(wire.to_pin, faultConfig);
      const c1 = cavityMap.get(effFrom);
      const c2 = cavityMap.get(effTo);
      const open = isWireOpen(wire.id, faultConfig);
      const netId = getNetIdForWire(wire, netlist);

      if (!c1 || !c2) {
        return {
          wire,
          effFrom,
          effTo,
          pts: [] as Point2D[],
          d: '',
          mid: { x: 800, y: 300 },
          open,
          netId,
        };
      }

      let laneX = 800;
      if (c1.side === 'left' && c2.side === 'left') {
        laneX = 668 + leftTurnLane * 10;
        leftTurnLane += 1;
      } else if (c1.side === 'right' && c2.side === 'right') {
        laneX = 932 - rightTurnLane * 10;
        rightTurnLane += 1;
      } else {
        laneX = 730 + crossLane * 10;
        crossLane += 1;
      }

      const pts: Point2D[] = [
        { x: c1.wireX, y: c1.y },
        { x: laneX, y: c1.y },
        { x: laneX, y: c2.y },
        { x: c2.wireX, y: c2.y },
      ];
      const d = buildRoundedOrthoPath(pts, 12);
      const mid = { x: laneX, y: (c1.y + c2.y) / 2 };

      return { wire, effFrom, effTo, pts, d, mid, open, netId };
    });
  }, [activeHarness, faultConfig, netlist, cavityMap]);

  // Bundle mode geometries: one thick path per connector pair
  const bundleGeometries = useMemo(() => {
    if (!activeHarness || !bundleMode) return [];
    const specs = activeHarness.connectors?.length ? activeHarness.connectors : DEFAULT_CONNECTORS;
    const boxMap = new Map(connectorBoxes.map((b) => [b.spec.id, b]));
    const groups = new Map<string, { cA: string; cB: string; wires: typeof wireGeometries }>();

    for (const wg of wireGeometries) {
      const cA = getConnectorIdForPin(wg.effFrom, specs) ?? 'C1';
      const cB = getConnectorIdForPin(wg.effTo, specs) ?? 'C2';
      const pair = [cA, cB].sort();
      const key = `${pair[0]}__${pair[1]}`;
      if (!groups.has(key)) {
        groups.set(key, { cA: pair[0], cB: pair[1], wires: [] });
      }
      groups.get(key)!.wires.push(wg);
    }

    let laneIdx = 0;
    return Array.from(groups.entries()).map(([key, grp]) => {
      const bA = boxMap.get(grp.cA);
      const bB = boxMap.get(grp.cB);
      const xA = bA ? (bA.side === 'left' ? bA.x + bA.w : bA.x) : 644;
      const yA = bA ? bA.y + bA.h / 2 : 200;
      const xB = bB ? (bB.side === 'left' ? bB.x + bB.w : bB.x) : 956;
      const yB = bB ? bB.y + bB.h / 2 : 200;

      const laneX =
        bA?.side === 'left' && bB?.side === 'left'
          ? 684 + laneIdx * 18
          : bA?.side === 'right' && bB?.side === 'right'
            ? 916 - laneIdx * 18
            : 760 + laneIdx * 18;
      laneIdx += 1;

      const pts: Point2D[] = [
        { x: xA, y: yA },
        { x: laneX, y: yA },
        { x: laneX, y: yB },
        { x: xB, y: yB },
      ];
      const d = buildRoundedOrthoPath(pts, 12);
      const mid = { x: laneX, y: (yA + yB) / 2 };
      return { key, cA: grp.cA, cB: grp.cB, count: grp.wires.length, wires: grp.wires, d, mid };
    });
  }, [activeHarness, bundleMode, connectorBoxes, wireGeometries]);

  // Splice junction dots
  const spliceDots = useMemo(() => {
    if (!activeHarness?.splices?.length) return [];
    return activeHarness.splices.map((pins, idx) => {
      const anchorPin = resolveSwappedPin(pins[0], faultConfig);
      const matching = wireGeometries.filter(
        (wg) => wg.effFrom === anchorPin || wg.effTo === anchorPin
      );
      const cav = cavityMap.get(anchorPin);
      const x = cav
        ? cav.side === 'left'
          ? cav.wireX + 18
          : cav.wireX - 18
        : 662;
      const y = cav ? cav.y : 200;
      const netId = matching[0]?.netId ?? getNetIdForPin(anchorPin, netlist, activeHarness);
      return { key: `spl-${idx}`, x, y, pins, netId };
    });
  }, [activeHarness, wireGeometries, cavityMap, faultConfig, netlist]);

  // Coordinate maps for computeProbePath
  const portCoords = useMemo(() => {
    const map = new Map<number, PortCoordInfo>();
    for (const pin of CHANNELS) {
      const lead = adapterLeads.find((l) => l.pin === pin);
      map.set(pin, {
        x: PORT_EXIT_X,
        y: portY(pin),
        leadPts: lead?.pts ?? [],
      });
    }
    return map;
  }, [adapterLeads]);

  const cavityCoords = useMemo(() => {
    const map = new Map<number, CavityCoordInfo>();
    for (const [pin, cav] of cavityMap.entries()) {
      map.set(pin, {
        pin,
        adapterX: cav.adapterX,
        wireX: cav.wireX,
        y: cav.y,
      });
    }
    return map;
  }, [cavityMap]);

  const wirePathMap = useMemo(() => {
    const map = new Map<string, WirePathInfo>();
    for (const wg of wireGeometries) {
      map.set(wg.wire.id, {
        wire: wg.wire,
        effFrom: wg.effFrom,
        effTo: wg.effTo,
        pts: wg.pts,
        open: wg.open,
      });
    }
    return map;
  }, [wireGeometries]);

  const spliceCoords = useMemo<SpliceCoordInfo[]>(() => {
    return spliceDots.map((sp, index) => ({
      index,
      x: sp.x,
      y: sp.y,
      pins: sp.pins,
    }));
  }, [spliceDots]);

  const activeDrivePin = showProbeOverlay && activePair ? activePair.i : null;
  const activeSensePin = showProbeOverlay && activePair ? activePair.j : null;

  const discoveredNetIdSet = useMemo(() => new Set(discoveredNetIds), [discoveredNetIds]);
  const changedPairSet = useMemo(() => new Set(changedPairKeys), [changedPairKeys]);

  // Set of wire IDs softly marked green (#3DDC97) during the current scan
  const connectedScanWireIds = useMemo(() => {
    if (!showProbeOverlay) return new Set<string>();
    const ids = new Set<string>();
    const connectedPairs = livePairs.filter((p) => p.connected);
    for (const wg of wireGeometries) {
      if (wg.open) continue;
      if (discoveredNetIdSet.has(wg.netId)) {
        ids.add(wg.wire.id);
        continue;
      }
      for (const p of connectedPairs) {
        if (
          (wg.effFrom === p.i && wg.effTo === p.j) ||
          (wg.effFrom === p.j && wg.effTo === p.i)
        ) {
          ids.add(wg.wire.id);
          break;
        }
      }
    }
    return ids;
  }, [showProbeOverlay, livePairs, wireGeometries, discoveredNetIdSet]);

  const activeProbePath = useMemo(() => {
    if (!showProbeOverlay || !activePair || !activeHarness) return null;
    return computeProbePath(
      activeHarness,
      faultConfig,
      activePair.i,
      activePair.j,
      wirePathMap,
      portCoords,
      cavityCoords,
      spliceCoords
    );
  }, [
    showProbeOverlay,
    activePair,
    activeHarness,
    faultConfig,
    wirePathMap,
    portCoords,
    cavityCoords,
    spliceCoords,
  ]);

  const previewProbePath = useMemo(() => {
    if (!previewPair || !activeHarness) return null;
    return computeProbePath(
      activeHarness,
      faultConfig,
      previewPair.i,
      previewPair.j,
      wirePathMap,
      portCoords,
      cavityCoords,
      spliceCoords
    );
  }, [
    previewPair,
    activeHarness,
    faultConfig,
    wirePathMap,
    portCoords,
    cavityCoords,
    spliceCoords,
  ]);

  // Hover HUD pill text
  const hudPillText = useMemo(() => {
    if (hoveredWire && activeHarness) {
      const pFrom = formatPinIdentity(hoveredWire.from_pin, activeHarness, faultConfig);
      const cTo = getCavityLabel(resolveSwappedPin(hoveredWire.to_pin, faultConfig), activeHarness);
      return `${hoveredWire.id} · ${pFrom} → ${cTo} · ${hoveredWire.circuit_name}`;
    }
    if (hoveredPin !== null && activeHarness) {
      const mapping = formatPinIdentity(hoveredPin, activeHarness, faultConfig);
      const netId = getNetIdForPin(hoveredPin, netlist, activeHarness);
      return netId ? `${mapping} · ${netId}` : mapping;
    }
    if (hoveredPin !== null) {
      return formatPortLabel(hoveredPin);
    }
    return null;
  }, [hoveredWire, hoveredPin, activeHarness, faultConfig, netlist]);

  // Wheel zoom & Drag pan handlers
  const handleWheel = useCallback((e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * VIEW_W;
    const cy = ((e.clientY - rect.top) / rect.height) * VIEW_H;

    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setViewTransform((prev) => {
      const nextScale = Math.min(3.0, Math.max(0.55, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      };
    });
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('[data-interactive="true"]')) return;
      panStateRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: viewTransform.x,
        origY: viewTransform.y,
      };
    },
    [viewTransform.x, viewTransform.y]
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    if (!panStateRef.current.active || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const dx = ((e.clientX - panStateRef.current.startX) / rect.width) * VIEW_W;
    const dy = ((e.clientY - panStateRef.current.startY) / rect.height) * VIEW_H;
    setViewTransform((prev) => ({
      ...prev,
      x: panStateRef.current.origX + dx,
      y: panStateRef.current.origY + dy,
    }));
  }, []);

  const handlePointerUp = useCallback(() => {
    panStateRef.current.active = false;
  }, []);

  const isFocusMode = selectedNetId !== null;
  const baseCanvasOpacity = showProbeOverlay ? 0.35 : 1;

  return (
    <div className="relative w-full h-full select-none overflow-hidden rounded-lg bg-[#0D1219] border border-slate-800">
      {/* Hover Pin-Identity HUD Pill */}
      {hudPillText && (
        <div className="pointer-events-none absolute top-3 right-3 z-20 px-3 py-1.5 rounded-full bg-[#0F172A]/95 border border-[#4C8DFF]/70 text-xs font-mono font-semibold text-slate-100 shadow-lg">
          {hudPillText}
        </div>
      )}

      {/* Focus Mode Indicator Pill */}
      {isFocusMode && !isScanning && (
        <button
          type="button"
          onClick={() => setSelectedNetId(null)}
          className="absolute bottom-3 right-3 z-20 px-3 py-1.5 rounded-full bg-[#1B2431]/95 border border-[#4C8DFF] text-xs font-mono text-slate-100 hover:bg-slate-800 transition-colors shadow-lg"
        >
          Focus: {selectedNetId} · Click to clear
        </button>
      )}

      <svg
        ref={svgRef}
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="xMidYMid meet"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        className="w-full h-full block cursor-grab active:cursor-grabbing"
      >
        <defs>
          <style>{`
            @keyframes hsCurrentFlow {
              from { stroke-dashoffset: 28; }
              to { stroke-dashoffset: 0; }
            }
            @keyframes hsOpenFlash {
              0%, 100% { opacity: 1; }
              50% { opacity: 0.3; }
            }
            @keyframes hsSplicePulse {
              0%, 100% { transform: scale(1); opacity: 0.9; }
              50% { transform: scale(1.35); opacity: 0.3; }
            }
          `}</style>
          {/* Faint dot grid for DUT workbench surface */}
          <pattern id="dutDotGrid" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="10" cy="10" r="1" fill="#253041" />
          </pattern>

          {/* Brushed-metal gradient for Test Port Panel */}
          <linearGradient id="brushedMetal" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#26303F" />
            <stop offset="50%" stopColor="#354254" />
            <stop offset="100%" stopColor="#232D3B" />
          </linearGradient>

          {/* Hover / Active Glow (ONLY used on hover, selection, or scan) */}
          <filter id="hoverGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="amberPulseGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g transform={`translate(${viewTransform.x}, ${viewTransform.y}) scale(${viewTransform.scale})`}>
          {/* Base Layers (dimmed to 35% during scan) */}
          <g style={{ opacity: baseCanvasOpacity, transition: 'opacity 180ms ease' }}>
            {/* ============================================================
                ZONE 1: SCANNER (left)
                ============================================================ */}
            <rect
              x={16}
              y={16}
              width={328}
              height={588}
              rx={14}
              fill="#1B2431"
              stroke="#34445A"
              strokeWidth={2}
            />
            {/* Top blue accent strip */}
            <rect x={16} y={16} width={328} height={36} rx={14} fill="#16202E" />
            <rect x={16} y={42} width={328} height={10} fill="#16202E" />
            <line x1={16} y1={52} x2={344} y2={52} stroke="#34445A" strokeWidth={1.5} />
            <rect x={28} y={28} width={4} height={14} rx={2} fill="#4C8DFF" />
            <text
              x={40}
              y={39}
              fill="#F1F5F9"
              fontSize={12}
              fontWeight={700}
              letterSpacing="0.06em"
              fontFamily="Inter, sans-serif"
            >
              HARNESSSCAN SCANNER · ESP32-SIM
            </text>

            {/* Internal Scanner Wiring: Control Links */}
            <g fill="none" stroke="#4C8DFF" strokeWidth={2} opacity={0.75}>
              {/* MCU -> 100 mA */}
              <path d={`M ${MCU_RECT.x + MCU_RECT.w} ${MCU_RECT.y + 43} L ${I_SRC_RECT.x} ${I_SRC_RECT.y + 43}`} />
              {/* 100 mA -> DRV MUX */}
              <path
                d={buildRoundedOrthoPath(
                  [
                    { x: I_SRC_RECT.x + 62, y: I_SRC_RECT.y + I_SRC_RECT.h },
                    { x: I_SRC_RECT.x + 62, y: 300 },
                    { x: DRV_MUX_RECT.x + 62, y: 300 },
                    { x: DRV_MUX_RECT.x + 62, y: DRV_MUX_RECT.y },
                  ],
                  10
                )}
              />
              {/* SNS MUX -> 12-bit ADC */}
              <path
                d={buildRoundedOrthoPath(
                  [
                    { x: SNS_MUX_RECT.x + SNS_MUX_RECT.w, y: SNS_MUX_RECT.y + 32 },
                    { x: ADC_RECT.x + 62, y: SNS_MUX_RECT.y + 32 },
                    { x: ADC_RECT.x + 62, y: ADC_RECT.y + ADC_RECT.h },
                  ],
                  10
                )}
                stroke="#6B7685"
              />
              {/* 12-bit ADC -> MCU */}
              <path
                d={buildRoundedOrthoPath(
                  [
                    { x: ADC_RECT.x, y: ADC_RECT.y + 43 },
                    { x: MCU_RECT.x + 62, y: ADC_RECT.y + 43 },
                    { x: MCU_RECT.x + 62, y: MCU_RECT.y + MCU_RECT.h },
                  ],
                  10
                )}
                stroke="#6B7685"
              />
            </g>

            {/* Internal 16-ch Bus OR 16 Per-Channel Lines */}
            {!showInternalWiring ? (
              <g>
                {/* ONE thick labelled 16-ch bus */}
                <path
                  d={buildRoundedOrthoPath(
                    [
                      { x: DRV_MUX_RECT.x + DRV_MUX_RECT.w, y: DRV_MUX_RECT.y + 53 },
                      { x: 298, y: DRV_MUX_RECT.y + 53 },
                      { x: 298, y: 320 },
                      { x: 344, y: 320 },
                    ],
                    10
                  )}
                  fill="none"
                  stroke="#34445A"
                  strokeWidth={8}
                  strokeLinecap="round"
                />
                <path
                  d={buildRoundedOrthoPath(
                    [
                      { x: SNS_MUX_RECT.x + SNS_MUX_RECT.w, y: SNS_MUX_RECT.y + 53 },
                      { x: 298, y: SNS_MUX_RECT.y + 53 },
                      { x: 298, y: 320 },
                    ],
                    10
                  )}
                  fill="none"
                  stroke="#34445A"
                  strokeWidth={8}
                  strokeLinecap="round"
                />
                <path
                  d={buildRoundedOrthoPath(
                    [
                      { x: DRV_MUX_RECT.x + DRV_MUX_RECT.w, y: DRV_MUX_RECT.y + 53 },
                      { x: 298, y: DRV_MUX_RECT.y + 53 },
                      { x: 298, y: SNS_MUX_RECT.y + 53 },
                      { x: SNS_MUX_RECT.x + SNS_MUX_RECT.w, y: SNS_MUX_RECT.y + 53 },
                    ],
                    10
                  )}
                  fill="none"
                  stroke="#4C8DFF"
                  strokeWidth={2}
                />
                <line x1={298} y1={320} x2={344} y2={320} stroke="#4C8DFF" strokeWidth={2} />
                {/* 16-ch bus label pill */}
                <rect x={246} y={308} width={76} height={24} rx={6} fill="#131A24" stroke="#4C8DFF" strokeWidth={1.2} />
                <text
                  x={284}
                  y={324}
                  textAnchor="middle"
                  fill="#E2E8F0"
                  fontSize={12}
                  fontWeight={600}
                  fontFamily="JetBrains Mono, monospace"
                >
                  16-ch bus
                </text>
              </g>
            ) : (
              <g fill="none" stroke="#4C8DFF" strokeWidth={1.2} opacity={0.55}>
                {CHANNELS.map((ch) => {
                  const muxY = ch < 8 ? DRV_MUX_RECT.y + 20 + ch * 9 : SNS_MUX_RECT.y + 20 + (ch - 8) * 9;
                  const laneX = 250 + ch * 5;
                  return (
                    <path
                      key={`int-ch-${ch}`}
                      d={buildRoundedOrthoPath(
                        [
                          { x: 158, y: muxY },
                          { x: laneX, y: muxY },
                          { x: laneX, y: portY(ch) },
                          { x: 344, y: portY(ch) },
                        ],
                        6
                      )}
                    />
                  );
                })}
              </g>
            )}

            {/* Scanner Functional Blocks */}
            {[
              { rect: MCU_RECT, title: 'MCU', sub: 'ESP32-S3', accent: '#4C8DFF' },
              { rect: I_SRC_RECT, title: '100 mA', sub: 'Current Src', accent: '#4C8DFF' },
              { rect: ADC_RECT, title: '12-bit ADC', sub: 'SAR Sense', accent: '#3DDC97' },
              { rect: DRV_MUX_RECT, title: 'DRV MUX', sub: 'CD74HC4067', accent: '#4C8DFF' },
              { rect: SNS_MUX_RECT, title: 'SNS MUX', sub: 'CD74HC4067', accent: '#3DDC97' },
            ].map((blk) => (
              <g key={blk.title}>
                <rect
                  x={blk.rect.x}
                  y={blk.rect.y}
                  width={blk.rect.w}
                  height={blk.rect.h}
                  rx={8}
                  fill="#131A24"
                  stroke="#34445A"
                  strokeWidth={1.5}
                />
                <rect
                  x={blk.rect.x}
                  y={blk.rect.y}
                  width={blk.rect.w}
                  height={4}
                  rx={2}
                  fill={blk.accent}
                />
                <text
                  x={blk.rect.x + blk.rect.w / 2}
                  y={blk.rect.y + 38}
                  textAnchor="middle"
                  fill="#F8FAFC"
                  fontSize={13}
                  fontWeight={700}
                  fontFamily="Inter, sans-serif"
                >
                  {blk.title}
                </text>
                <text
                  x={blk.rect.x + blk.rect.w / 2}
                  y={blk.rect.y + 60}
                  textAnchor="middle"
                  fill="#9AA7B8"
                  fontSize={12}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {blk.sub}
                </text>
              </g>
            ))}

            {/* ============================================================
                ZONE 2: TEST PORT PANEL (boundary)
                ============================================================ */}
            <rect
              x={344}
              y={16}
              width={54}
              height={588}
              rx={8}
              fill="url(#brushedMetal)"
              stroke="#475569"
              strokeWidth={1.5}
            />
            {/* Small plug icon at top of Test Port Panel */}
            <g transform="translate(362, 26)" stroke="#CBD5E1" strokeWidth={1.5} fill="none">
              <rect x={3} y={6} width={12} height={9} rx={2} fill="#1E293B" />
              <line x1={6} y1={2} x2={6} y2={6} />
              <line x1={12} y1={2} x2={12} y2={6} />
              <line x1={9} y1={15} x2={9} y2={19} />
            </g>

            {/* 16 Round Ports P1..P16 in one evenly spaced column */}
            {CHANNELS.map((pin) => {
              const py = portY(pin);
              const isHovered = hoveredPin === pin;
              const isSwapPending = pendingSwapPin === pin;
              const portLabel = formatPortLabel(pin);
              return (
                <g
                  key={`port-${pin}`}
                  data-interactive="true"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredPin(pin)}
                  onMouseLeave={() => setHoveredPin(null)}
                  onClick={() => onPinClick(pin)}
                  filter={isHovered || isSwapPending ? 'url(#hoverGlow)' : undefined}
                >
                  <text
                    x={370}
                    y={py + 4}
                    textAnchor="end"
                    fill={isHovered ? '#F8FAFC' : '#CBD5E1'}
                    fontSize={12}
                    fontWeight={isHovered ? 700 : 600}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {portLabel}
                  </text>
                  <circle
                    cx={PORT_SOCKET_X}
                    cy={py}
                    r={6.5}
                    fill={isSwapPending ? '#F43F5E' : isHovered ? '#4C8DFF' : '#0F172A'}
                    stroke={isHovered ? '#93C5FD' : '#94A3B8'}
                    strokeWidth={1.8}
                  />
                  <circle cx={PORT_SOCKET_X} cy={py} r={2.2} fill="#CBD5E1" />
                </g>
              );
            })}

            {/* ============================================================
                ZONE 3: DEVICE UNDER TEST (right)
                ============================================================ */}
            <rect
              x={416}
              y={16}
              width={768}
              height={588}
              rx={12}
              fill="#11161D"
              stroke="#253041"
              strokeWidth={1.5}
            />
            <rect
              x={416}
              y={16}
              width={768}
              height={588}
              rx={12}
              fill="url(#dutDotGrid)"
              pointerEvents="none"
            />

            {/* DUT Header */}
            <text
              x={436}
              y={44}
              fill="#E2E8F0"
              fontSize={12}
              fontWeight={700}
              letterSpacing="0.06em"
              fontFamily="Inter, sans-serif"
            >
              {activeHarness
                ? `DEVICE UNDER TEST: ${activeHarness.name.toUpperCase()}`
                : 'DEVICE UNDER TEST: NO HARNESS LOADED'}
            </text>

            {/* Empty State */}
            {!activeHarness ? (
              <g transform="translate(620, 250)">
                <rect
                  x={0}
                  y={0}
                  width={360}
                  height={96}
                  rx={12}
                  fill="#161D27"
                  stroke="#2C384B"
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
                <text
                  x={180}
                  y={53}
                  textAnchor="middle"
                  fill="#9AA7B8"
                  fontSize={14}
                  fontWeight={500}
                  fontFamily="Inter, sans-serif"
                >
                  No harness loaded — select a harness from the bin
                </text>
              </g>
            ) : (
              <>
                {/* 16 Adapter Leads (grey #6B7685, 1.5px, orthogonal) */}
                <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                  {adapterLeads.map((lead) => {
                    const isHovered = hoveredPin === lead.pin;
                    return (
                      <path
                        key={`adapter-${lead.pin}`}
                        d={lead.d}
                        stroke={isHovered ? '#94A3B8' : '#6B7685'}
                        strokeWidth={isHovered ? 2.2 : 1.5}
                        filter={isHovered ? 'url(#hoverGlow)' : undefined}
                      />
                    );
                  })}
                </g>

                {/* Harness Wires (Expanded vs Bundle Mode) */}
                {!bundleMode ? (
                  <g>
                    {wireGeometries.map((wg) => {
                      const isWireHovered = hoveredWire?.id === wg.wire.id;
                      const isNetHovered = hoveredNetId !== null && hoveredNetId === wg.netId;
                      const isNetSelected = selectedNetId !== null && selectedNetId === wg.netId;
                      const isPending =
                        pendingShortWire?.id === wg.wire.id || pendingSpliceWire?.id === wg.wire.id;

                      const dimmed = isFocusMode && !isNetSelected;
                      const opacity = dimmed ? 0.2 : 1;
                      const highlighted = isWireHovered || isNetHovered || isNetSelected || isPending;

                      return (
                        <g
                          key={wg.wire.id}
                          data-interactive="true"
                          className="cursor-pointer"
                          style={{ opacity, transition: 'opacity 150ms ease' }}
                          onMouseEnter={() => {
                            setHoveredWire(wg.wire);
                            setHoveredNetId(wg.netId);
                            setHoveredPin(wg.wire.from_pin);
                          }}
                          onMouseLeave={() => {
                            setHoveredWire(null);
                            setHoveredNetId(null);
                            setHoveredPin(null);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (sabotageTool === 'NONE' && !e.shiftKey) {
                              setSelectedNetId(selectedNetId === wg.netId ? null : wg.netId);
                            }
                            onWireClick(wg.wire, e.shiftKey);
                          }}
                          filter={highlighted ? 'url(#hoverGlow)' : undefined}
                        >
                          {/* 1px dark outline (#0B0F14) around 3px wire = 5px under-stroke */}
                          <path
                            d={wg.d}
                            fill="none"
                            stroke="#0B0F14"
                            strokeWidth={highlighted ? 6.5 : 5}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {/* Coloured harness wire */}
                          <path
                            d={wg.d}
                            fill="none"
                            stroke={wg.open ? '#EF4444' : wg.wire.color_hex}
                            strokeWidth={highlighted ? 4 : 3}
                            strokeDasharray={wg.open ? '6 5' : undefined}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />

                          {/* OPEN fault break marker */}
                          {wg.open && (
                            <g transform={`translate(${wg.mid.x}, ${wg.mid.y})`}>
                              <circle r={10} fill="#11161D" stroke="#EF4444" strokeWidth={1.8} />
                              <text
                                y={4}
                                textAnchor="middle"
                                fill="#EF4444"
                                fontSize={12}
                                fontWeight={700}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                ×
                              </text>
                            </g>
                          )}

                          {/* Show wire label (W1 / WB1 ...) in Focus mode or on hover */}
                          {(isNetSelected || isWireHovered) && !wg.open && (
                            <g transform={`translate(${wg.mid.x}, ${wg.mid.y})`}>
                              <rect
                                x={-22}
                                y={-11}
                                width={44}
                                height={22}
                                rx={5}
                                fill="#0B0F14"
                                stroke={wg.wire.color_hex}
                                strokeWidth={1.4}
                              />
                              <text
                                y={4}
                                textAnchor="middle"
                                fill="#F8FAFC"
                                fontSize={12}
                                fontWeight={700}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {wg.wire.id}
                              </text>
                            </g>
                          )}

                          {/* FAULT badge when wire belongs to a changed pair */}
                          {(() => {
                            const wA = Math.min(wg.effFrom, wg.effTo);
                            const wB = Math.max(wg.effFrom, wg.effTo);
                            const directMatch = changedPairSet.has(`${wA}-${wB}`);
                            const activeMatch =
                              activePair !== null &&
                              changedPairSet.has(
                                `${Math.min(activePair.i, activePair.j)}-${Math.max(activePair.i, activePair.j)}`
                              ) &&
                              activeProbePath?.traversedWireIds.includes(wg.wire.id);
                            if (!directMatch && !activeMatch) return null;
                            const badgeY = wg.open ? wg.mid.y - 22 : wg.mid.y;
                            return (
                              <g transform={`translate(${wg.mid.x}, ${badgeY})`}>
                                <rect
                                  x={-26}
                                  y={-11}
                                  width={52}
                                  height={22}
                                  rx={5}
                                  fill="#450A0A"
                                  stroke="#EF4444"
                                  strokeWidth={1.3}
                                />
                                <text
                                  y={4}
                                  textAnchor="middle"
                                  fill="#FCA5A5"
                                  fontSize={12}
                                  fontWeight={700}
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  FAULT
                                </text>
                              </g>
                            );
                          })()}
                        </g>
                      );
                    })}
                  </g>
                ) : (
                  <g>
                    {bundleGeometries.map((bg) => {
                      const hasSelectedNet =
                        isFocusMode && bg.wires.some((w) => w.netId === selectedNetId);
                      const dimmed = isFocusMode && !hasSelectedNet;
                      return (
                        <g
                          key={bg.key}
                          style={{ opacity: dimmed ? 0.2 : 1, transition: 'opacity 150ms ease' }}
                        >
                          <path
                            d={bg.d}
                            fill="none"
                            stroke="#0B0F14"
                            strokeWidth={11}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d={bg.d}
                            fill="none"
                            stroke="#475569"
                            strokeWidth={8}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <g transform={`translate(${bg.mid.x}, ${bg.mid.y})`}>
                            <rect
                              x={-34}
                              y={-12}
                              width={68}
                              height={24}
                              rx={6}
                              fill="#1B2431"
                              stroke="#64748B"
                              strokeWidth={1.2}
                            />
                            <text
                              y={4}
                              textAnchor="middle"
                              fill="#F1F5F9"
                              fontSize={12}
                              fontWeight={600}
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {bg.count} {bg.count === 1 ? 'wire' : 'wires'}
                            </text>
                          </g>
                        </g>
                      );
                    })}
                  </g>
                )}

                {/* Splices: visible junction dots with small "S" label */}
                {spliceDots.map((sp) => {
                  const dimmed = isFocusMode && sp.netId !== selectedNetId;
                  return (
                    <g
                      key={sp.key}
                      transform={`translate(${sp.x}, ${sp.y})`}
                      style={{ opacity: dimmed ? 0.2 : 1 }}
                    >
                      <circle r={9} fill="#1B2431" stroke="#F59E0B" strokeWidth={2} />
                      <text
                        y={4}
                        textAnchor="middle"
                        fill="#FDE68A"
                        fontSize={12}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        S
                      </text>
                    </g>
                  );
                })}

                {/* Fault Overlays: SHORT pairs & EXTRA_SPLICE */}
                {faultConfig.short_pin_pairs.map((pair, idx) => {
                  const cA = cavityMap.get(pair[0]);
                  const cB = cavityMap.get(pair[1]);
                  if (!cA || !cB) return null;
                  const midX = (cA.wireX + cB.wireX) / 2;
                  const midY = (cA.y + cB.y) / 2;
                  return (
                    <g key={`short-${idx}`}>
                      <path
                        d={buildRoundedOrthoPath(
                          [
                            { x: cA.wireX, y: cA.y },
                            { x: midX, y: cA.y },
                            { x: midX, y: cB.y },
                            { x: cB.wireX, y: cB.y },
                          ],
                          10
                        )}
                        fill="none"
                        stroke="#EF4444"
                        strokeWidth={2.5}
                        strokeDasharray="5 4"
                      />
                      <rect x={midX - 26} y={midY - 11} width={52} height={22} rx={5} fill="#450A0A" stroke="#EF4444" strokeWidth={1.2} />
                      <text
                        x={midX}
                        y={midY + 4}
                        textAnchor="middle"
                        fill="#FCA5A5"
                        fontSize={12}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        SHORT
                      </text>
                    </g>
                  );
                })}

                {faultConfig.extra_splice_pins.map((pins, idx) => {
                  if (pins.length < 2) return null;
                  const cA = cavityMap.get(pins[0]);
                  const cB = cavityMap.get(pins[1]);
                  if (!cA || !cB) return null;
                  const midX = (cA.wireX + cB.wireX) / 2 + 24;
                  const midY = (cA.y + cB.y) / 2;
                  return (
                    <g key={`xsplice-${idx}`}>
                      <path
                        d={buildRoundedOrthoPath(
                          [
                            { x: cA.wireX, y: cA.y },
                            { x: midX, y: cA.y },
                            { x: midX, y: cB.y },
                            { x: cB.wireX, y: cB.y },
                          ],
                          10
                        )}
                        fill="none"
                        stroke="#F59E0B"
                        strokeWidth={2}
                        strokeDasharray="4 4"
                      />
                      <circle cx={midX} cy={midY} r={10} fill="#451A03" stroke="#F59E0B" strokeWidth={1.5} />
                      <text
                        x={midX}
                        y={midY + 4}
                        textAnchor="middle"
                        fill="#FDE68A"
                        fontSize={12}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        S+
                      </text>
                    </g>
                  );
                })}

                {/* Connectors in two facing columns */}
                {connectorBoxes.map((box) => {
                  return (
                    <g key={box.spec.id}>
                      {/* Molded connector housing + keyway latch */}
                      <rect
                        x={box.x + box.w / 2 - 16}
                        y={box.y - 6}
                        width={32}
                        height={8}
                        rx={3}
                        fill="#263244"
                        stroke="#475569"
                        strokeWidth={1.2}
                      />
                      <rect
                        x={box.x}
                        y={box.y}
                        width={box.w}
                        height={box.h}
                        rx={8}
                        fill="#182230"
                        stroke="#38485E"
                        strokeWidth={1.8}
                      />
                      {/* Connector Header */}
                      <rect
                        x={box.x}
                        y={box.y}
                        width={box.w}
                        height={28}
                        rx={8}
                        fill="#202C3D"
                      />
                      <rect x={box.x} y={box.y + 18} width={box.w} height={10} fill="#202C3D" />
                      <line
                        x1={box.x}
                        y1={box.y + 28}
                        x2={box.x + box.w}
                        y2={box.y + 28}
                        stroke="#38485E"
                        strokeWidth={1}
                      />
                      <text
                        x={box.x + box.w / 2}
                        y={box.y + 18}
                        textAnchor="middle"
                        fill="#E2E8F0"
                        fontSize={12}
                        fontWeight={700}
                        fontFamily="Inter, sans-serif"
                      >
                        {box.spec.name}
                      </text>

                      {/* Cavities */}
                      {box.spec.pins.map((pin) => {
                        const cav = cavityMap.get(pin);
                        if (!cav) return null;
                        const isHovered = hoveredPin === pin;
                        const isSelected = selectedPin === pin;
                        const isSwapPending = pendingSwapPin === pin;
                        const effPin = resolveSwappedPin(pin, faultConfig);
                        const isSwapped = effPin !== pin;
                        const netId = getNetIdForPin(pin, netlist, activeHarness);
                        const dimmed = isFocusMode && netId !== selectedNetId;

                        const chipW = 38;
                        const chipH = 22;
                        const chipX =
                          box.side === 'left' ? box.x + 8 : box.x + box.w - chipW - 8;
                        const labelX =
                          box.side === 'left' ? box.x + box.w - 10 : box.x + 10;
                        const labelAnchor = box.side === 'left' ? 'end' : 'start';

                        return (
                          <g
                            key={`cav-${pin}`}
                            data-interactive="true"
                            className="cursor-pointer"
                            style={{ opacity: dimmed ? 0.25 : 1 }}
                            onMouseEnter={() => setHoveredPin(pin)}
                            onMouseLeave={() => setHoveredPin(null)}
                            onClick={(e) => {
                              e.stopPropagation();
                              onPinClick(pin);
                            }}
                            filter={isHovered || isSelected || isSwapPending ? 'url(#hoverGlow)' : undefined}
                          >
                            {/* Row highlight */}
                            <rect
                              x={box.x + 4}
                              y={cav.y - 13}
                              width={box.w - 8}
                              height={26}
                              rx={5}
                              fill={
                                isSwapPending
                                  ? '#4C1D24'
                                  : isHovered
                                    ? '#243247'
                                    : '#131B26'
                              }
                              stroke={isHovered ? '#4C8DFF' : '#263244'}
                              strokeWidth={1}
                            />

                            {/* Port chip (P1..P16, 12px) */}
                            <rect
                              x={chipX}
                              y={cav.y - chipH / 2}
                              width={chipW}
                              height={chipH}
                              rx={4}
                              fill={isSwapped ? '#451A03' : '#1E293B'}
                              stroke={isSwapped ? '#F59E0B' : '#475569'}
                              strokeWidth={1}
                            />
                            <text
                              x={chipX + chipW / 2}
                              y={cav.y + 4}
                              textAnchor="middle"
                              fill={isSwapped ? '#FDE68A' : '#9AA7B8'}
                              fontSize={12}
                              fontWeight={600}
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {formatPortLabel(pin)}
                            </text>

                            {/* Cavity ID (C1.1 .. C4.2, 12px) */}
                            <text
                              x={labelX}
                              y={cav.y + 4}
                              textAnchor={labelAnchor}
                              fill="#F1F5F9"
                              fontSize={12}
                              fontWeight={700}
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {cav.cavityLabel}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </>
            )}
          </g>

          {/* ============================================================
              MATRIX HOVER PREVIEW OVERLAY (faint #FFB020 outline, no animation)
              ============================================================ */}
          {previewProbePath && previewProbePath.fullAnimatedPath && (
            <g pointerEvents="none">
              <path
                d={previewProbePath.fullAnimatedPath}
                fill="none"
                stroke="#FFB020"
                strokeWidth={2.5}
                strokeDasharray="6 4"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.42}
              />
            </g>
          )}

          {/* ============================================================
              SCAN ANIMATION OVERLAY (100% opacity during scan / pause / replay)
              ============================================================ */}
          {showProbeOverlay && activePair && (
            <g pointerEvents="none">
              {/* Softly mark wires of discovered nets in green (#3DDC97) until scan ends */}
              {wireGeometries
                .filter((wg) => connectedScanWireIds.has(wg.wire.id))
                .map((wg) => (
                  <path
                    key={`scan-green-${wg.wire.id}`}
                    d={wg.d}
                    fill="none"
                    stroke="#3DDC97"
                    strokeWidth={4.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.75}
                  />
                ))}

              {/* Full animated current-flow loop (at 0.5x, 1x, 5x, or when paused/replaying) */}
              {drawFullLoop && activeProbePath && (
                <>
                  {/* Hidden continuous path for charge-dot getPointAtLength */}
                  {activeProbePath.fullAnimatedPath && (
                    <path
                      ref={activeScanPathRef}
                      d={activeProbePath.fullAnimatedPath}
                      fill="none"
                      stroke="none"
                    />
                  )}

                  {/* Outbound current: MCU -> 100mA -> DRV MUX -> Pi -> cavity Pi (#FFB020) */}
                  {activeProbePath.outboundPath && (
                    <path
                      d={activeProbePath.outboundPath}
                      fill="none"
                      stroke="#FFB020"
                      strokeWidth={3.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={reducedMotion ? undefined : '8 6'}
                      style={
                        reducedMotion || isPaused
                          ? undefined
                          : { animation: 'hsCurrentFlow 0.55s linear infinite' }
                      }
                      opacity={0.95}
                    />
                  )}

                  {/* Active harness branch between Pi and Pj (#FFB020) */}
                  {activeProbePath.connected && activeProbePath.harnessPath && (
                    <path
                      d={activeProbePath.harnessPath}
                      fill="none"
                      stroke="#FFB020"
                      strokeWidth={4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={reducedMotion ? undefined : '8 6'}
                      style={
                        reducedMotion || isPaused
                          ? undefined
                          : { animation: 'hsCurrentFlow 0.55s linear infinite' }
                      }
                      opacity={1}
                    />
                  )}

                  {/* Return current: cavity Pj -> Pj -> SNS MUX -> ADC (#FFD27A lighter amber) */}
                  {activeProbePath.connected && activeProbePath.returnPath && (
                    <path
                      d={activeProbePath.returnPath}
                      fill="none"
                      stroke="#FFD27A"
                      strokeWidth={3.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={reducedMotion ? undefined : '8 6'}
                      style={
                        reducedMotion || isPaused
                          ? undefined
                          : { animation: 'hsCurrentFlow 0.55s linear infinite' }
                      }
                      opacity={0.95}
                    />
                  )}

                  {/* Pulsing splice "S" dots when traversed */}
                  {activeProbePath.traversedSpliceIndices.map((splIdx) => {
                    const sp = spliceDots[splIdx];
                    if (!sp) return null;
                    return (
                      <g key={`pulse-spl-${splIdx}`} transform={`translate(${sp.x}, ${sp.y})`}>
                        <circle
                          r={13}
                          fill="none"
                          stroke="#FFB020"
                          strokeWidth={2.2}
                          style={
                            reducedMotion || isPaused
                              ? undefined
                              : { animation: 'hsSplicePulse 0.9s ease-in-out infinite' }
                          }
                        />
                        <circle r={9} fill="#1B2431" stroke="#FFB020" strokeWidth={2.2} />
                        <text
                          y={4}
                          textAnchor="middle"
                          fill="#FDE68A"
                          fontSize={12}
                          fontWeight={700}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          S
                        </text>
                      </g>
                    );
                  })}

                  {/* Open pair dead-end marker (grey #9AA7B8 short bar + cross ×) */}
                  {!activeProbePath.connected && activeProbePath.deadEnd && (
                    <g
                      transform={`translate(${activeProbePath.deadEnd.x}, ${activeProbePath.deadEnd.y})`}
                      style={
                        reducedMotion || isPaused
                          ? undefined
                          : { animation: 'hsOpenFlash 0.7s ease-in-out infinite' }
                      }
                    >
                      <line x1={0} y1={-9} x2={0} y2={9} stroke="#9AA7B8" strokeWidth={2.5} />
                      <circle cx={14} cy={0} r={9} fill="#11161D" stroke="#9AA7B8" strokeWidth={1.8} />
                      <text
                        x={14}
                        y={4}
                        textAnchor="middle"
                        fill="#9AA7B8"
                        fontSize={12}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        ×
                      </text>
                    </g>
                  )}

                  {/* Travelling glowing #FFB020 charge dot (disabled when reducedMotion is true) */}
                  {!reducedMotion && pulsePos && (
                    <g transform={`translate(${pulsePos.x}, ${pulsePos.y})`} filter="url(#amberPulseGlow)">
                      <circle r={7} fill="#FFB020" />
                      <circle r={2.8} fill="#FFFBEB" />
                    </g>
                  )}
                </>
              )}

              {/* DRV MUX & SNS MUX active channel badges: CH {i+1} and CH {j+1} */}
              <g transform={`translate(${DRV_MUX_RECT.x + DRV_MUX_RECT.w / 2}, ${DRV_MUX_RECT.y + DRV_MUX_RECT.h - 14})`}>
                <rect x={-32} y={-11} width={64} height={20} rx={5} fill="#2A1D08" stroke="#FFB020" strokeWidth={1.3} />
                <text
                  y={3}
                  textAnchor="middle"
                  fill="#FFB020"
                  fontSize={12}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  CH {activePair.i + 1}
                </text>
              </g>
              <g transform={`translate(${SNS_MUX_RECT.x + SNS_MUX_RECT.w / 2}, ${SNS_MUX_RECT.y + SNS_MUX_RECT.h - 14})`}>
                <rect x={-32} y={-11} width={64} height={20} rx={5} fill="#0F1F3D" stroke="#4C8DFF" strokeWidth={1.3} />
                <text
                  y={3}
                  textAnchor="middle"
                  fill="#4C8DFF"
                  fontSize={12}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  CH {activePair.j + 1}
                </text>
              </g>

              {/* Active DRIVE port ring + DRIVE badge */}
              {activeDrivePin !== null && (
                <g transform={`translate(${PORT_SOCKET_X}, ${portY(activeDrivePin)})`}>
                  <circle r={10} fill="none" stroke="#FFB020" strokeWidth={2.5} />
                  <rect x={-72} y={-11} width={52} height={22} rx={5} fill="#2A1D08" stroke="#FFB020" strokeWidth={1.3} />
                  <text
                    x={-46}
                    y={4}
                    textAnchor="middle"
                    fill="#FFB020"
                    fontSize={12}
                    fontWeight={700}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    DRIVE
                  </text>
                </g>
              )}

              {/* Active SENSE port ring + SENSE badge + connected check mark */}
              {activeSensePin !== null && (
                <g transform={`translate(${PORT_SOCKET_X}, ${portY(activeSensePin)})`}>
                  <circle r={10} fill="none" stroke="#4C8DFF" strokeWidth={2.5} />
                  <rect x={-72} y={-11} width={52} height={22} rx={5} fill="#0F1F3D" stroke="#4C8DFF" strokeWidth={1.3} />
                  <text
                    x={-46}
                    y={4}
                    textAnchor="middle"
                    fill="#4C8DFF"
                    fontSize={12}
                    fontWeight={700}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    SENSE
                  </text>
                  {activePair.connected && (
                    <g transform="translate(18, 0)">
                      <circle r={9} fill="#052E16" stroke="#3DDC97" strokeWidth={1.6} />
                      <text
                        y={4}
                        textAnchor="middle"
                        fill="#3DDC97"
                        fontSize={12}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        ✓
                      </text>
                    </g>
                  )}
                </g>
              )}

              {/* Live ADC value next to SNS MUX */}
              <g transform={`translate(${SNS_MUX_RECT.x + SNS_MUX_RECT.w + 10}, ${SNS_MUX_RECT.y + 34})`}>
                <rect
                  x={0}
                  y={0}
                  width={126}
                  height={44}
                  rx={6}
                  fill="#0F172A"
                  stroke={activePair.connected ? '#3DDC97' : '#FFB020'}
                  strokeWidth={1.5}
                />
                <text
                  x={10}
                  y={18}
                  fill={activePair.connected ? '#3DDC97' : '#FFB020'}
                  fontSize={12}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  ADC: {activePair.adc}
                </text>
                <text
                  x={10}
                  y={35}
                  fill="#E2E8F0"
                  fontSize={12}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatResistance(activePair.resistance_ohm, activePair.connected)}
                </text>
              </g>
            </g>
          )}
        </g>
      </svg>
    </div>
  );
};

export default ScannerRigSvg;
