import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSimStore } from '../store/simStore';
import type { ProjectedHudAnnotation, ThemeMode } from '../types/tad';

export interface SafeAreaHudOverlayProps {
  /** Optional theme hint; styling also follows CSS dual-theme tokens automatically. */
  theme?: ThemeMode;
  /** Optional visibility override (defaults to overlays.meters in simStore). */
  visible?: boolean;
  /** Safe-area inset from all 4 canvas edges in CSS pixels (default 24). */
  safeInset?: number;
}

interface BoxLayout {
  id: string;
  text: string;
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  clamped: boolean;
  edgeOpacity: number;
}

const DEFAULT_SAFE_INSET = 24;
const LABEL_GAP = 6;
const DEFAULT_LABEL_HEIGHT = 22;

function estimateLabelWidth(text: string, maxW: number): number {
  let w = 22; // generous horizontal padding + left border + letter-spacing margin (prevents right-edge clipping before first measure!)
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // Conservative CJK full-width vs ASCII monospace 11px width
    w += code > 0x2e80 ? 12.6 : 7.4;
  }
  return Math.min(Math.ceil(w), maxW);
}

function clamp(v: number, lo: number, hi: number): number {
  if (hi < lo) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function boxesOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  pad = 0
): boolean {
  return (
    a.x < b.x + b.w + pad &&
    a.x + a.w + pad > b.x &&
    a.y < b.y + b.h + pad &&
    a.y + a.h + pad > b.y
  );
}

/**
 * Deterministic 2D safe-area clamping + AABB repulsion solver:
 * - Strictly clamps every visible box inside [safeInset, width - safeInset] x [safeInset, height - safeInset]
 * - Avoids top-left HUD status chips and bottom playback dock whenever height permits
 * - Resolves all pairwise overlaps so labels NEVER collide
 */
