import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import Lenis from 'lenis';
import { TopNav, type NavSectionId } from './components/TopNav';
import { HeroSection } from './components/HeroSection';
import { AboutPlatformSection } from './components/AboutPlatformSection';
import { SimulationShowcaseSection } from './components/SimulationShowcaseSection';
import { FeaturedScenariosSection } from './components/FeaturedScenariosSection';
import { TrafficIntelligenceSection } from './components/TrafficIntelligenceSection';
import { CommunitySection } from './components/CommunitySection';
import { HowItWorksSection } from './components/HowItWorksSection';
import { SimulationStage } from './components/SimulationStage';
import { OpenDataSection } from './components/OpenDataSection';
import { FooterSection } from './components/FooterSection';
import { CommandPalette } from './components/CommandPalette';
import { TadAiWidget } from './components/TadAiWidget';
import type { AiUiActionType } from './data/siteKnowledgeBase';
import { useThemeTransition } from './hooks/useThemeTransition';
import { useSimStore } from './store/simStore';
import {
  resolveScenarioRouteFromLocation,
  syncBrowserUrlForView,
} from './utils/scenarioUrl';
import type {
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

type ViewMode = 'editorial' | 'simulator';

export function App() {
  const { theme, toggleTheme } = useThemeTransition();

  const initialRoute = useMemo(() => resolveScenarioRouteFromLocation(), []);

  const [catalog, setCatalog] = useState<ScenariosCatalog | null>(null);
  const [roadGeometries, setRoadGeometries] = useState<RoadGeometriesMap>({});
  const [dimensions, setDimensions] = useState<DimensionsConfig | null>(null);
  const [sampleResults, setSampleResults] = useState<SampleResultsFile | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>(initialRoute.viewMode);
  const [activeSection, setActiveSection] = useState<NavSectionId>('hero');
  const [allScenariosOpen, setAllScenariosOpen] = useState(false);
  const [openDataVisible, setOpenDataVisible] = useState(false);

  const [activeCode, setActiveCode] = useState<string>(initialRoute.code);
  const [invalidScenarioCode, setInvalidScenarioCode] = useState<string | null>(
    initialRoute.invalidRequestedCode
  );
  const policy = useSimStore((s) => s.policy);
  const setPolicy = useSimStore((s) => s.setPolicy);
  const cameraMode = useSimStore((s) => s.cameraMode);
  const setCameraMode = useSimStore((s) => s.setCameraMode);
  const overlays = useSimStore((s) => s.overlays);
  const setOverlays = useSimStore((s) => s.setOverlays);
  const sidebarOpen = useSimStore((s) => s.sidebarOpen);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [queuedAiPrompt, setQueuedAiPrompt] = useState<{ id: number; text: string } | null>(null);

  const lenisRef = useRef<Lenis | null>(null);

  // Keep shared simStore activeCode & browser URL (/?scenario=SXX) in sync
  useEffect(() => {
    useSimStore.getState().setActiveCode(activeCode);
  }, [activeCode]);

  useEffect(() => {
    syncBrowserUrlForView(viewMode, activeCode, 'replace');
  }, [viewMode, activeCode]);

  // Support browser Back / Forward across /?scenario=SXX and /
  useEffect(() => {
    const onPopState = () => {
      const resolved = resolveScenarioRouteFromLocation();
      setViewMode(resolved.viewMode);
      setActiveCode(resolved.code);
      setInvalidScenarioCode(resolved.invalidRequestedCode);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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

  // Track active editorial section for sticky TopNav highlight
  useEffect(() => {
    if (viewMode !== 'editorial') return;
    const ids: NavSectionId[] = [
      'hero',
      'about',
      'simulation',
      'scenarios',
      'how-it-works',
      'intelligence',
      'community',
    ];
    const onScroll = () => {
      const scrollY = window.scrollY + 140;
      let current: NavSectionId = 'hero';
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= scrollY) {
          current = id;
        }
      }
      setActiveSection(current);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [viewMode]);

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
        lenis.scrollTo(selector, { duration: 0.7 });
      } else {
        window.scrollTo({ top: selector, behavior: 'smooth' });
      }
      return;
    }
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return;
    if (lenis) {
      lenis.scrollTo(el, { offset: -60, duration: 0.75 });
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

  const handleNavigateSection = useCallback(
    (section: NavSectionId) => {
      setActiveSection(section);
      if (viewMode !== 'editorial') {
        setViewMode('editorial');
        window.setTimeout(() => {
          scrollToSelector(section === 'hero' ? 0 : `#${section}`);
        }, 80);
      } else {
        scrollToSelector(section === 'hero' ? 0 : `#${section}`);
      }
    },
    [viewMode, scrollToSelector]
  );

  const handleEnterSimulator = useCallback(() => {
    setViewMode('simulator');
    window.setTimeout(() => scrollToSelector(0), 40);
  }, [scrollToSelector]);

  const handleSelectScenario = useCallback(
    (code: string) => {
      setInvalidScenarioCode(null);
      setActiveCode(code);
      setViewMode('simulator');
      syncBrowserUrlForView('simulator', code, 'push');
      window.setTimeout(() => scrollToSelector(0), 50);
    },
    [scrollToSelector]
  );

  const handleSelectScenarioInStage = useCallback((code: string) => {
    setInvalidScenarioCode(null);
    setActiveCode(code);
    syncBrowserUrlForView('simulator', code, 'replace');
  }, []);

  const handleInspectRun = useCallback(
    (code: string, nextPolicy: PolicyId) => {
      setActiveCode(code);
      setPolicy(nextPolicy);
      setViewMode('simulator');
      window.setTimeout(() => scrollToSelector(0), 50);
    },
    [scrollToSelector]
  );

  const handleJumpOpenData = useCallback(() => {
    setOpenDataVisible(true);
    if (viewMode !== 'editorial') {
      setViewMode('editorial');
    }
    window.setTimeout(() => scrollToSelector('#open-data'), 120);
  }, [viewMode, scrollToSelector]);

  const handleJumpFullIndex = useCallback(() => {
    setAllScenariosOpen(true);
    if (viewMode !== 'editorial') {
      setViewMode('editorial');
      window.setTimeout(() => scrollToSelector('#scenarios'), 100);
    } else {
      window.setTimeout(() => scrollToSelector('#index'), 100);
    }
  }, [viewMode, scrollToSelector]);

  const handleToggleOverlay = useCallback((key: keyof OverlayFlags) => {
    useSimStore.getState().toggleOverlay(key);
  }, []);

  const handleAskAiExternal = useCallback((prompt: string) => {
    setQueuedAiPrompt({ id: Date.now(), text: prompt });
  }, []);

  const handleConsumeExternalPrompt = useCallback(() => {
    setQueuedAiPrompt(null);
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
        const cur = store.overlays;
        setOverlays({
          ...cur,
          ...(preset.obb !== undefined ? { obb: preset.obb } : {}),
          ...(preset.lanes !== undefined ? { lanes: preset.lanes } : {}),
          ...(preset.occlusion !== undefined ? { occlusion: preset.occlusion } : {}),
          ...(preset.meters !== undefined ? { meters: preset.meters } : {}),
        });
      }
      if (preset.autoSlowMo !== undefined) {
        store.setAutoSlowMo(preset.autoSlowMo);
      }
      if (preset.loopMode) {
        store.setLoopMode(preset.loopMode);
      }
      setViewMode('simulator');
      window.setTimeout(() => scrollToSelector(0), 60);
    },
    [scrollToSelector]
  );

  const handleExecuteAiUiAction = useCallback(
    (action: AiUiActionType) => {
      switch (action) {
        case 'camera_2d':
          setCameraMode('2d');
          setViewMode('simulator');
          window.setTimeout(() => scrollToSelector(0), 50);
          break;
        case 'camera_25d':
          setCameraMode('2.5d');
          setViewMode('simulator');
          window.setTimeout(() => scrollToSelector(0), 50);
          break;
        case 'camera_fsd':
          setCameraMode('fsd');
          setViewMode('simulator');
          window.setTimeout(() => scrollToSelector(0), 50);
          break;
        case 'enable_slowmo':
          useSimStore.getState().setAutoSlowMo(true);
          setViewMode('simulator');
          window.setTimeout(() => scrollToSelector(0), 50);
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
          useSimStore.getState().toggleOverlay('obb');
          setViewMode('simulator');
          window.setTimeout(() => scrollToSelector(0), 50);
          break;
        case 'scroll_opendata':
          handleJumpOpenData();
          break;
      }
    },
    [scrollToSelector, theme, toggleTheme, handleJumpOpenData]
  );

  const handleAiScrollToSection = useCallback(
    (selector: string) => {
      if (selector === '#open-data') {
        handleJumpOpenData();
      } else if (selector === '#stage') {
        handleEnterSimulator();
      } else if (selector === '#index' || selector === '#scenarios') {
        handleJumpFullIndex();
      } else {
        setViewMode('editorial');
        window.setTimeout(() => scrollToSelector(selector), 80);
      }
    },
    [handleJumpOpenData, handleEnterSimulator, handleJumpFullIndex, scrollToSelector]
  );

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-view-mode={viewMode}
        className="min-h-screen w-full max-w-[100vw] overflow-x-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      >
        {viewMode === 'editorial' && (
          <TopNav
            theme={theme}
            viewMode={viewMode}
            activeSection={activeSection}
            onNavigateSection={handleNavigateSection}
            onEnterSimulator={handleEnterSimulator}
            onToggleTheme={toggleTheme}
            onOpenCommandPalette={() => setCmdOpen(true)}
          />
        )}

        <main>
          {viewMode === 'editorial' ? (
            <>
              <HeroSection
                theme={theme}
                totalScenarios={catalog?.total_scenarios ?? 40}
                scenarios={scenarios}
                roadGeometries={roadGeometries}
                onJumpAbout={() => handleNavigateSection('about')}
                onStartSimulator={handleEnterSimulator}
                onSelectScenario={handleSelectScenario}
              />

              <AboutPlatformSection theme={theme} />

              <SimulationShowcaseSection
                onSelectScenario={handleSelectScenario}
                onStartSimulator={handleEnterSimulator}
              />

              <FeaturedScenariosSection
                theme={theme}
                scenarios={scenarios}
                roadGeometries={roadGeometries}
                activeCode={activeCode}
                allScenariosOpen={allScenariosOpen}
                onToggleAllScenarios={() => setAllScenariosOpen((prev) => !prev)}
                onSelectScenario={handleSelectScenario}
                onOpenCommandPalette={() => setCmdOpen(true)}
              />

              <HowItWorksSection
                onStartSimulator={handleEnterSimulator}
                onOpenDataToggle={handleJumpOpenData}
              />

              <TrafficIntelligenceSection
                onAskAi={handleAskAiExternal}
                onSelectScenario={handleSelectScenario}
                onJumpOpenData={handleJumpOpenData}
              />

              <CommunitySection
                onAskAi={handleAskAiExternal}
                onEnterSimulator={handleEnterSimulator}
              />
            </>
          ) : (
            <div data-testid="simulator-workspace-view">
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
                onBackHome={() => handleNavigateSection('hero')}
                onToggleTheme={toggleTheme}
                onAskAi={handleAskAiExternal}
                invalidRequestedCode={invalidScenarioCode}
                onDismissInvalidCode={() => setInvalidScenarioCode(null)}
              />
            </div>
          )}

          {/* On-Demand Open Benchmark Data & Sim-to-Real Reconciliation */}
          <AnimatePresence initial={false}>
            {viewMode === 'editorial' && openDataVisible && (
              <motion.div
                key="open-data-drawer"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              >
                <OpenDataSection
                  runs={normalizedRuns}
                  disclaimer={catalog?.disclaimer ?? sampleResults?.disclaimer}
                  disclaimerEn={catalog?.disclaimer_en ?? sampleResults?.disclaimer_en}
                  onInspectRun={handleInspectRun}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {viewMode === 'editorial' && (
          <FooterSection
            theme={theme}
            onNavigateSection={handleNavigateSection}
            onEnterSimulator={handleEnterSimulator}
            onJumpOpenData={handleJumpOpenData}
          />
        )}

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
          onToggleCameraMode={() => {
            const cur = useSimStore.getState().cameraMode;
            setCameraMode(cur === '2.5d' ? 'fsd' : cur === 'fsd' ? '2d' : '2.5d');
          }}
          onToggleOverlay={handleToggleOverlay}
          onJumpIndex={handleJumpFullIndex}
          onJumpOpenData={handleJumpOpenData}
        />

        <TadAiWidget
          scenarios={scenarios}
          activeCode={activeCode}
          simulatorDock={
            viewMode === 'simulator'
              ? sidebarOpen
                ? 'rail-open'
                : 'rail-closed'
              : 'none'
          }
          onApplyPreset={handleApplyAiPreset}
          onExecuteUiAction={handleExecuteAiUiAction}
          onScrollToSection={handleAiScrollToSection}
          externalPrompt={queuedAiPrompt}
          onConsumeExternalPrompt={handleConsumeExternalPrompt}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
