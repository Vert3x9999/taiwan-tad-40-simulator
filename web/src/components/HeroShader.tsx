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

// Refined ultra-low-contrast architectural topographic contours + restrained road corridor silhouette.
// Strictly ZERO red/amber dots, ZERO concentric radar rings, and ZERO stray branching lines.
const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uMouse;      // normalized 0..1 screen coords
  uniform float uMouseActive;
  uniform vec3 uBg;
  uniform vec3 uInk;
  uniform vec3 uMuted;
  uniform vec3 uAlert;
  uniform vec3 uEhmi;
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

    // Aspect-corrected coordinates shifted right so left editorial headline breathes effortlessly
    vec2 p = (vUv - vec2(0.68, 0.50)) * vec2(aspect, 1.0);
    vec2 mouseP = (uMouse - vec2(0.68, 0.50)) * vec2(aspect, 1.0);
    float distMouse = length(p - mouseP);

    // Slow calm topographic drift
    float t = uTime * 0.06;

    // 1. Topographic elevation contours (primary & secondary isolines, zero dots/circles)
    float elev = fbm(p * 1.35 + vec2(t * 0.22, -t * 0.14));
    float contourPhase = elev * 12.0;
    float contourLine = abs(fract(contourPhase) - 0.5);
    float contourFine = 1.0 - smoothstep(0.012, 0.044, contourLine);

    float majorPhase = elev * 4.0;
    float majorLine = abs(fract(majorPhase) - 0.5);
    float contourMajor = 1.0 - smoothstep(0.008, 0.032, majorLine);

    // 2. Restrained architectural road-corridor silhouette (clean straight arterial + gentle right curve, no stray rays)
    float px = 1.35 / res.y;
    float corridorCurve = 0.06 * sin(p.x * 1.65 - 0.35);
    float dRoad = p.y - corridorCurve;
    float roadFill = 1.0 - smoothstep(0.056, 0.062, abs(dRoad));
    float roadEdgeA = 1.0 - smoothstep(px * 0.6, px * 2.1, abs(dRoad - 0.058));
    float roadEdgeB = 1.0 - smoothstep(px * 0.6, px * 2.1, abs(dRoad + 0.058));
    float centerDash = (1.0 - smoothstep(px * 0.5, px * 1.8, abs(dRoad))) * step(0.48, fract(p.x * 14.0)) * 0.55;
    float roadSilhouette = max(max(roadEdgeA, roadEdgeB), centerDash);

    // Subtle soft cursor luminance breath (no circle ring)
    float cursorBreath = exp(-distMouse * distMouse * 5.0) * uMouseActive * 0.18;

    // Strong left-side readability falloff: <= 0.12 contrast under the main title/subtitle zone
    float leftFade = smoothstep(0.18, 0.68, vUv.x);
    float edgeFade = smoothstep(1.08, 0.28, length((vUv - 0.5) * vec2(1.12, 1.22)));
    float fieldMask = mix(0.10, 1.0, leftFade) * (0.48 + 0.52 * edgeFade);

    // Compose calm low-contrast architectural palette
    float contourAlpha = (uIsLight > 0.5 ? 0.10 : 0.075) * (contourFine * 0.62 + contourMajor * 0.72) * fieldMask * (1.0 + cursorBreath);
    float roadFillAlpha = (uIsLight > 0.5 ? 0.035 : 0.032) * roadFill * leftFade * edgeFade;
    float roadLineAlpha = (uIsLight > 0.5 ? 0.11 : 0.095) * roadSilhouette * leftFade * edgeFade;

    vec3 col = uBg;
    col = mix(col, uMuted, clamp(contourAlpha, 0.0, 0.16));
    col = mix(col, uInk, clamp(roadFillAlpha, 0.0, 0.05));
    col = mix(col, uInk, clamp(roadLineAlpha, 0.0, 0.14));

    gl_FragColor = vec4(col, 1.0);
  }
`;

const THEME_COLORS = {
  dark: {
    bg: new THREE.Color('#0B0A10'),
    ink: new THREE.Color('#EDEAF4'),
    muted: new THREE.Color('#7C778E'),
    alert: new THREE.Color('#E06C62'),
    ehmi: new THREE.Color('#D99B52'),
    isLight: 0.0,
  },
  light: {
    bg: new THREE.Color('#ECEFF3'),
    ink: new THREE.Color('#111827'),
    muted: new THREE.Color('#475569'),
    alert: new THREE.Color('#C84337'),
    ehmi: new THREE.Color('#B87A2B'),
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
      uAlert: { value: initPalette.alert.clone() },
      uEhmi: { value: initPalette.ehmi.clone() },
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

      // Smooth cursor & palette interpolation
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
      uniforms.uAlert.value.lerp(targetPalette.alert, themeLerp);
      uniforms.uEhmi.value.lerp(targetPalette.ehmi, themeLerp);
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

    // Snap colors immediately when theme toggles if hidden or on first frame after toggle
    triggerRenderRef.current = () => {
      const p = THEME_COLORS[themeRef.current];
      uniforms.uBg.value.copy(p.bg);
      uniforms.uInk.value.copy(p.ink);
      uniforms.uMuted.value.copy(p.muted);
      uniforms.uAlert.value.copy(p.alert);
      uniforms.uEhmi.value.copy(p.ehmi);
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

    // IntersectionObserver pauses requestAnimationFrame completely off-screen (0% GPU)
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

    // Synchronous initial paint so headless screenshots never capture a blank frame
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
