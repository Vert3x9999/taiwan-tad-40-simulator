#!/usr/bin/env node
/**
 * Stage 2 — Look-Dev Production Build & Playwright Close-Up Gatekeeper
 * =====================================================================
 * Owned by lookdev-qa-gatekeeper:
 *   1. Static Code Hygiene Gate:
 *      - Asserts ZERO BoxGeometry or ExtrudeGeometry vehicle/scooter/pedestrian
 *        construction remains in web/src/scene/models/VehicleModels.tsx and VruModels.tsx.
 *      - Asserts ZERO hardcoded localhost URLs in web/dist/assets/*.js.
 *   2. Launches `vite preview --port 4173 --host --strictPort` (and cleanly
 *      terminates it in `finally`) and runs Playwright Chromium (1440x900,
 *      headless WebGL SwiftShader):
 *      - Asserts EVERY `.glb`, `/draco/*`, and `/data/*` request returns HTTP 200
 *      - Asserts 0 HTTP >= 400, 0 failed requests, 0 console.error, 0 pageerror,
 *        0 WebGL warnings
 *      - Audits EN (0 CJK in text & attrs), zh-TW (0 leaked EN control words),
 *        and HUD safe-area (0 clipped < 24px, 0 overlaps)
 *      - Captures 3 high-res 2.5D close-up web PNGs in our brain artifact folder:
 *          1. lookdev_01_intersection_brake_ehmi.png
 *          2. lookdev_02_market_scooter_stroller.png
 *          3. lookdev_03_slope_tires_grounded.png
 *
 * Usage:
 *   node d:\TAD\scripts\capture_lookdev_qa.mjs
 *   node d:\TAD\scripts\capture_lookdev_qa.mjs --out="C:\path\to\brain\dir"
 */

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = 'd:\\TAD';
const WEB_DIR = path.join(REPO_ROOT, 'web');
const DIST_ASSETS_DIR = path.join(WEB_DIR, 'dist', 'assets');
const DEFAULT_OUT_DIR =
  'C:\\Users\\henry\\.gemini\\antigravity\\brain\\ce1463c7-c6f8-4268-84ae-044722ef36eb';
const PREVIEW_PORT = 4173;
const BASE_URL = `http://localhost:${PREVIEW_PORT}`;

const WEBGL_WARN_RE =
  /three\.webgl|pcfsoft|shader|gl_invalid|context lost|dracoloader|gltfloader|webgl warning|webgl error/i;
const FORBIDDEN_3D_CDN_RE =
  /gstatic\.com\/draco|unpkg\.com|jsdelivr\.net|raw\.githubusercontent\.com/i;

const playwrightUrl = pathToFileURL(
  path.join(WEB_DIR, 'node_modules', 'playwright', 'index.mjs')
).href;
const { chromium } = await import(playwrightUrl);

function parseArgs() {
  const args = process.argv.slice(2);
  let outDir = DEFAULT_OUT_DIR;
  let noServer = false;
  let slopeScenario = 'S35';
  for (const a of args) {
    if (a.startsWith('--out=')) outDir = a.split('=')[1];
    if (a === '--no-server') noServer = true;
    if (a.startsWith('--slope=')) slopeScenario = a.split('=')[1];
  }
  return { outDir, noServer, slopeScenario };
}