function solveHudLayout(
  annotations: readonly ProjectedHudAnnotation[],
  containerW: number,
  containerH: number,
  measuredSizes: ReadonlyMap<string, { w: number; h: number }>,
  safeInset: number
): BoxLayout[] {
  if (containerW < safeInset * 2 + 20 || containerH < safeInset * 2 + 20) {
    return [];
  }

  const safeRight = Math.max(safeInset, 28);
  const maxLabelW = Math.max(64, containerW - safeInset - safeRight);
  // Keep clear of the upgraded 2-row Telemetry Scrubber Dock while always honoring >= safeInset
  const bottomMargin = containerH >= 420 ? Math.max(safeInset, 108) : safeInset;
  const maxBottomY = Math.max(safeInset + DEFAULT_LABEL_HEIGHT, containerH - bottomMargin);

  // Top-left HUD chips bounding area (code/policy chip + optional deadlock/eHMI chips)
  const topLeftAvoid = {
    x: 0,
    y: 0,
    w: Math.min(276, containerW * 0.56),
    h: containerH >= 360 ? 112 : 68,
  };

  const items: BoxLayout[] = [];
  const vpCenterX = containerW * 0.5;
  const vpCenterY = containerH * 0.5;
  const coreRadius = Math.min(containerW, containerH) * 0.25;

  for (const ann of annotations) {
    if (!ann.visible) continue;

    const sizeKey = `${ann.id}::${ann.text}`;
    const measured = measuredSizes.get(sizeKey);
    const w = Math.min(
      measured ? Math.ceil(measured.w) + 2 : estimateLabelWidth(ann.text, maxLabelW),
      maxLabelW
    );
    const h = measured ? Math.ceil(measured.h) : DEFAULT_LABEL_HEIGHT;

    const minX = safeInset;
    const maxX = Math.max(safeInset, containerW - safeRight - w);
    const minY = safeInset;
    const maxY = Math.max(safeInset, maxBottomY - h);

    // Honor EGO screen-AABB avoidance target (ann.x, ann.y) when OverlayLayers shifted it away from EGO
    const hasEgoAvoidance =
      Math.abs(ann.x - ann.anchorX) > 0.5 || Math.abs(ann.y - ann.anchorY) > 0.5;

    let desiredX = hasEgoAvoidance ? ann.x - w * 0.5 : ann.anchorX - w * 0.5;
    let desiredY = hasEgoAvoidance ? ann.y - h * 0.5 : ann.anchorY - h - 22;

    // Nudge non-avoided anchors inside the intersection core outward from viewport center
    // so labels step cleanly off central vehicle roofs (e.g. S11 center taxi)
    const dxCenter = ann.anchorX - vpCenterX;
    const dyCenter = ann.anchorY - vpCenterY;
    const distCenter = Math.hypot(dxCenter, dyCenter);
    if (!hasEgoAvoidance && distCenter < coreRadius && containerW >= 520) {
      const coreFactor = 1 - distCenter / coreRadius;
      const pushMag = 34 + coreFactor * 36;
      if (dyCenter >= -6) {
        // Lower half of core: step cleanly downward below the vehicle cluster
        const dirX = Math.abs(dxCenter) > 8 ? Math.sign(dxCenter) : -1;
        desiredX = ann.anchorX + dirX * (pushMag * 0.6) - w * 0.5;
        desiredY = ann.anchorY + 26 + coreFactor * 22;
      } else {
        // Upper half of core: step cleanly upward-outward above the junction
        const dirX = Math.abs(dxCenter) > 8 ? Math.sign(dxCenter) : 1;
        desiredX = ann.anchorX + dirX * (pushMag * 0.55) - w * 0.5;
        desiredY = ann.anchorY - h - 28 - coreFactor * 24;
      }
    }

    const x = clamp(desiredX, minX, maxX);
    const y = clamp(desiredY, minY, maxY);
    const clamped = Math.abs(x - desiredX) > 0.5 || Math.abs(y - desiredY) > 0.5;

    // Smooth off-frustum fade when anchor approaches outer viewport boundary
    const edgeDist = Math.min(
      ann.anchorX,
      containerW - ann.anchorX,
      ann.anchorY,
      containerH - ann.anchorY
    );
    const edgeOpacity = clamp((edgeDist - 4) / 20, 0.25, 1);

    items.push({
      id: ann.id,
      text: ann.text,
      anchorX: ann.anchorX,
      anchorY: ann.anchorY,
      x,
      y,
      w,
      h,
      visible: true,
      clamped,
      edgeOpacity,
    });
  }

  if (items.length === 0) return [];

  const clampItem = (it: BoxLayout, allowFullBottom = false) => {
    const maxX = Math.max(safeInset, containerW - safeRight - it.w);
    const hardMaxY = Math.max(safeInset, containerH - safeInset - it.h);
    const softMaxY = Math.max(safeInset, maxBottomY - it.h);
    const maxY = allowFullBottom ? hardMaxY : softMaxY;

    const nx = clamp(it.x, safeInset, maxX);
    const ny = clamp(it.y, safeInset, maxY);
    if (Math.abs(nx - it.x) > 0.5 || Math.abs(ny - it.y) > 0.5) {
      it.clamped = true;
    }
    it.x = nx;
    it.y = ny;
  };

  // Iterative 2D AABB repulsion (top-left HUD chips + pairwise labels)
  for (let iter = 0; iter < 28; iter++) {
    let moved = false;

    // 1. Repel from top-left HUD chips
    for (const it of items) {
      if (boxesOverlap(it, topLeftAvoid, 4)) {
        const pushRightX = topLeftAvoid.w + 8;
        const pushDownY = topLeftAvoid.h + 8;
        const canPushRight = pushRightX + it.w <= containerW - safeInset;
        const canPushDown = pushDownY + it.h <= maxBottomY;

        const dxRight = Math.abs(pushRightX - it.x);
        const dyDown = Math.abs(pushDownY - it.y);

        if (canPushRight && (!canPushDown || dxRight < dyDown)) {
          it.x = pushRightX;
        } else if (canPushDown) {
          it.y = pushDownY;
        } else {
          it.y = pushDownY;
        }
        clampItem(it);
        moved = true;
      }
    }

    // 2. Pairwise AABB repulsion
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const acx = a.x + a.w * 0.5;
        const acy = a.y + a.h * 0.5;
        const bcx = b.x + b.w * 0.5;
        const bcy = b.y + b.h * 0.5;

        const overlapX = (a.w + b.w) * 0.5 + LABEL_GAP - Math.abs(acx - bcx);
        const overlapY = (a.h + b.h) * 0.5 + LABEL_GAP - Math.abs(acy - bcy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          // Prefer vertical separation when overlaps are comparable (reads cleanly)
          if (overlapY <= overlapX * 1.25) {
            const dir = acy <= bcy ? -1 : 1;
            const shift = overlapY * 0.5 + 0.5;
            a.y += dir * shift;
            b.y -= dir * shift;
          } else {
            const dir = acx <= bcx ? -1 : 1;
            const shift = overlapX * 0.5 + 0.5;
            a.x += dir * shift;
            b.x -= dir * shift;
          }
          clampItem(a);
          clampItem(b);
        }
      }
    }

    if (!moved) break;
  }

  // Deterministic safety-net sweep: guarantee zero residual overlap even on narrow 390px viewports
  const order = items.map((_, idx) => idx).sort((i, j) => {
    const dy = items[i].y - items[j].y;
    return Math.abs(dy) > 1 ? dy : items[i].x - items[j].x;
  });

  const placed: BoxLayout[] = [];
  for (const idx of order) {
    const cur = items[idx];
    let tries = 0;
    while (tries < 16) {
      const hit = placed.find((p) => boxesOverlap(cur, p, LABEL_GAP - 1));
      if (!hit) break;
      // Try stacking directly below the colliding box first
      const belowY = hit.y + hit.h + LABEL_GAP;
      if (belowY + cur.h <= containerH - safeInset) {
        cur.y = belowY;
        clampItem(cur, true);
      } else {
        // Otherwise try stacking above
        const aboveY = hit.y - cur.h - LABEL_GAP;
        if (aboveY >= safeInset) {
          cur.y = aboveY;
          clampItem(cur, true);
        } else {
          // Last resort: shift horizontally clear
          const rightX = hit.x + hit.w + LABEL_GAP;
          if (rightX + cur.w <= containerW - safeInset) {
            cur.x = rightX;
            clampItem(cur, true);
          } else {
            cur.x = Math.max(safeInset, hit.x - cur.w - LABEL_GAP);
            clampItem(cur, true);
          }
        }
      }
      tries++;
    }

    // Final hard safe-area clamp (strictly >= safeInset/safeRight from all 4 edges so right-edge rulers NEVER clip)
    cur.x = Math.round(clamp(cur.x, safeInset, Math.max(safeInset, containerW - safeRight - cur.w)));
    cur.y = Math.round(clamp(cur.y, safeInset, Math.max(safeInset, containerH - safeInset - cur.h)));

    // Only keep if strictly non-overlapping with already placed labels
    const stillCollides = placed.some((p) => boxesOverlap(cur, p, 1));
    if (!stillCollides) {
      placed.push(cur);
    }
  }

  return placed;
}

