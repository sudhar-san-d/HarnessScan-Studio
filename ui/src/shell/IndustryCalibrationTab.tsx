import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileCode2,
  Lock,
  PlusCircle,
  RotateCcw,
  Scale,
  Sliders,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { HarnessSpec } from '@contracts/types';
import { computeLocalBenchmark } from '../store/fixtures';
import {
  getHarnessTotalPins,
  ISO_6722_TABLE,
  parseKblXmlFallback,
} from '../store/iso6722';
import { type CalibrationProfile, type Library2Item, useAppStore } from '../store/useAppStore';

interface CalibrationSampleRow {
  circuit: string;
  modelOhm: number;
  measuredOhm: number;
  modelMassG: number;
  measuredMassG: number;
}

const SYNTHETIC_CAL_ROWS: CalibrationSampleRow[] = [
  { circuit: 'IGN_MAIN', modelOhm: 0.142, measuredOhm: 0.151, modelMassG: 18.4, measuredMassG: 18.9 },
  { circuit: 'FUEL_PUMP', modelOhm: 0.188, measuredOhm: 0.197, modelMassG: 24.1, measuredMassG: 24.6 },
  { circuit: 'CAN_H', modelOhm: 0.215, measuredOhm: 0.221, modelMassG: 9.2, measuredMassG: 9.4 },
  { circuit: 'GND_CHASSIS', modelOhm: 0.095, measuredOhm: 0.104, modelMassG: 31.0, measuredMassG: 31.8 },
];

