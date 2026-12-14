import type { HarnessSpec, MatchStatus, NetInfo, NetlistResult } from '@contracts/types';

export interface PinPosition {
  pin: number;
  label: string;
  connectorId: string;
  x: number;
  y: number;
  socketX: number;
  socketY: number;
}

export interface ConnectorBlockLayout {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  pins: PinPosition[];
}

export interface NetNodeLayout {
  id: string;
  circuitName: string;
  pins: number[];
  isSplice: boolean;
  hasSuspectJoint: boolean;
  avgResistanceOhm: number;
  color: string;
  dashArray: string | undefined;
  x: number;
  y: number;
  radius: number;
}

export interface GraphEdgeLayout {
  id: string;
  netId: string;
  pin: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
  dashArray: string | undefined;
  isSuspect: boolean;
}

export interface NetlistGraphLayout {
  width: number;
  height: number;
  connectors: ConnectorBlockLayout[];
  nets: NetNodeLayout[];
  edges: GraphEdgeLayout[];
  pinToNetId: Record<number, string>;
}

/** High-contrast, color-blind friendly palette for dark engineering canvases. */
export const NET_PALETTE = [
  '#38BDF8', // Sky
  '#3DDC97', // Mint Green
  '#FBBF24', // Amber
  '#A78BFA', // Violet
  '#F472B6', // Pink
  '#FB923C', // Orange
  '#2DD4BF', // Teal
  '#60A5FA', // Blue
  '#E879F9', // Fuchsia
  '#4ADE80', // Green
];

export const MATCH_STATUS_STYLE: Record<
  MatchStatus,
  { color: string; strokeDasharray: string | undefined; label: string; badgeBg: string; badgeBorder: string }
> = {
  MATCHED: {
    color: '#3DDC97',
    strokeDasharray: undefined,
    label: 'Matched',
    badgeBg: 'rgba(61, 220, 151, 0.14)',
    badgeBorder: 'rgba(61, 220, 151, 0.45)',
  },
  MATCHED_WITH_EXTRAS: {
    color: '#FF8A3D',
    strokeDasharray: '8 4',
    label: 'Matched + Extras',
    badgeBg: 'rgba(255, 138, 61, 0.14)',
    badgeBorder: 'rgba(255, 138, 61, 0.45)',
  },
  EXTRA: {
    color: '#FF8A3D',
    strokeDasharray: '8 4',
    label: 'Extra',
    badgeBg: 'rgba(255, 138, 61, 0.14)',
    badgeBorder: 'rgba(255, 138, 61, 0.45)',
  },
  MISSING: {
    color: '#FF5470',
    strokeDasharray: '3 4',
    label: 'Missing',
    badgeBg: 'rgba(255, 84, 112, 0.14)',
    badgeBorder: 'rgba(255, 84, 112, 0.45)',
  },
};

/**
 * Derives NetInfo entries from HarnessSpec wires/splices when a scanned NetlistResult
 * is not yet available, ensuring the graph renders immediately on load.
 */
export function deriveNetsFromHarness(harness: HarnessSpec): NetInfo[] {
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    const p = parent.get(x);
    if (p === undefined || p === x) {
      parent.set(x, x);
      return x;
    }
    const root = find(p);
    parent.set(x, root);
    return root;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  const circuitNameByPin = new Map<number, string>();
  for (const w of harness.wires) {
    union(w.from_pin, w.to_pin);
    if (!circuitNameByPin.has(w.from_pin)) {
      circuitNameByPin.set(w.from_pin, w.circuit_name);
    }
  }
  for (const sp of harness.splices) {
    for (let i = 1; i < sp.length; i++) {
      union(sp[0], sp[i]);
    }
  }

  const groups = new Map<number, number[]>();
  for (const c of harness.connectors) {
    for (const p of c.pins) {
      if (!parent.has(p)) continue;
      const root = find(p);
      const list = groups.get(root) ?? [];
      list.push(p);
      groups.set(root, list);
    }
  }

  const nets: NetInfo[] = [];
  let idx = 1;
  for (const pins of groups.values()) {
    if (pins.length < 2) continue;
    const sorted = [...pins].sort((a, b) => a - b);
    const circuit = circuitNameByPin.get(sorted[0]) ?? `NET_${idx}`;
    nets.push({
      id: `N${idx}`,
      pins: sorted,
      is_splice: sorted.length >= 3,
      suspect_joints: [],
      circuit_name: circuit,
      avg_resistance_ohm: 0.08,
    });
    idx += 1;
  }
  return nets;
}

