import type {
  BenchmarkSettings,
  ConnectorSpec,
  HarnessSpec,
  WireSpec,
} from '@contracts/types';
import { computeLocalBenchmark, DEFAULT_SETTINGS } from './fixtures';

export type LibraryTier = 1 | 2 | 3 | 4 | 5;

export interface LibraryItem {
  id: string;
  name: string;
  car: string;
  tier: LibraryTier;
  tier_label: string;
  source: 'builtin' | 'imported';
  is_synthetic: boolean;
  copper_mass_g: number;
  total_cost_rs: number;
  splices_count: number;
  wires_count: number;
  pins_count: number;
  complexity_score: number;
}

export const SYNTHETIC_NOTICE = 'Synthetic data, illustrative only, not OEM data';

export const LIBRARY_CARS = [
  'Maruti Swift',
  'Hyundai Creta',
  'Tata Nexon',
  'Mahindra Thar',
  'Toyota Innova',
] as const;

export const TIER_META: Record<
  LibraryTier,
  {
    tier: LibraryTier;
    label: string;
    shortLabel: string;
    color: string;
    bg: string;
    border: string;
    shape: 'triangle' | 'diamond' | 'circle' | 'hexagon' | 'shield';
  }
> = {
  1: {
    tier: 1,
    label: 'T1 Worse',
    shortLabel: 'Worse',
    color: '#FF5470',
    bg: 'rgba(255, 84, 112, 0.14)',
    border: 'rgba(255, 84, 112, 0.45)',
    shape: 'triangle',
  },
  2: {
    tier: 2,
    label: 'T2 Poor',
    shortLabel: 'Poor',
    color: '#FF8A3D',
    bg: 'rgba(255, 138, 61, 0.14)',
    border: 'rgba(255, 138, 61, 0.45)',
    shape: 'diamond',
  },
  3: {
    tier: 3,
    label: 'T3 Standard',
    shortLabel: 'Standard',
    color: '#FFB020',
    bg: 'rgba(255, 176, 32, 0.14)',
    border: 'rgba(255, 176, 32, 0.45)',
    shape: 'circle',
  },
  4: {
    tier: 4,
    label: 'T4 Good',
    shortLabel: 'Good',
    color: '#22D3EE',
    bg: 'rgba(34, 211, 238, 0.14)',
    border: 'rgba(34, 211, 238, 0.45)',
    shape: 'hexagon',
  },
  5: {
    tier: 5,
    label: 'T5 Best',
    shortLabel: 'Best',
    color: '#3DDC97',
    bg: 'rgba(61, 220, 151, 0.14)',
    border: 'rgba(61, 220, 151, 0.45)',
    shape: 'shield',
  },
};

interface CarProfile {
  slug: string;
  car: string;
  baseLengthMm: number;
  baseGaugeScale: number;
  circuits: Array<{
    name: string;
    from: number;
    to: number;
    color: string;
    hex: string;
    gauge: number;
    current: number;
  }>;
  extraDenseCircuits: Array<{
    name: string;
    from: number;
    to: number;
    color: string;
    hex: string;
    gauge: number;
    current: number;
  }>;
}

