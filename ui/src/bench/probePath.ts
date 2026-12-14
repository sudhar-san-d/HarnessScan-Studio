import type { FaultConfig, HarnessSpec, WireSpec } from '@contracts/types';
import {
  type Point2D,
  buildRoundedOrthoPath,
  isWireOpen,
  resolveSwappedPin,
} from './benchUtils';

export interface PortCoordInfo {
  x: number;
  y: number;
  leadPts: Point2D[];
}

export interface CavityCoordInfo {
  pin: number;
  adapterX: number;
  wireX: number;
  y: number;
}

export interface SpliceCoordInfo {
  index: number;
  x: number;
  y: number;
  pins: number[];
}

export interface WirePathInfo {
  wire: WireSpec;
  effFrom: number;
  effTo: number;
  pts: Point2D[];
  open: boolean;
}

export interface ProbePathResult {
  connected: boolean;
  outboundPath: string;
  harnessPath: string;
  returnPath: string;
  fullAnimatedPath: string;
  deadEnd: Point2D | null;
  traversedWireIds: string[];
  traversedSpliceIndices: number[];
}

// Scanner block coordinates matching ScannerRigSvg
const MCU_RECT = { x: 34, y: 82, w: 124, h: 86 };
const I_SRC_RECT = { x: 184, y: 82, w: 124, h: 86 };
const ADC_RECT = { x: 184, y: 196, w: 124, h: 86 };
const DRV_MUX_RECT = { x: 34, y: 326, w: 124, h: 106 };
const SNS_MUX_RECT = { x: 34, y: 464, w: 124, h: 106 };
const PORT_EXIT_X = 398;

interface GraphEdge {
  to: number;
  wireId: string | null;
  pts: Point2D[];
}

function defaultPortY(pin: number): number {
  return 76 + pin * 33;
}

function buildOutboundPoints(
  pin: number,
  portCoords: Map<number, PortCoordInfo>,
  cavityCoords: Map<number, CavityCoordInfo>
): Point2D[] {
  const portInfo = portCoords.get(pin);
  const py = portInfo ? portInfo.y : defaultPortY(pin);
  const px = portInfo ? portInfo.x : PORT_EXIT_X;

  const pts: Point2D[] = [
    // MCU -> 100 mA
    { x: MCU_RECT.x + MCU_RECT.w, y: MCU_RECT.y + 43 },
    { x: I_SRC_RECT.x, y: I_SRC_RECT.y + 43 },
    // 100 mA -> DRV MUX
    { x: I_SRC_RECT.x + 62, y: I_SRC_RECT.y + I_SRC_RECT.h },
    { x: I_SRC_RECT.x + 62, y: 300 },
    { x: DRV_MUX_RECT.x + 62, y: 300 },
    { x: DRV_MUX_RECT.x + 62, y: DRV_MUX_RECT.y },
    // DRV MUX -> bus spine -> Port Pi
    { x: DRV_MUX_RECT.x + DRV_MUX_RECT.w, y: DRV_MUX_RECT.y + 53 },
    { x: 298, y: DRV_MUX_RECT.y + 53 },
    { x: 298, y: py },
    { x: px, y: py },
  ];

  if (portInfo && portInfo.leadPts.length > 0) {
    pts.push(...portInfo.leadPts);
  } else {
    const cav = cavityCoords.get(pin);
    if (cav) {
      pts.push({ x: cav.adapterX, y: cav.y });
    }
  }

  return pts;
}

function buildReturnPoints(
  pin: number,
  portCoords: Map<number, PortCoordInfo>,
  cavityCoords: Map<number, CavityCoordInfo>
): Point2D[] {
  const portInfo = portCoords.get(pin);
  const cav = cavityCoords.get(pin);
  const py = portInfo ? portInfo.y : defaultPortY(pin);
  const px = portInfo ? portInfo.x : PORT_EXIT_X;

  const pts: Point2D[] = [];
  if (cav) {
    pts.push({ x: cav.wireX, y: cav.y }, { x: cav.adapterX, y: cav.y });
  }

  if (portInfo && portInfo.leadPts.length > 0) {
    pts.push(...[...portInfo.leadPts].reverse());
  }

  pts.push(
    { x: px, y: py },
    { x: 282, y: py },
    { x: 282, y: SNS_MUX_RECT.y + 53 },
    { x: SNS_MUX_RECT.x + SNS_MUX_RECT.w, y: SNS_MUX_RECT.y + 53 },
    { x: SNS_MUX_RECT.x + SNS_MUX_RECT.w, y: SNS_MUX_RECT.y + 32 },
    { x: ADC_RECT.x + 62, y: SNS_MUX_RECT.y + 32 },
    { x: ADC_RECT.x + 62, y: ADC_RECT.y + ADC_RECT.h }
  );

  return pts;
}

