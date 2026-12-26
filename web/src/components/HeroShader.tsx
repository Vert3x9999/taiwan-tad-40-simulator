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

// Refined ultra-low-contrast architectural LiDAR dot-matrix elevation contours,
// subtle abstract Taiwan 66-degree offset axis + roundabout arc + micro-glyph matrix,
// and whisper-quiet coral-red micro-pings on cursor LiDAR scan radius.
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

  // Distance to line segment
  float sdSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
  }

  // Procedural micro-glyph pattern inside a cell (ASCII / LiDAR drafting ticks: dot, +, :, -)
  float microGlyph(vec2 localUv, float level) {
    vec2 q = abs(localUv - 0.5);
    if (level < 0.28) {
      return smoothstep(0.11, 0.05, length(localUv - 0.5));
    } else if (level < 0.54) {
      float hBar = step(q.y, 0.055) * step(q.x, 0.22);
      return hBar;
    } else if (level < 0.78) {
      float crossH = step(q.y, 0.05) * step(q.x, 0.24);
      float crossV = step(q.x, 0.05) * step(q.y, 0.24);
      return max(crossH, crossV);
    } else {
      float ring = abs(length(localUv - 0.5) - 0.22);
      return smoothstep(0.06, 0.02, ring);
    }
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    float aspect = res.x / res.y;

    // Aspect-corrected coordinates centered slightly right so left editorial title breathes
    vec2 p = (vUv - vec2(0.62, 0.50)) * vec2(aspect, 1.0);
    vec2 mouseP = (uMouse - vec2(0.62, 0.50)) * vec2(aspect, 1.0);
    float distMouse = length(p - mouseP);

    // Subtle slow architectural drift
    float t = uTime * 0.08;

    // 1. Elevation contour field (Taiwan urban topography / LiDAR scan rings)
    float elev = fbm(p * 1.45 + vec2(t * 0.25, -t * 0.18));
    float contourPhase = elev * 13.0;
    float contourLine = abs(fract(contourPhase) - 0.5);
    float contour = 1.0 - smoothstep(0.012, 0.048, contourLine);

    // 2. Quantized ASCII / LiDAR dot-matrix field
    float cellDensity = 42.0;
    vec2 gridCoord = p * cellDensity;
    vec2 cellId = floor(gridCoord);
    vec2 cellUv = fract(gridCoord);
    vec2 cellCenterP = (cellId + 0.5) / cellDensity;

    float cellElev = fbm(cellCenterP * 1.45 + vec2(t * 0.25, -t * 0.18));
    float glyph = microGlyph(cellUv, cellElev);

    // Subtle radial scan sweep from cursor or default focal anchor
    float scanDist = length(cellCenterP - mouseP);
    float scanWave = exp(-pow((scanDist - fract(uTime * 0.14) * 1.25) * 9.0, 2.0));
    float cursorHalo = exp(-distMouse * distMouse * 7.5) * uMouseActive;

    // 3. Abstract Taiwan intersection blueprint geometry:
    //    - Primary East-West arterial
    //    - 66-degree offset axis (cos 66° = 0.4067, sin 66° = 0.9135) with horizontal offset
    //    - Roundabout arc (r = 0.26)
    float mainAxisA = abs(p.y - 0.045);
    float mainAxisB = abs(p.y + 0.045);
    float mainCenter = abs(p.y);

    vec2 dir66 = vec2(0.4067, 0.9135);
    vec2 nrm66 = vec2(-dir66.y, dir66.x);
    // Offset north and south legs by 0.14 (representing 6.5m offset in abstract space)
    float legNorth = p.y > 0.0 ? abs(dot(p - vec2(0.08, 0.0), nrm66)) : 10.0;
    float legSouth = p.y < 0.0 ? abs(dot(p - vec2(-0.08, 0.0), nrm66)) : 10.0;
    float skewEdgeA = p.y > 0.0 ? abs(dot(p - vec2(0.08, 0.0), nrm66) - 0.042) : 10.0;
    float skewEdgeB = p.y < 0.0 ? abs(dot(p - vec2(-0.08, 0.0), nrm66) + 0.042) : 10.0;

    // Roundabout ring off to upper-right quadrant
    vec2 rbCenter = vec2(0.38, -0.14);
    float rbDist = length(p - rbCenter);
    float rbOuter = abs(rbDist - 0.235);
    float rbInner = abs(rbDist - 0.145);

    // Thin drafting strokes (anti-aliased in screen space)
    float px = 1.35 / res.y;
    float roadStrokes = 0.0;
    roadStrokes = max(roadStrokes, 1.0 - smoothstep(px * 0.6, px * 2.2, mainAxisA));
    roadStrokes = max(roadStrokes, 1.0 - smoothstep(px * 0.6, px * 2.2, mainAxisB));
    roadStrokes = max(roadStrokes, (1.0 - smoothstep(px * 0.5, px * 1.8, mainCenter)) * step(0.5, fract(p.x * 16.0)) * 0.65);
    roadStrokes = max(roadStrokes, (1.0 - smoothstep(px * 0.6, px * 2.2, legNorth)) * 0.85);
    roadStrokes = max(roadStrokes, (1.0 - smoothstep(px * 0.6, px * 2.2, legSouth)) * 0.85);
    roadStrokes = max(roadStrokes, (1.0 - smoothstep(px * 0.5, px * 1.8, skewEdgeA)) * 0.5);
    roadStrokes = max(roadStrokes, (1.0 - smoothstep(px * 0.5, px * 1.8, skewEdgeB)) * 0.5);
    roadStrokes = max(roadStrokes, (1.0 - smoothstep(px * 0.6, px * 2.2, rbOuter)) * 0.85);
    roadStrokes = max(roadStrokes, (1.0 - smoothstep(px * 0.6, px * 2.2, rbInner)) * 0.65);

    // Subtle 66-degree angular witness arc near origin
    float arcR = abs(length(p - vec2(0.08, 0.0)) - 0.16);
    float ang = atan(p.y, p.x - 0.08);
    float arcMask = step(0.0, ang) * step(ang, 1.152); // 0..66 deg
    float witnessArc = (1.0 - smoothstep(px * 0.5, px * 1.9, arcR)) * arcMask * 0.7;

    // 4. Whisper-quiet coral-red micro-pings at 4 key Taiwan conflict nodes
    vec2 node0 = vec2(0.08, 0.0);
    vec2 node1 = vec2(-0.08, 0.0);
    vec2 node2 = rbCenter + vec2(-0.19, 0.06);
    vec2 node3 = vec2(-0.34, 0.045);

    float pingSum = 0.0;
    float ehmiSum = 0.0;

    // Compute per-node dot + gentle expanding hairline ring
    for (int i = 0; i < 4; i++) {
      vec2 nd = i == 0 ? node0 : (i == 1 ? node1 : (i == 2 ? node2 : node3));
      float d = length(p - nd);
      float mouseBoost = 0.32 + 0.68 * exp(-length(nd - mouseP) * 3.2) * uMouseActive;
      float phase = fract(uTime * 0.24 + float(i) * 0.27);
      float ringR = 0.008 + phase * 0.055;
      float ring = (1.0 - smoothstep(px * 0.6, px * 2.2, abs(d - ringR))) * (1.0 - phase) * 0.75;
      float core = 1.0 - smoothstep(0.0045, 0.0095, d);
      if (i == 3) {
        ehmiSum += (core + ring * 0.75) * mouseBoost;
      } else {
        pingSum += (core + ring * 0.8) * mouseBoost;
      }
    }

    // Vignette & left-side readability falloff so hero typography stays ultra-clean
    float leftFade = smoothstep(0.08, 0.56, vUv.x);
    float edgeFade = smoothstep(1.05, 0.28, length((vUv - 0.5) * vec2(1.15, 1.25)));
    float fieldMask = mix(0.26, 1.0, leftFade) * (0.45 + 0.55 * edgeFade);

    // Subtle cursor LiDAR sweep ring
    float cursorRing = (1.0 - smoothstep(px * 0.7, px * 2.4, abs(distMouse - 0.15))) * uMouseActive * 0.22;

    // Compose ultra-low-contrast architectural palette
    float glyphAlpha = (uIsLight > 0.5 ? 0.075 : 0.085) * glyph * fieldMask * (0.65 + 0.45 * scanWave + 0.55 * cursorHalo);
    float contourAlpha = (uIsLight > 0.5 ? 0.06 : 0.055) * contour * fieldMask;
    float roadAlpha = (uIsLight > 0.5 ? 0.16 : 0.15) * (roadStrokes + witnessArc) * (0.45 + 0.55 * leftFade);

    vec3 col = uBg;
    col = mix(col, uMuted, clamp(contourAlpha, 0.0, 0.25));
    col = mix(col, uInk, clamp(glyphAlpha, 0.0, 0.22));
    col = mix(col, uInk, clamp(roadAlpha + cursorRing, 0.0, 0.30));
    col = mix(col, uEhmi, clamp(ehmiSum * (uIsLight > 0.5 ? 0.58 : 0.62), 0.0, 0.75));
    col = mix(col, uAlert, clamp(pingSum * (uIsLight > 0.5 ? 0.68 : 0.72), 0.0, 0.82));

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
    bg: new THREE.Color('#F7F6F2'),
    ink: new THREE.Color('#141416'),
    muted: new THREE.Color('#6D6B65'),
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
