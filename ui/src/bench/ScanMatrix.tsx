import React, { useMemo, useState } from 'react';
import { Grid3x3 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  formatResistance,
  getNetIdForPin,
  normalizeHarnesses,
  pairKey,
} from './benchUtils';

interface CellState {
  scanned: boolean;
  connected: boolean;
  suspect: boolean;
  fault: boolean;
  adc: number | null;
  resistance: number | null;
}

const PIN_INDICES = Array.from({ length: 16 }, (_, idx) => idx);

export const ScanMatrix: React.FC = () => {
  const {
    harnesses,
    loadedHarnessId,
    netlist,
    faultConfig,
    livePairs,
    allScanPairs,
    scanPairIndex,
    activePair: storeActivePair,
    changedPairKeys,
    isScanning,
    isPaused,
    hoveredPin,
    hoveredNetId,
    selectedNetId,
    setHoveredPin,
    setHoveredNetId,
    setSelectedNetId,
    setPreviewPair,
    replayPairOnce,
  } = useAppStore();

  const [hoverCell, setHoverCell] = useState<{ r: number; c: number } | null>(null);

  const activeHarness = useMemo(() => {
    const list = normalizeHarnesses(harnesses);
    return list.find((h) => h.id === loadedHarnessId) ?? null;
  }, [harnesses, loadedHarnessId]);

  const activePair =
    storeActivePair ?? (livePairs.length > 0 ? livePairs[livePairs.length - 1] : null);

  const changedKeySet = useMemo(() => new Set(changedPairKeys), [changedPairKeys]);

  const faultPinPairs = useMemo(() => {
    const set = new Set<string>();
    const addPair = (a: number, b: number) => {
      set.add(`${a}:${b}`);
      set.add(`${b}:${a}`);
    };
    faultConfig?.short_pin_pairs?.forEach(([a, b]) => addPair(a, b));
    faultConfig?.swap_pin_pairs?.forEach(([a, b]) => addPair(a, b));
    faultConfig?.extra_splice_pins?.forEach((group) => {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          addPair(group[i], group[j]);
        }
      }
    });
    if (activeHarness && faultConfig?.open_wire_ids?.length) {
      for (const wireId of faultConfig.open_wire_ids) {
        const w = activeHarness.wires.find((wire) => wire.id === wireId);
        if (w) addPair(w.from_pin, w.to_pin);
      }
    }
    return set;
  }, [activeHarness, faultConfig]);

  const matrix = useMemo(() => {
    const grid: CellState[][] = Array.from({ length: 16 }, () =>
      Array.from({ length: 16 }, () => ({
        scanned: false,
        connected: false,
        suspect: false,
        fault: false,
        adc: null,
        resistance: null,
      }))
    );

    const suspectSet = new Set<string>();
    netlist?.suspect_pairs?.forEach(([a, b]) => {
      suspectSet.add(`${a}:${b}`);
      suspectSet.add(`${b}:${a}`);
    });

    const isProgressiveScan =
      isScanning || (allScanPairs.length > 0 && scanPairIndex < allScanPairs.length);

    if (!isProgressiveScan && netlist?.adc_matrix && netlist?.resistance_matrix) {
      for (let r = 0; r < 16; r++) {
        for (let c = 0; c < 16; c++) {
          const adcVal = netlist.adc_matrix[r]?.[c] ?? 4095;
          const resVal = netlist.resistance_matrix[r]?.[c] ?? 99999;
          const isSus = suspectSet.has(`${r}:${c}`);
          const isConn = r !== c && (adcVal < 2000 || resVal < 500);
          grid[r][c] = {
            scanned: true,
            connected: isConn,
            suspect: isSus,
            fault: faultPinPairs.has(`${r}:${c}`),
            adc: adcVal,
            resistance: resVal,
          };
        }
      }
    }

    for (const pair of livePairs) {
      const { i, j, adc, resistance_ohm, connected, suspect } = pair;
      if (i >= 0 && i < 16 && j >= 0 && j < 16) {
        const isFault = faultPinPairs.has(`${i}:${j}`);
        const cell: CellState = {
          scanned: true,
          connected,
          suspect,
          fault: isFault,
          adc,
          resistance: resistance_ohm,
        };
        grid[i][j] = cell;
        grid[j][i] = cell;
      }
    }

    return grid;
  }, [netlist, livePairs, faultPinPairs, isScanning, allScanPairs.length, scanPairIndex]);

  const pinCavity = (pin: number) =>
    activeHarness?.pin_labels?.[pin] ?? `C?.${pin + 1}`;

  const hoveredCellData = hoverCell ? matrix[hoverCell.r][hoverCell.c] : null;

  return (
    <div className="rounded-lg border border-[#232A33] bg-[#0E1116] p-2.5 flex flex-col gap-2">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <Grid3x3 className="w-4 h-4 text-[#3DDC97]" />
          <span className="text-[12px] font-semibold uppercase tracking-wider text-[#E6EAF0]">
            16×16 Continuity Matrix
          </span>
        </div>
      </div>

      {/* Legend ABOVE the grid */}
      <div className="flex flex-wrap items-center gap-3 text-[12px] font-mono text-[#9AA7B8] shrink-0">
        <span className="flex items-center gap-1.5" title="Connected / Matched (Green)">
          <span className="w-2.5 h-2.5 rounded-[2px] bg-[#3DDC97] inline-block" />
          OK
        </span>
        <span className="flex items-center gap-1.5" title="Suspect / Extra continuity (Orange)">
          <span className="w-2.5 h-2.5 rounded-[2px] bg-[#FF8A3D] inline-block" />
          Suspect
        </span>
        <span className="flex items-center gap-1.5" title="Fault / Missing (Red)">
          <span className="w-2.5 h-2.5 rounded-[2px] bg-[#FF5470] inline-block" />
          Fault
        </span>
        <span className="flex items-center gap-1.5" title="Selected Net (White outline)">
          <span className="w-2.5 h-2.5 rounded-[2px] border border-white bg-transparent inline-block" />
          Selected
        </span>
      </div>

      {/* Square 16x16 Matrix Grid (all 16 rows visible at 1366x768 & 1920x1080) */}
      <div className="flex items-center justify-center shrink-0">
        <div
          className="grid gap-[2px] w-full max-w-[308px] aspect-square select-none"
          style={{
            gridTemplateColumns: '26px repeat(16, minmax(0, 1fr))',
            gridTemplateRows: '18px repeat(16, minmax(0, 1fr))',
          }}
          onMouseLeave={() => {
            setHoverCell(null);
            setHoveredPin(null);
            setHoveredNetId(null);
            setPreviewPair(null);
          }}
        >
          {/* Top-left corner */}
          <div className="text-[10px] font-mono text-[#9AA7B8] flex items-center justify-center">
            P
          </div>

          {/* Column headers P1..P16 */}
          {PIN_INDICES.map((c) => {
            const isHighlighted =
              hoverCell?.c === c ||
              hoveredPin === c ||
              (isScanning && activePair && (activePair.i === c || activePair.j === c));
            return (
              <div
                key={`col-${c}`}
                title={`P${c + 1} (${pinCavity(c)})`}
                className={`text-[9px] font-mono leading-none tracking-tighter flex items-center justify-center transition-colors ${
                  isHighlighted ? 'text-white font-bold' : 'text-[#9AA7B8]'
                }`}
              >
                P{c + 1}
              </div>
            );
          })}

          {/* Rows */}
          {PIN_INDICES.map((r) => {
            const rowHighlighted =
              hoverCell?.r === r ||
              hoveredPin === r ||
              (isScanning && activePair && (activePair.i === r || activePair.j === r));

            return (
              <React.Fragment key={`row-${r}`}>
                {/* Row header P1..P16 */}
                <div
                  title={`P${r + 1} (${pinCavity(r)})`}
                  className={`text-[10px] font-mono leading-none flex items-center justify-end pr-1 transition-colors ${
                    rowHighlighted ? 'text-white font-bold' : 'text-[#9AA7B8]'
                  }`}
                >
                  P{r + 1}
                </div>

                {/* Cells */}
                {PIN_INDICES.map((c) => {
                  const cell = matrix[r][c];
                  const isDiag = r === c;
                  const isActiveScanCell =
                    isScanning &&
                    activePair &&
                    ((activePair.i === r && activePair.j === c) ||
                      (activePair.i === c && activePair.j === r));

                  const cellNetId =
                    cell.connected && !isDiag
                      ? getNetIdForPin(r, netlist, activeHarness)
                      : null;

                  const isNetHighlighted =
                    Boolean(cellNetId) &&
                    (hoveredNetId === cellNetId || selectedNetId === cellNetId);

                  const isChanged = !isDiag && changedKeySet.has(pairKey(r, c));

                  // Color semantics: Green = OK, Orange = Suspect, Red = Fault, Grey = Open, Red outline = Changed, White outline = Selected
                  let bg = '#151A21';
                  let border = '1px solid #232A33';
                  let boxShadow = 'none';

                  if (isDiag) {
                    bg = '#1B222C';
                  } else if (cell.fault) {
                    bg = '#FF5470';
                    boxShadow = '0 0 5px rgba(255, 84, 112, 0.45)';
                  } else if (cell.suspect) {
                    bg = '#FF8A3D';
                    boxShadow = '0 0 5px rgba(255, 138, 61, 0.45)';
                  } else if (cell.connected) {
                    bg = '#3DDC97';
                    boxShadow = '0 0 4px rgba(61, 220, 151, 0.35)';
                  } else if (cell.scanned) {
                    bg = '#6B7685';
                  }

                  if (isActiveScanCell) {
                    border = '1.5px solid #FFB020';
                    boxShadow = '0 0 7px rgba(255, 176, 32, 0.85)';
                  } else if (isChanged) {
                    border = '2px solid #FF5470';
                    boxShadow = '0 0 6px rgba(255, 84, 112, 0.65)';
                  } else if (isNetHighlighted) {
                    border = '1.5px solid #FFFFFF';
                  }

                  const cellTitle =
                    r === c
                      ? `P${r + 1} ↔ ${pinCavity(r)} (Self)`
                      : cell.scanned
                        ? `P${r + 1} (${pinCavity(r)}) ↔ P${c + 1} (${pinCavity(c)}) · ${formatResistance(
                            cell.resistance ?? 99999,
                            cell.connected
                          )}${isChanged ? ' · CHANGED' : ''}`
                        : `P${r + 1} (${pinCavity(r)}) ↔ P${c + 1} (${pinCavity(c)}) · Unscanned`;

                  return (
                    <button
                      key={`cell-${r}-${c}`}
                      type="button"
                      title={cellTitle}
                      aria-label={cellTitle}
                      onMouseEnter={() => {
                        setHoverCell({ r, c });
                        setHoveredPin(r);
                        if (!isDiag) {
                          setPreviewPair({ i: r, j: c });
                        } else {
                          setPreviewPair(null);
                        }
                        const nid = getNetIdForPin(r, netlist, activeHarness);
                        if (cell.connected || isDiag) {
                          setHoveredNetId(nid);
                        } else {
                          setHoveredNetId(null);
                        }
                      }}
                      onClick={() => {
                        if (!isDiag && isPaused) {
                          replayPairOnce(r, c);
                          return;
                        }
                        const nid = getNetIdForPin(r, netlist, activeHarness);
                        if (nid && cell.connected) {
                          setSelectedNetId(selectedNetId === nid ? null : nid);
                        } else if (!isDiag && cell.scanned) {
                          replayPairOnce(r, c);
                        }
                      }}
                      className={`w-full h-full rounded-[2px] transition-transform duration-75 cursor-pointer ${
                        cell.connected && !isDiag ? 'animate-matrix-pop' : ''
                      } ${
                        isActiveScanCell ? 'scale-125 z-10 animate-pulse' : 'hover:scale-125 hover:z-10'
                      }`}
                      style={{
                        backgroundColor: bg,
                        border,
                        boxShadow,
                      }}
                    />
                  );
                })}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Hover Tooltip / Readout + Hint BELOW the grid (never overlapping) */}
      <div className="shrink-0 rounded bg-[#151A21] border border-[#232A33] px-2.5 py-1.5 flex flex-col gap-0.5 font-mono">
        {hoverCell && hoveredCellData ? (
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="text-[#E6EAF0] truncate font-mono-num">
              P{hoverCell.r + 1} ↔ {pinCavity(hoverCell.r)} / P{hoverCell.c + 1} ↔ {pinCavity(hoverCell.c)}
            </span>
            <span
              className={`font-mono-num font-semibold shrink-0 ${
                hoverCell.r === hoverCell.c
                  ? 'text-[#9AA7B8]'
                  : hoveredCellData.fault
                    ? 'text-[#FF5470]'
                    : hoveredCellData.suspect
                      ? 'text-[#FF8A3D]'
                      : hoveredCellData.connected
                        ? 'text-[#3DDC97]'
                        : 'text-[#9AA7B8]'
              }`}
            >
              {hoverCell.r === hoverCell.c
                ? 'SELF'
                : hoveredCellData.scanned
                  ? formatResistance(
                      hoveredCellData.resistance ?? 99999,
                      hoveredCellData.connected
                    )
                  : 'UNSCANNED'}
            </span>
          </div>
        ) : (
          <div className="text-[12px] text-[#9AA7B8]">
            Hover any cell for Ω &amp; cavity · Click connected cell to select net
          </div>
        )}
      </div>
    </div>
  );
};
