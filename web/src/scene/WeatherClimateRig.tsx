import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import type {
  ClimateProfile,
  RoadBounds,
  RoadGeometry,
  ScenarioMeta,
  ThemeMode,
  TimeOfDay,
  WeatherKind,
} from '../types/tad';
import { physToThree } from './coords';
import type { ScenePalette } from './themePalette';
import { useSimStore } from '../store/simStore';
import { isSoftwareWebGLRenderer } from '../utils/device';

export interface RoadWeatherSurface {
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  wetBlend: number;
  hasPuddles: boolean;
}

const DEFAULT_CLIMATE: ClimateProfile = {
  time_of_day: 'noon_harsh',
  weather: 'clear_dry',
  friction_mu: 0.85,
  misread_delta: 0.0,
  visibility_m: 26,
  rain_intensity: 0.0,
  fog_density: 0.0,
  wind_mps: 2.0,
};

/**
 * Resolve an active ClimateProfile from explicit override, scenario.climate_profile,
 * or graceful inference from scenario title/template/weather_tint when not yet populated.
 */
export function resolveClimateProfile(
  scenario?: ScenarioMeta | null,
  climateOverride?: ClimateProfile | null
): ClimateProfile {
  if (climateOverride) return climateOverride;
  if (scenario?.climate_profile) return scenario.climate_profile;
  if (!scenario) return DEFAULT_CLIMATE;

  const text = `${scenario.code} ${scenario.name} ${scenario.name_en ?? ''} ${scenario.weather_tint ?? ''} ${scenario.template_id ?? ''}`.toLowerCase();

  let time_of_day: TimeOfDay = 'noon_harsh';
  if (text.includes('tunnel') || text.includes('隧道')) {
    time_of_day = 'tunnel_transition';
  } else if (text.includes('glare') || text.includes('眩光')) {
    time_of_day = 'night_glare';
  } else if (text.includes('night') || text.includes('夜') || text.includes('昏暗')) {
    time_of_day = 'night_urban';
  } else if (text.includes('dusk') || text.includes('黃昏') || text.includes('下班')) {
    time_of_day = 'dusk_rush';
  } else if (text.includes('dawn') || text.includes('清晨') || text.includes('逆光')) {
    time_of_day = 'dawn_low_sun';
  }

  let weather: WeatherKind = 'clear_dry';
  let rain_intensity = 0;
  let fog_density = 0;
  let wind_mps = 2.0;
  let visibility_m = 26;

  if (text.includes('fog') || text.includes('濃霧') || text.includes('起霧')) {
    weather = 'dense_fog';
    fog_density = 0.028;
    visibility_m = 12;
  } else if (text.includes('downpour') || text.includes('暴雨') || text.includes('豪雨') || text.includes('大雨')) {
    weather = 'heavy_downpour';
    rain_intensity = 1.0;
    fog_density = 0.01;
    wind_mps = 8.5;
    visibility_m = 16;
  } else if (text.includes('rain') || text.includes('雨')) {
    weather = 'light_rain';
    rain_intensity = 0.45;
    fog_density = 0.005;
    wind_mps = 4.5;
    visibility_m = 20;
  } else if (text.includes('wind') || text.includes('強風') || text.includes('側風')) {
    weather = 'windy_gust';
    rain_intensity = 0.35;
    wind_mps = 14.0;
    visibility_m = 19;
  } else if (text.includes('haze') || text.includes('悶濕') || text.includes('薄霧')) {
    weather = 'humid_haze';
    fog_density = 0.008;
    visibility_m = 22;
  }

  return {
    time_of_day,
    weather,
    friction_mu: weather === 'heavy_downpour' ? 0.48 : weather === 'light_rain' ? 0.64 : 0.85,
    misread_delta: weather === 'dense_fog' || weather === 'heavy_downpour' ? 0.08 : 0.02,
    visibility_m,
    rain_intensity,
    fog_density,
    wind_mps,
  };
}

