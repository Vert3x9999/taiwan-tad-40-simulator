import type { ClimateProfile, Point2D, WeatherKind } from '../types/tad';

/**
 * Half-angle of the forward occlusion sensor FOV (±70° around EGO heading).
 */
export const OCCLUSION_HALF_FOV_RAD = (70 * Math.PI) / 180;

/**
 * Maximum occlusion raycast range (meters) by Taiwan weather condition.
 * Single source of truth shared between TS scene and Python trajectory pipeline.
 */
export const WEATHER_MAX_RANGE_M: Record<WeatherKind, number> = {
  clear_dry: 26,
  humid_haze: 22,
  light_rain: 20,
  windy_gust: 19,
  heavy_downpour: 16,
  dense_fog: 12,
};

/**
 * Single authoritative coordinate transform from 2D metric physics (x East, y North)
 * to Three.js right-handed Y-up coordinates (x East, y Elevation, z South = -y).
 */
export function physToThree(
  x: number,
  y: number,
  elevation = 0
): [number, number, number] {
  return [x, elevation, -y];
}

/**
 * Compute EGO front bumper center in 2D physics coordinates (meters).
 * Physics heading = 0 faces +x (East), positive CCW.
 */
export function computeEgoFrontBumper(
  x: number,
  y: number,
  heading: number,
  egoLength: number
): Point2D {
  const halfLen = egoLength * 0.5;
  return [x + Math.cos(heading) * halfLen, y + Math.sin(heading) * halfLen];
}

/**
 * Maximum occlusion raycast radius (meters) for a given WeatherKind.
 */
export function getWeatherMaxRange(weather: WeatherKind): number {
  return WEATHER_MAX_RANGE_M[weather] ?? WEATHER_MAX_RANGE_M.clear_dry;
}

/**
 * Effective occlusion raycast radius for a ClimateProfile:
 * uses weather table cap, and also respects climate.visibility_m if tighter.
 */
export function getEffectiveOcclusionRange(
  climate?: ClimateProfile | null
): number {
  if (!climate) return WEATHER_MAX_RANGE_M.clear_dry;
  const weatherCap = getWeatherMaxRange(climate.weather);
  if (
    typeof climate.visibility_m === 'number' &&
    Number.isFinite(climate.visibility_m) &&
    climate.visibility_m > 0
  ) {
    return Math.min(weatherCap, climate.visibility_m);
  }
  return weatherCap;
}

/**
 * Wrap angle in radians to (-PI, PI].
 */
export function normalizeAngleRad(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}
