import React, { useEffect } from 'react';
import { Cable, FileCode2, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const Library2Tab: React.FC = () => {
  const {
    library2Items,
    library2Loading,
    library2Error,
    fetchLibrary2,
    loadLibraryHarnessOnBench,
    setCompareA,
    setCompareB,
    deleteLibrary2Item,
    loadedHarnessId,
    compareHarnessId,
    setLibraryTab,
  } = useAppStore();

  useEffect(() => {
    if (library2Items.length === 0 && !library2Loading) {
      void fetchLibrary2();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (library2Loading && library2Items.length === 0) {
    return (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="h-44 animate-pulse rounded-lg border border-[#232A33] bg-[#151A21]/75 p-4"
          />
        ))}
      </div>
    );
  }

  if (library2Items.length === 0) {
    return (
      <div className="space-y-4">
        {library2Error && (
          <div className="flex items-center justify-between rounded-md border border-[#FFB020]/40 bg-[#FFB020]/10 px-3 py-2 text-[12px] text-[#E6EAF0]">
            <span>Library 2 API status: {library2Error}</span>
            <button
              type="button"
              onClick={() => void fetchLibrary2()}
              className="flex items-center gap-1.5 rounded border border-[#FFB020]/60 bg-[#0E1116] px-2.5 py-1 text-[12px] font-semibold text-[#FFB020] hover:bg-[#FFB020]/15 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        )}

        <div className="rounded-lg border border-dashed border-[#232A33] bg-[#151A21]/60 p-6 text-center">
          <FileCode2 className="mx-auto h-8 w-8 text-[#22D3EE]" />
          <h3 className="mt-2 text-[14px] font-semibold text-[#E6EAF0]">
            No Library 2 public KBL samples loaded yet
          </h3>
          <p className="mx-auto mt-1 max-w-lg text-[12px] text-[#9AA7B8]">
            Import open-source automotive KBL / ZIP harnesses to inspect real-world connector,
            splice, and copper BOM topologies with CC BY-SA 4.0 attribution.
          </p>

          <div className="mx-auto mt-4 grid max-w-xl grid-cols-1 gap-3 text-left sm:grid-cols-2">
            <div className="rounded-md border border-[#232A33] bg-[#0E1116] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[#E6EAF0]">VW Old Beetle</span>
                <span className="rounded border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-1.5 py-0.5 font-mono text-[12px] text-[#22D3EE]">
                  CC BY-SA 4.0
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[#9AA7B8]">
                Classic multi-branch chassis harness KBL sample (&gt;16p Analysis mode).
              </p>
            </div>

            <div className="rounded-md border border-[#232A33] bg-[#0E1116] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[#E6EAF0]">VOBES Component Box</span>
                <span className="rounded border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-1.5 py-0.5 font-mono text-[12px] text-[#22D3EE]">
                  CC BY-SA 4.0
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[#9AA7B8]">
                Compact relay/fuse junction sub-harness KBL sample.
              </p>
            </div>
          </div>

          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => setLibraryTab('industry')}
              className="flex items-center gap-1.5 rounded bg-[#22D3EE] px-3.5 py-1.5 text-[12px] font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Choose KBL files
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#232A33] bg-[#151A21]/75 px-3 py-2 text-[12px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#E6EAF0]">
            Real Public Samples ({library2Items.length})
          </span>
          <span className="rounded border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2 py-0.5 font-mono text-[12px] text-[#22D3EE]">
            CC BY-SA 4.0
          </span>
        </div>
        <button
          type="button"
          onClick={() => void fetchLibrary2()}
          className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1 text-[12px] text-[#9AA7B8] hover:text-[#E6EAF0] cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {library2Items.map((item) => {
          const isAnalysisMode = item.test_points > 16;
          const isBenchLoaded = loadedHarnessId === item.id;
          const isCmpB = compareHarnessId === item.id;

          return (
            <div
              key={item.id}
              className={`flex flex-col justify-between rounded-lg border bg-[#151A21]/80 p-3.5 transition-colors ${
                isBenchLoaded
                  ? 'border-[#3DDC97] ring-1 ring-[#3DDC97]/40'
                  : 'border-[#232A33] hover:border-[#3A4658]'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Cable className="h-4 w-4 shrink-0 text-[#22D3EE]" />
                      <h3 className="truncate text-[13px] font-semibold text-[#E6EAF0]" title={item.name}>
                        {item.name}
                      </h3>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[12px] text-[#9AA7B8]" title={item.source_file}>
                      Source: {item.source_file}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[12px] font-semibold ${
                        isAnalysisMode
                          ? 'border-[#FFB020]/50 bg-[#FFB020]/15 text-[#FFB020]'
                          : 'border-[#3DDC97]/50 bg-[#3DDC97]/15 text-[#3DDC97]'
                      }`}
                    >
                      {isAnalysisMode ? 'Analysis mode' : 'Scannable'}
                    </span>
                    {item.source === 'imported' && (
                      <button
                        type="button"
                        onClick={() => void deleteLibrary2Item(item.id)}
                        title="Delete user-imported Library 2 sample"
                        className="rounded p-1 text-[#9AA7B8] hover:bg-[#FF5470]/15 hover:text-[#FF5470] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-md border border-[#232A33] bg-[#0E1116] p-2.5 text-[12px] font-mono-num">
                  <div>
                    <div className="text-[#9AA7B8]">Connectors</div>
                    <div className="font-semibold text-[#E6EAF0]">{item.connectors_count}</div>
                  </div>
                  <div>
                    <div className="text-[#9AA7B8]">Wires</div>
                    <div className="font-semibold text-[#E6EAF0]">{item.wires_count}</div>
                  </div>
                  <div>
                    <div className="text-[#9AA7B8]">Splices</div>
                    <div className="font-semibold text-[#22D3EE]">{item.splices_count}</div>
                  </div>
                  <div>
                    <div className="text-[#9AA7B8]">Test points</div>
                    <div className="font-semibold text-[#E6EAF0]">{item.test_points}p</div>
                  </div>
                  <div>
                    <div className="text-[#9AA7B8]">Copper</div>
                    <div className="font-semibold text-[#FFB020]">{item.copper_mass_g.toFixed(1)} g</div>
                  </div>
                  <div>
                    <div className="text-[#9AA7B8]">Est. Cost</div>
                    <div className="font-semibold text-[#3DDC97]">Rs {item.total_cost_rs.toFixed(0)}</div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[12px]">
                  <span className="rounded border border-[#232A33] bg-[#0E1116] px-2 py-0.5 font-mono text-[#9AA7B8]">
                    {item.attribution || 'CC BY-SA 4.0'}
                  </span>
                  <span className="font-mono text-[#9AA7B8]">{item.id}</span>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void loadLibraryHarnessOnBench(item.id)}
                  className={`flex-1 rounded px-2.5 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                    isBenchLoaded
                      ? 'bg-[#3DDC97] text-[#0E1116]'
                      : 'bg-[#0E1116] text-[#E6EAF0] border border-[#232A33] hover:bg-[#22D3EE] hover:text-[#0E1116]'
                  }`}
                >
                  {isBenchLoaded ? 'Loaded' : 'Load'}
                </button>
                <button
                  type="button"
                  onClick={() => setCompareA(item.id)}
                  className={`rounded border px-2.5 py-1.5 text-[12px] font-mono cursor-pointer ${
                    loadedHarnessId === item.id
                      ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#22D3EE]'
                      : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
                  }`}
                >
                  Set A
                </button>
                <button
                  type="button"
                  onClick={() => setCompareB(item.id)}
                  className={`rounded border px-2.5 py-1.5 text-[12px] font-mono cursor-pointer ${
                    isCmpB
                      ? 'border-[#FF8A3D] bg-[#FF8A3D]/15 text-[#FF8A3D]'
                      : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
                  }`}
                >
                  Set B
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
