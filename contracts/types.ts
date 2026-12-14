export type FaultType = 'OPEN' | 'SHORT' | 'SWAP' | 'EXTRA_SPLICE';
export type MatchStatus = 'MATCHED' | 'MATCHED_WITH_EXTRAS' | 'EXTRA' | 'MISSING';

export interface ConnectorSpec {
  id: string;
  name: string;
  pins: number[];
  cavity_count: number;
}

export interface WireSpec {
  id: string;
  from_pin: number;
  to_pin: number;
  color: string;
  color_hex: string;
  gauge_mm2: number;
  length_mm: number;
  circuit_name: string;
  current_a: number;
  is_redundant: boolean;
}

export interface HarnessSpec {
  id: string;
  name: string;
  description: string;
  connectors: ConnectorSpec[];
  wires: WireSpec[];
  splices: number[][];
  pin_labels: Record<number, string>;
  is_simulated: boolean;
}

export interface FaultConfig {
  open_wire_ids: string[];
  short_pin_pairs: number[][];
  swap_pin_pairs: number[][];
  extra_splice_pins: number[][];
}

export interface ScanPairEvent {
  type: 'scan.pair';
  i: number;
  j: number;
  adc: number;
  resistance_ohm: number;
  connected: boolean;
  suspect: boolean;
  t_virtual: number;
}

export interface NetInfo {
  id: string;
  pins: number[];
  is_splice: boolean;
  suspect_joints: number[][];
  circuit_name: string;
  avg_resistance_ohm: number;
}

export interface NetlistResult {
  harness_id: string;
  nets: NetInfo[];
  adc_matrix: number[][];
  resistance_matrix: number[][];
  suspect_pairs: number[][];
  scan_duration_ms: number;
  seed: number;
  is_simulated: boolean;
}

export interface NetMatchEntry {
  ref_net_id: string | null;
  target_net_id: string | null;
  status: MatchStatus;
  confidence: number;
  note: string;
}

export interface PinMappingEntry {
  ref_pin: number;
  ref_label: string;
  target_pin: number;
  target_label: string;
  net_name: string;
}

export interface MatchResult {
  ref_harness_id: string;
  target_harness_id: string;
  overall_status: MatchStatus;
  is_isomorphic: boolean;
  method: string;
  net_matches: NetMatchEntry[];
  pin_mapping: PinMappingEntry[];
  extra_wires_count: number;
  is_simulated: boolean;
}

export interface FaultItem {
  fault_type: FaultType;
  description: string;
  pins: number[];
  net_id: string | null;
}

export interface FaultReport {
  ref_harness_id: string;
  target_harness_id: string;
  faults: FaultItem[];
  total_faults: number;
  is_simulated: boolean;
}

export interface BenchmarkSettings {
  copper_price_per_g: number;
  connector_cost_rs: number;
  splice_cost_rs: number;
  wire_termination_cost_rs: number;
  weight_circuits: number;
  weight_splices: number;
  weight_connectors: number;
}

export interface BenchmarkMetrics {
  harness_id: string;
  circuits_count: number;
  connectors_count: number;
  splices_count: number;
  wires_count: number;
  copper_mass_g: number;
  total_length_mm: number;
  copper_cost_rs: number;
  connector_cost_rs: number;
  splice_cost_rs: number;
  termination_cost_rs: number;
  total_cost_rs: number;
  hand_calc_cost_rs: number;
  cost_diff_pct: number;
  complexity_score: number;
  is_simulated: boolean;
}

export interface SuggestionItem {
  id: string;
  rule: 'SHARE_SPLICE' | 'REDUCE_GAUGE' | 'REMOVE_REDUNDANT';
  title: string;
  description: string;
  affected_wire_ids: string[];
  savings_g: number;
  savings_rs: number;
  applied: boolean;
}

export interface ValidationCheckRow {
  name: string;
  target: string;
  measured: string;
  passed: boolean;
  duration_ms: number;
}

export interface ValidationReport {
  rows: ValidationCheckRow[];
  all_passed: boolean;
  total_duration_ms: number;
  is_simulated: boolean;
}

export type WsEvent =
  | { type: 'scan.started'; harness_id: string; speed: string; total_pairs: number }
  | ScanPairEvent
  | { type: 'scan.progress'; completed: number; total: number; pct: number }
  | { type: 'scan.done'; netlist: NetlistResult; benchmark: BenchmarkMetrics; faults: FaultReport; suggestions: SuggestionItem[]; summary: string }
  | { type: 'compare.result'; match: MatchResult; bench_a: BenchmarkMetrics; bench_b: BenchmarkMetrics }
  | { type: 'validation.progress'; step: string; pct: number }
  | { type: 'validation.done'; report: ValidationReport };