const CAR_PROFILES: CarProfile[] = [
  {
    slug: 'swift',
    car: 'Maruti Swift',
    baseLengthMm: 820,
    baseGaugeScale: 1.0,
    circuits: [
      { name: 'IGN_12V', from: 0, to: 8, color: 'Red', hex: '#EF4444', gauge: 1.0, current: 8.5 },
      { name: 'GND_CHAS', from: 1, to: 9, color: 'Black', hex: '#64748B', gauge: 1.0, current: 9.0 },
      { name: 'CAN_H', from: 2, to: 10, color: 'Yellow', hex: '#FACC15', gauge: 0.35, current: 0.5 },
      { name: 'CAN_L', from: 3, to: 11, color: 'Green', hex: '#22C55E', gauge: 0.35, current: 0.5 },
      { name: 'HEAD_LO', from: 4, to: 12, color: 'Blue', hex: '#3B82F6', gauge: 0.75, current: 4.5 },
      { name: 'WIPER_SW', from: 5, to: 13, color: 'White', hex: '#E2E8F0', gauge: 0.5, current: 2.5 },
      { name: 'HORN_SIG', from: 6, to: 14, color: 'Orange', hex: '#F97316', gauge: 0.5, current: 3.0 },
      { name: 'FUEL_PMP', from: 7, to: 15, color: 'Violet', hex: '#A855F7', gauge: 0.75, current: 5.0 },
    ],
    extraDenseCircuits: [
      { name: 'ABS_FL', from: 0, to: 1, color: 'Brown', hex: '#A16207', gauge: 0.5, current: 1.2 },
      { name: 'ABS_FR', from: 2, to: 3, color: 'Cyan', hex: '#06B6D4', gauge: 0.5, current: 1.2 },
      { name: 'AIRBAG_D', from: 4, to: 5, color: 'Pink', hex: '#EC4899', gauge: 0.5, current: 0.8 },
      { name: 'OBD_K', from: 6, to: 7, color: 'Teal', hex: '#14B8A6', gauge: 0.35, current: 0.4 },
    ],
  },
  {
    slug: 'creta',
    car: 'Hyundai Creta',
    baseLengthMm: 980,
    baseGaugeScale: 1.08,
    circuits: [
      { name: 'BAT_12V', from: 0, to: 8, color: 'Red', hex: '#EF4444', gauge: 1.25, current: 10.0 },
      { name: 'GND_MAIN', from: 1, to: 9, color: 'Black', hex: '#64748B', gauge: 1.25, current: 10.0 },
      { name: 'CAN_FD_H', from: 2, to: 10, color: 'Yellow', hex: '#FACC15', gauge: 0.35, current: 0.5 },
      { name: 'CAN_FD_L', from: 3, to: 11, color: 'Green', hex: '#22C55E', gauge: 0.35, current: 0.5 },
      { name: 'LED_DRL', from: 4, to: 12, color: 'Blue', hex: '#3B82F6', gauge: 0.75, current: 3.5 },
      { name: 'SUNROOF', from: 5, to: 13, color: 'White', hex: '#E2E8F0', gauge: 0.75, current: 4.5 },
      { name: 'CLUSTER', from: 6, to: 14, color: 'Orange', hex: '#F97316', gauge: 0.5, current: 2.0 },
      { name: 'HVAC_BLW', from: 7, to: 15, color: 'Violet', hex: '#A855F7', gauge: 1.0, current: 7.5 },
    ],
    extraDenseCircuits: [
      { name: 'ADAS_RAD', from: 0, to: 2, color: 'Cyan', hex: '#06B6D4', gauge: 0.5, current: 1.5 },
      { name: 'TPMS_RX', from: 3, to: 5, color: 'Pink', hex: '#EC4899', gauge: 0.35, current: 0.5 },
      { name: 'SEAT_VENT', from: 6, to: 4, color: 'Brown', hex: '#A16207', gauge: 0.75, current: 3.0 },
      { name: 'AMP_REM', from: 1, to: 7, color: 'Teal', hex: '#14B8A6', gauge: 0.5, current: 1.0 },
    ],
  },
  {
    slug: 'nexon',
    car: 'Tata Nexon',
    baseLengthMm: 940,
    baseGaugeScale: 1.05,
    circuits: [
      { name: 'HV_ILOCK', from: 0, to: 8, color: 'Orange', hex: '#F97316', gauge: 1.0, current: 6.0 },
      { name: 'GND_EV', from: 1, to: 9, color: 'Black', hex: '#64748B', gauge: 1.0, current: 8.0 },
      { name: 'BMS_CANH', from: 2, to: 10, color: 'Yellow', hex: '#FACC15', gauge: 0.35, current: 0.5 },
      { name: 'BMS_CANL', from: 3, to: 11, color: 'Green', hex: '#22C55E', gauge: 0.35, current: 0.5 },
      { name: 'REGEN_SW', from: 4, to: 12, color: 'Blue', hex: '#3B82F6', gauge: 0.5, current: 1.5 },
      { name: 'CHRG_LCK', from: 5, to: 13, color: 'White', hex: '#E2E8F0', gauge: 0.75, current: 3.5 },
      { name: 'THERM_VL', from: 6, to: 14, color: 'Red', hex: '#EF4444', gauge: 0.75, current: 4.0 },
      { name: 'EPB_ACT', from: 7, to: 15, color: 'Violet', hex: '#A855F7', gauge: 1.0, current: 6.5 },
    ],
    extraDenseCircuits: [
      { name: 'COOL_PMP', from: 0, to: 4, color: 'Cyan', hex: '#06B6D4', gauge: 0.75, current: 3.2 },
      { name: 'OBC_WAKE', from: 1, to: 5, color: 'Pink', hex: '#EC4899', gauge: 0.35, current: 0.5 },
      { name: 'DC_CONT', from: 2, to: 6, color: 'Brown', hex: '#A16207', gauge: 0.75, current: 2.5 },
      { name: 'PED_SNS', from: 3, to: 7, color: 'Teal', hex: '#14B8A6', gauge: 0.35, current: 0.4 },
    ],
  },
  {
    slug: 'thar',
    car: 'Mahindra Thar',
    baseLengthMm: 1060,
    baseGaugeScale: 1.15,
    circuits: [
      { name: 'WINCH_CTL', from: 0, to: 8, color: 'Red', hex: '#EF4444', gauge: 1.25, current: 9.5 },
      { name: 'GND_FRM', from: 1, to: 9, color: 'Black', hex: '#64748B', gauge: 1.25, current: 10.0 },
      { name: '4X4_CANH', from: 2, to: 10, color: 'Yellow', hex: '#FACC15', gauge: 0.5, current: 0.6 },
      { name: '4X4_CANL', from: 3, to: 11, color: 'Green', hex: '#22C55E', gauge: 0.5, current: 0.6 },
      { name: 'DIFF_LCK', from: 4, to: 12, color: 'Blue', hex: '#3B82F6', gauge: 1.0, current: 6.0 },
      { name: 'FOG_AUX', from: 5, to: 13, color: 'White', hex: '#E2E8F0', gauge: 0.75, current: 4.5 },
      { name: 'HILL_DSC', from: 6, to: 14, color: 'Orange', hex: '#F97316', gauge: 0.5, current: 2.0 },
      { name: 'TRN_CASE', from: 7, to: 15, color: 'Violet', hex: '#A855F7', gauge: 0.75, current: 4.0 },
    ],
    extraDenseCircuits: [
      { name: 'WADE_SNS', from: 0, to: 3, color: 'Cyan', hex: '#06B6D4', gauge: 0.5, current: 0.8 },
      { name: 'ROLL_IMU', from: 1, to: 4, color: 'Pink', hex: '#EC4899', gauge: 0.35, current: 0.5 },
      { name: 'AUX_SW1', from: 2, to: 5, color: 'Brown', hex: '#A16207', gauge: 0.75, current: 3.0 },
      { name: 'TRAIL_LT', from: 6, to: 7, color: 'Teal', hex: '#14B8A6', gauge: 0.75, current: 3.5 },
    ],
  },
  {
    slug: 'innova',
    car: 'Toyota Innova',
    baseLengthMm: 1120,
    baseGaugeScale: 1.12,
    circuits: [
      { name: 'HYB_IG2', from: 0, to: 8, color: 'Red', hex: '#EF4444', gauge: 1.0, current: 8.0 },
      { name: 'GND_BODY', from: 1, to: 9, color: 'Black', hex: '#64748B', gauge: 1.25, current: 9.5 },
      { name: 'LIN_REAR', from: 2, to: 10, color: 'Yellow', hex: '#FACC15', gauge: 0.35, current: 0.4 },
      { name: 'CAN_GATE', from: 3, to: 11, color: 'Green', hex: '#22C55E', gauge: 0.35, current: 0.5 },
      { name: 'TAIL_PWR', from: 4, to: 12, color: 'Blue', hex: '#3B82F6', gauge: 1.0, current: 6.5 },
      { name: 'REAR_AC', from: 5, to: 13, color: 'White', hex: '#E2E8F0', gauge: 1.0, current: 7.0 },
      { name: 'OTT_SEAT', from: 6, to: 14, color: 'Orange', hex: '#F97316', gauge: 0.75, current: 4.0 },
      { name: 'TSS_CAM', from: 7, to: 15, color: 'Violet', hex: '#A855F7', gauge: 0.5, current: 2.0 },
    ],
    extraDenseCircuits: [
      { name: 'SLIDE_DR', from: 0, to: 6, color: 'Cyan', hex: '#06B6D4', gauge: 0.75, current: 4.5 },
      { name: 'BSM_L', from: 1, to: 7, color: 'Pink', hex: '#EC4899', gauge: 0.35, current: 0.6 },
      { name: 'BSM_R', from: 2, to: 4, color: 'Brown', hex: '#A16207', gauge: 0.35, current: 0.6 },
      { name: 'AMB_LED', from: 3, to: 5, color: 'Teal', hex: '#14B8A6', gauge: 0.35, current: 0.8 },
    ],
  },
];

