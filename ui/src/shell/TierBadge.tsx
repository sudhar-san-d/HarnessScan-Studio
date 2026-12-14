import React from 'react';
import { type LibraryTier, TIER_META } from '../store/libraryData';

interface TierShapeIconProps {
  shape: 'triangle' | 'diamond' | 'circle' | 'hexagon' | 'shield';
  color: string;
}

const TierShapeIcon: React.FC<TierShapeIconProps> = ({ shape, color }) => {
  switch (shape) {
    case 'triangle':
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
          <polygon points="6,1.5 11,10.5 1,10.5" fill={color} />
        </svg>
      );
    case 'diamond':
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
          <polygon points="6,1 11,6 6,11 1,6" fill={color} />
        </svg>
      );
    case 'circle':
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
          <circle cx="6" cy="6" r="4.5" fill={color} />
        </svg>
      );
    case 'hexagon':
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
          <polygon points="6,1 10.5,3.5 10.5,8.5 6,11 1.5,8.5 1.5,3.5" fill={color} />
        </svg>
      );
    case 'shield':
      return (
        <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
          <path d="M6 1L10.5 2.8V6.2C10.5 8.7 8.5 10.4 6 11.2C3.5 10.4 1.5 8.7 1.5 6.2V2.8L6 1Z" fill={color} />
        </svg>
      );
  }
};

interface TierBadgeProps {
  tier: LibraryTier;
  compact?: boolean;
}

export const TierBadge: React.FC<TierBadgeProps> = ({ tier, compact = false }) => {
  const meta = TIER_META[tier];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[12px] font-mono font-semibold leading-tight"
      style={{
        color: meta.color,
        backgroundColor: meta.bg,
        borderColor: meta.border,
      }}
    >
      <TierShapeIcon shape={meta.shape} color={meta.color} />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
};