export function getRoadWeatherSurface(
  weather: WeatherKind,
  _theme: ThemeMode
): RoadWeatherSurface {
  switch (weather) {
    case 'heavy_downpour':
      return {
        roughness: 0.16,
        metalness: 0.14,
        clearcoat: 0.6,
        clearcoatRoughness: 0.12,
        wetBlend: 0.92,
        hasPuddles: true,
      };
    case 'light_rain':
      return {
        roughness: 0.42,
        metalness: 0.08,
        clearcoat: 0.28,
        clearcoatRoughness: 0.26,
        wetBlend: 0.5,
        hasPuddles: false,
      };
    case 'windy_gust':
      return {
        roughness: 0.5,
        metalness: 0.06,
        clearcoat: 0.18,
        clearcoatRoughness: 0.3,
        wetBlend: 0.32,
        hasPuddles: false,
      };
    case 'dense_fog':
      return {
        roughness: 0.62,
        metalness: 0.04,
        clearcoat: 0.12,
        clearcoatRoughness: 0.38,
        wetBlend: 0.25,
        hasPuddles: false,
      };
    case 'humid_haze':
      return {
        roughness: 0.78,
        metalness: 0.03,
        clearcoat: 0.04,
        clearcoatRoughness: 0.48,
        wetBlend: 0.1,
        hasPuddles: false,
      };
    case 'clear_dry':
    default:
      return {
        roughness: 0.86,
        metalness: 0.02,
        clearcoat: 0.0,
        clearcoatRoughness: 0.5,
        wetBlend: 0.0,
        hasPuddles: false,
      };
  }
}

export function isHeadlightsOn(timeOfDay: TimeOfDay, weather: WeatherKind): boolean {
  return (
    timeOfDay === 'dusk_rush' ||
    timeOfDay === 'night_urban' ||
    timeOfDay === 'night_glare' ||
    timeOfDay === 'tunnel_transition' ||
    weather === 'heavy_downpour' ||
    weather === 'dense_fog'
  );
}

interface LightingPreset {
  sunOffset: [number, number, number];
  sunColor: string;
  sunIntensityMult: number;
  ambientColor: string;
  ambientMult: number;
  hemiSky: string;
  hemiGround: string;
  hemiMult: number;
  fillColor: string;
  fillMult: number;
  bgTint: string;
  bgTintWeight: number;
  lightformerTop: string;
  lightformerKey: string;
  lightformerRim: string;
  lightformerIntensity: number;
  exposure: number;
}

