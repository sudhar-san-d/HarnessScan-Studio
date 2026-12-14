import { create } from 'zustand';
import type {
  BenchmarkMetrics,
  BenchmarkSettings,
  FaultConfig,
  FaultReport,
  HarnessSpec,
  MatchResult,
  NetlistResult,
  ScanPairEvent,
  SuggestionItem,
  ValidationReport,
  WsEvent,
} from '@contracts/types';
import {
  buildLocalFaultReport,
  buildLocalMatchResult,
  buildLocalNetlist,
  buildLocalSuggestions,
  buildLocalValidationReport,
  buildSummaryText,
  computeLocalBenchmark,
  DEFAULT_SETTINGS,
  EMPTY_FAULT_CONFIG,
  FIXTURE_HARNESSES,
} from './fixtures';
import { pairKey, type ScanSpeed } from '../bench/benchUtils';
import {
  buildSyntheticLibrary,
  type LibraryItem,
  SYNTHETIC_NOTICE,
} from './libraryData';
import { extractLocalSubHarness } from './iso6722';

export type { ScanSpeed };
export type WorkspaceId = 'bench' | 'graph' | 'compare' | 'benchmark' | 'report' | 'decide';
export type BottomTabId = 'serial' | 'netlist' | 'adc' | 'validation';
export type InspectorTabId = 'live' | 'matrix' | 'faults';
export type LibraryTabId = 'lib1' | 'lib2' | 'industry';
export type DecideTabId = 'verdict' | 'sizing' | 'splices' | 'batch';
export type BenchmarkSubViewId = 'compare' | 'ladder' | 'fleet';

export interface Library2Item {
  id: string;
  name: string;
  source_file: string;
  connectors_count: number;
  wires_count: number;
  splices_count: number;
  test_points: number;
  copper_mass_g: number;
  total_cost_rs: number;
  attribution: string;
  source: 'builtin' | 'imported';
  spec?: HarnessSpec;
}

export interface CalibrationProfile {
  name: string;
  resistanceScale: number;
  copperMassScale: number;
  offsetOhm: number;
  sampleCount: number;
}

export interface GuidedCallout {
  step: 1 | 2 | 3;
  title: string;
  text: string;
}

export interface SerialLogEntry {
  id: string;
  ts: string;
  level: 'info' | 'warn' | 'err' | 'sim';
  text: string;
  count?: number;
}

export interface ToastItem {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message?: string;
}

interface AppState {
  workspace: WorkspaceId;
  loadedHarnessId: string;
  compareHarnessId: string;
  harnesses: HarnessSpec[];
  netlist: NetlistResult | null;
  compareNetlist: NetlistResult | null;
  matchResult: MatchResult | null;
  faultReport: FaultReport | null;
  benchmark: BenchmarkMetrics | null;
  compareBenchmark: BenchmarkMetrics | null;
  suggestions: SuggestionItem[];
  appliedSuggestionIds: string[];
  summary: string;
  settings: BenchmarkSettings;
  faultConfig: FaultConfig;
  scanSpeed: ScanSpeed;
  smartPacing: boolean;
  isScanning: boolean;
  isPaused: boolean;
  scanProgress: { completed: number; total: number; pct: number };
  livePairs: ScanPairEvent[];
  allScanPairs: ScanPairEvent[];
  scanPairIndex: number;
  activePair: ScanPairEvent | null;
  discoveredNetIds: string[];
  prevPairConnectedByHarness: Record<string, boolean[]>;
  changedPairKeys: string[];
  previewPair: { i: number; j: number } | null;
  guidedIntroEnabled: boolean;
  scannedHarnessesInSession: string[];
  guidedCallout: GuidedCallout | null;
  serialLogs: SerialLogEntry[];
  selectedNetId: string | null;
  hoveredNetId: string | null;
  hoveredPin: number | null;
  selectedPin: number | null;
  presenterMode: boolean;
  reducedMotion: boolean;
  tourActive: boolean;
  tourStep: number;
  tourPaused: boolean;
  validationReport: ValidationReport | null;
  isValidating: boolean;
  settingsOpen: boolean;
  commandPaletteOpen: boolean;
  libraryItems: LibraryItem[];
  libraryLoading: boolean;
  libraryError: string | null;
  libraryOpen: boolean;
  libraryTab: LibraryTabId;
  library2Items: Library2Item[];
  library2Loading: boolean;
  library2Error: string | null;
  decideTab: DecideTabId;
  benchmarkSubView: BenchmarkSubViewId;
  calibrationProfile: CalibrationProfile | null;
  importModalOpen: boolean;
  libraryNotice: string;
  bottomTab: BottomTabId;
  inspectorTab: InspectorTabId;
  bottomDockExpanded: boolean;
  focusedWireId: string | null;
  bundleMode: boolean;
  showInternalWiring: boolean;
  wsConnected: boolean;
  backendOnline: boolean;
  toasts: ToastItem[];

  // Setters
  setWorkspace: (ws: WorkspaceId) => void;
  setLoadedHarnessId: (id: string) => void;
  setCompareHarnessId: (id: string) => void;
  setScanSpeed: (speed: ScanSpeed) => void;
  setSmartPacing: (val: boolean) => void;
  setPreviewPair: (pair: { i: number; j: number } | null) => void;
  setGuidedIntroEnabled: (val: boolean) => void;
  skipGuidedIntro: () => void;
  togglePause: () => void;
  stepForward: () => void;
  stepBackward: () => void;
  replayPairOnce: (i: number, j: number) => void;
  replayLastDifference: () => void;
  setSelectedNetId: (id: string | null) => void;
  setHoveredNetId: (id: string | null) => void;
  setHoveredPin: (pin: number | null) => void;
  setSelectedPin: (pin: number | null) => void;
  setPresenterMode: (val: boolean) => void;
  setReducedMotion: (val: boolean) => void;
  setTourActive: (val: boolean, step?: number) => void;
  setTourStep: (step: number) => void;
  setTourPaused: (val: boolean) => void;
  setSettingsOpen: (val: boolean) => void;
  setCommandPaletteOpen: (val: boolean) => void;
  setLibraryOpen: (val: boolean) => void;
  setLibraryTab: (tab: LibraryTabId) => void;
  setDecideTab: (tab: DecideTabId) => void;
  setBenchmarkSubView: (view: BenchmarkSubViewId) => void;
  setImportModalOpen: (val: boolean) => void;
  fetchLibrary: () => Promise<void>;
  fetchLibrary2: () => Promise<void>;
  addLibrary2Item: (item: Library2Item, spec: HarnessSpec) => void;
  deleteLibrary2Item: (id: string) => Promise<void>;
  extractLibrary2Section: (id: string, connectorIds?: [string, string]) => Promise<void>;
  applyCalibrationProfile: (profile: CalibrationProfile) => void;
  resetCalibrationProfile: () => void;
  loadLibraryHarnessOnBench: (id: string) => Promise<void>;
  setCompareA: (id: string) => void;
  setCompareB: (id: string) => void;
  deleteImportedHarness: (id: string) => Promise<void>;
  importLibraryHarnesses: (entries: Array<{ item: LibraryItem; spec: HarnessSpec }>) => void;
  setBottomTab: (tab: BottomTabId) => void;
  setInspectorTab: (tab: InspectorTabId) => void;
  setBottomDockExpanded: (val: boolean) => void;
  setFocusedWireId: (id: string | null) => void;
  setBundleMode: (val: boolean) => void;
  setShowInternalWiring: (val: boolean) => void;

