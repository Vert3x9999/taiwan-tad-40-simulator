#!/usr/bin/env node
/**
 * Taiwan Road Engineering Overhaul — 8 Close-Up QA Screenshots
 * ============================================================
 * Verifies 0 console errors, 0 page errors, 0 HTTP >= 400 errors, and captures all 8 targeted
 * verification PNGs into `d:\TAD\renders\road_overhaul_qa\` (excluded by .gitignore):
 *   1. `01_stop_box_and_turn_box.png`       — S01 2D top-down close-up: stop line -> scooter stop box (right half only, zero divider overlap) -> crosswalk -> 2.4x4.8m two-stage turn box
 *   2. `02_liling_bridge.png`               — S02 Liling Bridge 2.5D: 2x3.25m car lanes + 1x2.25m white-line scooter lane, ZERO concrete car/scooter divider, ZERO left bay, ZERO traffic lights
 *   3. `03_signal_visor_closeup.png`        — S01 FSD chase/low-angle close-up on traffic signal head: black cylindrical sun visors strictly on TOP (+Y) protruding 0.22m outward
 *   4. `04_unified_intersection.png`        — S01 Light Mode full 4-way intersection panorama: symmetric 3.25m lanes, 4-way markings, 3-5 aspect signals
 *   5. `05_highway_and_tunnel.png`          — S07 solid opaque arched long concrete tunnel + open merge ramp + off-road overhead gantry
 *   6. `06_spiral_parking_3d.png`           — S33 real 3D multi-story concrete helical parking building, zero flat ghost ring, zero traffic lights
 *   7. `07_s40_narrow_farm_no_bay.png`      — S40 full 2D top-down: uniform 3.05m width end-to-end, ZERO front passing-bay bulge, zero traffic lights
 *   8. `08_crosswalk_no_island_uniform.png` — S23 2D/2.5D crosswalk close-up: ZERO crosswalk center island, symmetric equal 3.25m lanes
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const OUT_DIR = 'd:\\TAD\\renders\\road_overhaul_qa';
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
  await page.waitForTimeout(1100);
}

async function scrollStageIntoView(page) {
  await page.waitForTimeout(350);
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
  await page.waitForTimeout(250);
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

async function pauseIfPlaying(page) {
  const btn = page.locator('[data-testid="btn-play-pause"]').first();
  if (await btn.count()) {
    const txt = (await btn.innerText()).toLowerCase();
    if (txt.includes('暫停') || txt.includes('pause')) {
      await btn.click();
      await page.waitForTimeout(150);
    }
  }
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

async function setCameraMode(page, mode) {
  const testId =
    mode === '2d' ? 'camera-2d' : mode === 'fsd' ? 'camera-fsd' : 'camera-25d';
  const btn = page.locator(`[data-testid="${testId}"]`).first();
  if (await btn.count()) {
    await btn.click();
    await page.waitForTimeout(1400);
  }
}

async function zoomCanvas(page, wheelSteps = 0, panDx = 0, panDy = 0) {
  const canvas = page.locator('#stage canvas').first();
  const box = await canvas.boundingBox();
  if (!box) return;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  await page.mouse.move(cx, cy);
  if (panDx !== 0 || panDy !== 0) {
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(cx + panDx, cy + panDy, { steps: 10 });
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(250);
  }
  for (let i = 0; i < Math.abs(wheelSteps); i++) {
    await page.mouse.wheel(0, wheelSteps > 0 ? -180 : 180);
    await page.waitForTimeout(90);
  }
  await page.waitForTimeout(700);
}

async function setTheme(page, desired) {
  const cur = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  if (cur !== desired) {
    await page.locator('[data-testid="theme-toggle"]').first().click();
    await page.waitForTimeout(450);
    // Finish ONLY view-transition pseudo-element animations (never cancel Framer Motion infinite loops!)
    await page.evaluate(() => {
      for (const anim of document.getAnimations()) {
        const pseudo = anim.effect && 'pseudoElement' in anim.effect ? String(anim.effect.pseudoElement || '') : '';
        if (pseudo.includes('view-transition')) {
          try {
            anim.finish();
          } catch {
            // ignore
          }
        }
      }
    });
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
      console.log(`[QA Road Overhaul] Captured ${filename}`);
    };

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await waitForStageReady(page);
    await pauseIfPlaying(page);
    await setTheme(page, 'dark');

    // 1. 01_stop_box_and_turn_box.png — S01 2D Top-Down Close-Up (Light mode for ultra-clear road markings)
    await setTheme(page, 'light');
    await selectScenario(page, 'S01');
    await scrollStageIntoView(page);
    await setCameraMode(page, '2d');
    await scrubToSec(page, 2.0);
    await zoomCanvas(page, 4, 80, -35);
    await capture('01_stop_box_and_turn_box.png');

    // 4. 04_unified_intersection.png — S01 Light Mode full 4-way panorama (symmetric 3.25m lanes, 3-5 signals)
    await setCameraMode(page, '2.5d');
    await scrubToSec(page, 3.0);
    await page.waitForTimeout(800);
    await capture('04_unified_intersection.png');

    // 3. 03_signal_visor_closeup.png — S01 FSD perspective right in front of the facing 5-aspect NE cantilever signal head!
    await setTheme(page, 'dark');
    await setCameraMode(page, 'fsd');
    await scrubToSec(page, 14.8); // EGO inside intersection directly facing NE 5-aspect signal head + visors
    await page.waitForTimeout(1000);
    await capture('03_signal_visor_closeup.png');

    // 2. 02_liling_bridge.png — S02 Liling Bridge (2 car lanes + 1 white-line scooter lane, no physical divider, no left bay, no traffic lights)
    await selectScenario(page, 'S02');
    await scrollStageIntoView(page);
    await setCameraMode(page, '2.5d');
    await scrubToSec(page, 4.5);
    await page.waitForTimeout(900);
    await capture('02_liling_bridge.png');

    // 5. 05_highway_and_tunnel.png — S07 solid arched concrete tunnel + open merge ramp + off-road gantry
    await selectScenario(page, 'S07');
    await scrollStageIntoView(page);
    await setCameraMode(page, '2.5d');
    await scrubToSec(page, 5.5);
    await page.waitForTimeout(900);
    await capture('05_highway_and_tunnel.png');

    // Quick smoke load of S15 & S20 (open highway interchanges, zero tunnel, zero clipping gantry)
    await selectScenario(page, 'S15');
    await page.waitForTimeout(450);
    await selectScenario(page, 'S20');
    await page.waitForTimeout(450);

    // 6. 06_spiral_parking_3d.png — S33 real 3D concrete helical parking building (t=1.2s so Model Y + descending SUV are in clear foreground!)
    await setTheme(page, 'light');
    await selectScenario(page, 'S33');
    await scrollStageIntoView(page);
    await setCameraMode(page, '2.5d');
    await scrubToSec(page, 1.2);
    await page.waitForTimeout(1000);
    await capture('06_spiral_parking_3d.png');

    // 7. 07_s40_narrow_farm_no_bay.png — S40 full 2D top-down proving uniform 3.05m width end-to-end (ZERO passing-bay bulge!)
    await selectScenario(page, 'S40');
    await scrollStageIntoView(page);
    await setCameraMode(page, '2d');
    await scrubToSec(page, 3.5);
    await page.waitForTimeout(800);
    await capture('07_s40_narrow_farm_no_bay.png');

    // 8. 08_crosswalk_no_island_uniform.png — S23 crosswalk close-up (ZERO center island, symmetric 3.25m lanes)
    await selectScenario(page, 'S23');
    await scrollStageIntoView(page);
    await setCameraMode(page, '2.5d');
    await scrubToSec(page, 3.0);
    await zoomCanvas(page, 3, 0, 0);
    await capture('08_crosswalk_no_island_uniform.png');

    console.log(
      JSON.stringify(
        {
          consoleErrorCount: consoleErrors.length,
          pageErrorCount: pageErrors.length,
          httpErrorCount: httpErrors.length,
          consoleErrors,
          pageErrors,
          httpErrors,
        },
        null,
        2
      )
    );

    if (consoleErrors.length > 0 || pageErrors.length > 0 || httpErrors.length > 0) {
      throw new Error('Runtime console/page/HTTP errors detected during QA!');
    }
  } catch (err) {
    console.error('[QA Road Overhaul] FAILED:', err);
    process.exitCode = 1;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        // ignore
      }
    }
    if (server && server.pid) {
      try {
        spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {
        try {
          server.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }
    process.exit(process.exitCode || 0);
  }
}

run();
