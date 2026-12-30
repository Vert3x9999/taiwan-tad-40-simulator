import { drawQrCodeToCanvas } from './qrCode';
import { buildPublicDirectScenarioUrl } from './scenarioUrl';
import type { CameraMode, Locale, ThemeMode } from '../types/tad';

export interface IgStoryCardInput {
  theme: ThemeMode;
  locale: Locale;
  code: string;
  title: string;
  categoryLabel: string;
  description: string;
  clearWidthM?: number;
  weatherText?: string | null;
  cameraMode: CameraMode;
  playheadSec: number;
  /** Live synchronous snapshot captured inside SceneCanvas `gl.render(scene, camera)` call stack */
  sceneSnapshot: HTMLCanvasElement;
}

export interface IgStoryCardResult {
  blob: Blob;
  dataUrl: string;
  fileName: string;
  width: number;
  height: number;
  qrUrl: string;
}

const CARD_W = 1080;
const CARD_H = 1920;

interface StoryPalette {
  bgTop: string;
  bgMid: string;
  bgBot: string;
  cardBg: string;
  cardInset: string;
  border: string;
  gold: string;
  goldLight: string;
  bronze: string;
  orange: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  viewportMat: string;
  chipBg: string;
  qrBg: string;
  qrFg: string;
  grainAlpha: number;
}

const STORY_PALETTES: Record<ThemeMode, StoryPalette> = {
  dark: {
    bgTop: '#222324',
    bgMid: '#1B1B1C',
    bgBot: '#161617',
    cardBg: '#27282A',
    cardInset: '#1E1F21',
    border: 'rgba(182, 154, 104, 0.36)',
    gold: '#B69A68',
    goldLight: '#D1B987',
    bronze: '#91764D',
    orange: '#DF7326',
    inkPrimary: '#E8E3D8',
    inkSecondary: '#BDB7AA',
    inkMuted: '#8F8D87',
    viewportMat: '#292E33',
    chipBg: 'rgba(27, 27, 28, 0.86)',
    qrBg: '#F1EDE3',
    qrFg: '#1B1B1C',
    grainAlpha: 0.035,
  },
  light: {
    bgTop: '#E5E0D6',
    bgMid: '#DED9CE',
    bgBot: '#D5CFC3',
    cardBg: '#ECE7DC',
    cardInset: '#DED8CC',
    border: 'rgba(170, 141, 93, 0.44)',
    gold: '#AA8D5D',
    goldLight: '#C5AD82',
    bronze: '#91764D',
    orange: '#C45A14',
    inkPrimary: '#292927',
    inkSecondary: '#585650',
    inkMuted: '#7B776D',
    viewportMat: '#D8D3C9',
    chipBg: 'rgba(232, 227, 216, 0.90)',
    qrBg: '#F7F4EC',
    qrFg: '#292927',
    grainAlpha: 0.028,
  },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const lines: string[] = [];
  let current = '';

  // Support both CJK character-level wrapping and Latin word-level wrapping cleanly
  const tokens = clean.match(/[\u4E00-\u9FFF\u3400-\u4DBF\u3000-\u303F\uFF00-\uFFEF]|[A-Za-z0-9._/:+-]+|\s+|./g) ?? [clean];

  for (const token of tokens) {
    const candidate = current ? `${current}${token}` : token.trimStart();
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current.trim()) {
        lines.push(current.trim());
        if (lines.length >= maxLines) {
          return lines;
        }
      }
      current = token.trimStart();
    }
  }
  if (current.trim() && lines.length < maxLines) {
    lines.push(current.trim());
  }

  // Ellipsize last line cleanly if text was truncated
  if (lines.length === maxLines) {
    const joined = lines.join('');
    if (joined.length < clean.replace(/\s+/g, '').length) {
      let last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = `${last.trimEnd()}…`;
    }
  }

  return lines;
}

function drawSubtleStoneGrain(ctx: CanvasRenderingContext2D, alpha: number, isDark: boolean) {
  // Deterministic lightweight mineral micro-grain on a tiny 120×120 pattern tile
  const tile = document.createElement('canvas');
  tile.width = 120;
  tile.height = 120;
  const tctx = tile.getContext('2d');
  if (!tctx) return;
  const img = tctx.createImageData(120, 120);
  let seed = isDark ? 1337 : 4242;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = (seed >>> 24) & 0xff;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = Math.max(0, v - 6);
    img.data[i + 3] = Math.round(alpha * 255);
  }
  tctx.putImageData(img, 0, 0);
  const pat = ctx.createPattern(tile, 'repeat');
  if (!pat) return;
  ctx.save();
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.restore();
}

async function ensureFontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  await Promise.allSettled([
    document.fonts.load('600 46px "Manrope"'),
    document.fonts.load('600 46px "Noto Sans TC"'),
    document.fonts.load('600 50px "Noto Serif TC"'),
    document.fonts.load('600 26px "IBM Plex Mono"'),
    document.fonts.load('500 22px "IBM Plex Mono"'),
  ]);
  await document.fonts.ready;
}

