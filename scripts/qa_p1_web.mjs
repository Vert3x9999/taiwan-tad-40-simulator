#!/usr/bin/env node
/**
 * Task 4 #2: Playwright Production Preview QA for P1 Unified Fleet, FSD Chase Cam & Digital Twin Env
 * ===================================================================================================
 * Verifies 0 console/page/HTTP>=400 errors, /models/LICENSES.md HTTP 200, EN 0 CJK on FSD Cam,
 * and captures 3 close-up PNGs into `d:\TAD\renders\p1_web\`:
 *   1. `01_fsd_chase_cam.png`        — [ FSD 視角 ]: 2025 Model Y Juniper rear lightbar, ice-blue ribbon & traffic ahead
 *   2. `02_25d_fleet_cohesion.png`   — 2.5D Dark dusk: Model Y + metallic traffic/scooters + lit-window buildings + branched trees
 *   3. `03_light_mode_reflections.png` — Light daytime: clearcoat speculars & 2048px anisotropy-16 asphalt
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const OUT_DIR = 'd:\\TAD\\renders\\p1_web';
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
  await page.waitForTimeout(1200);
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
  await page.waitForTimeout(550);
}

async function setTheme(page, desired) {
  const cur = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  if (cur !== desired) {
    await page.locator('[data-testid="theme-toggle"]').first().click();
    await page.waitForTimeout(850);
  }
}

async function setLocale(page, desired) {
  const isZh = async () => {
    const txt = await page.locator('[data-testid="camera-fsd"]').first().innerText();
    return txt.includes('視角');
  };
  const wantZh = desired === 'zh-TW';
  if ((await isZh()) !== wantZh) {
    await page.locator('[data-testid="lang-toggle"]').first().click();
    await page.waitForTimeout(450);
  }
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = startPreviewServer();
  let browser = null;

  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  let glbOk = 0;
  let wasmOk = 0;

  const report = {
    errors: {},
    licensesHttpStatus: 0,
    enFsdCjkCount: 0,
    glbOk: 0,
    wasmOk: 0,
    screenshots: [],
    failures: [],
  };

  try {
    await waitForServer(BASE_URL);
    const licRes = await fetch(`${BASE_URL}/models/LICENSES.md`);
    report.licensesHttpStatus = licRes.status;
    if (licRes.status !== 200) {
      report.failures.push(`LICENSES.md returned HTTP ${licRes.status}`);
    }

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
      if (res.url().endsWith('.glb') && res.status() === 200) glbOk++;
      if (res.url().endsWith('.wasm') && res.status() === 200) wasmOk++;
    });

    const capture = async (filename) => {
      await page.mouse.move(8, 8);
      await page.waitForTimeout(250);
      const outPath = path.join(OUT_DIR, filename);
      await page.screenshot({ path: outPath, fullPage: false });
      report.screenshots.push(outPath);
      console.log(`[QA] Captured ${filename}`);
    };

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await waitForStageReady(page, 'S31');
    await setTheme(page, 'dark');
    await setLocale(page, 'zh-TW');

    // 1. Shot 01: [ FSD 視角 ] on S21 at t=1.2s (cruising forward: Model Y Juniper rear lightbar, ice-blue Autopilot ribbon & traffic ahead)
    await selectScenario(page, 'S21');
    await scrollStageIntoView(page);
    await scrubToSec(page, 1.2);
    await page.locator('[data-testid="camera-fsd"]').first().click();
    await page.waitForTimeout(900);
    await capture('01_fsd_chase_cam.png');

    // 2. Shot 02: 2.5D Fleet Cohesion on S21 (dusk lit-window solid buildings + multi-cluster branched trees + Model Y + traffic)
    await page.locator('[data-testid="camera-25d"]').first().click();
    await page.waitForTimeout(1800);
    await scrubToSec(page, 4.2);
    await capture('02_25d_fleet_cohesion.png');

    // 3. Shot 03: Light Mode Daytime Reflections on S01 (clearcoat speculars + solid daylight buildings + 2048px anisotropy-16 asphalt)
    await selectScenario(page, 'S01');
    await scrollStageIntoView(page);
    await setTheme(page, 'light');
    await scrubToSec(page, 3.6);
    await page.waitForTimeout(700);
    await capture('03_light_mode_reflections.png');

    // Quick EN mode check on FSD Cam + Open Data attribution
    await setTheme(page, 'dark');
    await setLocale(page, 'en');
    await page.locator('[data-testid="camera-fsd"]').first().click();
    await page.waitForTimeout(450);
    const cjk = await page.evaluate(() => {
      const m = (document.body.innerText || '').match(/[\u4e00-\u9fff]/g) || [];
      return m.length;
    });
    report.enFsdCjkCount = cjk;
    if (cjk > 0) report.failures.push(`EN FSD mode leaked ${cjk} CJK chars`);
  } catch (err) {
    report.failures.push(err instanceof Error ? err.stack || err.message : String(err));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server && !server.killed) server.kill('SIGTERM');
  }

  report.glbOk = glbOk;
  report.wasmOk = wasmOk;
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

  console.log('\n=== TASK 4 P1 WEB QA SUMMARY ===');
  console.log(JSON.stringify(report, null, 2));
  if (report.failures.length > 0) {
    console.error(`[QA] FAILED (${report.failures.length})`);
    process.exit(1);
  }
  console.log('[QA] ALL P1 WEB GATES PASSED');
}

run();
