import React, { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Compass, Pause, Play, X } from 'lucide-react';
import { BottomTabId, useAppStore, WorkspaceId } from '../store/useAppStore';

interface TourStepDef {
  title: string;
  caption: string;
  targetLabel: string;
  workspace?: WorkspaceId;
  bottomTab?: BottomTabId;
  action?: () => void;
}

const TOUR_STEPS: TourStepDef[] = [
  {
    title: '1. Simulation Rig & Safety Badge',
    caption:
      'HarnessScan Studio operates in explicit SIMULATION mode (amber badge). The ESP32-SIM 16-channel CD74HC4067 mux rig scans all 120 pin pairs deterministically.',
    targetLabel: 'Titlebar & Bench Rig',
    workspace: 'bench',
    bottomTab: 'serial',
  },
  {
    title: '2. Deterministic Continuity Scan',
    caption:
      'Click Run Scan (or press R) at 1x, 10x, or Instant speed. Every pair yields an ADC reading and resistance estimate, streamed over WebSocket.',
    targetLabel: 'Command Bar & 16x16 Matrix',
    workspace: 'bench',
    bottomTab: 'adc',
  },
  {
    title: '3. Sabotage Fault Injection',
    caption:
      'Use the right Inspector panel to inject OPEN, SHORT, SWAP, or EXTRA_SPLICE faults and verify that the scanner catches 100% of injected anomalies.',
    targetLabel: 'Inspector Fault Toggles',
    workspace: 'bench',
    bottomTab: 'netlist',
  },
  {
    title: '4. Netlist Topology Graph',
    caption:
      'Union-Find groups connected pins into electrical nets. Splices (3+ pins) and 2-pin circuits are rendered interactively with linked pin selection.',
    targetLabel: 'Graph Workspace',
    workspace: 'graph',
  },
  {
    title: '5. Pin-Permutation Invariant Compare',
    caption:
      'Competitor Harness B uses permuted pin numbers. Our WL+LAP graph matcher proves topological isomorphism regardless of connector pin relabeling.',
    targetLabel: 'Compare Workspace (A vs B)',
    workspace: 'compare',
  },
  {
    title: '6. Copper Mass & BOM Cost Benchmark',
    caption:
      'Compare Golden Harness A against Competitor B across copper mass (g), splice count, complexity score, and unit BOM cost (Rs).',
    targetLabel: 'Benchmark Workspace',
    workspace: 'benchmark',
  },
  {
    title: '7. Independent Hand-Calc Verification',
    caption:
      'Every cost figure is cross-checked against an independent hand-calculation formula, guaranteeing <10% variance for engineering auditability.',
    targetLabel: 'Hand-Calc Verification Card',
    workspace: 'benchmark',
  },
  {
    title: '8. Rule-Based Optimization & What-If',
    caption:
      'In the Report workspace, click "Apply & Recompute" on suggestions (e.g. Remove Redundant Wire, Downsize 2.5mm2) to see live cost and mass savings.',
    targetLabel: 'Report Suggestions',
    workspace: 'report',
  },
  {
    title: '9. Printable Report & CSV/JSON Export',
    caption:
      'Export machine-readable JSON/CSV or print a one-page engineering summary watermarked "Simulated data".',
    targetLabel: 'Report Export Controls',
    workspace: 'report',
  },
  {
    title: '10. Automated Validation Suite',
    caption:
      'The Validation Panel runs 10/10 scan repeatability, 50x random relabel isomorphism, fault recall, hand-calc <10%, and offline zero-net checks.',
    targetLabel: 'Bottom Dock -> Validation',
    workspace: 'bench',
    bottomTab: 'validation',
  },
  {
    title: '11. (Optional) Library 2 & Sub-Harness Extractor',
    caption:
      'Open Library 2 for real public KBL samples (CC BY-SA 4.0). Harnesses >16 pins switch to Analysis mode with a <=16p Sub-Harness Extractor for the bench.',
    targetLabel: 'Library 2 & Bench Extractor',
    workspace: 'bench',
    action: () => {
      useAppStore.getState().setLibraryTab('lib2');
    },
  },
  {
    title: '12. (Optional) Decide: Verdict & ISO 6722 Wire Sizing',
    caption:
      'Use Decide (key 6) for an explainable Adopt/Keep verdict, editable per-circuit ISO 6722 wire sizing, splice pruning, and 10-unit Batch QC.',
    targetLabel: 'Decide Workspace',
    workspace: 'decide',
    action: () => {
      useAppStore.getState().setDecideTab('verdict');
    },
  },
  {
    title: '13. (Optional) Fleet Pareto & Recommendation',
    caption:
      'In Benchmark -> Fleet, explore the Copper vs Cost Pareto scatter, normalized per-circuit table, and annual fleet savings estimate.',
    targetLabel: 'Benchmark -> Fleet',
    workspace: 'benchmark',
    action: () => {
      useAppStore.getState().setBenchmarkSubView('fleet');
    },
  },
];

