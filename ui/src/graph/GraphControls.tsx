import React from 'react';
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

interface GraphControlsProps {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  className?: string;
}

export const GraphControls: React.FC<GraphControlsProps> = ({
  zoom,
  onZoomIn,
  onZoomOut,
  onReset,
  className = '',
}) => {
  return (
    <div
      className={`inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 px-1.5 py-1 shadow-lg backdrop-blur-sm ${className}`}
    >
      <button
        type="button"
        onClick={onZoomOut}
        title="Zoom out"
        aria-label="Zoom out"
        className="rounded p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
      >
        <ZoomOut className="h-3.5 w-3.5" />
      </button>
      <span className="min-w-[46px] text-center font-mono text-[11px] font-medium text-slate-300 tabular-nums">
        {Math.round(zoom * 100)}%
      </span>
      <button
        type="button"
        onClick={onZoomIn}
        title="Zoom in"
        aria-label="Zoom in"
        className="rounded p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
      >
        <ZoomIn className="h-3.5 w-3.5" />
      </button>
      <div className="mx-0.5 h-4 w-px bg-slate-700/80" />
      <button
        type="button"
        onClick={onReset}
        title="Reset pan & zoom"
        aria-label="Reset view"
        className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
      >
        <RotateCcw className="h-3 w-3" />
        <span>Reset</span>
      </button>
    </div>
  );
};
