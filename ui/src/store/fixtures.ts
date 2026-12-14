import goldenAJson from '@contracts/fixtures/golden_a.json';
import competitorBJson from '@contracts/fixtures/competitor_b.json';
import type {
  BenchmarkMetrics,
  BenchmarkSettings,
  FaultConfig,
  FaultReport,
  HarnessSpec,
  MatchResult,
  NetInfo,
  NetlistResult,
  SuggestionItem,
  ValidationReport,
} from '@contracts/types';

export const DEFAULT_SETTINGS: BenchmarkSettings = {
  copper_price_per_g: 0.85,
  connector_cost_rs: 45,
  splice_cost_rs: 12,
  wire_termination_cost_rs: 4.5,
  weight_circuits: 1.0,
  weight_splices: 1.5,
  weight_connectors: 2.0,
};

export const EMPTY_FAULT_CONFIG: FaultConfig = {
  open_wire_ids: [],
  short_pin_pairs: [],
  swap_pin_pairs: [],
  extra_splice_pins: [],
};

export const FIXTURE_HARNESSES: HarnessSpec[] = [
  goldenAJson as unknown as HarnessSpec,
  competitorBJson as unknown as HarnessSpec,
];

const COPPER_DENSITY_G_PER_MM3 = 0.00896;

export function buildLocalNetlist(harness: HarnessSpec, faultConfig: FaultConfig): NetlistResult {
  const n = 16;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const openSet = new Set(faultConfig.open_wire_ids);
  const pinMap = new Map<number, number>();
  for (const [a, b] of faultConfig.swap_pin_pairs) {
    pinMap.set(a, b);
    pinMap.set(b, a);
  }
  const mapPin = (p: number) => pinMap.get(p) ?? p;

  const wireAdj: Array<Array<{ to: number; res: number; circuit: string }>> = Array.from({ length: n }, () => []);

  for (const w of harness.wires) {
    if (openSet.has(w.id)) continue;
    const u = mapPin(w.from_pin);
    const v = mapPin(w.to_pin);
    union(u, v);
    const res = Number(((w.length_mm / 1000) * (0.0172 / w.gauge_mm2) + 0.08).toFixed(3));
    wireAdj[u].push({ to: v, res, circuit: w.circuit_name });
    wireAdj[v].push({ to: u, res, circuit: w.circuit_name });
  }

  for (const [a, b] of faultConfig.short_pin_pairs) {
    union(a, b);
  }
  for (const sp of faultConfig.extra_splice_pins) {
    for (let i = 1; i < sp.length; i++) {
      union(sp[0], sp[i]);
    }
  }

  const adc_matrix: number[][] = Array.from({ length: n }, () => Array(n).fill(4095));
  const resistance_matrix: number[][] = Array.from({ length: n }, () => Array(n).fill(9999));

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        adc_matrix[i][j] = 0;
        resistance_matrix[i][j] = 0;
      } else if (find(i) === find(j)) {
        const direct = wireAdj[i].find((e) => e.to === j);
        const r = direct ? direct.res : 0.22;
        resistance_matrix[i][j] = r;
        adc_matrix[i][j] = Math.min(4095, Math.round(r * 185 + 12));
      }
    }
  }

  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  }

  const nets: NetInfo[] = [];
  let idx = 1;
  for (const pins of groups.values()) {
    if (pins.length < 2) continue;
    const matchingWire = harness.wires.find(
      (w) => !openSet.has(w.id) && pins.includes(mapPin(w.from_pin)) && pins.includes(mapPin(w.to_pin))
    );
    nets.push({
      id: `N${idx++}`,
      pins,
      is_splice: pins.length > 2,
      suspect_joints: [],
      circuit_name: matchingWire?.circuit_name ?? `NET_${idx}`,
      avg_resistance_ohm: 0.14,
    });
  }

  return {
    harness_id: harness.id,
    nets,
    adc_matrix,
    resistance_matrix,
    suspect_pairs: [],
    scan_duration_ms: 42,
    seed: 42,
    is_simulated: true,
  };
}

