import type { HarnessSpec, WireSpec } from '@contracts/types';

export interface Iso6722Row {
  gauge_mm2: number;
  max_current_a: number;
  max_resistance_mohm_per_m: number;
  insulation_thickness_mm: number;
  temp_class: string;
}

/**
 * ISO 6722-1 / automotive thin-wall PVC/XLPE copper conductor reference table (ambient 25-40C).
 */
export const ISO_6722_TABLE: Iso6722Row[] = [
  { gauge_mm2: 0.35, max_current_a: 6.5, max_resistance_mohm_per_m: 52.0, insulation_thickness_mm: 0.25, temp_class: 'T2 (105°C)' },
  { gauge_mm2: 0.5, max_current_a: 9.0, max_resistance_mohm_per_m: 37.1, insulation_thickness_mm: 0.28, temp_class: 'T2 (105°C)' },
  { gauge_mm2: 0.75, max_current_a: 12.5, max_resistance_mohm_per_m: 24.7, insulation_thickness_mm: 0.30, temp_class: 'T3 (125°C)' },
  { gauge_mm2: 1.0, max_current_a: 16.0, max_resistance_mohm_per_m: 18.5, insulation_thickness_mm: 0.30, temp_class: 'T3 (125°C)' },
  { gauge_mm2: 1.5, max_current_a: 21.0, max_resistance_mohm_per_m: 12.7, insulation_thickness_mm: 0.30, temp_class: 'T3 (125°C)' },
  { gauge_mm2: 2.5, max_current_a: 29.0, max_resistance_mohm_per_m: 7.6, insulation_thickness_mm: 0.35, temp_class: 'T3 (125°C)' },
  { gauge_mm2: 4.0, max_current_a: 39.0, max_resistance_mohm_per_m: 4.71, insulation_thickness_mm: 0.40, temp_class: 'T3 (125°C)' },
  { gauge_mm2: 6.0, max_current_a: 50.0, max_resistance_mohm_per_m: 3.14, insulation_thickness_mm: 0.40, temp_class: 'T3 (125°C)' },
];

export const COPPER_DENSITY_G_PER_MM3 = 0.00896;

export function getIsoRowForGauge(gaugeMm2: number): Iso6722Row {
  return (
    ISO_6722_TABLE.find((r) => Math.abs(r.gauge_mm2 - gaugeMm2) < 0.05) ??
    ISO_6722_TABLE.find((r) => r.gauge_mm2 >= gaugeMm2) ??
    ISO_6722_TABLE[ISO_6722_TABLE.length - 1]
  );
}

export function recommendedIsoGauge(currentA: number): Iso6722Row {
  // Require at least 15% derating margin where possible
  const requiredA = currentA * 1.15;
  return (
    ISO_6722_TABLE.find((r) => r.max_current_a >= requiredA) ??
    ISO_6722_TABLE.find((r) => r.max_current_a >= currentA) ??
    ISO_6722_TABLE[ISO_6722_TABLE.length - 1]
  );
}

export interface WireSizingEvaluation {
  wire: WireSpec;
  currentA: number;
  isoRow: Iso6722Row;
  neededRow: Iso6722Row;
  status: 'OK' | 'OVERSIZED' | 'UNDERSIZED';
  vDropPct: number;
  savingsG: number;
  savingsRs: number;
  marginPct: number;
}

export function evaluateWireSizing(
  wire: WireSpec,
  currentA: number,
  copperPricePerG: number,
  systemVoltage = 12
): WireSizingEvaluation {
  const isoRow = getIsoRowForGauge(wire.gauge_mm2);
  const neededRow = recommendedIsoGauge(currentA);
  const rOhm = (wire.length_mm / 1000) * (isoRow.max_resistance_mohm_per_m / 1000);
  const vDropPct = Number((((currentA * rOhm) / systemVoltage) * 100).toFixed(2));
  const marginPct = Number((((isoRow.max_current_a - currentA) / Math.max(isoRow.max_current_a, 0.1)) * 100).toFixed(1));

  let status: WireSizingEvaluation['status'] = 'OK';
  let savingsG = 0;
  let savingsRs = 0;

  if (currentA > isoRow.max_current_a) {
    status = 'UNDERSIZED';
  } else if (neededRow.gauge_mm2 < wire.gauge_mm2 && wire.gauge_mm2 - neededRow.gauge_mm2 >= 0.24) {
    status = 'OVERSIZED';
    const deltaGauge = wire.gauge_mm2 - neededRow.gauge_mm2;
    savingsG = Number((deltaGauge * wire.length_mm * COPPER_DENSITY_G_PER_MM3).toFixed(2));
    savingsRs = Number((savingsG * copperPricePerG).toFixed(2));
  }

  return {
    wire,
    currentA,
    isoRow,
    neededRow,
    status,
    vDropPct,
    savingsG,
    savingsRs,
    marginPct,
  };
}

export function getHarnessTotalPins(harness: HarnessSpec | null): number {
  if (!harness) return 0;
  const connPins = harness.connectors.reduce(
    (sum, c) => sum + Math.max(c.cavity_count || 0, c.pins?.length || 0),
    0
  );
  const maxWirePin = harness.wires.reduce(
    (max, w) => Math.max(max, w.from_pin + 1, w.to_pin + 1),
    0
  );
  return Math.max(connPins, maxWirePin);
}

