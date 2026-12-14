import React, { useEffect, useState } from 'react';
import { RotateCcw, Save, Settings, X } from 'lucide-react';
import type { BenchmarkSettings } from '@contracts/types';
import { DEFAULT_SETTINGS } from '../store/fixtures';
import { useAppStore } from '../store/useAppStore';

interface NumberFieldProps {
  label: string;
  unit: string;
  value: number;
  step?: number;
  onChange: (v: number) => void;
}

const NumberField: React.FC<NumberFieldProps> = ({
  label,
  unit,
  value,
  step = 0.1,
  onChange,
}) => (
  <label className="flex items-center justify-between gap-3 rounded border border-[#232A33] bg-[#0E1116] px-3 py-2">
    <div>
      <div className="text-xs font-medium text-[#E6EAF0]">{label}</div>
      <div className="text-[11px] font-mono text-[#8B95A3]">{unit}</div>
    </div>
    <input
      type="number"
      step={step}
      min={0}
      value={Number.isNaN(value) ? 0 : value}
      onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      className="w-24 rounded border border-[#232A33] bg-[#151A21] px-2 py-1 text-right font-mono-num text-xs text-[#E6EAF0] outline-none focus:border-[#22D3EE]"
    />
  </label>
);

export const SettingsDrawer: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    settings,
    updateSettings,
    reducedMotion,
    setReducedMotion,
    guidedIntroEnabled,
    setGuidedIntroEnabled,
  } = useAppStore();

  const [draft, setDraft] = useState<BenchmarkSettings>(settings);

  useEffect(() => {
    if (settingsOpen) {
      setDraft(settings);
    }
  }, [settingsOpen, settings]);

  if (!settingsOpen) return null;

  const handleSave = async () => {
    await updateSettings(draft);
    setSettingsOpen(false);
  };

  const handleReset = () => {
    setDraft(DEFAULT_SETTINGS);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
      onClick={() => setSettingsOpen(false)}
    >
      <aside
        className="flex h-full w-[380px] max-w-[92vw] flex-col border-l border-[#232A33] bg-[#151A21] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#232A33] px-4 py-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-[#22D3EE]" />
            <h2 className="text-sm font-semibold text-[#E6EAF0]">
              Cost Model &amp; Studio Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded p-1 text-[#8B95A3] hover:bg-[#1B222C] hover:text-[#E6EAF0] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <section className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#8B95A3]">
              Unit Material &amp; Assembly Costs
            </div>
            <NumberField
              label="Copper Price"
              unit="Rs / gram"
              step={0.05}
              value={draft.copper_price_per_g}
              onChange={(v) => setDraft({ ...draft, copper_price_per_g: v })}
            />
            <NumberField
              label="Connector Housing"
              unit="Rs / connector"
              step={1}
              value={draft.connector_cost_rs}
              onChange={(v) => setDraft({ ...draft, connector_cost_rs: v })}
            />
            <NumberField
              label="Splice Joint"
              unit="Rs / splice"
              step={0.5}
              value={draft.splice_cost_rs}
              onChange={(v) => setDraft({ ...draft, splice_cost_rs: v })}
            />
            <NumberField
              label="Wire Termination"
              unit="Rs / crimp end"
              step={0.5}
              value={draft.wire_termination_cost_rs}
              onChange={(v) => setDraft({ ...draft, wire_termination_cost_rs: v })}
            />
          </section>

          <section className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#8B95A3]">
              Complexity Score Weights
            </div>
            <NumberField
              label="Circuit Weight"
              unit="pts / circuit"
              step={0.5}
              value={draft.weight_circuits}
              onChange={(v) => setDraft({ ...draft, weight_circuits: v })}
            />
            <NumberField
              label="Splice Weight"
              unit="pts / splice"
              step={0.5}
              value={draft.weight_splices}
              onChange={(v) => setDraft({ ...draft, weight_splices: v })}
            />
            <NumberField
              label="Connector Weight"
              unit="pts / connector"
              step={0.5}
              value={draft.weight_connectors}
              onChange={(v) => setDraft({ ...draft, weight_connectors: v })}
            />
          </section>

          <section className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#8B95A3]">
              Accessibility &amp; Motion
            </div>
            <label className="flex items-center justify-between rounded border border-[#232A33] bg-[#0E1116] px-3 py-2.5 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-[#E6EAF0]">Reduced Motion</div>
                <div className="text-[11px] text-[#8B95A3]">
                  Disable animated transitions &amp; count-ups
                </div>
              </div>
              <input
                type="checkbox"
                checked={reducedMotion}
                onChange={(e) => setReducedMotion(e.target.checked)}
                className="h-4 w-4 accent-[#22D3EE]"
              />
            </label>
            <label className="flex items-center justify-between rounded border border-[#232A33] bg-[#0E1116] px-3 py-2.5 cursor-pointer">
              <div>
                <div className="text-xs font-medium text-[#E6EAF0]">Guided first scan</div>
                <div className="text-[11px] text-[#8B95A3]">
                  Show step-by-step callouts on first scan of each harness
                </div>
              </div>
              <input
                type="checkbox"
                checked={guidedIntroEnabled}
                onChange={(e) => setGuidedIntroEnabled(e.target.checked)}
                className="h-4 w-4 accent-[#22D3EE]"
              />
            </label>
          </section>
        </div>

        <div className="flex items-center justify-between border-t border-[#232A33] px-4 py-3">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-3 py-1.5 text-xs font-medium text-[#8B95A3] hover:bg-[#1B222C] hover:text-[#E6EAF0] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            className="flex items-center gap-1.5 rounded bg-[#22D3EE] px-4 py-1.5 text-xs font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            Apply &amp; Recompute
          </button>
        </div>
      </aside>
    </div>
  );
};