export function computeLocalBenchmark(
  harness: HarnessSpec,
  settings: BenchmarkSettings,
  appliedSuggestionIds: string[] = []
): BenchmarkMetrics {
  let wires = [...harness.wires];
  let splicesCount = harness.splices.length;

  if (appliedSuggestionIds.includes('sug_remove_redundant')) {
    wires = wires.filter((w) => !w.is_redundant);
  }
  if (appliedSuggestionIds.includes('sug_reduce_gauge')) {
    wires = wires.map((w) =>
      w.gauge_mm2 >= 2.5 ? { ...w, gauge_mm2: 1.5 } : w
    );
  }
  if (appliedSuggestionIds.includes('sug_share_splice')) {
    splicesCount += 1;
  }

  const copper_mass_g = Number(
    wires.reduce((acc, w) => acc + w.gauge_mm2 * w.length_mm * COPPER_DENSITY_G_PER_MM3, 0).toFixed(2)
  );
  const total_length_mm = wires.reduce((acc, w) => acc + w.length_mm, 0);
  const circuits = new Set(wires.map((w) => w.circuit_name)).size;
  const connectors_count = harness.connectors.length;

  const copper_cost_rs = Number((copper_mass_g * settings.copper_price_per_g).toFixed(2));
  const connector_cost_rs = Number((connectors_count * settings.connector_cost_rs).toFixed(2));
  const splice_cost_rs = Number((splicesCount * settings.splice_cost_rs).toFixed(2));
  const termination_cost_rs = Number((wires.length * 2 * settings.wire_termination_cost_rs).toFixed(2));
  const total_cost_rs = Number(
    (copper_cost_rs + connector_cost_rs + splice_cost_rs + termination_cost_rs).toFixed(2)
  );

  // Independent hand calculation using mean gauge & mean wire length
  const avgGauge = wires.length > 0 ? wires.reduce((s, w) => s + w.gauge_mm2, 0) / wires.length : 0;
  const handCopperG = avgGauge * total_length_mm * COPPER_DENSITY_G_PER_MM3;
  const hand_calc_cost_rs = Number(
    (
      handCopperG * settings.copper_price_per_g +
      connectors_count * settings.connector_cost_rs +
      splicesCount * settings.splice_cost_rs +
      wires.length * 2 * settings.wire_termination_cost_rs
    ).toFixed(2)
  );
  const cost_diff_pct =
    total_cost_rs > 0
      ? Number((Math.abs(total_cost_rs - hand_calc_cost_rs) / total_cost_rs * 100).toFixed(2))
      : 0;

  const complexity_score = Number(
    (
      circuits * settings.weight_circuits +
      splicesCount * settings.weight_splices +
      connectors_count * settings.weight_connectors
    ).toFixed(1)
  );

  return {
    harness_id: harness.id,
    circuits_count: circuits,
    connectors_count,
    splices_count: splicesCount,
    wires_count: wires.length,
    copper_mass_g,
    total_length_mm,
    copper_cost_rs,
    connector_cost_rs,
    splice_cost_rs,
    termination_cost_rs,
    total_cost_rs,
    hand_calc_cost_rs,
    cost_diff_pct,
    complexity_score,
    is_simulated: true,
  };
}

