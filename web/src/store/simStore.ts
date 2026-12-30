import { create } from 'zustand';
import { resolveScenarioCapabilities } from '../utils/scenarioCapabilities';
import type {
  CameraMode,
  ClimateProfile,
  CrashSeverityMode,
  EhmiOverrideMode,
  HoveredEntity,
  Locale,
  LoopMode,
  MarketPeriod,
  OpponentMode,
  OverlayFlags,
  ParkingDensityMode,
  PlaybackSpeed,
  PolicyId,
  ProjectedHudAnnotation,
  QualityMode,
  ResolvedQuality,
  RoadGeometry,
  ScenarioDeepLinkPreset,
  ScenarioMeta,
  ScenarioTrajectoryFile,
  SignalPhaseSnapshot,
  SimFrame,
  TelemetrySnapshot,
  TrajectoryActor,
  WeatherOverrideMode,
  WorkzoneScaleMode,
} from '../types/tad';

const LOCALE_STORAGE_KEY = 'tad-locale';
const QUALITY_STORAGE_KEY = 'tad-quality';
const SIDEBAR_STORAGE_KEY = 'tad-sidebar-open';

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

function readInitialSidebarOpen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === 'false') return false;
    if (saved === 'true') return true;
  } catch {
    // ignore
  }
  return true;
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
  // =========================================================================
  // 1. GLOBAL PERSISTENT PREFERENCES (Preserved across Theme & Scenario Sx→Sy)
  // =========================================================================
  locale: Locale;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;

  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;

  cameraMode: CameraMode;
  setCameraMode: (mode: CameraMode) => void;
  overlays: OverlayFlags;
  setOverlays: (overlays: OverlayFlags) => void;
  toggleOverlay: (key: keyof OverlayFlags) => void;

  qualityMode: QualityMode;
  setQualityMode: (mode: QualityMode) => void;
  cycleQualityMode: () => void;
  resolvedQuality: ResolvedQuality;
  setResolvedQuality: (q: ResolvedQuality) => void;
  liveFps: number;
  setLiveFps: (fps: number) => void;
  ecoAutoTriggered: boolean;
  setEcoAutoTriggered: (triggered: boolean) => void;

  // =========================================================================
  // 2. SCENARIO-SCOPED EPHEMERAL STATE (Atomically reset on Sx→Sy / Reset)
  //    Strictly preserved on Dark <-> Light theme toggles!
  // =========================================================================
  activeCode: string;
  setActiveCode: (code: string) => void;
  policy: PolicyId;
  setPolicy: (policy: PolicyId) => void;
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

  weatherOverride: WeatherOverrideMode;
  setWeatherOverride: (m: WeatherOverrideMode) => void;
  marketPeriod: MarketPeriod;
  setMarketPeriod: (m: MarketPeriod) => void;
  parkingDensity: ParkingDensityMode;
  setParkingDensity: (m: ParkingDensityMode) => void;
  crashSeverity: CrashSeverityMode;
  setCrashSeverity: (m: CrashSeverityMode) => void;
  opponentMode: OpponentMode;
  setOpponentMode: (m: OpponentMode) => void;
  workzoneScale: WorkzoneScaleMode;
  setWorkzoneScale: (m: WorkzoneScaleMode) => void;

  activeClimate: ClimateProfile | null;
  setActiveClimate: (climate: ClimateProfile | null) => void;
  /** Incremented ONLY on scenario switch or explicit reset (NEVER on theme toggle) */
  cameraResetNonce: number;
  bumpCameraResetNonce: () => void;

  /**
   * Atomic scenario lifecycle transition (Sx -> Sy):
   * - Resets playhead to 0, autoSlowMo to false, speed to 1
   * - Clears prior scenario overrides & special capability modes
   * - Applies new scenario's defaults (and any matching deep-link preset)
   * - Preserves global preferences (sidebarOpen, locale, qualityMode, theme)
   */
  switchScenarioAtomic: (
    scenario: ScenarioMeta | null,
    trajectory?: ScenarioTrajectoryFile | null,
    roadGeometry?: RoadGeometry | null,
    preset?: ScenarioDeepLinkPreset | null
  ) => void;

  /**
   * Atomically restores the active scenario back to its factory defaults
   * (playhead 0, default policy, default weather/sliders/capabilities, re-center camera).
   */
  resetScenarioParams: (
    scenario: ScenarioMeta | null,
    trajectory?: ScenarioTrajectoryFile | null,
    roadGeometry?: RoadGeometry | null
  ) => void;

  // Unified reactive telemetry snapshot (written at <=20Hz or immediately on pause/scrub)
  telemetrySnapshot: TelemetrySnapshot | null;
  setTelemetrySnapshot: (snap: TelemetrySnapshot | null) => void;

  // =========================================================================
  // 3. HIGH-FREQUENCY IMPERATIVE FRAME STATE (Zero React re-render mutation)
  // =========================================================================
  liveSignalPhase: SignalPhaseSnapshot | null;
  setLiveSignalPhase: (snap: SignalPhaseSnapshot | null) => void;
  hudSignalPhase: SignalPhaseSnapshot | null;
  setHudSignalPhase: (snap: SignalPhaseSnapshot | null) => void;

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
const initialSidebarOpen = readInitialSidebarOpen();

