import React, { useMemo, useRef, useState } from 'react';
import type { HarnessSpec, NetlistResult } from '@contracts/types';
import { buildNetlistLayout } from './graphLayout';

interface NetlistSvgCanvasProps {
  harness: HarnessSpec;
  netlist: NetlistResult | null;
  hoveredNetId: string | null;
  selectedNetId: string | null;
  hoveredPin: number | null;
  setHoveredNetId: (id: string | null) => void;
  setSelectedNetId: (id: string | null) => void;
  setHoveredPin: (pin: number | null) => void;
  zoom: number;
  pan: { x: number; y: number };
  onZoomChange: (zoom: number) => void;
  onPanChange: (pan: { x: number; y: number }) => void;
}

export const NetlistSvgCanvas: React.FC<NetlistSvgCanvasProps> = ({
  harness,
  netlist,
  hoveredNetId,
  selectedNetId,
  hoveredPin,
  setHoveredNetId,
  setSelectedNetId,
  setHoveredPin,
  zoom,
  pan,
  onZoomChange,
  onPanChange,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  const layout = useMemo(() => buildNetlistLayout(harness, netlist), [harness, netlist]);

  const activeNetId = useMemo(() => {
    if (hoveredNetId) return hoveredNetId;
    if (hoveredPin !== null && layout.pinToNetId[hoveredPin]) {
      return layout.pinToNetId[hoveredPin];
    }
    return selectedNetId;
  }, [hoveredNetId, hoveredPin, selectedNetId, layout.pinToNetId]);

  const activeNet = useMemo(
    () => (activeNetId ? layout.nets.find((n) => n.id === activeNetId) ?? null : null),
    [activeNetId, layout.nets],
  );

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.min(2.5, Math.max(0.45, Number((zoom * factor).toFixed(2))));
    onZoomChange(nextZoom);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    setDragging({
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    const dx = e.clientX - dragging.startX;
    const dy = e.clientY - dragging.startY;
    onPanChange({ x: dragging.origX + dx, y: dragging.origY + dy });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    const moved = Math.hypot(e.clientX - dragging.startX, e.clientY - dragging.startY);
    setDragging(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    // Click on empty background clears selection
    if (moved < 4 && e.target === svgRef.current) {
      setSelectedNetId(null);
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0B0F17] select-none">
      <svg
        ref={svgRef}
        className={`h-full w-full ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        preserveAspectRatio="xMidYMid meet"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <defs>
          <pattern id="netlist-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(148,163,184,0.07)" strokeWidth="1" />
          </pattern>
          <pattern id="splice-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
          </pattern>
        </defs>

        <rect width={layout.width} height={layout.height} fill="url(#netlist-grid)" />

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Column headers */}
          <text
            x={36}
            y={18}
            fill="#64748B"
            fontSize="10"
            fontWeight="600"
            letterSpacing="0.08em"
            fontFamily="Inter, sans-serif"
          >
            CONNECTOR BLOCKS (C1–C4)
          </text>
          <text
            x={545}
            y={18}
            fill="#64748B"
            fontSize="10"
            fontWeight="600"
            letterSpacing="0.08em"
            fontFamily="Inter, sans-serif"
          >
            NET CLUSTERS &amp; SPLICES
          </text>

          {/* Edges */}
          {layout.edges.map((edge) => {
            const isHighlighted = activeNetId === edge.netId || hoveredPin === edge.pin;
            const isDimmed = activeNetId !== null && !isHighlighted;
            const c1x = edge.fromX + (edge.toX - edge.fromX) * 0.45;
            const c2x = edge.fromX + (edge.toX - edge.fromX) * 0.6;
            const d = `M ${edge.fromX} ${edge.fromY} C ${c1x} ${edge.fromY}, ${c2x} ${edge.toY}, ${edge.toX} ${edge.toY}`;

            return (
              <path
                key={edge.id}
                d={d}
                fill="none"
                stroke={edge.color}
                strokeWidth={isHighlighted ? 3.2 : 1.8}
                strokeDasharray={edge.dashArray}
                strokeOpacity={isDimmed ? 0.16 : isHighlighted ? 1 : 0.72}
                className="cursor-pointer transition-opacity duration-150"
                onMouseEnter={() => {
                  setHoveredNetId(edge.netId);
                  setHoveredPin(edge.pin);
                }}
                onMouseLeave={() => {
                  setHoveredNetId(null);
                  setHoveredPin(null);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedNetId(selectedNetId === edge.netId ? null : edge.netId);
                }}
              />
            );
          })}

          {/* Connector blocks */}
          {layout.connectors.map((conn) => (
            <g key={conn.id}>
              <rect
                x={conn.x}
                y={conn.y}
                width={conn.width}
                height={conn.height}
                rx={8}
                fill="#111827"
                stroke="#334155"
                strokeWidth={1.25}
              />
              <rect
                x={conn.x}
                y={conn.y}
                width={conn.width}
                height={30}
                rx={8}
                fill="#1E293B"
              />
              <rect x={conn.x} y={conn.y + 22} width={conn.width} height={8} fill="#1E293B" />
              <text
                x={conn.x + 12}
                y={conn.y + 19}
                fill="#F1F5F9"
                fontSize="11.5"
                fontWeight="600"
                fontFamily="Inter, sans-serif"
              >
                {conn.name}
              </text>
              <text
                x={conn.x + conn.width - 10}
                y={conn.y + 19}
                textAnchor="end"
                fill="#94A3B8"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {conn.pins.length}P
              </text>

              {conn.pins.map((pinPos) => {
                const netId = layout.pinToNetId[pinPos.pin];
                const isPinHighlighted =
                  hoveredPin === pinPos.pin || (activeNetId !== null && netId === activeNetId);
                const isDimmed = activeNetId !== null && !isPinHighlighted;
                const netNode = netId ? layout.nets.find((n) => n.id === netId) : undefined;
                const pinColor = netNode?.color ?? '#64748B';

                return (
                  <g
                    key={pinPos.pin}
                    className="cursor-pointer"
                    opacity={isDimmed ? 0.35 : 1}
                    onMouseEnter={() => {
                      setHoveredPin(pinPos.pin);
                      if (netId) setHoveredNetId(netId);
                    }}
                    onMouseLeave={() => {
                      setHoveredPin(null);
                      setHoveredNetId(null);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (netId) {
                        setSelectedNetId(selectedNetId === netId ? null : netId);
                      }
                    }}
                  >
                    <rect
                      x={pinPos.x + 6}
                      y={pinPos.y - 11}
                      width={conn.width - 14}
                      height={22}
                      rx={4}
                      fill={isPinHighlighted ? 'rgba(56, 189, 248, 0.14)' : 'transparent'}
                      stroke={isPinHighlighted ? pinColor : 'transparent'}
                      strokeWidth={1}
                    />
                    <text
                      x={pinPos.x + 14}
                      y={pinPos.y + 4}
                      fill={isPinHighlighted ? '#F8FAFC' : '#CBD5E1'}
                      fontSize="11"
                      fontWeight={isPinHighlighted ? '600' : '500'}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {pinPos.label}
                    </text>
                    <text
                      x={pinPos.socketX - 18}
                      y={pinPos.y + 3.5}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      #{pinPos.pin}
                    </text>
                    <circle
                      cx={pinPos.socketX}
                      cy={pinPos.socketY}
                      r={isPinHighlighted ? 5.5 : 4}
                      fill={pinColor}
                      stroke="#0B0F17"
                      strokeWidth={1.5}
                    />
                  </g>
                );
              })}
            </g>
          ))}

          {/* Net & Splice nodes */}
          {layout.nets.map((net) => {
            const isHighlighted = activeNetId === net.id;
            const isDimmed = activeNetId !== null && !isHighlighted;

            return (
              <g
                key={net.id}
                className="cursor-pointer"
                opacity={isDimmed ? 0.28 : 1}
                onMouseEnter={() => setHoveredNetId(net.id)}
                onMouseLeave={() => setHoveredNetId(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedNetId(selectedNetId === net.id ? null : net.id);
                }}
              >
                {net.isSplice ? (
                  <>
                    {/* Outer selection halo */}
                    {isHighlighted && (
                      <polygon
                        points={`${net.x},${net.y - 22} ${net.x + 22},${net.y} ${net.x},${net.y + 22} ${net.x - 22},${net.y}`}
                        fill="none"
                        stroke="#F8FAFC"
                        strokeWidth={1.5}
                        strokeDasharray="3 2"
                      />
                    )}
                    {/* Filled Diamond for Splice (3+ pins) */}
                    <polygon
                      points={`${net.x},${net.y - net.radius} ${net.x + net.radius},${net.y} ${net.x},${net.y + net.radius} ${net.x - net.radius},${net.y}`}
                      fill={net.color}
                      stroke="#0B0F17"
                      strokeWidth={2}
                    />
                    <polygon
                      points={`${net.x},${net.y - net.radius} ${net.x + net.radius},${net.y} ${net.x},${net.y + net.radius} ${net.x - net.radius},${net.y}`}
                      fill="url(#splice-hatch)"
                    />
                    <circle cx={net.x} cy={net.y} r={4.5} fill="#0B0F17" stroke="#F8FAFC" strokeWidth={1.2} />
                  </>
                ) : (
                  <>
                    {isHighlighted && (
                      <circle
                        cx={net.x}
                        cy={net.y}
                        r={net.radius + 6}
                        fill="none"
                        stroke="#F8FAFC"
                        strokeWidth={1.5}
                        strokeDasharray="3 2"
                      />
                    )}
                    <circle
                      cx={net.x}
                      cy={net.y}
                      r={net.radius}
                      fill={net.color}
                      stroke="#0B0F17"
                      strokeWidth={2}
                    />
                    <circle cx={net.x} cy={net.y} r={3.5} fill="#0B0F17" />
                  </>
                )}

                {net.hasSuspectJoint && (
                  <circle
                    cx={net.x + net.radius + 2}
                    cy={net.y - net.radius + 2}
                    r={5}
                    fill="#F59E0B"
                    stroke="#0B0F17"
                    strokeWidth={1.5}
                  />
                )}

                {/* Net label pill */}
                <g transform={`translate(${net.x + (net.isSplice ? 24 : 20)}, ${net.y - 13})`}>
                  <rect
                    width={168}
                    height={26}
                    rx={6}
                    fill={isHighlighted ? '#1E293B' : '#111827'}
                    stroke={isHighlighted ? net.color : '#334155'}
                    strokeWidth={isHighlighted ? 1.5 : 1}
                  />
                  <text
                    x={10}
                    y={16.5}
                    fill="#F8FAFC"
                    fontSize="11"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {net.circuitName}
                  </text>
                  <text
                    x={158}
                    y={16.5}
                    textAnchor="end"
                    fill={net.isSplice ? net.color : '#94A3B8'}
                    fontSize="9.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {net.isSplice ? `SPLICE · ${net.pins.length}P` : `${net.pins.length}P`}
                  </text>
                </g>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Active Net Inspector Card */}
      {activeNet && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-slate-700/80 bg-slate-900/95 px-3.5 py-2.5 text-xs shadow-xl backdrop-blur-sm">
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: activeNet.color }}
            />
            <span className="font-mono font-semibold text-slate-100">{activeNet.circuitName}</span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
              {activeNet.id}
            </span>
            {activeNet.isSplice && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300">
                SPLICE ({activeNet.pins.length} pins)
              </span>
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-3 font-mono text-[11px] text-slate-400">
            <span>
              Pins:{' '}
              <span className="text-slate-200">
                {activeNet.pins.map((p) => harness.pin_labels[p] ?? `#${p}`).join(' ↔ ')}
              </span>
            </span>
            <span>·</span>
            <span>
              Avg R: <span className="text-emerald-400">{activeNet.avgResistanceOhm.toFixed(3)} Ω</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