export function buildNetlistLayout(
  harness: HarnessSpec,
  netlist: NetlistResult | null,
): NetlistGraphLayout {
  const netsSource = netlist && netlist.nets.length > 0 ? netlist.nets : deriveNetsFromHarness(harness);

  const connectorX = 36;
  const connectorW = 210;
  const headerH = 32;
  const pinRowH = 26;
  const connectorGap = 20;
  let currentY = 32;

  const pinPosMap = new Map<number, PinPosition>();
  const connectors: ConnectorBlockLayout[] = [];

  for (const conn of harness.connectors) {
    const height = headerH + conn.pins.length * pinRowH + 8;
    const pins: PinPosition[] = conn.pins.map((pin, idx) => {
      const py = currentY + headerH + idx * pinRowH + pinRowH / 2;
      const label = harness.pin_labels[pin] ?? `${conn.id}.${idx + 1}`;
      const pos: PinPosition = {
        pin,
        label,
        connectorId: conn.id,
        x: connectorX,
        y: py,
        socketX: connectorX + connectorW,
        socketY: py,
      };
      pinPosMap.set(pin, pos);
      return pos;
    });

    connectors.push({
      id: conn.id,
      name: conn.name,
      x: connectorX,
      y: currentY,
      width: connectorW,
      height,
      pins,
    });
    currentY += height + connectorGap;
  }

  const totalConnHeight = Math.max(currentY + 16, 460);

  // Order nets by average pin Y to minimize edge crossings
  const netsWithAvgY = netsSource.map((net, i) => {
    const ys = net.pins
      .map((p) => pinPosMap.get(p)?.socketY)
      .filter((y): y is number => y !== undefined);
    const avgY = ys.length > 0 ? ys.reduce((a, b) => a + b, 0) / ys.length : 100 + i * 60;
    return { net, avgY, originalIdx: i };
  });
  netsWithAvgY.sort((a, b) => a.avgY - b.avgY);

  const netColumnX = 560;
  const spliceColumnX = 635;
  const netSpacing = Math.max(58, (totalConnHeight - 64) / Math.max(netsWithAvgY.length, 1));

  const nets: NetNodeLayout[] = [];
  const edges: GraphEdgeLayout[] = [];
  const pinToNetId: Record<number, string> = {};

  netsWithAvgY.forEach(({ net }, sortedIdx) => {
    const isSplice = net.is_splice || net.pins.length >= 3;
    const color = NET_PALETTE[sortedIdx % NET_PALETTE.length];
    const dashArray = isSplice ? undefined : undefined;
    const nx = isSplice ? spliceColumnX : netColumnX;
    const ny = 48 + sortedIdx * netSpacing + netSpacing / 2;

    nets.push({
      id: net.id,
      circuitName: net.circuit_name,
      pins: net.pins,
      isSplice,
      hasSuspectJoint: net.suspect_joints.length > 0,
      avgResistanceOhm: net.avg_resistance_ohm,
      color,
      dashArray,
      x: nx,
      y: ny,
      radius: isSplice ? 16 : 12,
    });

    for (const pin of net.pins) {
      pinToNetId[pin] = net.id;
      const pPos = pinPosMap.get(pin);
      if (!pPos) continue;
      const isSuspect = net.suspect_joints.some((pair) => pair.includes(pin));
      edges.push({
        id: `${net.id}-p${pin}`,
        netId: net.id,
        pin,
        fromX: pPos.socketX,
        fromY: pPos.socketY,
        toX: nx,
        toY: ny,
        color,
        dashArray: isSuspect ? '5 3' : undefined,
        isSuspect,
      });
    }
  });

  return {
    width: 860,
    height: Math.max(totalConnHeight, nets.length * netSpacing + 80),
    connectors,
    nets,
    edges,
    pinToNetId,
  };
}

