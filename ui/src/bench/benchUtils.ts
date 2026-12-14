import type {
  ConnectorSpec,
  FaultConfig,
  HarnessSpec,
  NetlistResult,
  WireSpec,
} from '@contracts/types';

export type SabotageTool = 'NONE' | 'OPEN' | 'SHORT' | 'SWAP' | 'EXTRA_SPLICE';
export type ScanSpeed = '0.5x' | '1x' | '5x' | '10x' | 'instant';

export function pairKey(i: number, j: number): string {
  return `${Math.min(i, j)}-${Math.max(i, j)}`;
}

export interface Point2D {
  x: number;
  y: number;
}

export function normalizeHarnesses(
  harnesses: HarnessSpec[] | Record<string, HarnessSpec> | undefined | null
): HarnessSpec[] {
  if (!harnesses) return [];
  return Array.isArray(harnesses) ? harnesses : Object.values(harnesses);
}

/**
 * Resolves the effective pin after applying any SWAP faults in faultConfig.
 */
export function resolveSwappedPin(pin: number, faultConfig?: FaultConfig): number {
  if (!faultConfig?.swap_pin_pairs?.length) return pin;
  let current = pin;
  for (const pair of faultConfig.swap_pin_pairs) {
    if (pair.length < 2) continue;
    if (pair[0] === current) current = pair[1];
    else if (pair[1] === current) current = pair[0];
  }
  return current;
}

/**
 * Formats a 0-indexed pin (0..15) as a 1-indexed test port label (P1..P16).
 */
export function formatPortLabel(pin: number): string {
  return `P${pin + 1}`;
}

/**
 * Returns the cavity label (e.g. "C1.5") for a 0-indexed pin.
 */
export function getCavityLabel(pin: number, harness: HarnessSpec | null): string {
  if (harness?.pin_labels && harness.pin_labels[pin]) {
    return harness.pin_labels[pin];
  }
  if (harness?.connectors) {
    for (const conn of harness.connectors) {
      const idx = conn.pins.indexOf(pin);
      if (idx !== -1) {
        return `${conn.id}.${idx + 1}`;
      }
    }
  }
  return formatPortLabel(pin);
}

/**
 * Formats the unified pin-identity HUD string, e.g. "P4 ↔ C1.5".
 */
export function formatPinIdentity(
  portPin: number,
  harness: HarnessSpec | null,
  faultConfig?: FaultConfig
): string {
  const effectivePin = resolveSwappedPin(portPin, faultConfig);
  const cavity = getCavityLabel(effectivePin, harness);
  return `${formatPortLabel(portPin)} ↔ ${cavity}`;
}

/**
 * Returns the Net ID for a given pin, preferring scanned netlist data and
 * falling back to the harness wire circuit name before a scan has run.
 */
export function getNetIdForPin(
  pin: number,
  netlist: NetlistResult | null,
  harness: HarnessSpec | null
): string | null {
  if (netlist?.nets) {
    const found = netlist.nets.find((n) => n.pins.includes(pin));
    if (found) return found.id;
  }
  if (harness?.wires) {
    const wire = harness.wires.find((w) => w.from_pin === pin || w.to_pin === pin);
    if (wire) return wire.circuit_name;
  }
  return null;
}

/**
 * Returns the Net ID associated with a wire, matching against scanned netlist
 * or falling back to circuit_name.
 */
export function getNetIdForWire(
  wire: WireSpec,
  netlist: NetlistResult | null
): string {
  if (netlist?.nets) {
    const found = netlist.nets.find(
      (n) => n.pins.includes(wire.from_pin) || n.pins.includes(wire.to_pin)
    );
    if (found) return found.id;
  }
  return wire.circuit_name;
}

/**
 * Checks whether a wire is marked OPEN in faultConfig.
 */
export function isWireOpen(wireId: string, faultConfig?: FaultConfig): boolean {
  return Boolean(faultConfig?.open_wire_ids?.includes(wireId));
}

/**
 * Returns the total number of active injected faults.
 */
export function countActiveFaults(faultConfig?: FaultConfig): number {
  if (!faultConfig) return 0;
  return (
    (faultConfig.open_wire_ids?.length ?? 0) +
    (faultConfig.short_pin_pairs?.length ?? 0) +
    (faultConfig.swap_pin_pairs?.length ?? 0) +
    (faultConfig.extra_splice_pins?.length ?? 0)
  );
}

/**
 * Formats resistance in Ohms for instrument readouts.
 */
export function formatResistance(ohm: number, connected: boolean): string {
  if (!connected || ohm >= 9999 || !Number.isFinite(ohm)) return '∞ OL';
  if (ohm < 10) return `${ohm.toFixed(2)} Ω`;
  if (ohm < 100) return `${ohm.toFixed(1)} Ω`;
  return `${Math.round(ohm)} Ω`;
}

/**
 * Simplifies consecutive duplicate/collinear points and builds an orthogonal
 * SVG path string with rounded corners of the given radius.
 */
export function buildRoundedOrthoPath(points: Point2D[], radius = 12): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  const deduped: Point2D[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = deduped[deduped.length - 1];
    const curr = points[i];
    if (Math.abs(curr.x - prev.x) > 0.5 || Math.abs(curr.y - prev.y) > 0.5) {
      deduped.push(curr);
    }
  }

  const clean: Point2D[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const a = clean[clean.length - 1];
    const b = deduped[i];
    const c = deduped[i + 1];
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!sameX && !sameY) {
      clean.push(b);
    }
  }
  if (deduped.length > 1) {
    clean.push(deduped[deduped.length - 1]);
  }

  if (clean.length < 2) return `M ${clean[0].x} ${clean[0].y}`;
  if (clean.length === 2) {
    return `M ${clean[0].x} ${clean[0].y} L ${clean[1].x} ${clean[1].y}`;
  }

  const parts: string[] = [`M ${clean[0].x} ${clean[0].y}`];
  for (let i = 1; i < clean.length - 1; i++) {
    const prev = clean[i - 1];
    const curr = clean[i];
    const next = clean[i + 1];

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);

    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);

    const r = Math.min(radius, len1 / 2, len2 / 2);
    if (r < 0.5) {
      parts.push(`L ${curr.x} ${curr.y}`);
      continue;
    }

    const enterX = curr.x - (dx1 / len1) * r;
    const enterY = curr.y - (dy1 / len1) * r;
    const exitX = curr.x + (dx2 / len2) * r;
    const exitY = curr.y + (dy2 / len2) * r;

    parts.push(`L ${enterX.toFixed(1)} ${enterY.toFixed(1)}`);
    parts.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${exitX.toFixed(1)} ${exitY.toFixed(1)}`);
  }

  const last = clean[clean.length - 1];
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(' ');
}

/**
 * Finds the connector ID that owns a given 0-indexed pin.
 */
export function getConnectorIdForPin(
  pin: number,
  connectors: ConnectorSpec[]
): string | null {
  for (const c of connectors) {
    if (c.pins.includes(pin)) return c.id;
  }
  return null;
}
