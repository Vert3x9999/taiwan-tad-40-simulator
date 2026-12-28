#!/usr/bin/env node
/**
 * Wave 3 Single-Pass QA & Visual Audit Script
 * ===========================================
 * Runs `vite preview --port 4173 --host` against `d:\TAD\web\dist`, verifies all
 * Wave 3 polish sprint checks in one pass, and captures 10 QA screenshots into
 * `d:\TAD\renders\sprint_qa\`.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const OUT_DIR = 'd:\\TAD\\renders\\sprint_qa';
const PREVIEW_PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PREVIEW_PORT}`;
const HOTFIX_ONLY = process.argv.includes('--hotfix');

const CJK_RE = /[\u4e00-\u9fff]/g;
const LEAKED_EN_CONTROL_RE =
  /\b(PLAY|PAUSE|SPEED|RESET|WEATHER|TELEMETRY|EVENT LOG|DEADLOCK RATE|OCCLUSION|METERS|LANES|RAIL|PANEL|QUALITY)\b/i;

const playwrightUrl = pathToFileURL(
  path.join(WEB_DIR, 'node_modules', 'playwright', 'index.mjs')
).href;
const { chromium } = await import(playwrightUrl);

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
  // Wait for loading overlay (if any) to disappear and WebGL to settle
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

async function scrollStageIntoView(page, isMobile = false) {
  // Wait for any Lenis animation to finish, then frame the stage container cleanly
  await page.waitForTimeout(950);
  await page.evaluate((mobile) => {
    const stage = document.querySelector('#stage');
    if (!stage) return;
    const canvas = stage.querySelector('canvas');
    const frame = canvas ? canvas.closest('.border-y, .border') : null;
    if (mobile && frame) {
      const rect = frame.getBoundingClientRect();
      const targetTop = window.scrollY + rect.top - 58;
      window.scrollTo({ top: Math.max(0, targetTop), behavior: 'instant' });
      return;
    }
    if (frame) {
      const frameRect = frame.getBoundingClientRect();
      // Align bottom of stage frame ~16px above viewport bottom so header + full stage + dock all fit
      const targetTop = window.scrollY + frameRect.bottom - window.innerHeight + 16;
      window.scrollTo({ top: Math.max(0, targetTop), behavior: 'instant' });
      return;
    }
    const rect = stage.getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, window.scrollY + rect.top + 32), behavior: 'instant' });
  }, isMobile);
  await page.waitForTimeout(350);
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
  await page.waitForTimeout(250);

  // Click exact scenario item matching code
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

  if (!clicked) {
    await input.press('Enter');
  }
  await waitForStageReady(page, code);
}

async function setPlaying(page, desiredPlaying) {
  const btn = page.locator('[data-testid="play-pause"]').first();
  await btn.waitFor({ state: 'visible', timeout: 8000 });
  const isPlaying = (await btn.getAttribute('aria-pressed')) === 'true';
  if (isPlaying !== desiredPlaying) {
    await btn.click();
    await page.waitForTimeout(300);
  }
}

async function setTheme(page, desiredTheme) {
  const current = await page.evaluate(() =>
    document.documentElement.getAttribute('data-theme')
  );
  if (current !== desiredTheme) {
    await page.locator('[data-testid="theme-toggle"]').first().click();
    await page.waitForTimeout(850);
  }
  const after = await page.evaluate(() =>
    document.documentElement.getAttribute('data-theme')
  );
  if (after !== desiredTheme) {
    throw new Error(`Expected theme=${desiredTheme}, got ${after}`);
  }
}

async function setLocale(page, desiredLocale) {
  const isZh = async () => {
    const occ = await page
      .locator('[data-testid="toggle-occlusion"]')
      .first()
      .innerText();
    return occ.includes('視線盲區');
  };
  const currentZh = await isZh();
  const wantZh = desiredLocale === 'zh-TW';
  if (currentZh !== wantZh) {
    await page.locator('[data-testid="lang-toggle"]').first().click();
    await page.waitForTimeout(450);
  }
  const afterZh = await isZh();
  if (afterZh !== wantZh) {
    throw new Error(`Expected locale=${desiredLocale}, zhDetected=${afterZh}`);
  }
}

function parseSpeedReadout(str) {
  // e.g. "4.20 m/s (15.1 km/h)"
  const m = /([0-9]+(?:\.[0-9]+)?)\s*m\/s\s*\(([0-9]+(?:\.[0-9]+)?)\s*km\/h\)/i.exec(
    str || ''
  );
  if (!m) return null;
  return { mps: Number(m[1]), kmh: Number(m[2]) };
}

async function findEgoHoverSpeed(page) {
  const canvas = page.locator('[data-testid="stage-section"] canvas').first();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas bounding box not found');

  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  const minX = box.x + 40;
  const maxX = box.x + box.width - 40;
  const minY = box.y + 70;
  const maxY = box.y + box.height - 90;

  // Build spiral-outward grid points from canvas center
  const step = 16;
  const points = [];
  const maxCols = Math.ceil((box.width * 0.45) / step);
  const maxRows = Math.ceil((box.height * 0.42) / step);
  for (let r = 0; r <= Math.max(maxCols, maxRows); r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const x = Math.round(cx + dx * step);
        const y = Math.round(cy + dy * step);
        if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
          points.push([x, y]);
        }
      }
    }
  }

  const hoverLoc = page.locator('[data-testid="hover-ego-speed"]');
  for (const [x, y] of points) {
    await page.mouse.move(x, y);
    await page.waitForTimeout(30);
    if (await hoverLoc.isVisible().catch(() => false)) {
      const hoverText = (await hoverLoc.innerText()).trim();
      const railText = (
        await page.locator('[data-testid="rail-ego-speed"]').first().innerText()
      ).trim();
      return { found: true, x, y, hoverText, railText };
    }
  }
  const railText = (
    await page.locator('[data-testid="rail-ego-speed"]').first().innerText()
  ).trim();
  return { found: false, x: null, y: null, hoverText: null, railText };
}

async function checkViewportOverflow(page, width, height, label) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(450);

  const isMobile = width < 768;
  const isTablet = width >= 768 && width < 1280;

  await scrollStageIntoView(page, isMobile);

  let extraChecks = [];

  if (isTablet) {
    const toggle = page.locator('[data-testid="tablet-panel-toggle"]');
    const toggleVisible = await toggle.isVisible();
    if (!toggleVisible) {
      extraChecks.push({ name: 'tablet-panel-toggle', pass: false, detail: 'not visible' });
    } else {
      await toggle.click();
      await page.waitForTimeout(350);
      const drawerMetrics = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="telemetry-rail"]');
        if (!el) return null;
        return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
      });
      extraChecks.push({
        name: 'tablet-drawer',
        pass: Boolean(drawerMetrics && drawerMetrics.scrollWidth <= drawerMetrics.clientWidth),
        ...drawerMetrics,
      });
      await toggle.click();
      await page.waitForTimeout(250);
    }
  } else if (isMobile) {
    const sheetMetricsCollapsed = await page.evaluate(() => {
      const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
      if (!sheet) return null;
      return { scrollWidth: sheet.scrollWidth, clientWidth: sheet.clientWidth };
    });
    extraChecks.push({
      name: 'mobile-sheet-collapsed',
      pass: Boolean(
        sheetMetricsCollapsed &&
          sheetMetricsCollapsed.scrollWidth <= sheetMetricsCollapsed.clientWidth
      ),
      ...sheetMetricsCollapsed,
    });

    // Open half state
    await page.locator('[data-testid="sheet-state-half"]').click();
    await page.waitForTimeout(350);
    const sheetMetricsHalf = await page.evaluate(() => {
      const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
      if (!sheet) return null;
      const body = sheet.querySelector('[data-lenis-prevent]');
      return {
        sheetScrollWidth: sheet.scrollWidth,
        sheetClientWidth: sheet.clientWidth,
        bodyScrollWidth: body ? body.scrollWidth : 0,
        bodyClientWidth: body ? body.clientWidth : 0,
      };
    });
    extraChecks.push({
      name: 'mobile-sheet-half',
      pass: Boolean(
        sheetMetricsHalf &&
          sheetMetricsHalf.sheetScrollWidth <= sheetMetricsHalf.sheetClientWidth &&
          sheetMetricsHalf.bodyScrollWidth <= sheetMetricsHalf.bodyClientWidth
      ),
      ...sheetMetricsHalf,
    });
  } else {
    const railMetrics = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="telemetry-rail"]');
      if (!el) return null;
      return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    });
    extraChecks.push({
      name: 'telemetry-rail',
      pass: Boolean(railMetrics && railMetrics.scrollWidth <= railMetrics.clientWidth),
      ...railMetrics,
    });
  }

  const docMetrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));

  const docPass = docMetrics.scrollWidth <= docMetrics.clientWidth;
  const extrasPass = extraChecks.every((c) => c.pass);

  return {
    label,
    width,
    height,
    docScrollWidth: docMetrics.scrollWidth,
    docClientWidth: docMetrics.clientWidth,
    docPass,
    extraChecks,
    pass: docPass && extrasPass,
  };
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const server = startPreviewServer();
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  let browser = null;

  const report = {
    errors: { consoleErrors: 0, pageErrors: 0, http4xx5xx: 0 },
    s01HoverCheck: null,
    i18n: { enCjkCounts: {}, enTotalCjk: 0, zhOcclusionVisible: false, zhLeakedEnControls: [] },
    responsive: [],
    cdpStress: null,
    screenshots: [],
    failures: [],
  };

  try {
    await waitForServer(BASE_URL);
    console.log(`[QA] Vite preview ready at ${BASE_URL}`);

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
    page.setDefaultTimeout(20000);

    // Track WebGL context loss globally
    await page.addInitScript(() => {
      window.__webglContextLostCount = 0;
      const origAdd = EventTarget.prototype.addEventListener;
      window.addEventListener(
        'webglcontextlost',
        () => {
          window.__webglContextLostCount++;
        },
        true
      );
      const observer = new MutationObserver(() => {
        for (const c of document.querySelectorAll('canvas')) {
          if (!c.__tadWglHooked) {
            c.__tadWglHooked = true;
            origAdd.call(c, 'webglcontextlost', () => {
              window.__webglContextLostCount++;
            });
          }
        }
      });
      document.addEventListener('DOMContentLoaded', () => {
        observer.observe(document.documentElement, { childList: true, subtree: true });
      });
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        httpErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    const capture = async (filename) => {
      await page.mouse.move(8, 8);
      await page.waitForTimeout(150);
      const outPath = path.join(OUT_DIR, filename);
      await page.screenshot({ path: outPath, fullPage: false });
      report.screenshots.push(outPath);
      console.log(`[QA] Captured ${filename}`);
    };

    console.log(`[QA] Navigating to ${BASE_URL}...`);
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await waitForStageReady(page, 'S31');

    // ------------------------------------------------------------
    // 1. zh-TW check on S31 Dark + 03_s31_market_dark.png
    // ------------------------------------------------------------
    await setTheme(page, 'dark');
    await setLocale(page, 'zh-TW');
    await scrollStageIntoView(page);

    const occBtn = page.locator('[data-testid="toggle-occlusion"]').first();
    const occVisible = await occBtn.isVisible();
    const occText = (await occBtn.innerText()).trim();
    report.i18n.zhOcclusionVisible = occVisible && occText.includes('視線盲區');
    report.i18n.zhOcclusionText = occText;
    if (!report.i18n.zhOcclusionVisible) {
      report.failures.push(`zh-TW occlusion button missing 視線盲區: visible=${occVisible}, text=${occText}`);
    }

    // Check stage control buttons for leaked English control words
    const leakedBtns = await page.evaluate((patternSrc) => {
      const re = new RegExp(patternSrc, 'i');
      const stage = document.querySelector('[data-testid="stage-section"]');
      if (!stage) return [];
      const hits = [];
      for (const btn of stage.querySelectorAll('button')) {
        const txt = (btn.innerText || '').trim();
        if (txt && re.test(txt)) {
          hits.push(txt);
        }
      }
      return hits;
    }, LEAKED_EN_CONTROL_RE.source);
    report.i18n.zhLeakedEnControls = leakedBtns;
    if (leakedBtns.length > 0) {
      report.failures.push(`zh-TW leaked English control buttons: ${leakedBtns.join(', ')}`);
    }

    await capture('03_s31_market_dark.png');

    // ------------------------------------------------------------
    // 2. S01 Dark, Paused Hover vs Rail Speed, and S01 Light
    // ------------------------------------------------------------
    await selectScenario(page, 'S01');
    await scrollStageIntoView(page);
    await capture('01_s01_intersection_dark.png');

    // Pause S01 and check Hover vs Rail EGO speed
    await setPlaying(page, false);
    await page.waitForTimeout(300);
    const hoverRes = await findEgoHoverSpeed(page);
    let numericDeltaMps = null;
    let exactMatch = false;
    if (hoverRes.found && hoverRes.hoverText && hoverRes.railText) {
      exactMatch = hoverRes.hoverText === hoverRes.railText;
      const pHover = parseSpeedReadout(hoverRes.hoverText);
      const pRail = parseSpeedReadout(hoverRes.railText);
      if (pHover && pRail) {
        numericDeltaMps = Math.abs(pHover.mps - pRail.mps);
      }
    }
    report.s01HoverCheck = {
      ...hoverRes,
      exactMatch,
      numericDeltaMps,
    };
    if (!hoverRes.found || !exactMatch || numericDeltaMps !== 0) {
      report.failures.push(
        `S01 hover vs rail speed failed: found=${hoverRes.found}, hover="${hoverRes.hoverText}", rail="${hoverRes.railText}", delta=${numericDeltaMps}`
      );
    }
    await page.mouse.move(8, 8);
    await page.waitForTimeout(200);

    // Light mode S01 (skipped in --hotfix mode; 02 unchanged)
    if (!HOTFIX_ONLY) {
      await setTheme(page, 'light');
      await capture('02_s01_intersection_light.png');
      await setTheme(page, 'dark');
    }
    await setPlaying(page, true);

    // ------------------------------------------------------------
    // 3. EN Mode CJK Check (Home, Open Data, S01, S31) + 04_s31_market_en.png
    // ------------------------------------------------------------
    await setLocale(page, 'en');

    const countBodyCjk = async () =>
      page.evaluate(() => {
        const text = document.body.innerText || '';
        const matches = text.match(/[\u4e00-\u9fff]/g) || [];
        return { count: matches.length, sample: matches.slice(0, 20).join('') };
      });

    // S01 in EN
    await scrollStageIntoView(page);
    report.i18n.enCjkCounts.S01 = await countBodyCjk();

    // Home in EN
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(350);
    report.i18n.enCjkCounts.Home = await countBodyCjk();

    // Open Data in EN
    await page.evaluate(() => {
      const el = document.querySelector('#open-data');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    await page.waitForTimeout(350);
    report.i18n.enCjkCounts.OpenData = await countBodyCjk();

    // S31 in EN
    await selectScenario(page, 'S31');
    await scrollStageIntoView(page);
    report.i18n.enCjkCounts.S31 = await countBodyCjk();

    report.i18n.enTotalCjk = Object.values(report.i18n.enCjkCounts).reduce(
      (sum, r) => sum + r.count,
      0
    );
    if (report.i18n.enTotalCjk > 0) {
      report.failures.push(`EN mode CJK leak detected: ${JSON.stringify(report.i18n.enCjkCounts)}`);
    }

    await capture('04_s31_market_en.png');

    // Back to zh-TW for remaining scenarios
    await setLocale(page, 'zh-TW');

    // ------------------------------------------------------------
    // 4. Remaining Scenario Screenshots (Dark, 1440x900)
    // ------------------------------------------------------------
    const remainingShots = HOTFIX_ONLY
      ? [
          ['S11', '07_skewed_offset_intersection.png'],
          ['S13', '08_asymmetric_roundabout_tw.png'],
        ]
      : [
          ['S35', '05_sloped_asymmetric_side.png'],
          ['S09', '06_asymmetric_narrow_alley.png'],
          ['S11', '07_skewed_offset_intersection.png'],
          ['S13', '08_asymmetric_roundabout_tw.png'],
          ['S28', '09_severe_weather_night_rain.png'],
        ];
    for (const [scCode, filename] of remainingShots) {
      await selectScenario(page, scCode);
      await scrollStageIntoView(page);
      await capture(filename);
    }

    // ------------------------------------------------------------
    // 5. Responsive Overflow Check + 10_mobile_390x844_bottom_sheet.png
    // ------------------------------------------------------------
    await selectScenario(page, 'S31');
    const viewports = HOTFIX_ONLY
      ? [[390, 844, 'mobile']]
      : [
          [1440, 900, 'desktop-wide'],
          [1280, 720, 'desktop-compact'],
          [1024, 768, 'tablet'],
          [390, 844, 'mobile'],
        ];
    for (const [w, h, label] of viewports) {
      const res = await checkViewportOverflow(page, w, h, label);
      report.responsive.push(res);
      if (!res.pass) {
        report.failures.push(`Responsive overflow at ${label} (${w}x${h}): ${JSON.stringify(res)}`);
      }
      if (label === 'mobile') {
        const navMetrics = await page.evaluate(() => {
          const header = document.querySelector('header');
          const btns = Array.from(header?.querySelectorAll('button') ?? []).filter(
            (b) => b.getBoundingClientRect().width > 0
          );
          const maxBtnHeight = Math.max(
            0,
            ...btns.map((b) => Math.round(b.getBoundingClientRect().height))
          );
          return {
            headerHeight: header ? Math.round(header.getBoundingClientRect().height) : 0,
            visibleBtnCount: btns.length,
            maxBtnHeight,
          };
        });
        report.mobileTopNav = navMetrics;
        if (navMetrics.maxBtnHeight > 32) {
          report.failures.push(
            `Mobile 390px TopNav button wrapped onto multiple lines: maxBtnHeight=${navMetrics.maxBtnHeight}`
          );
        }
        // Bottom sheet is currently in 'half' state with 3D canvas + dock + sheet visible
        await capture('10_mobile_390x844_bottom_sheet.png');
      }
    }

    // ------------------------------------------------------------
    // 6. CDP 4x CPU Stress Test (S31 playing for 5 seconds)
    // ------------------------------------------------------------
    if (!HOTFIX_ONLY) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(1000);
    await selectScenario(page, 'S31');
    await scrollStageIntoView(page);
    await setPlaying(page, true);
    await page.waitForTimeout(800);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const stressStartQuality = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="quality-toggle"]');
      return {
        mode: btn?.getAttribute('data-quality-mode') ?? null,
        resolved: btn?.getAttribute('data-resolved-quality') ?? null,
        text: btn?.textContent?.trim() ?? null,
      };
    });

    const fpsSample = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const timestamps = [];
          let startT = null;
          const wallStart = performance.now();
          const step = (now) => {
            if (startT === null) {
              startT = now;
              timestamps.push(now);
              requestAnimationFrame(step);
              return;
            }
            timestamps.push(now);
            const elapsed = now - startT;
            if ((elapsed >= 5000 && timestamps.length >= 2) || now - wallStart >= 18000) {
              const elapsedSec = Math.max(elapsed, 1) / 1000;
              const avgFps = (timestamps.length - 1) / elapsedSec;
              resolve({
                frames: timestamps.length,
                elapsedSec: Number(elapsedSec.toFixed(2)),
                avgFps: Number(avgFps.toFixed(2)),
                webglContextLostCount: window.__webglContextLostCount || 0,
              });
              return;
            }
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        })
    );

    const stressEndQuality = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="quality-toggle"]');
      return {
        mode: btn?.getAttribute('data-quality-mode') ?? null,
        resolved: btn?.getAttribute('data-resolved-quality') ?? null,
        text: btn?.textContent?.trim() ?? null,
      };
    });

    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cdp.detach();

    report.cdpStress = {
      ...fpsSample,
      startQuality: stressStartQuality,
      endQuality: stressEndQuality,
      ecoAutoTriggered: stressEndQuality.resolved === 'eco',
    };

    if (fpsSample.webglContextLostCount > 0) {
      report.failures.push(`WebGL context lost during CDP 4x stress: ${fpsSample.webglContextLostCount}`);
    }
    }
  } catch (err) {
    report.failures.push(`Uncaught error: ${err instanceof Error ? err.stack || err.message : String(err)}`);
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (server && !server.killed) {
      server.kill('SIGTERM');
    }
  }

  report.errors = {
    consoleErrors: consoleErrors.length,
    pageErrors: pageErrors.length,
    http4xx5xx: httpErrors.length,
    consoleErrorSamples: consoleErrors.slice(0, 10),
    pageErrorSamples: pageErrors.slice(0, 10),
    httpErrorSamples: httpErrors.slice(0, 10),
  };

  if (consoleErrors.length > 0) {
    report.failures.push(`console.error count = ${consoleErrors.length}`);
  }
  if (pageErrors.length > 0) {
    report.failures.push(`pageerror count = ${pageErrors.length}`);
  }
  if (httpErrors.length > 0) {
    report.failures.push(`HTTP >= 400 count = ${httpErrors.length}`);
  }

  console.log('\n=== WAVE 3 QA POLISH SPRINT SUMMARY ===');
  console.log(JSON.stringify(report, null, 2));

  if (report.failures.length > 0) {
    console.error(`\n[QA] FAILED (${report.failures.length} failures)`);
    process.exit(1);
  }
  console.log('\n[QA] ALL AUTOMATED GATES PASSED');
}

run();