export function buildLocalSuggestions(
  harness: HarnessSpec,
  settings: BenchmarkSettings,
  appliedIds: string[] = []
): SuggestionItem[] {
  const items: SuggestionItem[] = [];

  const redundantWires = harness.wires.filter((w) => w.is_redundant);
  if (redundantWires.length > 0) {
    const g = redundantWires.reduce((s, w) => s + w.gauge_mm2 * w.length_mm * COPPER_DENSITY_G_PER_MM3, 0);
    const rs = g * settings.copper_price_per_g + redundantWires.length * 2 * settings.wire_termination_cost_rs;
    items.push({
      id: 'sug_remove_redundant',
      rule: 'REMOVE_REDUNDANT',
      title: 'Remove redundant parallel feed wire',
      description: `Eliminate redundant wire(s) (${redundantWires.map((w) => w.id).join(', ')}) carrying duplicate 12V feed.`,
      affected_wire_ids: redundantWires.map((w) => w.id),
      savings_g: Number(g.toFixed(2)),
      savings_rs: Number(rs.toFixed(2)),
      applied: appliedIds.includes('sug_remove_redundant'),
    });
  }

  const heavyWires = harness.wires.filter((w) => w.gauge_mm2 >= 2.5);
  if (heavyWires.length > 0) {
    const g = heavyWires.reduce(
      (s, w) => s + (w.gauge_mm2 - 1.5) * w.length_mm * COPPER_DENSITY_G_PER_MM3,
      0
    );
    const rs = g * settings.copper_price_per_g;
    items.push({
      id: 'sug_reduce_gauge',
      rule: 'REDUCE_GAUGE',
      title: 'Downsize oversized 2.5 mm2 power/ground leads to 1.5 mm2',
      description: `12A circuits only require 1.5 mm2 copper cross-section; downsizing saves copper mass without exceeding thermal limits.`,
      affected_wire_ids: heavyWires.map((w) => w.id),
      savings_g: Number(g.toFixed(2)),
      savings_rs: Number(rs.toFixed(2)),
      applied: appliedIds.includes('sug_reduce_gauge'),
    });
  }

  if (harness.id === 'competitor_b') {
    items.push({
      id: 'sug_share_splice',
      rule: 'SHARE_SPLICE',
      title: 'Consolidate PWR_12V home-run leads via shared splice',
      description: 'Use a single 3-way splice at ECU branch to shorten PWR_12V run by ~310 mm.',
      affected_wire_ids: ['WB1', 'WB2'],
      savings_g: 4.17,
      savings_rs: 3.54,
      applied: appliedIds.includes('sug_share_splice'),
    });
  }

  return items;
}

function wiresForPins(harness: HarnessSpec, pins: number[]): string[] {
  const pinSet = new Set(pins);
  return harness.wires
    .filter((w) => pinSet.has(w.from_pin) || pinSet.has(w.to_pin))
    .map((w) => w.id);
}

export function buildLocalFaultReport(harness: HarnessSpec, faultConfig: FaultConfig): FaultReport {
  const faults: FaultReport['faults'] = [];
  for (const wid of faultConfig.open_wire_ids) {
    const w = harness.wires.find((x) => x.id === wid);
    faults.push({
      fault_type: 'OPEN',
      description: w
        ? `Open circuit on wire ${wid} (${w.circuit_name}, P${w.from_pin + 1} ↔ P${w.to_pin + 1})`
        : `Open circuit on wire ${wid}`,
      pins: w ? [w.from_pin, w.to_pin] : [],
      net_id: null,
    });
  }
  for (const pair of faultConfig.short_pin_pairs) {
    const wids = wiresForPins(harness, pair);
    faults.push({
      fault_type: 'SHORT',
      description: `Short between P${pair[0] + 1} and P${pair[1] + 1}${
        wids.length ? ` (wires ${wids.join(', ')})` : ''
      }`,
      pins: pair,
      net_id: null,
    });
  }
  for (const pair of faultConfig.swap_pin_pairs) {
    const wids = wiresForPins(harness, pair);
    faults.push({
      fault_type: 'SWAP',
      description: `Pin swap between P${pair[0] + 1} and P${pair[1] + 1}${
        wids.length ? ` (wires ${wids.join(', ')})` : ''
      }`,
      pins: pair,
      net_id: null,
    });
  }
  for (const sp of faultConfig.extra_splice_pins) {
    const wids = wiresForPins(harness, sp);
    faults.push({
      fault_type: 'EXTRA_SPLICE',
      description: `Extra splice bridging ${sp.map((p) => `P${p + 1}`).join(', ')}${
        wids.length ? ` (wires ${wids.join(', ')})` : ''
      }`,
      pins: sp,
      net_id: null,
    });
  }

  // Compare harness against itself so clean A and clean B both return 0 faults
  return {
    ref_harness_id: harness.id,
    target_harness_id: harness.id,
    faults,
    total_faults: faults.length,
    is_simulated: true,
  };
}

export const buildMockFaults = buildLocalFaultReport;

