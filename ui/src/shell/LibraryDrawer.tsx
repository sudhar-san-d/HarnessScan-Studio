import React, { useMemo, useState } from 'react';
import {
  Download,
  Library,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildTemplateCsv,
  LIBRARY_CARS,
  type LibraryItem,
  type LibraryTier,
  SYNTHETIC_NOTICE,
  TIER_META,
} from '../store/libraryData';
import { type LibraryTabId, useAppStore } from '../store/useAppStore';
import { IndustryCalibrationTab } from './IndustryCalibrationTab';
import { Library2Tab } from './Library2Tab';
import { TierBadge } from './TierBadge';

type SourceFilter = 'all' | 'builtin' | 'imported';
type SortKey = 'tier' | 'cost' | 'copper' | 'complexity';

export async function triggerTemplateDownload(): Promise<void> {
  try {
    const res = await fetch('/api/library/template');
    if (res.ok) {
      const text = await res.text();
      downloadTextFile(text, 'harnessscan-library-template.csv', 'text/csv;charset=utf-8;');
      return;
    }
  } catch {
    // Offline fallback
  }
  downloadTextFile(buildTemplateCsv(), 'harnessscan-library-template.csv', 'text/csv;charset=utf-8;');
}

function downloadTextFile(content: string, filename: string, mime: string) {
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

export const LibraryDrawer: React.FC = () => {
  const {
    libraryOpen,
    setLibraryOpen,
    libraryTab,
    setLibraryTab,
    setImportModalOpen,
    libraryItems,
    libraryLoading,
    libraryError,
    fetchLibrary,
    libraryNotice,
    loadedHarnessId,
    compareHarnessId,
    presenterMode,
    loadLibraryHarnessOnBench,
    setCompareA,
    setCompareB,
    deleteImportedHarness,
  } = useAppStore();

  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [carFilter, setCarFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('tier');

  const hasImported = useMemo(
    () => libraryItems.some((item) => item.source === 'imported'),
    [libraryItems]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return libraryItems.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (carFilter !== 'all' && item.car !== carFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.car.toLowerCase().includes(q) ||
        item.tier_label.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q)
      );
    });
  }, [libraryItems, search, sourceFilter, carFilter]);

  const carRows = useMemo(() => {
    const ordered: string[] = [...LIBRARY_CARS];
    for (const item of filteredItems) {
      if (!ordered.includes(item.car)) {
        ordered.push(item.car);
      }
    }
    if (carFilter !== 'all') {
      return ordered.filter((c) => c === carFilter);
    }
    return ordered.filter((car) => {
      if (sourceFilter === 'imported') {
        return filteredItems.some((i) => i.car === car);
      }
      if (car === 'Imported') {
        return filteredItems.some((i) => i.car === 'Imported');
      }
      return filteredItems.some((i) => i.car === car) || (sourceFilter === 'all' && !search.trim());
    });
  }, [filteredItems, carFilter, sourceFilter, search]);

  const getTierOrder = (): LibraryTier[] => {
    if (sortBy === 'tier') return [1, 2, 3, 4, 5];
    // Keep 5-column tier matrix or sort within car by chosen metric
    return [1, 2, 3, 4, 5];
  };

  if (!libraryOpen) return null;

  const tiers = getTierOrder();

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/65 backdrop-blur-[2px] no-print"
      onClick={() => setLibraryOpen(false)}
    >
      <aside
        className="flex h-full w-[78vw] min-w-[700px] max-w-[1140px] flex-col border-l border-[#232A33] bg-[#0E1116] text-[#E6EAF0] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="shrink-0 border-b border-[#232A33] bg-[#151A21] px-4 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Library className="h-5 w-5 text-[#22D3EE]" />
              <h2 className="text-[15px] font-semibold tracking-tight text-[#E6EAF0]">
                Harness Library
              </h2>
              <span className="rounded border border-[#FFB020]/50 bg-[#FFB020]/15 px-2.5 py-0.5 text-[12px] font-mono font-semibold text-[#FFB020]">
                {libraryTab === 'lib1'
                  ? libraryNotice || 'Synthetic, illustrative only, not OEM data'
                  : libraryTab === 'lib2'
                  ? 'Real public KBL samples • CC BY-SA 4.0'
                  : 'KBL Import, ISO 6722 & Calibration'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {libraryTab === 'lib1' && (
                <>
                  <a
                    href="/library/template"
                    onClick={(e) => {
                      e.preventDefault();
                      void triggerTemplateDownload();
                    }}
                    className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1.5 text-[12px] font-medium text-[#9AA7B8] hover:border-[#3A4658] hover:text-[#E6EAF0] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#22D3EE]" />
                    <span>Download template</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="flex items-center gap-1.5 rounded bg-[#22D3EE] px-3 py-1.5 text-[12px] font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import CSV</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setLibraryOpen(false)}
                title="Close Library"
                className="rounded border border-[#232A33] bg-[#0E1116] p-1.5 text-[#9AA7B8] hover:text-[#E6EAF0] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* 3 Top-Level Library Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#232A33] pb-2">
            {(
              [
                { id: 'lib1', label: 'Library 1: Synthetic cars' },
                { id: 'lib2', label: 'Library 2: Real public samples' },
                { id: 'industry', label: 'Industry import and calibration' },
              ] as Array<{ id: LibraryTabId; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLibraryTab(tab.id)}
                className={`rounded-md border px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                  libraryTab === tab.id
                    ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#22D3EE]'
                    : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search, Filters & Sort (Library 1 only) */}
          {libraryTab === 'lib1' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#9AA7B8]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search car, tier, or ID..."
                  className="w-48 rounded border border-[#232A33] bg-[#0E1116] py-1 pl-8 pr-2.5 text-[12px] text-[#E6EAF0] placeholder-[#9AA7B8] outline-none focus:border-[#22D3EE]"
                />
              </div>

              {/* Source Filter Chips */}
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'builtin', label: 'Built-in' },
                  { id: 'imported', label: 'Imported' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setSourceFilter(chip.id)}
                  className={`rounded border px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                    sourceFilter === chip.id
                      ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#22D3EE]'
                      : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}

              <span className="mx-1 h-4 w-px bg-[#232A33]" />

              {/* Per-car Chips */}
              <button
                type="button"
                onClick={() => setCarFilter('all')}
                className={`rounded border px-2 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                  carFilter === 'all'
                    ? 'border-[#3DDC97] bg-[#3DDC97]/15 text-[#3DDC97]'
                    : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
                }`}
              >
                All Cars
              </button>
              {LIBRARY_CARS.map((car) => (
                <button
                  key={car}
                  type="button"
                  onClick={() => setCarFilter(carFilter === car ? 'all' : car)}
                  className={`rounded border px-2 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                    carFilter === car
                      ? 'border-[#3DDC97] bg-[#3DDC97]/15 text-[#3DDC97]'
                      : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
                  }`}
                >
                  {car.split(' ')[1] ?? car}
                </button>
              ))}
            </div>

            {/* Sort Control */}
            <div className="flex items-center gap-1.5 text-[12px]">
              <span className="text-[#9AA7B8]">Sort:</span>
              {(
                [
                  { id: 'cost', label: 'Cost' },
                  { id: 'copper', label: 'Copper' },
                  { id: 'complexity', label: 'Complexity' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortBy(sortBy === s.id ? 'tier' : s.id)}
                  className={`rounded border px-2 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                    sortBy === s.id
                      ? 'border-[#FFB020] bg-[#FFB020]/15 text-[#FFB020]'
                      : 'border-[#232A33] bg-[#0E1116] text-[#9AA7B8] hover:text-[#E6EAF0]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {libraryTab === 'lib2' ? (
            <Library2Tab />
          ) : libraryTab === 'industry' ? (
            <IndustryCalibrationTab />
          ) : (
            <>
          {libraryError && (
            <div className="mb-3 flex items-center justify-between rounded-md border border-[#FF5470]/40 bg-[#FF5470]/10 px-3 py-2 text-[12px] text-[#E6EAF0]">
              <span>Library sync warning: {libraryError} (showing cached data)</span>
              <button
                type="button"
                onClick={() => void fetchLibrary()}
                className="rounded border border-[#FF5470]/60 bg-[#0E1116] px-2.5 py-1 text-[12px] font-semibold text-[#FF5470] hover:bg-[#FF5470]/20 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
          {libraryLoading && libraryItems.length === 0 ? (
            <div className="space-y-4">
              {[0, 1, 2].map((rowIdx) => (
                <div key={rowIdx} className="rounded-lg border border-[#232A33] bg-[#151A21]/75 p-3">
                  <div className="mb-2.5 h-4 w-40 animate-pulse rounded bg-[#232A33]" />
                  <div className="grid grid-cols-5 gap-2.5">
                    {[0, 1, 2, 3, 4].map((colIdx) => (
                      <div key={colIdx} className="h-32 animate-pulse rounded-md border border-[#232A33] bg-[#0E1116]" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : sourceFilter === 'imported' && !hasImported ? (
            <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[#232A33] bg-[#151A21]/60 p-6 text-center">
              <Upload className="h-8 w-8 text-[#9AA7B8]" />
              <div className="text-[14px] font-semibold text-[#E6EAF0]">
                No imported harnesses yet
              </div>
              <p className="max-w-md text-[12px] text-[#9AA7B8]">
                Import your own harness CSV or ZIP bundle to compare against the synthetic reference library.
              </p>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="rounded bg-[#22D3EE] px-3 py-1.5 text-[12px] font-semibold text-[#0E1116] hover:bg-[#22D3EE]/90 cursor-pointer"
                >
                  Import CSV
                </button>
                <a
                  href="/library/template"
                  onClick={(e) => {
                    e.preventDefault();
                    void triggerTemplateDownload();
                  }}
                  className="flex items-center gap-1.5 rounded border border-[#232A33] bg-[#0E1116] px-3 py-1.5 text-[12px] text-[#E6EAF0] hover:border-[#3A4658] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-[#22D3EE]" />
                  <span>Download template</span>
                </a>
              </div>
            </div>
          ) : carRows.length === 0 ? (
            <div className="flex h-48 items-center justify-center text-[13px] text-[#9AA7B8]">
              No harnesses match your current filter.
            </div>
          ) : (
            <div
              className="space-y-4"
              style={presenterMode ? { zoom: 1.2 } : undefined}
            >
              {/* Column Header Row */}
              <div className="grid grid-cols-5 gap-2.5 px-1">
                {tiers.map((tier) => (
                  <div key={tier} className="flex items-center justify-between">
                    <TierBadge tier={tier} />
                  </div>
                ))}
              </div>

              {/* Per-Car Rows */}
              {carRows.map((car) => {
                const carItems = filteredItems.filter((i) => i.car === car);
                const maxCost = Math.max(...carItems.map((i) => i.total_cost_rs), 1);
                const sortedCarItems = [...carItems].sort((a, b) => {
                  if (sortBy === 'cost') return b.total_cost_rs - a.total_cost_rs;
                  if (sortBy === 'copper') return b.copper_mass_g - a.copper_mass_g;
                  if (sortBy === 'complexity') return b.complexity_score - a.complexity_score;
                  return a.tier - b.tier;
                });

                const cells: Array<LibraryItem | undefined> =
                  sortBy === 'tier'
                    ? tiers.map((t) => carItems.find((i) => i.tier === t))
                    : sortedCarItems;
                const renderedCount = cells.filter(Boolean).length;

                return (
                  <section
                    key={car}
                    className="rounded-lg border border-[#232A33] bg-[#151A21]/75 p-3"
                  >
                    <div className="mb-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <h3 className="text-[13px] font-semibold text-[#E6EAF0]">{car}</h3>
                        <span className="rounded bg-[#0E1116] px-2 py-0.5 text-[12px] font-mono text-[#9AA7B8]">
                          {renderedCount} build{renderedCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <span className="text-[12px] text-[#9AA7B8]">
                        {SYNTHETIC_NOTICE}
                      </span>
                    </div>

                    <div className="grid grid-cols-5 gap-2.5">
                      {cells.map((item, idx) => {
                        if (!item) {
                          return (
                            <div
                              key={`empty-${car}-${idx}`}
                              className="flex min-h-[128px] items-center justify-center rounded border border-dashed border-[#232A33] bg-[#0E1116]/50 text-[12px] text-[#9AA7B8]"
                            >
                              —
                            </div>
                          );
                        }

                        const tierMeta = TIER_META[item.tier];
                        const costPct = Math.min(100, Math.max(12, Math.round((item.total_cost_rs / maxCost) * 100)));
                        const isBenchLoaded = loadedHarnessId === item.id;
                        const isCmpB = compareHarnessId === item.id;

                        return (
                          <div
                            key={item.id}
                            className={`flex flex-col justify-between rounded-md border bg-[#0E1116] p-2.5 transition-colors ${
                              isBenchLoaded
                                ? 'border-[#3DDC97] ring-1 ring-[#3DDC97]/40'
                                : 'border-[#232A33] hover:border-[#3A4658]'
                            }`}
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-1">
                                <TierBadge tier={item.tier} compact />
                                {item.source === 'imported' && (
                                  <button
                                    type="button"
                                    onClick={() => void deleteImportedHarness(item.id)}
                                    title="Delete imported harness"
                                    className="rounded p-1 text-[#9AA7B8] hover:bg-[#FF5470]/15 hover:text-[#FF5470] cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>

                              <div
                                className="truncate text-[12px] font-semibold text-[#E6EAF0]"
                                title={item.name}
                              >
                                {item.name}
                              </div>
                              <div
                                className="truncate font-mono text-[12px] text-[#9AA7B8]"
                                title={item.id}
                              >
                                {item.id}
                              </div>

                              {/* 3 Mono Numbers */}
                              <div className="grid grid-cols-3 gap-1 pt-0.5 text-[12px] font-mono-num">
                                <div>
                                  <div className="text-[#9AA7B8]">Cu</div>
                                  <div className="font-semibold text-[#FFB020]">
                                    {item.copper_mass_g.toFixed(0)}g
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[#9AA7B8]">Cost</div>
                                  <div className="font-semibold text-[#3DDC97]">
                                    Rs {item.total_cost_rs.toFixed(0)}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[#9AA7B8]">Splice</div>
                                  <div className="font-semibold text-[#22D3EE]">
                                    {item.splices_count}
                                  </div>
                                </div>
                              </div>

                              {/* Thin relative-cost bar within car */}
                              <div className="space-y-0.5">
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#151A21]">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${costPct}%`,
                                      backgroundColor: tierMeta.color,
                                    }}
                                  />
                                </div>
                                <div className="text-right font-mono text-[12px] text-[#9AA7B8]">
                                  {Math.round((item.total_cost_rs / maxCost) * 100)}% of Worse
                                </div>
                              </div>
                            </div>

                            {/* Actions: Load, Set A, Set B */}
                            <div className="mt-2.5 flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void loadLibraryHarnessOnBench(item.id)}
                                className={`flex-1 rounded px-1.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                                  isBenchLoaded
                                    ? 'bg-[#3DDC97] text-[#0E1116]'
                                    : 'bg-[#151A21] text-[#E6EAF0] hover:bg-[#22D3EE] hover:text-[#0E1116]'
                                }`}
                              >
                                {isBenchLoaded ? 'Loaded' : 'Load'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setCompareA(item.id)}
                                title="Set as Compare A (Reference)"
                                className={`rounded border px-1.5 py-1 text-[12px] font-mono transition-colors cursor-pointer ${
                                  loadedHarnessId === item.id
                                    ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#22D3EE]'
                                    : 'border-[#232A33] bg-[#151A21] text-[#9AA7B8] hover:text-[#E6EAF0]'
                                }`}
                              >
                                A
                              </button>
                              <button
                                type="button"
                                onClick={() => setCompareB(item.id)}
                                title="Set as Compare B (Target)"
                                className={`rounded border px-1.5 py-1 text-[12px] font-mono transition-colors cursor-pointer ${
                                  isCmpB
                                    ? 'border-[#FF8A3D] bg-[#FF8A3D]/15 text-[#FF8A3D]'
                                    : 'border-[#232A33] bg-[#151A21] text-[#9AA7B8] hover:text-[#E6EAF0]'
                                }`}
                              >
                                B
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              {!hasImported && sourceFilter === 'all' && (
                <div className="flex items-center justify-between rounded-lg border border-dashed border-[#232A33] bg-[#151A21]/40 px-4 py-2.5 text-[12px] text-[#9AA7B8]">
                  <span>Want to test your own harness? No custom CSVs imported yet.</span>
                  <div className="flex items-center gap-2">
                    <a
                      href="/library/template"
                      onClick={(e) => {
                        e.preventDefault();
                        void triggerTemplateDownload();
                      }}
                      className="text-[#22D3EE] hover:underline cursor-pointer"
                    >
                      Download template
                    </a>
                    <button
                      type="button"
                      onClick={() => setImportModalOpen(true)}
                      className="rounded border border-[#232A33] bg-[#0E1116] px-2.5 py-1 text-[#E6EAF0] hover:border-[#22D3EE] cursor-pointer"
                    >
                      Import CSV
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
