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

// Linear / Vercel-grade restrained architectural backdrop:
// 1) Ultra-low-contrast topographic isolines (<= 0.065)
// 2) Subtle right-side TAD lane trajectory hairlines & clipped forward LiDAR scan arcs
// Strictly ZERO red dots, ZERO full concentric radar circles, ZERO stray radial spokes, ZERO red cones.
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

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.02 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    float aspect = res.x / res.y;

    // Aspect-corrected space anchored right of center so left headline breathes completely cleanly
    vec2 p = (vUv - vec2(0.70, 0.50)) * vec2(aspect, 1.0);
    vec2 mouseP = (uMouse - vec2(0.70, 0.50)) * vec2(aspect, 1.0);
    float distMouse = length(p - mouseP);

    float t = uTime * 0.05;

    // 1. Calm topographic contour hairlines (<= 0.065)
    float elev = fbm(p * 1.25 + vec2(t * 0.18, -t * 0.10));
    float contourFine = 1.0 - smoothstep(0.010, 0.034, abs(fract(elev * 10.5) - 0.5));
    float contourMajor = 1.0 - smoothstep(0.007, 0.025, abs(fract(elev * 3.5) - 0.5));

    float cursorBreath = exp(-distMouse * distMouse * 5.0) * uMouseActive * 0.14;

    // Strict left-zone readability mask so hero typography stays completely pure
    float leftFade = smoothstep(0.28, 0.72, vUv.x);
    float edgeFade = smoothstep(1.08, 0.24, length((vUv - 0.5) * vec2(1.12, 1.22)));
    float fieldMask = mix(0.04, 1.0, leftFade) * (0.45 + 0.55 * edgeFade);

    float contourAlpha = (uIsLight > 0.5 ? 0.065 : 0.058)
      * (contourFine * 0.50 + contourMajor * 0.75)
      * fieldMask
      * (1.0 + cursorBreath);

    // 2. Restrained TAD lane trajectory linework (smooth curving parallel lane guides on right side)
    // Gentle S-curve lane centerline x = centerCurve(y)
    float curveX = 0.08 * sin(p.y * 2.15 + 0.35) + 0.03 * cos(p.y * 1.1 - 0.2);
    float dLaneCenter = abs(p.x - curveX);
    float dLaneLeft = abs(p.x - (curveX - 0.145));
    float dLaneRight = abs(p.x - (curveX + 0.145));

    float solidRails =
      (1.0 - smoothstep(0.0014, 0.0042, dLaneLeft)) +
      (1.0 - smoothstep(0.0014, 0.0042, dLaneRight));

    // Delicate flowing dashed center trajectory (subtle forward flow)
    float dashPhase = fract((p.y - uTime * 0.09) * 6.5);
    float dashMask = smoothstep(0.08, 0.16, dashPhase) * (1.0 - smoothstep(0.48, 0.56, dashPhase));
    float centerDash = (1.0 - smoothstep(0.0015, 0.0045, dLaneCenter)) * dashMask;

    float laneVertFade = smoothstep(0.58, 0.12, abs(p.y));
    float laneMask = smoothstep(0.36, 0.68, vUv.x) * laneVertFade;

    float railAlpha = (uIsLight > 0.5 ? 0.095 : 0.085) * clamp(solidRails, 0.0, 1.0) * laneMask;
    float dashAlpha = (uIsLight > 0.5 ? 0.135 : 0.125) * centerDash * laneMask;

    // 3. Understated forward-clipped LiDAR scan arcs (forward +-32 deg wedge ONLY, zero full circles/dots)
    vec2 lidarOrigin = vec2(curveX, -0.34);
    vec2 lp = p - lidarOrigin;
    float rLidar = length(lp);
    // Forward axis is +Y; cos(angle) = lp.y / rLidar
    float fwdCos = lp.y / max(rLidar, 0.0001);
    float arcAngleMask = smoothstep(0.80, 0.90, fwdCos); // strictly forward +-36 deg fan

    float sweep1 = mod(uTime * 0.14, 0.72) + 0.14;
    float sweep2 = mod(uTime * 0.14 + 0.36, 0.72) + 0.14;
    float arc1 = (1.0 - smoothstep(0.0016, 0.0050, abs(rLidar - sweep1))) * (1.0 - smoothstep(0.55, 0.86, sweep1));
    float arc2 = (1.0 - smoothstep(0.0016, 0.0050, abs(rLidar - sweep2))) * (1.0 - smoothstep(0.55, 0.86, sweep2));
    float lidarArcAlpha = (uIsLight > 0.5 ? 0.09 : 0.085) * clamp(arc1 + arc2, 0.0, 1.0) * arcAngleMask * laneMask;

    vec3 col = uBg;
    col = mix(col, uMuted, clamp(contourAlpha, 0.0, 0.07));
    col = mix(col, uMuted, clamp(railAlpha, 0.0, 0.10));
    col = mix(col, uAccent, clamp(dashAlpha + lidarArcAlpha, 0.0, 0.15));

    gl_FragColor = vec4(col, 1.0);
  }
`;

const THEME_COLORS = {
  dark: {
    bg: new THREE.Color('#0A0B0E'),
    ink: new THREE.Color('#F4F4F5'),
    muted: new THREE.Color('#A1A1AA'),
    accent: new THREE.Color('#38BDF8'),
    isLight: 0.0,
  },
  light: {
    bg: new THREE.Color('#F7F8FA'),
    ink: new THREE.Color('#0F172A'),
    muted: new THREE.Color('#475569'),
    accent: new THREE.Color('#0369A1'),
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
      uMouse: { value: new THREE.Vector2(0.66, 0.48) },
      uMouseActive: { value: 0.35 },
      uBg: { value: initPalette.bg.clone() },
      uInk: { value: initPalette.ink.clone() },
      uMuted: { value: initPalette.muted.clone() },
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

    const targetMouse = new THREE.Vector2(0.66, 0.48);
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
