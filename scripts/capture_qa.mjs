#!/usr/bin/env node
/**
 * Taiwan TAD 40-Scenario Production Build & Playwright Visual Gatekeeper
 * ======================================================================
 * Launches `vite preview --port 4173 --host --strictPort`, runs headless Chromium
 * (1440x900, WebGL SwiftShader), and enforces ALL hard gates:
 *   - 0 HTTP 404 / failed requests
 *   - 0 pageerror, 0 console.error (logs all console.warning)
 *   - 0 hardcoded localhost references inside built dist/assets/*.js
 *   - zh-TW mode: 0 leaked English control words outside whitelist
 *   - en mode (via [data-testid="lang-toggle"] and Ctrl+K): 0 CJK chars in
 *     document.body.innerText AND title/aria-label/placeholder/alt across
 *     S31, S15, S11, S30, Hero, Index, and Open Data
 *   - HUD safe-area: all visible [data-hud-annotation] boxes lie inside canvas
 *     with >= 24px inset and do NOT overlap each other
 *   - Download links (metrics.csv, sample_results.json, predictions_freeze.json,
 *     evidence_log.template.csv, .ipynb) all return HTTP 200 from preview origin
 *   - Theme toggle flips data-theme; Ctrl+K -> S30 selects S30
 *   - Captures 10 full-window 1440x900 PNGs for Round N into our artifact dir.
 *
 * Usage:
 *   node d:\TAD\scripts\capture_qa.mjs --round=1
 *   node d:\TAD\scripts\capture_qa.mjs --round=2
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const DIST_ASSETS_DIR = path.join(WEB_DIR, 'dist', 'assets');
const DATA_DIR = path.join(WEB_DIR, 'public', 'data');
const DEFAULT_OUT_DIR =
  'C:\\Users\\henry\\.gemini\\antigravity\\brain\\6a2aa71f-455c-4878-9307-349a205d75ec';
const PREVIEW_PORT = 4173;
const BASE_URL = `http://localhost:${PREVIEW_PORT}`;

const CJK_RE = /[\u4e00-\u9fff]/g;
const LEAKED_EN_CONTROL_RE =
  /\b(PLAY|PAUSE|SPEED|RESET|WEATHER|TELEMETRY|EVENT LOG|DEADLOCK RATE)\b/i;

const REQUIRED_DOWNLOADS = [
  'metrics.csv',
  'sample_results.json',
  'predictions_freeze.json',
  'evidence_log.template.csv',
  '.ipynb',
];

const playwrightUrl = pathToFileURL(
  path.join(WEB_DIR, 'node_modules', 'playwright', 'index.mjs')
).href;
const { chromium } = await import(playwrightUrl);

function parseArgs() {
  const args = process.argv.slice(2);
  let round = 1;
  let outDir = DEFAULT_OUT_DIR;
  let noServer = false;
  for (const a of args) {
    if (a.startsWith('--round=')) round = Number(a.split('=')[1]) || 1;
    if (a.startsWith('--out=')) outDir = a.split('=')[1];
    if (a === '--no-server') noServer = true;
  }
  return { round, outDir, noServer };
}

function loadScenariosCatalog() {
  const idxPath = path.join(DATA_DIR, 'scenarios_index.json');
  const fullPath = path.join(DATA_DIR, 'scenarios_40.json');
  const target = fs.existsSync(idxPath) ? idxPath : fullPath;
  if (!fs.existsSync(target)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(target, 'utf-8'));
    return Array.isArray(raw) ? raw : raw.scenarios || [];
  } catch {
    return [];
  }
}

function pickScenarioCodes(catalog) {
  const findFirst = (pred, fallback) => catalog.find(pred)?.code || fallback;

  // Heavy-downpour freeway (prefer S15 if heavy_downpour, else any freeway heavy_downpour, else any heavy_downpour)
  const s15 = catalog.find((s) => s.code === 'S15');
  const heavyDownpourCode =
    s15?.climate_profile?.weather === 'heavy_downpour'
      ? 'S15'
      : findFirst(
          (s) =>
            s.climate_profile?.weather === 'heavy_downpour' &&
            /freeway|highway|ramp/i.test(
              `${s.road_blueprint?.road_class || ''} ${s.template_id || ''} ${s.name_en || ''}`
            ),
          findFirst((s) => s.climate_profile?.weather === 'heavy_downpour', 'S15')
        );

  // Dense-fog mountain curve
  const denseFogCode = findFirst(
    (s) =>
      s.climate_profile?.weather === 'dense_fog' &&
      /mountain|curve|fog/i.test(
        `${s.road_blueprint?.blueprint_id || ''} ${s.name_en || ''} ${s.name || ''}`
      ),
    findFirst((s) => s.climate_profile?.weather === 'dense_fog', 'S04')
  );

  // Night market or night workzone-flagger
  const nightCode = findFirst(
    (s) =>
      String(s.climate_profile?.time_of_day || '').startsWith('night_') &&
      /night_market|market|workzone|flagger/i.test(
        `${s.road_blueprint?.blueprint_id || ''} ${s.template_id || ''} ${s.name_en || ''} ${s.name || ''}`
      ),
    findFirst(
      (s) => String(s.climate_profile?.time_of_day || '').startsWith('night_'),
      'S25'
    )
  );

  return { heavyDownpourCode, denseFogCode, nightCode };
}

function scanBuiltAssetsForLocalhost() {
  const hits = [];
  if (!fs.existsSync(DIST_ASSETS_DIR)) {
    return ['dist/assets directory missing (run npm run build first)'];
  }
  const files = fs.readdirSync(DIST_ASSETS_DIR).filter((f) => f.endsWith('.js'));
  for (const file of files) {
    const content = fs.readFileSync(path.join(DIST_ASSETS_DIR, file), 'utf-8');
    const re = /https?:\/\/localhost(?::\d+)?|['"`]localhost:\d+/gi;
    let m;
    while ((m = re.exec(content)) !== null) {
      hits.push(`${file}: ${m[0]}`);
      if (hits.length >= 10) break;
    }
  }
  return hits;
}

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
    [viteBin, 'preview', '--port', String(PREVIEW_PORT), '--host', '--strictPort', '--bypass-lock'],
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

async function clickTestId(page, testId) {
  const btn = page.locator(`[data-testid="${testId}"]`).first();
  await btn.waitFor({ state: 'visible', timeout: 8000 });
  await btn.click();
  await page.waitForTimeout(350);
}

async function ensureOverlay(page, key, desiredOn) {
  const btn = page.locator(`[data-testid="toggle-${key}"]`).first();
  await btn.waitFor({ state: 'visible', timeout: 8000 });
  const isOn = await btn.evaluate((el) => {
    const pressed = el.getAttribute('aria-pressed');
    if (pressed === 'true') return true;
    if (pressed === 'false') return false;
    const active = el.getAttribute('data-active');
    if (active === 'true') return true;
    if (active === 'false') return false;
    const t = (el.textContent || '').trim().toLowerCase();
    return /[:：]\s*(on\b|開|開啟)/.test(t);
  });
  if (isOn !== desiredOn) {
    await btn.click();
    await page.waitForTimeout(350);
  }
}

async function selectScenarioViaCmdK(page, code) {
  await page.keyboard.press('Control+k');
  const input = page.locator('[data-testid="cmdk-input"], [cmdk-input]').first();
  await input.waitFor({ state: 'visible', timeout: 6000 });
  await input.fill(code);
  await page.waitForTimeout(350);
  const item = page.locator('[cmdk-item]').filter({ hasText: code }).first();
  await item.waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    (expected) =>
      document
        .querySelector('[data-testid="stage-section"]')
        ?.getAttribute('data-scenario-code') === expected,
    code,
    { timeout: 10000 }
  );
  await page.waitForTimeout(1000);
}

async function scrollToStage(page) {
  await page.waitForTimeout(450);
  await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage-section"]');
    if (stage) {
      const y = stage.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
    }
  });
  await page.waitForTimeout(550);
  // Re-assert in case Lenis eased slightly past top
  await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage-section"]');
    if (stage) {
      const top = stage.getBoundingClientRect().top;
      if (Math.abs(top) > 16) {
        window.scrollTo({ top: Math.max(0, window.scrollY + top), behavior: 'instant' });
      }
    }
  });
  await page.waitForTimeout(300);
}

async function scrollToOpenData(page) {
  await page.evaluate(() => {
    const el =
      document.querySelector('#open-data') ||
      document.querySelector('#data') ||
      document.querySelector('[data-testid="open-data-section"]') ||
      document.querySelector('section:last-of-type');
    if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
  });
  await page.waitForTimeout(550);
}

async function scrubToTime(page, targetSec = 4.6) {
  const pauseBtn = page.locator('[data-testid="play-pause"]').first();
  if ((await pauseBtn.count()) > 0) {
    const isPlaying = await pauseBtn.evaluate((el) => {
      const t = (el.textContent || '').toLowerCase();
      return t.includes('pause') || t.includes('暫停');
    });
    if (isPlaying) {
      await pauseBtn.click();
      await page.waitForTimeout(150);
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
    await page.waitForTimeout(750);
  }
}

async function getCurrentLocale(page) {
  return page.evaluate(() => {
    const htmlLang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (htmlLang.startsWith('en')) return 'en';
    if (htmlLang.startsWith('zh')) return 'zh-TW';
    const stored = localStorage.getItem('tad-locale');
    return stored === 'en' ? 'en' : 'zh-TW';
  });
}

async function ensureLocale(page, desired) {
  const cur = await getCurrentLocale(page);
  if (cur !== desired) {
    await clickTestId(page, 'lang-toggle');
    await page.waitForTimeout(500);
  }
  const after = await getCurrentLocale(page);
  if (after !== desired) {
    throw new Error(`Failed to switch locale to ${desired} (got ${after})`);
  }
}

async function auditEnNoCjk(page, label) {
  return page.evaluate((ctxLabel) => {
    const re = /[\u4e00-\u9fff]/g;
    const issues = [];

    const bodyText = document.body.innerText || '';
    const textMatches = bodyText.match(re);
    if (textMatches && textMatches.length > 0) {
      // Find first few snippets
      const lines = bodyText.split(/\r?\n/).filter((l) => /[\u4e00-\u9fff]/.test(l));
      for (const l of lines.slice(0, 6)) {
        issues.push(`[${ctxLabel}] innerText CJK: "${l.trim().slice(0, 90)}"`);
      }
      if (lines.length > 6) {
        issues.push(`[${ctxLabel}] ...and ${lines.length - 6} more innerText lines with CJK`);
      }
    }

    const attrs = ['title', 'aria-label', 'placeholder', 'alt'];
    const els = document.querySelectorAll('*');
    let attrHits = 0;
    for (const el of els) {
      for (const attr of attrs) {
        const v = el.getAttribute(attr);
        if (v && /[\u4e00-\u9fff]/.test(v)) {
          attrHits++;
          if (attrHits <= 8) {
            issues.push(
              `[${ctxLabel}] attr ${attr} on <${el.tagName.toLowerCase()}> has CJK: "${v.slice(0, 80)}"`
            );
          }
        }
      }
    }
    if (attrHits > 8) {
      issues.push(`[${ctxLabel}] ...and ${attrHits - 8} more attribute CJK hits`);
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
    const bodyText = document.body.innerText || '';
    const lines = bodyText.split(/\r?\n/);
    const hits = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      // Ignore code-like filenames or URLs
      if (/https?:\/\/|\.(json|csv|ipynb)\b/i.test(line)) continue;
      const m = line.match(leakedRe);
      if (m) {
        hits.push(`[${ctxLabel}] leaked EN control word (${m.join(', ')}): "${line.slice(0, 90)}"`);
      }
    }
    return hits;
  }, label);
}

async function auditHudAnnotations(page, label) {
  return page.evaluate((ctxLabel) => {
    const stage = document.querySelector('[data-testid="stage-section"]');
    const canvas = stage?.querySelector('canvas');
    if (!canvas) {
      return { total: 0, clipped: 0, overlaps: 0, issues: [`[${ctxLabel}] stage canvas not found`] };
    }
    const cRect = canvas.getBoundingClientRect();
    const nodes = Array.from(document.querySelectorAll('[data-hud-annotation]'));
    const visibleBoxes = [];
    const issues = [];
    let clipped = 0;
    let overlaps = 0;
    const INSET = 23.5; // 24px spec with 0.5px subpixel tolerance

    for (const el of nodes) {
      const style = window.getComputedStyle(el);
      const opacity = parseFloat(style.opacity || '1');
      if (style.display === 'none' || style.visibility === 'hidden' || opacity < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const text = (el.textContent || '').trim();

      const leftInset = r.left - cRect.left;
      const rightInset = cRect.right - r.right;
      const topInset = r.top - cRect.top;
      const bottomInset = cRect.bottom - r.bottom;

      if (
        leftInset < INSET ||
        rightInset < INSET ||
        topInset < INSET ||
        bottomInset < INSET
      ) {
        clipped++;
        issues.push(
          `[${ctxLabel}] HUD "${text}" inset violation: L=${leftInset.toFixed(1)} R=${rightInset.toFixed(1)} T=${topInset.toFixed(1)} B=${bottomInset.toFixed(1)} (req >= 24px)`
        );
      }
      visibleBoxes.push({ text, r });
    }

    for (let i = 0; i < visibleBoxes.length; i++) {
      for (let j = i + 1; j < visibleBoxes.length; j++) {
        const a = visibleBoxes[i].r;
        const b = visibleBoxes[j].r;
        const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xOverlap > 0.5 && yOverlap > 0.5) {
          overlaps++;
          issues.push(
            `[${ctxLabel}] HUD overlap: "${visibleBoxes[i].text}" <-> "${visibleBoxes[j].text}" (${xOverlap.toFixed(1)}x${yOverlap.toFixed(1)}px)`
          );
        }
      }
    }

    return { total: visibleBoxes.length, clipped, overlaps, issues };
  }, label);
}

async function auditDownloads(page) {
  const links = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('a[href]')).map((a) => ({
      text: (a.textContent || '').trim(),
      href: a.getAttribute('href') || '',
      absHref: a.href,
    }));
  });

  const issues = [];
  const verified = [];

  for (const needle of REQUIRED_DOWNLOADS) {
    const match = links.find(
      (l) => l.href.includes(needle) || l.absHref.includes(needle) || l.text.includes(needle)
    );
    if (!match) {
      issues.push(`Missing download link for "${needle}" in DOM`);
      continue;
    }
    if (!match.absHref.startsWith(BASE_URL)) {
      issues.push(`Download link for "${needle}" not on preview origin: ${match.absHref}`);
      continue;
    }
    try {
      const res = await fetch(match.absHref);
      const body = await res.text();
      if (res.status !== 200) {
        issues.push(`Download ${match.absHref} returned HTTP ${res.status}`);
      } else if (body.length < 10 || /<!doctype html>/i.test(body.slice(0, 80))) {
        issues.push(`Download ${match.absHref} returned HTML fallback or empty body (${body.length} bytes)`);
      } else {
        verified.push(`${needle} -> HTTP ${res.status} (${body.length} bytes)`);
      }
    } catch (err) {
      issues.push(`Download fetch error for ${match.absHref}: ${err.message}`);
    }
  }
  return { verified, issues };
}

async function main() {
  const { round, outDir, noServer } = parseArgs();
  fs.mkdirSync(outDir, { recursive: true });

  const catalog = loadScenariosCatalog();
  const { heavyDownpourCode, denseFogCode, nightCode } = pickScenarioCodes(catalog);
  console.log(
    `[QA Gate] Starting Round ${round} -> ${outDir}\n` +
      `[QA Gate] Selected scenarios: heavy_downpour=${heavyDownpourCode}, dense_fog=${denseFogCode}, night=${nightCode}`
  );

  // Check built JS assets for hardcoded localhost
  const localhostHits = scanBuiltAssetsForLocalhost();

  const server = noServer ? null : startPreviewServer();
  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  const httpErrors = [];
  const failedRequests = [];
  const gateFailures = [];
  let browser = null;

  try {
    await waitForServer(BASE_URL);
    console.log(`[QA Gate] Vite preview ready at ${BASE_URL}`);

    console.log('[QA Gate] Launching Chromium...');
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
    console.log('[QA Gate] Chromium launched.');

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
      else if (msg.type() === 'warning') consoleWarnings.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        httpErrors.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on('requestfailed', (req) => {
      const errText = req.failure()?.errorText || 'unknown';
      // Ignore aborted navigation/prefetch only if truly aborted? No, report all failed requests!
      failedRequests.push(`${req.url()} (${errText})`);
    });

    console.log(`[QA Gate] Navigating to ${BASE_URL}...`);
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await page.waitForTimeout(2000);
    console.log('[QA Gate] Page loaded and stage mounted.');

    const shot = async (filename) => {
      const fullPath = path.join(outDir, `round${round}_${filename}`);
      await page.screenshot({ path: fullPath, fullPage: false, animations: 'disabled', timeout: 30000 });
      console.log(`Captured: ${fullPath}`);
      return fullPath;
    };

    // ------------------------------------------------------------------
    // 1. Theme toggle + Zero-Regression Hero & INDEX captures (zh-TW mode)
    // ------------------------------------------------------------------
    await ensureLocale(page, 'zh-TW');
    const initialTheme = await page.evaluate(() =>
      document.documentElement.getAttribute('data-theme')
    );
    await shot('01_hero_dark.png');

    await clickTestId(page, 'theme-toggle');
    await page.waitForTimeout(800);
    const toggledTheme = await page.evaluate(() =>
      document.documentElement.getAttribute('data-theme')
    );
    if (toggledTheme === initialTheme) {
      gateFailures.push(`Theme toggle did not flip data-theme (stayed "${initialTheme}")`);
    }
    await clickTestId(page, 'theme-toggle');
    await page.waitForTimeout(800);
    const restoredTheme = await page.evaluate(() =>
      document.documentElement.getAttribute('data-theme')
    );
    if (restoredTheme !== initialTheme) {
      gateFailures.push(`Theme toggle restore failed (expected "${initialTheme}", got "${restoredTheme}")`);
    }
    console.log(`[QA Gate] Theme toggle PASS: ${initialTheme} -> ${toggledTheme} -> ${restoredTheme}`);

    // INDEX // 40 hover check
    await page.evaluate(() => {
      const idx = document.querySelector('#index');
      if (idx) idx.scrollIntoView({ behavior: 'instant', block: 'start' });
      else window.scrollTo(0, 920);
    });
    await page.waitForTimeout(600);
    const s11Row = page.locator('[data-testid="scenario-row-S11"]').first();
    if ((await s11Row.count()) > 0) {
      await s11Row.scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      await s11Row.hover();
      await page.waitForTimeout(600);
    }
    await shot('02_index_40.png');

    // Ctrl+K -> S30 assertion
    await selectScenarioViaCmdK(page, 'S30');
    const activeAfterCmdK = await page.evaluate(() =>
      document.querySelector('[data-testid="stage-section"]')?.getAttribute('data-scenario-code')
    );
    if (activeAfterCmdK !== 'S30') {
      gateFailures.push(`Ctrl+K -> S30 failed: active=${activeAfterCmdK}`);
    } else {
      console.log('[QA Gate] Ctrl+K -> S30 PASS');
    }

    // ------------------------------------------------------------------
    // 2. Stage captures (zh-TW mode) + HUD safe-area + zh leaked EN check
    // ------------------------------------------------------------------
    const zhLeaks = [];
    let hudClippedTotal = 0;
    let hudOverlapTotal = 0;
    const hudIssues = [];

    const captureStage = async (code, camMode, opts, targetSec, filename, auditHud = true) => {
      await selectScenarioViaCmdK(page, code);
      await scrollToStage(page);
      await clickTestId(page, camMode === '2.5d' ? 'camera-25d' : 'camera-2d');
      if (opts.lanes !== undefined) await ensureOverlay(page, 'lanes', opts.lanes);
      if (opts.meters !== undefined) await ensureOverlay(page, 'meters', opts.meters);
      if (opts.occlusion !== undefined) await ensureOverlay(page, 'occlusion', opts.occlusion);
      if (opts.obb !== undefined) await ensureOverlay(page, 'obb', opts.obb);
      await scrubToTime(page, targetSec);
      await page.waitForTimeout(900);

      if (auditHud) {
        const hud = await auditHudAnnotations(page, `${code}-zh`);
        hudClippedTotal += hud.clipped;
        hudOverlapTotal += hud.overlaps;
        hudIssues.push(...hud.issues);
      }
      const leaks = await auditZhNoLeakedEnglish(page, `${code}-zh`);
      zhLeaks.push(...leaks);

      if (filename) await shot(filename);
    };

    // Shot 3: S31 peak wet market 2.5D with [ occlusion ] ON
    await captureStage(
      'S31',
      '2.5d',
      { lanes: true, meters: true, occlusion: true, obb: false },
      4.5,
      '03_s31_market_25d_occl.png'
    );

    // Shot 4: Heavy-downpour freeway
    await captureStage(
      heavyDownpourCode,
      '2.5d',
      { lanes: true, meters: true, occlusion: false, obb: false },
      4.5,
      '04_heavy_downpour_freeway.png'
    );

    // Shot 5: Dense-fog mountain curve
    await captureStage(
      denseFogCode,
      '2.5d',
      { lanes: true, meters: true, occlusion: true, obb: false },
      4.5,
      '05_dense_fog_mountain.png'
    );

    // Shot 6: Dusk skewed-offset junction S11 with HUD annotations
    await captureStage(
      'S11',
      '2.5d',
      { lanes: true, meters: true, occlusion: false, obb: false },
      4.5,
      '06_s11_dusk_skewed_hud.png'
    );

    // Shot 7: Night market / night workzone-flagger
    await captureStage(
      nightCode,
      '2.5d',
      { lanes: true, meters: true, occlusion: false, obb: false },
      4.5,
      '07_night_market_workzone.png'
    );

    // Shot 8: S30 ambulance with [ occlusion ] ON
    await captureStage(
      'S30',
      '2.5d',
      { lanes: true, meters: true, occlusion: true, obb: false },
      4.8,
      '08_s30_ambulance_occl.png'
    );

    // Open Data zh leak check + Download link HTTP 200 verification
    await scrollToOpenData(page);
    zhLeaks.push(...(await auditZhNoLeakedEnglish(page, 'OpenData-zh')));
    const downloads = await auditDownloads(page);
    if (downloads.issues.length > 0) {
      gateFailures.push(...downloads.issues);
    }

    // ------------------------------------------------------------------
    // 3. EN mode verification (via [data-testid="lang-toggle"] AND via Ctrl+K)
    // ------------------------------------------------------------------
    await ensureLocale(page, 'en');
    await page.waitForTimeout(500);

    // Also test toggling language via Ctrl+K (switch en -> zh-TW -> en)
    let cmdkLangToggleOk = false;
    try {
      await page.keyboard.press('Control+k');
      const input = page.locator('[data-testid="cmdk-input"], [cmdk-input]').first();
      await input.waitFor({ state: 'visible', timeout: 5000 });
      await input.fill('language');
      await page.waitForTimeout(300);
      const langItem = page
        .locator('[cmdk-item]')
        .filter({ hasText: /language|locale|繁體|中文|english/i })
        .first();
      if ((await langItem.count()) > 0) {
        await langItem.click();
        await page.waitForTimeout(450);
        const afterFirst = await getCurrentLocale(page);
        if (afterFirst === 'zh-TW') {
          cmdkLangToggleOk = true;
          // Switch back to EN via lang-toggle
          await ensureLocale(page, 'en');
        }
      } else {
        await page.keyboard.press('Escape');
      }
    } catch {
      await page.keyboard.press('Escape').catch(() => {});
      await ensureLocale(page, 'en');
    }
    if (!cmdkLangToggleOk) {
      gateFailures.push('Ctrl+K language toggle command not found or did not switch locale');
    } else {
      console.log('[QA Gate] Ctrl+K language toggle PASS');
    }

    // Audit EN mode across S31, S15, S11, S30 and Open Data for ZERO CJK
    const enCjkIssues = [];
    let enTotalTextCjk = 0;
    let enTotalAttrCjk = 0;

    // Shot 9: EN-mode Open Data
    await scrollToOpenData(page);
    await page.waitForTimeout(500);
    const odEnAudit = await auditEnNoCjk(page, 'OpenData-en');
    enTotalTextCjk += odEnAudit.textCjkCount;
    enTotalAttrCjk += odEnAudit.attrCjkCount;
    enCjkIssues.push(...odEnAudit.issues);
    await shot('09_en_opendata.png');

    for (const code of ['S31', 'S15', 'S11', 'S30']) {
      await selectScenarioViaCmdK(page, code);
      await scrollToStage(page);
      await clickTestId(page, 'camera-25d');
      await ensureOverlay(page, 'meters', true);
      await ensureOverlay(page, 'occlusion', code === 'S31' || code === 'S30');
      await scrubToTime(page, 4.5);
      await page.waitForTimeout(700);

      const enAudit = await auditEnNoCjk(page, `${code}-en`);
      enTotalTextCjk += enAudit.textCjkCount;
      enTotalAttrCjk += enAudit.attrCjkCount;
      enCjkIssues.push(...enAudit.issues);

      const hud = await auditHudAnnotations(page, `${code}-en`);
      hudClippedTotal += hud.clipped;
      hudOverlapTotal += hud.overlaps;
      hudIssues.push(...hud.issues);

      if (code === 'S31') {
        await shot('10_en_stage_s31.png');
      }
    }

    // ------------------------------------------------------------------
    // Summary Report
    // ------------------------------------------------------------------
    console.log('\n' + '='.repeat(76));
    console.log(`PLAYWRIGHT PRODUCTION GATE SUMMARY (ROUND ${round})`);
    console.log('='.repeat(76));
    console.log(`HTTP 404/error responses : ${httpErrors.length}`);
    console.log(`Failed network requests  : ${failedRequests.length}`);
    console.log(`Page errors              : ${pageErrors.length}`);
    console.log(`Console errors           : ${consoleErrors.length}`);
    console.log(`Console warnings         : ${consoleWarnings.length}`);
    console.log(`Built localhost leaks    : ${localhostHits.length}`);
    console.log(`EN CJK text matches      : ${enTotalTextCjk}`);
    console.log(`EN CJK attribute matches : ${enTotalAttrCjk}`);
    console.log(`zh-TW leaked EN words    : ${zhLeaks.length}`);
    console.log(`HUD clipped (<24px inset): ${hudClippedTotal}`);
    console.log(`HUD overlapping pairs    : ${hudOverlapTotal}`);
    console.log(`Downloads verified (200) : ${downloads.verified.length}/${REQUIRED_DOWNLOADS.length}`);
    for (const d of downloads.verified) console.log(`  - ${d}`);

    if (consoleWarnings.length > 0) {
      console.log('\n[CONSOLE WARNINGS]');
      for (const w of consoleWarnings.slice(0, 15)) console.log(`  - ${w}`);
    }
    if (httpErrors.length > 0) {
      console.error('\n[HTTP >= 400 ERRORS]');
      for (const e of httpErrors) console.error(`  - ${e}`);
    }
    if (failedRequests.length > 0) {
      console.error('\n[FAILED REQUESTS]');
      for (const e of failedRequests) console.error(`  - ${e}`);
    }
    if (pageErrors.length > 0) {
      console.error('\n[PAGE ERRORS]');
      for (const e of pageErrors) console.error(`  - ${e}`);
    }
    if (consoleErrors.length > 0) {
      console.error('\n[CONSOLE ERRORS]');
      for (const e of consoleErrors) console.error(`  - ${e}`);
    }
    if (localhostHits.length > 0) {
      console.error('\n[LOCALHOST HARDCODED IN BUILT JS]');
      for (const e of localhostHits) console.error(`  - ${e}`);
    }
    if (enCjkIssues.length > 0) {
      console.error('\n[EN MODE CJK VIOLATIONS]');
      for (const e of enCjkIssues.slice(0, 25)) console.error(`  - ${e}`);
    }
    if (zhLeaks.length > 0) {
      console.error('\n[ZH-TW LEAKED ENGLISH CONTROL WORDS]');
      for (const e of zhLeaks.slice(0, 25)) console.error(`  - ${e}`);
    }
    if (hudIssues.length > 0) {
      console.error('\n[HUD SAFE-AREA / OVERLAP VIOLATIONS]');
      for (const e of hudIssues.slice(0, 25)) console.error(`  - ${e}`);
    }
    if (gateFailures.length > 0) {
      console.error('\n[OTHER GATE FAILURES]');
      for (const e of gateFailures) console.error(`  - ${e}`);
    }

    const allPass =
      httpErrors.length === 0 &&
      failedRequests.length === 0 &&
      pageErrors.length === 0 &&
      consoleErrors.length === 0 &&
      localhostHits.length === 0 &&
      enTotalTextCjk === 0 &&
      enTotalAttrCjk === 0 &&
      zhLeaks.length === 0 &&
      hudClippedTotal === 0 &&
      hudOverlapTotal === 0 &&
      gateFailures.length === 0;

    console.log('='.repeat(76));
    if (allPass) {
      console.log(
        `PLAYWRIGHT GATE VERDICT: PASS (404=0, console_err=0, page_err=0, en_cjk=0, zh_leaks=0, hud_clipped=0, hud_overlap=0, downloads=200)`
      );
      process.exitCode = 0;
    } else {
      console.log('PLAYWRIGHT GATE VERDICT: FAIL');
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close();
    if (server && !server.killed) {
      server.kill('SIGTERM');
    }
  }
}

main().catch((err) => {
  console.error('[QA Gate] FATAL:', err);
  process.exit(1);
});
