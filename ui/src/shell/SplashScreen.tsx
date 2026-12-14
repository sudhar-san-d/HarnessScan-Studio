import React, { useEffect, useState } from 'react';
import { Cpu, ShieldCheck } from 'lucide-react';

interface SplashScreenProps {
  onDone: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onDone }) => {
  const [progress, setProgress] = useState(15);

  useEffect(() => {
    const t1 = setTimeout(() => setProgress(62), 180);
    const t2 = setTimeout(() => setProgress(100), 560);
    const t3 = setTimeout(() => onDone(), 1050);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [onDone]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E1116] text-[#E6EAF0]">
      <div className="w-[420px] rounded-lg border border-[#232A33] bg-[#151A21] p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-[#FFB020]/30 bg-[#FFB020]/10 text-[#FFB020]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-[#E6EAF0]">
                HarnessScan Studio
              </h1>
              <p className="text-xs font-mono text-[#8B95A3]">
                Firmware v0.9-sim • 16-Ch Mux Analyzer
              </p>
            </div>
          </div>
          <span className="rounded border border-[#FFB020]/40 bg-[#FFB020]/15 px-2 py-0.5 text-[11px] font-mono font-semibold tracking-wider text-[#FFB020]">
            SIMULATION
          </span>
        </div>

        <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-[#0E1116] border border-[#232A33]">
          <div
            className="h-full bg-[#22D3EE] transition-all duration-300 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-xs text-[#8B95A3]">
          <span className="flex items-center gap-1.5 font-mono">
            <ShieldCheck className="h-3.5 w-3.5 text-[#3DDC97]" />
            Initializing offline-ready fixture engine...
          </span>
          <button
            type="button"
            onClick={onDone}
            className="text-xs text-[#8B95A3] hover:text-[#E6EAF0] underline underline-offset-2 cursor-pointer"
          >
            Skip
          </button>
        </div>
      </div>
    </div>
  );
};