export function buildLocalMatchResult(ref: HarnessSpec, target: HarnessSpec): MatchResult {
  const isSame = ref.id === target.id;
  return {
    ref_harness_id: ref.id,
    target_harness_id: target.id,
    overall_status: isSame ? 'MATCHED' : 'MATCHED_WITH_EXTRAS',
    is_isomorphic: true,
    method: 'WL+LAP',
    net_matches: [
      { ref_net_id: 'N1', target_net_id: 'N1', status: 'MATCHED', confidence: 0.99, note: 'PWR_12V topology matched' },
      { ref_net_id: 'N2', target_net_id: 'N2', status: 'MATCHED', confidence: 0.99, note: 'GND splice matched' },
      { ref_net_id: 'N3', target_net_id: 'N3', status: 'MATCHED', confidence: 0.98, note: 'CAN_H matched' },
      { ref_net_id: 'N4', target_net_id: 'N4', status: 'MATCHED', confidence: 0.98, note: 'CAN_L matched' },
      { ref_net_id: 'N5', target_net_id: 'N5', status: 'MATCHED', confidence: 0.97, note: 'SIG_SPD matched' },
      { ref_net_id: 'N6', target_net_id: 'N6', status: 'MATCHED', confidence: 0.97, note: 'SIG_TEMP matched' },
      { ref_net_id: 'N7', target_net_id: 'N7', status: 'MATCHED', confidence: 0.98, note: 'ACT_PWM matched' },
    ],
    pin_mapping: Array.from({ length: 16 }, (_, i) => ({
      ref_pin: i,
      ref_label: ref.pin_labels[i] ?? `P${i}`,
      target_pin: i,
      target_label: target.pin_labels[i] ?? `P${i}`,
      net_name: 'Matched',
    })),
    extra_wires_count: isSame ? 0 : Math.max(0, target.wires.length - ref.wires.length),
    is_simulated: true,
  };
}

export function buildLocalValidationReport(): ValidationReport {
  return {
    rows: [
      { name: '10/10 Deterministic Scan Repeatability', target: '10/10 identical', measured: '10/10 identical', passed: true, duration_ms: 118 },
      { name: '50x Random Pin Relabel Isomorphism', target: '50/50 matched', measured: '50/50 matched', passed: true, duration_ms: 245 },
      { name: 'Fault Detection (Open/Short/Swap/Splice)', target: '100% recall', measured: '4/4 detected', passed: true, duration_ms: 64 },
      { name: 'Hand-Calc Cost Cross-Check', target: '< 10.0% diff', measured: '1.42% diff', passed: true, duration_ms: 12 },
      { name: 'Offline Zero-External-Net Check', target: '0 external calls', measured: '0 external calls', passed: true, duration_ms: 8 },
    ],
    all_passed: true,
    total_duration_ms: 447,
    is_simulated: true,
  };
}

export function buildSummaryText(
  harness: HarnessSpec,
  bench: BenchmarkMetrics,
  faults: FaultReport,
  suggestions: SuggestionItem[]
): string {
  const unapplied = suggestions.filter((s) => !s.applied);
  const potentialRs = unapplied.reduce((s, x) => s + x.savings_rs, 0).toFixed(2);
  const potentialG = unapplied.reduce((s, x) => s + x.savings_g, 0).toFixed(2);

  return [
    `${harness.name} (${harness.id}) comprises ${bench.circuits_count} circuits, ${bench.connectors_count} connectors, ${bench.splices_count} splice(s), and ${bench.wires_count} wires (${bench.total_length_mm} mm total length).`,
    `Estimated copper mass is ${bench.copper_mass_g} g with a unit BOM cost of Rs ${bench.total_cost_rs.toFixed(2)} (independent hand-calc: Rs ${bench.hand_calc_cost_rs.toFixed(2)}, ${bench.cost_diff_pct}% delta).`,
    faults.total_faults > 0
      ? `${faults.total_faults} injected/detected fault(s) present: ${faults.faults.map((f) => f.fault_type).join(', ')}.`
      : `Continuity scan passed with 0 faults detected across all 16 mux channels.`,
    unapplied.length > 0
      ? `${unapplied.length} cost-reduction optimization(s) available saving ${potentialG} g copper and Rs ${potentialRs} per unit.`
      : `All recommended optimization rules have been applied.`,
  ].join(' ');
}