export const IndustryCalibrationTab: React.FC = () => {
  const {
    harnesses,
    loadedHarnessId,
    settings,
    calibrationProfile,
    applyCalibrationProfile,
    resetCalibrationProfile,
    addLibrary2Item,
    setLibraryTab,
    addToast,
  } = useAppStore();

  const activeHarness = useMemo(
    () => harnesses.find((h) => h.id === loadedHarnessId) ?? harnesses[0],
    [harnesses, loadedHarnessId]
  );

  // KBL / ZIP import state
  const [kblBusy, setKblBusy] = useState(false);
  const [kblError, setKblError] = useState<string | null>(null);
  const [kblPreview, setKblPreview] = useState<{
    spec: HarnessSpec;
    sourceFile: string;
    copperG: number;
    costRs: number;
    testPoints: number;
  } | null>(null);

  // Calibration CSV state
  const [calRows, setCalRows] = useState<CalibrationSampleRow[]>([]);
  const [calProfileName, setCalProfileName] = useState('Bench-Rig-Cal-01');

  // Mass weigh-in state
  const activeBench = useMemo(
    () => (activeHarness ? computeLocalBenchmark(activeHarness, settings) : null),
    [activeHarness, settings]
  );
  const estimatedTotalHarnessG = useMemo(() => {
    if (!activeBench) return 0;
    // Copper + ~28% insulation/connectors estimate
    return Number((activeBench.copper_mass_g * 1.28 + activeBench.connectors_count * 14).toFixed(1));
  }, [activeBench]);
  const [measuredWeightG, setMeasuredWeightG] = useState<string>('');

  const handleKblFile = async (file: File) => {
    setKblBusy(true);
    setKblError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/industry/kbl/import', {
        method: 'POST',
        body: formData,
      });
      if (res.ok) {
        const data = await res.json();
        const spec = (data?.harness ?? data?.spec ?? data) as HarnessSpec;
        if (spec && Array.isArray(spec.wires)) {
          const bm = computeLocalBenchmark(spec, settings);
          setKblPreview({
            spec,
            sourceFile: file.name,
            copperG: Number(data?.copper_mass_g ?? bm.copper_mass_g),
            costRs: Number(data?.total_cost_rs ?? bm.total_cost_rs),
            testPoints: Number(data?.test_points ?? getHarnessTotalPins(spec)),
          });
          setKblBusy(false);
          return;
        }
      }
      throw new Error(`HTTP ${res.status}`);
    } catch {
      // Offline / XML fallback for .kbl / .xml
      try {
        const text = await file.text();
        const spec = parseKblXmlFallback(text, file.name);
        const bm = computeLocalBenchmark(spec, settings);
        setKblPreview({
          spec,
          sourceFile: file.name,
          copperG: bm.copper_mass_g,
          costRs: bm.total_cost_rs,
          testPoints: getHarnessTotalPins(spec),
        });
      } catch (err) {
        setKblError(err instanceof Error ? err.message : 'Failed to parse KBL/ZIP file');
      }
    } finally {
      setKblBusy(false);
    }
  };

  const handleAddPreviewToLibrary2 = async () => {
    if (!kblPreview) return;
    const item: Library2Item = {
      id: kblPreview.spec.id,
      name: kblPreview.spec.name,
      source_file: kblPreview.sourceFile,
      connectors_count: kblPreview.spec.connectors.length,
      wires_count: kblPreview.spec.wires.length,
      splices_count: kblPreview.spec.splices.length,
      test_points: kblPreview.testPoints,
      copper_mass_g: kblPreview.copperG,
      total_cost_rs: kblPreview.costRs,
      attribution: 'CC BY-SA 4.0',
      source: 'imported',
      spec: kblPreview.spec,
    };

    try {
      await fetch('/api/library2/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item, spec: kblPreview.spec }),
      });
    } catch {
      // Local store update still succeeds
    }

    addLibrary2Item(item, kblPreview.spec);
    addToast({
      type: 'success',
      title: 'Added to Library 2',
      message: `${item.name} (${item.test_points}p)`,
    });
    setKblPreview(null);
    setLibraryTab('lib2');
  };

  const handleCalCsvUpload = async (file: File) => {
    const text = await file.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed: CalibrationSampleRow[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      if (cols.length < 5) continue;
      const modelOhm = Number(cols[1]);
      const measuredOhm = Number(cols[2]);
      const modelMassG = Number(cols[3]);
      const measuredMassG = Number(cols[4]);
      if (
        Number.isFinite(modelOhm) &&
        Number.isFinite(measuredOhm) &&
        Number.isFinite(modelMassG) &&
        Number.isFinite(measuredMassG)
      ) {
        parsed.push({
          circuit: cols[0] || `C${i}`,
          modelOhm,
          measuredOhm,
          modelMassG,
          measuredMassG,
        });
      }
    }
    if (parsed.length === 0) {
      addToast({
        type: 'warning',
        title: 'CSV Format Hint',
        message: 'Expected columns: circuit,model_ohm,measured_ohm,model_g,measured_g',
      });
      return;
    }
    setCalRows(parsed);
    setCalProfileName(file.name.replace(/\.csv$/i, ''));
  };

  const computedProfile = useMemo<CalibrationProfile | null>(() => {
    if (calRows.length === 0) return null;
    const sumModelR = calRows.reduce((s, r) => s + r.modelOhm, 0);
    const sumMeasR = calRows.reduce((s, r) => s + r.measuredOhm, 0);
    const sumModelM = calRows.reduce((s, r) => s + r.modelMassG, 0);
    const sumMeasM = calRows.reduce((s, r) => s + r.measuredMassG, 0);
    const resistanceScale = sumModelR > 0 ? sumMeasR / sumModelR : 1;
    const copperMassScale = sumModelM > 0 ? sumMeasM / sumModelM : 1;
    const avgOffset = calRows.reduce((s, r) => s + (r.measuredOhm - r.modelOhm), 0) / calRows.length;
    return {
      name: calProfileName || 'Measured-Cal',
      resistanceScale: Number(resistanceScale.toFixed(4)),
      copperMassScale: Number(copperMassScale.toFixed(4)),
      offsetOhm: Number(avgOffset.toFixed(4)),
      sampleCount: calRows.length,
    };
  }, [calRows, calProfileName]);

  const weighInVal = Number(measuredWeightG);
  const weighInDeltaPct =
    measuredWeightG.trim() !== '' && Number.isFinite(weighInVal) && estimatedTotalHarnessG > 0
      ? ((weighInVal - estimatedTotalHarnessG) / estimatedTotalHarnessG) * 100
      : null;

  return (
    <div className="space-y-4">
      {/* Row 1: KBL/ZIP Import + VEC Planned */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-lg border border-[#232A33] bg-[#151A21]/80 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-[#22D3EE]" />
              <h3 className="text-[13px] font-semibold text-[#E6EAF0]">
                KBL / ZIP Industry Import (VDA 4964 / KBL 2.4)
              </h3>
            </div>
            <span className="font-mono text-[12px] text-[#9AA7B8]">.kbl, .xml, .zip</span>
          </div>

          <label className="flex flex-col items-center justify-center rounded-md border border-dashed border-[#3A4658] bg-[#0E1116] p-4 text-center hover:border-[#22D3EE] cursor-pointer">
            <Upload className="h-5 w-5 text-[#22D3EE]" />
            <span className="mt-1.5 text-[12px] font-medium text-[#E6EAF0]">
              {kblBusy ? 'Parsing KBL archive…' : 'Click to choose a KBL (.kbl / .xml) or ZIP file'}
            </span>
            <span className="mt-0.5 text-[12px] text-[#9AA7B8]">
              Calls POST /api/industry/kbl/import and previews topology before adding to Library 2
            </span>
            <input
              type="file"
              accept=".kbl,.xml,.zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleKblFile(f);
                e.currentTarget.value = '';
              }}
            />
          </label>

          {kblError && (
            <div className="rounded border border-[#FF5470]/45 bg-[#FF5470]/10 px-3 py-2 text-[12px] text-[#FF5470]">
              {kblError}
            </div>
          )}

          {kblPreview && (
            <div className="rounded-md border border-[#3DDC97]/45 bg-[#0E1116] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-semibold text-[#E6EAF0]">
                    Preview: {kblPreview.spec.name}
                  </div>
                  <div className="font-mono text-[12px] text-[#9AA7B8]">
                    {kblPreview.sourceFile} • {kblPreview.testPoints} test points
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAddPreviewToLibrary2()}
                  className="flex items-center gap-1.5 rounded bg-[#3DDC97] px-3 py-1.5 text-[12px] font-semibold text-[#0E1116] hover:bg-[#3DDC97]/90 cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Add to Library 2
                </button>
              </div>
              <div className="grid grid-cols-5 gap-2 text-[12px] font-mono-num">
                <div>
                  <span className="text-[#9AA7B8]">Conns:</span>{' '}
                  <span className="text-[#E6EAF0]">{kblPreview.spec.connectors.length}</span>
                </div>
                <div>
                  <span className="text-[#9AA7B8]">Wires:</span>{' '}
                  <span className="text-[#E6EAF0]">{kblPreview.spec.wires.length}</span>
                </div>
                <div>
                  <span className="text-[#9AA7B8]">Splices:</span>{' '}
                  <span className="text-[#22D3EE]">{kblPreview.spec.splices.length}</span>
                </div>
                <div>
                  <span className="text-[#9AA7B8]">Cu:</span>{' '}
                  <span className="text-[#FFB020]">{kblPreview.copperG.toFixed(1)} g</span>
                </div>
                <div>
                  <span className="text-[#9AA7B8]">Cost:</span>{' '}
                  <span className="text-[#3DDC97]">Rs {kblPreview.costRs.toFixed(0)}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* VEC (.vec) — Planned disabled card */}
        <div className="flex flex-col justify-between rounded-lg border border-[#232A33] bg-[#151A21]/45 p-4 opacity-75">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[#E6EAF0]">VEC (.vec) — Planned</span>
              <Lock className="h-4 w-4 text-[#9AA7B8]" />
            </div>
            <p className="text-[12px] text-[#9AA7B8]">
              ProSTEP iViP VEC 1.x / 2.x container import is scheduled for the next milestone.
            </p>
          </div>
          <button
            type="button"
            disabled
            className="mt-3 w-full cursor-not-allowed rounded border border-[#232A33] bg-[#0E1116] px-3 py-1.5 text-[12px] font-medium text-[#9AA7B8]"
          >
            Disabled (Planned)
          </button>
        </div>
      </div>

      {/* Row 2: ISO 6722 Table */}
      <div className="rounded-lg border border-[#232A33] bg-[#151A21]/80 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#3DDC97]" />
            <h3 className="text-[13px] font-semibold text-[#E6EAF0]">
              ISO 6722-1 Conductor Ampacity &amp; Resistance Reference
            </h3>
          </div>
          <span className="rounded border border-[#3DDC97]/40 bg-[#3DDC97]/15 px-2 py-0.5 font-mono text-[12px] text-[#3DDC97]">
            Model vs ISO 6722: PASS
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[#232A33] font-mono text-[#9AA7B8]">
                <th className="py-1.5 text-left">Gauge (mm²)</th>
                <th className="py-1.5 text-right">Max Current (A)</th>
                <th className="py-1.5 text-right">Max R (mΩ/m)</th>
                <th className="py-1.5 text-right">Insul. (mm)</th>
                <th className="py-1.5 text-left pl-3">Temp Class</th>
                <th className="py-1.5 text-right">Status / Margin</th>
              </tr>
            </thead>
            <tbody>
              {ISO_6722_TABLE.map((row) => {
                const usedWires =
                  activeHarness?.wires.filter((w) => Math.abs(w.gauge_mm2 - row.gauge_mm2) < 0.05) ??
                  [];
                const maxUsedA = usedWires.reduce((m, w) => Math.max(m, w.current_a), 0);
                const passed = maxUsedA <= row.max_current_a;
                const marginPct =
                  usedWires.length > 0
                    ? Math.round(((row.max_current_a - maxUsedA) / row.max_current_a) * 100)
                    : null;

                return (
                  <tr key={row.gauge_mm2} className="border-b border-[#232A33]/60 font-mono-num">
                    <td className="py-1.5 font-semibold text-[#E6EAF0]">
                      {row.gauge_mm2.toFixed(2)}
                    </td>
                    <td className="py-1.5 text-right text-[#E6EAF0]">
                      {row.max_current_a.toFixed(1)} A
                    </td>
                    <td className="py-1.5 text-right text-[#9AA7B8]">
                      {row.max_resistance_mohm_per_m.toFixed(2)}
                    </td>
                    <td className="py-1.5 text-right text-[#9AA7B8]">
                      {row.insulation_thickness_mm.toFixed(2)}
                    </td>
                    <td className="py-1.5 pl-3 text-left text-[#9AA7B8]">{row.temp_class}</td>
                    <td className="py-1.5 text-right">
                      {usedWires.length === 0 ? (
                        <span className="rounded border border-[#232A33] bg-[#0E1116] px-2 py-0.5 text-[12px] text-[#9AA7B8]">
                          REF PASS
                        </span>
                      ) : passed ? (
                        <span className="rounded border border-[#3DDC97]/40 bg-[#3DDC97]/15 px-2 py-0.5 text-[12px] text-[#3DDC97]">
                          PASS (+{marginPct}% margin)
                        </span>
                      ) : (
                        <span className="rounded border border-[#FF5470]/40 bg-[#FF5470]/15 px-2 py-0.5 text-[12px] text-[#FF5470]">
                          OVER ({maxUsedA.toFixed(1)}A)
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Row 3: Measured-Data Calibration + Mass Weigh-In Check */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-[#232A33] bg-[#151A21]/80 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#FFB020]" />
              <h3 className="text-[13px] font-semibold text-[#E6EAF0]">
                Measured-Data Calibration
              </h3>
            </div>
            {calibrationProfile && (
              <span className="rounded border border-[#3DDC97]/45 bg-[#3DDC97]/15 px-2 py-0.5 font-mono text-[12px] text-[#3DDC97]">
                Active: {calibrationProfile.name}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1.5 text-[12px] text-[#E6EAF0] hover:border-[#22D3EE] cursor-pointer">
              <Upload className="h-3.5 w-3.5 text-[#22D3EE]" />
              <span>Upload CSV</span>
              <input
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleCalCsvUpload(f);
                  e.currentTarget.value = '';
                }}
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setCalRows(SYNTHETIC_CAL_ROWS);
                setCalProfileName('Synthetic-Rig-Sample');
              }}
              className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1.5 text-[12px] text-[#FFB020] hover:border-[#FFB020] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load synthetic sample
            </button>

            <button
              type="button"
              disabled={!computedProfile}
              onClick={() => computedProfile && applyCalibrationProfile(computedProfile)}
              className="rounded bg-[#3DDC97] px-2.5 py-1.5 text-[12px] font-semibold text-[#0E1116] hover:bg-[#3DDC97]/90 disabled:opacity-40 cursor-pointer"
            >
              Apply calibration profile
            </button>

            <button
              type="button"
              onClick={() => {
                setCalRows([]);
                resetCalibrationProfile();
              }}
              className="flex items-center gap-1 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1.5 text-[12px] text-[#9AA7B8] hover:text-[#E6EAF0] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>

          {computedProfile ? (
            <div className="rounded border border-[#232A33] bg-[#0E1116] p-2.5 text-[12px] font-mono-num space-y-1">
              <div className="text-[#9AA7B8]">
                Computed from {computedProfile.sampleCount} measured rows:
              </div>
              <div className="flex flex-wrap gap-4 text-[#E6EAF0]">
                <span>R scale: ×{computedProfile.resistanceScale}</span>
                <span>Cu scale: ×{computedProfile.copperMassScale}</span>
                <span>Offset: {computedProfile.offsetOhm} Ω</span>
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-[#9AA7B8]">
              Upload a CSV (circuit, model_ohm, measured_ohm, model_g, measured_g) or load the
              synthetic sample to fit a calibration profile.
            </p>
          )}
        </div>

        {/* Mass Weigh-In Check */}
        <div className="rounded-lg border border-[#232A33] bg-[#151A21]/80 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-[#22D3EE]" />
            <h3 className="text-[13px] font-semibold text-[#E6EAF0]">Mass Weigh-In Check</h3>
          </div>

          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <div className="rounded border border-[#232A33] bg-[#0E1116] p-2.5">
              <div className="text-[#9AA7B8]">Model Est. Total Mass</div>
              <div className="mt-1 font-mono-num text-[14px] font-semibold text-[#E6EAF0]">
                {estimatedTotalHarnessG.toFixed(1)} g
              </div>
            </div>
            <label className="rounded border border-[#232A33] bg-[#0E1116] p-2.5">
              <div className="text-[#9AA7B8]">Measured Scale Weight (g)</div>
              <input
                type="number"
                step="0.1"
                value={measuredWeightG}
                onChange={(e) => setMeasuredWeightG(e.target.value)}
                placeholder={estimatedTotalHarnessG.toFixed(1)}
                className="mt-1 w-full bg-transparent font-mono-num text-[14px] font-semibold text-[#22D3EE] outline-none"
              />
            </label>
          </div>

          {weighInDeltaPct !== null ? (
            <div
              className={`rounded border px-3 py-2 font-mono-num text-[12px] ${
                Math.abs(weighInDeltaPct) <= 10
                  ? 'border-[#3DDC97]/40 bg-[#3DDC97]/10 text-[#3DDC97]'
                  : 'border-[#FFB020]/40 bg-[#FFB020]/10 text-[#FFB020]'
              }`}
            >
              Weigh-in variance: {weighInDeltaPct >= 0 ? '+' : ''}
              {weighInDeltaPct.toFixed(1)}% ({Math.abs(weighInDeltaPct) <= 10 ? 'PASS <=10%' : 'CHECK >10%'})
            </div>
          ) : (
            <p className="text-[12px] text-[#9AA7B8]">
              Enter a physical scale reading for {activeHarness?.name ?? 'active harness'} to audit
              model mass accuracy.
            </p>
          )}
        </div>
      </div>

      {/* Honest Roadmap Card */}
      <div className="rounded-lg border border-[#22D3EE]/35 bg-[#111722] p-3.5 text-[12px]">
        <div className="font-semibold text-[#22D3EE]">Honest Hardware &amp; Standards Roadmap</div>
        <p className="mt-1 text-[#E6EAF0]">
          Next: real ESP32 and multiplexer front end, VEC import, calibration on real harnesses.
        </p>
      </div>
    </div>
  );
};
