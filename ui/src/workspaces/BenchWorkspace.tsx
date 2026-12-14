import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Cable,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  GitBranchPlus,
  History,
  Layers,
  Library,
  Maximize2,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { WireSpec } from '@contracts/types';
import { getHarnessTotalPins } from '../store/iso6722';
import { type ScanSpeed, useAppStore } from '../store/useAppStore';
import {
  type SabotageTool,
  countActiveFaults,
  formatPortLabel,
  getCavityLabel,
  normalizeHarnesses,
  pairKey,
} from '../bench/benchUtils';
import { ScannerRigSvg } from '../bench/ScannerRigSvg';

const SABOTAGE_TOOLS: {
  id: SabotageTool;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'NONE',
    label: 'Inspect',
    hint: 'Click wire or cavity to inspect net · Shift+Click 2 wires to short',
    icon: MousePointer2,
  },
  {
    id: 'OPEN',
    label: 'Cut Wire',
    hint: 'Click any wire to sever it (OPEN fault)',
    icon: Scissors,
  },
  {
    id: 'SHORT',
    label: 'Short',
    hint: 'Click 2 wires or 2 pins to bridge (SHORT fault)',
    icon: Zap,
  },
  {
    id: 'SWAP',
    label: 'Swap Pins',
    hint: 'Click 2 pins or cavities to swap (SWAP fault)',
    icon: ArrowLeftRight,
  },
  {
    id: 'EXTRA_SPLICE',
    label: 'Splice',
    hint: 'Click 2 wires to tap an extra splice (EXTRA_SPLICE fault)',
    icon: GitBranchPlus,
  },
];

const SPEED_OPTIONS: { id: ScanSpeed; label: string }[] = [
  { id: '0.5x', label: '0.5x' },
  { id: '1x', label: '1x' },
  { id: '5x', label: '5x' },
  { id: '10x', label: '10x' },
  { id: 'instant', label: 'Instant' },
];

