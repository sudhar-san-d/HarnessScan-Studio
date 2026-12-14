import React, { useMemo } from 'react';
import { Gauge } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  formatResistance,
  getNetIdForPin,
  normalizeHarnesses,
} from './benchUtils';

const PIN_INDICES = Array.from({ length: 16 }, (_, idx) => idx);

export const AdcGauges: React.FC = () => {
  const {
    harnesses,
    loadedHarnessId,
    netlist,
    livePairs,
    activePair,
    discoveredNetIds,
    hoveredPin,
    selectedPin,
    hoveredNetId,
    selectedNetId,
    setHoveredPin,
    setSelectedPin,
    setHoveredNetId,
    setSelectedNetId,
  } = useAppStore();

  const activeHarness = useMemo(() => {
    const list = normalizeHarnesses(harnesses);
    return list.find((h) => h.id === loadedHarnessId) ?? null;
  }, [harnesses, loadedHarnessId]);

  const latestPair = activePair ?? (livePairs.length > 0 ? livePairs[livePairs.length - 1] : null);
  const adc = latestPair ? latestPair.adc : 0;
  const resistance = latestPair ? latestPair.resistance_ohm : 0;
  const isConnected = latestPair ? latestPair.connected : false;
  const isSuspect = latestPair ? latestPair.suspect : false;

  const pinCavity = (pin: number) =>
    activeHarness?.pin_labels?.[pin] ?? `C?.${pin + 1}`;

  // Semi-circle arc math (radius 42, center 56,54, 180 deg sweep)
  const clampedAdc = Math.max(0, Math.min(4095, adc));
  const ratio = clampedAdc / 4095;
  const radius = 42;
  const circumference = Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  // Color semantics: green (#3DDC97) = connected/OK, orange (#FF8A3D) = suspect, red (#FF5470) = open/fault
  const gaugeColor = !latestPair
    ? '#334155'
    : isSuspect
      ? '#FF8A3D'
      : isConnected
        ? '#3DDC97'
        : '#FF5470';

  const statusText = !latestPair
    ? 'IDLE'
    : isSuspect
      ? 'SUSPECT'
      : isConnected
        ? 'CONTINUITY'
        : 'OPEN / HI-Z';

  const statusBadgeCls = !latestPair
    ? 'bg-[#151A21] text-[#9AA7B8] border-[#232A33]'
    : isSuspect
      ? 'bg-[#FF8A3D]/15 text-[#FF8A3D] border-[#FF8A3D]/40'
      : isConnected
        ? 'bg-[#3DDC97]/15 text-[#3DDC97] border-[#3DDC97]/40'
        : 'bg-[#FF5470]/15 text-[#FF5470] border-[#FF5470]/40';

  const pinRows = useMemo(() => {
    return PIN_INDICES.map((pin) => {
      const netId = getNetIdForPin(pin, netlist, activeHarness);
      const netObj = netlist?.nets.find((n) => n.id === netId);
      const wire = activeHarness?.wires.find(
        (w) => w.from_pin === pin || w.to_pin === pin
      );
      const netLabel = netObj
        ? `${netObj.id} · ${netObj.circuit_name}`
        : wire
          ? wire.circuit_name
          : 'NC';
      return {
        pin,
        port: `P${pin + 1}`,
        cavity: pinCavity(pin),
        netId,
        netLabel,
        hasWire: Boolean(netObj || wire),
      };
    });
  }, [activeHarness, netlist]);

  return (
    <div className="flex flex-col gap-2.5">
      {/* ADC Gauge & Ohmmeter Card */}
      <div className="rounded-lg border border-[#232A33] bg-[#0E1116] p-3 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Gauge className="w-4 h-4 text-[#3DDC97]" />
            <span className="text-[12px] font-semibold uppercase tracking-wider text-[#E6EAF0]">
              12-Bit ADC &amp; Ohmmeter
            </span>
          </div>
          <span
            title="Latest probed pair continuity status"
            className={`px-2 py-0.5 text-[12px] font-mono font-semibold rounded border ${statusBadgeCls}`}
          >
            {statusText}
          </span>
        </div>

        {/* Semi-circular ADC Arc Gauge + Digital Readouts */}
        <div className="grid grid-cols-[118px_1fr] gap-2.5 items-center">
          <div
            title="12-bit ADC raw counts (0–4095)"
            className="relative flex flex-col items-center justify-center bg-[#151A21] rounded border border-[#232A33] py-1.5"
          >
            <svg viewBox="0 0 112 64" className="w-[108px] h-[60px] overflow-visible">
              <path
                d="M 14 54 A 42 42 0 0 1 98 54"
                fill="none"
                stroke="#232A33"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M 14 54 A 42 42 0 0 1 98 54"
                fill="none"
                stroke={gaugeColor}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 80ms linear, stroke 120ms ease' }}
              />
              <text x="8" y="62" fill="#9AA7B8" fontSize="8" fontFamily="JetBrains Mono, monospace">
                0
              </text>
              <text x="82" y="62" fill="#9AA7B8" fontSize="8" fontFamily="JetBrains Mono, monospace">
                4095
              </text>
              <text
                x="56"
                y="46"
                textAnchor="middle"
                fill="#E6EAF0"
                fontSize="15"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {latestPair ? adc : '----'}
              </text>
              <text
                x="56"
                y="58"
                textAnchor="middle"
                fill="#9AA7B8"
                fontSize="8"
                fontFamily="JetBrains Mono, monospace"
              >
                ADC CTS
              </text>
            </svg>
          </div>

          <div className="flex flex-col gap-2 min-w-0">
            <div
              title="Measured pair resistance in Ohms"
              className="flex items-baseline justify-between bg-[#151A21] rounded border border-[#232A33] px-2.5 py-1.5"
            >
              <span className="text-[12px] font-mono uppercase text-[#9AA7B8]">R_MEAS</span>
              <span
                className={`text-[13px] font-mono-num font-bold ${
                  !latestPair
                    ? 'text-[#9AA7B8]'
                    : isSuspect
                      ? 'text-[#FF8A3D]'
                      : isConnected
                        ? 'text-[#3DDC97]'
                        : 'text-[#FF5470]'
                }`}
              >
                {latestPair ? (isConnected ? formatResistance(resistance, true) : 'OPEN') : '--- Ω'}
              </span>
            </div>

            <div
              title="Currently probed mux channel pair and connector cavity"
              className="flex flex-col bg-[#151A21] rounded border border-[#232A33] px-2.5 py-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-mono uppercase text-[#9AA7B8]">PAIR</span>
                <span className="text-[12px] font-mono-num font-semibold text-[#FFB020]">
                  {latestPair ? `(${latestPair.i}, ${latestPair.j})` : '(-, -)'}
                </span>
              </div>
              <div className="mt-0.5 text-[12px] font-mono-num text-[#E6EAF0] truncate text-right">
                {latestPair
                  ? `P${latestPair.i + 1} ↔ ${pinCavity(latestPair.i)} · P${latestPair.j + 1} ↔ ${pinCavity(latestPair.j)}`
                  : 'Run scan to stream pairs'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Compact Pin-Map Table */}
      <div className="rounded-lg border border-[#232A33] bg-[#0E1116] p-2.5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-[#E6EAF0]">
            Pin-Map Table
          </span>
          <span className="text-[12px] font-mono text-[#9AA7B8]">Port ↔ Cavity | Net</span>
        </div>

        <div className="max-h-[280px] overflow-y-auto rounded border border-[#232A33] bg-[#151A21]">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 bg-[#151A21] border-b border-[#232A33] z-10">
              <tr className="text-[12px] font-mono text-[#9AA7B8]">
                <th className="py-1 px-2 font-medium">Port</th>
                <th className="py-1 px-2 font-medium">Cavity</th>
                <th className="py-1 px-2 font-medium">Net</th>
              </tr>
            </thead>
            <tbody
              onMouseLeave={() => {
                setHoveredPin(null);
                setHoveredNetId(null);
              }}
            >
              {pinRows.map((row) => {
                const isSelected =
                  selectedPin === row.pin ||
                  (selectedNetId !== null && row.netId === selectedNetId);
                const isHovered =
                  hoveredPin === row.pin ||
                  (hoveredNetId !== null && row.netId === hoveredNetId);
                const isDiscovered =
                  row.netId !== null && discoveredNetIds.includes(row.netId);

                return (
                  <tr
                    key={row.pin}
                    title={`${row.port} ↔ ${row.cavity} (${row.netLabel}) — Click to select`}
                    onMouseEnter={() => {
                      setHoveredPin(row.pin);
                      setHoveredNetId(row.netId);
                    }}
                    onClick={() => {
                      const nextPin = selectedPin === row.pin ? null : row.pin;
                      setSelectedPin(nextPin);
                      setSelectedNetId(nextPin !== null ? row.netId : null);
                    }}
                    className={`border-b border-[#232A33]/60 last:border-b-0 cursor-pointer transition-colors text-[12px] ${
                      isSelected
                        ? 'bg-white/10 outline outline-1 -outline-offset-1 outline-white text-[#E6EAF0]'
                        : isHovered
                          ? 'bg-[#1B222C] text-[#E6EAF0]'
                          : isDiscovered
                            ? 'bg-[#3DDC97]/10 text-[#E6EAF0] hover:bg-[#3DDC97]/15'
                            : 'text-[#E6EAF0] hover:bg-[#1B222C]'
                    }`}
                  >
                    <td className="py-1 px-2 font-mono-num font-semibold text-[#E6EAF0]">
                      {row.port}
                    </td>
                    <td className="py-1 px-2 font-mono-num text-[#9AA7B8]">
                      {row.cavity}
                    </td>
                    <td
                      className={`py-1 px-2 font-mono max-w-[155px] ${
                        row.hasWire ? 'text-[#3DDC97]' : 'text-[#9AA7B8]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="truncate">{row.netLabel}</span>
                        {isDiscovered && (
                          <span className="shrink-0 rounded border border-[#3DDC97]/50 bg-[#3DDC97]/15 px-1 py-0 text-[10px] font-mono font-semibold text-[#3DDC97]">
                            Found
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
