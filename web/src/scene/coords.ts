import * as THREE from 'three';
import type { ClimateProfile, Point2D, RoadGeometry, WeatherKind } from '../types/tad';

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
 * Single-truth sloped road elevation z(x, y) matching Python tw_road_standard.tw_hillside_z 1:1.
 * Returns continuous elevation (meters) for sloped hillside scenarios (e.g. S16 8.0% grade) and 0 elsewhere.
 */
export function getRoadElevationPhys(
  x: number,
  _y: number,
  roadGeometry?: RoadGeometry | null
): number {
  const meta = roadGeometry?.metadata;
  if (!meta) return 0;
  const bpId = String(meta.blueprint_id ?? '');
  const gradePct = Number(meta.grade_pct ?? 0);
  if (bpId === 'hillside_8pct_skew_junction' || gradePct > 0) {
    const grade = (gradePct > 0 ? gradePct : 8.0) / 100.0;
    const originX = Number(meta.slope_origin_x ?? roadGeometry?.bounds?.minX ?? -34.0);
    return Math.max(0, (x - originX) * grade);
  }
  return 0;
}

/** Convenience wrapper taking Three.js world (x, z) coordinates where x_phys = x, y_phys = -z. */
export function getRoadElevation(
  xThree: number,
  zThree: number,
  roadGeometry?: RoadGeometry | null
): number {
  return getRoadElevationPhys(xThree, -zThree, roadGeometry);
}

/** Whether a road geometry defines a continuous longitudinal slope grade (e.g. S16 8%). */
export function hasRoadSlopeGrade(roadGeometry?: RoadGeometry | null): boolean {
  const meta = roadGeometry?.metadata;
  if (!meta) return false;
  return (
    String(meta.blueprint_id ?? '') === 'hillside_8pct_skew_junction' ||
    Number(meta.grade_pct ?? 0) > 0
  );
}

/**
 * Displace every vertex Y of a Three.js BufferGeometry onto the authoritative sloped road surface.
 * Because y(x) = (x - originX) * grade is an exact affine plane, lifting vertices yields 0.000m error across all triangles.
 */
export function applySlopeElevationToGeometry(
  geom: THREE.BufferGeometry | null,
  roadGeometry?: RoadGeometry | null
): THREE.BufferGeometry | null {
  if (!geom || !hasRoadSlopeGrade(roadGeometry)) return geom;
  const pos = geom.getAttribute('position');
  if (!pos) return geom;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    pos.setY(i, vy + getRoadElevation(vx, vz, roadGeometry));
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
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