function buildAdjacencyGraph(
  harness: HarnessSpec,
  faultConfig: FaultConfig,
  wirePathMap: Map<string, WirePathInfo>,
  cavityCoords: Map<number, CavityCoordInfo>
): Map<number, GraphEdge[]> {
  const adj = new Map<number, GraphEdge[]>();
  const addEdge = (u: number, v: number, wireId: string | null, pts: Point2D[]) => {
    if (!adj.has(u)) adj.set(u, []);
    if (!adj.has(v)) adj.set(v, []);
    adj.get(u)!.push({ to: v, wireId, pts });
    adj.get(v)!.push({ to: u, wireId, pts: [...pts].reverse() });
  };

  // Active (non-open) harness wires
  for (const wire of harness.wires) {
    if (isWireOpen(wire.id, faultConfig)) continue;
    const info = wirePathMap.get(wire.id);
    const effFrom = info ? info.effFrom : resolveSwappedPin(wire.from_pin, faultConfig);
    const effTo = info ? info.effTo : resolveSwappedPin(wire.to_pin, faultConfig);
    let pts = info?.pts ?? [];
    if (pts.length === 0) {
      const c1 = cavityCoords.get(effFrom);
      const c2 = cavityCoords.get(effTo);
      if (c1 && c2) {
        pts = [
          { x: c1.wireX, y: c1.y },
          { x: c2.wireX, y: c2.y },
        ];
      }
    }
    addEdge(effFrom, effTo, wire.id, pts);
  }

  // Injected SHORT pin pairs
  for (const pair of faultConfig.short_pin_pairs ?? []) {
    if (pair.length < 2) continue;
    const [a, b] = pair;
    const cA = cavityCoords.get(a);
    const cB = cavityCoords.get(b);
    const pts: Point2D[] =
      cA && cB
        ? [
            { x: cA.wireX, y: cA.y },
            { x: (cA.wireX + cB.wireX) / 2, y: cA.y },
            { x: (cA.wireX + cB.wireX) / 2, y: cB.y },
            { x: cB.wireX, y: cB.y },
          ]
        : [];
    addEdge(a, b, null, pts);
  }

  // Injected EXTRA_SPLICE pins
  for (const pins of faultConfig.extra_splice_pins ?? []) {
    if (pins.length < 2) continue;
    const anchor = pins[0];
    const cA = cavityCoords.get(anchor);
    for (let k = 1; k < pins.length; k++) {
      const target = pins[k];
      const cB = cavityCoords.get(target);
      const pts: Point2D[] =
        cA && cB
          ? [
              { x: cA.wireX, y: cA.y },
              { x: (cA.wireX + cB.wireX) / 2 + 24, y: cA.y },
              { x: (cA.wireX + cB.wireX) / 2 + 24, y: cB.y },
              { x: cB.wireX, y: cB.y },
            ]
          : [];
      addEdge(anchor, target, null, pts);
    }
  }

  return adj;
}

/**
 * Computes the complete current-flow probe path between drive port Pi and sense port Pj.
 */
export function computeProbePath(
  harness: HarnessSpec | null,
  faultConfig: FaultConfig,
  i: number,
  j: number,
  wirePathMap: Map<string, WirePathInfo>,
  portCoords: Map<number, PortCoordInfo>,
  cavityCoords: Map<number, CavityCoordInfo>,
  spliceCoords: SpliceCoordInfo[]
): ProbePathResult {
  const outboundPts = buildOutboundPoints(i, portCoords, cavityCoords);
  const outboundPath = buildRoundedOrthoPath(outboundPts, 10);
  const deadEndPt =
    outboundPts.length > 0
      ? outboundPts[outboundPts.length - 1]
      : { x: PORT_EXIT_X, y: defaultPortY(i) };

  if (!harness || i === j) {
    return {
      connected: false,
      outboundPath,
      harnessPath: '',
      returnPath: '',
      fullAnimatedPath: outboundPath,
      deadEnd: deadEndPt,
      traversedWireIds: [],
      traversedSpliceIndices: [],
    };
  }

  const adj = buildAdjacencyGraph(harness, faultConfig, wirePathMap, cavityCoords);

  // BFS shortest path from cavity i to cavity j
  const visited = new Set<number>([i]);
  const parent = new Map<number, { prev: number; edge: GraphEdge }>();
  const queue: number[] = [i];
  let found = false;

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === j) {
      found = true;
      break;
    }
    const neighbors = adj.get(curr) ?? [];
    for (const edge of neighbors) {
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        parent.set(edge.to, { prev: curr, edge });
        queue.push(edge.to);
      }
    }
  }

  if (!found) {
    return {
      connected: false,
      outboundPath,
      harnessPath: '',
      returnPath: '',
      fullAnimatedPath: outboundPath,
      deadEnd: deadEndPt,
      traversedWireIds: [],
      traversedSpliceIndices: [],
    };
  }

  // Reconstruct shortest path edges & visited pins
  const edges: GraphEdge[] = [];
  const visitedPins: number[] = [j];
  let cur = j;
  while (cur !== i) {
    const step = parent.get(cur)!;
    edges.push(step.edge);
    cur = step.prev;
    visitedPins.push(cur);
  }
  edges.reverse();
  visitedPins.reverse();

  const harnessPts: Point2D[] = [];
  const traversedWireIds: string[] = [];
  for (const edge of edges) {
    if (edge.wireId) {
      traversedWireIds.push(edge.wireId);
    }
    harnessPts.push(...edge.pts);
  }

  // Identify splice dots traversed by this branch
  const visitedPinSet = new Set(visitedPins);
  const traversedSpliceIndices: number[] = [];
  for (const sp of spliceCoords) {
    const resolvedPins = sp.pins.map((p) => resolveSwappedPin(p, faultConfig));
    const anchorPin = resolvedPins[0];
    const matchCount = resolvedPins.filter((p) => visitedPinSet.has(p)).length;
    if (visitedPinSet.has(anchorPin) && matchCount >= 2) {
      traversedSpliceIndices.push(sp.index);
    }
  }

  const returnPts = buildReturnPoints(j, portCoords, cavityCoords);
  const harnessPath = buildRoundedOrthoPath(harnessPts, 12);
  const returnPath = buildRoundedOrthoPath(returnPts, 10);
  const fullAnimatedPath = buildRoundedOrthoPath(
    [...outboundPts, ...harnessPts, ...returnPts],
    10
  );

  return {
    connected: true,
    outboundPath,
    harnessPath,
    returnPath,
    fullAnimatedPath,
    deadEnd: null,
    traversedWireIds,
    traversedSpliceIndices,
  };
}

