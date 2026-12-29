import { useEffect, useRef } from 'react';
import * as THREE from 'three';

export interface HeroShaderProps {
  theme: 'dark' | 'light';
  className?: string;
}

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Automotive Vehicle Dynamics & Obsidian/Limestone Architectural Backdrop:
// 1) Tactile micro-mineral grain baked cleanly into Obsidian (#222529) / Limestone (#E5E2DA)
// 2) Parallel multi-lane road geometry, flowing centerline dashes & turning-radius clothoid ticks
// 3) Restrained forward ADAS FOV wedge in champagne gold (<= 0.11 alpha)
// 4) Single ultra-faint diagonal obsidian mineral vein in Dark mode (<= 0.05 alpha)
// Strictly ZERO topographic dominance, ZERO blue tint, ZERO neon glow, ZERO red dots.
const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uMouse;
  uniform float uMouseActive;
  uniform vec3 uBg;
  uniform vec3 uInk;
  uniform vec3 uMuted;
  uniform vec3 uMetallic;
  uniform vec3 uAccent;
  uniform float uIsLight;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    float aspect = res.x / res.y;

    // Anchor automotive engineering geometry to right/diagonal zone so left headline stays serene
    vec2 p = (vUv - vec2(0.68, 0.50)) * vec2(aspect, 1.0);
    vec2 mouseP = (uMouse - vec2(0.68, 0.50)) * vec2(aspect, 1.0);
    float distMouse = length(p - mouseP);

    // 1. Subtle micro-mineral stone grain (1.4% amplitude)
    float grain = (hash21(floor(vUv * res * 0.55)) - 0.5) * 0.022;

    // 2. Precision automotive road & lane geometry (gentle clothoid S-curve)
    float curveX = 0.075 * sin(p.y * 2.05 + 0.30) + 0.028 * cos(p.y * 1.15 - 0.15);
    float dCenter = abs(p.x - curveX);
    float dInnerL = abs(p.x - (curveX - 0.145));
    float dInnerR = abs(p.x - (curveX + 0.145));
    float dShoulderR = abs(p.x - (curveX + 0.275)); // 3.00m rightmost shoulder proportion

    float solidRails =
      (1.0 - smoothstep(0.0012, 0.0036, dInnerL)) +
      (1.0 - smoothstep(0.0012, 0.0036, dInnerR)) +
      (1.0 - smoothstep(0.0010, 0.0030, dShoulderR)) * 0.65;

    // Flowing dashed lane centerline
    float dashPhase = fract((p.y - uTime * 0.075) * 6.2);
    float dashMask = smoothstep(0.08, 0.15, dashPhase) * (1.0 - smoothstep(0.46, 0.54, dashPhase));
    float centerDash = (1.0 - smoothstep(0.0013, 0.0038, dCenter)) * dashMask;

    // Braking-distance horizontal measurement ticks along outer edge
    float tickPhase = fract((p.y + 0.5) * 10.0);
    float tickLine = 1.0 - smoothstep(0.015, 0.045, abs(tickPhase - 0.5));
    float tickBand = smoothstep(0.14, 0.15, p.x - curveX) * (1.0 - smoothstep(0.185, 0.195, p.x - curveX));
    float ticks = tickLine * tickBand;

    // Crisp architectural coordinate crosshair grid (very faint, 0.03 alpha)
    vec2 gridUv = fract(p * 4.5);
    float gLine = (1.0 - smoothstep(0.004, 0.012, abs(gridUv.x - 0.5))) *
                  (1.0 - smoothstep(0.06, 0.09, abs(gridUv.y - 0.5))) +
                  (1.0 - smoothstep(0.004, 0.012, abs(gridUv.y - 0.5))) *
                  (1.0 - smoothstep(0.06, 0.09, abs(gridUv.x - 0.5)));

    float leftFade = smoothstep(0.32, 0.68, vUv.x);
    float vertFade = smoothstep(0.58, 0.10, abs(p.y));
    float laneMask = leftFade * vertFade;
    float cursorBreath = exp(-distMouse * distMouse * 5.0) * uMouseActive * 0.18;

    // 3. Restrained forward ADAS schematic FOV wedge (champagne metallic)
    vec2 sensorOrigin = vec2(curveX, -0.34);
    vec2 sp = p - sensorOrigin;
    float rSensor = length(sp);
    float fwdCos = sp.y / max(rSensor, 0.0001);
    float wedgeAngle = smoothstep(0.82, 0.90, fwdCos);
    float sweep1 = mod(uTime * 0.11, 0.68) + 0.14;
    float sweep2 = mod(uTime * 0.11 + 0.34, 0.68) + 0.14;
    float arc1 = (1.0 - smoothstep(0.0014, 0.0042, abs(rSensor - sweep1))) * (1.0 - smoothstep(0.52, 0.82, sweep1));
    float arc2 = (1.0 - smoothstep(0.0014, 0.0042, abs(rSensor - sweep2))) * (1.0 - smoothstep(0.52, 0.82, sweep2));
    float fovArcs = clamp(arc1 + arc2, 0.0, 1.0) * wedgeAngle * laneMask;

    // 4. Single ultra-faint obsidian mineral diagonal vein (Dark mode ONLY, <= 0.05 alpha)
    float veinWave = noise(p * 2.2 + vec2(0.4, -0.3)) * 0.12;
    float veinDist = abs((p.x * 0.58 - p.y * 0.82) + 0.16 + veinWave);
    float veinLine = (1.0 - smoothstep(0.002, 0.011, veinDist)) * (1.0 - uIsLight) * smoothstep(0.24, 0.72, vUv.x);

    float railAlpha = (uIsLight > 0.5 ? 0.105 : 0.095) * clamp(solidRails, 0.0, 1.0) * laneMask * (1.0 + cursorBreath);
    float tickAlpha = (uIsLight > 0.5 ? 0.11 : 0.10) * clamp(ticks + gLine * 0.35, 0.0, 1.0) * laneMask;
    float metallicAlpha = clamp((uIsLight > 0.5 ? 0.11 : 0.10) * fovArcs + veinLine * 0.05 + tickAlpha, 0.0, 0.13);
    float dashAlpha = (uIsLight > 0.5 ? 0.12 : 0.11) * centerDash * laneMask;

    vec3 col = uBg + vec3(grain);
    col = mix(col, uMuted, clamp(railAlpha, 0.0, 0.11));
    col = mix(col, uMetallic, metallicAlpha);
    col = mix(col, uAccent, clamp(dashAlpha, 0.0, 0.12));

    gl_FragColor = vec4(col, 1.0);
  }