// Tier multipliers: T1 Worse -> T5 Best (same electrical function, progressively optimized)
const TIER_FACTORS: Record<
  LibraryTier,
  {
    lengthMult: number;
    gaugeMult: number;
    extraSplices: number;
    redundantWires: number;
  }
> = {
  1: { lengthMult: 1.38, gaugeMult: 1.32, extraSplices: 4, redundantWires: 7 },
  2: { lengthMult: 1.24, gaugeMult: 1.18, extraSplices: 3, redundantWires: 5 },
  3: { lengthMult: 1.12, gaugeMult: 1.05, extraSplices: 2, redundantWires: 3 },
  4: { lengthMult: 1.02, gaugeMult: 0.96, extraSplices: 1, redundantWires: 1 },
  5: { lengthMult: 0.92, gaugeMult: 0.88, extraSplices: 0, redundantWires: 0 },
};

function buildSyntheticHarnessSpec(profile: CarProfile, tier: LibraryTier): HarnessSpec {
  const factor = TIER_FACTORS[tier];
  const tierMeta = TIER_META[tier];
  const id = `lib_${profile.slug}_t${tier}`;

  const connectors: ConnectorSpec[] = [
    { id: 'J1', name: 'ECU Bulkhead (A)', pins: [0, 1, 2, 3, 4, 5, 6, 7], cavity_count: 8 },
    { id: 'J2', name: 'Body Loom (B)', pins: [8, 9, 10, 11, 12, 13, 14, 15], cavity_count: 8 },
  ];

  const pin_labels: Record<number, string> = {};
  const wires: WireSpec[] = [];

  profile.circuits.forEach((c, idx) => {
    pin_labels[c.from] = `${c.name}_A`;
    pin_labels[c.to] = `${c.name}_B`;
    wires.push({
      id: `W${idx + 1}`,
      from_pin: c.from,
      to_pin: c.to,
      color: c.color,
      color_hex: c.hex,
      gauge_mm2: Number((c.gauge * profile.baseGaugeScale * factor.gaugeMult).toFixed(2)),
      length_mm: Math.round(profile.baseLengthMm * factor.lengthMult + idx * 35),
      circuit_name: c.name,
      current_a: c.current,
      is_redundant: false,
    });
  });

  // Add extra dense/redundant wires for lower tiers so T1/T2 (>14 wires) trigger Bundle view recommendation
  const extraCount = factor.redundantWires;
  for (let k = 0; k < extraCount; k++) {
    const base = profile.extraDenseCircuits[k % profile.extraDenseCircuits.length];
    const isRedundant = k >= profile.extraDenseCircuits.length;
    const refCircuit = isRedundant ? profile.circuits[k % profile.circuits.length] : base;
    wires.push({
      id: `W${wires.length + 1}`,
      from_pin: refCircuit.from,
      to_pin: refCircuit.to,
      color: refCircuit.color,
      color_hex: refCircuit.hex,
      gauge_mm2: Number((refCircuit.gauge * profile.baseGaugeScale * factor.gaugeMult).toFixed(2)),
      length_mm: Math.round(profile.baseLengthMm * factor.lengthMult * 0.85 + k * 25),
      circuit_name: isRedundant ? `${refCircuit.name}_DUP` : refCircuit.name,
      current_a: refCircuit.current,
      is_redundant: isRedundant,
    });
  }

  const splices: number[][] = [];
  for (let s = 0; s < factor.extraSplices; s++) {
    const p = s % 6;
    splices.push([p, p + 8, (p + 1) % 8]);
  }

  return {
    id,
    name: `${profile.car} · ${tierMeta.label}`,
    description: `${SYNTHETIC_NOTICE} — ${profile.car} ${tierMeta.shortLabel} build (${wires.length} wires, ${splices.length} splices)`,
    connectors,
    wires,
    splices,
    pin_labels,
    is_simulated: true,
  };
}