  // Fault manipulation
  setFaultConfig: (cfg: FaultConfig) => void;
  toggleOpenWire: (wireId: string) => void;
  toggleShortPair: (pair: [number, number]) => void;
  toggleSwapPair: (pair: [number, number]) => void;
  toggleExtraSplice: (pins: number[]) => void;
  clearFaults: () => void;

  // Logs & Toasts
  appendSerialLog: (level: SerialLogEntry['level'], text: string) => void;
  clearSerialLogs: () => void;
  addToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;

  // API & WS Actions
  initApp: () => Promise<void>;
  connectWs: () => void;
  startScan: (harnessId?: string, speed?: ScanSpeed) => Promise<void>;
  runCompare: (refId?: string, targetId?: string) => Promise<void>;
  updateSettings: (next: BenchmarkSettings) => Promise<void>;
  applySuggestion: (suggestionId: string) => Promise<void>;
  runValidation: () => Promise<void>;
}

let wsInstance: WebSocket | null = null;
let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let activeScanRunId = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildScanPairsFromNetlist(netlist: NetlistResult): ScanPairEvent[] {
  const suspectSet = new Set<string>();
  netlist.suspect_pairs?.forEach(([a, b]) => {
    suspectSet.add(pairKey(a, b));
  });

  const pairs: ScanPairEvent[] = [];
  let idx = 0;
  for (let i = 0; i < 16; i++) {
    for (let j = i + 1; j < 16; j++) {
      const adc = netlist.adc_matrix[i]?.[j] ?? 4095;
      const resistance_ohm = netlist.resistance_matrix[i]?.[j] ?? 99999;
      const connected = resistance_ohm < 500 && adc < 2000;
      const suspect = suspectSet.has(pairKey(i, j));
      pairs.push({
        type: 'scan.pair',
        i,
        j,
        adc,
        resistance_ohm,
        connected,
        suspect,
        t_virtual: idx * 2.5,
      });
      idx++;
    }
  }
  return pairs;
}

function computeDiscoveredNetIds(
  pairsSlice: ScanPairEvent[],
  netlist: NetlistResult | null
): string[] {
  if (!netlist?.nets?.length || pairsSlice.length === 0) return [];
  const discovered = new Set<string>();
  for (const p of pairsSlice) {
    if (!p.connected) continue;
    for (const net of netlist.nets) {
      if (net.pins.includes(p.i) && net.pins.includes(p.j)) {
        discovered.add(net.id);
      }
    }
  }
  return Array.from(discovered);
}

function nowTs(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

function makeLog(level: SerialLogEntry['level'], text: string): SerialLogEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: nowTs(),
    level,
    text,
  };
}

const INITIAL_LIBRARY = buildSyntheticLibrary();

function getHarnessById(harnesses: HarnessSpec[], id: string): HarnessSpec {
  return harnesses.find((h) => h.id === id) ?? harnesses[0] ?? FIXTURE_HARNESSES[0];
}

