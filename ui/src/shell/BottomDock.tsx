import React from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ListTree,
  Play,
  ShieldCheck,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { BottomTabId, SerialLogEntry, useAppStore } from '../store/useAppStore';

const TABS: Array<{ id: BottomTabId; label: string; hint: string; icon: React.ReactNode }> = [
  {
    id: 'serial',
    label: 'Serial Console',
    hint: 'Live firmware & scan telemetry stream',
    icon: <Terminal className="h-3.5 w-3.5" />,
  },
  {
    id: 'netlist',
    label: 'Netlist Table',
    hint: 'Discovered continuity nets & average resistance',
    icon: <ListTree className="h-3.5 w-3.5" />,
  },
  {
    id: 'adc',
    label: 'ADC Trace',
    hint: 'Buffered 12-bit ADC mux pair samples',
    icon: <Activity className="h-3.5 w-3.5" />,
  },
  {
    id: 'validation',
    label: 'Validation Panel',
    hint: 'Deterministic & offline engineering checks',
    icon: <ShieldCheck className="h-3.5 w-3.5" />,
  },
];

function logColor(level: SerialLogEntry['level']): string {
  if (level === 'err') return 'text-[#FF5470]';
  if (level === 'warn') return 'text-[#FFB020]';
  if (level === 'sim') return 'text-[#3DDC97]';
  return 'text-[#E6EAF0]';
}

function formatLogText(log: SerialLogEntry): string {
  return log.count && log.count > 1 ? `${log.text} ×${log.count}` : log.text;
}

