import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { formatEndState, useT } from '../../i18n/dict';
import type {
  CameraMode,
  EndState,
  LoopMode,
  OverlayFlags,
  PlaybackSpeed,
  QualityMode,
  ResolvedQuality,
} from '../../types/tad';

export interface TimelineMilestoneTick {
  kind: 'conflict' | 'yield' | 'special' | 'cleared' | 'exit_fade';
  t: number;
  pct: number;
  label: string;
  color: string;
}

export interface BottomTimelineBarProps {
  playing: boolean;
  completionHold: boolean;
  resolvedEndState: EndState;
  finalMinClearanceM: number | null;
  playheadSec: number;
  duration: number;
  speed: PlaybackSpeed;
  autoSlowMo: boolean;
  inConflictNow: boolean;
  loopMode: LoopMode;
  cameraMode: CameraMode;
  overlays: OverlayFlags;
  qualityMode: QualityMode;
  resolvedQuality: ResolvedQuality;
  legendOpen: boolean;
  layersOpen: boolean;
  sidebarOpen: boolean;
  conflictWindow: { startPct: number; endPct: number };
  milestoneTicks: TimelineMilestoneTick[];
  timelineHover: { sec: number; pct: number; label: string } | null;
  aiHighlighted?: boolean;
  onTogglePlay: () => void;
  onStepFrame: (delta: -1 | 1) => void;
  onReplay: () => void;
  onCycleLoopMode: () => void;
  onScrub: (sec: number) => void;
  onScrubberPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onScrubberPointerLeave: () => void;
  onChangeSpeed: (s: PlaybackSpeed) => void;
  onToggleAutoSlowMo: () => void;
  onChangeCameraMode: (m: CameraMode) => void;
  onToggleLayersOpen: () => void;
  onCloseLayers: () => void;
  onToggleOverlay: (key: keyof OverlayFlags) => void;
  onCycleQualityMode: () => void;
  onToggleLegend: () => void;
}

const SPEEDS: readonly PlaybackSpeed[] = [0.5, 1, 1.5, 2];
const MOTION_SPRING = { type: 'spring' as const, stiffness: 420, damping: 34, mass: 0.85 };

/**
 * TAD AUTOMOTIVE ENGINEERING — Minimalist Precision Playback Console (Shared by S01–S40)
 *
 * Distinct functional hierarchy (never identical button soup):
 * - Focal circular TAD Orange Play/Pause anchor + quiet borderless step/replay glyphs
 * - Open frameless precision timeline track with digital chronometers & milestone dots
 * - Quiet typographic speed / slow-mo / optics (2D·2.5D·3D) / layers controls
 */