export function buildLibraryItemFromSpec(
  spec: HarnessSpec,
  meta: {
    car: string;
    tier: LibraryTier;
    source: 'builtin' | 'imported';
  },
  settings: BenchmarkSettings = DEFAULT_SETTINGS
): LibraryItem {
  const bench = computeLocalBenchmark(spec, settings);
  const pins = new Set<number>();
  spec.connectors.forEach((c) => c.pins.forEach((p) => pins.add(p)));
  spec.wires.forEach((w) => {
    pins.add(w.from_pin);
    pins.add(w.to_pin);
  });

  return {
    id: spec.id,
    name: spec.name,
    car: meta.car,
    tier: meta.tier,
    tier_label: TIER_META[meta.tier].label,
    source: meta.source,
    is_synthetic: true,
    copper_mass_g: bench.copper_mass_g,
    total_cost_rs: bench.total_cost_rs,
    splices_count: bench.splices_count,
    wires_count: bench.wires_count,
    pins_count: pins.size || 16,
    complexity_score: bench.complexity_score,
  };
}

export function buildSyntheticLibrary(): {
  items: LibraryItem[];
  specs: HarnessSpec[];
} {
  const items: LibraryItem[] = [];
  const specs: HarnessSpec[] = [];
  for (const profile of CAR_PROFILES) {
    for (const tier of [1, 2, 3, 4, 5] as LibraryTier[]) {
      const spec = buildSyntheticHarnessSpec(profile, tier);
      specs.push(spec);
      items.push(
        buildLibraryItemFromSpec(spec, {
          car: profile.car,
          tier,
          source: 'builtin',
        })
      );
    }
  }
  return { items, specs };
}