// ---------------------------------------------------------------------------
// 1. Static Code Hygiene Checks
// ---------------------------------------------------------------------------
function runStaticHygieneChecks() {
  const failures = [];

  const forbiddenFiles = [
    path.join(WEB_DIR, 'src', 'scene', 'models', 'VehicleModels.tsx'),
    path.join(WEB_DIR, 'src', 'scene', 'models', 'VruModels.tsx'),
  ];
  const forbiddenGeomRe = /\b(BoxGeometry|ExtrudeGeometry|boxGeometry|extrudeGeometry)\b/g;

  for (const filePath of forbiddenFiles) {
    if (!fs.existsSync(filePath)) {
      failures.push(`Missing required model file: ${filePath}`);
      continue;
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    // Strip single-line and multi-line comments so comments mentioning old geometry don't false-positive
    const stripped = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    const hits = stripped.match(forbiddenGeomRe);
    if (hits && hits.length > 0) {
      failures.push(
        `Procedural geometry red-line violated in ${path.basename(filePath)}: found ${[
          ...new Set(hits),
        ].join(', ')} (${hits.length} occurrences)`
      );
    }
  }

  // Check built dist/assets/*.js for hardcoded localhost
  if (!fs.existsSync(DIST_ASSETS_DIR)) {
    failures.push('web/dist/assets missing — run npm.cmd run build first');
  } else {
    const jsFiles = fs.readdirSync(DIST_ASSETS_DIR).filter((f) => f.endsWith('.js'));
    for (const file of jsFiles) {
      const content = fs.readFileSync(path.join(DIST_ASSETS_DIR, file), 'utf-8');
      const re = /https?:\/\/localhost(?::\d+)?|['"`]localhost:\d+/gi;
      const m = content.match(re);
      if (m) {
        failures.push(`Hardcoded localhost in dist/assets/${file}: ${m.slice(0, 3).join(', ')}`);
      }
    }
  }

  // Check self-hosted Draco files exist
  const dracoDir = path.join(WEB_DIR, 'public', 'draco');
  for (const reqFile of ['draco_decoder.wasm', 'draco_wasm_wrapper.js']) {
    if (!fs.existsSync(path.join(dracoDir, reqFile))) {
      failures.push(`Missing self-hosted Draco decoder file: web/public/draco/${reqFile}`);
    }
  }

  return failures;
}

// ---------------------------------------------------------------------------
// 2. Preview Server Lifecycle
// ---------------------------------------------------------------------------
async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Vite preview at ${url}`);
}

function startPreviewServer() {
  const viteBin = path.join(WEB_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PREVIEW_PORT), '--host', '--strictPort'],
    {
      cwd: WEB_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }
  );
  child.stdout?.on('data', (d) => {
    const s = String(d).trim();
    if (s) console.log(`[vite preview] ${s}`);
  });
  child.stderr?.on('data', (d) => {
    const s = String(d).trim();
    if (s) console.error(`[vite preview stderr] ${s}`);
  });
  return child;
}

function stopServerCleanly(child) {
  if (!child || child.killed) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    try {
      child.kill();
    } catch {
      // ignore
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Page Interaction & Audit Helpers
// ---------------------------------------------------------------------------
async function clickTestId(page, testId) {
  const btn = page.locator(`[data-testid="${testId}"]`).first();
  await btn.waitFor({ state: 'visible', timeout: 10000 });
  await btn.click();
  await page.waitForTimeout(350);
}

async function ensureOverlay(page, key, desiredOn) {
  const btn = page.locator(`[data-testid="toggle-${key}"]`).first();
  if ((await btn.count()) === 0) return;
  await btn.waitFor({ state: 'visible', timeout: 8000 });
  const isOn = await btn.evaluate((el) => {
    const pressed = el.getAttribute('aria-pressed');
    if (pressed === 'true') return true;
    if (pressed === 'false') return false;
    const t = (el.textContent || '').trim().toLowerCase();
    return /[:：]\s*(on\b|開|開啟)/.test(t);
  });
  if (isOn !== desiredOn) {
    await btn.click();
    await page.waitForTimeout(300);
  }
}

async function selectScenarioViaCmdK(page, code) {
  await page.keyboard.press('Control+k');
  const input = page.locator('[data-testid="cmdk-input"], [cmdk-input]').first();
  await input.waitFor({ state: 'visible', timeout: 8000 });
  await input.fill(code);
  await page.waitForTimeout(350);
  const item = page.locator('[cmdk-item]').filter({ hasText: code }).first();
  await item.waitFor({ state: 'visible', timeout: 6000 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    (expected) =>
      document
        .querySelector('[data-testid="stage-section"]')
        ?.getAttribute('data-scenario-code') === expected,
    code,
    { timeout: 12000 }
  );
  await page.waitForTimeout(1400);
}

async function scrollToStage(page) {
  await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage-section"]');
    if (stage) {
      const y = stage.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
    }
  });
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage-section"]');
    if (stage) {
      const top = stage.getBoundingClientRect().top;
      if (Math.abs(top) > 16) {
        window.scrollTo({ top: Math.max(0, window.scrollY + top), behavior: 'instant' });
      }
    }
  });
  await page.waitForTimeout(350);
}

async function scrubToTime(page, targetSec) {
  const pauseBtn = page.locator('[data-testid="play-pause"]').first();
  if ((await pauseBtn.count()) > 0) {
    const isPlaying = await pauseBtn.evaluate((el) => {
      const t = (el.textContent || '').toLowerCase();
      return t.includes('pause') || t.includes('暫停');
    });
    if (isPlaying) {
      await pauseBtn.click();
      await page.waitForTimeout(180);
    }
  }
  const range = page
    .locator('[data-testid="stage-section"] input[type="range"].tad-slider')
    .first();
  if ((await range.count()) > 0) {
    await range.evaluate((el, val) => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      setter?.call(el, String(val));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, targetSec);
    await page.waitForTimeout(900);
  }
}

async function zoomStageCanvas(page, wheelSteps = 10, dragDx = 0, dragDy = 0) {
  const canvas = page.locator('[data-testid="stage-section"] canvas').first();
  await canvas.waitFor({ state: 'visible', timeout: 10000 });
  const box = await canvas.boundingBox();
  if (!box) return;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;

  await page.mouse.move(cx, cy);
  await page.waitForTimeout(150);

    // Optional gentle orbit angle tilt for low-angle close-up inspection
  // Note: in Three.js OrbitControls, dragging UP (dragDy < 0) lowers camera elevation!
  if (dragDx !== 0 || dragDy !== 0) {
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(cx + dragDx, cy + dragDy, { steps: 14 });
    await page.mouse.up({ button: 'left' });
    await page.waitForTimeout(300);
  }

  // Smooth zoom-in steps (negative deltaY zooms OrbitControls in)
  await page.mouse.move(cx, cy);
  for (let i = 0; i < wheelSteps; i++) {
    await page.mouse.wheel(0, -180);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(1000);
}

async function getCurrentLocale(page) {
  return page.evaluate(() => {
    const htmlLang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (htmlLang.startsWith('en')) return 'en';
    if (htmlLang.startsWith('zh')) return 'zh-TW';
    return localStorage.getItem('tad-locale') === 'en' ? 'en' : 'zh-TW';
  });
}

async function ensureLocale(page, desired) {
  const cur = await getCurrentLocale(page);
  if (cur !== desired) {
    await clickTestId(page, 'lang-toggle');
    await page.waitForTimeout(550);
  }
  const after = await getCurrentLocale(page);
  if (after !== desired) {
    throw new Error(`Locale switch to ${desired} failed (got ${after})`);
  }
}

async function auditEnNoCjk(page, label) {
  return page.evaluate((ctxLabel) => {
    const re = /[\u4e00-\u9fff]/g;
    const issues = [];
    const bodyText = document.body.innerText || '';
    const textMatches = bodyText.match(re);
    if (textMatches?.length) {
      const lines = bodyText.split(/\r?\n/).filter((l) => /[\u4e00-\u9fff]/.test(l));
      for (const l of lines.slice(0, 6)) {
        issues.push(`[${ctxLabel}] EN innerText CJK: "${l.trim().slice(0, 80)}"`);
      }
    }
    const attrs = ['title', 'aria-label', 'placeholder', 'alt'];
    let attrHits = 0;
    for (const el of document.querySelectorAll('*')) {
      for (const attr of attrs) {
        const v = el.getAttribute(attr);
        if (v && /[\u4e00-\u9fff]/.test(v)) {
          attrHits++;
          if (attrHits <= 6) {
            issues.push(`[${ctxLabel}] EN attr ${attr} CJK: "${v.slice(0, 70)}"`);
          }
        }
      }
    }
    return {
      textCjkCount: textMatches ? textMatches.length : 0,
      attrCjkCount: attrHits,
      issues,
    };
  }, label);
}

async function auditZhNoLeakedEnglish(page, label) {
  return page.evaluate((ctxLabel) => {
    const leakedRe = /\b(PLAY|PAUSE|SPEED|RESET|WEATHER|TELEMETRY|EVENT LOG|DEADLOCK RATE)\b/gi;
    const hits = [];
    for (const rawLine of (document.body.innerText || '').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || /https?:\/\/|\.(json|csv|ipynb|glb)\b/i.test(line)) continue;
      const m = line.match(leakedRe);
      if (m) {
        hits.push(`[${ctxLabel}] zh-TW leaked EN (${m.join(', ')}): "${line.slice(0, 80)}"`);
      }
    }
    return hits;
  }, label);
}

async function auditHudAnnotations(page, label) {
  return page.evaluate((ctxLabel) => {
    const stage = document.querySelector('[data-testid="stage-section"]');
    const canvas = stage?.querySelector('canvas');
    if (!canvas) return { total: 0, clipped: 0, overlaps: 0, issues: [`[${ctxLabel}] canvas missing`] };
    const cRect = canvas.getBoundingClientRect();
    const nodes = Array.from(document.querySelectorAll('[data-hud-annotation]'));
    const visible = [];
    const issues = [];
    let clipped = 0;
    let overlaps = 0;
    const INSET = 23.5;

    for (const el of nodes) {
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') < 0.05) {
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const text = (el.textContent || '').trim();
      const l = r.left - cRect.left;
      const ri = cRect.right - r.right;
      const t = r.top - cRect.top;
      const b = cRect.bottom - r.bottom;
      if (l < INSET || ri < INSET || t < INSET || b < INSET) {
        clipped++;
        issues.push(`[${ctxLabel}] HUD "${text}" clipped (L=${l.toFixed(1)} R=${ri.toFixed(1)} T=${t.toFixed(1)} B=${b.toFixed(1)})`);
      }
      visible.push({ text, r });
    }

    for (let i = 0; i < visible.length; i++) {
      for (let j = i + 1; j < visible.length; j++) {
        const a = visible[i].r;
        const b = visible[j].r;
        const xo = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yo = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xo > 0.5 && yo > 0.5) {
          overlaps++;
          issues.push(`[${ctxLabel}] HUD overlap "${visible[i].text}" <-> "${visible[j].text}"`);
        }
      }
    }
    return { total: visible.length, clipped, overlaps, issues };
  }, label);
}

// ---------------------------------------------------------------------------
// 4. Main Stage 2 Gate Execution
// ---------------------------------------------------------------------------
async function main() {
  const { outDir, noServer, slopeScenario } = parseArgs();
  fs.mkdirSync(outDir, { recursive: true });

  const gateFailures = [];

  // Step 1: Static Code Hygiene
  const hygieneFailures = runStaticHygieneChecks();
  gateFailures.push(...hygieneFailures);
  console.log(
    `[Stage 2] Static code hygiene: ${
      hygieneFailures.length === 0 ? 'PASS (0 BoxGeometry/ExtrudeGeometry, 0 localhost)' : `FAIL (${hygieneFailures.length})`
    }`
  );

  const server = noServer ? null : startPreviewServer();
  const consoleErrors = [];
  const webglWarnings = [];
  const otherWarnings = [];
  const pageErrors = [];
  const httpErrors = [];
  const failedRequests = [];
  const glbRequests = new Map();
  const dracoRequests = new Map();
  const dataRequests = new Map();
  const externalCdnRequests = [];

  let browser = null;

  try {
    await waitForServer(BASE_URL);
    console.log(`[Stage 2] Vite preview ready at ${BASE_URL}`);

    browser = await chromium.launch({
      headless: true,
      timeout: 30000,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(25000);

    page.on('console', (msg) => {
      const txt = msg.text();
      if (msg.type() === 'error') {
        consoleErrors.push(txt);
      } else if (msg.type() === 'warning') {
        if (WEBGL_WARN_RE.test(txt) && !/GPU stall due to ReadPixels/i.test(txt)) {
          webglWarnings.push(txt);
        } else {
          otherWarnings.push(txt);
        }
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message || String(err)));
    page.on('response', (res) => {
      const url = res.url();
      const status = res.status();
      if (status >= 400) {
        httpErrors.push(`${status} ${url}`);
      }
      if (/\.glb(\?|$)/i.test(url)) glbRequests.set(url, status);
      if (/\/draco\//i.test(url)) dracoRequests.set(url, status);
      if (/\/data\//i.test(url)) dataRequests.set(url, status);
      if (FORBIDDEN_3D_CDN_RE.test(url)) {
        externalCdnRequests.push(`${status} ${url}`);
      }
    });
    page.on('requestfailed', (req) => {
      failedRequests.push(`${req.url()} (${req.failure()?.errorText || 'failed'})`);
    });

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await page.waitForTimeout(2500);

    // Ensure zh-TW audit
    await ensureLocale(page, 'zh-TW');
    const zhLeaks = await auditZhNoLeakedEnglish(page, 'zh-TW initial');
    gateFailures.push(...zhLeaks);

    // ------------------------------------------------------------------
    // Capture 1: lookdev_01_intersection_brake_ehmi.png
    // Close-up of intersection (S11 dusk or S01) showing lit brake lights
    // + glowing amber eHMI strip on ego_sedan
    // ------------------------------------------------------------------
    await scrollToStage(page);
    await selectScenarioViaCmdK(page, 'S11');
    await scrollToStage(page);
    await clickTestId(page, 'camera-25d');
    await clickTestId(page, 'policy-ehmi_intent');
    // Ensure eHMI override ON if available & scrub to yielding/braking frame
    const ehmiOnBtn = page.locator('[data-testid="telemetry-rail"] button').filter({ hasText: /^(開啟|ON)$/i }).first();
    if ((await ehmiOnBtn.count()) > 0) {
      await ehmiOnBtn.click();
      await page.waitForTimeout(250);
    }
    await ensureOverlay(page, 'obb', false);
    await ensureOverlay(page, 'occlusion', false);
    await ensureOverlay(page, 'meters', true);
    await scrubToTime(page, 2.5);
    await page.waitForTimeout(1400);

    // Audit HUD before zooming in
    const hudS11 = await auditHudAnnotations(page, 'S11');
    gateFailures.push(...hudS11.issues);

    // Zoom in low-angle 3/4 for dramatic close-up of ego_sedan brake lights + eHMI + yellow taxi
    await zoomStageCanvas(page, 18, -90, -110);
    const shot1 = path.join(outDir, 'lookdev_01_intersection_brake_ehmi.png');
    await page.screenshot({ path: shot1, fullPage: false, animations: 'disabled', timeout: 30000 });
    console.log(`Captured: ${shot1}`);

    // ------------------------------------------------------------------
    // Capture 2: lookdev_02_market_scooter_stroller.png
    // Close-up of S31 peak wet market showing sculpted scooter+rider,
    // stroller pedestrian, umbrellas & stalls
    // ------------------------------------------------------------------
    await selectScenarioViaCmdK(page, 'S31');
    await scrollToStage(page);
    await clickTestId(page, 'camera-25d');
    await clickTestId(page, 'policy-ehmi_intent');
    await ensureOverlay(page, 'obb', false);
    await ensureOverlay(page, 'occlusion', false);
    await scrubToTime(page, 5.4);
    await page.waitForTimeout(1500);

    const hudS31 = await auditHudAnnotations(page, 'S31');
    gateFailures.push(...hudS31.issues);

    await zoomStageCanvas(page, 17, 70, -115);
    const shot2 = path.join(outDir, 'lookdev_02_market_scooter_stroller.png');
    await page.screenshot({ path: shot2, fullPage: false, animations: 'disabled', timeout: 30000 });
    console.log(`Captured: ${shot2}`);

    // ------------------------------------------------------------------
    // Capture 3: lookdev_03_slope_tires_grounded.png
    // Close-up of S35 underground ramp (or --slope=S11) confirming
    // wheels cleanly grounded with soft contact AO shadow
    // ------------------------------------------------------------------
    await selectScenarioViaCmdK(page, slopeScenario);
    await scrollToStage(page);
    await clickTestId(page, 'camera-25d');
    await ensureOverlay(page, 'obb', false);
    await ensureOverlay(page, 'occlusion', false);
    await scrubToTime(page, 4.2);
    await page.waitForTimeout(1500);

    await zoomStageCanvas(page, 18, -110, -125);
    const shot3 = path.join(outDir, 'lookdev_03_slope_tires_grounded.png');
    await page.screenshot({ path: shot3, fullPage: false, animations: 'disabled', timeout: 30000 });
    console.log(`Captured: ${shot3}`);

    // ------------------------------------------------------------------
    // EN Locale 0-CJK Audit across Stage + Open Data
    // ------------------------------------------------------------------
    await ensureLocale(page, 'en');
    await page.waitForTimeout(700);
    const enStage = await auditEnNoCjk(page, 'EN stage');
    gateFailures.push(...enStage.issues);

    await page.evaluate(() => {
      const el =
        document.querySelector('#open-data') ||
        document.querySelector('#data') ||
        document.querySelector('[data-testid="open-data-section"]');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await page.waitForTimeout(600);
    const enOpenData = await auditEnNoCjk(page, 'EN open-data');
    gateFailures.push(...enOpenData.issues);

    // ------------------------------------------------------------------
    // Network & Runtime Assertions
    // ------------------------------------------------------------------
    if (glbRequests.size === 0) {
      gateFailures.push('ZERO .glb requests observed! Models did not load via ModelLoader.tsx');
    }
    for (const [u, st] of glbRequests.entries()) {
      if (st !== 200) gateFailures.push(`GLB non-200: ${st} ${u}`);
    }
    for (const [u, st] of dracoRequests.entries()) {
      if (st !== 200) gateFailures.push(`Draco non-200: ${st} ${u}`);
    }
    for (const [u, st] of dataRequests.entries()) {
      if (st !== 200) gateFailures.push(`Data non-200: ${st} ${u}`);
    }
    if (externalCdnRequests.length > 0) {
      gateFailures.push(`External CDN fetch forbidden: ${externalCdnRequests.join('; ')}`);
    }
    if (httpErrors.length > 0) gateFailures.push(`HTTP >=400 errors (${httpErrors.length}): ${httpErrors.slice(0, 6).join('; ')}`);
    if (failedRequests.length > 0) gateFailures.push(`Failed requests (${failedRequests.length}): ${failedRequests.slice(0, 6).join('; ')}`);
    if (consoleErrors.length > 0) gateFailures.push(`console.error (${consoleErrors.length}): ${consoleErrors.slice(0, 6).join('; ')}`);
    if (pageErrors.length > 0) gateFailures.push(`pageerror (${pageErrors.length}): ${pageErrors.slice(0, 6).join('; ')}`);
    if (webglWarnings.length > 0) gateFailures.push(`WebGL/GLTF warnings (${webglWarnings.length}): ${webglWarnings.slice(0, 6).join('; ')}`);

    console.log('\n==================== STAGE 2 PLAYWRIGHT SUMMARY ====================');
    console.log(`GLB requests (HTTP 200):   ${[...glbRequests.values()].filter((s) => s === 200).length}/${glbRequests.size}`);
    console.log(`Draco requests (HTTP 200): ${[...dracoRequests.values()].filter((s) => s === 200).length}/${dracoRequests.size}`);
    console.log(`Data requests (HTTP 200):  ${[...dataRequests.values()].filter((s) => s === 200).length}/${dataRequests.size}`);
    console.log(`HTTP >=400 errors:         ${httpErrors.length}`);
    console.log(`Failed requests:           ${failedRequests.length}`);
    console.log(`console.error:             ${consoleErrors.length}`);
    console.log(`pageerror:                 ${pageErrors.length}`);
    console.log(`WebGL/GLTF warnings:       ${webglWarnings.length}`);
    console.log(`EN CJK matches:            text=${enStage.textCjkCount + enOpenData.textCjkCount}, attr=${enStage.attrCjkCount + enOpenData.attrCjkCount}`);
    console.log(`zh-TW EN leaks:            ${zhLeaks.length}`);
    console.log(`HUD clipped / overlaps:    S11=${hudS11.clipped}/${hudS11.overlaps}, S31=${hudS31.clipped}/${hudS31.overlaps}`);
    console.log(`Screenshots:               ${shot1}, ${shot2}, ${shot3}`);
    console.log('====================================================================');

    if (gateFailures.length > 0) {
      console.error('\n[Stage 2] GATE FAILURES:');
      for (const f of gateFailures) console.error(`  - ${f}`);
      process.exitCode = 1;
    } else {
      console.log('\n[Stage 2] ALL AUTOMATED PLAYWRIGHT & STATIC HYGIENE GATES PASSED!');
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    stopServerCleanly(server);
  }
}

main().catch((err) => {
  console.error('[Stage 2] Fatal error:', err);
  process.exit(1);
});
