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
      sunOffset: [48, 12, 18],
      sunColor: '#FFC996',
      sunIntensityMult: 1.12,
      ambientColor: '#DFD8F0',
      ambientMult: 1.08,
      hemiSky: '#F2DFD0',
      hemiGround: isDark ? '#242136' : '#CFC6BD',
      hemiMult: 1.1,
      fillColor: '#A6C0E8',
      fillMult: 1.12,
      bgTint: isDark ? '#141220' : '#F6EFE6',
      bgTintWeight: 0.45,
      lightformerTop: '#F0DFD0',
      lightformerKey: '#FFD0A0',
      lightformerRim: '#9AB2DC',
      lightformerIntensity: isDark ? 1.55 : 1.15,
      exposure: 1.06,
    },
    noon_harsh: {
      sunOffset: [16, 54, 14],
      sunColor: '#FFFBF2',
      sunIntensityMult: 1.15,
      ambientColor: '#E8E6F2',
      ambientMult: 1.0,
      hemiSky: '#FFFFFF',
      hemiGround: isDark ? '#201E2C' : '#D6D2C7',
      hemiMult: 1.0,
      fillColor: '#BDD0EA',
      fillMult: 0.9,
      bgTint: isDark ? '#0B0A10' : '#F7F6F2',
      bgTintWeight: 0.0,
      lightformerTop: '#FFFFFF',
      lightformerKey: '#FFF8EB',
      lightformerRim: '#BFD0EB',
      lightformerIntensity: isDark ? 1.5 : 1.2,
      exposure: 1.02,
    },
    dusk_rush: {
      sunOffset: [-42, 14, 24],
      sunColor: '#FFA970',
      sunIntensityMult: 0.92,
      ambientColor: '#B8AED4',
      ambientMult: 0.85,
      hemiSky: '#D6A89E',
      hemiGround: isDark ? '#191626' : '#C2B7BC',
      hemiMult: 0.88,
      fillColor: '#8B9FD4',
      fillMult: 1.1,
      bgTint: isDark ? '#131020' : '#EAE4E2',
      bgTintWeight: 0.55,
      lightformerTop: '#D4B6C4',
      lightformerKey: '#FFB07A',
      lightformerRim: '#7D96CF',
      lightformerIntensity: isDark ? 1.25 : 1.0,
      exposure: 1.0,
    },
    night_urban: {
      sunOffset: [-22, 34, -20],
      sunColor: '#9BB6EB',
      sunIntensityMult: isDark ? 0.72 : 0.78,
      ambientColor: '#96A6CF',
      ambientMult: isDark ? 0.9 : 0.86,
      hemiSky: '#8DA4D9',
      hemiGround: isDark ? '#1E1F30' : '#9DA1AE',
      hemiMult: isDark ? 0.92 : 0.82,
      fillColor: '#FFD6A0',
      fillMult: 1.08,
      bgTint: isDark ? '#0B0D18' : '#D5D8E2',
      bgTintWeight: isDark ? 0.72 : 0.65,
      lightformerTop: '#8FA4D6',
      lightformerKey: '#FFD194',
      lightformerRim: '#7D92C7',
      lightformerIntensity: isDark ? 1.25 : 0.92,
      exposure: 1.02,
    },
    night_glare: {
      sunOffset: [-18, 30, -24],
      sunColor: '#90ACE6',
      sunIntensityMult: isDark ? 0.62 : 0.72,
      ambientColor: '#8696C4',
      ambientMult: isDark ? 0.8 : 0.8,
      hemiSky: '#7E94CC',
      hemiGround: isDark ? '#1A1B2B' : '#9498A8',
      hemiMult: isDark ? 0.82 : 0.78,
      fillColor: '#FFDFB5',
      fillMult: 1.05,
      bgTint: isDark ? '#090B15' : '#CDD2DF',
      bgTintWeight: isDark ? 0.8 : 0.72,
      lightformerTop: '#8096CC',
      lightformerKey: '#FFF2DC',
      lightformerRim: '#7C90C4',
      lightformerIntensity: isDark ? 1.12 : 0.85,
      exposure: 0.98,
    },
    tunnel_transition: {
      sunOffset: [24, 38, 18],
      sunColor: '#F5EDE0',
      sunIntensityMult: 0.82,
      ambientColor: '#B8C0D0',
      ambientMult: 0.78,
      hemiSky: '#CCD4E2',
      hemiGround: isDark ? '#171722' : '#B5B8C0',
      hemiMult: 0.8,
      fillColor: '#FFE5BD',
      fillMult: 1.05,
      bgTint: isDark ? '#0A0B12' : '#DCDEE4',
      bgTintWeight: 0.55,
      lightformerTop: '#FFF4DE',
      lightformerKey: '#E2E9F5',
      lightformerRim: '#FFD9A8',
      lightformerIntensity: isDark ? 1.25 : 1.05,
      exposure: 0.92,
    },
  };

  const preset = { ...base[timeOfDay] };

  // Weather atmospheric damping
  if (weather === 'heavy_downpour') {
    preset.sunIntensityMult *= 0.62;
    preset.ambientMult *= 0.9;
    preset.bgTint = isDark ? '#0E121C' : '#D4DBE3';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, isDark ? 0.7 : 0.68);
  } else if (weather === 'dense_fog') {
    preset.sunIntensityMult *= 0.65;
    preset.ambientMult *= 1.18;
    preset.hemiMult *= 1.18;
    preset.bgTint = isDark ? '#2E3744' : '#DCE3EA';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, isDark ? 0.92 : 0.92);
  } else if (weather === 'light_rain') {
    preset.sunIntensityMult *= 0.78;
    preset.bgTint = isDark ? '#10131D' : '#E2E6EC';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, 0.45);
  } else if (weather === 'humid_haze') {
    preset.sunIntensityMult *= 0.86;
    preset.bgTint = isDark ? '#141520' : '#ECEBE4';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, 0.35);
  } else if (weather === 'windy_gust') {
    preset.sunIntensityMult *= 0.82;
    preset.bgTint = isDark ? '#10131C' : '#E3E6EB';
    preset.bgTintWeight = Math.max(preset.bgTintWeight, 0.4);
  }

  return preset;
}

