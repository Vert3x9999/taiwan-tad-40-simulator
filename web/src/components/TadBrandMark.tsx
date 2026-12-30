import { useId } from 'react';

export interface TadBrandMarkProps {
  variant?: 'nav' | 'header' | 'editorial';
  subtitle?: string;
}

/**
 * TAD AUTOMOTIVE ENGINEERING ATELIER — Proprietary Geometric Identity
 *
 * Built exclusively from road-engineering & spatial-negotiation geometry:
 * - Chamfered architectural metrology frame (brushed champagne bronze)
 * - 4-way Taiwan urban crossroad axes & lane-center calibration ticks
 * - Directional EGO trajectory locus in TAD Signal Orange
 * Zero imitation of third-party automaker logos; zero meaningless sci-fi chrome.
 */
export function TadBrandMark({ variant = 'nav', subtitle }: TadBrandMarkProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `tad-champagne-${uid}`;

  if (variant === 'editorial') {
    return (
      <div
        data-testid="tad-atelier-eyebrow"
        className="inline-flex items-center gap-3 min-w-0"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="var(--color-bronze)" />
              <stop offset="48%" stopColor="var(--color-gold-highlight)" />
              <stop offset="100%" stopColor="var(--color-gold)" />
            </linearGradient>
          </defs>
          <path
            d="M4 2H20L22 4V20L20 22H4L2 20V4L4 2Z"
            stroke={`url(#${gradId})`}
            strokeWidth="1.25"
          />
          {/* 4-Way Crossroad Corridor Lines */}
          <path
            d="M12 3.5V9M12 15V20.5M3.5 12H9M15 12H20.5"
            stroke={`url(#${gradId})`}
            strokeWidth="1.15"
            strokeLinecap="square"
          />
          {/* Directional EGO Trajectory Vector */}
          <path
            d="M12 15.5V9.5M9.75 11.25L12 9L14.25 11.25"
            stroke="var(--color-brand-orange)"
            strokeWidth="1.5"
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          <rect x="11" y="11" width="2" height="2" fill="var(--color-brand-orange)" />
        </svg>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          <span className="font-display font-bold text-[11.5px] tracking-[0.18em] uppercase tad-champagne-text">
            TAD / 40
          </span>
          <span aria-hidden="true" className="w-4 h-px bg-[var(--color-gold-hairline)] shrink-0" />
          <span className="font-mono-tech text-[11px] font-medium tracking-[0.08em] text-[var(--color-text-secondary)]">
            {subtitle || 'SCENARIO 01—40 · AUTOMOTIVE ENGINEERING ATELIER'}
          </span>
        </div>
      </div>
    );
  }

  const size = variant === 'header' ? 20 : 24;

  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--color-bronze)" />
            <stop offset="45%" stopColor="var(--color-gold-highlight)" />
            <stop offset="100%" stopColor="var(--color-gold)" />
          </linearGradient>
        </defs>
        {/* Chamfered Atelier Escutcheon */}
        <path
          d="M4.5 2H19.5L22 4.5V19.5L19.5 22H4.5L2 19.5V4.5L4.5 2Z"
          stroke={`url(#${gradId})`}
          strokeWidth="1.25"
        />
        {/* 4-Way Orthogonal Road Lanes */}
        <path
          d="M9.2 3.2V8.8M14.8 3.2V8.8M9.2 15.2V20.8M14.8 15.2V20.8M3.2 9.2H8.8M3.2 14.8H8.8M15.2 9.2H20.8M15.2 14.8H20.8"
          stroke={`url(#${gradId})`}
          strokeWidth="0.9"
          opacity="0.72"
        />
        {/* Center Intersection Negotiation Locus */}
        <path
          d="M12 16.5V8.5M9.8 10.7L12 8.5L14.2 10.7"
          stroke="var(--color-brand-orange)"
          strokeWidth="1.6"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      </svg>

      <span className="inline-flex items-baseline gap-1.5">
        <span className="font-display font-bold text-[14.5px] tracking-[0.06em] text-[var(--color-text-primary)]">
          TAD
        </span>
        <span className="font-mono-tech text-[11px] text-[var(--color-gold-hairline)]">/</span>
        <span className="font-mono-tech font-semibold text-[12.5px] tracking-[0.04em] tad-champagne-text tabular-nums">
          40
        </span>
      </span>

      {variant === 'nav' && (
        <span className="hidden sm:inline-flex items-center gap-2 ml-0.5 pl-2.5 border-l border-[var(--color-border)] font-mono-tech text-[10px] font-medium tracking-[0.16em] uppercase text-[var(--color-text-muted)]">
          TAIWAN ATELIER
        </span>
      )}
    </span>
  );
}