function getLightingPreset(timeOfDay: TimeOfDay, weather: WeatherKind, theme: ThemeMode): LightingPreset {
  const isDark = theme === 'dark';

  const base: Record<TimeOfDay, LightingPreset> = {
    dawn_low_sun: {
      sunOffset: [48, 14, 18],
      sunColor: '#FFD7AA',
      sunIntensityMult: 1.28,
      ambientColor: '#EDE6DC',
      ambientMult: 1.20,
      hemiSky: '#F5E7D6',
      hemiGround: isDark ? '#353B40' : '#CBC4B8',
      hemiMult: 1.20,
      fillColor: '#D6CBB8',
      fillMult: 1.12,
      bgTint: isDark ? '#2B3035' : '#DCD5C9',
      bgTintWeight: isDark ? 0.35 : 0.32,
      lightformerTop: '#F5E7D6',
      lightformerKey: '#FFD7AA',
      lightformerRim: '#C5C8CE',
      lightformerIntensity: isDark ? 1.62 : 1.16,
      exposure: isDark ? 1.08 : 1.04,
    },
    noon_harsh: {
      sunOffset: [16, 54, 14],
      sunColor: '#FFFDF6',
      sunIntensityMult: isDark ? 1.38 : 1.34,
      ambientColor: '#F3EFE6',
      ambientMult: isDark ? 1.28 : 1.24,
      hemiSky: '#F4F0E8',
      hemiGround: isDark ? '#343A40' : '#CDC7BC',
      hemiMult: isDark ? 1.26 : 1.22,
      fillColor: '#DDD6C9',
      fillMult: 1.10,
      bgTint: isDark ? '#292E33' : '#D8D3C9',
      bgTintWeight: 0.0,
      lightformerTop: '#F4F0E8',
      lightformerKey: '#FFFBF0',
      lightformerRim: '#D8D2C8',
      lightformerIntensity: isDark ? 1.72 : 1.20,
      exposure: isDark ? 1.08 : 1.04,
    },
    dusk_rush: {
      sunOffset: [-42, 14, 24],
      sunColor: '#FFB37C',
      sunIntensityMult: 1.10,
      ambientColor: '#D6CEC4',
      ambientMult: 1.02,
      hemiSky: '#E0C0B0',
      hemiGround: isDark ? '#2D3034' : '#C4BCB0',
      hemiMult: 1.04,
      fillColor: '#B8B5B0',
      fillMult: 1.08,
      bgTint: isDark ? '#26292E' : '#D2CCC1',
      bgTintWeight: isDark ? 0.45 : 0.40,
      lightformerTop: '#E2C9BC',
      lightformerKey: '#FFB985',
      lightformerRim: '#B4B0AA',
      lightformerIntensity: isDark ? 1.38 : 1.04,
      exposure: 1.03,
    },
    night_urban: {
      sunOffset: [-22, 34, -20],
      sunColor: '#B5C0CE',
      sunIntensityMult: isDark ? 0.78 : 0.82,
      ambientColor: '#AAB2BC',
      ambientMult: isDark ? 0.94 : 0.88,
      hemiSky: '#A4AEBA',
      hemiGround: isDark ? '#24282C' : '#B5AFA4',
      hemiMult: isDark ? 0.94 : 0.84,
      fillColor: '#D6D0C4',
      fillMult: 0.82,
      bgTint: isDark ? '#202428' : '#C9C4BA',
      bgTintWeight: isDark ? 0.55 : 0.48,
      lightformerTop: '#A8B2BE',
      lightformerKey: '#E2DCD0',
      lightformerRim: '#949CA6',
      lightformerIntensity: isDark ? 1.18 : 0.92,
      exposure: 1.02,
    },
    night_glare: {
      sunOffset: [-18, 30, -24],
      sunColor: '#ACB8C8',
      sunIntensityMult: isDark ? 0.72 : 0.76,
      ambientColor: '#A0A8B4',
      ambientMult: isDark ? 0.88 : 0.82,
      hemiSky: '#98A4B2',
      hemiGround: isDark ? '#212529' : '#AFA99E',
      hemiMult: isDark ? 0.88 : 0.80,
      fillColor: '#D4CFC4',
      fillMult: 0.78,
      bgTint: isDark ? '#1E2226' : '#C4BEB4',
      bgTintWeight: isDark ? 0.62 : 0.52,
      lightformerTop: '#9AA6B4',
      lightformerKey: '#E5DFD4',
      lightformerRim: '#8E98A4',
      lightformerIntensity: isDark ? 1.14 : 0.88,
      exposure: 0.99,
    },
    tunnel_transition: {
      sunOffset: [24, 38, 18],
      sunColor: '#F5EDE0',
      sunIntensityMult: 0.84,
      ambientColor: '#C2BCB2',
      ambientMult: 0.84,
      hemiSky: '#D2CCC2',
      hemiGround: isDark ? '#25292E' : '#BEB8AC',
      hemiMult: 0.84,
      fillColor: '#FFE5BD',
      fillMult: 1.04,
      bgTint: isDark ? '#23272B' : '#CFC9BE',
      bgTintWeight: isDark ? 0.45 : 0.42,
      lightformerTop: '#FFF4DE',
      lightformerKey: '#E6E0D4',
      lightformerRim: '#FFD9A8',
      lightformerIntensity: isDark ? 1.24 : 1.04,
      exposure: 0.96,
    },
  };

  const preset = { ...base[timeOfDay] };

  // Weather atmospheric damping (harmonized with Portoro #292E33 / Calacatta #D8D3C9)
  if (weather === 'heavy_downpour') {
    preset.sunIntensityMult *= 0.64;
    preset.ambientMult *= 0.9;
    preset.bgTint = isDark ? '#24292E' : '#CBC6BC';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, isDark ? 0.55 : 0.52);
  } else if (weather === 'dense_fog') {
    preset.sunIntensityMult *= 0.66;
    preset.ambientMult *= 1.16;
    preset.hemiMult *= 1.16;
    preset.bgTint = isDark ? '#343A40' : '#D5D0C6';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, 0.78);
  } else if (weather === 'light_rain') {
    preset.sunIntensityMult *= 0.80;
    preset.bgTint = isDark ? '#262B30' : '#D1CCC2';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, 0.38);
  } else if (weather === 'humid_haze') {
    preset.sunIntensityMult *= 0.88;
    preset.bgTint = isDark ? '#282D32' : '#D6D1C7';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, 0.30);
  } else if (weather === 'windy_gust') {
    preset.sunIntensityMult *= 0.84;
    preset.bgTint = isDark ? '#262B30' : '#D1CCC2';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, 0.34);
  }

  return preset;
}