/** InstancedMesh rain / heavy downpour / windy gust streaks + splash ripples */
function WeatherPrecipitation({
  bounds,
  weather,
  windMps,
  rainIntensity,
  palette,
  theme,
}: {
  bounds: RoadBounds;
  weather: WeatherKind;
  windMps: number;
  rainIntensity: number;
  palette: ScenePalette;
  theme: ThemeMode;
}) {
  const isRain = weather === 'light_rain' || weather === 'heavy_downpour' || weather === 'windy_gust';
  const isDownpour = weather === 'heavy_downpour';
  const isWindy = weather === 'windy_gust';

  const count = isDownpour ? 1200 : isWindy ? 620 : weather === 'light_rain' ? 460 : 0;
  const splashCount = isDownpour ? 90 : weather === 'light_rain' ? 35 : 0;
  const debrisCount = isWindy ? 52 : 0;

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
    for (let i = 0; i < splashCount; i++) {
      const s1 = Math.sin(i * 41.17 + 2.1) * 43758.5453;
      const s2 = Math.sin(i * 93.71 + 5.3) * 43758.5453;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      arr.push({
        x: cx + (r1 - 0.5) * (spanX * 0.78),
        z: -cy + (r2 - 0.5) * (spanZ * 0.78),
        phase: (i / Math.max(1, splashCount)) * Math.PI * 2,
        speed: 2.2 + r1 * 1.4,
      });
    }
    return arr;
  }, [splashCount, cx, cy, spanX, spanZ]);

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
    ? theme === 'dark' ? 0.52 : 0.58
    : isWindy
      ? theme === 'dark' ? 0.42 : 0.46
      : theme === 'dark' ? 0.34 : 0.4;

  const rainRadius = isDownpour ? 0.022 : 0.015;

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
        const sc = 0.12 + cycle * 0.42;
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
        <instancedMesh ref={rainMeshRef} args={[undefined, undefined, count]} frustumCulled={false}>
          <cylinderGeometry args={[rainRadius * 0.6, rainRadius, 1.0, 4, 1, true]} />
          <meshBasicMaterial
            color={palette.rainColor}
            transparent
            opacity={rainOpacity}
            depthWrite={false}
          />
        </instancedMesh>
      )}

      {splashCount > 0 && (
        <instancedMesh ref={splashMeshRef} args={[undefined, undefined, splashCount]} frustumCulled={false}>
          <ringGeometry args={[0.72, 1.0, 12]} />
          <meshBasicMaterial
            color={palette.rainColor}
            transparent
            opacity={isDownpour ? 0.34 : 0.22}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </instancedMesh>
      )}

      {debrisCount > 0 && (
        <instancedMesh ref={debrisMeshRef} args={[undefined, undefined, debrisCount]} frustumCulled={false}>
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

/** Layered low-altitude atmospheric fog veil so dense_fog & humid_haze are unmistakable in 2.5D/2D */
function FogVeilLayers({
  bounds,
  weather,
  theme,
}: {
  bounds: RoadBounds;
  weather: WeatherKind;
  theme: ThemeMode;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const spanX = Math.max(bounds.maxX - bounds.minX + 44, 68);
  const spanZ = Math.max(bounds.maxY - bounds.minY + 44, 60);

  const fogTex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(0, 0, 256, 256);
    const blobs = [
      [58, 66, 108, 0.55],
      [182, 88, 118, 0.52],
      [120, 174, 124, 0.58],
      [208, 198, 96, 0.48],
      [44, 192, 102, 0.5],
      [128, 128, 95, 0.44],
    ];
    for (const [bx, by, br, alpha] of blobs) {
      const grad = ctx.createRadialGradient(bx, by, 6, bx, by, br);
      grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
      grad.addColorStop(0.58, `rgba(255,255,255,${alpha * 0.5})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2.2, 2.2);
    return tex;
  }, []);

  useEffect(() => () => fogTex?.dispose(), [fogTex]);

  useFrame((state, delta) => {
    if (!fogTex) return;
    const speed = weather === 'dense_fog' ? 0.018 : 0.01;
    fogTex.offset.x = (fogTex.offset.x + delta * speed) % 1;
    fogTex.offset.y = (fogTex.offset.y + Math.sin(state.clock.elapsedTime * 0.2) * delta * 0.005) % 1;
  });

  if (weather !== 'dense_fog' && weather !== 'humid_haze') return null;

  const isDense = weather === 'dense_fog';
  const mistColor = theme === 'dark' ? '#C6D4E2' : '#F1F5F9';
  const layers = isDense
    ? [
        { y: 0.65, opacity: 0.24, rot: 0 },
        { y: 1.5, opacity: 0.3, rot: 0.35 },
        { y: 2.35, opacity: 0.28, rot: -0.25 },
        { y: 3.25, opacity: 0.22, rot: 0.15 },
      ]
    : [{ y: 2.6, opacity: 0.1, rot: 0 }];

  return (
    <group ref={groupRef} name="fog-veil-layers">
      {layers.map((layer, idx) => (
        <mesh
          key={idx}
          rotation={[-Math.PI / 2, 0, layer.rot]}
          position={[cx, layer.y, -cy]}
          renderOrder={3}
        >
          <planeGeometry args={[spanX, spanZ]} />
          <meshBasicMaterial
            color={mistColor}
            map={fogTex ?? undefined}
            transparent
            opacity={layer.opacity}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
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

/** Tunnel portal arch + overhead linear strip lights for tunnel_transition */
function TunnelPortalRig({
  bounds,
  timeOfDay,
  palette,
}: {
  bounds: RoadBounds;
  timeOfDay: TimeOfDay;
  palette: ScenePalette;
}) {
  if (timeOfDay !== 'tunnel_transition') return null;
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const portalX = bounds.minX + (bounds.maxX - bounds.minX) * 0.36;
  const roadSpanY = Math.min(Math.max(bounds.maxY - bounds.minY, 8), 18);
  const tunnelLen = Math.max((bounds.maxX - bounds.minX) * 0.34, 12);
  const clearH = 5.2;
  const [px, , pz] = physToThree(portalX, cy, 0);

  return (
    <group name="tunnel-portal-rig" position={[px, 0, pz]}>
      {/* Portal left & right concrete retaining piers */}
      <mesh position={[0, clearH * 0.5, -(roadSpanY * 0.5 + 0.55)]} castShadow receiveShadow>
        <boxGeometry args={[tunnelLen, clearH, 0.9]} />
        <meshStandardMaterial color={palette.barrierConcrete} roughness={0.85} />
      </mesh>
      <mesh position={[0, clearH * 0.5, roadSpanY * 0.5 + 0.55]} castShadow receiveShadow>
        <boxGeometry args={[tunnelLen, clearH, 0.9]} />
        <meshStandardMaterial color={palette.barrierConcrete} roughness={0.85} />
      </mesh>
      {/* Portal header beam (semi-translucent roof canopy so 2.5D camera can still see traffic inside!) */}
      <mesh position={[tunnelLen * 0.45, clearH + 0.35, 0]} castShadow>
        <boxGeometry args={[1.1, 0.75, roadSpanY + 2.0]} />
        <meshStandardMaterial color={palette.barrierConcrete} roughness={0.82} />
      </mesh>
      <mesh position={[0, clearH + 0.15, 0]}>
        <boxGeometry args={[tunnelLen, 0.18, roadSpanY + 1.4]} />
        <meshStandardMaterial
          color={palette.soundWallPanel}
          transparent
          opacity={0.32}
          roughness={0.85}
          depthWrite={false}
        />
      </mesh>
      {/* Linear overhead tunnel ceiling light strips (>1.15 catches restrained bloom) */}
      {[-roadSpanY * 0.24, roadSpanY * 0.24].map((zOff, idx) => (
        <mesh key={idx} position={[0, clearH - 0.08, zOff]}>
          <boxGeometry args={[tunnelLen * 0.9, 0.08, 0.22]} />
          <meshStandardMaterial
            color="#FFF4DF"
            emissive="#FFE4B5"
            emissiveIntensity={1.55}
            toneMapped={false}
          />
        </mesh>
      ))}
      {/* Subtle shaded floor threshold patch at tunnel interior */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <planeGeometry args={[tunnelLen, roadSpanY]} />
        <meshBasicMaterial color="#05060C" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      {/* Subtle interior overhead point fill light */}
      <pointLight position={[cx - portalX > 0 ? 1.5 : -1.5, clearH - 0.5, 0]} color="#FFE6C2" intensity={16} distance={22} decay={2} />
    </group>
  );
}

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
  climate,
  palette,
  theme,
  lowPower = false,
}: WeatherClimateRigProps) {
  const { gl } = useThree();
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
      return theme === 'dark' ? '#2E3744' : '#DCE3EA';
    }
    return effectiveBg;
  }, [climate.weather, theme, effectiveBg]);

  const fogDensity = useMemo(() => {
    if (climate.weather === 'dense_fog') {
      return Math.max(0.032, Math.min(0.038, climate.fog_density || 0.035));
    }
    if (climate.weather === 'heavy_downpour') {
      return Math.max(0.0085, Math.min(0.015, climate.fog_density || 0.01));
    }
    if (climate.weather === 'humid_haze') {
      return Math.max(0.0065, Math.min(0.012, climate.fog_density || 0.008));
    }
    if (climate.weather === 'light_rain' || climate.weather === 'windy_gust') {
      return 0.0045;
    }
    if (climate.time_of_day === 'night_urban' || climate.time_of_day === 'night_glare') {
      return 0.004;
    }
    return 0;
  }, [climate.weather, climate.fog_density, climate.time_of_day]);

  const isSoftware = useMemo(() => isSoftwareWebGLRenderer(gl.getContext()), [gl]);
  const shadowMapSize = isSoftware ? 1024 : lowPower ? 1024 : 2048;
  const envResolution = isSoftware ? 64 : 256;

  return (
    <group name="weather-climate-rig">
      <color attach="background" args={[effectiveBg]} />
      {fogDensity > 0 && <fogExp2 attach="fog" args={[fogColor, fogDensity]} />}

      {/* Studio IBL Environment with 3 procedural Lightformers (ZERO external HDR fetch) */}
      <Environment resolution={envResolution} frames={1}>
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

      {/* Time-of-day atmospheric architectural fixtures */}
      <StreetLampPools bounds={bounds} timeOfDay={climate.time_of_day} palette={palette} />
      <TunnelPortalRig bounds={bounds} timeOfDay={climate.time_of_day} palette={palette} />
      <NightGlareCones bounds={bounds} timeOfDay={climate.time_of_day} />

      {/* Weather precipitation & fog layers */}
      <WeatherPrecipitation
        bounds={bounds}
        weather={climate.weather}
        windMps={climate.wind_mps}
        rainIntensity={climate.rain_intensity}
        palette={palette}
        theme={theme}
      />
      <FogVeilLayers bounds={bounds} weather={climate.weather} theme={theme} />
    </group>
  );
}
