import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useSimStore } from '../store/simStore';
import type { QualityMode } from '../types/tad';

const ROLLING_WINDOW_SEC = 2.5;
const FPS_STORE_INTERVAL_SEC = 0.5; // ~2Hz store FPS sync
const ECO_FPS_THRESHOLD = 32;
const RING_CAPACITY = 300; // Covers up to 120fps * 2.5s without allocations

/**
 * Evaluates static device/viewport/accessibility constraints that should
 * default 'auto' quality mode to 'eco'.
 */
export function detectStaticEcoConstraint(): boolean {
  if (typeof window === 'undefined') return false;

  if (window.innerWidth < 768) return true;

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number' &&
    navigator.hardwareConcurrency > 0 &&
    navigator.hardwareConcurrency <= 4
  ) {
    return true;
  }

  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return true;
  }

  return false;
}

/**
 * R3F Adaptive Performance Governor (mount inside <Canvas>):
 * - Monitors rolling 2.5s average FPS inside useFrame with zero allocations & zero React re-renders.
 * - Syncs store `liveFps` at ~2Hz (only when rounded integer changes).
 * - In 'auto' mode, resolves to 'eco' if viewport < 768px, hardwareConcurrency <= 4,
 *   prefers-reduced-motion: reduce, or rolling 2.5s avg FPS < 32 (setting ecoAutoTriggered = true).
 */
export function PerfGovernor(): null {
  const ringDtRef = useRef<Float32Array>(new Float32Array(RING_CAPACITY));
  const headRef = useRef(0);
  const countRef = useRef(0);
  const windowSumRef = useRef(0);
  const sinceSyncRef = useRef(0);
  const lastModeRef = useRef<QualityMode | null>(null);
  const staticEcoRef = useRef<boolean>(detectStaticEcoConstraint());

  // Keep static constraints & explicit qualityMode resolved immediately on mount/resize/media-change
  useEffect(() => {
    const applyStaticCheck = () => {
      const staticEco = detectStaticEcoConstraint();
      staticEcoRef.current = staticEco;
      const store = useSimStore.getState();
      if (store.qualityMode === 'high') {
        store.setResolvedQuality('high');
        store.setEcoAutoTriggered(false);
      } else if (store.qualityMode === 'eco') {
        store.setResolvedQuality('eco');
        store.setEcoAutoTriggered(false);
      } else if (staticEco) {
        store.setEcoAutoTriggered(true);
        store.setResolvedQuality('eco');
      } else if (!store.ecoAutoTriggered) {
        store.setResolvedQuality('high');
      }
    };

    applyStaticCheck();

    const onResize = () => applyStaticCheck();
    window.addEventListener('resize', onResize, { passive: true });

    let mql: MediaQueryList | null = null;
    const onMotionChange = () => applyStaticCheck();
    if (typeof window.matchMedia === 'function') {
      mql = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onMotionChange);
      }
    }

    return () => {
      window.removeEventListener('resize', onResize);
      if (mql && typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', onMotionChange);
      }
    };
  }, []);

  useFrame((_, rawDelta) => {
    if (typeof document !== 'undefined' && document.hidden) return;

    const store = useSimStore.getState();
    const mode = store.qualityMode;

    // Reset rolling FPS window if user switched quality mode
    if (lastModeRef.current !== mode) {
      lastModeRef.current = mode;
      headRef.current = 0;
      countRef.current = 0;
      windowSumRef.current = 0;
      sinceSyncRef.current = 0;

      if (mode === 'high') {
        store.setEcoAutoTriggered(false);
        store.setResolvedQuality('high');
      } else if (mode === 'eco') {
        store.setEcoAutoTriggered(false);
        store.setResolvedQuality('eco');
      } else {
        const staticEco = detectStaticEcoConstraint();
        staticEcoRef.current = staticEco;
        if (staticEco) {
          store.setEcoAutoTriggered(true);
          store.setResolvedQuality('eco');
        } else {
          store.setEcoAutoTriggered(false);
          store.setResolvedQuality('high');
        }
      }
    }

    // Clamp frame delta to ignore GC/tab-switch pauses while preserving true low-FPS measurements
    const dt = Math.min(Math.max(rawDelta, 1 / 240), 0.25);
    const ring = ringDtRef.current;

    if (countRef.current < RING_CAPACITY) {
      ring[(headRef.current + countRef.current) % RING_CAPACITY] = dt;
      countRef.current += 1;
      windowSumRef.current += dt;
    } else {
      windowSumRef.current -= ring[headRef.current];
      ring[headRef.current] = dt;
      windowSumRef.current += dt;
      headRef.current = (headRef.current + 1) % RING_CAPACITY;
    }

    // Trim oldest entries beyond rolling 2.5s window
    while (countRef.current > 1 && windowSumRef.current > ROLLING_WINDOW_SEC) {
      const oldest = ring[headRef.current];
      if (windowSumRef.current - oldest < ROLLING_WINDOW_SEC * 0.92) break;
      windowSumRef.current -= oldest;
      headRef.current = (headRef.current + 1) % RING_CAPACITY;
      countRef.current -= 1;
    }

    sinceSyncRef.current += dt;
    if (sinceSyncRef.current < FPS_STORE_INTERVAL_SEC) return;
    sinceSyncRef.current = 0;

    const totalSec = windowSumRef.current;
    if (totalSec < 0.35 || countRef.current < 3) return;

    const avgFps = countRef.current / totalSec;
    const roundedFps = Math.max(1, Math.min(240, Math.round(avgFps)));
    if (store.liveFps !== roundedFps) {
      store.setLiveFps(roundedFps);
    }

    if (mode !== 'auto') return;

    if (staticEcoRef.current) {
      if (!store.ecoAutoTriggered) store.setEcoAutoTriggered(true);
      if (store.resolvedQuality !== 'eco') store.setResolvedQuality('eco');
      return;
    }

    // Trigger eco automatically once a full ~2.5s window averages below 32 FPS
    if (totalSec >= ROLLING_WINDOW_SEC * 0.92 && avgFps < ECO_FPS_THRESHOLD) {
      if (!store.ecoAutoTriggered) store.setEcoAutoTriggered(true);
      if (store.resolvedQuality !== 'eco') store.setResolvedQuality('eco');
    }
  });

  return null;
}
