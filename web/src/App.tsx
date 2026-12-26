import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Lenis from 'lenis';
import { TopNav } from './components/TopNav';
import { HeroSection } from './components/HeroSection';
import { ScenarioIndex } from './components/ScenarioIndex';
import { SimulationStage } from './components/SimulationStage';
import { OpenDataSection } from './components/OpenDataSection';
import { CommandPalette } from './components/CommandPalette';
import { useThemeTransition } from './hooks/useThemeTransition';
import type {
  CameraMode,
  DimensionsConfig,
  OverlayFlags,
  PolicyId,
  RoadGeometriesMap,
  SampleResultRow,
  SampleResultsFile,
  ScenariosCatalog,
} from './types/tad';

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

  // Load static benchmark datasets in parallel
  useEffect(() => {
    let active = true;

    const loadJson = async <T,>(url: string): Promise<T | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        return (await res.json()) as T;
      } catch {
        return null;
      }
    };

    Promise.all([
      loadJson<ScenariosCatalog>('/data/scenarios_40.json'),
      loadJson<RoadGeometriesMap>('/data/road_geometries.json'),
      loadJson<DimensionsConfig>('/data/dimensions.json'),
      loadJson<SampleResultsFile>('/data/sample_results.json'),
    ]).then(([cat, geom, dim, results]) => {
      if (!active) return;
      if (cat) setCatalog(cat);
      if (geom) setRoadGeometries(geom);
      if (dim) setDimensions(dim);
      if (results) setSampleResults(results);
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
    const nameMap = new Map<string, { name: string; is_official_scope: boolean }>();
    for (const sc of scenarios) {
      nameMap.set(sc.code, {
        name: sc.name,
        is_official_scope: sc.is_official_scope,
      });
    }
    return raw.map((r) => {
      const legacy = r as SampleResultRow & { scenario_code?: string };
      const code = r.code ?? legacy.scenario_code ?? 'S01';
      const meta = nameMap.get(code);
      return {
        ...r,
        code,
        name: r.name ?? meta?.name ?? code,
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

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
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
          officialCount={catalog?.official_scope_count ?? 30}
          researchCount={catalog?.research_extension_count ?? 10}
          onJumpIndex={() => scrollToSelector('#index')}
          onJumpStage={() => scrollToSelector('#stage')}
          onOpenCommandPalette={() => setCmdOpen(true)}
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
          onChangePolicy={setPolicy}
          onChangeCameraMode={setCameraMode}
          onToggleOverlay={handleToggleOverlay}
          onSelectScenario={handleSelectScenarioInStage}
          onOpenCommandPalette={() => setCmdOpen(true)}
        />

        <OpenDataSection
          runs={normalizedRuns}
          disclaimer={catalog?.disclaimer}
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
          setCameraMode((m) => (m === '2.5d' ? '2d' : '2.5d'))
        }
        onToggleOverlay={handleToggleOverlay}
        onJumpIndex={() => scrollToSelector('#index')}
        onJumpOpenData={() => scrollToSelector('#open-data')}
      />
    </div>
  );
}

export default App;