/**
 * Composes a 1080×1920px (9:16) Instagram Story PNG share card on an offscreen 2D Canvas.
 * Strictly waits for `document.fonts.ready`, uses the synchronous WebGL capture buffer
 * (never black screen), paints a real local QR code, and emits ZERO fabricated metrics.
 */
export async function composeIgStoryCard(input: IgStoryCardInput): Promise<IgStoryCardResult> {
  await ensureFontsReady();

  const pal = STORY_PALETTES[input.theme];
  const isEn = input.locale === 'en';
  const qrUrl = buildPublicDirectScenarioUrl(input.code);
  const displayUrl = qrUrl.replace(/^https?:\/\//, '');

  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context unavailable');
  }

  // 1. Portoro / Calacatta Layered Mineral Background
  const bgGrad = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  bgGrad.addColorStop(0, pal.bgTop);
  bgGrad.addColorStop(0.54, pal.bgMid);
  bgGrad.addColorStop(1, pal.bgBot);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Warm ambient champagne radial sheen
  const sheen = ctx.createRadialGradient(CARD_W * 0.82, CARD_H * 0.14, 40, CARD_W * 0.82, CARD_H * 0.14, 780);
  sheen.addColorStop(0, input.theme === 'dark' ? 'rgba(209, 185, 135, 0.08)' : 'rgba(255, 251, 242, 0.42)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  drawSubtleStoneGrain(ctx, pal.grainAlpha, input.theme === 'dark');

  // Outer 1px Architectural Champagne Frame (Respecting IG Story safe margins)
  const frameX = 48;
  const frameY = 92;
  const frameW = CARD_W - 96;
  const frameH = CARD_H - 184;
  drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 28);
  ctx.fillStyle = pal.cardBg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  // Top 2px Champagne Specular Rim
  const rimGrad = ctx.createLinearGradient(frameX + 40, frameY, frameX + frameW - 40, frameY);
  rimGrad.addColorStop(0, 'rgba(182, 154, 104, 0)');
  rimGrad.addColorStop(0.25, pal.bronze);
  rimGrad.addColorStop(0.5, pal.goldLight);
  rimGrad.addColorStop(0.75, pal.gold);
  rimGrad.addColorStop(1, 'rgba(182, 154, 104, 0)');
  ctx.fillStyle = rimGrad;
  ctx.fillRect(frameX + 44, frameY, frameW - 88, 2);

  const padX = frameX + 48;
  const innerW = frameW - 96;

  // 2. Top Brand Header Bar (y = 148)
  ctx.save();
  ctx.beginPath();
  ctx.arc(padX + 10, frameY + 62, 8, 0, Math.PI * 2);
  ctx.fillStyle = pal.orange;
  ctx.fill();

  ctx.fillStyle = pal.inkPrimary;
  ctx.font = '700 30px "Manrope", "Noto Sans TC", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('TAD Taiwan', padX + 30, frameY + 62);

  ctx.fillStyle = pal.gold;
  ctx.font = '600 20px "IBM Plex Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('1:1 METRIC · 2025 MODEL Y', padX + innerW, frameY + 62);
  ctx.restore();

  // Hairline divider under header
  ctx.fillStyle = pal.border;
  ctx.fillRect(padX, frameY + 108, innerW, 1);

  // 3. Scenario Code Badge + Category + Real Title
  let cursorY = frameY + 150;

  // Orange code pill
  drawRoundedRect(ctx, padX, cursorY, 104, 44, 10);
  ctx.fillStyle = pal.cardInset;
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = pal.orange;
  ctx.stroke();

  ctx.fillStyle = pal.orange;
  ctx.font = '600 24px "IBM Plex Mono", monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(input.code, padX + 52, cursorY + 23);

  // Category & metric width metadata next to badge
  ctx.textAlign = 'left';
  ctx.fillStyle = pal.gold;
  ctx.font = '600 22px "Manrope", "Noto Sans TC", sans-serif';
  const metaLine =
    typeof input.clearWidthM === 'number'
      ? `${input.categoryLabel}  ·  ${input.clearWidthM.toFixed(2)} m`
      : input.categoryLabel;
  ctx.fillText(metaLine, padX + 124, cursorY + 23);

  cursorY += 74;

  // Scenario Real Title (up to 3 crisp wrapped lines)
  ctx.fillStyle = pal.inkPrimary;
  ctx.font = '600 44px "Noto Serif TC", "Manrope", "Noto Sans TC", serif';
  ctx.textBaseline = 'top';
  const titleLines = wrapTextLines(ctx, input.title, innerW, 3);
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += 58;
  }

  // 4. High-Clarity 3D Simulation Live Frame Window
  const shotY = Math.max(cursorY + 22, frameY + 412);
  const shotW = innerW;
  const shotH = 748;

  ctx.save();
  drawRoundedRect(ctx, padX, shotY, shotW, shotH, 20);
  ctx.fillStyle = pal.viewportMat;
  ctx.fill();
  ctx.clip();

  // Intelligent center-cover crop from synchronous WebGL snapshot
  const srcW = input.sceneSnapshot.width;
  const srcH = input.sceneSnapshot.height;
  const srcAspect = srcW / Math.max(1, srcH);
  const dstAspect = shotW / shotH;
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcAspect > dstAspect) {
    sw = srcH * dstAspect;
    sx = (srcW - sw) * 0.5;
  } else {
    sh = srcW / dstAspect;
    sy = (srcH - sh) * 0.5;
  }
  ctx.drawImage(input.sceneSnapshot, sx, sy, sw, sh, padX, shotY, shotW, shotH);

  // Subtle top-left live capture metadata chip (100% real live state)
  const camLabel = input.cameraMode === 'fsd' ? '3D' : input.cameraMode.toUpperCase();
  const chipText = input.weatherText
    ? `${input.code}  |  ${camLabel}  |  t = ${input.playheadSec.toFixed(1)}s  |  ${input.weatherText}`
    : `${input.code}  |  ${camLabel}  |  t = ${input.playheadSec.toFixed(1)}s`;
  ctx.font = '500 18px "IBM Plex Mono", "Noto Sans TC", monospace';
  const chipW = Math.min(shotW - 36, ctx.measureText(chipText).width + 32);
  drawRoundedRect(ctx, padX + 18, shotY + 18, chipW, 38, 10);
  ctx.fillStyle = pal.chipBg;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  ctx.fillStyle = pal.inkPrimary;
  ctx.textBaseline = 'middle';
  ctx.fillText(chipText, padX + 34, shotY + 37, chipW - 32);
  ctx.restore();

  // Crisp champagne stroke over clipped viewport
  drawRoundedRect(ctx, padX, shotY, shotW, shotH, 20);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  // 5. Real Scenario Description Block (ZERO fabricated metrics)
  let descY = shotY + shotH + 40;
  ctx.fillStyle = pal.gold;
  ctx.font = '600 19px "IBM Plex Mono", "Noto Sans TC", monospace';
  ctx.textBaseline = 'top';
  ctx.fillText(isEn ? 'SCENARIO FOCUS' : '真實台灣路況說明', padX, descY);
  descY += 36;

  ctx.fillStyle = pal.inkSecondary;
  ctx.font = '500 26px "Noto Sans TC", "Manrope", sans-serif';
  const descLines = wrapTextLines(ctx, input.description, innerW, 3);
  for (const line of descLines) {
    ctx.fillText(line, padX, descY);
    descY += 40;
  }

  // 6. Bottom Verification & Local QR Code Footer
  const footerTop = frameY + frameH - 296;
  ctx.fillStyle = pal.border;
  ctx.fillRect(padX, footerTop, innerW, 1);

  const qrSize = 212;
  const qrX = padX + innerW - qrSize;
  const qrY = footerTop + 40;

  // QR Container Plate
  drawRoundedRect(ctx, qrX - 10, qrY - 10, qrSize + 20, qrSize + 20, 16);
  ctx.fillStyle = pal.qrBg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = pal.border;
  ctx.stroke();

  drawQrCodeToCanvas(ctx, qrUrl, qrX, qrY, qrSize, pal.qrFg, pal.qrBg, 2);

  // Left Footer Copy & Clean URL
  const leftMaxW = innerW - qrSize - 44;
  ctx.fillStyle = pal.orange;
  ctx.font = '600 22px "Manrope", "Noto Sans TC", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(
    isEn ? 'SCAN TO OPEN 3D SCENARIO' : '掃碼直接開啟此 3D 模擬情境',
    padX,
    qrY + 8
  );

  ctx.fillStyle = pal.inkPrimary;
  ctx.font = '600 21px "IBM Plex Mono", monospace';
  const urlLines = wrapTextLines(ctx, displayUrl, leftMaxW, 2);
  let urlY = qrY + 52;
  for (const line of urlLines) {
    ctx.fillText(line, padX, urlY);
    urlY += 32;
  }

  ctx.fillStyle = pal.inkMuted;
  ctx.font = '400 18px "Noto Sans TC", "Manrope", sans-serif';
  const legalText = isEn
    ? 'Independent 1:1 Taiwan Road-Safety Research Workbench · Level 2 ADAS requires continuous human supervision.'
    : '獨立台灣道路物理研究平台 · 現行市售輔助駕駛均屬 Level 2，駕駛人須全程監控並負完全法律責任。';
  const legalLines = wrapTextLines(ctx, legalText, leftMaxW, 3);
  let legalY = qrY + 132;
  for (const line of legalLines) {
    ctx.fillText(line, padX, legalY);
    legalY += 26;
  }

  // Export PNG Blob & Data URL
  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to encode PNG blob'));
    }, 'image/png');
  });

  return {
    blob,
    dataUrl,
    fileName: `TAD-Taiwan-${input.code}-${input.theme}-1080x1920.png`,
    width: CARD_W,
    height: CARD_H,
    qrUrl,
  };
}