export function buildTemplateCsv(): string {
  return [
    '# HarnessScan Studio CSV Import Template — Synthetic data, illustrative only, not OEM data',
    'harness_id,harness_name,car,tier,wire_id,from_pin,to_pin,circuit_name,color,gauge_mm2,length_mm,current_a,is_redundant,splice_pins',
    'imp_demo_1,Demo Custom Build,Imported,4,W1,0,8,IGN_12V,Red,0.75,850,8.0,false,',
    'imp_demo_1,Demo Custom Build,Imported,4,W2,1,9,GND_MAIN,Black,1.0,860,9.0,false,1|9|2',
    'imp_demo_1,Demo Custom Build,Imported,4,W3,2,10,CAN_H,Yellow,0.35,840,0.5,false,',
    'imp_demo_1,Demo Custom Build,Imported,4,W4,3,11,CAN_L,Green,0.35,840,0.5,false,',
  ].join('\n');
}

export function buildHarnessCsv(spec: HarnessSpec): string {
  const lines = [
    `# ${SYNTHETIC_NOTICE}`,
    'harness_id,harness_name,wire_id,from_pin,to_pin,circuit_name,color,color_hex,gauge_mm2,length_mm,current_a,is_redundant',
  ];
  for (const w of spec.wires) {
    lines.push(
      [
        spec.id,
        `"${spec.name.replace(/"/g, '""')}"`,
        w.id,
        w.from_pin,
        w.to_pin,
        `"${w.circuit_name.replace(/"/g, '""')}"`,
        w.color,
        w.color_hex,
        w.gauge_mm2,
        w.length_mm,
        w.current_a,
        w.is_redundant,
      ].join(',')
    );
  }
  return lines.join('\n');
}

export interface CsvValidationRow {
  rowNum: number;
  fileName: string;
  harnessId: string;
  wireId: string;
  status: 'ok' | 'warning' | 'error';
  message: string;
}

export interface CsvImportPreview {
  harnessesFound: number;
  wiresCount: number;
  splicesCount: number;
  pinsCount: number;
  rows: CsvValidationRow[];
  validHarnesses: Array<{ item: LibraryItem; spec: HarnessSpec }>;
}

