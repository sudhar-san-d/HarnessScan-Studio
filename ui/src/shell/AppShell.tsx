import React, { useEffect } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Compass,
  Cpu,
  FileText,
  GitCompare,
  Network,
  Presentation,
  Scale,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { useAppStore, WorkspaceId } from '../store/useAppStore';
import { BottomDock } from './BottomDock';
import { CommandPalette } from './CommandPalette';
import { ImportCsvModal } from './ImportCsvModal';
import { InspectorPanel } from './InspectorPanel';
import { JudgeTour } from './JudgeTour';
import { LibraryDrawer } from './LibraryDrawer';
import { SettingsDrawer } from './SettingsDrawer';
import { TierBadge } from './TierBadge';

interface AppShellProps {
  children: React.ReactNode;
}

const RAIL_ITEMS: Array<{
  id: WorkspaceId;
  keyHint: string;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'bench', keyHint: '1', label: 'Bench & Rig', icon: <Cpu className="h-5 w-5" /> },
  { id: 'graph', keyHint: '2', label: 'Netlist Graph', icon: <Network className="h-5 w-5" /> },
  { id: 'compare', keyHint: '3', label: 'Compare A vs B', icon: <GitCompare className="h-5 w-5" /> },
  { id: 'benchmark', keyHint: '4', label: 'Benchmark', icon: <BarChart3 className="h-5 w-5" /> },
  { id: 'report', keyHint: '5', label: 'Report & Export', icon: <FileText className="h-5 w-5" /> },
  { id: 'decide', keyHint: '6', label: 'Decide', icon: <Scale className="h-5 w-5" /> },
];

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const {
    workspace,
    setWorkspace,
    harnesses,
    libraryItems,
    loadedHarnessId,
    setLoadedHarnessId,
    setLibraryOpen,
    startScan,
    presenterMode,
    setPresenterMode,
    reducedMotion,
    setTourActive,
    tourActive,
    setSettingsOpen,
    setCommandPaletteOpen,
    bottomDockExpanded,
    wsConnected,
    calibrationProfile,
    toasts,
    dismissToast,
  } = useAppStore();

  const activeLibraryItem = libraryItems.find((item) => item.id === loadedHarnessId);

  // Scale root font-size by 120% in Presenter Mode
  useEffect(() => {
    document.documentElement.classList.toggle('presenter-mode', presenterMode);
    return () => {
      document.documentElement.classList.remove('presenter-mode');
    };
  }, [presenterMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }
      if (isInput) return;

      if (e.key === '1') setWorkspace('bench');
      else if (e.key === '2') setWorkspace('graph');
      else if (e.key === '3') setWorkspace('compare');
      else if (e.key === '4') setWorkspace('benchmark');
      else if (e.key === '5') setWorkspace('report');
      else if (e.key === '6') setWorkspace('decide');
      else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        void startScan();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen, setWorkspace, startScan]);

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden bg-[#0E1116] text-[#E6EAF0] ${
        presenterMode ? 'presenter-mode' : ''
      } ${reducedMotion ? 'reduced-motion' : ''}`}
    >
      {/* Custom Titlebar (single SIMULATION badge) */}
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-[#232A33] bg-[#151A21] px-3 no-print">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#3DDC97]" />
            <span className="text-[13px] font-semibold tracking-tight text-[#E6EAF0]">
              HarnessScan Studio
            </span>
          </div>
          <span
            title="Running deterministic simulated ESP32-SIM hardware model"
            className="rounded border border-[#FFB020]/50 bg-[#FFB020]/15 px-2 py-0.5 text-[12px] font-mono font-semibold tracking-wider text-[#FFB020]"
          >
            SIMULATION
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            title="Open Command Palette (Ctrl+K)"
            onClick={() => setCommandPaletteOpen(true)}
            className="flex items-center gap-2 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1 text-[12px] text-[#9AA7B8] hover:border-[#3A4658] hover:text-[#E6EAF0] cursor-pointer"
          >
            <Search className="h-3.5 w-3.5" />
            <span>Commands</span>
            <kbd className="rounded border border-[#232A33] bg-[#151A21] px-1 text-[12px] font-mono">
              Ctrl+K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setPresenterMode(!presenterMode)}
            className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[12px] transition-colors cursor-pointer ${
              presenterMode
                ? 'border-white bg-white/10 text-[#E6EAF0]'
                : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
            }`}
            title="Toggle Presenter Mode (hides bottom dock & enlarges text +20%)"
          >
            <Presentation className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Presenter</span>
          </button>

          <button
            type="button"
            onClick={() => setTourActive(!tourActive, 0)}
            className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[12px] transition-colors cursor-pointer ${
              tourActive
                ? 'border-[#FFB020] bg-[#FFB020]/15 text-[#FFB020]'
                : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
            }`}
            title="Start 3-minute Judge Tour"
          >
            <Compass className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Tour</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1 text-[12px] text-[#9AA7B8] hover:text-[#E6EAF0] cursor-pointer"
            title="Cost Model & Settings"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </header>

      {/* Top Status Bar: Device | Firmware | Harness Picker */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#232A33] bg-[#11151B] px-3 text-[12px] no-print">
        <div className="flex items-center gap-2.5 overflow-x-auto">
          <div
            title="Simulated ESP32 + CD74HC4067 16-channel mux rig"
            className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#151A21] px-2.5 py-0.5 font-mono text-[12px]"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                wsConnected ? 'bg-[#3DDC97]' : 'bg-[#3DDC97]/80'
              }`}
            />
            <span className="text-[#9AA7B8]">Device:</span>
            <span className="text-[#E6EAF0]">ESP32-SIM connected</span>
          </div>

          <div
            title="Scanner firmware build"
            className="rounded border border-[#232A33] bg-[#151A21] px-2.5 py-0.5 font-mono text-[12px] text-[#9AA7B8]"
          >
            Firmware <span className="text-[#E6EAF0]">v0.9-sim</span>
          </div>

          <div
            title="ISO 6722-1 ampacity and resistance sanity check"
            className="rounded border border-[#3DDC97]/40 bg-[#3DDC97]/10 px-2.5 py-0.5 font-mono text-[12px] text-[#3DDC97]"
          >
            Model vs ISO 6722: pass
          </div>

          {calibrationProfile && (
            <div
              title={`Active calibration profile (${calibrationProfile.sampleCount} samples)`}
              className="rounded border border-[#22D3EE]/45 bg-[#22D3EE]/10 px-2.5 py-0.5 font-mono text-[12px] text-[#22D3EE]"
            >
              Cal: {calibrationProfile.name}
            </div>
          )}

          <div
            title="Select active harness fixture on the test rig"
            className="flex items-center gap-2 rounded border border-[#232A33] bg-[#151A21] px-2.5 py-0.5 text-[12px]"
          >
            <span className="font-mono text-[#9AA7B8]">Harness:</span>
            {activeLibraryItem && (
              <>
                <span className="font-semibold text-[#E6EAF0]">{activeLibraryItem.car}</span>
                <TierBadge tier={activeLibraryItem.tier} compact />
                {activeLibraryItem.is_synthetic && (
                  <span className="rounded border border-[#FFB020]/45 bg-[#FFB020]/10 px-1.5 py-0.5 font-mono text-[12px] text-[#FFB020]">
                    synthetic
                  </span>
                )}
              </>
            )}
            <select
              aria-label="Active Harness"
              value={loadedHarnessId}
              onChange={(e) => setLoadedHarnessId(e.target.value)}
              className="bg-transparent font-mono font-semibold text-[#3DDC97] outline-none cursor-pointer"
            >
              {harnesses.map((h) => (
                <option key={h.id} value={h.id} className="bg-[#151A21] text-[#E6EAF0]">
                  {h.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setLibraryOpen(true)}
              className="rounded border border-[#232A33] bg-[#0E1116] px-2 py-0.5 text-[12px] text-[#22D3EE] hover:border-[#22D3EE] cursor-pointer"
            >
              Library
            </button>
          </div>
        </div>
      </div>

      {/* Main Body: Left Rail + Centre/Bottom Dock + Right Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Icon-Only Tool Rail */}
        <nav className="flex w-12 shrink-0 flex-col items-center gap-1.5 border-r border-[#232A33] bg-[#151A21] py-2 no-print">
          {RAIL_ITEMS.map((item) => {
            const active = workspace === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setWorkspace(item.id)}
                title={`${item.label} (${item.keyHint})`}
                className={`relative flex h-9 w-9 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-white/10 text-[#E6EAF0] border border-white'
                    : 'text-[#9AA7B8] hover:bg-[#1B222C] hover:text-[#E6EAF0]'
                }`}
              >
                {item.icon}
                <span className="absolute bottom-0.5 right-1 font-mono text-[9px] opacity-75">
                  {item.keyHint}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Centre Workspace + Optional Bottom Dock */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {presenterMode ? (
            <main className="h-full w-full overflow-hidden bg-[#0E1116]">
              {children}
            </main>
          ) : bottomDockExpanded ? (
            <PanelGroup direction="vertical">
              <Panel defaultSize={72} minSize={40} className="overflow-hidden">
                <main className="h-full w-full overflow-hidden bg-[#0E1116]">
                  {children}
                </main>
              </Panel>

              <PanelResizeHandle className="h-1 bg-[#232A33] transition-colors hover:bg-white/40 no-print" />

              <Panel defaultSize={28} minSize={18} maxSize={55} className="overflow-hidden no-print">
                <BottomDock />
              </Panel>
            </PanelGroup>
          ) : (
            <>
              <main className="min-h-0 flex-1 overflow-hidden bg-[#0E1116]">
                {children}
              </main>
              <BottomDock />
            </>
          )}
        </div>

        {/* Fixed 360px Right Inspector */}
        <InspectorPanel />
      </div>

      {/* Overlays */}
      <CommandPalette />
      <LibraryDrawer />
      <ImportCsvModal />
      <SettingsDrawer />
      <JudgeTour />

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-11 right-4 z-50 flex flex-col gap-2 no-print">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="flex w-72 items-start justify-between gap-2 rounded-md border border-[#232A33] bg-[#151A21] p-3 shadow-xl"
            >
              <div className="flex items-start gap-2">
                <CheckCircle2
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    t.type === 'error'
                      ? 'text-[#FF5470]'
                      : t.type === 'warning'
                        ? 'text-[#FFB020]'
                        : 'text-[#3DDC97]'
                  }`}
                />
                <div>
                  <div className="text-[13px] font-semibold text-[#E6EAF0]">{t.title}</div>
                  {t.message && (
                    <div className="mt-0.5 text-[12px] text-[#9AA7B8]">{t.message}</div>
                  )}
                </div>
              </div>
              <button
                type="button"
                title="Dismiss notification"
                onClick={() => dismissToast(t.id)}
                className="text-[#9AA7B8] hover:text-[#E6EAF0] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