export const JudgeTour: React.FC = () => {
  const {
    tourActive,
    tourStep,
    tourPaused,
    setTourActive,
    setTourStep,
    setTourPaused,
    setWorkspace,
    setBottomTab,
  } = useAppStore();

  const step = TOUR_STEPS[tourStep] ?? TOUR_STEPS[0];

  useEffect(() => {
    if (!tourActive) return;
    if (step.workspace) setWorkspace(step.workspace);
    if (step.bottomTab) setBottomTab(step.bottomTab);
    if (step.action) step.action();
  }, [tourActive, tourStep, step, setWorkspace, setBottomTab]);

  // 18s per step * 10 steps = 180s (3-minute autopilot)
  useEffect(() => {
    if (!tourActive || tourPaused) return;
    const timer = setTimeout(() => {
      if (tourStep < TOUR_STEPS.length - 1) {
        setTourStep(tourStep + 1);
      } else {
        setTourActive(false);
      }
    }, 18000);
    return () => clearTimeout(timer);
  }, [tourActive, tourPaused, tourStep, setTourStep, setTourActive]);

  if (!tourActive) return null;

  const pct = ((tourStep + 1) / TOUR_STEPS.length) * 100;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4 no-print">
      <div className="pointer-events-auto w-[580px] max-w-full rounded-lg border border-[#22D3EE]/50 bg-[#151A21]/95 p-4 shadow-2xl backdrop-blur-md">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-[#22D3EE]" />
            <span className="text-xs font-mono font-semibold text-[#22D3EE]">
              JUDGE TOUR • STEP {tourStep + 1} / {TOUR_STEPS.length}
            </span>
            <span className="rounded border border-[#232A33] bg-[#0E1116] px-2 py-0.5 text-[11px] font-mono text-[#8B95A3]">
              {step.targetLabel}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTourActive(false)}
            className="rounded p-1 text-[#8B95A3] hover:bg-[#1B222C] hover:text-[#E6EAF0] cursor-pointer"
            title="Exit Tour"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h3 className="text-sm font-semibold text-[#E6EAF0]">{step.title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-[#8B95A3]">{step.caption}</p>

        <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#0E1116]">
          <div
            className="h-full bg-[#22D3EE] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="mt-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setTourPaused(!tourPaused)}
            className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1 text-xs text-[#E6EAF0] hover:bg-[#1B222C] cursor-pointer"
          >
            {tourPaused ? <Play className="h-3.5 w-3.5 text-[#3DDC97]" /> : <Pause className="h-3.5 w-3.5 text-[#FFB020]" />}
            {tourPaused ? 'Resume' : 'Pause'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={tourStep === 0}
              onClick={() => setTourStep(Math.max(0, tourStep - 1))}
              className="flex items-center gap-1 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1 text-xs text-[#E6EAF0] hover:bg-[#1B222C] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Back
            </button>
            {tourStep < TOUR_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setTourStep(tourStep + 1)}
                className="flex items-center gap-1 rounded bg-[#22D3EE] px-3 py-1 text-xs font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 cursor-pointer"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setTourActive(false)}
                className="rounded bg-[#3DDC97] px-3 py-1 text-xs font-semibold text-[#0E1116] hover:bg-[#3DDC97]/90 cursor-pointer"
              >
                Finish Tour
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