/** Compute the closest point on a label box to its 2D anchor for a clean hairline leader tick. */
function leaderTargetPoint(box: BoxLayout): [number, number] {
  const tx = clamp(box.anchorX, box.x, box.x + box.w);
  const ty = clamp(box.anchorY, box.y, box.y + box.h);
  return [tx, ty];
}

export function SafeAreaHudOverlay({
  theme,
  visible,
  safeInset = DEFAULT_SAFE_INSET,
}: SafeAreaHudOverlayProps) {
  const hudAnnotations = useSimStore((s) => s.hudAnnotations);
  const metersEnabled = useSimStore((s) => s.overlays.meters);
  const isVisible = visible ?? metersEnabled;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const labelRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const measuredSizesRef = useRef<Map<string, { w: number; h: number }>>(new Map());
  const [measureVersion, setMeasureVersion] = useState(0);

  // Measure canvas container via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const nw = Math.round(rect.width);
      const nh = Math.round(rect.height);
      setSize((prev) => (prev.w === nw && prev.h === nh ? prev : { w: nw, h: nh }));
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    // Re-measure labels once webfonts settle (prevents CJK fallback -> Noto Sans TC width jump clipping)
    const fontsApi = typeof document !== 'undefined' ? document.fonts : undefined;
    let alive = true;
    fontsApi?.ready.then(() => {
      if (alive) setMeasureVersion((v) => v + 1);
    });
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, []);

  const layouts = useMemo(() => {
    if (!isVisible || hudAnnotations.length === 0) return [];
    return solveHudLayout(
      hudAnnotations,
      size.w,
      size.h,
      measuredSizesRef.current,
      safeInset
    );
    // measureVersion forces re-layout once actual DOM widths are measured
  }, [isVisible, hudAnnotations, size.w, size.h, safeInset, measureVersion]);

  // Measure actual rendered label bounding boxes so clamping uses exact pixel sizes
  useLayoutEffect(() => {
    if (layouts.length === 0) return;
    let changed = false;
    for (const item of layouts) {
      const node = labelRefs.current.get(item.id);
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const sizeKey = `${item.id}::${item.text}`;
      const prev = measuredSizesRef.current.get(sizeKey);
      if (
        !prev ||
        Math.abs(prev.w - rect.width) > 1 ||
        Math.abs(prev.h - rect.height) > 1
      ) {
        measuredSizesRef.current.set(sizeKey, {
          w: rect.width,
          h: rect.height,
        });
        changed = true;
      }
    }
    if (changed) {
      setMeasureVersion((v) => v + 1);
    }
  }, [layouts]);

  const isLight =
    theme === 'light' ||
    (theme === undefined &&
      typeof document !== 'undefined' &&
      document.documentElement.dataset.theme === 'light');

  const tickStroke = isLight
    ? 'rgba(27, 32, 42, 0.34)'
    : 'rgba(231, 235, 242, 0.34)';
  const dotFill = isLight
    ? 'rgba(41, 41, 39, 0.65)'
    : 'rgba(232, 227, 216, 0.68)';
  const accentLeftBorder = isLight
    ? '2px solid rgba(170, 141, 93, 0.85)'
    : '2px solid rgba(182, 154, 104, 0.84)';

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden select-none"
    >
      {isVisible && layouts.length > 0 && (
        <>
          {/* Hairline leader ticks connecting ground anchors to clamped labels */}
          <svg
            className="absolute inset-0 h-full w-full overflow-visible"
            width={size.w}
            height={size.h}
          >
            {layouts.map((item) => {
              const [tx, ty] = leaderTargetPoint(item);
              const dist = Math.hypot(tx - item.anchorX, ty - item.anchorY);
              return (
                <g key={`leader-${item.id}`} opacity={item.edgeOpacity}>
                  {dist > 3 && (
                    <line
                      x1={item.anchorX}
                      y1={item.anchorY}
                      x2={tx}
                      y2={ty}
                      stroke={tickStroke}
                      strokeWidth={1}
                    />
                  )}
                  <circle
                    cx={item.anchorX}
                    cy={item.anchorY}
                    r={1.75}
                    fill={dotFill}
                  />
                </g>
              );
            })}
          </svg>

          {/* Safe-area clamped monospace 11px labels (matte frosted engineering chip, hairline accent bar) */}
          {layouts.map((item) => (
            <div
              key={item.id}
              data-hud-annotation="true"
              ref={(node) => {
                if (node) {
                  labelRefs.current.set(item.id, node);
                } else {
                  labelRefs.current.delete(item.id);
                }
              }}
              style={{
                transform: `translate3d(${item.x}px, ${item.y}px, 0)`,
                opacity: item.edgeOpacity,
                maxWidth: Math.max(64, size.w - item.x - safeInset),
                color: isLight ? '#292927' : '#E8E3D8',
                backgroundColor: isLight
                  ? 'rgba(232, 227, 216, 0.92)'
                  : 'rgba(41, 46, 51, 0.88)',
                backdropFilter: 'blur(8px)',
                borderLeft: accentLeftBorder,
                borderRadius: '4px',
              }}
              className="absolute top-0 left-0 pl-1.5 pr-1.5 py-0.5 font-mono-tech text-[11px] leading-[16px] tracking-[0.03em] whitespace-nowrap overflow-hidden text-ellipsis tabular-nums transition-opacity duration-150"
            >
              {item.text}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
