import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { EffectComposer, N8AO, Bloom } from '@react-three/postprocessing';
import type { ClimateProfile, ThemeMode } from '../types/tad';
import { isSoftwareWebGLRenderer } from '../utils/device';
import { useSimStore } from '../store/simStore';

export interface LookDevRigProps {
  theme: ThemeMode;
  climate: ClimateProfile;
  lowPower?: boolean;
}

interface StudioEnvRecipe {
  overheadColor: string;
  overheadIntensity: number;
  rimColor: string;
  rimIntensity: number;
  bounceColor: string;
  bounceIntensity: number;
  exposure: number;
}

function resolveStudioEnvRecipe(
  theme: ThemeMode,
  climate: ClimateProfile
): StudioEnvRecipe {
  const isDark = theme === 'dark';

  // Baseline Portoro (#292E33) / Calacatta (#D8D3C9) Automotive Studio 3-light softbox balance
  let overheadColor = isDark ? '#F4EFE6' : '#F6F2E9';
  let overheadIntensity = isDark ? 1.78 : 1.40;
  let rimColor = isDark ? '#D2C8B6' : '#D5CEC0';
  let rimIntensity = isDark ? 1.30 : 1.02;
  let bounceColor = isDark ? '#30363B' : '#DCD7CE';
  let bounceIntensity = isDark ? 0.56 : 0.70;
  let exposure = isDark ? 1.05 : 1.03;

  switch (climate.time_of_day) {
    case 'dawn_low_sun':
      overheadColor = isDark ? '#F7E7DA' : '#FFF4E8';
      overheadIntensity *= 1.04;
      rimColor = '#A5C2EB';
      rimIntensity *= 1.08;
      bounceColor = isDark ? '#665B58' : '#C8BDB2';
      exposure = 1.06;
      break;
    case 'dusk_rush':
      overheadColor = isDark ? '#E8CFCD' : '#F4DFDA';
      overheadIntensity *= 0.88;
      rimColor = '#8BA7DE';
      rimIntensity *= 1.12;
      bounceColor = isDark ? '#544B56' : '#B5ACB0';
      exposure = 1.03;
      break;
    case 'night_urban':
      overheadColor = isDark ? '#A5BBE8' : '#C7D3EB';
      overheadIntensity *= 0.78;
      rimColor = '#7F9FDB';
      rimIntensity *= 1.18;
      bounceColor = isDark ? '#4B4854' : '#9CA0AC';
      exposure = 1.04;
      break;
    case 'night_glare':
      overheadColor = isDark ? '#96AFE2' : '#BCCAE6';
      overheadIntensity *= 0.72;
      rimColor = '#89A8E6';
      rimIntensity *= 1.15;
      bounceColor = isDark ? '#454350' : '#9499A6';
      exposure = 1.0;
      break;
    case 'tunnel_transition':
      overheadColor = isDark ? '#F5ECD8' : '#FFF7E6';
      overheadIntensity *= 0.84;
      rimColor = '#B5C8E6';
      rimIntensity *= 0.96;
      bounceColor = isDark ? '#4F4D54' : '#ADAEB4';
      exposure = 0.98;
      break;
    case 'noon_harsh':
    default:
      break;
  }

  // Atmospheric weather modulation for wet/overcast specular clarity
  if (climate.weather === 'heavy_downpour') {
    overheadIntensity *= 0.82;
    rimIntensity *= 1.15;
    rimColor = '#9EBCE8';
  } else if (climate.weather === 'light_rain' || climate.weather === 'windy_gust') {
    overheadIntensity *= 0.9;
    rimIntensity *= 1.08;
  } else if (climate.weather === 'dense_fog') {
    overheadIntensity *= 0.92;
    bounceIntensity *= 1.25;
  }

  return {
    overheadColor,
    overheadIntensity,
    rimColor,
    rimIntensity,
    bounceColor,
    bounceIntensity,
    exposure,
  };
}

/**
 * Restrained studio post-processing:
 * N8AO (halfRes) + high-threshold Bloom (>1.2) so only HDR emissive vehicle lights
 * (brake lights, eHMI, sirens, headlights, flagger baton) bloom cleanly.
 * Automatically bypassed on CPU software renderers (SwiftShader/llvmpipe) to ensure
 * zero WebGL warnings in Playwright headless Chromium.
 */