const COLOR_HEX_MAP: Record<string, string> = {
  red: '#EF4444',
  black: '#64748B',
  yellow: '#FACC15',
  green: '#22C55E',
  blue: '#3B82F6',
  white: '#E2E8F0',
  orange: '#F97316',
  violet: '#A855F7',
  purple: '#A855F7',
  brown: '#A16207',
  cyan: '#06B6D4',
  pink: '#EC4899',
  teal: '#14B8A6',
};

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

export async function parseAndValidateCsvFiles(files: File[]): Promise<CsvImportPreview> {
  const rows: CsvValidationRow[] = [];
  const harnessMap = new Map<
    string,
    {
      name: string;
      car: string;
      tier: LibraryTier;
      wires: WireSpec[];
      splices: number[][];
      hasError: boolean;
    }
  >();

  let totalWires = 0;
  let totalSplices = 0;
  const allPins = new Set<number>();

  for (const file of files) {
    if (file.name.toLowerCase().endsWith('.zip')) {
      rows.push({
        rowNum: 1,
        fileName: file.name,
        harnessId: '—',
        wireId: '—',
        status: 'warning',
        message: 'ZIP archive previewed in offline mode — upload with backend running for full server extraction.',
      });
      continue;
    }

    const text = await file.text();
    const rawLines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));

    if (rawLines.length < 2) {
      rows.push({
        rowNum: 1,
        fileName: file.name,
        harnessId: '—',
        wireId: '—',
        status: 'error',
        message: 'CSV file must contain a header row and at least one data row.',
      });
      continue;
    }

    const headers = parseCsvLine(rawLines[0]).map((h) => h.toLowerCase());
    const colIdx = (name: string) => headers.indexOf(name);

    const idxHid = colIdx('harness_id');
    const idxHname = colIdx('harness_name');
    const idxCar = colIdx('car');
    const idxTier = colIdx('tier');
    const idxWid = colIdx('wire_id');
    const idxFrom = colIdx('from_pin');
    const idxTo = colIdx('to_pin');
    const idxCircuit = colIdx('circuit_name');
    const idxColor = colIdx('color');
    const idxGauge = colIdx('gauge_mm2');
    const idxLen = colIdx('length_mm');
    const idxCurr = colIdx('current_a');
    const idxRed = colIdx('is_redundant');
    const idxSplice = colIdx('splice_pins');

    if (idxFrom === -1 || idxTo === -1) {
      rows.push({
        rowNum: 1,
        fileName: file.name,
        harnessId: '—',
        wireId: '—',
        status: 'error',
        message: 'Missing required columns: from_pin and to_pin.',
      });
      continue;
    }

    for (let r = 1; r < rawLines.length; r++) {
      const cells = parseCsvLine(rawLines[r]);
      const hId = (idxHid >= 0 ? cells[idxHid] : '') || file.name.replace(/\.csv$/i, '');
      const hName = (idxHname >= 0 ? cells[idxHname] : '') || hId;
      const car = (idxCar >= 0 ? cells[idxCar] : '') || 'Imported';
      const tierRaw = Number(idxTier >= 0 ? cells[idxTier] : 3);
      const tier: LibraryTier =
        tierRaw >= 1 && tierRaw <= 5 ? (Math.round(tierRaw) as LibraryTier) : 3;
      const wId = (idxWid >= 0 ? cells[idxWid] : '') || `W${r}`;
      const fromPin = Number(cells[idxFrom]);
      const toPin = Number(cells[idxTo]);
      const circuit = (idxCircuit >= 0 ? cells[idxCircuit] : '') || `CIR_${r}`;
      const color = (idxColor >= 0 ? cells[idxColor] : '') || 'Blue';
      const gauge = Number(idxGauge >= 0 ? cells[idxGauge] : 0.5);
      const lengthMm = Number(idxLen >= 0 ? cells[idxLen] : 850);
      const currentA = Number(idxCurr >= 0 ? cells[idxCurr] : 2.0);
      const isRedundant =
        idxRed >= 0 ? cells[idxRed]?.toLowerCase() === 'true' : false;

      if (!harnessMap.has(hId)) {
        harnessMap.set(hId, {
          name: hName,
          car,
          tier,
          wires: [],
          splices: [],
          hasError: false,
        });
      }
      const entry = harnessMap.get(hId)!;

      if (!Number.isInteger(fromPin) || fromPin < 0 || fromPin > 15 || !Number.isInteger(toPin) || toPin < 0 || toPin > 15) {
        entry.hasError = true;
        rows.push({
          rowNum: r + 1,
          fileName: file.name,
          harnessId: hId,
          wireId: wId,
          status: 'error',
          message: `Pin out of 0..15 range (from=${cells[idxFrom]}, to=${cells[idxTo]})`,
        });
        continue;
      }

      if (fromPin === toPin) {
        entry.hasError = true;
        rows.push({
          rowNum: r + 1,
          fileName: file.name,
          harnessId: hId,
          wireId: wId,
          status: 'error',
          message: `Self-loop wire on pin ${fromPin}`,
        });
        continue;
      }

      if (!Number.isFinite(gauge) || gauge <= 0 || !Number.isFinite(lengthMm) || lengthMm <= 0) {
        entry.hasError = true;
        rows.push({
          rowNum: r + 1,
          fileName: file.name,
          harnessId: hId,
          wireId: wId,
          status: 'error',
          message: 'Invalid gauge_mm2 or length_mm (must be > 0)',
        });
        continue;
      }

      const colorHex = COLOR_HEX_MAP[color.toLowerCase()] ?? '#3B82F6';
      entry.wires.push({
        id: wId,
        from_pin: fromPin,
        to_pin: toPin,
        color,
        color_hex: colorHex,
        gauge_mm2: gauge,
        length_mm: lengthMm,
        circuit_name: circuit,
        current_a: Number.isFinite(currentA) ? currentA : 2.0,
        is_redundant: isRedundant,
      });
      totalWires++;
      allPins.add(fromPin);
      allPins.add(toPin);

      let rowStatus: 'ok' | 'warning' = 'ok';
      let msg = `Valid wire ${circuit} (P${fromPin + 1}→P${toPin + 1}, ${gauge}mm², ${lengthMm}mm)`;

      if (lengthMm > 3000) {
        rowStatus = 'warning';
        msg = `Unusually long wire (${lengthMm} mm) — check routing units`;
      }

      if (idxSplice >= 0 && cells[idxSplice]) {
        const sp = cells[idxSplice]
          .split(/[|; ]+/)
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 15);
        if (sp.length >= 2) {
          entry.splices.push(sp);
          totalSplices++;
        } else {
          rowStatus = 'warning';
          msg = 'Ignored malformed splice_pins value';
        }
      }

      rows.push({
        rowNum: r + 1,
        fileName: file.name,
        harnessId: hId,
        wireId: wId,
        status: rowStatus,
        message: msg,
      });
    }
  }

  const validHarnesses: Array<{ item: LibraryItem; spec: HarnessSpec }> = [];
  for (const [hId, entry] of harnessMap.entries()) {
    if (entry.hasError || entry.wires.length === 0) continue;
    const pinLabels: Record<number, string> = {};
    entry.wires.forEach((w) => {
      pinLabels[w.from_pin] = `${w.circuit_name}_A`;
      pinLabels[w.to_pin] = `${w.circuit_name}_B`;
    });
    const spec: HarnessSpec = {
      id: hId.startsWith('imp_') ? hId : `imp_${hId}`,
      name: entry.name,
      description: `${SYNTHETIC_NOTICE} — Imported CSV harness (${entry.wires.length} wires)`,
      connectors: [
        { id: 'J1', name: 'Connector A (P1-P8)', pins: [0, 1, 2, 3, 4, 5, 6, 7], cavity_count: 8 },
        { id: 'J2', name: 'Connector B (P9-P16)', pins: [8, 9, 10, 11, 12, 13, 14, 15], cavity_count: 8 },
      ],
      wires: entry.wires,
      splices: entry.splices,
      pin_labels: pinLabels,
      is_simulated: true,
    };
    const item = buildLibraryItemFromSpec(spec, {
      car: entry.car || 'Imported',
      tier: entry.tier,
      source: 'imported',
    });
    validHarnesses.push({ item, spec });
  }

  return {
    harnessesFound: harnessMap.size,
    wiresCount: totalWires,
    splicesCount: totalSplices,
    pinsCount: allPins.size,
    rows,
    validHarnesses,
  };
}
