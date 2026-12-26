#!/usr/bin/env node
/**
 * Taiwan TAD 40-Scenario Playwright Visual Art Director Capture & QA Script
 * =========================================================================
 * Launches `vite preview --port 4173 --host` cleanly, runs headless Chromium
 * (1440x900, WebGL SwiftShader), verifies:
 *   - 0 console errors & 0 uncaught page errors
 *   - Dark <-> Light theme toggle updates `data-theme` cleanly
 *   - Ctrl+K opens cmdk Command Palette, typing "S30" + Enter selects S30
 * And captures 8 full-window 1440x900 PNGs for Round N into the artifact dir.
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
const DEFAULT_OUT_DIR =
  'C:\\Users\\henry\\.gemini\\antigravity\\brain\\a8f765bf-8a67-4583-bbc5-f2a0daca5c02';
const PREVIEW_PORT = 4173;
const BASE_URL = `http://localhost:${PREVIEW_PORT}`;

const playwrightUrl = pathToFileURL(
  path.join(WEB_DIR, 'node_modules', 'playwright', 'index.mjs')
).href;
const { chromium } = await import(playwrightUrl);

function parseArgs() {
  const args = process.argv.slice(2);
  let round = 1;
  let outDir = DEFAULT_OUT_DIR;
  for (const a of args) {
    if (a.startsWith('--round=')) round = Number(a.split('=')[1]) || 1;
    if (a.startsWith('--out=')) outDir = a.split('=')[1];
  }
  return { round, outDir };
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // keep waiting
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
  child.stdout?.on('data', () => {});
  child.stderr?.on('data', () => {});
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
  const text = (await btn.innerText()).toLowerCase();
  const isOn = text.includes(': on');
  if (isOn !== desiredOn) {
    await btn.click();
    await page.waitForTimeout(300);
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
    { timeout: 8000 }
  );
  await page.waitForTimeout(1000);
}

async function scrollToStage(page) {
  await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage-section"]');
    if (stage) stage.scrollIntoView({ behavior: 'instant', block: 'start' });
  });
  await page.waitForTimeout(600);
}

async function scrubToTime(page, targetSec = 4.8) {
  const pauseBtn = page.locator('[data-testid="play-pause"]').first();
  if ((await pauseBtn.count()) > 0) {
    const label = (await pauseBtn.innerText()).toLowerCase();
    if (label.includes('pause')) {
      await pauseBtn.click();
      await page.waitForTimeout(150);
    }
  }
  const range = page.locator('input[aria-label="Simulation timeline scrubber"]').first();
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
    await page.waitForTimeout(700);
  }
}

async function main() {
  const { round, outDir } = parseArgs();
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`[QA Capture] Starting Round ${round} -> ${outDir}`);
  const server = startPreviewServer();

  const consoleErrors = [];
  const pageErrors = [];
  let browser = null;

  try {
    await waitForServer(BASE_URL);
    console.log(`[QA Capture] Vite preview ready at ${BASE_URL}`);

    browser = await chromium.launch({
      headless: true,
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

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1400);

    const shot = async (filename) => {
      const fullPath = path.join(outDir, `round${round}_${filename}`);
      await page.screenshot({ path: fullPath, fullPage: false });
      console.log(`Captured: ${fullPath}`);
      return fullPath;
    };

    // 1. Dark Obsidian LiDAR Hero + WebGL Shader
    const initialTheme = await page.evaluate(() =>
      document.documentElement.getAttribute('data-theme')
    );
    if (initialTheme !== 'dark') {
      throw new Error(`Expected initial data-theme="dark", got "${initialTheme}"`);
    }
    await shot('01_hero_dark.png');

    // 2. Light Architectural Paper Hero after clicking theme toggle
    await clickTestId(page, 'theme-toggle');
    await page.waitForTimeout(900);
    const lightTheme = await page.evaluate(() =>
      document.documentElement.getAttribute('data-theme')
    );
    if (lightTheme !== 'light') {
      throw new Error(`Theme toggle failed: expected data-theme="light", got "${lightTheme}"`);
    }
    await shot('02_hero_light.png');

    // Switch back to Dark Obsidian for primary inspection
    await clickTestId(page, 'theme-toggle');
    await page.waitForTimeout(900);
    const restoredTheme = await page.evaluate(() =>
      document.documentElement.getAttribute('data-theme')
    );
    if (restoredTheme !== 'dark') {
      throw new Error(`Theme toggle back failed: expected "dark", got "${restoredTheme}"`);
    }

    // 3. INDEX // 40 hover state (sibling 0.25 dimming + arrow + right schematic preview)
    await page.evaluate(() => {
      const idx = document.querySelector('#index');
      if (idx) idx.scrollIntoView({ behavior: 'instant', block: 'start' });
      else window.scrollTo(0, 920);
    });
    await page.waitForTimeout(700);
    const s11Row = page.locator('[data-testid="scenario-row-S11"]').first();
    await s11Row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await s11Row.hover();
    await page.waitForTimeout(700);
    await shot('03_index_hover.png');

    // Test Ctrl+K Command Palette -> S30 assertion
    await selectScenarioViaCmdK(page, 'S30');
    const activeAfterCmdK = await page.evaluate(() =>
      document.querySelector('[data-testid="stage-section"]')?.getAttribute('data-scenario-code')
    );
    if (activeAfterCmdK !== 'S30') {
      throw new Error(`Command Palette Ctrl+K -> S30 failed: active=${activeAfterCmdK}`);
    }
    console.log('[QA Capture] Assertion PASS: Ctrl+K Command Palette -> S30');

    // Helper for stage captures
    const captureStageScenario = async (code, camMode, opts, targetSec, filename) => {
      await selectScenarioViaCmdK(page, code);
      await scrollToStage(page);
      await clickTestId(page, camMode === '2.5d' ? 'camera-25d' : 'camera-2d');
      if (opts.lanes !== undefined) await ensureOverlay(page, 'lanes', opts.lanes);
      if (opts.meters !== undefined) await ensureOverlay(page, 'meters', opts.meters);
      if (opts.occlusion !== undefined) await ensureOverlay(page, 'occlusion', opts.occlusion);
      if (opts.obb !== undefined) await ensureOverlay(page, 'obb', opts.obb);
      await scrubToTime(page, targetSec);
      await page.waitForTimeout(900);
      await shot(filename);
    };

    // 4. S31 2.5D Peak Market
    await captureStageScenario(
      'S31',
      '2.5d',
      { lanes: true, meters: true, occlusion: true, obb: false },
      4.5,
      '04_s31_market_25d.png'
    );

    // 5. S11 2D CAD 66 deg Offset Intersection with [ lanes ] & [ meters ] active
    await captureStageScenario(
      'S11',
      '2d',
      { lanes: true, meters: true, occlusion: false, obb: false },
      4.5,
      '05_s11_skewed_2d.png'
    );

    // 6. S30 High-roof Ambulance siren rings + yielding vehicles
    await captureStageScenario(
      'S30',
      '2.5d',
      { lanes: true, meters: true, occlusion: false, obb: false },
      4.8,
      '06_s30_ambulance.png'
    );

    // 7. S15 National Freeway 1/3 merge ramp + hatched gore forbidden zone
    await captureStageScenario(
      'S15',
      '2.5d',
      { lanes: true, meters: true, occlusion: false, obb: false },
      4.5,
      '07_s15_freeway_ramp.png'
    );

    // 8. S25 Workzone cone taper + animated flagger with red baton + 3.5T truck
    await captureStageScenario(
      'S25',
      '2.5d',
      { lanes: true, meters: true, occlusion: false, obb: false },
      4.5,
      '08_s25_workzone_flagger.png'
    );

    console.log(`[QA Capture] Console errors: ${consoleErrors.length}`);
    console.log(`[QA Capture] Page errors: ${pageErrors.length}`);
    if (consoleErrors.length > 0) {
      console.error('CONSOLE ERRORS:\n', consoleErrors.join('\n'));
    }
    if (pageErrors.length > 0) {
      console.error('PAGE ERRORS:\n', pageErrors.join('\n'));
    }

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      process.exitCode = 1;
    } else {
      console.log(`[QA Capture] Round ${round} ALL ASSERTIONS PASS (0 console/page errors, theme toggle OK, Ctrl+K OK)`);
    }
  } finally {
    if (browser) await browser.close();
    if (server && !server.killed) {
      server.kill('SIGTERM');
    }
  }
}

main().catch((err) => {
  console.error('[QA Capture] FATAL:', err);
  process.exit(1);
});