export const BottomDock: React.FC = () => {
  const {
    bottomTab,
    setBottomTab,
    bottomDockExpanded,
    setBottomDockExpanded,
    serialLogs,
    clearSerialLogs,
    netlist,
    selectedNetId,
    setSelectedNetId,
    livePairs,
    validationReport,
    isValidating,
    runValidation,
  } = useAppStore();

  const latestLog = serialLogs.length > 0 ? serialLogs[serialLogs.length - 1] : null;

  if (!bottomDockExpanded) {
    return (
      <div
        role="button"
        tabIndex={0}
        title="Click to expand Console, Netlist, ADC Trace & Validation dock"
        onClick={() => setBottomDockExpanded(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setBottomDockExpanded(true);
          }
        }}
        className="flex h-8 shrink-0 items-center justify-between gap-3 border-t border-[#232A33] bg-[#151A21] px-3 hover:bg-[#1B222C] transition-colors cursor-pointer select-none no-print"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#9AA7B8] shrink-0">
            <Terminal className="h-3.5 w-3.5 text-[#3DDC97]" />
            <span>Console</span>
          </span>
          <span className="text-[#232A33]">|</span>
          {latestLog ? (
            <div className="flex items-center gap-2 min-w-0 font-mono text-[12px]">
              <span className="text-[#9AA7B8] shrink-0">[{latestLog.ts}]</span>
              <span className={`truncate ${logColor(latestLog.level)}`}>
                {formatLogText(latestLog)}
              </span>
            </div>
          ) : (
            <span className="font-mono text-[12px] text-[#9AA7B8] truncate">
              Ready — click to open diagnostics dock
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[12px] text-[#9AA7B8]">
          {netlist && (
            <span className="hidden sm:inline font-mono-num">
              {netlist.nets.length} nets
            </span>
          )}
          <ChevronUp className="h-4 w-4 text-[#9AA7B8]" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col border-t border-[#232A33] bg-[#151A21] no-print">
      {/* Tab bar */}
      <div className="flex items-center justify-between border-b border-[#232A33] px-2 py-1 shrink-0">
        <div className="flex items-center gap-1">
          {TABS.map((t) => {
            const active = bottomTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                title={t.hint}
                onClick={() => setBottomTab(t.id)}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1B222C] text-[#E6EAF0] border border-white/60'
                    : 'text-[#9AA7B8] hover:text-[#E6EAF0] border border-transparent'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 pr-1">
          {bottomTab === 'serial' && (
            <button
              type="button"
              title="Clear serial console logs"
              onClick={clearSerialLogs}
              className="flex items-center gap-1 rounded px-2 py-0.5 text-[12px] text-[#9AA7B8] hover:bg-[#1B222C] hover:text-[#E6EAF0] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
          {bottomTab === 'validation' && (
            <button
              type="button"
              title="Run full deterministic validation suite"
              disabled={isValidating}
              onClick={() => void runValidation()}
              className="flex items-center gap-1.5 rounded bg-[#3DDC97] px-2.5 py-1 text-[12px] font-semibold text-[#0E1116] hover:bg-[#3DDC97]/90 disabled:opacity-50 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              {isValidating ? 'Running Checks...' : 'Run All Checks'}
            </button>
          )}
          <button
            type="button"
            title="Collapse Bottom Dock"
            onClick={() => setBottomDockExpanded(false)}
            className="flex items-center gap-1 rounded px-2 py-0.5 text-[12px] text-[#9AA7B8] hover:bg-[#1B222C] hover:text-[#E6EAF0] cursor-pointer"
          >
            <ChevronDown className="h-4 w-4" />
            <span className="hidden sm:inline">Collapse</span>
          </button>
        </div>
      </div>

      {/* Tab body */}
      <div className="flex-1 min-h-0 overflow-y-auto bg-[#0E1116] p-2.5 font-mono text-[13px]">
        {bottomTab === 'serial' && (
          <div className="space-y-1">
            {serialLogs.length === 0 ? (
              <div className="text-[#9AA7B8]">
                No serial output yet. Run a scan to stream telemetry.
              </div>
            ) : (
              serialLogs.map((log) => (
                <div key={log.id} className="flex items-start gap-2 leading-snug">
                  <span className="shrink-0 text-[#9AA7B8] text-[12px]">[{log.ts}]</span>
                  <span className={`text-[13px] ${logColor(log.level)}`}>
                    {formatLogText(log)}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {bottomTab === 'netlist' && (
          <div>
            {!netlist || netlist.nets.length === 0 ? (
              <div className="text-[#9AA7B8]">
                No nets extracted. Run a continuity scan first.
              </div>
            ) : (
              <table className="w-full border-collapse text-left font-sans text-[13px]">
                <thead>
                  <tr className="border-b border-[#232A33] font-mono text-[12px] text-[#9AA7B8]">
                    <th className="py-1.5 px-2">Net</th>
                    <th className="py-1.5 px-2">Circuit</th>
                    <th className="py-1.5 px-2">Type</th>
                    <th className="py-1.5 px-2">Pins</th>
                    <th className="py-1.5 px-2 text-right">Avg R (Ω)</th>
                  </tr>
                </thead>
                <tbody>
                  {netlist.nets.map((net) => {
                    const selected = selectedNetId === net.id;
                    return (
                      <tr
                        key={net.id}
                        title={`Click to ${selected ? 'deselect' : 'select'} ${net.id} (${net.circuit_name})`}
                        onClick={() => setSelectedNetId(selected ? null : net.id)}
                        className={`border-b border-[#232A33]/60 cursor-pointer ${
                          selected
                            ? 'bg-white/10 outline outline-1 -outline-offset-1 outline-white text-[#E6EAF0]'
                            : 'hover:bg-[#151A21]'
                        }`}
                      >
                        <td className="py-1.5 px-2 font-mono font-semibold text-[#3DDC97]">
                          {net.id}
                        </td>
                        <td className="py-1.5 px-2 text-[#E6EAF0]">{net.circuit_name}</td>
                        <td className="py-1.5 px-2">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[12px] ${
                              net.is_splice
                                ? 'bg-[#FF8A3D]/15 text-[#FF8A3D]'
                                : 'bg-[#232A33] text-[#9AA7B8]'
                            }`}
                          >
                            {net.is_splice ? 'SPLICE' : '2-PIN'}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 font-mono-num text-[#9AA7B8]">
                          [{net.pins.map((p) => `P${p + 1}`).join(', ')}]
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono-num text-[#3DDC97]">
                          {net.avg_resistance_ohm.toFixed(3)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {bottomTab === 'adc' && (
          <div>
            {livePairs.length === 0 ? (
              <div className="text-[#9AA7B8]">
                No live ADC pair samples buffered. Run a scan to capture 12-bit ADC mux readings.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {livePairs.slice(-24).map((p, idx) => (
                  <div
                    key={`${p.i}-${p.j}-${idx}`}
                    className={`rounded border px-2 py-1.5 ${
                      p.suspect
                        ? 'border-[#FF8A3D]/40 bg-[#FF8A3D]/10'
                        : p.connected
                          ? 'border-[#3DDC97]/40 bg-[#3DDC97]/10'
                          : 'border-[#232A33] bg-[#151A21]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-[#E6EAF0] font-mono-num">
                        P{p.i + 1}→P{p.j + 1}
                      </span>
                      <span
                        className={
                          p.suspect
                            ? 'text-[#FF8A3D]'
                            : p.connected
                              ? 'text-[#3DDC97]'
                              : 'text-[#9AA7B8]'
                        }
                      >
                        {p.suspect ? 'SUSP' : p.connected ? 'CONN' : 'OPEN'}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[12px] font-mono-num text-[#9AA7B8]">
                      <span>ADC:{p.adc}</span>
                      <span>{p.resistance_ohm < 100 ? `${p.resistance_ohm}Ω` : '∞'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {bottomTab === 'validation' && (
          <div>
            {!validationReport ? (
              <div className="flex items-center justify-between rounded border border-[#232A33] bg-[#151A21] p-3 font-sans">
                <div>
                  <div className="text-[13px] font-medium text-[#E6EAF0]">
                    Automated Engineering &amp; Determinism Validation Suite
                  </div>
                  <div className="text-[12px] text-[#9AA7B8]">
                    Verifies 10/10 scan repeatability, 50x random relabel isomorphism, fault recall, hand-calc &lt;10%, and offline operation.
                  </div>
                </div>
                <button
                  type="button"
                  title="Run all 5 deterministic validation checks"
                  disabled={isValidating}
                  onClick={() => void runValidation()}
                  className="rounded bg-[#3DDC97] px-3 py-1.5 text-[12px] font-semibold text-[#0E1116] hover:bg-[#3DDC97]/90 cursor-pointer"
                >
                  Run All Checks
                </button>
              </div>
            ) : (
              <table className="w-full border-collapse text-left font-sans text-[13px]">
                <thead>
                  <tr className="border-b border-[#232A33] font-mono text-[12px] text-[#9AA7B8]">
                    <th className="py-1.5 px-2">Check</th>
                    <th className="py-1.5 px-2">Target</th>
                    <th className="py-1.5 px-2">Measured</th>
                    <th className="py-1.5 px-2">Status</th>
                    <th className="py-1.5 px-2 text-right">Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {validationReport.rows.map((row) => (
                    <tr key={row.name} className="border-b border-[#232A33]/60">
                      <td className="py-1.5 px-2 font-medium text-[#E6EAF0]">{row.name}</td>
                      <td className="py-1.5 px-2 font-mono text-[12px] text-[#9AA7B8]">
                        {row.target}
                      </td>
                      <td className="py-1.5 px-2 font-mono text-[12px] text-[#E6EAF0]">
                        {row.measured}
                      </td>
                      <td className="py-1.5 px-2">
                        {row.passed ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[12px] text-[#3DDC97]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            PASS
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-[12px] text-[#FF5470]">
                            <XCircle className="h-3.5 w-3.5" />
                            FAIL
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono-num text-[12px] text-[#9AA7B8]">
                        {row.duration_ms} ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