export const BenchWorkspace: React.FC = () => {
  const {
    harnesses,
    loadedHarnessId,
    netlist,
    faultConfig,
    scanSpeed,
    smartPacing,
    isScanning,
    isPaused,
    allScanPairs,
    scanPairIndex,
    activePair,
    discoveredNetIds,
    changedPairKeys,
    guidedCallout,
    presenterMode,
    setLoadedHarnessId,
    setLibraryOpen,
    setScanSpeed,
    setSmartPacing,
    setBottomTab,
    startScan,
    togglePause,
    stepForward,
    stepBackward,
    replayLastDifference,
    skipGuidedIntro,
    toggleOpenWire,
    toggleShortPair,
    toggleSwapPair,
    toggleExtraSplice,
    clearFaults,
    extractLibrary2Section,
  } = useAppStore();

  const [isUnplugged, setIsUnplugged] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [sabotageTool, setSabotageTool] = useState<SabotageTool>('NONE');
  const [pendingShortWire, setPendingShortWire] = useState<WireSpec | null>(null);
  const [pendingSwapPin, setPendingSwapPin] = useState<number | null>(null);
  const [pendingSpliceWire, setPendingSpliceWire] = useState<WireSpec | null>(null);
  const [isDragOverRig, setIsDragOverRig] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);

  // Canvas view toggles
  const [bundleMode, setBundleMode] = useState(false);
  const [showInternalWiring, setShowInternalWiring] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);

  const harnessList = useMemo(() => normalizeHarnesses(harnesses), [harnesses]);
  const activeHarness = useMemo(
    () => harnessList.find((h) => h.id === loadedHarnessId) ?? null,
    [harnessList, loadedHarnessId]
  );
  const activeFaultsCount = useMemo(
    () => countActiveFaults(faultConfig),
    [faultConfig]
  );

  const totalPins = useMemo(() => getHarnessTotalPins(activeHarness), [activeHarness]);
  const isTooManyPins = !isUnplugged && totalPins > 16;

  const [extractConnA, setExtractConnA] = useState<string>('');
  const [extractConnB, setExtractConnB] = useState<string>('');
  const [extractingSection, setExtractingSection] = useState(false);

  useEffect(() => {
    const conns = activeHarness?.connectors ?? [];
    setExtractConnA(conns[0]?.id ?? '');
    setExtractConnB(conns[1]?.id ?? conns[0]?.id ?? '');
  }, [activeHarness]);

  const resetPending = useCallback(() => {
    setPendingShortWire(null);
    setPendingSwapPin(null);
    setPendingSpliceWire(null);
  }, []);

  const handleSelectHarness = (id: string | 'empty') => {
    resetPending();
    if (id === 'empty') {
      setIsUnplugged(true);
      setHasScanned(false);
      return;
    }
    setIsUnplugged(false);
    setHasScanned(false);
    setLoadedHarnessId(id);
  };

  const handleRunScan = useCallback(async () => {
    if (isUnplugged || isScanning || isTooManyPins) return;
    await startScan(loadedHarnessId, scanSpeed);
    setHasScanned(true);
  }, [isUnplugged, isScanning, isTooManyPins, startScan, loadedHarnessId, scanSpeed]);

  const canStep = allScanPairs.length > 0 && (isPaused || !isScanning);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (isScanning) {
          togglePause();
        } else if (!isUnplugged) {
          void handleRunScan();
        }
      } else if (e.code === 'ArrowRight' && canStep) {
        e.preventDefault();
        stepForward();
      } else if (e.code === 'ArrowLeft' && canStep) {
        e.preventDefault();
        stepBackward();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isScanning, isUnplugged, canStep, togglePause, handleRunScan, stepForward, stepBackward]);

  const captionInfo = useMemo(() => {
    if (!activePair) {
      return {
        tone: 'muted' as const,
        text: 'Ready to scan — click Scan or press Space to probe 120 pin pairs',
      };
    }
    const pA = `P${activePair.i + 1}`;
    const pB = `P${activePair.j + 1}`;
    const key = pairKey(activePair.i, activePair.j);
    if (changedPairKeys.includes(key)) {
      return {
        tone: 'changed' as const,
        text: `Pair ${pA}-${pB} changed since the reference (${activePair.connected ? 'now CONNECTED' : 'now OPEN'}, ${activePair.adc} counts)`,
      };
    }
    if (activePair.connected) {
      const cavA = getCavityLabel(activePair.i, activeHarness);
      const cavB = getCavityLabel(activePair.j, activeHarness);
      const rText =
        activePair.resistance_ohm < 1
          ? `${Math.round(activePair.resistance_ohm * 1000)} mOhm`
          : `${activePair.resistance_ohm.toFixed(2)} Ohm`;
      const netObj = netlist?.nets.find(
        (n) => n.pins.includes(activePair.i) && n.pins.includes(activePair.j)
      );
      const netLabel = netObj ? `${netObj.id} ${netObj.circuit_name}` : 'UNKNOWN';
      return {
        tone: 'connected' as const,
        text: `Driving ${pA}, sensing ${pB}: current flows ${cavA} -> ${cavB}, ${rText}, CONNECTED (net ${netLabel})`,
      };
    }
    return {
      tone: 'muted' as const,
      text: `Driving ${pA}, sensing ${pB}: no path, reads ${activePair.adc} counts, OPEN`,
    };
  }, [activePair, changedPairKeys, activeHarness, netlist]);

  const handleSelectTool = (tool: SabotageTool) => {
    setSabotageTool(tool);
    resetPending();
  };

  const handleClearFaults = () => {
    clearFaults();
    resetPending();
  };

  const handleApplyPreset = (preset: 'short_p2_p3' | 'swap_p4_p5' | 'extra_splice') => {
    if (preset === 'short_p2_p3') {
      toggleShortPair([1, 2]);
    } else if (preset === 'swap_p4_p5') {
      toggleSwapPair([3, 4]);
    } else if (preset === 'extra_splice') {
      toggleExtraSplice([0, 4, 11]);
    }
    setPresetsOpen(false);
  };

  const handleWireClick = useCallback(
    (wire: WireSpec, shiftKey: boolean) => {
      if (sabotageTool === 'SHORT' || (sabotageTool === 'NONE' && shiftKey)) {
        if (!pendingShortWire) {
          setPendingShortWire(wire);
        } else if (pendingShortWire.id !== wire.id) {
          toggleShortPair([pendingShortWire.from_pin, wire.from_pin]);
          setPendingShortWire(null);
        } else {
          setPendingShortWire(null);
        }
        return;
      }

      if (sabotageTool === 'OPEN') {
        toggleOpenWire(wire.id);
        return;
      }

      if (sabotageTool === 'EXTRA_SPLICE') {
        if (!pendingSpliceWire) {
          setPendingSpliceWire(wire);
        } else if (pendingSpliceWire.id !== wire.id) {
          toggleExtraSplice([pendingSpliceWire.from_pin, wire.from_pin]);
          setPendingSpliceWire(null);
        } else {
          setPendingSpliceWire(null);
        }
      }
    },
    [
      sabotageTool,
      pendingShortWire,
      pendingSpliceWire,
      toggleOpenWire,
      toggleShortPair,
      toggleExtraSplice,
    ]
  );

  const handlePinClick = useCallback(
    (pin: number) => {
      if (sabotageTool === 'SWAP') {
        if (pendingSwapPin === null) {
          setPendingSwapPin(pin);
        } else if (pendingSwapPin !== pin) {
          toggleSwapPair([pendingSwapPin, pin]);
          setPendingSwapPin(null);
        } else {
          setPendingSwapPin(null);
        }
        return;
      }

      if (sabotageTool === 'SHORT') {
        if (pendingSwapPin === null) {
          setPendingSwapPin(pin);
        } else if (pendingSwapPin !== pin) {
          toggleShortPair([pendingSwapPin, pin]);
          setPendingSwapPin(null);
        } else {
          setPendingSwapPin(null);
        }
      }
    },
    [sabotageTool, pendingSwapPin, toggleSwapPair, toggleShortPair]
  );

  // Active workflow step: 1 = Plug in harness, 2 = Scan, 3 = Review netlist
  const activeStep: 1 | 2 | 3 = isUnplugged ? 1 : hasScanned && !isScanning ? 3 : 2;

  const pendingHint = useMemo(() => {
    if (pendingShortWire) {
      return `Shorting ${pendingShortWire.id} (${pendingShortWire.circuit_name}) → Click 2nd wire`;
    }
    if (pendingSpliceWire) {
      return `Splicing ${pendingSpliceWire.id} (${pendingSpliceWire.circuit_name}) → Click 2nd wire`;
    }
    if (pendingSwapPin !== null) {
      return `${formatPortLabel(pendingSwapPin)} selected → Click 2nd pin`;
    }
    return null;
  }, [pendingShortWire, pendingSpliceWire, pendingSwapPin]);

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-[#0D1219] text-slate-100 p-2.5 gap-2">
      {/* Slim Step Strip + Primary Scan Control */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#131A24] px-3 py-1.5">
        <div className="flex items-center gap-2 text-xs font-medium">
          {[
            { step: 1 as const, label: '① Plug in harness' },
            { step: 2 as const, label: '② Scan' },
            { step: 3 as const, label: '③ Review netlist' },
          ].map((item, idx) => {
            const isActive = activeStep === item.step;
            const isDone = activeStep > item.step;
            return (
              <React.Fragment key={item.step}>
                {idx > 0 && <span className="text-slate-600">→</span>}
                <button
                  type="button"
                  onClick={() => {
                    if (item.step === 3) setBottomTab('netlist');
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#4C8DFF]/20 text-[#93C5FD] border border-[#4C8DFF]/60'
                      : isDone
                        ? 'text-[#3DDC97] bg-[#3DDC97]/10 border border-[#3DDC97]/30'
                        : 'text-[#9AA7B8] border border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              </React.Fragment>
            );
          })}

          {pendingHint && (
            <span className="ml-2 px-2.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-mono">
              {pendingHint}
            </span>
          )}
        </div>

        {/* Primary Scan button + Speed control + Pacing & Replay controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-md border border-slate-700 bg-[#0D1219] p-0.5">
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScanSpeed(opt.id)}
                title={`Set scan speed to ${opt.label}`}
                className={`px-2 py-1 rounded text-xs font-mono font-medium transition-colors cursor-pointer ${
                  scanSpeed === opt.id
                    ? 'bg-slate-700 text-white'
                    : 'text-[#9AA7B8] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSmartPacing(!smartPacing)}
            title="Smart pacing slows down on connected pairs (700ms) and breezes past open pairs (60ms)"
            className={`flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
              smartPacing
                ? 'bg-[#3DDC97]/15 border-[#3DDC97]/50 text-[#3DDC97]'
                : 'bg-[#0D1219] border-slate-700 text-[#9AA7B8] hover:text-white'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>Smart pacing</span>
          </button>

          <button
            type="button"
            disabled={!isScanning}
            onClick={togglePause}
            title="Pause or Resume scan (Space)"
            className="flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#0D1219] hover:border-slate-500 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-[#E6EAF0] transition-colors cursor-pointer"
          >
            {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span>{isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <div className="flex items-center rounded-md border border-slate-700 bg-[#0D1219] p-0.5">
            <button
              type="button"
              disabled={!canStep || scanPairIndex <= 0}
              onClick={stepBackward}
              title="Step back one pair (Left Arrow)"
              className="p-1 rounded text-[#9AA7B8] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canStep || scanPairIndex >= allScanPairs.length}
              onClick={stepForward}
              title="Step forward one pair (Right Arrow)"
              className="p-1 rounded text-[#9AA7B8] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {changedPairKeys.length > 0 && (
            <button
              type="button"
              onClick={replayLastDifference}
              title={`Replay last changed pair (${changedPairKeys.length} difference(s) vs previous scan)`}
              className="flex items-center gap-1 px-2 py-1 rounded-md border border-[#FF5470]/50 bg-[#FF5470]/15 hover:bg-[#FF5470]/25 text-[#FF5470] text-xs font-medium transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              <span>Replay last difference</span>
            </button>
          )}

          {isTooManyPins ? (
            <span className="rounded-md border border-[#FFB020]/50 bg-[#FFB020]/15 px-3 py-1.5 text-xs font-mono font-semibold text-[#FFB020]">
              Analysis mode ({totalPins}p &gt; 16p)
            </span>
          ) : (
            <button
              type="button"
              disabled={isUnplugged || isScanning}
              onClick={handleRunScan}
              title={
                isUnplugged
                  ? 'Plug in a harness from the bin before scanning'
                  : 'Run 16-channel continuity scan (Space)'
              }
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#4C8DFF] hover:bg-[#3B7DF0] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{isScanning ? (isPaused ? 'Paused' : 'Scanning…') : 'Scan'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Caption Strip & Progress */}
      <div
        className={`shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
          captionInfo.tone === 'changed'
            ? 'border-[#FF5470]/50 bg-[#FF5470]/10 text-[#FF5470]'
            : captionInfo.tone === 'connected'
              ? 'border-[#3DDC97]/35 bg-[#3DDC97]/10 text-[#3DDC97]'
              : 'border-slate-800 bg-[#131A24] text-[#9AA7B8]'
        }`}
      >
        <div
          className={`font-mono truncate min-w-0 flex-1 ${
            presenterMode ? 'text-[15px] font-semibold' : 'text-xs'
          }`}
          title={captionInfo.text}
        >
          {captionInfo.text}
        </div>

        <div className="flex items-center gap-3 shrink-0 font-mono text-[11px] text-[#9AA7B8]">
          <span>
            Pair <strong className="text-[#E6EAF0] font-mono-num">{scanPairIndex}</strong> of{' '}
            <strong className="text-[#E6EAF0] font-mono-num">{allScanPairs.length || 120}</strong>
          </span>
          <div className="w-24 h-1.5 rounded-full bg-[#0D1219] border border-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#3DDC97] transition-all duration-100"
              style={{
                width: `${Math.round((scanPairIndex / (allScanPairs.length || 120)) * 100)}%`,
              }}
            />
          </div>
          <span className="text-[#E6EAF0]">
            Driving {activePair ? `P${activePair.i + 1}` : '—'}
          </span>
          <span>
            Nets found{' '}
            <strong className="text-[#3DDC97] font-mono-num">
              {discoveredNetIds.length}/{netlist?.nets.length ?? 0}
            </strong>
          </span>
        </div>
      </div>

      {/* Bench Toolbar: Library + Current Harness Chip + Sabotage Tools + Presets + View Controls */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#131A24] px-3 py-1.5">
        {/* Library Button + Current Harness Chip + Quick Fixture/Empty Toggle */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            title="Open 5-car × 5-tier Harness Library"
            className="flex items-center gap-1.5 rounded-md bg-[#22D3EE] px-2.5 py-1 text-xs font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 transition-colors cursor-pointer shrink-0"
          >
            <Library className="w-3.5 h-3.5" />
            <span>Library</span>
          </button>

          <div
            className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0D1219] px-2.5 py-1 text-xs font-mono truncate max-w-[230px]"
            title={activeHarness?.name ?? 'No harness plugged in'}
          >
            <Cable className="w-3.5 h-3.5 text-[#3DDC97] shrink-0" />
            <span className="truncate font-semibold text-[#E6EAF0]">
              {isUnplugged ? 'Empty Bench' : activeHarness?.name ?? loadedHarnessId}
            </span>
          </div>

          <div className="flex items-center rounded-md border border-slate-700 bg-[#0D1219] p-0.5 shrink-0">
            {(['golden_a', 'competitor_b'] as const).map((fid) => {
              const isLoaded = !isUnplugged && loadedHarnessId === fid;
              const label = fid === 'golden_a' ? 'Golden A' : 'Comp B';
              return (
                <button
                  key={fid}
                  type="button"
                  onClick={() => handleSelectHarness(fid)}
                  className={`px-2 py-0.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                    isLoaded
                      ? 'bg-[#4C8DFF]/25 text-white'
                      : 'text-[#9AA7B8] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => handleSelectHarness('empty')}
              title="Unload harness to view empty workbench state"
              className={`px-2 py-0.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                isUnplugged
                  ? 'bg-slate-700 text-white'
                  : 'text-[#9AA7B8] hover:text-white'
              }`}
            >
              Empty
            </button>
          </div>
        </div>

        {/* Sabotage Toolbar + Presets + Reset faults */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center rounded-md border border-slate-700 bg-[#0D1219] p-0.5 gap-0.5">
            {SABOTAGE_TOOLS.map((tool) => {
              const Icon = tool.icon;
              const active = sabotageTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => handleSelectTool(tool.id)}
                  title={tool.hint}
                  className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors ${
                    active
                      ? tool.id === 'NONE'
                        ? 'bg-[#4C8DFF]/25 text-[#93C5FD]'
                        : 'bg-rose-500/25 text-rose-200'
                      : 'text-[#9AA7B8] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{tool.label}</span>
                </button>
              );
            })}
          </div>

          {/* Presets Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setPresetsOpen((v) => !v)}
              title="Inject preset fault scenarios"
              className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-700 bg-[#0D1219] hover:border-slate-500 text-xs font-medium text-[#9AA7B8] hover:text-white transition-colors"
            >
              <span>Presets</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {presetsOpen && (
              <div
                className="absolute right-0 mt-1 w-44 rounded-md border border-slate-700 bg-[#1B2431] shadow-xl z-30 py-1"
                onMouseLeave={() => setPresetsOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => handleApplyPreset('short_p2_p3')}
                  className="w-full text-left px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700/70"
                >
                  Short P2↔P3
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyPreset('swap_p4_p5')}
                  className="w-full text-left px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700/70"
                >
                  Swap P4↔P5
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyPreset('extra_splice')}
                  className="w-full text-left px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700/70"
                >
                  Extra Splice
                </button>
              </div>
            )}
          </div>

          {/* Small Reset faults button */}
          <button
            type="button"
            disabled={activeFaultsCount === 0}
            onClick={handleClearFaults}
            title="Reset all injected sabotage faults"
            className="flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#0D1219] hover:border-rose-500/60 hover:text-rose-200 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-[#9AA7B8] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset faults{activeFaultsCount > 0 ? ` (${activeFaultsCount})` : ''}</span>
          </button>
        </div>

        {/* View Controls: Bundle/Expanded, Internal wiring, Fit */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBundleMode((v) => !v)}
            title="Toggle between Expanded wires and Bundled loom view"
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              bundleMode
                ? 'bg-[#4C8DFF]/20 border-[#4C8DFF] text-white'
                : 'bg-[#0D1219] border-slate-700 text-[#9AA7B8] hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{bundleMode ? 'Bundle' : 'Expanded'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInternalWiring((v) => !v)}
            title="Show or hide 16 individual internal scanner channels"
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
              showInternalWiring
                ? 'bg-[#4C8DFF]/20 border-[#4C8DFF] text-white'
                : 'bg-[#0D1219] border-slate-700 text-[#9AA7B8] hover:text-white'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Internal wiring</span>
          </button>

          <button
            type="button"
            onClick={() => setFitTrigger((n) => n + 1)}
            title="Fit scanner and harness to canvas"
            className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-700 bg-[#0D1219] hover:border-slate-500 text-xs font-medium text-[#9AA7B8] hover:text-white transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Fit</span>
          </button>
        </div>
      </div>

      {/* Sub-Harness Extractor Banner (>16 pins) */}
      {isTooManyPins && activeHarness && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FFB020]/55 bg-[#FFB020]/10 px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="rounded border border-[#FFB020]/50 bg-[#0D1219] px-2 py-0.5 font-mono font-semibold text-[#FFB020]">
              {totalPins} pins
            </span>
            <span className="font-medium text-[#E6EAF0]">
              Too many test points for the 16-port scanner. Pick a section to scan.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={extractingSection}
              onClick={async () => {
                setExtractingSection(true);
                await extractLibrary2Section(activeHarness.id);
                setExtractingSection(false);
              }}
              className="rounded bg-[#FFB020] px-2.5 py-1 text-xs font-semibold text-[#0E1116] hover:bg-[#FFB020]/90 disabled:opacity-50 cursor-pointer"
            >
              Auto: largest &lt;=16p
            </button>

            {activeHarness.connectors.length >= 2 && (
              <div className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0D1219] px-2 py-0.5">
                <span className="text-[#9AA7B8]">Pair:</span>
                <select
                  aria-label="Extractor Connector A"
                  value={extractConnA}
                  onChange={(e) => setExtractConnA(e.target.value)}
                  className="bg-transparent font-mono text-xs text-[#22D3EE] outline-none cursor-pointer"
                >
                  {activeHarness.connectors.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#151A21] text-[#E6EAF0]">
                      {c.id} ({c.pins.length}p)
                    </option>
                  ))}
                </select>
                <span className="text-[#9AA7B8]">↔</span>
                <select
                  aria-label="Extractor Connector B"
                  value={extractConnB}
                  onChange={(e) => setExtractConnB(e.target.value)}
                  className="bg-transparent font-mono text-xs text-[#3DDC97] outline-none cursor-pointer"
                >
                  {activeHarness.connectors.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#151A21] text-[#E6EAF0]">
                      {c.id} ({c.pins.length}p)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={extractingSection}
                  onClick={async () => {
                    setExtractingSection(true);
                    await extractLibrary2Section(activeHarness.id, [extractConnA, extractConnB]);
                    setExtractingSection(false);
                  }}
                  className="rounded bg-[#22D3EE] px-2 py-0.5 text-xs font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 disabled:opacity-50 cursor-pointer"
                >
                  Extract &amp; Load
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dense Harness Banner (>14 wires) */}
      {!isUnplugged && activeHarness && activeHarness.wires.length > 14 && !bundleMode && (
        <div className="shrink-0 flex items-center justify-between gap-2 rounded-lg border border-[#FFB020]/45 bg-[#FFB020]/10 px-3 py-1.5 text-xs">
          <span className="font-mono text-[#FFB020]">
            Dense harness (&gt;14 wires) — Bundle view recommended ({activeHarness.wires.length} wires)
          </span>
          <button
            type="button"
            onClick={() => setBundleMode(true)}
            className="rounded bg-[#FFB020] px-2.5 py-1 text-xs font-semibold text-[#0E1116] hover:bg-[#FFB020]/90 cursor-pointer"
          >
            Switch to Bundle
          </button>
        </div>
      )}

      {/* Main Interactive Bench Canvas (No ScanMatrix or AdcGauges here — they live in Right Inspector) */}
      <div
        className="flex-1 min-h-0 relative"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('text/harness-id')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (!isDragOverRig) setIsDragOverRig(true);
          }
        }}
        onDragLeave={() => setIsDragOverRig(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOverRig(false);
          const harnessId = e.dataTransfer.getData('text/harness-id');
          if (harnessId) {
            handleSelectHarness(harnessId);
          }
        }}
      >
        <ScannerRigSvg
          sabotageTool={sabotageTool}
          pendingShortWire={pendingShortWire}
          pendingSwapPin={pendingSwapPin}
          pendingSpliceWire={pendingSpliceWire}
          unplugged={isUnplugged}
          bundleMode={bundleMode}
          showInternalWiring={showInternalWiring}
          fitTrigger={fitTrigger}
          onWireClick={handleWireClick}
          onPinClick={handlePinClick}
        />

        {guidedCallout && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-lg w-[92%] rounded-lg border border-[#4C8DFF]/60 bg-[#131A24]/95 backdrop-blur-sm px-3.5 py-2.5 shadow-xl flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="rounded bg-[#4C8DFF]/20 border border-[#4C8DFF]/50 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#93C5FD]">
                  GUIDED {guidedCallout.step}/3
                </span>
                <span className="text-xs font-semibold text-white">
                  {guidedCallout.title}
                </span>
              </div>
              <p className="text-xs text-[#9AA7B8] leading-snug">
                {guidedCallout.text}
              </p>
            </div>
            <button
              type="button"
              onClick={skipGuidedIntro}
              className="shrink-0 rounded border border-slate-700 bg-[#0D1219] hover:border-slate-500 px-2 py-1 text-[11px] font-medium text-[#9AA7B8] hover:text-white transition-colors cursor-pointer"
            >
              Skip intro
            </button>
          </div>
        )}

        {isDragOverRig && (
          <div className="pointer-events-none absolute inset-0 rounded-lg border-2 border-dashed border-[#4C8DFF] bg-[#4C8DFF]/10 flex items-center justify-center">
            <div className="px-4 py-2 rounded-md bg-[#131A24] border border-[#4C8DFF] text-white font-mono text-xs font-bold shadow-lg">
              RELEASE TO PLUG HARNESS INTO TEST PORTS
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default BenchWorkspace;