export function BottomTimelineBar({
  playing,
  completionHold,
  resolvedEndState,
  finalMinClearanceM,
  playheadSec,
  duration,
  speed,
  autoSlowMo,
  inConflictNow,
  loopMode,
  cameraMode,
  overlays,
  qualityMode,
  resolvedQuality,
  legendOpen,
  layersOpen,
  sidebarOpen,
  conflictWindow,
  milestoneTicks,
  timelineHover,
  aiHighlighted = false,
  onTogglePlay,
  onStepFrame,
  onReplay,
  onCycleLoopMode,
  onScrub,
  onScrubberPointerMove,
  onScrubberPointerLeave,
  onChangeSpeed,
  onToggleAutoSlowMo,
  onChangeCameraMode,
  onToggleLayersOpen,
  onCloseLayers,
  onToggleOverlay,
  onCycleQualityMode,
  onToggleLegend,
}: BottomTimelineBarProps) {
  const { t, locale } = useT();
  const isEn = locale === 'en';
  const layersMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!layersOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (layersMenuRef.current && !layersMenuRef.current.contains(e.target as Node)) {
        onCloseLayers();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseLayers();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [layersOpen, onCloseLayers]);

  const loopLabel =
    loopMode === 'all'
      ? t('dockLoopAll')
      : loopMode === 'conflict'
        ? t('dockLoopConflict')
        : t('dockLoopOnce');

  const qualityLabel =
    qualityMode === 'auto'
      ? t('dockQualityAuto')
      : qualityMode === 'high'
        ? t('dockQualityHigh')
        : t('dockQualityEco');

  const sliderPct =
    duration > 0
      ? Math.min(100, Math.max(0, (playheadSec / duration) * 100)).toFixed(2)
      : '0';

  return (
    <div
      data-testid="telemetry-scrubber-dock"
      data-ai-highlighted={aiHighlighted ? 'true' : undefined}
      className={`bg-[var(--color-surface)] relative shrink-0 z-20 w-full min-h-[60px] border-t border-[var(--color-border)] px-3 sm:px-5 py-2.5 ${
        !sidebarOpen ? 'lg:pr-[76px]' : ''
      } flex flex-col justify-center font-mono-tech text-[11.5px] ${
        aiHighlighted ? 'tad-ai-highlight' : ''
      }`}
    >
      {/* Completion Status Floating Indicator (>= 14px above console, REG-022) */}
      <AnimatePresence>
        {completionHold && (
          <motion.div
            key="sim-complete-badge"
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={MOTION_SPRING}
            data-testid="sim-complete-badge"
            data-end-state={resolvedEndState}
            className="tad-viewport-hud pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-4 z-30 px-3.5 py-1.5 rounded-[4px] font-mono-tech text-[11px] flex items-center gap-2.5 whitespace-nowrap max-w-[calc(100vw-24px)]"
          >
            <span
              className="font-medium"
              style={{
                color:
                  resolvedEndState === 'deadlock_timeout'
                    ? '#E05252'
                    : resolvedEndState === 'parked_complete'
                      ? '#D69E2E'
                      : '#38A169',
              }}
            >
              ● {formatEndState(locale, resolvedEndState)} ({duration.toFixed(1)}s)
            </span>
            {finalMinClearanceM !== null && (
              <span className="text-[#F2EFEA]/75 tabular-nums hidden sm:inline">
                · {t('simCompleteMinClearance')} {finalMinClearanceM.toFixed(2)}m
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 w-full min-w-0">
        {/* 1. TRANSPORT: Focal Circular Play/Pause + Quiet Step / Replay / Loop Controls */}
        <div
          className="flex items-center gap-1 shrink-0 order-2 2xl:order-1"
          title={t('dockShortcutsHint')}
        >
          <button
            type="button"
            data-testid="play-pause"
            aria-pressed={playing && !completionHold}
            title={t('dockPlayTitle')}
            aria-label={t('dockPlayTitle')}
            onClick={onTogglePlay}
            className="w-9 h-9 rounded-full bg-[var(--color-brand-orange)] hover:bg-[var(--color-brand-orange-hover)] text-[var(--accent-ink)] inline-flex items-center justify-center font-semibold cursor-pointer active:scale-[0.96] transition-all shrink-0 mr-1"
          >
            {playing && !completionHold ? t('dockPause') : t('dockPlay')}
          </button>

          <button
            type="button"
            data-testid="step-prev"
            title={t('dockPrevFrameTitle')}
            aria-label={t('dockPrevFrameTitle')}
            onClick={() => onStepFrame(-1)}
            className="h-8 w-7 rounded-[4px] inline-flex items-center justify-center text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
          >
            {t('dockPrevFrame')}
          </button>

          <button
            type="button"
            data-testid="step-next"
            title={t('dockNextFrameTitle')}
            aria-label={t('dockNextFrameTitle')}
            onClick={() => onStepFrame(1)}
            className="h-8 w-7 rounded-[4px] inline-flex items-center justify-center text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
          >
            {t('dockNextFrame')}
          </button>

          <button
            type="button"
            data-testid="replay-btn"
            title={t('dockReplayTitle')}
            aria-label={t('dockReplayTitle')}
            onClick={onReplay}
            className="h-8 w-7 rounded-[4px] inline-flex items-center justify-center text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
          >
            {t('dockReplay')}
          </button>

          <button
            type="button"
            data-testid="loop-mode-toggle"
            data-loop-mode={loopMode}
            onClick={onCycleLoopMode}
            className={`h-7 px-2 rounded-[4px] inline-flex items-center justify-center text-[11px] font-sans whitespace-nowrap cursor-pointer transition-colors ${
              loopMode === 'conflict'
                ? 'text-[var(--color-brand-orange)] font-medium bg-[var(--color-brand-orange-soft)]'
                : loopMode === 'once'
                  ? 'text-[var(--color-text-primary)] font-medium bg-[var(--bg-subtle)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            {loopLabel}
          </button>
        </div>

        {/* 2. OPEN PRECISION TIMELINE TRACK (No Box Frame — Pure Chronometers + Scrubber) */}
        <div className="flex items-center gap-3 flex-1 basis-[260px] min-w-[200px] order-1 2xl:order-2">
          <span
            data-testid="playhead-current"
            className="text-[12.5px] font-medium text-[var(--color-text-primary)] tabular-nums shrink-0 min-w-[40px]"
          >
            {playheadSec.toFixed(1).padStart(4, '0')}
            <span className="text-[10.5px] font-normal text-[var(--color-text-muted)] ml-0.5">s</span>
          </span>

          <div
            onPointerMove={onScrubberPointerMove}
            onPointerLeave={onScrubberPointerLeave}
            className="relative flex-1 min-w-[80px] h-8 flex items-center"
          >
            {/* Conflict Window Band */}
            {conflictWindow.endPct > conflictWindow.startPct && (
              <div
                aria-hidden="true"
                data-testid="timeline-conflict-band"
                style={{
                  left: `${conflictWindow.startPct}%`,
                  width: `${Math.max(1, conflictWindow.endPct - conflictWindow.startPct)}%`,
                }}
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-2 bg-[var(--status-warn)]/20 border-x border-[var(--status-warn)]/50"
              />
            )}

            {/* Hover Timestamp Preview */}
            {timelineHover && (
              <div
                data-testid="timeline-hover-preview"
                style={{ left: `${Math.max(14, Math.min(86, timelineHover.pct))}%` }}
                className="pointer-events-none absolute -top-9 -translate-x-1/2 z-30 px-2.5 py-1 rounded-[4px] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] text-[10.5px] whitespace-nowrap flex items-center gap-1.5 shadow-md"
              >
                <span className="tabular-nums font-medium text-[var(--color-gold)]">
                  {timelineHover.sec.toFixed(1)}s
                </span>
                <span className="opacity-35">·</span>
                <span className="text-[var(--color-text-secondary)] font-sans">{timelineHover.label}</span>
              </div>
            )}

            <input
              id="sim-timeline-scrubber"
              name="playheadSec"
              type="range"
              min={0}
              max={duration}
              step={0.05}
              value={playheadSec}
              style={{ '--slider-pct': `${sliderPct}%` } as CSSProperties}
              aria-label={t('dockScrubberAria')}
              onChange={(e) => onScrub(parseFloat(e.target.value))}
              className="tad-slider relative z-10"
            />

            {/* Clickable Event Milestone Dots */}
            {milestoneTicks.length > 0 && (
              <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-4 z-20">
                {milestoneTicks.map((tick) => (
                  <button
                    key={`${tick.kind}-${tick.t.toFixed(2)}`}
                    type="button"
                    tabIndex={-1}
                    data-testid="timeline-milestone-tick"
                    data-milestone-kind={tick.kind}
                    data-milestone-sec={tick.t.toFixed(1)}
                    title={`${tick.label} · ${tick.t.toFixed(1)}s`}
                    onClick={() => onScrub(tick.t)}
                    style={{ left: `${tick.pct}%` }}
                    className="pointer-events-auto absolute top-0 -translate-x-1/2 w-3.5 h-4 flex items-start justify-center cursor-pointer group"
                  >
                    <span
                      style={{ backgroundColor: tick.color }}
                      className="block w-1.5 h-1.5 rounded-full ring-1 ring-[var(--color-surface)] opacity-90 group-hover:scale-125 group-hover:opacity-100 transition-transform"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <span
            data-testid="playhead-duration"
            className="text-[12px] font-normal text-[var(--color-text-muted)] tabular-nums shrink-0 text-right min-w-[40px]"
          >
            {duration.toFixed(1)}s
          </span>
        </div>

        {/* 3. PACING: Quiet Typographic Speed + Conflict Slow-Mo */}
        <div className="flex items-center gap-1 shrink-0 order-3">
          {SPEEDS.map((s) => {
            const active = speed === s;
            return (
              <button
                key={s}
                type="button"
                data-testid={`speed-${s}`}
                aria-pressed={active}
                onClick={() => onChangeSpeed(s)}
                className={`relative h-7 px-2 rounded-[4px] inline-flex items-center justify-center transition-colors cursor-pointer tabular-nums text-[11.5px] ${
                  active
                    ? 'text-[var(--color-text-primary)] font-semibold'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span>{s}×</span>
                {active && (
                  <span className="absolute bottom-0 inset-x-1.5 h-[1.5px] bg-[var(--color-brand-orange)]" />
                )}
              </button>
            );
          })}

          <span aria-hidden="true" className="h-3.5 w-px bg-[var(--color-border)] mx-1 shrink-0" />

          <button
            type="button"
            data-testid="toggle-auto-slowmo"
            aria-pressed={autoSlowMo}
            onClick={onToggleAutoSlowMo}
            className={`h-7 px-2 rounded-[4px] inline-flex items-center justify-center font-sans text-[11.5px] whitespace-nowrap cursor-pointer transition-colors ${
              autoSlowMo
                ? 'text-[var(--color-brand-orange)] font-medium bg-[var(--color-brand-orange-soft)]'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            {autoSlowMo && inConflictNow ? t('dockSlowMoActive') : t('dockSlowMo')}
          </button>
        </div>

        {/* 4. OPTICS (2D / 2.5D / 3D) & LAYERS */}
        <div className="flex items-center gap-1 shrink-0 order-4 lg:ml-auto pr-[58px] lg:pr-0">
          <span aria-hidden="true" className="hidden 2xl:block h-3.5 w-px bg-[var(--color-border)] mr-1.5 shrink-0" />

          {(
            [
              ['2d', 'camera-2d', '2D (1)', '2D'],
              ['2.5d', 'camera-25d', '2.5D (2)', '2.5D'],
              ['fsd', 'camera-fsd', isEn ? '3D Chase View (3)' : '3D 追尾視角 (3)', '3D'],
            ] as const
          ).map(([modeKey, tid, titleStr, lbl]) => {
            const active = cameraMode === modeKey;
            return (
              <button
                key={modeKey}
                type="button"
                data-testid={tid}
                aria-pressed={active}
                title={titleStr}
                onClick={() => onChangeCameraMode(modeKey)}
                className={`relative h-7 px-2 rounded-[4px] inline-flex items-center justify-center transition-colors cursor-pointer text-[11.5px] ${
                  active
                    ? 'text-[var(--color-text-primary)] font-semibold'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span>{lbl}</span>
                {active && (
                  <span className="absolute bottom-0 inset-x-1.5 h-[1.5px] bg-[var(--color-brand-orange)]" />
                )}
              </button>
            );
          })}

          <span aria-hidden="true" className="h-3.5 w-px bg-[var(--color-border)] mx-1 shrink-0" />

          <div ref={layersMenuRef} className="relative shrink-0">
            <button
              type="button"
              data-testid="layers-toggle"
              aria-expanded={layersOpen}
              aria-haspopup="menu"
              onClick={onToggleLayersOpen}
              className={`h-7 px-2.5 rounded-[4px] inline-flex items-center justify-center font-sans text-[11.5px] whitespace-nowrap cursor-pointer transition-colors ${
                layersOpen
                  ? 'text-[var(--color-brand-orange)] font-medium bg-[var(--color-brand-orange-soft)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              {t('dockLayers')}
            </button>

            <AnimatePresence>
              {layersOpen && (
                <motion.div
                  key="layers-popover"
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={MOTION_SPRING}
                  data-testid="layers-popover"
                  role="menu"
                  className="surface-matte-stone absolute bottom-full right-0 mb-2 z-40 w-[212px] rounded-[6px] p-1.5 space-y-0.5 font-mono-tech text-[11px]"
                >
                  <div className="px-2 py-1.5 mb-0.5 border-b border-[var(--color-border)] text-[10px] tracking-[0.14em] text-[var(--color-text-muted)] uppercase">
                    {t('dockLayersTitle')}
                  </div>

                  {(
                    [
                      ['obb', 'toggle-obb', overlays.obb ? t('dockObbOn') : t('dockObbOff')],
                      ['lanes', 'toggle-lanes', overlays.lanes ? t('dockLanesOn') : t('dockLanesOff')],
                      [
                        'occlusion',
                        'toggle-occlusion',
                        overlays.occlusion ? t('dockOcclusionOn') : t('dockOcclusionOff'),
                      ],
                      [
                        'meters',
                        'toggle-meters',
                        overlays.meters ? t('dockMetersOn') : t('dockMetersOff'),
                      ],
                    ] as const
                  ).map(([key, tid, label]) => {
                    const active = overlays[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        data-testid={tid}
                        aria-pressed={active}
                        onClick={() => onToggleOverlay(key)}
                        className={`w-full px-2.5 py-1.5 rounded-[4px] flex items-center justify-between text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--bg-subtle)] text-[var(--color-brand-orange)] font-medium'
                            : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <span className="font-sans">{label}</span>
                        <span className="text-[9.5px]">{active ? '●' : '○'}</span>
                      </button>
                    );
                  })}

                  <div className="my-1 border-t border-[var(--color-border)]" />

                  <button
                    type="button"
                    data-testid="quality-toggle"
                    data-quality-mode={qualityMode}
                    data-resolved-quality={resolvedQuality}
                    onClick={onCycleQualityMode}
                    className={`w-full px-2.5 py-1.5 rounded-[4px] flex items-center justify-between text-left hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer ${
                      qualityMode === 'eco' || resolvedQuality === 'eco'
                        ? 'text-[var(--status-warn)] font-medium'
                        : 'text-[var(--color-text-primary)]'
                    }`}
                  >
                    <span className="font-sans">{qualityLabel}</span>
                    <span className="text-[10px] text-[var(--color-text-muted)]">↻</span>
                  </button>

                  <button
                    type="button"
                    data-testid="toggle-legend"
                    aria-pressed={legendOpen}
                    onClick={onToggleLegend}
                    className={`w-full px-2.5 py-1.5 rounded-[4px] flex items-center justify-between text-left transition-colors cursor-pointer ${
                      legendOpen
                        ? 'bg-[var(--bg-subtle)] text-[var(--color-brand-orange)] font-medium'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span className="font-sans">{legendOpen ? t('dockLegendOn') : t('dockLegendOff')}</span>
                    <span className="text-[9.5px]">{legendOpen ? '●' : '○'}</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