/**
 * Verifies all 120 unique pin pairs (i < j) for a harness & fault configuration.
 */
export function verifyAllHarnessPaths(
  harness: HarnessSpec,
  faultConfig: FaultConfig
): { valid: number; total: 120; errors: string[] } {
  const cavityCoords = new Map<number, CavityCoordInfo>();
  const portCoords = new Map<number, PortCoordInfo>();
  const wirePathMap = new Map<string, WirePathInfo>();

  const specs = harness.connectors ?? [];
  const splitIdx = Math.ceil(specs.length / 2);
  let leftY = 82;
  for (const c of specs.slice(0, splitIdx)) {
    c.pins.forEach((pin, idx) => {
      const cy = leftY + 32 + idx * 32 + 16;
      cavityCoords.set(pin, { pin, adapterX: 496, wireX: 644, y: cy });
    });
    leftY += 32 + c.pins.length * 32 + 10 + 26;
  }
  let rightY = 104;
  for (const c of specs.slice(splitIdx)) {
    c.pins.forEach((pin, idx) => {
      const cy = rightY + 32 + idx * 32 + 16;
      cavityCoords.set(pin, { pin, adapterX: 1104, wireX: 956, y: cy });
    });
    rightY += 32 + c.pins.length * 32 + 10 + 38;
  }

  for (let pin = 0; pin < 16; pin++) {
    const py = defaultPortY(pin);
    const cav = cavityCoords.get(pin);
    const leadPts: Point2D[] = cav
      ? [
          { x: PORT_EXIT_X, y: py },
          { x: 430, y: py },
          { x: 430, y: cav.y },
          { x: cav.adapterX, y: cav.y },
        ]
      : [{ x: PORT_EXIT_X, y: py }];
    portCoords.set(pin, { x: PORT_EXIT_X, y: py, leadPts });
  }

  for (const wire of harness.wires) {
    const effFrom = resolveSwappedPin(wire.from_pin, faultConfig);
    const effTo = resolveSwappedPin(wire.to_pin, faultConfig);
    const c1 = cavityCoords.get(effFrom);
    const c2 = cavityCoords.get(effTo);
    const pts: Point2D[] =
      c1 && c2
        ? [
            { x: c1.wireX, y: c1.y },
            { x: 760, y: c1.y },
            { x: 760, y: c2.y },
            { x: c2.wireX, y: c2.y },
          ]
        : [];
    wirePathMap.set(wire.id, {
      wire,
      effFrom,
      effTo,
      pts,
      open: isWireOpen(wire.id, faultConfig),
    });
  }

  const spliceCoords: SpliceCoordInfo[] = (harness.splices ?? []).map((pins, index) => {
    const anchor = resolveSwappedPin(pins[0], faultConfig);
    const cav = cavityCoords.get(anchor);
    return {
      index,
      x: cav ? cav.wireX + 18 : 662,
      y: cav ? cav.y : 200,
      pins,
    };
  });

  const errors: string[] = [];
  let valid = 0;

  for (let i = 0; i < 16; i++) {
    for (let j = i + 1; j < 16; j++) {
      const res = computeProbePath(
        harness,
        faultConfig,
        i,
        j,
        wirePathMap,
        portCoords,
        cavityCoords,
        spliceCoords
      );
      if (!res.outboundPath || !res.fullAnimatedPath) {
        errors.push(`Pair (${i}, ${j}): missing outbound or animated path`);
        continue;
      }
      if (res.connected) {
        if (!res.returnPath || !res.harnessPath || res.deadEnd !== null) {
          errors.push(`Pair (${i}, ${j}): invalid connected path state`);
          continue;
        }
      } else if (res.deadEnd === null || res.returnPath !== '') {
        errors.push(`Pair (${i}, ${j}): invalid open path state`);
        continue;
      }
      valid += 1;
    }
  }

  return { valid, total: 120, errors };
}
