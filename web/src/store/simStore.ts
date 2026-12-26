import { create } from 'zustand';
import type {
  CameraMode,
  ClimateProfile,
  EhmiOverrideMode,
  HoveredEntity,
  Locale,
  OverlayFlags,
  PolicyId,
  ProjectedHudAnnotation,
  SimFrame,
  TrajectoryActor,
} from '../types/tad';

const LOCALE_STORAGE_KEY = 'tad-locale';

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

  // Playback & signal controls
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  speed: 0.5 | 1 | 2;
  setSpeed: (speed: 0.5 | 1 | 2) => void;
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

  // Active climate & imperative high-frequency frame data
  // (read via useSimStore.getState() inside useFrame => zero React re-renders)
  activeClimate: ClimateProfile | null;
  setActiveClimate: (climate: ClimateProfile | null) => void;
  liveActors: TrajectoryActor[];
  liveFrame: SimFrame | null;
  setLiveSnapshot: (frame: SimFrame | null, actors?: TrajectoryActor[]) => void;

  // Hover & Safe-Area projected HUD annotations
  hoveredEntity: HoveredEntity | null;
  setHoveredEntity: (entity: HoveredEntity | null) => void;
  hudAnnotations: ProjectedHudAnnotation[];
  setHudAnnotations: (items: ProjectedHudAnnotation[]) => void;
}

const initialLocale = readInitialLocale();
applyLocaleDom(initialLocale);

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

  playing: true,
  setPlaying: (playing) => set({ playing }),
  speed: 1,
  setSpeed: (speed) => set({ speed }),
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

  activeClimate: null,
  setActiveClimate: (activeClimate) => set({ activeClimate }),
  liveActors: [],
  liveFrame: null,
  setLiveSnapshot: (liveFrame, liveActors) => {
    // Mutate in place (no set()) so useFrame consumers via getState() never trigger React re-renders.
    const state = get();
    state.liveFrame = liveFrame;
    if (liveActors !== undefined) {
      state.liveActors = liveActors;
    }
  },

  hoveredEntity: null,
  setHoveredEntity: (hoveredEntity) => set({ hoveredEntity }),
  hudAnnotations: [],
  setHudAnnotations: (hudAnnotations) => set({ hudAnnotations }),
}));
