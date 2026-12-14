import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Compass,
  Cpu,
  FileText,
  GitCompare,
  Library,
  Network,
  Play,
  Presentation,
  RotateCcw,
  Scale,
  Search,
  Settings,
  Sliders,
  Upload,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface PaletteAction {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setWorkspace,
    startScan,
    runCompare,
    runValidation,
    setSettingsOpen,
    setPresenterMode,
    presenterMode,
    setTourActive,
    clearFaults,
    harnesses,
    libraryItems,
    setLoadedHarnessId,
    setLibraryOpen,
    setLibraryTab,
    setDecideTab,
    setBenchmarkSubView,
    setImportModalOpen,
    loadLibraryHarnessOnBench,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const actions = useMemo<PaletteAction[]>(() => {
    const base: PaletteAction[] = [
      {
        id: 'ws-bench',
        label: 'Go to Bench & Hardware Rig',
        group: 'Workspaces',
        shortcut: '1',
        icon: <Cpu className="h-4 w-4 text-[#22D3EE]" />,
        run: () => setWorkspace('bench'),
      },
      {
        id: 'ws-graph',
        label: 'Go to Netlist Topology Graph',
        group: 'Workspaces',
        shortcut: '2',
        icon: <Network className="h-4 w-4 text-[#22D3EE]" />,
        run: () => setWorkspace('graph'),
      },
      {
        id: 'ws-compare',
        label: 'Go to Harness Compare (A vs B)',
        group: 'Workspaces',
        shortcut: '3',
        icon: <GitCompare className="h-4 w-4 text-[#22D3EE]" />,
        run: () => setWorkspace('compare'),
      },
      {
        id: 'ws-benchmark',
        label: 'Go to Cost & Mass Benchmark',
        group: 'Workspaces',
        shortcut: '4',
        icon: <BarChart3 className="h-4 w-4 text-[#22D3EE]" />,
        run: () => setWorkspace('benchmark'),
      },
      {
        id: 'ws-report',
        label: 'Go to Faults & Engineering Report',
        group: 'Workspaces',
        shortcut: '5',
        icon: <FileText className="h-4 w-4 text-[#22D3EE]" />,
        run: () => setWorkspace('report'),
      },
      {
        id: 'ws-decide',
        label: 'Go to Decide Studio',
        group: 'Workspaces',
        shortcut: '6',
        icon: <Scale className="h-4 w-4 text-[#22D3EE]" />,
        run: () => setWorkspace('decide'),
      },
      {
        id: 'act-decide-sizing',
        label: 'Decide: wire sizing',
        group: 'Workspaces',
        icon: <Scale className="h-4 w-4 text-[#3DDC97]" />,
        run: () => {
          setDecideTab('sizing');
          setWorkspace('decide');
        },
      },
      {
        id: 'act-fleet-benchmark',
        label: 'Fleet benchmark',
        group: 'Workspaces',
        icon: <BarChart3 className="h-4 w-4 text-[#3DDC97]" />,
        run: () => {
          setBenchmarkSubView('fleet');
          setWorkspace('benchmark');
        },
      },
      {
        id: 'act-scan',
        label: 'Run Continuity Scan',
        group: 'Actions',
        shortcut: 'R',
        icon: <Play className="h-4 w-4 text-[#3DDC97]" />,
        run: () => void startScan(),
      },
      {
        id: 'act-compare',
        label: 'Re-run WL+LAP Isomorphism Compare',
        group: 'Actions',
        icon: <GitCompare className="h-4 w-4 text-[#3DDC97]" />,
        run: () => void runCompare(),
      },
      {
        id: 'act-val',
        label: 'Run All Validation Checks',
        group: 'Actions',
        icon: <CheckCircle2 className="h-4 w-4 text-[#3DDC97]" />,
        run: () => void runValidation(),
      },
      {
        id: 'act-clear-faults',
        label: 'Clear All Injected Sabotage Faults',
        group: 'Actions',
        icon: <RotateCcw className="h-4 w-4 text-[#FF8A3D]" />,
        run: () => clearFaults(),
      },
      {
        id: 'act-tour',
        label: 'Start 3-Minute Guided Judge Tour',
        group: 'Studio',
        icon: <Compass className="h-4 w-4 text-[#FFB020]" />,
        run: () => setTourActive(true, 0),
      },
      {
        id: 'act-presenter',
        label: presenterMode ? 'Disable Presenter Mode' : 'Enable Presenter Mode',
        group: 'Studio',
        icon: <Presentation className="h-4 w-4 text-[#FFB020]" />,
        run: () => setPresenterMode(!presenterMode),
      },
      {
        id: 'act-open-library',
        label: 'Open library',
        group: 'Library',
        icon: <Library className="h-4 w-4 text-[#22D3EE]" />,
        run: () => {
          setLibraryTab('lib1');
          setLibraryOpen(true);
        },
      },
      {
        id: 'act-open-library2',
        label: 'Open Library 2',
        group: 'Library',
        icon: <Library className="h-4 w-4 text-[#3DDC97]" />,
        run: () => {
          setLibraryTab('lib2');
          setLibraryOpen(true);
        },
      },
      {
        id: 'act-import-kbl',
        label: 'Import KBL',
        group: 'Library',
        icon: <Upload className="h-4 w-4 text-[#22D3EE]" />,
        run: () => {
          setLibraryTab('industry');
          setLibraryOpen(true);
        },
      },
      {
        id: 'act-calibration',
        label: 'Calibration',
        group: 'Library',
        icon: <Sliders className="h-4 w-4 text-[#FFB020]" />,
        run: () => {
          setLibraryTab('industry');
          setLibraryOpen(true);
        },
      },
      {
        id: 'act-import-csv',
        label: 'Import CSV',
        group: 'Library',
        icon: <Upload className="h-4 w-4 text-[#3DDC97]" />,
        run: () => setImportModalOpen(true),
      },
      {
        id: 'act-settings',
        label: 'Open Cost Model & Settings Drawer',
        group: 'Studio',
        icon: <Settings className="h-4 w-4 text-[#8B95A3]" />,
        run: () => setSettingsOpen(true),
      },
    ];

    const libraryIdSet = new Set(libraryItems.map((i) => i.id));
    for (const item of libraryItems) {
      base.push({
        id: `lib-${item.id}`,
        label: `Load ${item.car} ${item.tier_label}`,
        group: 'Library Harnesses (Synthetic)',
        icon: <Library className="h-4 w-4 text-[#22D3EE]" />,
        run: () => void loadLibraryHarnessOnBench(item.id),
      });
    }

    for (const h of harnesses) {
      if (libraryIdSet.has(h.id)) continue;
      base.push({
        id: `load-${h.id}`,
        label: `Load Harness: ${h.name} (${h.id})`,
        group: 'Harnesses',
        icon: <Activity className="h-4 w-4 text-[#8B95A3]" />,
        run: () => setLoadedHarnessId(h.id),
      });
    }
    return base;
  }, [
    harnesses,
    libraryItems,
    presenterMode,
    setWorkspace,
    startScan,
    runCompare,
    runValidation,
    clearFaults,
    setTourActive,
    setPresenterMode,
    setSettingsOpen,
    setLibraryOpen,
    setImportModalOpen,
    loadLibraryHarnessOnBench,
    setLoadedHarnessId,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, commandPaletteOpen]);

  useEffect(() => {
    if (!commandPaletteOpen) {
      setQuery('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCommandPaletteOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && filtered[activeIdx]) {
        e.preventDefault();
        filtered[activeIdx].run();
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, filtered, activeIdx, setCommandPaletteOpen]);

  if (!commandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-24 backdrop-blur-[2px]"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-[560px] max-w-[92vw] overflow-hidden rounded-lg border border-[#232A33] bg-[#151A21] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[#232A33] px-3.5 py-2.5">
          <Search className="h-4 w-4 text-[#8B95A3]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command, workspace, or harness..."
            className="w-full bg-transparent text-sm text-[#E6EAF0] placeholder-[#8B95A3] outline-none"
          />
          <kbd className="rounded border border-[#232A33] bg-[#0E1116] px-1.5 py-0.5 text-[11px] font-mono text-[#8B95A3]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-[#8B95A3]">
              No matching commands found.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.run();
                  setCommandPaletteOpen(false);
                }}
                onMouseEnter={() => setActiveIdx(idx)}
                className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                  idx === activeIdx
                    ? 'bg-[#1B222C] text-[#E6EAF0]'
                    : 'text-[#8B95A3] hover:bg-[#1B222C]/60'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {item.icon}
                  <span className="font-medium text-[#E6EAF0]">{item.label}</span>
                  <span className="rounded bg-[#0E1116] px-1.5 py-0.5 text-[10px] font-mono text-[#8B95A3]">
                    {item.group}
                  </span>
                </div>
                {item.shortcut && (
                  <kbd className="rounded border border-[#232A33] bg-[#0E1116] px-1.5 py-0.5 text-[10px] font-mono text-[#8B95A3]">
                    {item.shortcut}
                  </kbd>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
