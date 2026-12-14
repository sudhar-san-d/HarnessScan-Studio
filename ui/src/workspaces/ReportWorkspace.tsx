import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { buildHarnessCsv, SYNTHETIC_NOTICE } from '../store/libraryData';
import { triggerTemplateDownload } from '../shell/LibraryDrawer';

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ReportWorkspace: React.FC = () => {
  const {
    harnesses,
    loadedHarnessId,
    compareHarnessId,
    faultReport,
    suggestions,
    applySuggestion,
    summary,
    benchmark,
    compareBenchmark,
    matchResult,
    addToast,
  } = useAppStore();

  const activeHarness = harnesses.find((h) => h.id === loadedHarnessId) ?? harnesses[0];

  const handleExportJson = () => {
    const payload = {
      generated_at: new Date().toISOString(),
      is_simulated: true,
      watermark: SYNTHETIC_NOTICE,
      reference_harness: loadedHarnessId,
      compare_harness: compareHarnessId,
      benchmark,
      compare_benchmark: compareBenchmark,
      match_result: matchResult,
      fault_report: faultReport,
      suggestions,
      summary,
    };
    downloadBlob(
      JSON.stringify(payload, null, 2),
      `harnessscan-report-${loadedHarnessId}.json`,
      'application/json'
    );
    addToast({ type: 'success', title: 'JSON Report Exported' });
  };

  const handleExportCsv = () => {
    const rows: string[] = [
      `# ${SYNTHETIC_NOTICE}`,
      'Section,Key,Value,Unit,Simulated',
      `Benchmark,Harness,${activeHarness.name},,true`,
      `Benchmark,Circuits,${benchmark?.circuits_count ?? 0},count,true`,
      `Benchmark,Connectors,${benchmark?.connectors_count ?? 0},count,true`,
      `Benchmark,Splices,${benchmark?.splices_count ?? 0},count,true`,
      `Benchmark,Wires,${benchmark?.wires_count ?? 0},count,true`,
      `Benchmark,Copper Mass,${benchmark?.copper_mass_g ?? 0},g,true`,
      `Benchmark,Total Cost,${benchmark?.total_cost_rs ?? 0},Rs,true`,
      `Benchmark,Hand Calc Cost,${benchmark?.hand_calc_cost_rs ?? 0},Rs,true`,
      `Benchmark,Hand Calc Diff,${benchmark?.cost_diff_pct ?? 0},%,true`,
      `Faults,Total Faults,${faultReport?.total_faults ?? 0},count,true`,
    ];
    for (const f of faultReport?.faults ?? []) {
      rows.push(`Fault,${f.fault_type},"${f.description.replace(/"/g, '""')}",pins:[${f.pins.join(' ')}],true`);
    }
    for (const s of suggestions) {
      rows.push(
        `Suggestion,${s.rule},"${s.title.replace(/"/g, '""')}",Rs ${s.savings_rs} (${s.applied ? 'APPLIED' : 'AVAILABLE'}),true`
      );
    }
    downloadBlob(
      rows.join('\n'),
      `harnessscan-report-${loadedHarnessId}.csv`,
      'text/csv;charset=utf-8;'
    );
    addToast({ type: 'success', title: 'CSV Report Exported' });
  };

  const handleExportHarnessCsv = async () => {
    try {
      const res = await fetch(`/api/harness/${encodeURIComponent(loadedHarnessId)}/csv`);
      if (res.ok) {
        const text = await res.text();
        downloadBlob(text, `harness-${loadedHarnessId}.csv`, 'text/csv;charset=utf-8;');
        addToast({ type: 'success', title: 'Harness CSV Exported' });
        return;
      }
    } catch {
      // Offline fallback
    }
    downloadBlob(
      buildHarnessCsv(activeHarness),
      `harness-${loadedHarnessId}.csv`,
      'text/csv;charset=utf-8;'
    );
    addToast({ type: 'success', title: 'Harness CSV Exported' });
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mx-auto max-w-5xl space-y-4">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#E6EAF0]">
                Faults, Optimization &amp; Engineering Report
              </h2>
              <span className="rounded border border-[#FFB020]/50 bg-[#FFB020]/15 px-2 py-0.5 font-mono text-xs font-semibold text-[#FFB020]">
                {SYNTHETIC_NOTICE}
              </span>
            </div>
            <p className="text-xs text-[#8B95A3]">
              Diagnostic findings, what-if BOM savings, and printable one-page summary.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/harness/${loadedHarnessId}/csv`}
              onClick={(e) => {
                e.preventDefault();
                void handleExportHarnessCsv();
              }}
              className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#151A21] px-3 py-1.5 text-xs font-medium text-[#E6EAF0] hover:bg-[#1B222C] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#3DDC97]" />
              Export current harness as CSV
            </a>
            <a
              href="/library/template"
              onClick={(e) => {
                e.preventDefault();
                void triggerTemplateDownload();
              }}
              className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#151A21] px-3 py-1.5 text-xs font-medium text-[#E6EAF0] hover:bg-[#1B222C] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-[#22D3EE]" />
              Download template
            </a>
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#151A21] px-3 py-1.5 text-xs font-medium text-[#E6EAF0] hover:bg-[#1B222C] cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#3DDC97]" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#151A21] px-3 py-1.5 text-xs font-medium text-[#E6EAF0] hover:bg-[#1B222C] cursor-pointer"
            >
              <FileJson className="h-3.5 w-3.5 text-[#22D3EE]" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 rounded bg-[#22D3EE] px-3 py-1.5 text-xs font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Print 1-Page Report
            </button>
          </div>
        </div>

        {/* Printable One-Page Report Sheet */}
        <div className="print-only-report relative overflow-hidden rounded-lg border border-[#232A33] bg-[#151A21] p-5">
          {/* Diagonal Watermark */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-[0.06]"
          >
            <span className="-rotate-24 select-none font-mono text-5xl font-bold uppercase tracking-[0.25em] text-[#FFB020]">
              Simulated data
            </span>
          </div>

          <div className="relative z-10 space-y-4">
            {/* Sheet Header */}
            <div className="flex items-start justify-between border-b border-[#232A33] pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#E6EAF0]">
                    HarnessScan Studio — Engineering Summary
                  </h3>
                  <span className="rounded border border-[#FFB020]/50 bg-[#FFB020]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#FFB020]">
                    Simulated data
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-[#8B95A3]">
                  Harness: {activeHarness.name} ({activeHarness.id}) • Compare: {compareHarnessId}
                </p>
              </div>
              <div className="text-right font-mono text-[11px] text-[#8B95A3]">
                <div>Firmware v0.9-sim</div>
                <div>{matchResult ? `${matchResult.method} • ${matchResult.overall_status}` : 'Ready'}</div>
              </div>
            </div>

            {/* Plain-English Summary */}
            <section className="rounded border border-[#232A33] bg-[#0E1116] p-3.5">
              <div className="mb-1.5 text-[11px] font-mono uppercase tracking-wider text-[#22D3EE]">
                Plain-English Executive Summary
              </div>
              <p className="text-xs leading-relaxed text-[#E6EAF0]">{summary}</p>
            </section>

            {/* Faults Found List */}
            <section className="rounded border border-[#232A33] bg-[#0E1116] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#8B95A3]">
                  Faults Found ({faultReport?.total_faults ?? 0})
                </span>
                {(!faultReport || faultReport.total_faults === 0) && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#3DDC97]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    ALL 16 CHANNELS NOMINAL
                  </span>
                )}
              </div>

              {faultReport && faultReport.faults.length > 0 ? (
                <div className="space-y-1.5">
                  {faultReport.faults.map((f, idx) => (
                    <div
                      key={`${f.fault_type}-${idx}`}
                      className="flex items-center justify-between rounded border border-[#FF5470]/35 bg-[#FF5470]/10 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-[#FF5470]" />
                        <span className="font-mono font-semibold text-[#FF5470]">
                          {f.fault_type}
                        </span>
                        <span className="text-[#E6EAF0]">{f.description}</span>
                      </div>
                      <span className="font-mono-num text-[11px] text-[#8B95A3]">
                        Pins: [{f.pins.map((p) => `P${p}`).join(', ')}]
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[#8B95A3]">
                  Zero opens, shorts, pin swaps, or unplanned splices detected in the active scan.
                </div>
              )}
            </section>

            {/* Rule-Based Suggestions with Apply & Recompute */}
            <section className="rounded border border-[#232A33] bg-[#0E1116] p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#FFB020]">
                  <Sparkles className="h-3.5 w-3.5" />
                  Rule-Based Optimization Suggestions (Target: {compareHarnessId})
                </span>
                {compareBenchmark && (
                  <span className="font-mono-num text-xs text-[#E6EAF0]">
                    Current {compareHarnessId}:{' '}
                    <span className="font-semibold text-[#22D3EE]">
                      {compareBenchmark.copper_mass_g.toFixed(1)} g
                    </span>{' '}
                    •{' '}
                    <span className="font-semibold text-[#3DDC97]">
                      Rs {compareBenchmark.total_cost_rs.toFixed(2)}
                    </span>
                  </span>
                )}
              </div>

              {suggestions.length === 0 ? (
                <div className="text-xs text-[#8B95A3]">
                  No optimization rules triggered for this harness.
                </div>
              ) : (
                <div className="space-y-2">
                  {suggestions.map((s) => (
                    <div
                      key={s.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded border px-3 py-2.5 ${
                        s.applied
                          ? 'border-[#3DDC97]/40 bg-[#3DDC97]/10'
                          : 'border-[#232A33] bg-[#151A21]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-[#0E1116] px-1.5 py-0.5 font-mono text-[10px] text-[#22D3EE]">
                            {s.rule}
                          </span>
                          <span className="text-xs font-semibold text-[#E6EAF0]">{s.title}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-[#8B95A3]">{s.description}</p>
                        <div className="mt-1 flex items-center gap-3 font-mono-num text-[11px]">
                          <span className="text-[#3DDC97]">Saves {s.savings_g} g Cu</span>
                          <span className="text-[#FFB020]">Saves Rs {s.savings_rs.toFixed(2)}/unit</span>
                          <span className="text-[#8B95A3]">
                            Wires: {s.affected_wire_ids.join(', ')}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void applySuggestion(s.id)}
                        className={`no-print flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          s.applied
                            ? 'border border-[#3DDC97]/50 bg-[#0E1116] text-[#3DDC97] hover:bg-[#1B222C]'
                            : 'bg-[#FFB020] text-[#0E1116] hover:bg-[#FFB020]/90'
                        }`}
                      >
                        {s.applied ? (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" />
                            Revert
                          </>
                        ) : (
                          <>
                            <Download className="h-3.5 w-3.5" />
                            Apply &amp; Recompute
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
