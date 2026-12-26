#!/usr/bin/env node
/**
 * Wave 3 Targeted 6-Shot QA & EN Zero-CJK Gate for Taiwan Road Patch
 * ==================================================================
 * Starts `vite preview --port 4173 --host` against `d:\TAD\web\dist`,
 * verifies console/page/HTTP errors == 0, EN CJK == 0 across Home + key TW
 * feature scenarios, and captures 6 representative PNGs into
 * `d:\TAD\renders\tw_patch_qa\`.
 *
 * Optional flag: `--only=01,04` to re-capture specific shots after a hotfix.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const OUT_DIR = 'd:\\TAD\\renders\\tw_patch_qa';
const DATA_DIR = 'd:\\TAD\\web\\public\\data';
const PREVIEW_PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const ONLY_SET = onlyArg
  ? new Set(
      onlyArg
        .slice('--only='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
  : null;

const shouldRunShot = (id) => !ONLY_SET || ONLY_SET.has(id);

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
  await page.waitForTimeout(950);
}

async function scrollStageIntoView(page) {
  await page.waitForTimeout(550);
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

async function setLocale(page, desiredLocale) {
  const isZh = async () => {
    const occ = await page
      .locator('[data-testid="toggle-occlusion"]')
      .first()
      .innerText();
    return occ.includes('視線盲區');
  };
  const wantZh = desiredLocale === 'zh-TW';
  if ((await isZh()) !== wantZh) {
    await page.locator('[data-testid="lang-toggle"]').first().click();
    await page.waitForTimeout(450);
  }
  if ((await isZh()) !== wantZh) {
    throw new Error(`Failed to set locale=${desiredLocale}`);
  }
}

async function setPlaying(page, desiredPlaying) {
  const btn = page.locator('[data-testid="play-pause"]').first();
  await btn.waitFor({ state: 'visible', timeout: 8000 });
  const isPlaying = (await btn.getAttribute('aria-pressed')) === 'true';
  if (isPlaying !== desiredPlaying) {
    await btn.click();
    await page.waitForTimeout(250);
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
  await page.waitForTimeout(450);
}

async function countBodyCjk(page) {
  return page.evaluate(() => {
    const text = document.body.innerText || '';
    const matches = text.match(/[\u4e00-\u9fff]/g) || [];
    return { count: matches.length, sample: matches.slice(0, 20).join('') };
  });
}

function readScenarioSpecialTime(code, fallbackSec) {
  try {
    const traj = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'trajectories', `${code}.json`), 'utf8')
    );
    const p = traj.policies?.ehmi_intent;
    const ms = p?.timeline_milestones;
    if (ms && typeof ms.special_event_s === 'number') {
      return { sec: ms.special_event_s + 0.35, duration: p.duration ?? traj.duration };
    }
    return { sec: fallbackSec, duration: p?.duration ?? traj.duration };
  } catch {
    return { sec: fallbackSec, duration: 20 };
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
    only: ONLY_SET ? Array.from(ONLY_SET) : 'all-6',
    errors: {},
    enCjkChecks: {},
    enTotalCjk: 0,
    timelineCompleteBadge: null,
    milestoneTickCount: 0,
    twFeatureTagsVisible: 0,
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
      await page.waitForTimeout(180);
      const outPath = path.join(OUT_DIR, filename);
      await page.screenshot({ path: outPath, fullPage: false });
      report.screenshots.push(outPath);
      console.log(`[QA] Captured ${filename}`);
    };

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 20000 });
    await waitForStageReady(page, 'S31');
    await setLocale(page, 'zh-TW');

    // Shot 01: S21 — Two-stage turn box + blue sign + no-motorcycle lane + scooter stop box
    if (shouldRunShot('01')) {
      await selectScenario(page, 'S21');
      await scrollStageIntoView(page);
      await scrubToSec(page, 4.2);
      report.twFeatureTagsVisible = await page
        .locator('[data-testid="tw-feature-tag"]')
        .count();
      await capture('01_two_stage_turn_and_no_moto.png');
    }

    // Shot 02: S11 — Green recessed crosswalk + central refuge island + offset left-turn lane
    if (shouldRunShot('02')) {
      await selectScenario(page, 'S11');
      await scrollStageIntoView(page);
      await scrubToSec(page, 4.5);
      await capture('02_green_crosswalk_offset_left.png');
    }

    // Shot 03: S17 — Yellow box junction + rail crossing barrier arms/tracks + optical speed bars
    if (shouldRunShot('03')) {
      await selectScenario(page, 'S17');
      await scrollStageIntoView(page);
      await scrubToSec(page, 7.5);
      await capture('03_yellow_grid_and_rail_or_flashing.png');
    }

    // Shot 04: S27 — Double-parked dooring flap + swerving scooter + teal micro e-bike
    if (shouldRunShot('04')) {
      const s27Meta = readScenarioSpecialTime('S27', 5.2);
      await selectScenario(page, 'S27');
      await scrollStageIntoView(page);
      await scrubToSec(page, s27Meta.sec);
      await capture('04_double_park_dooring_micro_ebike.png');
    }

    // Shot 05: S04 — Reversible lane gantry Red X/Green Arrow + double white dashed + bridge noise
    if (shouldRunShot('05')) {
      await selectScenario(page, 'S04');
      await scrollStageIntoView(page);
      await scrubToSec(page, 5.0);
      await capture('05_reversible_lane_and_bridge_noise.png');
    }

    // EN mode CJK zero-leak check across Home + all key TW feature scenarios + Shot 06
    await setLocale(page, 'en');

    if (!ONLY_SET) {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(250);
      report.enCjkChecks.Home = await countBodyCjk(page);

      const enScenarios = ['S04', 'S10', 'S11', 'S17', 'S19', 'S21', 'S27', 'S29', 'S22'];
      for (const sc of enScenarios) {
        await selectScenario(page, sc);
        await scrollStageIntoView(page);
        report.enCjkChecks[sc] = await countBodyCjk(page);
      }
    } else if (shouldRunShot('06')) {
      await selectScenario(page, 'S22');
      await scrollStageIntoView(page);
      report.enCjkChecks.S22 = await countBodyCjk(page);
    }

    report.enTotalCjk = Object.values(report.enCjkChecks).reduce(
      (sum, r) => sum + r.count,
      0
    );
    if (report.enTotalCjk > 0) {
      report.failures.push(`EN CJK leak: ${JSON.stringify(report.enCjkChecks)}`);
    }

    // Shot 06: S22 in EN mode inside the 1.8s completion hold showing Complete badge + milestones
    if (shouldRunShot('06')) {
      const s22Meta = readScenarioSpecialTime('S22', 26.0);
      await selectScenario(page, 'S22');
      await scrollStageIntoView(page);
      report.milestoneTickCount = await page
        .locator('[data-testid="timeline-milestone-tick"]')
        .count();

      // Scrub to 0.55s before end, switch speed to 2x, press Play -> enters 1.8s completion hold!
      const speed2x = page.locator('#stage button', { hasText: '2x' }).first();
      if (await speed2x.isVisible().catch(() => false)) {
        await speed2x.click();
      }
      await scrubToSec(page, Math.max(0, s22Meta.duration - 0.55));
      await setPlaying(page, true);
      const badgeLoc = page.locator('[data-testid="sim-complete-badge"]').first();
      await badgeLoc.waitFor({ state: 'visible', timeout: 6000 });
      const badgeText = (await badgeLoc.innerText()).trim();
      report.timelineCompleteBadge = badgeText;
      report.enCjkChecks.S22_CompleteHold = await countBodyCjk(page);
      report.enTotalCjk += report.enCjkChecks.S22_CompleteHold.count;
      if (report.enCjkChecks.S22_CompleteHold.count > 0) {
        report.failures.push(`EN CJK leak on completion badge: ${badgeText}`);
      }
      await capture('06_timeline_complete_badge_and_en.png');
    }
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

  console.log('\n=== WAVE 3 TW PATCH 6-SHOT QA SUMMARY ===');
  console.log(JSON.stringify(report, null, 2));
  if (report.failures.length > 0) {
    console.error(`[QA] FAILED (${report.failures.length})`);
    process.exit(1);
  }
  console.log('[QA] ALL 6-SHOT TW PATCH GATES PASSED');
}

run();