/** Fast 2D point-in-polygon helper so bridge/road rain splash ripples NEVER float outside road decks */
function pointInRoadRing(x: number, y: number, ring?: [number, number][]): boolean {
  if (!ring || ring.length < 3) return true;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** InstancedMesh rain / heavy downpour / windy gust streaks + deck-clipped splash ripples */
function WeatherPrecipitation({
  bounds,
  roadGeometry,
  weather,
  windMps,
  rainIntensity,
  palette,
  theme,
}: {
  bounds: RoadBounds;
  roadGeometry?: RoadGeometry | null;
  weather: WeatherKind;
  windMps: number;
  rainIntensity: number;
  palette: ScenePalette;
  theme: ThemeMode;
}) {
  const isDownpour = weather === 'heavy_downpour';
  const isWindy = weather === 'windy_gust';
  const hasRainStreaks =
    weather === 'light_rain' ||
    weather === 'heavy_downpour' ||
    (weather === 'windy_gust' && rainIntensity > 0.08);
  const isRain = hasRainStreaks || isWindy;

  const count = isDownpour ? 920 : hasRainStreaks && isWindy ? 360 : weather === 'light_rain' ? 380 : 0;
  const splashCount = isDownpour ? 80 : weather === 'light_rain' ? 32 : 0;
  const debrisCount = isWindy ? 48 : 0;

  const rainMeshRef = useRef<THREE.InstancedMesh>(null);
  const splashMeshRef = useRef<THREE.InstancedMesh>(null);
  const debrisMeshRef = useRef<THREE.InstancedMesh>(null);

  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const spanX = Math.max(bounds.maxX - bounds.minX + 18, 36);
  const spanZ = Math.max(bounds.maxY - bounds.minY + 18, 30);

  const dummy = useMemo(() => new THREE.Object3D(), []);

  const particles = useMemo(() => {
    const arr: { x: number; y: number; z: number; speed: number; len: number; phase: number }[] = [];
    for (let i = 0; i < count; i++) {
      // Deterministic pseudo-random distribution
      const s1 = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
      const s2 = Math.sin(i * 78.233 + 4.56) * 43758.5453;
      const s3 = Math.sin(i * 39.425 + 7.89) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      const r3 = s3 - Math.floor(s3);
      arr.push({
        x: cx + (r1 - 0.5) * spanX,
        y: r2 * 18.0 + 0.5,
        z: -cy + (r3 - 0.5) * spanZ,
        speed: (isDownpour ? 22 : isWindy ? 19 : 15) * (0.82 + r1 * 0.36),
        len: isDownpour ? 1.55 : isWindy ? 1.35 : 0.95,
        phase: r3 * Math.PI * 2,
      });
    }
    return arr;
  }, [count, cx, cy, spanX, spanZ, isDownpour, isWindy]);

  const splashes = useMemo(() => {
    const arr: { x: number; z: number; phase: number; speed: number }[] = [];
    const ring = roadGeometry?.drivable_polygon;
    const roadSpanX = Math.max(bounds.maxX - bounds.minX, 8);
    const roadSpanY = Math.max(bounds.maxY - bounds.minY, 4);
    const maxAttempts = Math.max(splashCount * 14, 120);
    for (let k = 0; k < maxAttempts && arr.length < splashCount; k++) {
      const s1 = Math.sin(k * 41.17 + 2.1) * 43758.5453;
      const s2 = Math.sin(k * 93.71 + 5.3) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      const physX = bounds.minX + r1 * roadSpanX;
      const physY = bounds.minY + r2 * roadSpanY;
      // Clip rain splash ripples strictly inside road / bridge deck with 0.45m curb margin
      if (ring && ring.length >= 3) {
        if (
          !pointInRoadRing(physX, physY, ring) ||
          !pointInRoadRing(physX, physY + 0.45, ring) ||
          !pointInRoadRing(physX, physY - 0.45, ring)
        ) {
          continue;
        }
      }
      arr.push({
        x: physX,
        z: -physY,
        phase: (arr.length / Math.max(1, splashCount)) * Math.PI * 2,
        speed: 2.2 + r1 * 1.4,
      });
    }
    return arr;
  }, [splashCount, bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, roadGeometry?.drivable_polygon]);

  const debris = useMemo(() => {
    const arr: { x: number; y: number; z: number; phase: number; speed: number }[] = [];
    for (let i = 0; i < debrisCount; i++) {
      const s1 = Math.sin(i * 63.1 + 9.2) * 43758.5453;
      const s2 = Math.sin(i * 19.7 + 3.4) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      arr.push({
        x: cx + (r1 - 0.5) * spanX,
        y: 0.4 + r2 * 4.2,
        z: -cy + ((r1 + r2) * 0.5 - 0.5) * spanZ,
        phase: r1 * 6.28,
        speed: 8 + r2 * 6,
      });
    }
    return arr;
  }, [debrisCount, cx, cy, spanX, spanZ]);

  const slantRad = isWindy
    ? 0.46
    : isDownpour
      ? 0.24
      : Math.min(0.18, Math.max(0.06, windMps * 0.015));

  const rainOpacity = isDownpour
    ? theme === 'dark' ? 0.21 : 0.23
    : isWindy
      ? theme === 'dark' ? 0.17 : 0.19
      : theme === 'dark' ? 0.14 : 0.16;

  const rainRadius = isDownpour ? 0.01 : 0.007;

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const gustWave = isWindy ? Math.sin(t * 2.1) * 0.14 + Math.cos(t * 0.85) * 0.08 : 0;
    const activeSlant = slantRad + gustWave;

    const rainMesh = rainMeshRef.current;
    if (rainMesh && count > 0) {
      const windDriftX = Math.sin(activeSlant) * (isWindy ? 18 : isDownpour ? 9 : 4);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.y -= p.speed * dt;
        p.x += windDriftX * dt;
        if (p.y < 0.05) {
          p.y = 17.5 + (p.phase % 2.0);
        }
        if (p.x > cx + spanX * 0.5) p.x -= spanX;
        if (p.x < cx - spanX * 0.5) p.x += spanX;

        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, 0, activeSlant);
        dummy.scale.set(1, p.len * (0.85 + rainIntensity * 0.35), 1);
        dummy.updateMatrix();
        rainMesh.setMatrixAt(i, dummy.matrix);
      }
      rainMesh.instanceMatrix.needsUpdate = true;
    }

    const splashMesh = splashMeshRef.current;
    if (splashMesh && splashCount > 0) {
      for (let i = 0; i < splashes.length; i++) {
        const sp = splashes[i];
        const cycle = (t * sp.speed + sp.phase) % 1.0;
        const sc = 0.08 + cycle * 0.24;
        dummy.position.set(sp.x, 0.018, sp.z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(sc, sc, 1);
        dummy.updateMatrix();
        splashMesh.setMatrixAt(i, dummy.matrix);
      }
      splashMesh.instanceMatrix.needsUpdate = true;
    }

    const debrisMesh = debrisMeshRef.current;
    if (debrisMesh && debrisCount > 0) {
      for (let i = 0; i < debris.length; i++) {
        const d = debris[i];
        d.x += (d.speed + Math.sin(t * 2.5 + d.phase) * 3.5) * dt;
        const bobY = d.y + Math.sin(t * 3.4 + d.phase) * 0.35;
        if (d.x > cx + spanX * 0.5) d.x -= spanX;
        dummy.position.set(d.x, Math.max(0.12, bobY), d.z + Math.cos(t * 1.8 + d.phase) * 0.6);
        dummy.rotation.set(t * 2.2 + d.phase, t * 1.5, d.phase);
        dummy.scale.set(0.18, 0.04, 0.09);
        dummy.updateMatrix();
        debrisMesh.setMatrixAt(i, dummy.matrix);
      }
      debrisMesh.instanceMatrix.needsUpdate = true;
    }
  });

  if (!isRain) return null;

  return (
    <group name="weather-precipitation">
      {count > 0 && (
        <instancedMesh
          key={`rain-${count}`}
          ref={rainMeshRef}
          args={[undefined, undefined, count]}
          frustumCulled={false}
        >
          <cylinderGeometry args={[rainRadius * 0.6, rainRadius, 1.0, 4, 1, true]} />
          <meshBasicMaterial
            color={palette.rainColor}
            transparent
            opacity={rainOpacity}
            depthWrite={false}
          />
        </instancedMesh>
      )}

      {splashes.length > 0 && (
        <instancedMesh
          key={`splash-${splashes.length}`}
          ref={splashMeshRef}
          args={[undefined, undefined, splashes.length]}
          frustumCulled={false}
        >
          <ringGeometry args={[0.76, 1.0, 12]} />
          <meshBasicMaterial
            color={palette.rainColor}
            transparent
            opacity={isDownpour ? 0.17 : 0.12}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </instancedMesh>
      )}

      {debrisCount > 0 && (
        <instancedMesh
          key={`debris-${debrisCount}`}
          ref={debrisMeshRef}
          args={[undefined, undefined, debrisCount]}
          frustumCulled={false}
        >
          <planeGeometry args={[1, 1]} />
          <meshStandardMaterial
            color={theme === 'dark' ? '#9C9482' : '#7A7262'}
            roughness={0.85}
            transparent
            opacity={0.78}
            side={THREE.DoubleSide}
          />
        </instancedMesh>
      )}
    </group>
  );
}

