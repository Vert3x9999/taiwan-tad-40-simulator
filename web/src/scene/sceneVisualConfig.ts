import type { ThemeMode } from '../types/tad';
import { SCENE_PALETTES, type ScenePalette } from './themePalette';

/**
 * Independent 3D Simulation Environment Visual Configuration (`simulationEnvironment`).
 *
 * Strictly decoupled from webpage `uiTheme` ('dark' | 'light'):
 * - Toggling `uiTheme` updates ONLY webpage chrome (header, control rail, playback console,
 *   editorial typography, modals) and MUST NEVER alter 3D scene background, road/asphalt
 *   materials, building facades, vehicle appearance, lighting, shadows, tone-mapping exposure,
 *   WebGL <Canvas> mount state, simulation playhead, or camera pose.
 * - Real physical climate profiles (time_of_day, weather, rain, fog) remain fully reactive
 *   inside the simulation environment.
 */
export interface SimulationEnvironmentConfig {
  readonly id: 'tad-simulation-env-v1';
  readonly renderProfile: ThemeMode;
  readonly viewportBg: string;
  readonly palette: ScenePalette;
  readonly toneMappingExposure: number;
  readonly pathProceedColor: string;
}

export const SIMULATION_ENVIRONMENT_CONFIG: SimulationEnvironmentConfig = {
  id: 'tad-simulation-env-v1',
  renderProfile: 'dark',
  viewportBg: SCENE_PALETTES.dark.bg,
  palette: SCENE_PALETTES.dark,
  toneMappingExposure: 1.05,
  pathProceedColor: SCENE_PALETTES.dark.pathProceed,
};

/** Backwards-compatible alias */
export type SimulationSceneVisualConfig = SimulationEnvironmentConfig;
export const SIMULATION_SCENE_VISUAL_CONFIG = SIMULATION_ENVIRONMENT_CONFIG;

export function getSimulationEnvironmentConfig(): SimulationEnvironmentConfig {
  return SIMULATION_ENVIRONMENT_CONFIG;
}