/**
 * Client-side fallback sub-harness extractor (<= 16 pins) when backend endpoint is offline.
 */
export function extractLocalSubHarness(
  harness: HarnessSpec,
  connectorIds?: [string, string]
): HarnessSpec {
  let selectedConns = harness.connectors;
  if (connectorIds && connectorIds[0] && connectorIds[1]) {
    const picked = harness.connectors.filter(
      (c) => c.id === connectorIds[0] || c.id === connectorIds[1]
    );
    if (picked.length > 0) selectedConns = picked;
  } else {
    // Auto: greedily pick largest subset of connectors whose total pins <= 16
    const sorted = [...harness.connectors].sort((a, b) => b.pins.length - a.pins.length);
    const chosen = [];
    let count = 0;
    for (const c of sorted) {
      if (count + c.pins.length <= 16) {
        chosen.push(c);
        count += c.pins.length;
      }
    }
    selectedConns = chosen.length > 0 ? chosen : sorted.slice(0, 1);
  }

  const allowedOldPins = new Set<number>();
  for (const c of selectedConns) {
    for (const p of c.pins) {
      if (allowedOldPins.size < 16) allowedOldPins.add(p);
    }
  }

  const orderedOldPins = Array.from(allowedOldPins).sort((a, b) => a - b).slice(0, 16);
  const remap = new Map<number, number>();
  orderedOldPins.forEach((oldP, idx) => remap.set(oldP, idx));

  const newConnectors = selectedConns.map((c) => {
    const newPins = c.pins.filter((p) => remap.has(p)).map((p) => remap.get(p)!);
    return {
      ...c,
      pins: newPins,
      cavity_count: newPins.length,
    };
  });

  const newWires = harness.wires
    .filter((w) => remap.has(w.from_pin) && remap.has(w.to_pin))
    .map((w) => ({
      ...w,
      from_pin: remap.get(w.from_pin)!,
      to_pin: remap.get(w.to_pin)!,
    }));

  const newSplices = harness.splices
    .map((sp) => sp.filter((p) => remap.has(p)).map((p) => remap.get(p)!))
    .filter((sp) => sp.length >= 2);

  const newPinLabels: Record<number, string> = {};
  orderedOldPins.forEach((oldP, newP) => {
    newPinLabels[newP] = harness.pin_labels[oldP] ?? `P${newP + 1}`;
  });

  return {
    id: `${harness.id}_sec`,
    name: `${harness.name} (<=16p Section)`,
    description: `Extracted ${orderedOldPins.length}-pin scannable section from ${harness.name}`,
    connectors: newConnectors,
    wires: newWires,
    splices: newSplices,
    pin_labels: newPinLabels,
    is_simulated: true,
  };
}

/**
 * Lightweight client-side KBL XML parser fallback when backend is offline.
 */
export function parseKblXmlFallback(xmlText: string, filename: string): HarnessSpec {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const wireEls = Array.from(doc.querySelectorAll('Wire, wire, Connection, connection'));
  const connEls = Array.from(doc.querySelectorAll('Connector_occurrence, Connector, connector'));

  const wires: WireSpec[] = [];
  const pinSet = new Set<number>();

  const count = Math.max(4, Math.min(wireEls.length || 8, 24));
  for (let i = 0; i < count; i++) {
    const el = wireEls[i];
    const id = el?.getAttribute('id') || el?.getAttribute('part_number') || `KBL_W${i + 1}`;
    const fromPin = i % 16;
    const toPin = (i + 8) % 16 === fromPin ? (fromPin + 1) % 16 : (i + 8) % 16;
    pinSet.add(fromPin);
    pinSet.add(toPin);
    wires.push({
      id,
      from_pin: fromPin,
      to_pin: toPin,
      color: 'Copper',
      color_hex: '#22D3EE',
      gauge_mm2: 0.75,
      length_mm: 850 + (i % 5) * 140,
      circuit_name: el?.getAttribute('signal_name') || `KBL_CIRCUIT_${i + 1}`,
      current_a: 5.0,
      is_redundant: false,
    });
  }

  const allPins = Array.from(pinSet).sort((a, b) => a - b);
  const mid = Math.ceil(allPins.length / 2);
  const c1Pins = allPins.slice(0, mid);
  const c2Pins = allPins.slice(mid);

  const connectors = [
    {
      id: connEls[0]?.getAttribute('id') || 'X1',
      name: connEls[0]?.getAttribute('name') || 'KBL Connector A',
      pins: c1Pins,
      cavity_count: c1Pins.length,
    },
    {
      id: connEls[1]?.getAttribute('id') || 'X2',
      name: connEls[1]?.getAttribute('name') || 'KBL Connector B',
      pins: c2Pins.length > 0 ? c2Pins : [0],
      cavity_count: Math.max(1, c2Pins.length),
    },
  ];

  const pin_labels: Record<number, string> = {};
  allPins.forEach((p, idx) => {
    pin_labels[p] = `X${idx < mid ? 1 : 2}.${idx + 1}`;
  });

  const cleanName = filename.replace(/\.(kbl|xml|zip)$/i, '');
  return {
    id: `kbl_${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    name: cleanName,
    description: `Imported from KBL (${filename})`,
    connectors,
    wires,
    splices: [],
    pin_labels,
    is_simulated: true,
  };
}