function StudioPostFX({
  isSoftware,
  isEco,
  theme,
}: {
  isSoftware: boolean;
  isEco: boolean;
  theme: ThemeMode;
}) {
  if (isSoftware) {
    return null;
  }

  // Keep Bloom threshold high in Light mode so white Model Y clearcoat & light lab ground NEVER wash out,
  // while HDR toneMapped={false} turn signals, brake lights, and traffic signals remain sharp and vivid.
  const isLight = theme === 'light';
  const bloomThreshold = isLight ? 1.65 : 1.25;
  const bloomIntensity = isLight ? (isEco ? 0.18 : 0.22) : isEco ? 0.32 : 0.38;

  if (isEco) {
    return (
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={bloomThreshold} intensity={bloomIntensity} />
      </EffectComposer>
    );
  }

  return (
    <EffectComposer multisampling={4}>
      <N8AO halfRes aoRadius={0.55} intensity={1.3} />
      <Bloom mipmapBlur luminanceThreshold={bloomThreshold} intensity={bloomIntensity} />
    </EffectComposer>
  );
}

/**
 * R3F Studio Look-Dev Rig:
 * 1. ACESFilmicToneMapping (exposure ~1.05) + SRGBColorSpace on WebGLRenderer
 * 2. Self-contained procedural 3-Lightformer <Environment resolution={256} frames={1}>
 *    (overhead softbox + cool side rim strip + warm-grey ground bounce; ZERO external presets!)
 * 3. Restrained N8AO + high-threshold Bloom post-processing driven by simStore.resolvedQuality
 *    with SwiftShader safety guard
 */
export function LookDevRig({
  theme,
  climate,
  lowPower = false,
}: LookDevRigProps) {
  const gl = useThree((s) => s.gl);
  const qualityMode = useSimStore((s) => s.qualityMode);
  const resolvedQuality = useSimStore((s) => s.resolvedQuality);
  const isSoftware = useMemo(
    () => isSoftwareWebGLRenderer(gl.getContext()),
    [gl]
  );

  const isEco =
    qualityMode === 'eco'
      ? true
      : qualityMode === 'high'
        ? false
        : resolvedQuality === 'eco' || lowPower;

  const recipe = useMemo(
    () => resolveStudioEnvRecipe(theme, climate),
    [theme, climate]
  );

  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = recipe.exposure;
    gl.outputColorSpace = THREE.SRGBColorSpace;
  }, [gl, recipe.exposure]);

  // Single-frame procedural studio IBL bake (512px high-res urban sky reflections; ZERO external HDR fetches)
  const envResolution = isSoftware || isEco ? 128 : 512;

  return (
    <group name="studio-lookdev-rig">
      <Environment resolution={envResolution} frames={1}>
        {/* (a) Large overhead urban sky softbox for crisp automotive roof & hood clearcoat streaks */}
        <Lightformer
          form="rect"
          intensity={recipe.overheadIntensity * 1.15}
          color={recipe.overheadColor}
          position={[0, 16, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[34, 24, 1]}
        />
        {/* (b) Primary cool horizon sky-strip accentuating curved Model Y fenders & obsidian glazing */}
        <Lightformer
          form="rect"
          intensity={recipe.rimIntensity * 1.25}
          color={recipe.rimColor}
          position={[-16, 7.2, -12]}
          rotation={[0, Math.PI / 4, 0]}
          scale={[24, 4.2, 1]}
        />
        {/* (c) Opposite warm-champagne specular strip for balanced 360-deg clearcoat wrap */}
        <Lightformer
          form="rect"
          intensity={recipe.rimIntensity * 0.94}
          color={theme === 'dark' ? '#D8C7A4' : '#E8DFCE'}
          position={[18, 8.5, 11]}
          rotation={[0, -Math.PI * 0.72, 0]}
          scale={[22, 3.6, 1]}
        />
        {/* (d) Subtle ground bounce lifting lower rocker panels and gunmetal turbine rims */}
        <Lightformer
          form="rect"
          intensity={recipe.bounceIntensity}
          color={recipe.bounceColor}
          position={[0, -5, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[38, 38, 1]}
        />
      </Environment>

      <StudioPostFX isSoftware={isSoftware} isEco={isEco} theme={theme} />
    </group>
  );
}