`;

const THEME_COLORS = {
  dark: {
    bg: new THREE.Color('#222529'),
    ink: new THREE.Color('#E9E8E3'),
    muted: new THREE.Color('#90949A'),
    metallic: new THREE.Color('#B49A6A'),
    accent: new THREE.Color('#DF7326'),
    isLight: 0.0,
  },
  light: {
    bg: new THREE.Color('#E5E2DA'),
    ink: new THREE.Color('#282B2E'),
    muted: new THREE.Color('#62666B'),
    metallic: new THREE.Color('#A58C61'),
    accent: new THREE.Color('#C45A14'),
    isLight: 1.0,
  },
};

export function HeroShader({ theme, className = '' }: HeroShaderProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<'dark' | 'light'>(theme);
  const triggerRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    themeRef.current = theme;
    triggerRenderRef.current?.();
  }, [theme]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const initPalette = THEME_COLORS[themeRef.current];
    const uniforms = {
      uTime: { value: 0 },
      uResolution: { value: new THREE.Vector2(container.clientWidth || 1440, container.clientHeight || 900) },
      uMouse: { value: new THREE.Vector2(0.68, 0.48) },
      uMouseActive: { value: 0.35 },
      uBg: { value: initPalette.bg.clone() },
      uInk: { value: initPalette.ink.clone() },
      uMuted: { value: initPalette.muted.clone() },
      uMetallic: { value: initPalette.metallic.clone() },
      uAccent: { value: initPalette.accent.clone() },
      uIsLight: { value: initPalette.isLight },
    };

    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms,
      depthWrite: false,
      depthTest: false,
    });
    const quad = new THREE.Mesh(geometry, material);
    scene.add(quad);

    const targetMouse = new THREE.Vector2(0.68, 0.48);
    let targetMouseActive = 0.35;

    const resize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      renderer.setSize(w, h, false);
      uniforms.uResolution.value.set(w, h);
      renderer.render(scene, camera);
    };
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = 1.0 - (e.clientY - rect.top) / rect.height;
      targetMouse.set(THREE.MathUtils.clamp(nx, 0, 1), THREE.MathUtils.clamp(ny, 0, 1));
      targetMouseActive = 1.0;
    };

    const handlePointerLeave = () => {
      targetMouseActive = 0.35;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    container.addEventListener('pointerleave', handlePointerLeave);

    let isVisible = true;
    let rafId = 0;
    let lastTime = performance.now();

    const renderFrame = (now: number) => {
      const dt = Math.min((now - lastTime) * 0.001, 0.05);
      lastTime = now;

      uniforms.uTime.value += dt;

      const mouseLerp = 1 - Math.exp(-dt * 6.0);
      uniforms.uMouse.value.lerp(targetMouse, mouseLerp);
      uniforms.uMouseActive.value = THREE.MathUtils.lerp(
        uniforms.uMouseActive.value,
        targetMouseActive,
        1 - Math.exp(-dt * 3.5)
      );

      const targetPalette = THEME_COLORS[themeRef.current];
      const themeLerp = 1 - Math.exp(-dt * 9.0);
      uniforms.uBg.value.lerp(targetPalette.bg, themeLerp);
      uniforms.uInk.value.lerp(targetPalette.ink, themeLerp);
      uniforms.uMuted.value.lerp(targetPalette.muted, themeLerp);
      uniforms.uMetallic.value.lerp(targetPalette.metallic, themeLerp);
      uniforms.uAccent.value.lerp(targetPalette.accent, themeLerp);
      uniforms.uIsLight.value = THREE.MathUtils.lerp(
        uniforms.uIsLight.value,
        targetPalette.isLight,
        themeLerp
      );

      renderer.render(scene, camera);

      if (isVisible) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        rafId = 0;
      }
    };

    triggerRenderRef.current = () => {
      const p = THEME_COLORS[themeRef.current];
      uniforms.uBg.value.copy(p.bg);
      uniforms.uInk.value.copy(p.ink);
      uniforms.uMuted.value.copy(p.muted);
      uniforms.uMetallic.value.copy(p.metallic);
      uniforms.uAccent.value.copy(p.accent);
      uniforms.uIsLight.value = p.isLight;
      renderer.render(scene, camera);
    };

    const startLoop = () => {
      if (!rafId && isVisible) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        isVisible = Boolean(entry && entry.isIntersecting);
        if (isVisible) {
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.01 }
    );
    intersectionObserver.observe(container);

    renderer.render(scene, camera);
    startLoop();

    return () => {
      stopLoop();
      triggerRenderRef.current = null;
      intersectionObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full overflow-hidden ${className}`}
    />
  );
}
