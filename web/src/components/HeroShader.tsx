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

// Transparent Automotive Vehicle Dynamics Engineering Overlay:
// Renders ONLY crisp curved multi-lane geometry, flowing centerline trajectory,
// braking-distance ticks & restrained champagne-gold forward ADAS scan arcs
// directly over the real Portoro Black Marble / Calacatta Oro Marble slab beneath.
const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uMouse;
  uniform float uMouseActive;
  uniform vec3 uMuted;
  uniform vec3 uMetallic;
  uniform vec3 uAccent;
  uniform float uIsLight;

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    float aspect = res.x / res.y;

    // Anchor automotive engineering geometry to right/diagonal zone so left headline stays serene
    vec2 p = (vUv - vec2(0.70, 0.50)) * vec2(aspect, 1.0);
    vec2 mouseP = (uMouse - vec2(0.70, 0.50)) * vec2(aspect, 1.0);
    float distMouse = length(p - mouseP);

    // 1. Precision automotive road & lane geometry (gentle clothoid S-curve)
    float curveX = 0.075 * sin(p.y * 2.05 + 0.30) + 0.028 * cos(p.y * 1.15 - 0.15);
    float dCenter = abs(p.x - curveX);
    float dInnerL = abs(p.x - (curveX - 0.145));
    float dInnerR = abs(p.x - (curveX + 0.145));
    float dShoulderR = abs(p.x - (curveX + 0.275)); // 3.00m rightmost shoulder proportion

    float solidRails =
      (1.0 - smoothstep(0.0011, 0.0034, dInnerL)) +
      (1.0 - smoothstep(0.0011, 0.0034, dInnerR)) +
      (1.0 - smoothstep(0.0010, 0.0028, dShoulderR)) * 0.65;

    // Flowing dashed lane centerline
    float dashPhase = fract((p.y - uTime * 0.07) * 6.0);
    float dashMask = smoothstep(0.08, 0.15, dashPhase) * (1.0 - smoothstep(0.46, 0.54, dashPhase));
    float centerDash = (1.0 - smoothstep(0.0012, 0.0036, dCenter)) * dashMask;

    // Braking-distance measurement ticks along outer edge
    float tickPhase = fract((p.y + 0.5) * 10.0);
    float tickLine = 1.0 - smoothstep(0.015, 0.045, abs(tickPhase - 0.5));
    float tickBand = smoothstep(0.14, 0.15, p.x - curveX) * (1.0 - smoothstep(0.185, 0.195, p.x - curveX));
    float ticks = tickLine * tickBand;

    float leftFade = smoothstep(0.36, 0.72, vUv.x);
    float vertFade = smoothstep(0.58, 0.10, abs(p.y));
    float laneMask = leftFade * vertFade;
    float cursorBreath = exp(-distMouse * distMouse * 5.0) * uMouseActive * 0.22;

    // 2. Restrained forward ADAS schematic FOV wedge (brushed champagne gold)
    vec2 sensorOrigin = vec2(curveX, -0.34);
    vec2 sp = p - sensorOrigin;
    float rSensor = length(sp);
    float fwdCos = sp.y / max(rSensor, 0.0001);
    float wedgeAngle = smoothstep(0.83, 0.91, fwdCos);
    float sweep1 = mod(uTime * 0.105, 0.68) + 0.14;
    float sweep2 = mod(uTime * 0.105 + 0.34, 0.68) + 0.14;
    float arc1 = (1.0 - smoothstep(0.0013, 0.0040, abs(rSensor - sweep1))) * (1.0 - smoothstep(0.52, 0.82, sweep1));
    float arc2 = (1.0 - smoothstep(0.0013, 0.0040, abs(rSensor - sweep2))) * (1.0 - smoothstep(0.52, 0.82, sweep2));
    float fovArcs = clamp(arc1 + arc2, 0.0, 1.0) * wedgeAngle * laneMask;

    float railA = (uIsLight > 0.5 ? 0.15 : 0.13) * clamp(solidRails, 0.0, 1.0) * laneMask * (1.0 + cursorBreath);
    float goldA = (uIsLight > 0.5 ? 0.18 : 0.16) * clamp(fovArcs + ticks * 0.75, 0.0, 1.0) * laneMask;
    float dashA = (uIsLight > 0.5 ? 0.15 : 0.14) * centerDash * laneMask;

    float totalA = clamp(railA + goldA + dashA, 0.0, 0.32);
    vec3 col = (uMuted * railA + uMetallic * goldA + uAccent * dashA) / max(railA + goldA + dashA, 0.0001);

    gl_FragColor = vec4(col, totalA);
  }
`;

const THEME_COLORS = {
  dark: {
    muted: new THREE.Color('#8F8D87'),
    metallic: new THREE.Color('#D1B987'),
    accent: new THREE.Color('#DF7326'),
    isLight: 0.0,
  },
  light: {
    muted: new THREE.Color('#62615B'),
    metallic: new THREE.Color('#91764D'),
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
      alpha: true,
      premultipliedAlpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setClearColor(0x000000, 0);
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
      uMouse: { value: new THREE.Vector2(0.70, 0.48) },
      uMouseActive: { value: 0.35 },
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
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const quad = new THREE.Mesh(geometry, material);
    scene.add(quad);

    const targetMouse = new THREE.Vector2(0.70, 0.48);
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
