import React, { useMemo, useRef, useState } from 'react';
import type { HarnessSpec, MatchResult, NetMatchEntry, NetlistResult } from '@contracts/types';
import {
  MATCH_STATUS_STYLE,
  buildCompareSideLayout,
  type CompareSideLayout,
  type NetNodeLayout,
} from './graphLayout';

interface CompareDiffSvgCanvasProps {
  refHarness: HarnessSpec;
  targetHarness: HarnessSpec;
  refNetlist: NetlistResult | null;
  targetNetlist: NetlistResult | null;
  matchResult: MatchResult | null;
  hidePinNumbers: boolean;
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

const CANVAS_WIDTH = 1040;

export const CompareDiffSvgCanvas: React.FC<CompareDiffSvgCanvasProps> = ({
  refHarness,
  targetHarness,
  refNetlist,
  targetNetlist,
  matchResult,
  hidePinNumbers,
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
  const [hoveredMatchKey, setHoveredMatchKey] = useState<string | null>(null);

  const leftLayout = useMemo(
    () => buildCompareSideLayout(refHarness, refNetlist, 'left', CANVAS_WIDTH),
    [refHarness, refNetlist],
  );
  const rightLayout = useMemo(
    () => buildCompareSideLayout(targetHarness, targetNetlist, 'right', CANVAS_WIDTH),
    [targetHarness, targetNetlist],
  );

  const canvasHeight = Math.max(leftLayout.height, rightLayout.height, 480);

  const leftNetById = useMemo(
    () => new Map(leftLayout.nets.map((n) => [n.id, n])),
    [leftLayout.nets],
  );
  const rightNetById = useMemo(
    () => new Map(rightLayout.nets.map((n) => [n.id, n])),
    [rightLayout.nets],
  );

  const activeNetId = useMemo(() => {
    if (hoveredNetId) return hoveredNetId;
    if (hoveredPin !== null && leftLayout.pinToNetId[hoveredPin]) {
      return leftLayout.pinToNetId[hoveredPin];
    }
    return selectedNetId;
  }, [hoveredNetId, hoveredPin, selectedNetId, leftLayout.pinToNetId]);

  // Also resolve paired target net ID when a ref net is active (or vice versa)
  const pairedNetIds = useMemo(() => {
    const ids = new Set<string>();
    if (activeNetId) ids.add(activeNetId);
    if (!matchResult || !activeNetId) return ids;
    for (const m of matchResult.net_matches) {
      if (m.ref_net_id === activeNetId && m.target_net_id) ids.add(m.target_net_id);
      if (m.target_net_id === activeNetId && m.ref_net_id) ids.add(m.ref_net_id);
    }
    return ids;
  }, [activeNetId, matchResult]);

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.min(2.5, Math.max(0.45, Number((zoom * factor).toFixed(2))));
    onZoomChange(nextZoom);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    setDragging({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    onPanChange({
      x: dragging.origX + (e.clientX - dragging.startX),
      y: dragging.origY + (e.clientY - dragging.startY),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    const moved = Math.hypot(e.clientX - dragging.startX, e.clientY - dragging.startY);
    setDragging(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (moved < 4 && e.target === svgRef.current) {
      setSelectedNetId(null);
    }
  };

  const renderSide = (layout: CompareSideLayout, side: 'left' | 'right', harness: HarnessSpec) => {
    const hasFilter = pairedNetIds.size > 0 || hoveredMatchKey !== null;

    return (
      <g>
        {/* Edges */}
        {layout.edges.map((edge) => {
          const isHighlighted =
            pairedNetIds.has(edge.netId) || (side === 'left' && hoveredPin === edge.pin);
          const isDimmed = hasFilter && !isHighlighted;
          const midX = (edge.fromX + edge.toX) / 2;
          const d = `M ${edge.fromX} ${edge.fromY} C ${midX} ${edge.fromY}, ${midX} ${edge.toY}, ${edge.toX} ${edge.toY}`;

          return (
            <path
              key={edge.id}
              d={d}
              fill="none"
              stroke={edge.color}
              strokeWidth={isHighlighted ? 2.8 : 1.6}
              strokeOpacity={isDimmed ? 0.16 : isHighlighted ? 1 : 0.72}
              className="cursor-pointer transition-opacity duration-150"
              onMouseEnter={() => {
                setHoveredNetId(edge.netId);
                if (side === 'left') setHoveredPin(edge.pin);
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

        {/* Connectors */}
        {layout.connectors.map((conn) => (
          <g key={`${side}-${conn.id}`}>
            <rect
              x={conn.x}
              y={conn.y}
              width={conn.width}
              height={conn.height}
              rx={7}
              fill="#111827"
              stroke="#334155"
              strokeWidth={1.2}
            />
            <rect x={conn.x} y={conn.y} width={conn.width} height={26} rx={7} fill="#1E293B" />
            <rect x={conn.x} y={conn.y + 18} width={conn.width} height={8} fill="#1E293B" />
            <text
              x={conn.x + 10}
              y={conn.y + 17}
              fill="#F1F5F9"
              fontSize="10.5"
              fontWeight="600"
              fontFamily="Inter, sans-serif"
            >
              {conn.name}
            </text>

            {conn.pins.map((pinPos) => {
              const netId = layout.pinToNetId[pinPos.pin];
              const isPinHighlighted =
                (side === 'left' && hoveredPin === pinPos.pin) || (netId ? pairedNetIds.has(netId) : false);
              const isDimmed = hasFilter && !isPinHighlighted;
              const netNode = netId ? layout.nets.find((n) => n.id === netId) : undefined;
              const pinColor = netNode?.color ?? '#64748B';

              return (
                <g
                  key={`${side}-p${pinPos.pin}`}
                  className="cursor-pointer"
                  opacity={isDimmed ? 0.35 : 1}
                  onMouseEnter={() => {
                    if (side === 'left') setHoveredPin(pinPos.pin);
                    if (netId) setHoveredNetId(netId);
                  }}
                  onMouseLeave={() => {
                    setHoveredPin(null);
                    setHoveredNetId(null);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (netId) setSelectedNetId(selectedNetId === netId ? null : netId);
                  }}
                >
                  <rect
                    x={pinPos.x + 5}
                    y={pinPos.y - 10}
                    width={conn.width - 10}
                    height={20}
                    rx={4}
                    fill={isPinHighlighted ? 'rgba(56, 189, 248, 0.14)' : 'transparent'}
                    stroke={isPinHighlighted ? pinColor : 'transparent'}
                    strokeWidth={1}
                  />
                  {!hidePinNumbers ? (
                    <>
                      <text
                        x={side === 'left' ? pinPos.x + 12 : pinPos.x + conn.width - 12}
                        y={pinPos.y + 3.5}
                        textAnchor={side === 'left' ? 'start' : 'end'}
                        fill={isPinHighlighted ? '#F8FAFC' : '#CBD5E1'}
                        fontSize="10.5"
                        fontWeight={isPinHighlighted ? '600' : '500'}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {harness.pin_labels[pinPos.pin] ?? pinPos.label}
                      </text>
                      <text
                        x={side === 'left' ? pinPos.socketX - 14 : pinPos.socketX + 14}
                        y={pinPos.y + 3}
                        textAnchor={side === 'left' ? 'end' : 'start'}
                        fill="#64748B"
                        fontSize="9"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        #{pinPos.pin}
                      </text>
                    </>
                  ) : (
                    <line
                      x1={pinPos.x + 14}
                      y1={pinPos.y}
                      x2={pinPos.x + conn.width - 14}
                      y2={pinPos.y}
                      stroke="#334155"
                      strokeWidth={2}
                      strokeDasharray="3 3"
                    />
                  )}
                  <circle
                    cx={pinPos.socketX}
                    cy={pinPos.socketY}
                    r={isPinHighlighted ? 5 : 3.8}
                    fill={pinColor}
                    stroke="#0B0F17"
                    strokeWidth={1.4}
                  />
                </g>
              );
            })}
          </g>
        ))}

        {/* Net / Splice nodes */}
        {layout.nets.map((net) => {
          const isHighlighted = pairedNetIds.has(net.id);
          const isDimmed = hasFilter && !isHighlighted;
          const labelAnchor = side === 'left' ? 'end' : 'start';
          const labelX = side === 'left' ? net.x - 18 : net.x + 18;

          return (
            <g
              key={`${side}-${net.id}`}
              className="cursor-pointer"
              opacity={isDimmed ? 0.25 : 1}
              onMouseEnter={() => setHoveredNetId(net.id)}
              onMouseLeave={() => setHoveredNetId(null)}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedNetId(selectedNetId === net.id ? null : net.id);
              }}
            >
              {net.isSplice ? (
                <>
                  <polygon
                    points={`${net.x},${net.y - net.radius} ${net.x + net.radius},${net.y} ${net.x},${net.y + net.radius} ${net.x - net.radius},${net.y}`}
                    fill={net.color}
                    stroke={isHighlighted ? '#F8FAFC' : '#0B0F17'}
                    strokeWidth={2}
                  />
                  <circle cx={net.x} cy={net.y} r={3.5} fill="#0B0F17" stroke="#F8FAFC" strokeWidth={1} />
                </>
              ) : (
                <>
                  <circle
                    cx={net.x}
                    cy={net.y}
                    r={net.radius}
                    fill={net.color}
                    stroke={isHighlighted ? '#F8FAFC' : '#0B0F17'}
                    strokeWidth={2}
                  />
                  <circle cx={net.x} cy={net.y} r={3} fill="#0B0F17" />
                </>
              )}

              <text
                x={labelX}
                y={net.y - 12}
                textAnchor={labelAnchor}
                fill={isHighlighted ? '#F8FAFC' : '#94A3B8'}
                fontSize="9.5"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {net.circuitName}
                {net.isSplice ? ' ◆' : ''}
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  const renderRibbons = () => {
    if (!matchResult) return null;
    const centerX = CANVAS_WIDTH / 2;

    return matchResult.net_matches.map((match: NetMatchEntry, idx: number) => {
      const matchKey = `${match.ref_net_id ?? 'none'}-${match.target_net_id ?? 'none'}-${idx}`;
      const style = MATCH_STATUS_STYLE[match.status];
      const leftNet: NetNodeLayout | undefined = match.ref_net_id ? leftNetById.get(match.ref_net_id) : undefined;
      const rightNet: NetNodeLayout | undefined = match.target_net_id
        ? rightNetById.get(match.target_net_id)
        : undefined;

      const isHighlighted =
        hoveredMatchKey === matchKey ||
        (leftNet && pairedNetIds.has(leftNet.id)) ||
        (rightNet && pairedNetIds.has(rightNet.id));
      const hasFilter = pairedNetIds.size > 0 || hoveredMatchKey !== null;
      const isDimmed = hasFilter && !isHighlighted;

      const x1 = leftNet ? leftNet.x + leftNet.radius + 4 : centerX - 44;
      const y1 = leftNet ? leftNet.y : (rightNet?.y ?? 60 + idx * 48);
      const x2 = rightNet ? rightNet.x - rightNet.radius - 4 : centerX + 44;
      const y2 = rightNet ? rightNet.y : (leftNet?.y ?? 60 + idx * 48);

      const c1x = x1 + (x2 - x1) * 0.42;
      const c2x = x1 + (x2 - x1) * 0.58;
      const centerCurve = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;

      // Ribbon band path (offset +/- 7px vertically)
      const bandOffset = isHighlighted ? 9 : 6;
      const ribbonPath = [
        `M ${x1} ${y1 - bandOffset}`,
        `C ${c1x} ${y1 - bandOffset}, ${c2x} ${y2 - bandOffset}, ${x2} ${y2 - bandOffset}`,
        `L ${x2} ${y2 + bandOffset}`,
        `C ${c2x} ${y2 + bandOffset}, ${c1x} ${y1 + bandOffset}, ${x1} ${y1 + bandOffset}`,
        'Z',
      ].join(' ');

      const midY = (y1 + y2) / 2;

      return (
        <g
          key={matchKey}
          className="cursor-pointer transition-opacity duration-150"
          opacity={isDimmed ? 0.16 : 1}
          onMouseEnter={() => {
            setHoveredMatchKey(matchKey);
            if (match.ref_net_id) setHoveredNetId(match.ref_net_id);
            else if (match.target_net_id) setHoveredNetId(match.target_net_id);
          }}
          onMouseLeave={() => {
            setHoveredMatchKey(null);
            setHoveredNetId(null);
          }}
          onClick={(e) => {
            e.stopPropagation();
            const targetId = match.ref_net_id ?? match.target_net_id;
            if (targetId) {
              setSelectedNetId(selectedNetId === targetId ? null : targetId);
            }
          }}
        >
          {/* Translucent Ribbon */}
          <path d={ribbonPath} fill={style.color} fillOpacity={isHighlighted ? 0.28 : 0.14} />

          {/* Color-blind safe pattern center stroke */}
          <path
            d={centerCurve}
            fill="none"
            stroke={style.color}
            strokeWidth={isHighlighted ? 3 : 2}
            strokeDasharray={style.strokeDasharray}
          />

          {/* Center status pill for EXTRA / MISSING or hovered match */}
          {(match.status !== 'MATCHED' || isHighlighted) && (
            <g transform={`translate(${centerX - 42}, ${midY - 10})`}>
              <rect
                width={84}
                height={20}
                rx={10}
                fill="#0F172A"
                stroke={style.color}
                strokeWidth={1.2}
              />
              <text
                x={42}
                y={13.5}
                textAnchor="middle"
                fill={style.color}
                fontSize="9"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {style.label.toUpperCase()}
              </text>
            </g>
          )}
        </g>
      );
    });
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0B0F17] select-none">
      <svg
        ref={svgRef}
        className={`h-full w-full ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        viewBox={`0 0 ${CANVAS_WIDTH} ${canvasHeight}`}
        preserveAspectRatio="xMidYMid meet"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <defs>
          <pattern id="compare-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(148,163,184,0.06)" strokeWidth="1" />
          </pattern>
        </defs>

        <rect width={CANVAS_WIDTH} height={canvasHeight} fill="url(#compare-grid)" />

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Center split divider */}
          <line
            x1={CANVAS_WIDTH / 2}
            y1={16}
            x2={CANVAS_WIDTH / 2}
            y2={canvasHeight - 16}
            stroke="rgba(148,163,184,0.14)"
            strokeWidth={1}
            strokeDasharray="4 4"
          />

          {/* Side Headers */}
          <text
            x={24}
            y={16}
            fill="#38BDF8"
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="0.06em"
            fontFamily="Inter, sans-serif"
          >
            REFERENCE: {refHarness.name.toUpperCase()}
          </text>
          <text
            x={CANVAS_WIDTH - 24}
            y={16}
            textAnchor="end"
            fill="#F59E0B"
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="0.06em"
            fontFamily="Inter, sans-serif"
          >
            TARGET: {targetHarness.name.toUpperCase()}
          </text>

          {/* Center Ribbon Links */}
          {renderRibbons()}

          {/* Left & Right Harnesses */}
          {renderSide(leftLayout, 'left', refHarness)}
          {renderSide(rightLayout, 'right', targetHarness)}
        </g>
      </svg>
    </div>
  );
};
