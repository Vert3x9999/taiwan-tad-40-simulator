import { useEffect, useRef } from 'react';
import { DICT, useT } from '../i18n/dict';
import type { Locale, Point2D, RoadGeometry, ScenarioMeta, ThemeMode } from '../types/tad';

export interface ScenarioPreviewCanvasProps {
  theme: ThemeMode;
  scenario: ScenarioMeta | null;
  roadGeometry?: RoadGeometry | null;
  className?: string;
}

interface PreviewPalette {
  plate: string;
  asphalt: string;
  sidewalk: string;
  curb: string;
  markingPrimary: string;
  markingSecondary: string;
  metallic: string;
  redLine: string;
  alert: string;
  ehmi: string;
  textPrimary: string;
  textMuted: string;
  stallCounter: string;
  workTruckCab: string;
  sedanBody: string;
  coneBody: string;
  islandFill: string;
  islandCurb: string;
}

const PREVIEW_PALETTES: Record<ThemeMode, PreviewPalette> = {
  dark: {
    plate: '#25292E',
    asphalt: '#30353D',
    sidewalk: '#3A4049',
    curb: '#525862',
    markingPrimary: '#E3E1DA',
    markingSecondary: '#868B92',
    metallic: '#B49A6A',
    redLine: '#C4554C',
    alert: '#E05252',
    ehmi: '#DF7326',
    textPrimary: '#E9E8E3',
    textMuted: '#90949A',
    stallCounter: '#64594F',
    workTruckCab: '#6A7682',
    sedanBody: '#92969C',
    coneBody: '#DF7326',
    islandFill: '#2C3A31',
    islandCurb: '#494F57',
  },
  light: {
    plate: '#DDDAD1',
    asphalt: '#8B8E94',
    sidewalk: '#CECBC2',
    curb: '#A7A49B',
    markingPrimary: '#F3F1EB',
    markingSecondary: '#6F737A',
    metallic: '#A58C61',
    redLine: '#C23B3B',
    alert: '#C23B3B',
    ehmi: '#C45A14',
    textPrimary: '#282B2E',
    textMuted: '#62666B',
    stallCounter: '#7A6D60',
    workTruckCab: '#5A6673',
    sedanBody: '#6E7278',
    coneBody: '#C45A14',
    islandFill: '#9AA694',
    islandCurb: '#A7A49B',
  },
};

interface LaneSample {
  points: Point2D[];
  cumLen: number[];
  totalLen: number;
}

function precomputeLanes(roadGeometry: RoadGeometry | null | undefined): LaneSample[] {
  if (!roadGeometry?.lanes) return [];
  const out: LaneSample[] = [];
  for (const lane of roadGeometry.lanes) {
    const pts = lane.centerline;
    if (!pts || pts.length < 2) continue;
    const cumLen = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      cumLen.push(total);
    }
    if (total > 0.5) {
      out.push({ points: pts, cumLen, totalLen: total });
    }
  }
  return out;
}

function sampleAlongPolyline(lane: LaneSample, dist: number): Point2D {
  const d = ((dist % lane.totalLen) + lane.totalLen) % lane.totalLen;
  const { points, cumLen } = lane;
  for (let i = 0; i < cumLen.length - 1; i++) {
    if (d <= cumLen[i + 1] || i === cumLen.length - 2) {
      const seg = Math.max(cumLen[i + 1] - cumLen[i], 1e-5);
      const t = Math.max(0, Math.min(1, (d - cumLen[i]) / seg));
      return [
        points[i][0] + (points[i + 1][0] - points[i][0]) * t,
        points[i][1] + (points[i + 1][1] - points[i][1]) * t,
      ];
    }
  }
  return points[0];
}

