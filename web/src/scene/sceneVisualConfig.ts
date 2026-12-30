import type { ThemeMode } from '../types/tad';
import { SCENE_PALETTES, type ScenePalette } from './themePalette';

/**
 * Independent 3D Simulation Scene Visual Configuration.
 *
 * Architecturally decoupled from the webpage UI Dark/Light ThemeMode:
 * - Toggling Portoro Dark <-> Calacatta Light UI MUST NEVER alter 3D scene
 *   background, road/asphalt materials, building facades, vehicle paint,
 *   lighting, shadows, tone-mapping exposure, WebGL <Canvas> mount state,
 *   simulation playhead, or camera pose.
 * - Only physical scenario climate profiles (time_of_day, weather, rain, fog)
 *   and scenario parameters drive 3D lighting and atmospheric conditions.
 */
export interface SimulationSceneVisualConfig {
  readonly id: 'tad-atelier-studio-v1';
  readonly renderProfile: ThemeMode;
  readonly viewportBg: string;
  readonly palette: ScenePalette;
  readonly toneMappingExposure: number;
  readonly pathProceedColor: string;
}

export const SIMULATION_SCENE_VISUAL_CONFIG: SimulationSceneVisualConfig = {
  id: 'tad-atelier-studio-v1',
  renderProfile: 'dark',
  viewportBg: SCENE_PALETTES.dark.bg,
  palette: SCENE_PALETTES.dark,
  toneMappingExposure: 1.05,
  pathProceedColor: SCENE_PALETTES.dark.pathProceed,
};

export function getSimulationSceneVisualConfig(): SimulationSceneVisualConfig {
  return SIMULATION_SCENE_VISUAL_CONFIG;
}
