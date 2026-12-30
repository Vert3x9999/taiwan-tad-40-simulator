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
const MOTION_SPRING = { type: 'spring' as const, stiffness: 380, damping: 32, mass: 0.9 };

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

  const iconBtnClass =
    'h-8 min-w-[30px] px-2 inline-flex items-center justify-center rounded-[7px] cursor-pointer active:scale-[0.97] transition-all duration-150';
  const pillBtnClass =
    'h-8 px-2.5 inline-flex items-center justify-center rounded-[7px] cursor-pointer active:scale-[0.98] transition-all duration-150 whitespace-nowrap';

  return (
    <div
      data-testid="telemetry-scrubber-dock"
      data-ai-highlighted={aiHighlighted ? 'true' : undefined}
      className={`surface-matte-stone relative shrink-0 z-20 w-full min-h-[64px] border-x-0 border-b-0 border-t border-[var(--color-border)] px-3 sm:px-4 py-2 ${
        !sidebarOpen ? 'lg:pr-[76px]' : ''
      } flex flex-col justify-center gap-2 font-mono-tech text-[11px] ${
        aiHighlighted ? 'tad-ai-highlight' : ''
      }`}
    >
      {/* Completion Status Pill floating cleanly >= 14px above timeline bar (REG-022) */}
      <AnimatePresence>
        {completionHold && (
          <motion.div
            key="sim-complete-badge"
            initial={{ opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={MOTION_SPRING}
            data-testid="sim-complete-badge"
            data-end-state={resolvedEndState}
            className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-4 z-30 px-3 py-1 rounded-full tad-glass font-mono-tech text-[11px] flex items-center gap-2 whitespace-nowrap max-w-[calc(100vw-24px)]"
          >
            <span
              style={{
                color:
                  resolvedEndState === 'deadlock_timeout'
                    ? 'var(--status-danger)'
                    : resolvedEndState === 'parked_complete'
                      ? 'var(--status-warn)'
                      : 'var(--status-safe)',
              }}
            >
              ● {formatEndState(locale, resolvedEndState)} ({duration.toFixed(1)}s)
            </span>
            {finalMinClearanceM !== null && (
              <span className="text-[var(--color-text-secondary)] tabular-nums hidden sm:inline">
                · {t('simCompleteMinClearance')} {finalMinClearanceM.toFixed(2)}
                <span className="text-[var(--color-text-muted)] ml-0.5">m</span>
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Unified Row: (1) Transport -> (2) Timeline Track -> (3) Pacing -> (4) Camera & Layers */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 w-full min-w-0">
        {/* 1. Transport: Play/Pause, Step Prev/Next, Replay, Loop */}
        <div
          className="flex items-center gap-1 shrink-0 order-2 xl:order-1"
          title={t('dockShortcutsHint')}
        >
          <button
            type="button"
            data-testid="play-pause"
            aria-pressed={playing && !completionHold}
            title={t('dockPlayTitle')}
            aria-label={t('dockPlayTitle')}
            onClick={onTogglePlay}
            className={`${iconBtnClass} min-w-[34px] ${
              playing && !completionHold
                ? 'bg-[var(--color-brand-orange)] text-[var(--accent-ink)] font-semibold'
                : 'surface-inset text-[var(--color-text-primary)] hover:border-[var(--color-border-strong)]'
            }`}
          >
            {playing && !completionHold ? t('dockPause') : t('dockPlay')}
          </button>

          <button
            type="button"
            data-testid="step-prev"
            title={t('dockPrevFrameTitle')}
            aria-label={t('dockPrevFrameTitle')}
            onClick={() => onStepFrame(-1)}
            className={`${iconBtnClass} text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]`}
          >
            {t('dockPrevFrame')}
          </button>

          <button
            type="button"
            data-testid="step-next"
            title={t('dockNextFrameTitle')}
            aria-label={t('dockNextFrameTitle')}
            onClick={() => onStepFrame(1)}
            className={`${iconBtnClass} text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]`}
          >
            {t('dockNextFrame')}
          </button>

          <button
            type="button"
            data-testid="replay-btn"
            title={t('dockReplayTitle')}
            aria-label={t('dockReplayTitle')}
            onClick={onReplay}
            className={`${iconBtnClass} text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]`}
          >
            {t('dockReplay')}
          </button>

          <button
            type="button"
            data-testid="loop-mode-toggle"
            data-loop-mode={loopMode}
            onClick={onCycleLoopMode}
            className={`${pillBtnClass} text-[10.5px] ${
              loopMode === 'conflict'
                ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-brand-orange)]/40'
                : loopMode === 'once'
                  ? 'surface-inset text-[var(--color-text-primary)] font-medium'
                  : 'surface-inset text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            {loopLabel}
          </button>
        </div>

        {/* 2. Timeline Scrubber (surface-inset well + brand-orange fill + tabular-nums seconds) */}
        <div className="flex items-center gap-2.5 flex-1 basis-[260px] min-w-[200px] order-1 xl:order-2">
          <span
            data-testid="playhead-current"
            className="text-[var(--color-text-primary)] tabular-nums shrink-0 text-[11.5px] font-medium min-w-[42px]"
          >
            {playheadSec.toFixed(1).padStart(4, '0')}
            <span className="text-[var(--color-text-muted)] ml-0.5 font-normal">s</span>
          </span>

          <div
            onPointerMove={onScrubberPointerMove}
            onPointerLeave={onScrubberPointerLeave}
            className="surface-inset relative flex-1 min-w-[80px] h-8 px-2.5 rounded-[8px] flex items-center"
          >
            {/* Conflict Window Band */}
            {conflictWindow.endPct > conflictWindow.startPct && (
              <div
                aria-hidden="true"
                data-testid="timeline-conflict-band"
                style={{
                  left: `calc(${conflictWindow.startPct}% + 6px)`,
                  width: `calc(${Math.max(1, conflictWindow.endPct - conflictWindow.startPct)}% - 12px)`,
                }}
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-2 rounded-full bg-[var(--status-warn)]/25 border-x border-[var(--status-warn)]/50"
              />
            )}

            {/* Floating Hover Timestamp + Nearest Event Preview */}
            {timelineHover && (
              <div
                data-testid="timeline-hover-preview"
                style={{
                  left: `${Math.max(14, Math.min(86, timelineHover.pct))}%`,
                }}
                className="pointer-events-none absolute -top-9 -translate-x-1/2 z-30 px-2.5 py-1 rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] text-[var(--color-text-primary)] text-[10px] whitespace-nowrap flex items-center gap-1.5 shadow-md"
              >
                <span className="tabular-nums">
                  {timelineHover.sec.toFixed(1)}
                  <span className="text-[var(--color-text-muted)] ml-0.5">s</span>
                </span>
                <span className="opacity-35">·</span>
                <span className="text-[var(--color-text-secondary)]">{timelineHover.label}</span>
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

            {/* Clickable Milestone Dots */}
            {milestoneTicks.length > 0 && (
              <div className="pointer-events-none absolute inset-x-2.5 top-1/2 -translate-y-1/2 h-4 z-20">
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
            className="text-[var(--color-text-secondary)] tabular-nums shrink-0 text-[11.5px] text-right min-w-[42px]"
          >
            {duration.toFixed(1)}
            <span className="text-[var(--color-text-muted)] ml-0.5 font-normal">s</span>
          </span>
        </div>

        {/* 3. Pacing: Playback Speed + Conflict Slow-Mo */}
        <div className="flex items-center gap-1.5 shrink-0 order-3">
          <div className="surface-inset inline-flex items-center p-0.5 rounded-[8px]">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                data-testid={`speed-${s}`}
                aria-pressed={speed === s}
                onClick={() => onChangeSpeed(s)}
                className={`relative h-7 px-2 rounded-[6px] inline-flex items-center justify-center transition-colors duration-150 active:scale-[0.98] cursor-pointer tabular-nums text-[10.5px] ${
                  speed === s
                    ? 'text-[var(--color-brand-orange)] font-semibold'
                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {speed === s && (
                  <motion.span
                    layoutId="dock-speed-pill"
                    transition={MOTION_SPRING}
                    className="pointer-events-none absolute inset-0 rounded-[6px] bg-[var(--color-surface-elevated)] border border-[var(--color-border)]"
                  />
                )}
                <span className="relative z-10">{s}x</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="toggle-auto-slowmo"
            aria-pressed={autoSlowMo}
            onClick={onToggleAutoSlowMo}
            className={`${pillBtnClass} text-[10.5px] ${
              autoSlowMo
                ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-brand-orange)]/40'
                : 'surface-inset text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            {autoSlowMo && inConflictNow ? t('dockSlowMoActive') : t('dockSlowMo')}
          </button>
        </div>

        {/* 4. Viewpoint (2D / 2.5D / 3D) & Layers Popover */}
        <div className="flex items-center gap-1.5 shrink-0 order-4 lg:ml-auto pr-[58px] lg:pr-0">
          <div className="surface-inset inline-flex items-center p-0.5 rounded-[8px]">
            {(
              [
                ['2d', 'camera-2d', '2D (1)', '2D'],
                ['2.5d', 'camera-25d', '2.5D (2)', '2.5D'],
                [
                  'fsd',
                  'camera-fsd',
                  isEn ? '3D Chase View (3)' : '3D 追尾視角 (3)',
                  '3D',
                ],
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
                  className={`relative h-7 px-2.5 rounded-[6px] inline-flex items-center justify-center active:scale-[0.98] transition-colors duration-150 cursor-pointer text-[10.5px] ${
                    active
                      ? 'text-[var(--color-brand-orange)] font-semibold'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="dock-camera-pill"
                      transition={MOTION_SPRING}
                      className="pointer-events-none absolute inset-0 rounded-[6px] bg-[var(--color-surface-elevated)] border border-[var(--color-border)]"
                    />
                  )}
                  <span className="relative z-10">{lbl}</span>
                </button>
              );
            })}
          </div>

          <div ref={layersMenuRef} className="relative shrink-0">
            <button
              type="button"
              data-testid="layers-toggle"
              aria-expanded={layersOpen}
              aria-haspopup="menu"
              onClick={onToggleLayersOpen}
              className={`${pillBtnClass} text-[10.5px] ${
                layersOpen
                  ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold border border-[var(--color-brand-orange)]/40'
                  : 'surface-inset text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t('dockLayers')}
            </button>

            <AnimatePresence>
              {layersOpen && (
                <motion.div
                  key="layers-popover"
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={MOTION_SPRING}
                  data-testid="layers-popover"
                  role="menu"
                  className="surface-matte-stone tad-specular-top absolute bottom-full right-0 mb-2 z-40 w-[208px] rounded-[12px] p-1.5 space-y-0.5 font-mono-tech text-[10.5px]"
                >
                  <div className="px-2 py-1 mb-0.5 border-b border-[var(--color-border-subtle)] text-[9.5px] tracking-[0.12em] text-[var(--color-gold)] uppercase">
                    {t('dockLayersTitle')}
                  </div>

                  <button
                    type="button"
                    data-testid="toggle-obb"
                    aria-pressed={overlays.obb}
                    onClick={() => onToggleOverlay('obb')}
                    className={`w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                      overlays.obb
                        ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span>{overlays.obb ? t('dockObbOn') : t('dockObbOff')}</span>
                    <span className="text-[9px]">{overlays.obb ? '●' : '○'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="toggle-lanes"
                    aria-pressed={overlays.lanes}
                    onClick={() => onToggleOverlay('lanes')}
                    className={`w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                      overlays.lanes
                        ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span>{overlays.lanes ? t('dockLanesOn') : t('dockLanesOff')}</span>
                    <span className="text-[9px]">{overlays.lanes ? '●' : '○'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="toggle-occlusion"
                    aria-pressed={overlays.occlusion}
                    onClick={() => onToggleOverlay('occlusion')}
                    className={`w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                      overlays.occlusion
                        ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span>
                      {overlays.occlusion ? t('dockOcclusionOn') : t('dockOcclusionOff')}
                    </span>
                    <span className="text-[9px]">{overlays.occlusion ? '●' : '○'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="toggle-meters"
                    aria-pressed={overlays.meters}
                    onClick={() => onToggleOverlay('meters')}
                    className={`w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                      overlays.meters
                        ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span>{overlays.meters ? t('dockMetersOn') : t('dockMetersOff')}</span>
                    <span className="text-[9px]">{overlays.meters ? '●' : '○'}</span>
                  </button>

                  <div className="my-1 border-t border-[var(--color-border-subtle)]" />

                  <button
                    type="button"
                    data-testid="quality-toggle"
                    data-quality-mode={qualityMode}
                    data-resolved-quality={resolvedQuality}
                    onClick={onCycleQualityMode}
                    className={`w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between text-left hover:bg-[var(--bg-subtle)] transition-colors duration-150 cursor-pointer ${
                      qualityMode === 'eco' || resolvedQuality === 'eco'
                        ? 'text-[var(--status-warn)] font-semibold'
                        : 'text-[var(--color-text-primary)]'
                    }`}
                  >
                    <span>{qualityLabel}</span>
                    <span className="text-[9px] opacity-60">↻</span>
                  </button>

                  <button
                    type="button"
                    data-testid="toggle-legend"
                    aria-pressed={legendOpen}
                    onClick={onToggleLegend}
                    className={`w-full px-2 py-1.5 rounded-[7px] flex items-center justify-between text-left transition-colors duration-150 cursor-pointer ${
                      legendOpen
                        ? 'bg-[var(--color-brand-orange-soft)] text-[var(--color-brand-orange)] font-semibold'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span>{legendOpen ? t('dockLegendOn') : t('dockLegendOff')}</span>
                    <span className="text-[9px]">{legendOpen ? '●' : '○'}</span>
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