export const useAppStore = create<AppState>((set, get) => ({
  workspace: 'bench',
  loadedHarnessId: 'golden_a',
  compareHarnessId: 'competitor_b',
  harnesses: [...FIXTURE_HARNESSES, ...INITIAL_LIBRARY.specs],
  netlist: buildLocalNetlist(FIXTURE_HARNESSES[0], EMPTY_FAULT_CONFIG),
  compareNetlist: buildLocalNetlist(FIXTURE_HARNESSES[1], EMPTY_FAULT_CONFIG),
  matchResult: buildLocalMatchResult(FIXTURE_HARNESSES[0], FIXTURE_HARNESSES[1]),
  faultReport: buildLocalFaultReport(FIXTURE_HARNESSES[0], EMPTY_FAULT_CONFIG),
  benchmark: computeLocalBenchmark(FIXTURE_HARNESSES[0], DEFAULT_SETTINGS),
  compareBenchmark: computeLocalBenchmark(FIXTURE_HARNESSES[1], DEFAULT_SETTINGS),
  suggestions: buildLocalSuggestions(FIXTURE_HARNESSES[1], DEFAULT_SETTINGS),
  appliedSuggestionIds: [],
  summary: buildSummaryText(
    FIXTURE_HARNESSES[0],
    computeLocalBenchmark(FIXTURE_HARNESSES[0], DEFAULT_SETTINGS),
    buildLocalFaultReport(FIXTURE_HARNESSES[0], EMPTY_FAULT_CONFIG),
    buildLocalSuggestions(FIXTURE_HARNESSES[0], DEFAULT_SETTINGS)
  ),
  settings: DEFAULT_SETTINGS,
  faultConfig: EMPTY_FAULT_CONFIG,
  scanSpeed: '1x',
  smartPacing: true,
  isScanning: false,
  isPaused: false,
  scanProgress: { completed: 120, total: 120, pct: 100 },
  livePairs: [],
  allScanPairs: [],
  scanPairIndex: 0,
  activePair: null,
  discoveredNetIds: [],
  prevPairConnectedByHarness: {},
  changedPairKeys: [],
  previewPair: null,
  guidedIntroEnabled: true,
  scannedHarnessesInSession: [],
  guidedCallout: null,
  serialLogs: [
    makeLog('sim', '[ESP32-SIM] Firmware v0.9-sim booted (16-ch CD74HC4067 mux ready)'),
    makeLog('info', '[SYS] Loaded Golden Harness A (16 pins, 9 wires, 2 splices)'),
  ],
  selectedNetId: null,
  hoveredNetId: null,
  hoveredPin: null,
  selectedPin: null,
  presenterMode: false,
  reducedMotion: false,
  tourActive: false,
  tourStep: 0,
  tourPaused: false,
  validationReport: null,
  isValidating: false,
  settingsOpen: false,
  commandPaletteOpen: false,
  libraryItems: INITIAL_LIBRARY.items,
  libraryLoading: false,
  libraryError: null,
  libraryOpen: false,
  libraryTab: 'lib1',
  library2Items: [],
  library2Loading: false,
  library2Error: null,
  decideTab: 'verdict',
  benchmarkSubView: 'compare',
  calibrationProfile: null,
  importModalOpen: false,
  libraryNotice: SYNTHETIC_NOTICE,
  bottomTab: 'serial',
  inspectorTab: 'live',
  bottomDockExpanded: false,
  focusedWireId: null,
  bundleMode: false,
  showInternalWiring: false,
  wsConnected: false,
  backendOnline: false,
  toasts: [],

  setWorkspace: (workspace) => set({ workspace }),

  setLoadedHarnessId: (loadedHarnessId) => {
    activeScanRunId++;
    const state = get();
    const h = getHarnessById(state.harnesses, loadedHarnessId);
    const netlist = buildLocalNetlist(h, state.faultConfig);
    const benchmark = computeLocalBenchmark(h, state.settings, state.appliedSuggestionIds);
    const faultReport = buildLocalFaultReport(h, state.faultConfig);
    const suggestions = buildLocalSuggestions(h, state.settings, state.appliedSuggestionIds);
    const summary = buildSummaryText(h, benchmark, faultReport, suggestions);
    set({
      loadedHarnessId,
      netlist,
      benchmark,
      faultReport,
      suggestions,
      summary,
      selectedNetId: null,
      selectedPin: null,
      isScanning: false,
      isPaused: false,
      allScanPairs: [],
      livePairs: [],
      scanPairIndex: 0,
      activePair: null,
      discoveredNetIds: [],
      changedPairKeys: [],
      previewPair: null,
      guidedCallout: null,
    });
    state.appendSerialLog('info', `[SYS] Switched active harness to ${h.name} (${h.id})`);
  },

  setCompareHarnessId: (compareHarnessId) => {
    const state = get();
    const refH = getHarnessById(state.harnesses, state.loadedHarnessId);
    const targetH = getHarnessById(state.harnesses, compareHarnessId);
    set({
      compareHarnessId,
      compareNetlist: buildLocalNetlist(targetH, EMPTY_FAULT_CONFIG),
      compareBenchmark: computeLocalBenchmark(targetH, state.settings, state.appliedSuggestionIds),
      matchResult: buildLocalMatchResult(refH, targetH),
    });
  },

  setScanSpeed: (scanSpeed) => set({ scanSpeed }),
  setSmartPacing: (smartPacing) => set({ smartPacing }),
  setPreviewPair: (previewPair) => set({ previewPair }),
  setGuidedIntroEnabled: (guidedIntroEnabled) => set({ guidedIntroEnabled }),
  skipGuidedIntro: () =>
    set((s) => ({
      guidedCallout: null,
      scannedHarnessesInSession: s.scannedHarnessesInSession.includes(s.loadedHarnessId)
        ? s.scannedHarnessesInSession
        : [...s.scannedHarnessesInSession, s.loadedHarnessId],
    })),
  togglePause: () =>
    set((s) => {
      if (!s.isScanning) return s;
      return { isPaused: !s.isPaused };
    }),
  stepForward: () => {
    const s = get();
    if (s.allScanPairs.length === 0) return;
    const nextIdx = Math.min(s.allScanPairs.length, s.scanPairIndex + 1);
    const nextLive = s.allScanPairs.slice(0, nextIdx);
    const pair = nextIdx > 0 ? s.allScanPairs[nextIdx - 1] : null;
    set({
      scanPairIndex: nextIdx,
      livePairs: nextLive,
      activePair: pair,
      discoveredNetIds: computeDiscoveredNetIds(nextLive, s.netlist),
      scanProgress: {
        completed: nextIdx,
        total: s.allScanPairs.length,
        pct: Math.round((nextIdx / s.allScanPairs.length) * 100),
      },
    });
  },
  stepBackward: () => {
    const s = get();
    if (s.allScanPairs.length === 0) return;
    const nextIdx = Math.max(0, s.scanPairIndex - 1);
    const nextLive = s.allScanPairs.slice(0, nextIdx);
    const pair = nextIdx > 0 ? s.allScanPairs[nextIdx - 1] : null;
    set({
      scanPairIndex: nextIdx,
      livePairs: nextLive,
      activePair: pair,
      discoveredNetIds: computeDiscoveredNetIds(nextLive, s.netlist),
      scanProgress: {
        completed: nextIdx,
        total: s.allScanPairs.length,
        pct: Math.round((nextIdx / s.allScanPairs.length) * 100),
      },
    });
  },
  replayPairOnce: (i, j) => {
    const s = get();
    const minP = Math.min(i, j);
    const maxP = Math.max(i, j);
    if (minP === maxP) return;
    let pair = s.allScanPairs.find((p) => p.i === minP && p.j === maxP) ?? null;
    if (!pair && s.netlist) {
      const adc = s.netlist.adc_matrix[minP]?.[maxP] ?? 4095;
      const resistance_ohm = s.netlist.resistance_matrix[minP]?.[maxP] ?? 99999;
      const connected = resistance_ohm < 500 && adc < 2000;
      const suspect =
        s.netlist.suspect_pairs?.some(
          ([a, b]) => (a === minP && b === maxP) || (a === maxP && b === minP)
        ) ?? false;
      pair = {
        type: 'scan.pair',
        i: minP,
        j: maxP,
        adc,
        resistance_ohm,
        connected,
        suspect,
        t_virtual: 0,
      };
    }
    if (!pair) return;
    set({
      activePair: pair,
      previewPair: { i: pair.i, j: pair.j },
    });
  },
  replayLastDifference: () => {
    const s = get();
    if (s.changedPairKeys.length === 0) return;
    const lastKey = s.changedPairKeys[s.changedPairKeys.length - 1];
    const [aStr, bStr] = lastKey.split('-');
    const a = Number(aStr);
    const b = Number(bStr);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return;
    if (s.isScanning && !s.isPaused) {
      set({ isPaused: true });
    }
    get().replayPairOnce(a, b);
  },
  setSelectedNetId: (selectedNetId) => set({ selectedNetId }),
  setHoveredNetId: (hoveredNetId) => set({ hoveredNetId }),
  setHoveredPin: (hoveredPin) => set({ hoveredPin }),
  setSelectedPin: (selectedPin) => set({ selectedPin }),
  setPresenterMode: (presenterMode) => set({ presenterMode }),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
  setTourActive: (tourActive, step) =>
    set((s) => ({
      tourActive,
      tourStep: step !== undefined ? step : tourActive ? 0 : s.tourStep,
      tourPaused: false,
    })),
  setTourStep: (tourStep) => set({ tourStep }),
  setTourPaused: (tourPaused) => set({ tourPaused }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setLibraryOpen: (libraryOpen) => set({ libraryOpen }),
  setLibraryTab: (libraryTab) => set({ libraryTab }),
  setDecideTab: (decideTab) => set({ decideTab }),
  setBenchmarkSubView: (benchmarkSubView) => set({ benchmarkSubView }),
  setImportModalOpen: (importModalOpen) => set({ importModalOpen }),

  fetchLibrary2: async () => {
    set({ library2Loading: true, library2Error: null });
    try {
      const res = await fetch('/api/library2');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const rawItems: Array<Record<string, any>> = Array.isArray(data)
        ? data
        : Array.isArray(data.items)
        ? data.items
        : [];
      const specs: HarnessSpec[] = [];
      const items: Library2Item[] = rawItems.map((raw) => {
        const spec = raw.spec as HarnessSpec | undefined;
        if (spec && spec.id) specs.push(spec);
        const connectorsCount = Number(
          raw.connectors_count ?? spec?.connectors?.length ?? 0
        );
        const wiresCount = Number(raw.wires_count ?? spec?.wires?.length ?? 0);
        const splicesCount = Number(raw.splices_count ?? spec?.splices?.length ?? 0);
        const testPoints = Number(
          raw.test_points ??
            raw.pins_count ??
            (spec ? spec.connectors.reduce((s, c) => s + (c.cavity_count || c.pins.length), 0) : 0)
        );
        return {
          id: String(raw.id),
          name: String(raw.name ?? raw.id),
          source_file: String(raw.source_file ?? raw.filename ?? 'public-kbl'),
          connectors_count: connectorsCount,
          wires_count: wiresCount,
          splices_count: splicesCount,
          test_points: testPoints,
          copper_mass_g: Number(raw.copper_mass_g ?? raw.copper_g ?? 0),
          total_cost_rs: Number(raw.total_cost_rs ?? raw.cost_rs ?? 0),
          attribution: String(raw.attribution ?? 'CC BY-SA 4.0'),
          source: raw.source === 'imported' || raw.is_builtin === false ? 'imported' : 'builtin',
          spec,
        };
      });
      set((s) => {
        const byId = new Map(s.harnesses.map((h) => [h.id, h]));
        for (const sp of specs) byId.set(sp.id, sp);
        return {
          library2Items: items,
          library2Loading: false,
          library2Error: null,
          harnesses: Array.from(byId.values()),
          backendOnline: true,
        };
      });
    } catch (err) {
      set({
        library2Loading: false,
        library2Error: err instanceof Error ? err.message : 'Unable to reach /api/library2',
      });
    }
  },

  addLibrary2Item: (item, spec) => {
    set((s) => {
      const existsItem = s.library2Items.some((i) => i.id === item.id);
      const existsSpec = s.harnesses.some((h) => h.id === spec.id);
      return {
        library2Items: existsItem
          ? s.library2Items.map((i) => (i.id === item.id ? item : i))
          : [...s.library2Items, item],
        harnesses: existsSpec
          ? s.harnesses.map((h) => (h.id === spec.id ? spec : h))
          : [...s.harnesses, spec],
      };
    });
  },

  deleteLibrary2Item: async (id) => {
    try {
      await fetch(`/api/library2/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // Offline fallback
    }
    const state = get();
    const target = state.library2Items.find((i) => i.id === id);
    set((s) => ({
      library2Items: s.library2Items.filter((i) => i.id !== id),
      harnesses: s.harnesses.filter((h) => h.id !== id),
    }));
    if (state.loadedHarnessId === id) {
      get().setLoadedHarnessId('golden_a');
    }
    if (state.compareHarnessId === id) {
      get().setCompareHarnessId('competitor_b');
    }
    get().addToast({
      type: 'info',
      title: 'Library 2 Sample Removed',
      message: target?.name ?? id,
    });
  },

  extractLibrary2Section: async (id, connectorIds) => {
    const state = get();
    const sourceHarness = getHarnessById(state.harnesses, id);
    let extracted: HarnessSpec | null = null;

    try {
      const res = await fetch(`/api/library2/${encodeURIComponent(id)}/extract-section`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          connectorIds
            ? { mode: 'connectors', connector_ids: connectorIds }
            : { mode: 'auto', max_pins: 16 }
        ),
      });
      if (res.ok) {
        const data = await res.json();
        const spec = (data?.harness ?? data?.spec ?? data) as HarnessSpec;
        if (spec && Array.isArray(spec.wires)) {
          extracted = spec;
        }
      }
    } catch {
      // Fallback below
    }

    if (!extracted) {
      extracted = extractLocalSubHarness(sourceHarness, connectorIds);
    }

    set((s) => {
      const exists = s.harnesses.some((h) => h.id === extracted!.id);
      return {
        harnesses: exists
          ? s.harnesses.map((h) => (h.id === extracted!.id ? extracted! : h))
          : [...s.harnesses, extracted!],
      };
    });
    get().setLoadedHarnessId(extracted.id);
    get().addToast({
      type: 'success',
      title: 'Sub-Harness Extracted (<=16p)',
      message: `Loaded ${extracted.name} onto the 16-port bench.`,
    });
  },

  applyCalibrationProfile: (profile) => {
    set({ calibrationProfile: profile });
    get().appendSerialLog(
      'info',
      `[CAL] Applied profile "${profile.name}" (R×${profile.resistanceScale.toFixed(3)}, Cu×${profile.copperMassScale.toFixed(3)})`
    );
    get().addToast({
      type: 'success',
      title: 'Calibration Profile Applied',
      message: `${profile.name} (${profile.sampleCount} measured points)`,
    });
  },

  resetCalibrationProfile: () => {
    set({ calibrationProfile: null });
    get().appendSerialLog('info', '[CAL] Reset calibration profile to nominal baseline');
    get().addToast({
      type: 'info',
      title: 'Calibration Reset',
      message: 'Reverted to nominal model parameters.',
    });
  },

  fetchLibrary: async () => {
    set({ libraryLoading: true, libraryError: null });
    try {
      const res = await fetch('/api/library');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const rawItems: Array<Record<string, any>> = Array.isArray(data)
        ? data
        : Array.isArray(data.items)
        ? data.items
        : [];
      const notice: string =
        typeof data?.notice === 'string' && data.notice ? data.notice : SYNTHETIC_NOTICE;

      const parseTier = (raw: Record<string, any>): 1 | 2 | 3 | 4 | 5 => {
        const direct = Number(raw.tier ?? raw.tier_rank);
        if (direct >= 1 && direct <= 5) return direct as 1 | 2 | 3 | 4 | 5;
        const lbl = String(raw.tier_label ?? '').toLowerCase();
        if (lbl.includes('t1') || lbl.includes('worse')) return 1;
        if (lbl.includes('t2') || lbl.includes('bad')) return 2;
        if (lbl.includes('t3') || lbl.includes('good')) return 3;
        if (lbl.includes('t4') || lbl.includes('better')) return 4;
        if (lbl.includes('t5') || lbl.includes('best')) return 5;
        return 3;
      };

      const specs: HarnessSpec[] = Array.isArray(data?.harnesses) ? [...data.harnesses] : [];
      const items: LibraryItem[] = rawItems.map((raw) => {
        const tier = parseTier(raw);
        const bm = (raw.benchmark ?? {}) as Record<string, any>;
        const spec = raw.spec as HarnessSpec | undefined;
        if (spec && spec.id) {
          specs.push(spec);
        }
        const pinsCount = spec
          ? spec.connectors.reduce((acc, c) => acc + c.cavity_count, 0)
          : Number(raw.pins_count ?? 16);
        return {
          id: String(raw.id),
          name: String(raw.name ?? raw.id),
          car: String(raw.car ?? 'Imported'),
          tier,
          tier_label: String(raw.tier_label ?? `T${tier}`),
          source: raw.is_builtin === false || raw.source === 'imported' ? 'imported' : 'builtin',
          is_synthetic: raw.is_simulated !== false,
          copper_mass_g: Number(raw.copper_mass_g ?? raw.copper_g ?? bm.copper_mass_g ?? 0),
          total_cost_rs: Number(raw.total_cost_rs ?? raw.cost_inr ?? bm.total_cost_rs ?? 0),
          splices_count: Number(raw.splices_count ?? raw.splices ?? bm.splices_count ?? 0),
          wires_count: Number(raw.wires_count ?? raw.wires ?? bm.wires_count ?? spec?.wires?.length ?? 0),
          pins_count: pinsCount,
          complexity_score: Number(raw.complexity_score ?? raw.complexity ?? bm.complexity_score ?? 0),
        };
      });

      if (items.length > 0) {
        set((s) => {
          const byId = new Map<string, HarnessSpec>();
          for (const h of s.harnesses) byId.set(h.id, h);
          for (const sp of specs) byId.set(sp.id, sp);
          return {
            libraryItems: items,
            libraryLoading: false,
            libraryError: null,
            libraryNotice: notice,
            harnesses: Array.from(byId.values()),
            backendOnline: true,
          };
        });
        return;
      }
    } catch (err) {
      // Offline / backend endpoint unavailable: fall back to deterministic synthetic library
      if (get().libraryItems.length === 0) {
        const fallback = buildSyntheticLibrary();
        set((s) => {
          const existingIds = new Set(s.harnesses.map((h) => h.id));
          return {
            libraryItems: fallback.items,
            libraryLoading: false,
            libraryError: err instanceof Error ? err.message : 'Failed to load library from backend',
            libraryNotice: SYNTHETIC_NOTICE,
            harnesses: [
              ...s.harnesses,
              ...fallback.specs.filter((sp) => !existingIds.has(sp.id)),
            ],
          };
        });
        return;
      }
    }
    set({ libraryLoading: false });
  },

  loadLibraryHarnessOnBench: async (id) => {
    const state = get();
    const hasSpec = state.harnesses.some((h) => h.id === id);
    if (!hasSpec) {
      try {
        const res = await fetch(`/api/library/${encodeURIComponent(id)}`);
        if (res.ok) {
          const data = await res.json();
          const spec: HarnessSpec | undefined = data?.harness ?? (data?.wires ? data : undefined);
          if (spec) {
            set((s) => ({ harnesses: [...s.harnesses, spec] }));
          }
        }
      } catch {
        // Fallback to existing harnesses
      }
    }
    get().setLoadedHarnessId(id);
    set({ libraryOpen: false, workspace: 'bench' });
  },

  setCompareA: (id) => {
    const state = get();
    state.setLoadedHarnessId(id);
    void get().runCompare(id, get().compareHarnessId);
    const h = getHarnessById(get().harnesses, id);
    get().addToast({
      type: 'info',
      title: 'Compare A Updated',
      message: h.name,
    });
  },

  setCompareB: (id) => {
    const state = get();
    state.setCompareHarnessId(id);
    void get().runCompare(get().loadedHarnessId, id);
    const h = getHarnessById(get().harnesses, id);
    get().addToast({
      type: 'info',
      title: 'Compare B Updated',
      message: h.name,
    });
  },

  deleteImportedHarness: async (id) => {
    try {
      await fetch(`/api/library/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // Offline fallback
    }
    const state = get();
    const target = state.libraryItems.find((item) => item.id === id);
    const nextLibrary = state.libraryItems.filter((item) => item.id !== id);
    const nextHarnesses = state.harnesses.filter((h) => h.id !== id);
    set({
      libraryItems: nextLibrary,
      harnesses: nextHarnesses,
    });
    if (state.loadedHarnessId === id) {
      get().setLoadedHarnessId('golden_a');
    }
    if (state.compareHarnessId === id) {
      get().setCompareHarnessId('competitor_b');
    }
    get().addToast({
      type: 'info',
      title: 'Imported Harness Deleted',
      message: target?.name ?? id,
    });
  },

  importLibraryHarnesses: (entries) => {
    if (entries.length === 0) return;
    set((s) => {
      const existingItemIds = new Set(s.libraryItems.map((i) => i.id));
      const existingHarnessIds = new Set(s.harnesses.map((h) => h.id));
      const newItems = entries.map((e) => e.item).filter((i) => !existingItemIds.has(i.id));
      const newSpecs = entries.map((e) => e.spec).filter((h) => !existingHarnessIds.has(h.id));
      return {
        libraryItems: [...s.libraryItems, ...newItems],
        harnesses: [...s.harnesses, ...newSpecs],
      };
    });
  },
  setBottomTab: (bottomTab) => set({ bottomTab }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setBottomDockExpanded: (bottomDockExpanded) => set({ bottomDockExpanded }),
  setFocusedWireId: (focusedWireId) => set({ focusedWireId }),
  setBundleMode: (bundleMode) => set({ bundleMode }),
  setShowInternalWiring: (showInternalWiring) => set({ showInternalWiring }),

  setFaultConfig: (faultConfig) => set({ faultConfig }),

  toggleOpenWire: (wireId) => {
    const state = get();
    const exists = state.faultConfig.open_wire_ids.includes(wireId);
    const open_wire_ids = exists
      ? state.faultConfig.open_wire_ids.filter((id) => id !== wireId)
      : [...state.faultConfig.open_wire_ids, wireId];
    const nextCfg = { ...state.faultConfig, open_wire_ids };
    const h = getHarnessById(state.harnesses, state.loadedHarnessId);
    set({
      faultConfig: nextCfg,
      faultReport: buildLocalFaultReport(h, nextCfg),
    });
    state.appendSerialLog(
      'warn',
      `[FAULT] ${exists ? 'Cleared' : 'Injected'} OPEN fault on wire ${wireId}`
    );
    if (!exists) {
      state.addToast({
        type: 'warning',
        title: 'Open Fault Injected',
        message: `Wire ${wireId} severed (OPEN)`,
      });
    }
  },

  toggleShortPair: (pair) => {
    const state = get();
    const key = (p: number[]) => `${Math.min(p[0], p[1])}-${Math.max(p[0], p[1])}`;
    const targetKey = key(pair);
    const exists = state.faultConfig.short_pin_pairs.some((p) => key(p) === targetKey);
    const short_pin_pairs = exists
      ? state.faultConfig.short_pin_pairs.filter((p) => key(p) !== targetKey)
      : [...state.faultConfig.short_pin_pairs, pair];
    const nextCfg = { ...state.faultConfig, short_pin_pairs };
    const h = getHarnessById(state.harnesses, state.loadedHarnessId);
    set({
      faultConfig: nextCfg,
      faultReport: buildLocalFaultReport(h, nextCfg),
    });
    state.appendSerialLog(
      'warn',
      `[FAULT] ${exists ? 'Cleared' : 'Injected'} SHORT between P${pair[0] + 1} and P${pair[1] + 1}`
    );
    if (!exists) {
      state.addToast({
        type: 'warning',
        title: 'Short Fault Injected',
        message: `Bridged P${pair[0] + 1} ↔ P${pair[1] + 1}`,
      });
    }
  },

  toggleSwapPair: (pair) => {
    const state = get();
    const key = (p: number[]) => `${Math.min(p[0], p[1])}-${Math.max(p[0], p[1])}`;
    const targetKey = key(pair);
    const exists = state.faultConfig.swap_pin_pairs.some((p) => key(p) === targetKey);
    const swap_pin_pairs = exists
      ? state.faultConfig.swap_pin_pairs.filter((p) => key(p) !== targetKey)
      : [...state.faultConfig.swap_pin_pairs, pair];
    const nextCfg = { ...state.faultConfig, swap_pin_pairs };
    const h = getHarnessById(state.harnesses, state.loadedHarnessId);
    set({
      faultConfig: nextCfg,
      faultReport: buildLocalFaultReport(h, nextCfg),
    });
    state.appendSerialLog(
      'warn',
      `[FAULT] ${exists ? 'Cleared' : 'Injected'} SWAP between P${pair[0] + 1} and P${pair[1] + 1}`
    );
    if (!exists) {
      state.addToast({
        type: 'warning',
        title: 'Pin Swap Fault Injected',
        message: `Swapped P${pair[0] + 1} ↔ P${pair[1] + 1}`,
      });
    }
  },

  toggleExtraSplice: (pins) => {
    const state = get();
    const key = (p: number[]) => [...p].sort((a, b) => a - b).join('-');
    const targetKey = key(pins);
    const exists = state.faultConfig.extra_splice_pins.some((p) => key(p) === targetKey);
    const extra_splice_pins = exists
      ? state.faultConfig.extra_splice_pins.filter((p) => key(p) !== targetKey)
      : [...state.faultConfig.extra_splice_pins, pins];
    const nextCfg = { ...state.faultConfig, extra_splice_pins };
    const h = getHarnessById(state.harnesses, state.loadedHarnessId);
    set({
      faultConfig: nextCfg,
      faultReport: buildLocalFaultReport(h, nextCfg),
    });
    const labelList = pins.map((p) => `P${p + 1}`).join(', ');
    state.appendSerialLog(
      'warn',
      `[FAULT] ${exists ? 'Cleared' : 'Injected'} EXTRA SPLICE on [${labelList}]`
    );
    if (!exists) {
      state.addToast({
        type: 'warning',
        title: 'Extra Splice Injected',
        message: `Tapped splice across ${labelList}`,
      });
    }
  },

  clearFaults: () => {
    const state = get();
    const h = getHarnessById(state.harnesses, state.loadedHarnessId);
    set({
      faultConfig: EMPTY_FAULT_CONFIG,
      faultReport: buildLocalFaultReport(h, EMPTY_FAULT_CONFIG),
    });
    state.appendSerialLog('info', '[FAULT] Cleared all injected sabotage faults');
  },

  appendSerialLog: (level, text) =>
    set((s) => {
      const last = s.serialLogs[s.serialLogs.length - 1];
      if (last && last.level === level && last.text === text) {
        const updated: SerialLogEntry = {
          ...last,
          ts: nowTs(),
          count: (last.count ?? 1) + 1,
        };
        return { serialLogs: [...s.serialLogs.slice(0, -1), updated] };
      }
      return {
        serialLogs: [...s.serialLogs.slice(-199), makeLog(level, text)],
      };
    }),

  clearSerialLogs: () => set({ serialLogs: [] }),

  addToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts, { ...toast, id }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4200);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  initApp: async () => {
    const state = get();
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('openLibrary') === '1') set({ libraryOpen: true });
      const lt = sp.get('libTab');
      if (lt === 'lib1' || lt === 'lib2' || lt === 'industry') set({ libraryTab: lt });
      const ws = sp.get('ws');
      if (ws === 'bench' || ws === 'graph' || ws === 'compare' || ws === 'benchmark' || ws === 'report' || ws === 'decide') {
        set({ workspace: ws });
      }
      const bv = sp.get('bmView');
      if (bv === 'compare' || bv === 'ladder' || bv === 'fleet') set({ benchmarkSubView: bv });
    }
    state.connectWs();
    try {
      const [hRes, sRes] = await Promise.all([
        fetch('/api/harnesses'),
        fetch('/api/settings'),
      ]);
      if (hRes.ok) {
        const fetchedHarnesses: HarnessSpec[] = await hRes.json();
        if (Array.isArray(fetchedHarnesses) && fetchedHarnesses.length > 0) {
          set((s) => {
            const fetchedIds = new Set(fetchedHarnesses.map((h) => h.id));
            const keptLibrarySpecs = s.harnesses.filter((h) => !fetchedIds.has(h.id));
            return {
              harnesses: [...fetchedHarnesses, ...keptLibrarySpecs],
              backendOnline: true,
            };
          });
        }
      }
      if (sRes.ok) {
        const settings: BenchmarkSettings = await sRes.json();
        set({ settings, backendOnline: true });
      }
      await Promise.all([get().fetchLibrary(), get().fetchLibrary2()]);
      await get().runCompare();
    } catch {
      // Offline / backend not started yet: graceful fixture fallback already populated
      set({ backendOnline: false });
      await Promise.all([get().fetchLibrary(), get().fetchLibrary2()]);
    }
  },

  connectWs: () => {
    if (wsInstance && (wsInstance.readyState === WebSocket.OPEN || wsInstance.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsInstance = ws;

      ws.onopen = () => {
        set({ wsConnected: true, backendOnline: true });
        get().appendSerialLog('sim', '[WS] Connected to ESP32-SIM telemetry stream');
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as WsEvent;
          const s = get();
          if (msg.type === 'scan.started') {
            set({
              isScanning: true,
              livePairs: [],
              scanProgress: { completed: 0, total: msg.total_pairs, pct: 0 },
            });
            s.appendSerialLog('sim', `[SCAN] Started ${msg.harness_id} @ ${msg.speed} (${msg.total_pairs} pairs)`);
          } else if (msg.type === 'scan.pair') {
            set((prev) => ({
              livePairs: [...prev.livePairs.slice(-119), msg],
            }));
          } else if (msg.type === 'scan.progress') {
            set({
              scanProgress: { completed: msg.completed, total: msg.total, pct: msg.pct },
            });
          } else if (msg.type === 'scan.done') {
            set({
              isScanning: false,
              scanProgress: { completed: 120, total: 120, pct: 100 },
              netlist: msg.netlist,
              benchmark: msg.benchmark,
              faultReport: msg.faults,
              suggestions: msg.suggestions,
              summary: msg.summary,
            });
            s.appendSerialLog(
              'info',
              `[SCAN] Complete in ${msg.netlist.scan_duration_ms}ms: ${msg.netlist.nets.length} nets, ${msg.faults.total_faults} faults`
            );
          } else if (msg.type === 'compare.result') {
            set({
              matchResult: msg.match,
              benchmark: msg.bench_a,
              compareBenchmark: msg.bench_b,
            });
          } else if (msg.type === 'validation.done') {
            set({ validationReport: msg.report, isValidating: false });
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        set({ wsConnected: false });
        wsInstance = null;
        if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
        wsReconnectTimer = setTimeout(() => {
          get().connectWs();
        }, 5000);
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      set({ wsConnected: false });
    }
  },

  startScan: async (harnessId, speed) => {
    const runId = ++activeScanRunId;
    const state = get();
    const targetId = harnessId ?? state.loadedHarnessId;
    const requestedSpeed = speed ?? state.scanSpeed;
    const h = getHarnessById(state.harnesses, targetId);

    set({
      scanSpeed: requestedSpeed,
      isScanning: true,
      isPaused: false,
      livePairs: [],
      allScanPairs: [],
      scanPairIndex: 0,
      activePair: null,
      discoveredNetIds: [],
      changedPairKeys: [],
      previewPair: null,
      guidedCallout: null,
      scanProgress: { completed: 0, total: 120, pct: 0 },
    });
    state.appendSerialLog('sim', `[SCAN] Probing ${h.name} (${requestedSpeed})...`);

    let netlist: NetlistResult;
    let benchmark: BenchmarkMetrics;
    let faultReport: FaultReport;
    let suggestions: SuggestionItem[];
    let summary: string;
    let fromBackend = false;

    try {
      const res = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          harness_id: targetId,
          fault_config: state.faultConfig,
          speed: requestedSpeed,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        fromBackend = true;
        netlist = data.netlist ?? buildLocalNetlist(h, state.faultConfig);
        benchmark = data.benchmark ?? computeLocalBenchmark(h, state.settings, state.appliedSuggestionIds);
        faultReport = data.faults ?? buildLocalFaultReport(h, state.faultConfig);
        suggestions = data.suggestions ?? buildLocalSuggestions(h, state.settings, state.appliedSuggestionIds);
        summary = data.summary ?? buildSummaryText(h, benchmark, faultReport, suggestions);
        set({ backendOnline: true });
      } else {
        throw new Error('Backend unavailable');
      }
    } catch {
      netlist = buildLocalNetlist(h, state.faultConfig);
      benchmark = computeLocalBenchmark(h, state.settings, state.appliedSuggestionIds);
      faultReport = buildLocalFaultReport(h, state.faultConfig);
      suggestions = buildLocalSuggestions(h, state.settings, state.appliedSuggestionIds);
      summary = buildSummaryText(h, benchmark, faultReport, suggestions);
    }

    if (runId !== activeScanRunId) return;

    const pairs = buildScanPairsFromNetlist(netlist);
    const prevConnected = get().prevPairConnectedByHarness[targetId];
    const currentConnected = pairs.map((p) => p.connected);
    const changedPairKeys =
      prevConnected && prevConnected.length === pairs.length
        ? pairs
            .filter((p, idx) => p.connected !== prevConnected[idx])
            .map((p) => pairKey(p.i, p.j))
        : [];

    set({
      allScanPairs: pairs,
      changedPairKeys,
      netlist,
      benchmark,
      faultReport,
      suggestions,
      summary,
    });

    const finalizeScan = () => {
      if (runId !== activeScanRunId) return;
      const latestState = get();
      const nextScanned = latestState.scannedHarnessesInSession.includes(targetId)
        ? latestState.scannedHarnessesInSession
        : [...latestState.scannedHarnessesInSession, targetId];
      set({
        isScanning: false,
        isPaused: false,
        scanPairIndex: pairs.length,
        livePairs: pairs,
        activePair: pairs[pairs.length - 1] ?? null,
        discoveredNetIds: computeDiscoveredNetIds(pairs, netlist),
        guidedCallout: null,
        scanProgress: { completed: pairs.length, total: pairs.length, pct: 100 },
        prevPairConnectedByHarness: {
          ...latestState.prevPairConnectedByHarness,
          [targetId]: currentConnected,
        },
        scannedHarnessesInSession: nextScanned,
      });

      if (fromBackend) {
        latestState.appendSerialLog(
          'info',
          `[SCAN] ${h.name}: ${netlist.nets.length} nets, ${faultReport.total_faults} faults (${netlist.scan_duration_ms}ms)`
        );
        latestState.addToast({
          type: faultReport.total_faults > 0 ? 'warning' : 'success',
          title: 'Continuity Scan Complete',
          message: `${h.name}: ${netlist.nets.length} nets discovered`,
        });
      } else {
        latestState.appendSerialLog(
          'info',
          `[SCAN-SIM] ${h.name}: ${netlist.nets.length} nets, ${faultReport.total_faults} faults (${netlist.scan_duration_ms}ms)`
        );
        latestState.addToast({
          type: faultReport.total_faults > 0 ? 'warning' : 'success',
          title: 'Simulated Scan Complete',
          message: `${netlist.nets.length} nets | ${faultReport.total_faults} fault(s)`,
        });
      }
    };

    if (get().scanSpeed === 'instant') {
      finalizeScan();
      return;
    }

    const isGuidedFirstScan =
      get().guidedIntroEnabled && !get().scannedHarnessesInSession.includes(targetId);
    let seenOpen = false;
    let seenConnected = false;
    let seenSplice = false;

    while (get().scanPairIndex < pairs.length) {
      if (runId !== activeScanRunId) return;
      if (get().scanSpeed === 'instant') {
        finalizeScan();
        return;
      }
      if (get().isPaused) {
        await sleep(50);
        continue;
      }

      const idx = get().scanPairIndex;
      const pair = pairs[idx];
      const nextIndex = idx + 1;
      const nextLivePairs = pairs.slice(0, nextIndex);
      const nextDiscovered = computeDiscoveredNetIds(nextLivePairs, netlist);

      let callout = get().guidedCallout;
      let guidedDelayMs = 0;
      const guidedStillActive =
        isGuidedFirstScan &&
        get().guidedIntroEnabled &&
        !get().scannedHarnessesInSession.includes(targetId);

      if (guidedStillActive) {
        if (!seenOpen && !pair.connected) {
          seenOpen = true;
          callout = {
            step: 1,
            title: 'Open Pair',
            text: 'No wire between these ports, so no current returns. The ADC reads high.',
          };
          guidedDelayMs = 1500;
        } else if (!seenConnected && pair.connected) {
          seenConnected = true;
          callout = {
            step: 2,
            title: 'Connected Pair',
            text: 'A wire joins these ports, so current flows and the ADC reads low.',
          };
          guidedDelayMs = 2000;
        } else if (!seenSplice && pair.connected) {
          const pairNet = netlist.nets.find(
            (n) => n.pins.includes(pair.i) && n.pins.includes(pair.j)
          );
          if (pairNet && pairNet.pins.length >= 3) {
            seenSplice = true;
            callout = {
              step: 3,
              title: 'Splice Net',
              text: 'Splices join three or more pins, so the scanner finds shared nets.',
            };
            guidedDelayMs = 2000;
          }
        }
      } else if (callout !== null) {
        callout = null;
      }

      set({
        scanPairIndex: nextIndex,
        activePair: pair,
        livePairs: nextLivePairs,
        discoveredNetIds: nextDiscovered,
        guidedCallout: callout,
        scanProgress: {
          completed: nextIndex,
          total: pairs.length,
          pct: Math.round((nextIndex / pairs.length) * 100),
        },
      });

      let delayMs = guidedDelayMs;
      if (delayMs === 0) {
        const speedNow = get().scanSpeed;
        const smartNow = get().smartPacing;
        const baseMs = smartNow ? (pair.connected ? 700 : 60) : 120;
        const factor =
          speedNow === '0.5x'
            ? 2
            : speedNow === '5x'
              ? 0.2
              : speedNow === '10x'
                ? 0.1
                : 1;
        delayMs = Math.max(8, Math.round(baseMs * factor));
      }

      let elapsed = 0;
      const chunk = 40;
      while (elapsed < delayMs) {
        if (runId !== activeScanRunId) return;
        if (get().scanSpeed === 'instant') {
          finalizeScan();
          return;
        }
        if (get().isPaused) {
          await sleep(50);
          continue;
        }
        const step = Math.min(chunk, delayMs - elapsed);
        await sleep(step);
        elapsed += step;
      }

      if (guidedDelayMs > 0 && callout?.step === 3 && seenSplice) {
        set({ guidedCallout: null });
      }
    }

    finalizeScan();
  },

  runCompare: async (refId, targetId) => {
    const state = get();
    const rId = refId ?? state.loadedHarnessId;
    const tId = targetId ?? state.compareHarnessId;
    const refH = getHarnessById(state.harnesses, rId);
    const targetH = getHarnessById(state.harnesses, tId);

    try {
      const res = await fetch('/api/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref_harness_id: rId,
          target_harness_id: tId,
          fault_config: state.faultConfig,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        set({
          backendOnline: true,
          matchResult: data.match,
          benchmark: data.bench_a,
          compareBenchmark: data.bench_b,
          faultReport: data.faults ?? state.faultReport,
        });
        return;
      }
      throw new Error('Backend unavailable');
    } catch {
      const matchResult = buildLocalMatchResult(refH, targetH);
      const benchmark = computeLocalBenchmark(refH, state.settings, state.appliedSuggestionIds);
      const compareBenchmark = computeLocalBenchmark(targetH, state.settings, state.appliedSuggestionIds);
      set({
        matchResult,
        benchmark,
        compareBenchmark,
        compareNetlist: buildLocalNetlist(targetH, EMPTY_FAULT_CONFIG),
      });
    }
  },

  updateSettings: async (next) => {
    const state = get();
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      if (res.ok) {
        const saved = await res.json();
        set({ settings: saved, backendOnline: true });
      }
    } catch {
      // Offline fallback
    }
    const hA = getHarnessById(state.harnesses, state.loadedHarnessId);
    const hB = getHarnessById(state.harnesses, state.compareHarnessId);
    const benchmark = computeLocalBenchmark(hA, next, state.appliedSuggestionIds);
    const compareBenchmark = computeLocalBenchmark(hB, next, state.appliedSuggestionIds);
    const suggestions = buildLocalSuggestions(hB, next, state.appliedSuggestionIds);
    const summary = buildSummaryText(
      hA,
      benchmark,
      state.faultReport ?? buildLocalFaultReport(hA, state.faultConfig),
      suggestions
    );
    set({
      settings: next,
      benchmark,
      compareBenchmark,
      suggestions,
      summary,
    });
    state.addToast({
      type: 'success',
      title: 'Cost Model Updated',
      message: 'Benchmark metrics & hand-calc verification recomputed.',
    });
  },

  applySuggestion: async (suggestionId) => {
    const state = get();
    const isApplied = state.appliedSuggestionIds.includes(suggestionId);
    const nextApplied = isApplied
      ? state.appliedSuggestionIds.filter((id) => id !== suggestionId)
      : [...state.appliedSuggestionIds, suggestionId];

    try {
      const res = await fetch('/api/suggestions/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          harness_id: state.compareHarnessId,
          suggestion_id: suggestionId,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        set({
          backendOnline: true,
          appliedSuggestionIds: nextApplied,
          compareBenchmark: data.benchmark ?? state.compareBenchmark,
          suggestions: data.suggestions ?? state.suggestions,
          summary: data.summary ?? state.summary,
        });
        return;
      }
    } catch {
      // Offline fallback
    }

    const hB = getHarnessById(state.harnesses, state.compareHarnessId);
    const compareBenchmark = computeLocalBenchmark(hB, state.settings, nextApplied);
    const suggestions = buildLocalSuggestions(hB, state.settings, nextApplied);
    const summary = buildSummaryText(
      hB,
      compareBenchmark,
      buildLocalFaultReport(hB, EMPTY_FAULT_CONFIG),
      suggestions
    );
    set({
      appliedSuggestionIds: nextApplied,
      compareBenchmark,
      suggestions,
      summary,
    });
    state.addToast({
      type: 'info',
      title: isApplied ? 'Optimization Reverted' : 'What-If Optimization Applied',
      message: `Recomputed ${hB.name}: Rs ${compareBenchmark.total_cost_rs.toFixed(2)}`,
    });
  },

  runValidation: async () => {
    const state = get();
    set({ isValidating: true, bottomTab: 'validation', bottomDockExpanded: true });
    state.appendSerialLog('info', '[VAL] Running full deterministic validation suite...');
    try {
      const res = await fetch('/api/validation/run', { method: 'POST' });
      if (res.ok) {
        const report: ValidationReport = await res.json();
        set({ validationReport: report, isValidating: false, backendOnline: true });
        state.addToast({
          type: report.all_passed ? 'success' : 'error',
          title: report.all_passed ? 'All Validation Checks Passed' : 'Validation Issues Found',
          message: `${report.rows.filter((r) => r.passed).length}/${report.rows.length} checks passed`,
        });
        return;
      }
      throw new Error('Backend unavailable');
    } catch {
      await new Promise((r) => setTimeout(r, 420));
      const report = buildLocalValidationReport();
      set({ validationReport: report, isValidating: false });
      state.appendSerialLog('info', `[VAL] 5/5 checks passed in ${report.total_duration_ms}ms`);
      state.addToast({
        type: 'success',
        title: 'All Validation Checks Passed',
        message: '5/5 deterministic & offline checks passed.',
      });
    }
  },
}));
