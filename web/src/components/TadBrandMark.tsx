import { useId } from 'react';

export interface TadBrandMarkProps {
  variant?: 'nav' | 'header' | 'editorial';
  subtitle?: string;
}

/**
 * TAD AUTOMOTIVE ENGINEERING — Minimalist Proprietary Geometric Identity
 *
 * Rooted strictly in Taiwan 4-way road geometry & EGO trajectory locus:
 * - Clean architectural crosshair + directional vector
 * - Crisp Manrope + IBM Plex Mono typographic lockup (`TAD / 40`)
 * - Zero third-party automaker logo imitation; zero flashy sci-fi chrome
 */
export function TadBrandMark({ variant = 'nav', subtitle }: TadBrandMarkProps) {
  const uid = useId().replace(/:/g, '');
  const strokeId = `tad-mark-${uid}`;

  const glyph = (size: number) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        id={strokeId}
        x="2.25"
        y="2.25"
        width="19.5"
        height="19.5"
        rx="2"
        stroke="var(--color-border-strong)"
        strokeWidth="1.2"
      />
      {/* 4-Way Road Axes */}
      <path
        d="M12 3.5V8.5M12 15.5V20.5M3.5 12H8.5M15.5 12H20.5"
        stroke="var(--color-text-secondary)"
        strokeWidth="1.15"
        strokeLinecap="square"
      />
      {/* EGO Forward Trajectory Vector */}
      <path
        d="M12 15V9.25M9.75 11.25L12 9L14.25 11.25"
        stroke="var(--color-brand-orange)"
        strokeWidth="1.65"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );

  if (variant === 'editorial') {
    return (
      <div
        data-testid="tad-atelier-eyebrow"
        className="inline-flex items-center gap-3 min-w-0"
      >
        {glyph(18)}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          <span className="font-display font-semibold text-[12px] tracking-[0.2em] uppercase text-[var(--color-text-primary)]">
            TAD / 40
          </span>
          {subtitle && (
            <>
              <span aria-hidden="true" className="w-4 h-px bg-[var(--color-border-strong)] shrink-0" />
              <span className="font-mono-tech text-[11px] font-normal tracking-[0.1em] text-[var(--color-text-secondary)]">
                {subtitle}
              </span>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      {glyph(variant === 'header' ? 18 : 20)}
      <span className="inline-flex items-baseline gap-1.5">
        <span className="font-display font-semibold text-[14.5px] tracking-[0.14em] text-[var(--color-text-primary)]">
          TAD
        </span>
        <span className="font-mono-tech text-[11px] text-[var(--color-border-strong)]">/</span>
        <span className="font-mono-tech font-medium text-[12.5px] tracking-[0.06em] text-[var(--color-gold)] tabular-nums">
          40
        </span>
      </span>
      {variant === 'nav' && (
        <span className="hidden md:inline font-mono-tech text-[10px] font-normal tracking-[0.18em] uppercase text-[var(--color-text-muted)] pl-2 border-l border-[var(--color-border)]">
          TAIWAN
        </span>
      )}
    </span>
  );
}