export const useSimStore = create<SimStoreState>((set, get) => ({
  // 1. Global Persistent Preferences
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

  sidebarOpen: initialSidebarOpen,
  setSidebarOpen: (sidebarOpen) => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarOpen));
    } catch {
      // ignore
    }
    set({ sidebarOpen });
  },
  toggleSidebar: () => {
    get().setSidebarOpen(!get().sidebarOpen);
  },

  cameraMode: '2.5d',
  setCameraMode: (cameraMode) => set({ cameraMode }),
  overlays: {
    obb: false,
    lanes: false,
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

  // 2. Scenario-Scoped Ephemeral State
  activeCode: 'S01',
  setActiveCode: (activeCode) => set({ activeCode }),
  policy: 'ehmi_intent',
  setPolicy: (policy) => set({ policy }),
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
  playheadSec: 0,
  setPlayheadSec: (playheadSec) => set({ playheadSec }),
  duration: 18.0,
  setDuration: (duration) => set({ duration }),

  detectRate: 0.85,
  setDetectRate: (detectRate) => set({ detectRate }),
  misreadRate: 0.08,
  setMisreadRate: (misreadRate) => set({ misreadRate }),
  ehmiOverride: 'auto',
  setEhmiOverride: (ehmiOverride) => set({ ehmiOverride }),

  weatherOverride: 'default',
  setWeatherOverride: (weatherOverride) => set({ weatherOverride }),
  marketPeriod: 'morning',
  setMarketPeriod: (marketPeriod) => set({ marketPeriod }),
  parkingDensity: 'high',
  setParkingDensity: (parkingDensity) => set({ parkingDensity }),
  crashSeverity: 'moderate',
  setCrashSeverity: (crashSeverity) => set({ crashSeverity }),
  opponentMode: 'yielding',
  setOpponentMode: (opponentMode) => set({ opponentMode }),
  workzoneScale: 'single_side',
  setWorkzoneScale: (workzoneScale) => set({ workzoneScale }),

  activeClimate: null,
  setActiveClimate: (activeClimate) => set({ activeClimate }),
  cameraResetNonce: 0,
  bumpCameraResetNonce: () => set((s) => ({ cameraResetNonce: s.cameraResetNonce + 1 })),

  switchScenarioAtomic: (scenario, trajectory, roadGeometry, preset) => {
    const caps = resolveScenarioCapabilities(scenario, trajectory, roadGeometry);
    const dp = scenario?.default_params;
    const matchPreset = preset && scenario && preset.code === scenario.code ? preset : null;

    const nextDetect =
      matchPreset?.detectRate ??
      (typeof dp?.signal_detect_rate === 'number' ? dp.signal_detect_rate : 0.85);
    const nextMisread =
      matchPreset?.misreadRate ??
      (typeof dp?.signal_misread_rate === 'number' ? dp.signal_misread_rate : 0.08);

    set((s) => ({
      activeCode: scenario?.code ?? s.activeCode,
      policy: matchPreset?.policy ?? scenario?.default_policy ?? 'ehmi_intent',
      playheadSec: 0,
      playing: matchPreset?.pauseForFrameStep ? false : true,
      speed: 1,
      autoSlowMo: matchPreset?.autoSlowMo ?? false,
      loopMode: matchPreset?.loopMode ?? 'all',
      detectRate: nextDetect,
      misreadRate: nextMisread,
      ehmiOverride: matchPreset?.ehmiOverride ?? 'auto',
      weatherOverride: matchPreset?.weatherOverride ?? 'default',
      marketPeriod: matchPreset?.marketPeriod ?? caps.defaultMarketPeriod,
      parkingDensity: matchPreset?.parkingDensity ?? caps.defaultDensityMode,
      crashSeverity: matchPreset?.crashSeverity ?? caps.defaultCrashSeverity,
      opponentMode: matchPreset?.opponentMode ?? caps.defaultOpponentMode,
      workzoneScale: matchPreset?.workzoneScale ?? caps.defaultWorkzoneScale,
      activeClimate: scenario?.climate_profile ?? null,
      hoveredEntity: null,
      cameraResetNonce: s.cameraResetNonce + 1,
      ...(matchPreset?.cameraMode ? { cameraMode: matchPreset.cameraMode } : {}),
    }));
  },

  resetScenarioParams: (scenario, trajectory, roadGeometry) => {
    get().switchScenarioAtomic(scenario, trajectory, roadGeometry, null);
  },

  telemetrySnapshot: null,
  setTelemetrySnapshot: (telemetrySnapshot) => set({ telemetrySnapshot }),

  // 3. High-Frequency Imperative Frame State (Zero React re-render mutation)
  liveSignalPhase: null,
  setLiveSignalPhase: (liveSignalPhase) => {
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

  liveActors: [],
  liveFrame: null,
  livePolicyFrames: [],
  liveDt: 0.1,
  setLiveSnapshot: (liveFrame, liveActors, policyFrames, dt) => {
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
