import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import Lenis from 'lenis';
import { TopNav } from './components/TopNav';
import { HeroSection } from './components/HeroSection';
import { ScenarioIndex } from './components/ScenarioIndex';
import { SimulationStage } from './components/SimulationStage';
import { OpenDataSection } from './components/OpenDataSection';
import { CommandPalette } from './components/CommandPalette';
import { TadAiWidget } from './components/TadAiWidget';
import type { AiUiActionType } from './data/siteKnowledgeBase';
import { useThemeTransition } from './hooks/useThemeTransition';
import { useSimStore } from './store/simStore';
import type {
  CameraMode,
  DimensionsConfig,
  OverlayFlags,
  PolicyId,
  RoadGeometriesMap,
  SampleResultRow,
  SampleResultsFile,
  ScenarioDeepLinkPreset,
  ScenariosCatalog,
} from './types/tad';

const DATA_BASE = `${import.meta.env.BASE_URL}data/`;

export function App() {
  const { theme, toggleTheme } = useThemeTransition();

  const [catalog, setCatalog] = useState<ScenariosCatalog | null>(null);
  const [roadGeometries, setRoadGeometries] = useState<RoadGeometriesMap>({});
  const [dimensions, setDimensions] = useState<DimensionsConfig | null>(null);
  const [sampleResults, setSampleResults] = useState<SampleResultsFile | null>(null);

  const [activeCode, setActiveCode] = useState<string>('S31');
  const [policy, setPolicy] = useState<PolicyId>('ehmi_intent');
  const [cameraMode, setCameraMode] = useState<CameraMode>('2.5d');
  const [overlays, setOverlays] = useState<OverlayFlags>({
    obb: false,
    lanes: true,
    occlusion: true,
    meters: true,
  });
  const [cmdOpen, setCmdOpen] = useState(false);

  const lenisRef = useRef<Lenis | null>(null);

  // Keep shared simStore in sync for 3D / HUD consumers
  useEffect(() => {
    useSimStore.getState().setActiveCode(activeCode);
  }, [activeCode]);

  useEffect(() => {
    useSimStore.getState().setPolicy(policy);
  }, [policy]);

  useEffect(() => {
    useSimStore.getState().setCameraMode(cameraMode);
  }, [cameraMode]);

  useEffect(() => {
    useSimStore.getState().setOverlays(overlays);
  }, [overlays]);

  // Initialize Lenis smooth scroll cleanly
  useEffect(() => {
    const lenis = new Lenis({
      lerp: 0.1,
      smoothWheel: true,
    });
    lenisRef.current = lenis;

    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    };
    rafId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Fast first paint: fetch lightweight scenarios_index.json first (fallback to scenarios_40.json),
  // and load secondary datasets independently without blocking first paint.
  useEffect(() => {
    let active = true;

    const loadJson = async <T,>(path: string): Promise<T | null> => {
      try {
        const res = await fetch(`${DATA_BASE}${path}`);
        if (!res.ok) return null;
        return (await res.json()) as T;
      } catch {
        return null;
      }
    };

    const loadCatalog = async () => {
      const idx = await loadJson<ScenariosCatalog>('scenarios_index.json');
      if (!active) return;
      if (idx && Array.isArray(idx.scenarios) && idx.scenarios.length > 0) {
        setCatalog(idx);
        return;
      }
      const full = await loadJson<ScenariosCatalog>('scenarios_40.json');
      if (active && full) {
        setCatalog(full);
      }
    };

    void loadCatalog();

    void loadJson<RoadGeometriesMap>('road_geometries.json').then((geom) => {
      if (active && geom) setRoadGeometries(geom);
    });

    void loadJson<DimensionsConfig>('dimensions.json').then((dim) => {
      if (active && dim) setDimensions(dim);
    });

    void loadJson<SampleResultsFile>('sample_results.json').then((results) => {
      if (active && results) setSampleResults(results);
    });

    return () => {
      active = false;
    };
  }, []);

  const scrollToSelector = useCallback((selector: string | number) => {
    const lenis = lenisRef.current;
    if (typeof selector === 'number') {
      if (lenis) {
        lenis.scrollTo(selector, { duration: 0.9 });
      } else {
        window.scrollTo({ top: selector, behavior: 'smooth' });
      }
      return;
    }
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return;
    if (lenis) {
      lenis.scrollTo(el, { offset: -56, duration: 0.9 });
    } else {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const scenarios = useMemo(() => catalog?.scenarios ?? [], [catalog]);

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.code === activeCode) ?? scenarios[0] ?? null,
    [scenarios, activeCode]
  );

  const activeRoadGeometry = useMemo(
    () => (activeScenario ? roadGeometries[activeScenario.code] ?? null : null),
    [activeScenario, roadGeometries]
  );

  const normalizedRuns = useMemo<SampleResultRow[]>(() => {
    const raw = sampleResults?.runs ?? [];
    const metaMap = new Map<
      string,
      { name: string; name_en?: string; is_official_scope: boolean }
    >();
    for (const sc of scenarios) {
      metaMap.set(sc.code, {
        name: sc.name,
        name_en: sc.name_en,
        is_official_scope: sc.is_official_scope,
      });
    }
    return raw.map((r) => {
      const legacy = r as SampleResultRow & { scenario_code?: string };
      const code = r.code ?? legacy.scenario_code ?? 'S01';
      const meta = metaMap.get(code);
      return {
        ...r,
        code,
        name: r.name ?? meta?.name ?? code,
        name_en: r.name_en ?? meta?.name_en,
        is_official_scope:
          typeof r.is_official_scope === 'boolean'
            ? r.is_official_scope
            : meta?.is_official_scope ?? true,
        overlap_count: typeof r.overlap_count === 'number' ? r.overlap_count : 0,
        off_road_count: typeof r.off_road_count === 'number' ? r.off_road_count : 0,
      };
    });
  }, [sampleResults, scenarios]);

  const handleSelectScenario = useCallback(
    (code: string) => {
      setActiveCode(code);
      scrollToSelector('#stage');
    },
    [scrollToSelector]
  );

  const handleSelectScenarioInStage = useCallback((code: string) => {
    setActiveCode(code);
  }, []);

  const handleInspectRun = useCallback(
    (code: string, nextPolicy: PolicyId) => {
      setActiveCode(code);
      setPolicy(nextPolicy);
      scrollToSelector('#stage');
    },
    [scrollToSelector]
  );

  const handleToggleOverlay = useCallback((key: keyof OverlayFlags) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleApplyAiPreset = useCallback(
    (preset: ScenarioDeepLinkPreset) => {
      const store = useSimStore.getState();
      store.requestScenarioPreset(preset);
      setActiveCode(preset.code);
      if (preset.policy) {
        setPolicy(preset.policy);
      }
      if (preset.cameraMode) {
        setCameraMode(preset.cameraMode);
      }
      if (
        preset.obb !== undefined ||
        preset.lanes !== undefined ||
        preset.occlusion !== undefined ||
        preset.meters !== undefined
      ) {
        setOverlays((prev) => ({
          ...prev,
          ...(preset.obb !== undefined ? { obb: preset.obb } : {}),
          ...(preset.lanes !== undefined ? { lanes: preset.lanes } : {}),
          ...(preset.occlusion !== undefined ? { occlusion: preset.occlusion } : {}),
          ...(preset.meters !== undefined ? { meters: preset.meters } : {}),
        }));
      }
      if (preset.autoSlowMo !== undefined) {
        store.setAutoSlowMo(preset.autoSlowMo);
      }
      if (preset.loopMode) {
        store.setLoopMode(preset.loopMode);
      }
      scrollToSelector('#stage');
    },
    [scrollToSelector]
  );

  const handleExecuteAiUiAction = useCallback(
    (action: AiUiActionType) => {
      switch (action) {
        case 'camera_2d':
          setCameraMode('2d');
          scrollToSelector('#stage');
          break;
        case 'camera_25d':
          setCameraMode('2.5d');
          scrollToSelector('#stage');
          break;
        case 'camera_fsd':
          setCameraMode('fsd');
          scrollToSelector('#stage');
          break;
        case 'enable_slowmo':
          useSimStore.getState().setAutoSlowMo(true);
          scrollToSelector('#stage');
          break;
        case 'toggle_light':
          if (theme !== 'light') toggleTheme();
          break;
        case 'toggle_dark':
          if (theme !== 'dark') toggleTheme();
          break;
        case 'open_cmdk':
          setCmdOpen(true);
          break;
        case 'toggle_obb':
          setOverlays((prev) => ({ ...prev, obb: !prev.obb }));
          scrollToSelector('#stage');
          break;
        case 'scroll_opendata':
          scrollToSelector('#open-data');
          break;
      }
    },
    [scrollToSelector, theme, toggleTheme]
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen w-full max-w-[100vw] overflow-x-hidden bg-[var(--bg)] text-[var(--text)]">
      <TopNav
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenCommandPalette={() => setCmdOpen(true)}
        onScrollTop={() => scrollToSelector(0)}
        onJumpOpenData={() => scrollToSelector('#open-data')}
      />

      <main>
        <HeroSection
          theme={theme}
          totalScenarios={catalog?.total_scenarios ?? 40}
          scenarios={scenarios}
          roadGeometries={roadGeometries}
          onJumpIndex={() => scrollToSelector('#index')}
          onJumpStage={() => scrollToSelector('#stage')}
          onSelectScenario={handleSelectScenario}
        />

        <ScenarioIndex
          theme={theme}
          scenarios={scenarios}
          roadGeometries={roadGeometries}
          activeCode={activeCode}
          onSelectScenario={handleSelectScenario}
        />

        <SimulationStage
          theme={theme}
          scenario={activeScenario}
          scenarios={scenarios}
          roadGeometry={activeRoadGeometry}
          dimensions={dimensions}
          policy={policy}
          cameraMode={cameraMode}
          overlays={overlays}
          commandPaletteOpen={cmdOpen}
          onChangePolicy={setPolicy}
          onChangeCameraMode={setCameraMode}
          onToggleOverlay={handleToggleOverlay}
          onSelectScenario={handleSelectScenarioInStage}
          onOpenCommandPalette={() => setCmdOpen(true)}
        />

        <OpenDataSection
          runs={normalizedRuns}
          disclaimer={catalog?.disclaimer ?? sampleResults?.disclaimer}
          disclaimerEn={catalog?.disclaimer_en ?? sampleResults?.disclaimer_en}
          onInspectRun={handleInspectRun}
        />
      </main>

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        scenarios={scenarios}
        activeCode={activeCode}
        theme={theme}
        cameraMode={cameraMode}
        overlays={overlays}
        onSelectScenario={handleSelectScenario}
        onToggleTheme={() => toggleTheme()}
        onToggleCameraMode={() =>
          setCameraMode((m) => (m === '2.5d' ? 'fsd' : m === 'fsd' ? '2d' : '2.5d'))
        }
        onToggleOverlay={handleToggleOverlay}
        onJumpIndex={() => scrollToSelector('#index')}
        onJumpOpenData={() => scrollToSelector('#open-data')}
      />

      <TadAiWidget
        scenarios={scenarios}
        activeCode={activeCode}
        onApplyPreset={handleApplyAiPreset}
        onExecuteUiAction={handleExecuteAiUiAction}
        onScrollToSection={(selector) => scrollToSelector(selector)}
      />
      </div>
    </MotionConfig>
  );
}

export default App;