export interface CompareSideLayout {
  connectors: ConnectorBlockLayout[];
  nets: NetNodeLayout[];
  edges: GraphEdgeLayout[];
  pinToNetId: Record<number, string>;
  height: number;
}

/**
 * Builds one side (left = Golden A, right = Competitor B) of the Compare diff view.
 * Left side places connectors at outer-left and nets at inner-left.
 * Right side places connectors at outer-right and nets at inner-right.
 */
export function buildCompareSideLayout(
  harness: HarnessSpec,
  netlist: NetlistResult | null,
  side: 'left' | 'right',
  canvasWidth: number,
): CompareSideLayout {
  const netsSource = netlist && netlist.nets.length > 0 ? netlist.nets : deriveNetsFromHarness(harness);

  const connectorW = 178;
  const outerMargin = 24;
  const connectorX = side === 'left' ? outerMargin : canvasWidth - outerMargin - connectorW;
  const socketSideX = side === 'left' ? connectorX + connectorW : connectorX;
  const netColumnX = side === 'left' ? outerMargin + connectorW + 145 : canvasWidth - outerMargin - connectorW - 145;

  const headerH = 28;
  const pinRowH = 24;
  const connectorGap = 16;
  let currentY = 28;

  const pinPosMap = new Map<number, PinPosition>();
  const connectors: ConnectorBlockLayout[] = [];

  for (const conn of harness.connectors) {
    const height = headerH + conn.pins.length * pinRowH + 8;
    const pins: PinPosition[] = conn.pins.map((pin, idx) => {
      const py = currentY + headerH + idx * pinRowH + pinRowH / 2;
      const label = harness.pin_labels[pin] ?? `${conn.id}.${idx + 1}`;
      const pos: PinPosition = {
        pin,
        label,
        connectorId: conn.id,
        x: connectorX,
        y: py,
        socketX: socketSideX,
        socketY: py,
      };
      pinPosMap.set(pin, pos);
      return pos;
    });

    connectors.push({
      id: conn.id,
      name: conn.name,
      x: connectorX,
      y: currentY,
      width: connectorW,
      height,
      pins,
    });
    currentY += height + connectorGap;
  }

  const totalConnHeight = Math.max(currentY + 16, 460);

  const netsWithAvgY = netsSource.map((net, i) => {
    const ys = net.pins
      .map((p) => pinPosMap.get(p)?.socketY)
      .filter((y): y is number => y !== undefined);
    const avgY = ys.length > 0 ? ys.reduce((a, b) => a + b, 0) / ys.length : 80 + i * 56;
    return { net, avgY };
  });
  netsWithAvgY.sort((a, b) => a.avgY - b.avgY);

  const netSpacing = Math.max(56, (totalConnHeight - 56) / Math.max(netsWithAvgY.length, 1));
  const nets: NetNodeLayout[] = [];
  const edges: GraphEdgeLayout[] = [];
  const pinToNetId: Record<number, string> = {};

  netsWithAvgY.forEach(({ net }, idx) => {
    const isSplice = net.is_splice || net.pins.length >= 3;
    const color = NET_PALETTE[idx % NET_PALETTE.length];
    const ny = 40 + idx * netSpacing + netSpacing / 2;

    nets.push({
      id: net.id,
      circuitName: net.circuit_name,
      pins: net.pins,
      isSplice,
      hasSuspectJoint: net.suspect_joints.length > 0,
      avgResistanceOhm: net.avg_resistance_ohm,
      color,
      dashArray: undefined,
      x: netColumnX,
      y: ny,
      radius: isSplice ? 14 : 10,
    });

    for (const pin of net.pins) {
      pinToNetId[pin] = net.id;
      const pPos = pinPosMap.get(pin);
      if (!pPos) continue;
      edges.push({
        id: `${side}-${net.id}-p${pin}`,
        netId: net.id,
        pin,
        fromX: pPos.socketX,
        fromY: pPos.socketY,
        toX: netColumnX,
        toY: ny,
        color,
        dashArray: undefined,
        isSuspect: net.suspect_joints.some((pair) => pair.includes(pin)),
      });
    }
  });

  return {
    connectors,
    nets,
    edges,
    pinToNetId,
    height: Math.max(totalConnHeight, nets.length * netSpacing + 64),
  };
}
