#!/usr/bin/env node
/**
 * Focused Patch 1.5 QA Capture: `renders/fix1_5_s01_top.png` (S01 2D Top-Down Light Mode)
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const OUT_PATH = 'd:\\TAD\\renders\\fix1_5_s01_top.png';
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
  await page.waitForTimeout(1000);
}

async function run() {
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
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

    // Pause playback
    const playBtn = page.locator('[data-testid="btn-play-pause"]').first();
    if (await playBtn.count()) {
      const txt = (await playBtn.innerText()).toLowerCase();
      if (txt.includes('暫停') || txt.includes('pause')) {
        await playBtn.click();
        await page.waitForTimeout(150);
      }
    }

    // Switch to Light Mode
    const curTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    if (curTheme !== 'light') {
      await page.locator('[data-testid="theme-toggle"]').first().click();
      await page.waitForTimeout(450);
      await page.evaluate(() => {
        for (const anim of document.getAnimations()) {
          const pseudo = anim.effect && 'pseudoElement' in anim.effect ? String(anim.effect.pseudoElement || '') : '';
          if (pseudo.includes('view-transition')) {
            try { anim.finish(); } catch { /* ignore */ }
          }
        }
      });
      await page.waitForTimeout(450);
    }

    // Select S01 via CmdK
    const curCode = await page.locator('[data-testid="stage-section"]').getAttribute('data-scenario-code');
    if (curCode !== 'S01') {
      await page.locator('[data-testid="open-cmdk"]').first().click();
      const input = page.locator('[data-testid="cmdk-input"]');
      await input.waitFor({ state: 'visible', timeout: 8000 });
      await input.fill('S01');
      await page.waitForTimeout(220);
      await page.evaluate(() => {
        for (const item of document.querySelectorAll('[cmdk-item]')) {
          const sp = item.querySelector('span');
          if (sp && sp.textContent?.trim() === 'S01') { item.click(); return; }
        }
      });
      await waitForStageReady(page, 'S01');
    }

    // Scroll stage into view & switch to 2D Top-Down
    await page.evaluate(() => {
      const stage = document.querySelector('#stage');
      const canvas = stage?.querySelector('canvas');
      const frame = canvas?.closest('.border-y, .border');
      if (frame) {
        const r = frame.getBoundingClientRect();
        window.scrollTo({ top: Math.max(0, window.scrollY + r.bottom - window.innerHeight + 16), behavior: 'instant' });
      }
    });
    await page.waitForTimeout(300);

    await page.locator('[data-testid="camera-2d"]').first().click();
    await page.waitForTimeout(1400);

    // Scrub to t = 1.6s (all 4 approach vehicles neatly behind their car stop lines!)
    const slider = page
      .locator('#stage input[type="range"][aria-label*="時間軸"], #stage input[type="range"][aria-label*="timeline" i], #stage input[type="range"][aria-label*="scrubber" i]')
      .first();
    await slider.evaluate((el) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, '1.6');
      else el.value = '1.6';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForTimeout(900);

    await page.mouse.move(8, 8);
    await page.waitForTimeout(250);
    await page.screenshot({ path: OUT_PATH, fullPage: false });
    console.log(`[Patch 1.5 QA] Captured ${OUT_PATH}`);
    console.log(JSON.stringify({ consoleErrors, pageErrors, httpErrors }));
    if (consoleErrors.length || pageErrors.length || httpErrors.length) {
      throw new Error('Runtime console/page/HTTP errors detected');
    }
  } catch (err) {
    console.error('[Patch 1.5 QA] FAILED:', err);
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