export function ScenarioPreviewCanvas({
  theme,
  scenario,
  roadGeometry,
  className = '',
}: ScenarioPreviewCanvasProps) {
  const { t, locale } = useT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawNowRef = useRef<(() => void) | null>(null);
  const stateRef = useRef<{
    theme: ThemeMode;
    locale: Locale;
    scenario: ScenarioMeta | null;
    roadGeometry?: RoadGeometry | null;
  }>({ theme, locale, scenario, roadGeometry });
  stateRef.current = { theme, locale, scenario, roadGeometry };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cachedGeom: RoadGeometry | null | undefined = null;
    let cachedLanes: LaneSample[] = [];
    let isVisible = true;
    let rafId = 0;
    let startTime = performance.now();

    const syncSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(canvas.clientWidth, 1);
      const h = Math.max(canvas.clientHeight, 1);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      return { w, h, dpr };
    };

    const drawFrame = (now: number) => {
      const { w, h, dpr } = syncSize();
      const {
        theme: curTheme,
        locale: curLocale,
        scenario: curScenario,
        roadGeometry: curGeom,
      } = stateRef.current;
      const palette = PREVIEW_PALETTES[curTheme];
      const labels = DICT[curLocale];
      const elapsed = (now - startTime) * 0.001;

      if (curGeom !== cachedGeom) {
        cachedGeom = curGeom;
        cachedLanes = precomputeLanes(curGeom);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Clean Obsidian / Limestone architectural plate background
      ctx.fillStyle = palette.plate;
      ctx.fillRect(0, 0, w, h);

      if (!curGeom) {
        ctx.fillStyle = palette.textMuted;
        ctx.font = "11px 'JetBrains Mono', 'Noto Sans TC', ui-monospace, monospace";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          curScenario
            ? `${curScenario.code} · ${labels.previewLoadingGeom}`
            : labels.previewSelectPrompt,
          w * 0.5,
          h * 0.5
        );
        ctx.restore();
        return;
      }

      const { bounds } = curGeom;
      const spanX = Math.max(bounds.maxX - bounds.minX, 10);
      const spanY = Math.max(bounds.maxY - bounds.minY, 10);
      const pad = 26;
      const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
      const cxWorld = (bounds.minX + bounds.maxX) * 0.5;
      const cyWorld = (bounds.minY + bounds.maxY) * 0.5;

      // Map world (x, y) [North = +y] to Canvas 2D (px, py) [Down = +py]
      const toX = (wx: number) => w * 0.5 + (wx - cxWorld) * scale;
      const toY = (wy: number) => h * 0.5 - (wy - cyWorld) * scale;

      const tracePoly = (pts: Point2D[]) => {
        if (!pts || pts.length < 3) return;
        ctx.moveTo(toX(pts[0][0]), toY(pts[0][1]));
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(toX(pts[i][0]), toY(pts[i][1]));
        }
        ctx.closePath();
      };

      // 1. Pedestrian walkable sidewalks
      if (curGeom.pedestrian_walkable && curGeom.pedestrian_walkable.length > 0) {
        ctx.fillStyle = palette.sidewalk;
        ctx.strokeStyle = palette.curb;
        ctx.lineWidth = 1;
        for (const sw of curGeom.pedestrian_walkable) {
          if (sw.length < 3) continue;
          ctx.beginPath();
          tracePoly(sw);
          ctx.fill();
          ctx.stroke();
        }
      }

      // 2. Drivable polygon (with drivable_holes punched out via evenodd rule)
      if (curGeom.drivable_polygon && curGeom.drivable_polygon.length >= 3) {
        ctx.beginPath();
        tracePoly(curGeom.drivable_polygon);
        if (curGeom.drivable_holes) {
          for (const hole of curGeom.drivable_holes) {
            tracePoly(hole);
          }
        }
        ctx.fillStyle = palette.asphalt;
        ctx.fill('evenodd');
        ctx.strokeStyle = palette.curb;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      // 3. Forbidden zones (subtle coral wash + crisp 45° diagonal hatching)
      if (curGeom.forbidden_zones && curGeom.forbidden_zones.length > 0) {
        for (const fz of curGeom.forbidden_zones) {
          if (!fz.polygon || fz.polygon.length < 3) continue;
          ctx.save();
          ctx.beginPath();
          tracePoly(fz.polygon);
          ctx.fillStyle =
            curTheme === 'dark' ? 'rgba(224, 108, 98, 0.14)' : 'rgba(200, 67, 55, 0.12)';
          ctx.fill();
          ctx.clip();

          ctx.strokeStyle =
            curTheme === 'dark' ? 'rgba(224, 108, 98, 0.55)' : 'rgba(200, 67, 55, 0.55)';
          ctx.lineWidth = 1;
          const step = 6;
          ctx.beginPath();
          for (let d = -h; d < w + h; d += step) {
            ctx.moveTo(d, 0);
            ctx.lineTo(d - h, h);
          }
          ctx.stroke();
          ctx.restore();

          ctx.beginPath();
          tracePoly(fz.polygon);
          ctx.strokeStyle = palette.alert;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      // 4. Crosswalks
      for (const cw of curGeom.crosswalks ?? []) {
        const sw = cw.stripe_width || 0.4;
        const sg = cw.stripe_gap || 0.4;
        const pitch = sw + sg;
        const count = Math.max(1, Math.floor((cw.width + sg) / pitch));
        const totalSpan = count * sw + (count - 1) * sg;

        ctx.save();
        ctx.translate(toX(cw.x), toY(cw.y));
        ctx.rotate(-cw.heading);
        ctx.fillStyle =
          curTheme === 'dark' ? 'rgba(214, 210, 224, 0.72)' : 'rgba(61, 59, 55, 0.55)';
        for (let i = 0; i < count; i++) {
          const yOff = (-totalSpan * 0.5 + i * pitch) * scale;
          ctx.fillRect(
            -cw.length * 0.5 * scale,
            yOff,
            cw.length * scale,
            Math.max(1.2, sw * scale)
          );
        }
        ctx.restore();
      }

      // 5. Road markings
      for (const m of curGeom.markings ?? []) {
        if (!m.points || m.points.length < 2) continue;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(toX(m.points[0][0]), toY(m.points[0][1]));
        for (let i = 1; i < m.points.length; i++) {
          ctx.lineTo(toX(m.points[i][0]), toY(m.points[i][1]));
        }
        if (m.kind === 'dashed') {
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = palette.markingSecondary;
          ctx.lineWidth = 1;
        } else if (m.kind === 'red_line') {
          ctx.strokeStyle = palette.redLine;
          ctx.lineWidth = 1.4;
        } else if (m.kind === 'stop_line') {
          ctx.strokeStyle = palette.markingPrimary;
          ctx.lineWidth = 2;
        } else if (m.kind === 'gore_hatch') {
          ctx.strokeStyle = palette.alert;
          ctx.lineWidth = 1;
        } else {
          ctx.strokeStyle = palette.markingPrimary;
          ctx.lineWidth = 1.1;
        }
        ctx.stroke();
        ctx.restore();
      }

      // 6. Subtle lane centerlines + gently animated flow dots at 60fps
      for (let li = 0; li < cachedLanes.length; li++) {
        const lane = cachedLanes[li];
        ctx.beginPath();
        ctx.moveTo(toX(lane.points[0][0]), toY(lane.points[0][1]));
        for (let i = 1; i < lane.points.length; i++) {
          ctx.lineTo(toX(lane.points[i][0]), toY(lane.points[i][1]));
        }
        ctx.strokeStyle =
          curTheme === 'dark' ? 'rgba(124, 119, 142, 0.34)' : 'rgba(109, 107, 101, 0.32)';
        ctx.lineWidth = 1;
        ctx.stroke();

        const speedMps = 4.2 + (li % 3) * 0.7;
        const dotCount = Math.max(1, Math.min(3, Math.floor(lane.totalLen / 16)));
        for (let dIdx = 0; dIdx < dotCount; dIdx++) {
          const dist = elapsed * speedMps + (dIdx / dotCount) * lane.totalLen + li * 3.1;
          const [wx, wy] = sampleAlongPolyline(lane, dist);
          ctx.beginPath();
          ctx.arc(toX(wx), toY(wy), 2.1, 0, Math.PI * 2);
          ctx.fillStyle = dIdx === 0 && li === 0 ? palette.ehmi : palette.textPrimary;
          ctx.globalAlpha = dIdx === 0 && li === 0 ? 0.9 : 0.58;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // 7. Static props (stalls, umbrellas, cones, barriers, pillars, parked vehicles, islands, trees)
      for (const prop of curGeom.static_props ?? []) {
        ctx.save();
        ctx.translate(toX(prop.x), toY(prop.y));
        ctx.rotate(-prop.heading);

        if (prop.type === 'umbrella') {
          const r = (prop.radius ?? 1.2) * scale;
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const ang = (k / 8) * Math.PI * 2;
            const px = Math.cos(ang) * r;
            const py = Math.sin(ang) * r;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fillStyle =
            curTheme === 'dark' ? 'rgba(166, 94, 84, 0.55)' : 'rgba(181, 88, 75, 0.48)';
          ctx.fill();
          ctx.strokeStyle = palette.markingPrimary;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        } else if (prop.type === 'tree') {
          const r = Math.max(3, (prop.radius ?? 1.4) * scale);
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fillStyle = palette.islandFill;
          ctx.fill();
          ctx.strokeStyle = palette.islandCurb;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        } else if (prop.type === 'cone' || prop.type === 'convex_mirror') {
          const r = Math.max(2.2, (prop.width ?? 0.38) * 0.55 * scale);
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fillStyle = prop.type === 'cone' ? palette.coneBody : palette.ehmi;
          ctx.fill();
        } else if (prop.type === 'island') {
          if (prop.radius && prop.radius > 0) {
            ctx.beginPath();
            ctx.arc(0, 0, prop.radius * scale, 0, Math.PI * 2);
            ctx.fillStyle = palette.islandFill;
            ctx.fill();
            ctx.strokeStyle = palette.islandCurb;
            ctx.lineWidth = 1.4;
            ctx.stroke();
          } else {
            const lw = (prop.length ?? 4) * scale;
            const ww = (prop.width ?? 2) * scale;
            ctx.fillStyle = palette.islandFill;
            ctx.fillRect(-lw * 0.5, -ww * 0.5, lw, ww);
          }
        } else {
          const lw =
            (prop.length ??
              (prop.type === 'work_truck' || prop.type === 'garbage_truck'
                ? 5.1
                : prop.type === 'bus'
                ? 11.5
                : prop.type === 'stall' || prop.type === 'night_stall'
                ? 2.5
                : prop.type === 'arcade_pillar' || prop.type === 'garage_pillar'
                ? 0.7
                : 4.55)) * scale;
          const ww =
            (prop.width ??
              (prop.type === 'stall' || prop.type === 'night_stall'
                ? 1.4
                : prop.type === 'arcade_pillar' || prop.type === 'garage_pillar'
                ? 0.7
                : prop.type === 'jersey_barrier' ||
                  prop.type === 'sound_wall' ||
                  prop.type === 'guardrail' ||
                  prop.type === 'barricade'
                ? 0.65
                : 1.9)) * scale;
          ctx.fillStyle =
            prop.type === 'stall' || prop.type === 'night_stall'
              ? palette.stallCounter
              : prop.type === 'work_truck' || prop.type === 'bus' || prop.type === 'garbage_truck'
              ? palette.workTruckCab
              : prop.type === 'jersey_barrier' ||
                prop.type === 'sound_wall' ||
                prop.type === 'arcade_pillar' ||
                prop.type === 'garage_pillar' ||
                prop.type === 'guardrail' ||
                prop.type === 'barricade'
              ? palette.curb
              : palette.sedanBody;
          ctx.fillRect(-lw * 0.5, -ww * 0.5, lw, ww);
          ctx.strokeStyle = palette.curb;
          ctx.lineWidth = 0.8;
          ctx.strokeRect(-lw * 0.5, -ww * 0.5, lw, ww);
        }
        ctx.restore();
      }

      // 8. Champagne-gold architectural scale bar (10m) & CAD corner caption
      const barMeters = spanX > 36 ? 10 : 5;
      const barPx = barMeters * scale;
      const bx = 14;
      const by = h - 14;
      ctx.strokeStyle = palette.metallic;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(bx, by - 4);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx + barPx, by);
      ctx.lineTo(bx + barPx, by - 4);
      ctx.stroke();

      ctx.fillStyle = palette.metallic;
      ctx.font = "10px 'JetBrains Mono', 'Noto Sans TC', ui-monospace, monospace";
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${barMeters}.0 m`, bx + barPx + 6, by + 2);

      ctx.fillStyle = palette.textMuted;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(
        `${curScenario?.code ?? ''} · ${labels.previewScaleTag}`,
        w - 12,
        10
      );

      ctx.restore();
    };

    const loop = (now: number) => {
      drawFrame(now);
      if (isVisible) {
        rafId = window.requestAnimationFrame(loop);
      } else {
        rafId = 0;
      }
    };

    const start = () => {
      if (!rafId && isVisible) {
        startTime = performance.now();
        rafId = window.requestAnimationFrame(loop);
      }
    };

    const stop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        isVisible = Boolean(entries[0]?.isIntersecting);
        if (isVisible) start();
        else stop();
      },
      { threshold: 0.01 }
    );
    io.observe(canvas);

    const ro = new ResizeObserver(() => {
      drawFrame(performance.now());
    });
    ro.observe(canvas);

    drawNowRef.current = () => drawFrame(performance.now());
    drawFrame(performance.now());
    start();

    return () => {
      stop();
      drawNowRef.current = null;
      io.disconnect();
      ro.disconnect();
    };
  }, []);

  // Re-paint immediately when theme/locale/scenario/roadGeometry changes (0ms lag)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.dataset.scenario = scenario?.code ?? '';
    }
    drawNowRef.current?.();
  }, [theme, locale, scenario, roadGeometry]);

  return (
    <canvas
      ref={canvasRef}
      className={`block h-full w-full ${className}`}
      aria-label={
        scenario
          ? `${scenario.code} ${t('previewCanvasAriaSuffix')}`
          : t('previewCanvasAriaFallback')
      }
    />
  );
}
