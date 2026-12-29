import { create } from 'zustand';
import type {
  CameraMode,
  ClimateProfile,
  EhmiOverrideMode,
  HoveredEntity,
  Locale,
  LoopMode,
  OverlayFlags,
  PlaybackSpeed,
  PolicyId,
  ProjectedHudAnnotation,
  QualityMode,
  ResolvedQuality,
  ScenarioDeepLinkPreset,
  SignalPhaseSnapshot,
  SimFrame,
  TelemetrySnapshot,
  TrajectoryActor,
} from '../types/tad';

const LOCALE_STORAGE_KEY = 'tad-locale';
const QUALITY_STORAGE_KEY = 'tad-quality';

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-TW';
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'en' || saved === 'zh-TW') return saved;
  } catch {
    // ignore storage access issues
  }
  return 'zh-TW';
}

function readInitialQuality(): QualityMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const saved = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    if (saved === 'auto' || saved === 'high' || saved === 'eco') return saved;
  } catch {
    // ignore
  }
  return 'auto';
}

function applyLocaleDom(locale: Locale) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale === 'en' ? 'en' : 'zh-Hant';
  document.title =
    locale === 'en'
      ? 'TAD // TW-40 — Taiwan 40-Scenario Metric Physics & WebGL Workbench'
      : 'TAD // TW-40 — 台灣 40 情境 1:1 公制物理與空間研究工作台';
}

export interface SimStoreState {
  // Persisted UI locale
  locale: Locale;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;

  // Scenario & view controls
  activeCode: string;
  setActiveCode: (code: string) => void;
  policy: PolicyId;
  setPolicy: (policy: PolicyId) => void;
  cameraMode: CameraMode;
  setCameraMode: (mode: CameraMode) => void;
  overlays: OverlayFlags;
  setOverlays: (overlays: OverlayFlags) => void;
  toggleOverlay: (key: keyof OverlayFlags) => void;

  // Adaptive quality & performance telemetry
  qualityMode: QualityMode;
  setQualityMode: (mode: QualityMode) => void;
  cycleQualityMode: () => void;
  resolvedQuality: ResolvedQuality;
  setResolvedQuality: (q: ResolvedQuality) => void;
  liveFps: number;
  setLiveFps: (fps: number) => void;
  ecoAutoTriggered: boolean;
  setEcoAutoTriggered: (triggered: boolean) => void;

  // Playback & signal controls
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  speed: PlaybackSpeed;
  setSpeed: (speed: PlaybackSpeed) => void;
  autoSlowMo: boolean;
  setAutoSlowMo: (enabled: boolean) => void;
  toggleAutoSlowMo: () => void;
  loopMode: LoopMode;
  setLoopMode: (mode: LoopMode) => void;
  cycleLoopMode: () => void;
  playheadSec: number;
  setPlayheadSec: (sec: number) => void;
  duration: number;
  setDuration: (sec: number) => void;
  detectRate: number;
  setDetectRate: (v: number) => void;
  misreadRate: number;
  setMisreadRate: (v: number) => void;
  ehmiOverride: EhmiOverrideMode;
  setEhmiOverride: (m: EhmiOverrideMode) => void;

  // Unified reactive telemetry snapshot (written at <=20Hz or immediately on pause/scrub)
  telemetrySnapshot: TelemetrySnapshot | null;
  setTelemetrySnapshot: (snap: TelemetrySnapshot | null) => void;

  // Single authoritative traffic signal phase state machine output:
  // `liveSignalPhase` is mutated in-place for zero-re-render useFrame consumers;
  // `hudSignalPhase` updates reactively only when visible aspect/phase changes.
  liveSignalPhase: SignalPhaseSnapshot | null;
  setLiveSignalPhase: (snap: SignalPhaseSnapshot | null) => void;
  hudSignalPhase: SignalPhaseSnapshot | null;
  setHudSignalPhase: (snap: SignalPhaseSnapshot | null) => void;

  // Active climate & imperative high-frequency frame data
  // (read via useSimStore.getState() inside useFrame => zero React re-renders)
  activeClimate: ClimateProfile | null;
  setActiveClimate: (climate: ClimateProfile | null) => void;
  liveActors: TrajectoryActor[];
  liveFrame: SimFrame | null;
  livePolicyFrames: SimFrame[];
  liveDt: number;
  setLiveSnapshot: (
    frame: SimFrame | null,
    actors?: TrajectoryActor[],
    policyFrames?: SimFrame[],
    dt?: number
  ) => void;

  // Hover & Safe-Area projected HUD annotations
  hoveredEntity: HoveredEntity | null;
  setHoveredEntity: (entity: HoveredEntity | null) => void;
  hudAnnotations: ProjectedHudAnnotation[];
  setHudAnnotations: (items: ProjectedHudAnnotation[]) => void;

  // AI Assistant deep-link preset handoff (atomically switches scenario + parameter matrix)
  pendingPreset: ScenarioDeepLinkPreset | null;
  requestScenarioPreset: (preset: ScenarioDeepLinkPreset) => void;
  clearPendingPreset: () => void;
}

const initialLocale = readInitialLocale();
applyLocaleDom(initialLocale);
const initialQuality = readInitialQuality();

