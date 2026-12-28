#!/usr/bin/env node
/**
 * Patch P2 Structures QA & Live Three.js Scene-Tree Audit:
 *  - Verifies runtime `signalCount === 0` in actual Three.js scene graph across ALL blocklisted scenarios
 *    (S02, S07, S14, S15, S20, S33, S35, S39, S40)
 *  - Verifies `fogVeilCount === 0` and `hasFogExp2 === true` on S40 dense_fog
 *  - Captures 5 close-up PNGs into `d:\TAD\renders\fix2_structures\`:
 *      01_liling_bridge_continuous.png       (S02 Light/Dark default bridge preset)
 *      02_spiral_parking_3d_helix.png        (S33 default parking_spiral preset, t=3.2s)
 *      03_highway_right_merge_white_gore.png (S15 default highway preset, t=4.2s)
 *      04_cutaway_solid_tunnel.png           (S07 default tunnel preset, t=3.6s)
 *      05_s40_clean_305m_fog.png             (S40 default narrow_farm preset, t=3.0s)
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const OUT_DIR = 'd:\\TAD\\renders\\fix2_structures';
const PREVIEW_PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

const playwrightUrl = pathToFileURL(
  path.join(WEB_DIR, 'node_modules', 'playwright', 'index.mjs')
).href;
const { chromium } = await import(playwrightUrl);

function startPreviewServer() {
  const viteBin = path.join(WEB_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  return spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PREVIEW_PORT), '--host', '--strictPort'],
    { cwd: WEB_DIR, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  );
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
  throw new Error(`Timed out waiting for ${url}`);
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

async function selectScenario(page, code) {
  const curCode = await page
    .locator('[data-testid="stage-section"]')
    .getAttribute('data-scenario-code');
  if (curCode !== code) {
    await page.locator('[data-testid="open-cmdk"]').first().click();
    const input = page.locator('[data-testid="cmdk-input"]');
    await input.waitFor({ state: 'visible', timeout: 8000 });
    await input.fill(code);
    await page.waitForTimeout(200);
    await page.evaluate((targetCode) => {
      for (const item of document.querySelectorAll('[cmdk-item]')) {
        const sp = item.querySelector('span');
        if (sp && sp.textContent?.trim() === targetCode) {
          item.click();
          return;
        }
      }
    }, code);
    await waitForStageReady(page, code);
  }
}

async function setTheme(page, targetTheme) {
  const curTheme = await page.evaluate(() =>
    document.documentElement.getAttribute('data-theme')
  );
  if (curTheme !== targetTheme) {
    await page.locator('[data-testid="theme-toggle"]').first().click();
    await page.waitForTimeout(450);
    await page.evaluate(() => {
      for (const anim of document.getAnimations()) {
        const pseudo =
          anim.effect && 'pseudoElement' in anim.effect
            ? String(anim.effect.pseudoElement || '')
            : '';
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

async function scrubTo(page, timeStr) {
  const slider = page
    .locator(
      '#stage input[type="range"][aria-label*="時間軸"], #stage input[type="range"][aria-label*="timeline" i], #stage input[type="range"][aria-label*="scrubber" i]'
    )
    .first();
  if (await slider.count()) {
    await slider.evaluate((el, val) => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      if (setter) setter.call(el, val);
      else el.value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, timeStr);
    await page.waitForTimeout(950);
  }
}

async function scrollStageIntoView(page) {
  await page.evaluate(() => {
    const stage = document.querySelector('#stage');
    const canvas = stage?.querySelector('canvas');
    const frame = canvas?.closest('.border-y, .border');
    if (frame) {
      const r = frame.getBoundingClientRect();
      window.scrollTo({
        top: Math.max(0, window.scrollY + r.bottom - window.innerHeight + 16),
        behavior: 'instant',
      });
    }
  });
  await page.waitForTimeout(300);
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = startPreviewServer();
  let browser = null;
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  const sceneAudits = [];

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
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message || String(e)));
    page.on('response', (r) => {
      if (r.status() >= 400) httpErrors.push(`${r.status()} ${r.url()}`);
    });

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await waitForStageReady(page);

    // Pause playback
    const playBtn = page.locator('[data-testid="btn-play-pause"]').first();
    if (await playBtn.count()) {
      const txt = (await playBtn.innerText()).toLowerCase();
      if (txt.includes('暫停') || txt.includes('pause')) {
        await playBtn.click();
        await page.waitForTimeout(150);
      }
    }

    // Ensure 2.5D mode so all custom camera presets activate
    const btn25d = page.locator('[data-testid="camera-25d"]').first();
    if (await btn25d.count()) {
      await btn25d.click();
      await page.waitForTimeout(400);
    }

    await scrollStageIntoView(page);

    // Light Mode makes road markings, white gore, concrete parapets & tunnel details ultra-clear to inspect!
    await setTheme(page, 'light');

    const shots = [
      { code: 'S02', time: '2.8', file: '01_liling_bridge_continuous.png', theme: 'light' },
      { code: 'S33', time: '2.6', file: '02_spiral_parking_3d_helix.png', theme: 'light' },
      { code: 'S15', time: '4.2', file: '03_highway_right_merge_white_gore.png', theme: 'light' },
      { code: 'S07', time: '4.0', file: '04_cutaway_solid_tunnel.png', theme: 'light' },
      { code: 'S40', time: '3.2', file: '05_s40_clean_305m_fog.png', theme: 'light' },
    ];

    for (const shot of shots) {
      await setTheme(page, shot.theme);
      await selectScenario(page, shot.code);
      await scrubTo(page, shot.time);
      // Wait extra 800ms for smooth camera preset damp transition to settle cleanly
      await page.waitForTimeout(900);
      await page.mouse.move(8, 8);
      await page.waitForTimeout(200);

      const audit = await page.evaluate(() => {
        const fn = window.__TAD_SCENE_AUDIT__;
        return typeof fn === 'function' ? fn() : null;
      });
      sceneAudits.push(audit);

      const outPath = path.join(OUT_DIR, shot.file);
      await page.screenshot({ path: outPath, fullPage: false });
      console.log(`[P2 QA] Captured ${shot.file} | audit=${JSON.stringify(audit)}`);
    }

    // Also audit remaining blocklisted scenarios in live Three.js scene graph: S14, S20, S35, S39
    for (const extraCode of ['S14', 'S20', 'S35', 'S39']) {
      await selectScenario(page, extraCode);
      await page.waitForTimeout(500);
      const audit = await page.evaluate(() => {
        const fn = window.__TAD_SCENE_AUDIT__;
        return typeof fn === 'function' ? fn() : null;
      });
      sceneAudits.push(audit);
      console.log(`[P2 QA] Scene-tree audit ${extraCode}: ${JSON.stringify(audit)}`);
    }

    // Hard runtime scene-tree assertions
    const signalViolations = sceneAudits.filter((a) => !a || a.signalCount !== 0);
    const s40Audit = sceneAudits.find((a) => a && a.scenarioCode === 'S40');
    const fogOk = Boolean(s40Audit && s40Audit.fogVeilCount === 0 && s40Audit.hasFogExp2 === true);

    console.log(
      JSON.stringify(
        {
          consoleErrorCount: consoleErrors.length,
          pageErrorCount: pageErrors.length,
          httpErrorCount: httpErrors.length,
          liveSceneForbiddenSignalViolations: signalViolations.length,
          s40CleanFogExp2Only: fogOk,
          consoleErrors,
          pageErrors,
          httpErrors,
        },
        null,
        2
      )
    );

    if (
      consoleErrors.length ||
      pageErrors.length ||
      httpErrors.length ||
      signalViolations.length ||
      !fogOk
    ) {
      throw new Error('P2 runtime QA assertions failed');
    }
  } catch (err) {
    console.error('[P2 QA] FAILED:', err);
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
        spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], {
          stdio: 'ignore',
        });
      } catch {
        // ignore
      }
    }
    process.exit(process.exitCode || 0);
  }
}

run();