/**
 * Pure smooth FogExp2 policy (P2 Item 5):
 * Legacy rotated FogVeilLayers horizontal planes created hard-edged translucent diagonal
 * white triangles cutting across S40 dense_fog. Removed cleanly so dense_fog & humid_haze
 * rely 100% on seamless volumetric THREE.FogExp2 with zero plane-edge seams.
 */
function FogVeilLayers() {
  return null;
}

/** Street lamp poles + warm ground light pools for dusk_rush / night_urban / night_glare */
function StreetLampPools({
  bounds,
  timeOfDay,
  palette,
}: {
  bounds: RoadBounds;
  timeOfDay: TimeOfDay;
  palette: ScenePalette;
}) {
  const showLamps =
    timeOfDay === 'dusk_rush' || timeOfDay === 'night_urban' || timeOfDay === 'night_glare';

  const lampCoords = useMemo(() => {
    if (!showLamps) return [];
    const spanX = Math.max(bounds.maxX - bounds.minX, 16);
    const countPerSide = Math.max(2, Math.min(5, Math.round(spanX / 13)));
    const coords: { x: number; y: number; side: number }[] = [];
    const marginY = 1.2;
    for (let i = 0; i < countPerSide; i++) {
      const frac = countPerSide === 1 ? 0.5 : (i + 0.5) / countPerSide;
      const x = bounds.minX + frac * spanX;
      coords.push({ x, y: bounds.maxY + marginY, side: 1 });
      if (i % 2 === 0) {
        coords.push({ x, y: bounds.minY - marginY, side: -1 });
      }
    }
    return coords;
  }, [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, showLamps]);

  const poolTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,220,165,0.42)');
    grad.addColorStop(0.45, 'rgba(255,205,140,0.16)');
    grad.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }, []);

  useEffect(() => () => poolTex?.dispose(), [poolTex]);

  if (!showLamps || lampCoords.length === 0) return null;

  const isNight = timeOfDay === 'night_urban' || timeOfDay === 'night_glare';
  const poolOpacity = isNight ? 0.65 : 0.32;

  return (
    <group name="street-lamp-pools">
      {lampCoords.map((lamp, idx) => {
        const [px, , pz] = physToThree(lamp.x, lamp.y, 0);
        const armDirZ = lamp.side > 0 ? 1.15 : -1.15;
        return (
          <group key={idx} position={[px, 0, pz]}>
            {/* Slender architectural aluminum lamp post */}
            <mesh position={[0, 2.75, 0]} castShadow>
              <cylinderGeometry args={[0.055, 0.08, 5.5, 8]} />
              <meshStandardMaterial color={palette.gantrySteel} roughness={0.6} metalness={0.45} />
            </mesh>
            {/* Horizontal luminaire arm reaching over curb */}
            <mesh position={[0, 5.38, armDirZ * 0.5]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.04, 0.045, Math.abs(armDirZ), 8]} />
              <meshStandardMaterial color={palette.gantrySteel} roughness={0.55} metalness={0.45} />
            </mesh>
            {/* Emissive LED street-lamp head (>1.15 luminance catches subtle bloom) */}
            <mesh position={[0, 5.32, armDirZ]}>
              <boxGeometry args={[0.42, 0.08, 0.22]} />
              <meshStandardMaterial
                color={palette.streetLampGlow}
                emissive={palette.streetLampGlow}
                emissiveIntensity={isNight ? 1.65 : 1.25}
                toneMapped={false}
              />
            </mesh>
            {/* Soft warm light pool decal on road surface */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.016, armDirZ * 1.45]}>
              <planeGeometry args={[8.5, 8.5]} />
              <meshBasicMaterial
                map={poolTex ?? undefined}
                color={palette.streetLampGlow}
                transparent
                opacity={poolOpacity}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * Rule 6: Legacy <45m toy TunnelPortalRig permanently removed.
 * True >= 55m long tunnel tubes, open highway interchanges, and underground garage structures
 * are rendered exclusively by `TaiwanStructuresRig.tsx` at real 1:1 metric proportions.
 */

/** High-beam oncoming glare cone for night_glare scenarios */
function NightGlareCones({
  bounds,
  timeOfDay,
}: {
  bounds: RoadBounds;
  timeOfDay: TimeOfDay;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const coneTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const grad = ctx.createLinearGradient(0, 64, 128, 64);
    grad.addColorStop(0, 'rgba(255,250,235,0.68)');
    grad.addColorStop(0.28, 'rgba(220,235,255,0.28)');
    grad.addColorStop(1, 'rgba(200,220,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 56);
    ctx.lineTo(128, 4);
    ctx.lineTo(128, 124);
    ctx.lineTo(0, 72);
    ctx.closePath();
    ctx.fill();
    return new THREE.CanvasTexture(canvas);
  }, []);

  useEffect(() => () => coneTex?.dispose(), [coneTex]);

  useFrame(() => {
    if (timeOfDay !== 'night_glare' || !groupRef.current) return;
    const frame = useSimStore.getState().liveFrame;
    if (!frame || frame.entities.length === 0) return;

    const ego = frame.entities.find((e) => e.id === 'EGO');
    // Pick the nearest oncoming vehicle (heading roughly opposite to EGO)
    let oncoming = frame.entities.find((e) => {
      if (e.id === 'EGO') return false;
      if (!ego) return true;
      const dot = Math.cos(e.heading) * Math.cos(ego.heading) + Math.sin(e.heading) * Math.sin(ego.heading);
      return dot < -0.35;
    });
    if (!oncoming) {
      oncoming = frame.entities.find((e) => e.id !== 'EGO');
    }
    if (oncoming) {
      const [ox, , oz] = physToThree(oncoming.x, oncoming.y, 0.58);
      groupRef.current.position.set(ox, 0.58, oz);
      groupRef.current.rotation.set(0, oncoming.heading, 0);
      groupRef.current.visible = true;
    } else {
      const cx = (bounds.minX + bounds.maxX) * 0.5 + 8;
      const cy = (bounds.minY + bounds.maxY) * 0.5;
      const [ox, , oz] = physToThree(cx, cy, 0.58);
      groupRef.current.position.set(ox, 0.58, oz);
      groupRef.current.rotation.set(0, Math.PI, 0);
      groupRef.current.visible = true;
    }
  });

  if (timeOfDay !== 'night_glare') return null;

  return (
    <group ref={groupRef} name="night-glare-cone">
      {/* Ground-skimming high-beam glare wash */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[8.6, -0.45, 0]}>
        <planeGeometry args={[14.5, 6.2]} />
        <meshBasicMaterial
          map={coneTex ?? undefined}
          color="#EAF2FF"
          transparent
          opacity={0.72}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Elevated subtle volumetric glare fan */}
      <mesh rotation={[-Math.PI / 2 + 0.14, 0, 0]} position={[7.4, 0.08, 0]}>
        <planeGeometry args={[12.0, 4.4]} />
        <meshBasicMaterial
          map={coneTex ?? undefined}
          color="#FFF7E6"
          transparent
          opacity={0.42}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

export interface WeatherClimateRigProps {
  bounds: RoadBounds;
  roadGeometry?: RoadGeometry | null;
  climate: ClimateProfile;
  palette: ScenePalette;
  theme: ThemeMode;
  lowPower?: boolean;
}

export function WeatherClimateRig({
  bounds,
  roadGeometry,
  climate,
  palette,
  theme,
  lowPower = false,
}: WeatherClimateRigProps) {
  const { gl, scene } = useThree();
  const cameraMode = useSimStore((s) => s.cameraMode);
  const isRiverBridge =
    String(roadGeometry?.metadata?.blueprint_id ?? '').toLowerCase() === 'river_bridge_liling';
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const cz = -cy;
  const shadowExtent = Math.max(
    (bounds.maxX - bounds.minX) * 0.68,
    (bounds.maxY - bounds.minY) * 0.68,
    24
  );

  const preset = useMemo(
    () => getLightingPreset(climate.time_of_day, climate.weather, theme),
    [climate.time_of_day, climate.weather, theme]
  );

  // Smoothly blend base theme bg with climate tint
  const effectiveBg = useMemo(() => {
    const base = new THREE.Color(palette.bg);
    const tint = new THREE.Color(preset.bgTint);
    base.lerp(tint, preset.bgTintWeight);
    return `#${base.getHexString()}`;
  }, [palette.bg, preset.bgTint, preset.bgTintWeight]);

  // Adjust toneMappingExposure reactively (subtle tunnel/night adaptation)
  useEffect(() => {
    gl.toneMappingExposure = preset.exposure;
  }, [gl, preset.exposure]);

  // FogExp2 color & density by weather/climate
  const fogColor = useMemo(() => {
    if (climate.weather === 'dense_fog') {
      return theme === 'dark' ? '#28313F' : '#D8DFE8';
    }
    return effectiveBg;
  }, [climate.weather, theme, effectiveBg]);

  const fogDensity = useMemo(() => {
    if (climate.weather === 'dense_fog') {
      return theme === 'dark' ? 0.017 : 0.016;
    }
    if (climate.weather === 'heavy_downpour') {
      return Math.max(0.0065, Math.min(0.011, climate.fog_density || 0.008));
    }
    if (climate.weather === 'humid_haze') {
      return Math.max(0.005, Math.min(0.009, climate.fog_density || 0.006));
    }
    if (climate.weather === 'light_rain' || climate.weather === 'windy_gust') {
      return 0.004;
    }
    if (climate.time_of_day === 'night_urban' || climate.time_of_day === 'night_glare') {
      return 0.0038;
    }
    // Subtle horizon-smoothing mist so the ground plane melts into #141821 (dark) / #DDE2EA (light)
    return 0.002;
  }, [climate.weather, climate.fog_density, climate.time_of_day, theme]);

  // Attach background & smooth THREE.FogExp2 directly onto root Three.js scene (never onto a child <group>!)
  // Gently damp fog density in high-altitude 2D CAD plan view so pavement markings stay legible without removing FogExp2.
  const effectiveFogDensity = cameraMode === '2d' ? fogDensity * 0.22 : fogDensity;
  useEffect(() => {
    scene.background = new THREE.Color(effectiveBg);
    if (effectiveFogDensity > 0) {
      scene.fog = new THREE.FogExp2(fogColor, effectiveFogDensity);
    } else {
      scene.fog = null;
    }
    return () => {
      scene.fog = null;
    };
  }, [scene, effectiveBg, fogColor, effectiveFogDensity]);

  const isSoftware = useMemo(() => isSoftwareWebGLRenderer(gl.getContext()), [gl]);
  const shadowMapSize = isSoftware ? 1024 : lowPower ? 1024 : 2048;
  const envResolution = isSoftware ? 64 : 256;

  return (
    <group name="weather-climate-rig">
      {/* Studio IBL Environment with 3 procedural Lightformers (ZERO external HDR fetch); keyed so live weather/period overrides refresh IBL */}
      <Environment
        key={`env-${climate.time_of_day}-${climate.weather}-${theme}`}
        resolution={envResolution}
        frames={1}
      >
        <Lightformer
          form="rect"
          intensity={preset.lightformerIntensity}
          color={preset.lightformerTop}
          position={[0, 14, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[24, 16, 1]}
        />
        <Lightformer
          form="rect"
          intensity={preset.lightformerIntensity * 0.9}
          color={preset.lightformerKey}
          position={[14, 6, 10]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[16, 6, 1]}
        />
        <Lightformer
          form="ring"
          intensity={preset.lightformerIntensity * 0.65}
          color={preset.lightformerRim}
          position={[-14, 7, -10]}
          rotation={[0, Math.PI / 4, 0]}
          scale={10}
        />
      </Environment>

      {/* Core studio + micro-climate directional lighting */}
      <ambientLight
        color={preset.ambientColor}
        intensity={palette.ambientIntensity * preset.ambientMult}
      />
      <hemisphereLight
        args={[
          preset.hemiSky,
          preset.hemiGround,
          palette.hemiIntensity * preset.hemiMult,
        ]}
      />
      <directionalLight
        position={[
          cx + preset.sunOffset[0],
          preset.sunOffset[1],
          cz + preset.sunOffset[2],
        ]}
        color={preset.sunColor}
        intensity={palette.sunIntensity * preset.sunIntensityMult}
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-near={4}
        shadow-camera-far={180}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <directionalLight
        position={[cx - 26, 20, cz - 24]}
        color={preset.fillColor}
        intensity={palette.fillIntensity * preset.fillMult}
      />

      {/* Time-of-day atmospheric architectural fixtures (skip duplicate StreetLampPools on Liling Bridge which mounts its own median light masts) */}
      {!isRiverBridge && (
        <StreetLampPools bounds={bounds} timeOfDay={climate.time_of_day} palette={palette} />
      )}
      <NightGlareCones bounds={bounds} timeOfDay={climate.time_of_day} />

      {/* Weather precipitation & fog layers */}
      <WeatherPrecipitation
        bounds={bounds}
        roadGeometry={roadGeometry}
        weather={climate.weather}
        windMps={climate.wind_mps}
        rainIntensity={climate.rain_intensity}
        palette={palette}
        theme={theme}
      />
      <FogVeilLayers />
    </group>
  );
}