export const useSimStore = create<SimStoreState>((set, get) => ({
  locale: initialLocale,
  setLocale: (locale) => {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // ignore
    }
    applyLocaleDom(locale);
    set({ locale });
  },
  toggleLocale: () => {
    const next: Locale = get().locale === 'zh-TW' ? 'en' : 'zh-TW';
    get().setLocale(next);
  },

  activeCode: 'S31',
  setActiveCode: (activeCode) => set({ activeCode }),
  policy: 'ehmi_intent',
  setPolicy: (policy) => set({ policy }),
  cameraMode: '2.5d',
  setCameraMode: (cameraMode) => set({ cameraMode }),
  overlays: {
    obb: false,
    lanes: true,
    occlusion: true,
    meters: true,
  },
  setOverlays: (overlays) => set({ overlays }),
  toggleOverlay: (key) =>
    set((s) => ({
      overlays: { ...s.overlays, [key]: !s.overlays[key] },
    })),

  qualityMode: initialQuality,
  setQualityMode: (qualityMode) => {
    try {
      window.localStorage.setItem(QUALITY_STORAGE_KEY, qualityMode);
    } catch {
      // ignore
    }
    set((s) => ({
      qualityMode,
      resolvedQuality:
        qualityMode === 'high'
          ? 'high'
          : qualityMode === 'eco'
            ? 'eco'
            : s.resolvedQuality,
      ecoAutoTriggered: qualityMode === 'auto' ? s.ecoAutoTriggered : false,
    }));
  },
  cycleQualityMode: () => {
    const cur = get().qualityMode;
    const next: QualityMode =
      cur === 'auto' ? 'high' : cur === 'high' ? 'eco' : 'auto';
    get().setQualityMode(next);
  },
  resolvedQuality: initialQuality === 'eco' ? 'eco' : 'high',
  setResolvedQuality: (resolvedQuality) =>
    set((s) => (s.resolvedQuality === resolvedQuality ? s : { resolvedQuality })),
  liveFps: 60,
  setLiveFps: (liveFps) => set({ liveFps }),
  ecoAutoTriggered: false,
  setEcoAutoTriggered: (ecoAutoTriggered) =>
    set((s) => (s.ecoAutoTriggered === ecoAutoTriggered ? s : { ecoAutoTriggered })),

  playing: true,
  setPlaying: (playing) => set({ playing }),
  speed: 1,
  setSpeed: (speed) => set({ speed }),
  autoSlowMo: false,
  setAutoSlowMo: (autoSlowMo) => set({ autoSlowMo }),
  toggleAutoSlowMo: () => set((s) => ({ autoSlowMo: !s.autoSlowMo })),
  loopMode: 'all',
  setLoopMode: (loopMode) => set({ loopMode }),
  cycleLoopMode: () =>
    set((s) => ({
      loopMode:
        s.loopMode === 'all'
          ? 'conflict'
          : s.loopMode === 'conflict'
            ? 'once'
            : 'all',
    })),
  playheadSec: 2.8,
  setPlayheadSec: (playheadSec) => set({ playheadSec }),
  duration: 12.0,
  setDuration: (duration) => set({ duration }),
  detectRate: 0.85,
  setDetectRate: (detectRate) => set({ detectRate }),
  misreadRate: 0.08,
  setMisreadRate: (misreadRate) => set({ misreadRate }),
  ehmiOverride: 'auto',
  setEhmiOverride: (ehmiOverride) => set({ ehmiOverride }),

  telemetrySnapshot: null,
  setTelemetrySnapshot: (telemetrySnapshot) => set({ telemetrySnapshot }),

  liveSignalPhase: null,
  setLiveSignalPhase: (liveSignalPhase) => {
    // Mutate in place (no set()) so useFrame signal heads never trigger React re-renders.
    get().liveSignalPhase = liveSignalPhase;
  },
  hudSignalPhase: null,
  setHudSignalPhase: (next) =>
    set((s) => {
      const prev = s.hudSignalPhase;
      if (prev === next) return s;
      if (
        prev &&
        next &&
        prev.active === next.active &&
        prev.primary === next.primary &&
        prev.cross === next.cross &&
        prev.isAllRed === next.isAllRed &&
        prev.phaseLabel === next.phaseLabel &&
        prev.primaryAxisWorld === next.primaryAxisWorld
      ) {
        return s;
      }
      return { hudSignalPhase: next };
    }),

  activeClimate: null,
  setActiveClimate: (activeClimate) => set({ activeClimate }),
  liveActors: [],
  liveFrame: null,
  livePolicyFrames: [],
  liveDt: 0.1,
  setLiveSnapshot: (liveFrame, liveActors, policyFrames, dt) => {
    // Mutate in place (no set()) so useFrame consumers via getState() never trigger React re-renders.
    const state = get();
    state.liveFrame = liveFrame;
    if (liveActors !== undefined) state.liveActors = liveActors;
    if (policyFrames !== undefined) state.livePolicyFrames = policyFrames;
    if (dt !== undefined) state.liveDt = dt;
  },

  hoveredEntity: null,
  setHoveredEntity: (hoveredEntity) => set({ hoveredEntity }),
  hudAnnotations: [],
  setHudAnnotations: (hudAnnotations) => set({ hudAnnotations }),

  pendingPreset: null,
  requestScenarioPreset: (preset) =>
    set({
      pendingPreset: { ...preset, nonce: Date.now() },
    }),
  clearPendingPreset: () => set({ pendingPreset: null }),
}));
