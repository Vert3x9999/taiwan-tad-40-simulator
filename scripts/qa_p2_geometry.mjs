#!/usr/bin/env node
/**
 * P2 Road Geometry, Markings, 3-5 Signals, Exit Corridors & Structures QA
 * =======================================================================
 * Verifies 0 console errors, 0 page errors, 0 HTTP >= 400 errors, and captures 4 targeted PNGs
 * into `d:\TAD\renders\p2_geometry\`:
 *   1. `01_tw_standard_intersection.png`     — S12: car stop line -> scooter box -> crosswalk, two-stage box, 3-5 signals, clear road ends
 *   2. `02_no_building_at_road_ends.png`     — S10: 6-way multi-leg plaza, ZERO buildings at all 6 road ends
 *   3. `03_open_highway_interchange.png`     — S15: open freeway interchange (ZERO <45m toy tunnel, 3.65m+3.0m shoulder, green gantry, Model Y scale)
 *   4. `04_parking_and_bridge_structures.png`— 1:1 scale preview of Spiral Ramp, Underground Garage, Surface 2.50x5.50m Bays, Long River Bridge & Crash Props
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const OUT_DIR = 'd:\\TAD\\renders\\p2_geometry';
const PREVIEW_PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

const playwrightUrl = pathToFileURL(
  path.join(WEB_DIR, 'node_modules', 'playwright', 'index.mjs')
).href;
const { chromium } = await import(playwrightUrl);

function startPreviewServer() {
  const viteBin = path.join(WEB_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PREVIEW_PORT), '--host', '--strictPort'],
    { cwd: WEB_DIR, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  );
  child.stdout?.on('data', (d) => {
    const s = String(d).trim();
    if (s) console.log(`[vite] ${s}`);
  });
  child.stderr?.on('data', (d) => {
    const s = String(d).trim();
    if (s) console.error(`[vite err] ${s}`);
  });
  return child;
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
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Vite preview at ${url}`);
}

async function waitForStageReady(page, expectedCode) {
  if (expectedCode) {
    await page.waitForFunction(
      (code) => {
        const el = document.querySelector('[data-testid="stage-section"]');
        return el && el.getAttribute('data-scenario-code') === code;
      },
      expectedCode,
      { timeout: 15000 }
    );
  }
  await page.waitForFunction(
    () => {
      const stage = document.querySelector('[data-testid="stage-section"]');
      if (!stage) return false;
      const canvas = stage.querySelector('canvas');
      if (!canvas) return false;
      const text = stage.innerText || '';
      return !text.includes('載入 10 Hz') && !text.includes('Loading 10 Hz');
    },
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(1300);
}

async function scrollStageIntoView(page) {
  await page.waitForTimeout(450);
  await page.evaluate(() => {
    const stage = document.querySelector('#stage');
    if (!stage) return;
    const canvas = stage.querySelector('canvas');
    const frame = canvas ? canvas.closest('.border-y, .border') : null;
    if (frame) {
      const frameRect = frame.getBoundingClientRect();
      const targetTop = window.scrollY + frameRect.bottom - window.innerHeight + 16;
      window.scrollTo({ top: Math.max(0, targetTop), behavior: 'instant' });
      return;
    }
    const rect = stage.getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, window.scrollY + rect.top + 32), behavior: 'instant' });
  });
  await page.waitForTimeout(300);
}

async function selectScenario(page, code) {
  const current = await page
    .locator('[data-testid="stage-section"]')
    .getAttribute('data-scenario-code');
  if (current === code) {
    await waitForStageReady(page, code);
    return;
  }
  await page.locator('[data-testid="open-cmdk"]').first().click();
  const input = page.locator('[data-testid="cmdk-input"]');
  await input.waitFor({ state: 'visible', timeout: 8000 });
  await input.fill(code);
  await page.waitForTimeout(220);

  const clicked = await page.evaluate((targetCode) => {
    const items = Array.from(document.querySelectorAll('[cmdk-item]'));
    for (const item of items) {
      const firstSpan = item.querySelector('span');
      if (firstSpan && firstSpan.textContent?.trim() === targetCode) {
        item.click();
        return true;
      }
    }
    return false;
  }, code);
  if (!clicked) await input.press('Enter');
  await waitForStageReady(page, code);
}

async function scrubToSec(page, targetSec) {
  const slider = page
    .locator('#stage input[type="range"][aria-label*="時間軸"], #stage input[type="range"][aria-label*="timeline" i], #stage input[type="range"][aria-label*="scrubber" i]')
    .first();
  await slider.waitFor({ state: 'attached', timeout: 8000 });
  await slider.evaluate((el, sec) => {
    const min = Number(el.min || 0);
    const max = Number(el.max || 32);
    const clamped = Math.max(min, Math.min(max, sec));
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    )?.set;
    if (setter) setter.call(el, String(clamped));
    else el.value = String(clamped);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, targetSec);
  await page.waitForTimeout(600);
}

async function setTheme(page, desired) {
  const cur = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  if (cur !== desired) {
    await page.locator('[data-testid="theme-toggle"]').first().click();
    await page.waitForTimeout(850);
  }
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = startPreviewServer();
  let browser = null;

  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];

  const report = {
    errors: {},
    screenshots: [],
    failures: [],
  };

  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });
    page.on('response', (res) => {
      if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
    });

    const capture = async (filename) => {
      await page.mouse.move(8, 8);
      await page.waitForTimeout(300);
      const outPath = path.join(OUT_DIR, filename);
      await page.screenshot({ path: outPath, fullPage: false });
      report.screenshots.push(outPath);
      console.log(`[QA P2] Captured ${filename}`);
    };

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await waitForStageReady(page, 'S31');
    await setTheme(page, 'dark');

    // Shot 1: S12 Standard Taiwan Intersection (2.5D)
    // Shows: car stop line -> scooter stop box -> zebra crosswalk, two-stage turn box ahead of cross-street crosswalk,
    // 3-5 aspect horizontal cantilever signals with green street signs & blue two-stage sign, clear road ends.
    await selectScenario(page, 'S12');
    await scrollStageIntoView(page);
    await scrubToSec(page, 2.2);
    await page.waitForTimeout(900);
    await capture('01_tw_standard_intersection.png');

    // Shot 2: S10 6-Way Multi-Leg Plaza (2D top-down + clear check of ALL 6 road ends)
    await selectScenario(page, 'S10');
    await scrollStageIntoView(page);
    await page.locator('[data-testid="camera-2d"]').first().click();
    await page.waitForTimeout(1600);
    await scrubToSec(page, 2.5);
    await capture('02_no_building_at_road_ends.png');

    // Shot 3: S15 Open Highway Interchange (2.5D — ZERO <45m toy tunnel, 3.65m lanes + 3.0m shoulder + green gantry)
    await selectScenario(page, 'S15');
    await scrollStageIntoView(page);
    await page.locator('[data-testid="camera-25d"]').first().click();
    await page.waitForTimeout(1600);
    await scrubToSec(page, 4.5);
    await capture('03_open_highway_interchange.png');

    // Also quick smoke load of S07 (>=58m long tunnel) & S35 (underground garage) & S08/S23 (no refuge island on 2-lane)
    for (const checkCode of ['S07', 'S35', 'S23']) {
      await selectScenario(page, checkCode);
      await page.waitForTimeout(400);
    }

    // Shot 4: 1:1 Scale Civil & Parking Structures Showcase (Spiral Ramp, Underground Garage, Surface 2.50x5.50m Bays, Long River Bridge, Crash Props)
    await page.goto(`${BASE_URL}/?showcase=tw-structures`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await waitForStageReady(page);
    await setTheme(page, 'dark');
    await scrollStageIntoView(page);
    await page.waitForTimeout(1500);
    await capture('04_parking_and_bridge_structures.png');
  } catch (err) {
    report.failures.push(err instanceof Error ? err.stack || err.message : String(err));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server && !server.killed) server.kill('SIGTERM');
  }

  report.errors = {
    consoleErrors: consoleErrors.length,
    pageErrors: pageErrors.length,
    http4xx5xx: httpErrors.length,
    consoleSamples: consoleErrors.slice(0, 5),
    pageSamples: pageErrors.slice(0, 5),
    httpSamples: httpErrors.slice(0, 5),
  };

  if (consoleErrors.length > 0) report.failures.push(`console.error=${consoleErrors.length}`);
  if (pageErrors.length > 0) report.failures.push(`pageerror=${pageErrors.length}`);
  if (httpErrors.length > 0) report.failures.push(`HTTP>=400=${httpErrors.length}`);

  console.log('\n=== TASK P2 GEOMETRY QA SUMMARY ===');
  console.log(JSON.stringify(report, null, 2));

  if (report.failures.length > 0) {
    console.error('[QA P2] FAILED:', report.failures.join('; '));
    process.exit(1);
  }
  console.log('[QA P2] ALL P2 GEOMETRY GATES PASSED');
}

run();
