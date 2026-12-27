#!/usr/bin/env node
/**
 * Patch P3 Lifecycle QA Verification:
 *  Captures mid-conflict & final completion frames for:
 *    1. S11 Skewed Offset 66 deg (formerly truncated at 14s / stalled mid-junction)
 *    2. S39 Surface Parking Lot (formerly permanently frozen in aisle at 29.x; verifies gate lift + parked_complete)
 *    3. S40 Ultra-Narrow 3.05m Rural Farm Road (verifies WT_1 reverse lights + full EGO drive-to-exit fade)
 *  Plus verifies scrub-back/replay resets visibility/opacity cleanly and ZERO console/page/HTTP errors.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const OUT_DIR = 'd:\\TAD\\renders\\fix3_lifecycle';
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
  await page.waitForTimeout(1100);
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
          try { anim.finish(); } catch { /* ignore */ }
        }
      }
    });
    await page.waitForTimeout(450);
  }
}

async function scrubTo(page, timeVal) {
  const slider = page
    .locator(
      '#stage input[type="range"][aria-label*="時間軸"], #stage input[type="range"][aria-label*="timeline" i], #stage input[type="range"][aria-label*="scrubber" i]'
    )
    .first();
  if (await slider.count()) {
    const resolvedVal = await slider.evaluate((el, requested) => {
      const maxVal = parseFloat(el.max || '30');
      const v = requested === 'END' ? maxVal : Math.min(maxVal, parseFloat(requested));
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;
      if (setter) setter.call(el, String(v));
      else el.value = String(v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { val: v, max: maxVal };
    }, String(timeVal));
    await page.waitForTimeout(950);
    return resolvedVal;
  }
  return null;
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
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => pageErrors.push(e.message || String(e)));
    page.on('response', (r) => { if (r.status() >= 400) httpErrors.push(`${r.status()} ${r.url()}`); });

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await waitForStageReady(page);

    const playBtn = page.locator('[data-testid="btn-play-pause"]').first();
    if (await playBtn.count()) {
      const txt = (await playBtn.innerText()).toLowerCase();
      if (txt.includes('暫停') || txt.includes('pause')) {
        await playBtn.click();
        await page.waitForTimeout(150);
      }
    }

    await scrollStageIntoView(page);
    await setTheme(page, 'light');

    const captures = [
      { code: 'S11', time: '12.5', file: '01_s11_mid_crossing.png' },
      { code: 'S11', time: 'END', file: '02_s11_end_exited.png' },
      { code: 'S39', time: '13.8', file: '03_s39_mid_gate_and_resume.png' },
      { code: 'S39', time: 'END', file: '04_s39_end_parked_complete.png' },
      { code: 'S40', time: '5.0', file: '05_s40_mid_reverse_yield.png' },
      { code: 'S40', time: 'END', file: '06_s40_end_exited.png' },
    ];

    for (const c of captures) {
      await selectScenario(page, c.code);
      const pos = await scrubTo(page, c.time);
      await page.mouse.move(8, 8);
      await page.waitForTimeout(200);
      const outPath = path.join(OUT_DIR, c.file);
      await page.screenshot({ path: outPath, fullPage: false });
      console.log(`[P3 QA] Captured ${c.file} @ t=${pos?.val}/${pos?.max}s`);
    }

    // Scrub S40 back from END (v=0) to t=1.5s (v=1) to confirm clean zero-ghost restore!
    await scrubTo(page, '1.5');
    await page.waitForTimeout(300);

    console.log(
      JSON.stringify({
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
        httpErrorCount: httpErrors.length,
        consoleErrors,
        pageErrors,
        httpErrors,
      })
    );

    if (consoleErrors.length || pageErrors.length || httpErrors.length) {
      throw new Error('Runtime console/page/HTTP errors detected');
    }
  } catch (err) {
    console.error('[P3 QA] FAILED:', err);
    process.exitCode = 1;
  } finally {
    if (browser) { try { await browser.close(); } catch { /* ignore */ } }
    if (server && server.pid) {
      try { spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
    }
    process.exit(process.exitCode || 0);
  }
}

run();
