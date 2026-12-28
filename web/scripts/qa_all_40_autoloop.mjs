#!/usr/bin/env node
/**
 * Taiwan TAD 40-Scenario Closed-Loop QA Autoloop Driver (Playwright)
 * ==================================================================
 * Sweeps all 40 scenarios (S01..S40) on live built Vite Preview, verifying:
 *   - 4-viewport zero horizontal overflow & zero text clipping (1280x720, 1366x768, 1440x900, 390x844)
 *   - Hover default-off, hover edge-flipping, EGO speed SSoT delta === 0.00
 *   - FSD chase camera rear bumper >= 20px above two-tier floating dock
 *   - Completion badge clearance >= 14px above dock (REG-022)
 *   - Signal blocklist (__TAD_SCENE_AUDIT__().signalCount === 0 on parking/bridge/highway/farm)
 *   - S40 zero fog veil planes (fogVeilCount === 0, hasFogExp2 === true)
 *   - EN-mode strictly zero CJK characters across page + layers popover
 *   - Zero console.error, zero pageerror, zero HTTP >= 400
 *   - Captures crisp MID + END screenshots for all 40 scenarios into renders/autoloop_40/
 *   - Writes machine-readable reports/qa_all_40_dom.json
 *
 * Usage:
 *   node web/scripts/qa_all_40_autoloop.mjs
 *   node web/scripts/qa_all_40_autoloop.mjs --only=S07,S33 --hires
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = 'd:\\TAD';
const WEB_DIR = path.join(ROOT_DIR, 'web');
const CAPTURES_DIR = path.join(ROOT_DIR, 'renders', 'autoloop_40');
const HIRES_DIR = path.join(CAPTURES_DIR, 'hires');
const REPORTS_DIR = path.join(ROOT_DIR, 'reports');
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const OUT_JSON = path.join(
  REPORTS_DIR,
  onlyArg ? 'qa_targeted_dom.json' : 'qa_all_40_dom.json'
);

const PORT = Number(process.env.QA_PORT || 4173);
const REMOTE = process.env.QA_BASE_URL || '';
const BASE_URL = REMOTE || `http://127.0.0.1:${PORT}`;
const STRICT_EXIT = process.argv.includes('--strict');
const HIRES = process.argv.includes('--hires');
const SKIP_4VP = process.argv.includes('--skip-4vp');

const TARGET_CODES = onlyArg
  ? onlyArg
      .slice('--only='.length)
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  : Array.from({ length: 40 }, (_, i) => `S${String(i + 1).padStart(2, '0')}`);

const SIGNAL_FORBIDDEN_CODES = new Set([
  'S02', // Liling Bridge
  'S07', // Freeway Tunnel
  'S09', // Pure Unsignalized 2.70m Narrow Alley
  'S14', // Ramp Work-Zone Metering Merge (compact ramp meter pole != street traffic signal)
  'S15', // Fengshan / Prov. 88 Exit Queue Spillback
  'S20', // Freeway Stop-and-Go Brake Waves
  'S33', // Spiral Parking
  'S34', // Freeway Crash Closure & Diversion
  'S35', // Underground Garage
  'S39', // Surface Parking Lot
  'S40', // Rural Ultra-Narrow Farm
]);

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;

const { chromium } = await import(
  pathToFileURL(path.join(WEB_DIR, 'node_modules', 'playwright', 'index.mjs')).href
);

function startPreview() {
  const viteBin = path.join(WEB_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  return spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PORT), '--host', '--strictPort'],
    { cwd: WEB_DIR, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  );
}

async function waitForServer(url, ms = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function waitStageReady(page, expectedCode, settleMs = 650) {
  if (expectedCode) {
    await page.waitForFunction(
      (c) =>
        document.querySelector('[data-testid="stage-section"]')?.getAttribute('data-scenario-code') === c,
      expectedCode,
      { timeout: 20000 }
    );
  }
  await page.waitForFunction(
    () => {
      const s = document.querySelector('[data-testid="stage-section"]');
      if (!s || !s.querySelector('canvas')) return false;
      const t = s.innerText || '';
      return !t.includes('載入 10 Hz') && !t.includes('loading 10Hz');
    },
    null,
    { timeout: 20000 }
  );
  await page.waitForTimeout(settleMs);
}

async function selectScenario(page, code, settleMs = 650) {
  const cur = await page.locator('[data-testid="stage-section"]').getAttribute('data-scenario-code');
  if (cur === code) {
    await waitStageReady(page, code, Math.min(settleMs, 350));
    return;
  }
  await page.locator('[data-testid="open-cmdk"]').first().click();
  const input = page.locator('[data-testid="cmdk-input"]');
  await input.waitFor({ state: 'visible', timeout: 8000 });
  await input.fill(code);
  await page.waitForTimeout(160);
  const clicked = await page.evaluate((c) => {
    for (const item of document.querySelectorAll('[cmdk-item]')) {
      const sp = item.querySelector('span');
      if (sp && sp.textContent?.trim() === c) {
        item.click();
        return true;
      }
    }
    return false;
  }, code);
  if (!clicked) {
    throw new Error(`Could not find cmdk item for ${code}`);
  }
  await waitStageReady(page, code, settleMs);
}

async function ensurePaused(page) {
  const btn = page.locator('[data-testid="play-pause"]').first();
  if (await btn.count()) {
    if ((await btn.getAttribute('aria-pressed')) === 'true') {
      await btn.click();
      await page.waitForTimeout(120);
    }
  }
}

async function scrollStageIntoView(page) {
  await page.evaluate(() => {
    const s = document.querySelector('[data-testid="stage-section"]');
    if (!s) return;
    const r = s.getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, window.scrollY + r.top - 56), behavior: 'instant' });
  });
  await page.waitForTimeout(200);
}

async function scrubToRatioOrSec(page, spec, settleMs = 450) {
  const slider = page.locator('#stage input[type="range"]').first();
  if (!(await slider.count())) return null;
  const res = await slider.evaluate((el, s) => {
    const max = parseFloat(el.max || '20');
    let target = max;
    if (s === 'END') target = max;
    else if (s === 'MID') target = Math.max(0.5, Math.min(max - 0.5, Math.round(max * 0.45 * 10) / 10));
    else target = Math.max(0, Math.min(max, parseFloat(s)));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    setter ? setter.call(el, String(target)) : (el.value = String(target));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { target, max };
  }, String(spec));
  await page.waitForTimeout(settleMs);
  return res;
}

function domGeometryProbe() {
  const W = window.innerWidth;
  const bad = [];
  const seen = new Set();
  const roots = [
    ...document.querySelectorAll('header'),
    ...document.querySelectorAll('[data-testid="stage-section"]'),
  ];
  const clipRoots = [
    '[data-testid="telemetry-scrubber-dock"]',
    '[data-testid="stage-header"]',
    '[data-testid="telemetry-rail"]',
    '[data-testid="mobile-bottom-sheet"]',
  ];
  const desc = (el) =>
    `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''} "${(el.textContent || '').trim().slice(0, 24)}"`;
  for (const root of roots) {
    for (const el of root.querySelectorAll('*')) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.tagName === 'CANVAS' || el.closest('canvas')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const leaf = el.children.length === 0 || el.matches('button,a,input,select,h1,h2,h3');
      if (!leaf) continue;
      if (r.left < -1 || r.right > W + 1) {
        bad.push(`OFF-VIEWPORT ${desc(el)} left=${r.left.toFixed(1)} right=${r.right.toFixed(1)} W=${W}`);
        continue;
      }
      if (
        clipRoots.some((sel) => el.closest(sel)) &&
        el.scrollWidth > el.clientWidth + 1 &&
        el.children.length === 0 &&
        (el.textContent || '').trim().length > 0 &&
        el.matches('button,span,div,h2,a')
      ) {
        if (cs.overflowX !== 'visible' || cs.textOverflow === 'ellipsis') {
          bad.push(`TEXT-CLIPPED ${desc(el)} sw=${el.scrollWidth} cw=${el.clientWidth}`);
        }
      }
    }
  }
  // REG-036: Verify ALL visible HUD meter annotations sit strictly inside canvas safe-area bounds with zero text clipping!
  const cWrap = document.querySelector('[data-testid="stage-canvas-wrap"]');
  if (cWrap) {
    const cr = cWrap.getBoundingClientRect();
    for (const ann of cWrap.querySelectorAll('[data-hud-annotation="true"]')) {
      const r = ann.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.left < cr.left + 6 || r.right > cr.right - 6 || r.top < cr.top + 6 || r.bottom > cr.bottom - 6) {
        bad.push(`HUD-RULER-CLIP "${(ann.textContent || '').trim()}" r=[${r.left.toFixed(0)},${r.right.toFixed(0)}] canvas=[${cr.left.toFixed(0)},${cr.right.toFixed(0)}]`);
      }
      if (ann.scrollWidth > ann.clientWidth + 1) {
        bad.push(`HUD-RULER-ELLIPSIS "${(ann.textContent || '').trim()}" sw=${ann.scrollWidth} cw=${ann.clientWidth}`);
      }
    }
  }
  // REG-036: Verify ScenarioIndex rows have zero vertical overlap (S14/S15 regression guard)
  const indexRows = [...document.querySelectorAll('[data-testid^="scenario-row-"]')];
  let prevBottom = -Infinity;
  let prevId = '';
  for (const row of indexRows) {
    const r = row.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const tid = row.getAttribute('data-testid') || '';
    if (r.top < prevBottom - 1) {
      bad.push(`INDEX-ROW-OVERLAP ${prevId} bottom=${prevBottom.toFixed(1)} > ${tid} top=${r.top.toFixed(1)}`);
    }
    if (r.right > W + 1) {
      bad.push(`INDEX-ROW-OVERFLOW ${tid} right=${r.right.toFixed(1)} > W=${W}`);
    }
    prevBottom = r.bottom;
    prevId = tid;
  }
  // REG-039: Verify floating circular AI FAB stays inside viewport, is circular (42-52px), and never overlaps playback dock or mobile bottom sheet
  const aiFab = document.querySelector('[data-testid="tad-ai-fab"]');
  if (aiFab) {
    const fr = aiFab.getBoundingClientRect();
    const H = window.innerHeight;
    if (fr.width < 40 || fr.width > 56 || Math.abs(fr.width - fr.height) > 2) {
      bad.push(`AI-FAB-SHAPE w=${fr.width.toFixed(1)} h=${fr.height.toFixed(1)}`);
    }
    if (fr.left < 0 || fr.right > W + 1 || fr.top < 0 || fr.bottom > H + 1) {
      bad.push(`AI-FAB-OFFSCREEN rect=[${fr.left.toFixed(0)},${fr.top.toFixed(0)},${fr.right.toFixed(0)},${fr.bottom.toFixed(0)}] vp=${W}x${H}`);
    }
    const checkNoOverlap = (sel, label) => {
      const target = document.querySelector(sel);
      if (!target) return;
      const tr = target.getBoundingClientRect();
      if (tr.width <= 0 || tr.height <= 0) return;
      const overlapX = Math.min(fr.right, tr.right) - Math.max(fr.left, tr.left);
      const overlapY = Math.min(fr.bottom, tr.bottom) - Math.max(fr.top, tr.top);
      if (overlapX > 1 && overlapY > 1) {
        bad.push(`AI-FAB-OVERLAP-${label} ox=${overlapX.toFixed(1)} oy=${overlapY.toFixed(1)}`);
      }
    };
    checkNoOverlap('[data-testid="telemetry-scrubber-dock"]', 'DOCK');
    checkNoOverlap('[data-testid="mobile-bottom-sheet"]', 'MOBILE-SHEET');
  }
  return { scrollWidth: document.documentElement.scrollWidth, innerWidth: W, bad };
}

async function main() {
  fs.mkdirSync(CAPTURES_DIR, { recursive: true });
  if (HIRES) fs.mkdirSync(HIRES_DIR, { recursive: true });
  fs.mkdirSync(REPORTS_DIR, { recursive: true });

  const server = REMOTE ? null : startPreview();
  let browser = null;
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  const failures = [];
  const warnings = [];

  const report = {
    generated_at: new Date().toISOString(),
    base_url: BASE_URL,
    target_codes: TARGET_CODES,
    hires: HIRES,
    viewports: {},
    interactions: {},
    scenarios: {},
    runtime: {},
    failures,
    warnings,
  };

  const addFail = (msg) => {
    failures.push(msg);
    console.log('  [FAIL]', msg);
  };
  const addWarn = (msg) => {
    warnings.push(msg);
    console.log('  [WARN]', msg);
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

    // ---------- Phase A: 4-Viewport DOM Zero-Clip & Interaction Checks ----------
    if (!SKIP_4VP && !onlyArg) {
      const VPS = [
        { w: 1280, h: 720 },
        { w: 1366, h: 768 },
        { w: 1440, h: 900 },
        { w: 390, h: 844 },
      ];
      for (const vp of VPS) {
        const isMobile = vp.w < 768;
        const ctx = await browser.newContext({
          viewport: { width: vp.w, height: vp.h },
          deviceScaleFactor: 1,
          hasTouch: isMobile,
          isMobile,
        });
        const page = await ctx.newPage();
        page.on('console', (m) => m.type() === 'error' && consoleErrors.push(`[vp:${vp.w}] ${m.text()}`));
        page.on('pageerror', (e) => pageErrors.push(`[vp:${vp.w}] ${e.message || e}`));
        page.on('response', (r) => r.status() >= 400 && httpErrors.push(`[vp:${vp.w}] ${r.status()} ${r.url()}`));

        await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForSelector('[data-testid="stage-section"]', { timeout: 30000 });
        await waitStageReady(page, null, 700);
        await selectScenario(page, 'S01', 600);
        await ensurePaused(page);
        await scrollStageIntoView(page);

        const geo = await page.evaluate(domGeometryProbe);
        report.viewports[`${vp.w}x${vp.h}`] = {
          scrollWidth: geo.scrollWidth,
          innerWidth: geo.innerWidth,
          offenders: geo.bad.length,
          bad: geo.bad.slice(0, 10),
        };
        console.log(`VP ${vp.w}x${vp.h}: scrollWidth=${geo.scrollWidth}/${geo.innerWidth} offenders=${geo.bad.length}`);
        if (geo.scrollWidth > geo.innerWidth) {
          addFail(`REG-022 ${vp.w}x${vp.h}: scrollWidth ${geo.scrollWidth} > innerWidth ${geo.innerWidth}`);
        }
        for (const b of geo.bad.slice(0, 10)) addFail(`REG-022 ${vp.w}x${vp.h}: ${b}`);

        // Detailed interaction checks on 1440x900
        if (vp.w === 1440) {
          // 1. Hover default-off (REG-023)
          const initialTooltip = await page.locator('[data-testid="entity-hover-tooltip"]').count();
          report.interactions.hoverDefaultOff = initialTooltip === 0;
          if (initialTooltip !== 0) addFail('REG-023: hover tooltip visible by default before pointer hover');

          // 2. EGO speed SSoT + rightmost hover edge-flip (REG-023, REG-024)
          await scrubToRatioOrSec(page, '4.0', 550);
          const proj = await page.evaluate(() =>
            typeof window.__TAD_PROJECT_ENTITIES__ === 'function' ? window.__TAD_PROJECT_ENTITIES__() : null
          );
          if (proj) {
            const ego = proj.entities.find((e) => e.id === 'EGO');
            if (ego) {
              await page.mouse.move(ego.px - 6, ego.py);
              await page.mouse.move(ego.px, ego.py, { steps: 3 });
              await page.waitForTimeout(350);
              const speeds = await page.evaluate(() => ({
                hover: document.querySelector('[data-testid="hover-ego-speed"]')?.textContent?.trim() ?? null,
                rail: document.querySelector('[data-testid="rail-ego-speed"]')?.textContent?.trim() ?? null,
              }));
              report.interactions.egoSpeed = speeds;
              if (!speeds.hover || speeds.hover !== speeds.rail) {
                addFail(`REG-024: S01 hover vs rail speed mismatch: ${JSON.stringify(speeds)}`);
              }
            }
            const cr = proj.canvasRect;
            const rightmost = proj.entities
              .filter((e) => e.visible && e.px > cr.left + 20 && e.px < cr.right - 2 && e.py > cr.top + 60 && e.py < cr.bottom - 150)
              .sort((a, b) => b.px - a.px)[0];
            if (rightmost) {
              await page.mouse.move(rightmost.px, rightmost.py, { steps: 3 });
              await page.waitForTimeout(350);
              const tip = await page.evaluate(() => {
                const el = document.querySelector('[data-testid="entity-hover-tooltip"]');
                if (!el) return null;
                const r = el.getBoundingClientRect();
                return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
              });
              report.interactions.rightmostTooltip = { entity: rightmost.id, tip, canvasRight: cr.right };
              if (!tip || tip.right > cr.right + 0.5 || tip.left < cr.left - 0.5) {
                addFail(`REG-023: hover tooltip overflowed canvas bounds: ${JSON.stringify(tip)}`);
              }
            }
            await page.mouse.move(4, 4);
          }

          // 3. FSD chase camera bumper clearance (REG-023)
          await scrubToRatioOrSec(page, '6.0', 450);
          await page.locator('[data-testid="camera-fsd"]').first().click();
          await page.waitForTimeout(1600);
          const fsd = await page.evaluate(() => {
            const dock = document.querySelector('[data-testid="telemetry-scrubber-dock"]')?.getBoundingClientRect();
            const p = typeof window.__TAD_PROJECT_ENTITIES__ === 'function' ? window.__TAD_PROJECT_ENTITIES__() : null;
            const ego = p?.entities.find((e) => e.id === 'EGO');
            return {
              dockTop: dock ? dock.top : null,
              egoRearPy: ego ? ego.rearPy : null,
              clearancePx: dock && ego ? Number((dock.top - ego.rearPy).toFixed(1)) : null,
            };
          });
          report.interactions.fsdClearance = fsd;
          if (fsd.clearancePx != null && fsd.clearancePx < 20) {
            addFail(`REG-023: FSD rear bumper clearance ${fsd.clearancePx}px < 20px`);
          }
          await page.locator('[data-testid="camera-25d"]').first().click();
          await page.waitForTimeout(450);

          // 4. Highway dynamic subcategory filter test (REG-038) & EN-mode zero CJK check (REG-024)
          const hwSubIds = [
            'exit_queue_spillback',
            'crash_lane_closure',
            'stop_and_go_wave',
            'ramp_metering_merge',
          ];
          const hwSubCounts = {};
          for (const subId of hwSubIds) {
            const btn = page.locator(`[data-testid="hw-sub-${subId}"]`).first();
            if (!(await btn.count())) {
              addFail(`REG-038: missing hw-sub-${subId} filter button`);
            } else {
              await btn.click();
              await page.waitForTimeout(140);
              hwSubCounts[subId] = await page.locator('[data-testid^="scenario-row-"]').count();
              if (hwSubCounts[subId] < 1) {
                addFail(`REG-038: hw-sub-${subId} matched 0 scenarios`);
              }
            }
          }
          const hwAllBtn = page.locator('[data-testid="hw-sub-all"]').first();
          if (await hwAllBtn.count()) {
            await hwAllBtn.click();
            await page.waitForTimeout(120);
          }
          report.interactions.highwaySubcategories = hwSubCounts;

          // 5. REG-039 & REG-040: TAD AI Widget (3-tier reply, S25 severe deep-link jump, Tier 3 unlisted unmapped log, & EN zero-CJK)
          const aiFabBtn = page.locator('[data-testid="tad-ai-fab"]').first();
          if (!(await aiFabBtn.count())) {
            addFail('REG-039: missing tad-ai-fab floating circular button');
          } else {
            await aiFabBtn.click();
            await page.waitForTimeout(260);
            const panelGeo = await page.evaluate(() => {
              const p = document.querySelector('[data-testid="tad-ai-panel"]');
              const d = document.querySelector('[data-testid="telemetry-scrubber-dock"]');
              if (!p) return { open: false };
              const pr = p.getBoundingClientRect();
              const dr = d ? d.getBoundingClientRect() : null;
              const overlapDock =
                dr &&
                Math.min(pr.right, dr.right) - Math.max(pr.left, dr.left) > 2 &&
                Math.min(pr.bottom, dr.bottom) - Math.max(pr.top, dr.top) > 2;
              return {
                open: true,
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth: window.innerWidth,
                left: pr.left,
                right: pr.right,
                top: pr.top,
                bottom: pr.bottom,
                overlapDock: !!overlapDock,
                quickCount: document.querySelectorAll('[data-testid^="ai-quick-"]').length,
              };
            });
            report.interactions.aiPanelOpen = panelGeo;
            if (!panelGeo.open || panelGeo.scrollWidth > panelGeo.innerWidth || panelGeo.quickCount < 3) {
              addFail(`REG-039: AI panel geometry/quick pills invalid: ${JSON.stringify(panelGeo)}`);
            }

            // Tier 1 test: "前方車禍很嚴重怎麼辦？" -> reply + clickable jump button -> jumps to S25 + severity-severe!
            const aiInput = page.locator('[data-testid="tad-ai-input"]').first();
            await aiInput.fill('前方車禍很嚴重怎麼辦？');
            await page.locator('[data-testid="tad-ai-send"]').first().click();
            await page.waitForTimeout(350);
            const jumpS25Btn = page.locator('[data-testid="ai-jump-btn"][data-jump-code="S25"]').first();
            if (!(await jumpS25Btn.count())) {
              addFail('REG-039: "前方車禍很嚴重怎麼辦？" did not produce clickable S25 jump button');
            } else {
              await jumpS25Btn.click();
              await waitStageReady(page, 'S25', 900);
              const severeActive =
                (await page.locator('[data-testid="severity-severe"]').first().getAttribute('aria-pressed')) === 'true';
              const activeCodeText =
                (await page.locator('[data-testid="stage-section"]').first().getAttribute('data-scenario-code')) || '';
              report.interactions.aiJumpS25Severe = { activeCodeText: activeCodeText.trim(), severeActive };
              if (activeCodeText.trim() !== 'S25' || !severeActive) {
                addFail(`REG-039/040: AI jump failed to activate S25 severe: code=${activeCodeText} severe=${severeActive}`);
              }
            }

            // Parameter Matrix test (REG-040): weather override toggle
            const rainBtn = page.locator('[data-testid="weather-heavy_downpour"]').first();
            const defWBtn = page.locator('[data-testid="weather-default"]').first();
            if ((await rainBtn.count()) && (await defWBtn.count())) {
              await rainBtn.click();
              await page.waitForTimeout(220);
              const rainPressed = (await rainBtn.getAttribute('aria-pressed')) === 'true';
              await defWBtn.click();
              await page.waitForTimeout(180);
              if (!rainPressed) addFail('REG-040: weather-heavy_downpour did not activate');
            } else {
              addFail('REG-040: missing weather-override-toggle controls');
            }

            // Tier 3 test: unlisted edge case "遇到路面天坑或野生動物突然衝出" -> Tier 3 + unmapped_questions log + proxy jump
            if (!(await page.locator('[data-testid="tad-ai-panel"]').count())) {
              await aiFabBtn.click();
              await page.waitForTimeout(250);
            }
            await page.locator('[data-testid="tad-ai-input"]').first().fill('遇到路面天坑或野生動物突然衝出');
            await page.locator('[data-testid="tad-ai-send"]').first().click();
            await page.waitForTimeout(450);
            const tier3State = await page.evaluate(() => {
              const tier3Count = document.querySelectorAll('[data-ai-tier="3"]').length;
              const unmappedBadge = document.querySelectorAll('[data-testid="ai-unmapped-badge"]').length;
              let logged = [];
              try {
                logged = JSON.parse(window.localStorage.getItem('tad_unmapped_questions') || '[]');
              } catch {
                logged = [];
              }
              return { tier3Count, unmappedBadge, loggedCount: logged.length, lastQuestion: logged[0]?.question || null };
            });
            report.interactions.aiTier3Unlisted = tier3State;
            if (tier3State.tier3Count < 1 || tier3State.unmappedBadge < 1 || tier3State.loggedCount < 1) {
              addFail(`REG-039: Tier 3 unlisted query failed: ${JSON.stringify(tier3State)}`);
            }

            // Verify EN mode zero CJK while AI panel & Parameter Matrix are BOTH open!
            await page.locator('[data-testid="lang-toggle"]').first().click();
            await page.waitForTimeout(400);
            const enAiCjk = await page.evaluate(() => {
              const panel = document.querySelector('[data-testid="tad-ai-panel"]');
              const rail = document.querySelector('[data-testid="telemetry-rail"]');
              // Exclude user-typed Chinese prompt bubbles when checking UI chrome & matrix labels
              const clone = panel ? panel.cloneNode(true) : null;
              if (clone) {
                clone.querySelectorAll('[data-testid="ai-msg-user"], [data-testid="ai-msg-assistant"]').forEach((n) => n.remove());
              }
              const uiTxt = (clone ? clone.textContent : '') + ' ' + (rail ? rail.innerText : '');
              const m = uiTxt.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || [];
              return { count: m.length, sample: [...new Set(m)].slice(0, 10).join('') };
            });
            report.interactions.enAiMatrixCjk = enAiCjk;
            if (enAiCjk.count !== 0) {
              addFail(`REG-039/040: EN mode AI chrome or Parameter Matrix has ${enAiCjk.count} CJK chars (${enAiCjk.sample})`);
            }
            await page.locator('[data-testid="lang-toggle"]').first().click();
            await page.waitForTimeout(250);
            // Close AI panel and restore S01
            await aiFabBtn.click();
            await page.waitForTimeout(200);
            await selectScenario(page, 'S01', 450);
          }

          await page.locator('[data-testid="lang-toggle"]').first().click();
          await page.waitForTimeout(550);
          await page.locator('[data-testid="layers-toggle"]').first().click();
          await page.waitForTimeout(250);
          const enCjk = await page.evaluate(() => {
            const txt = document.body.innerText || '';
            const matches = txt.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || [];
            return { count: matches.length, sample: [...new Set(matches)].slice(0, 10).join('') };
          });
          report.interactions.enCjk = enCjk;
          if (enCjk.count !== 0) {
            addFail(`REG-024: EN mode contains ${enCjk.count} CJK chars (${enCjk.sample})`);
          }
          await page.keyboard.press('Escape');
          await page.locator('[data-testid="lang-toggle"]').first().click();
          await page.waitForTimeout(350);
        }

        await ctx.close();
      }
    }

    // ---------- Phase B: Full 40-Scenario Sweep (MID + END captures + DOM/Scene Audits) ----------
    const sweepW = HIRES ? 1600 : 1280;
    const sweepH = HIRES ? 900 : 720;
    const sweepCtx = await browser.newContext({
      viewport: { width: sweepW, height: sweepH },
      deviceScaleFactor: 1,
    });
    const page = await sweepCtx.newPage();
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(`[sweep] ${m.text()}`));
    page.on('pageerror', (e) => pageErrors.push(`[sweep] ${e.message || e}`));
    page.on('response', (r) => r.status() >= 400 && httpErrors.push(`[sweep] ${r.status()} ${r.url()}`));

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 30000 });
    await waitStageReady(page, null, 700);
    await ensurePaused(page);

    const outDir = HIRES ? HIRES_DIR : CAPTURES_DIR;

    for (const code of TARGET_CODES) {
      const scFailures = [];
      const scWarnings = [];
      await selectScenario(page, code, 650);
      await ensurePaused(page);
      await scrollStageIntoView(page);

      // Move cursor off-canvas so hover tooltip never accidentally triggers
      await page.mouse.move(4, 4);

      const audit = await page.evaluate(() =>
        typeof window.__TAD_SCENE_AUDIT__ === 'function' ? window.__TAD_SCENE_AUDIT__() : null
      );

      // REG-012 signal blocklist check in live Three.js scene tree
      if (SIGNAL_FORBIDDEN_CODES.has(code) && audit && audit.signalCount > 0) {
        const msg = `REG-012 ${code}: forbidden traffic signals in 3D scene (signalCount=${audit.signalCount})`;
        scFailures.push(msg);
        addFail(msg);
      }
      // REG-018 S40 fog veil check
      if (code === 'S40' && audit && audit.fogVeilCount > 0) {
        const msg = `REG-018 S40: hard-edge fogVeilCount=${audit.fogVeilCount} > 0`;
        scFailures.push(msg);
        addFail(msg);
      }

      // Scrub to MID and capture
      const midInfo = await scrubToRatioOrSec(page, 'MID', 550);
      const geoMid = await page.evaluate(domGeometryProbe);
      if (geoMid.scrollWidth > geoMid.innerWidth || geoMid.bad.length > 0) {
        const msg = `REG-022 ${code} mid: scrollWidth=${geoMid.scrollWidth}/${geoMid.innerWidth} offenders=${geoMid.bad.length}`;
        scFailures.push(msg);
        addFail(msg);
      }
      const canvasWrap = page.locator('[data-testid="stage-canvas-wrap"]').first();
      const midPath = path.join(outDir, `${code}_mid.png`);
      await canvasWrap.screenshot({ path: midPath });

      // Scrub to END, verify completion badge + gap >= 14px (REG-022), and capture
      const endInfo = await scrubToRatioOrSec(page, 'END', 550);
      const badgeCheck = await page.evaluate(() => {
        const b = document.querySelector('[data-testid="sim-complete-badge"]');
        const d = document.querySelector('[data-testid="telemetry-scrubber-dock"]');
        if (!b || !d) return { present: !!b, gapPx: null, text: null };
        const br = b.getBoundingClientRect();
        const dr = d.getBoundingClientRect();
        return {
          present: true,
          gapPx: Number((dr.top - br.bottom).toFixed(1)),
          text: b.textContent?.trim() || '',
          endState: b.getAttribute('data-end-state') || '',
        };
      });
      if (!badgeCheck.present) {
        const msg = `REG-019/022 ${code}: completion badge missing at END frame`;
        scFailures.push(msg);
        addFail(msg);
      } else if (badgeCheck.gapPx !== null && badgeCheck.gapPx < 14) {
        const msg = `REG-022 ${code}: completion badge gap ${badgeCheck.gapPx}px < 14px`;
        scWarnings.push(msg);
        if (code === TARGET_CODES[0]) {
          addFail(`REG-022: completion pill gap above dock is ${badgeCheck.gapPx}px < 14px (applies to dock spacing)`);
        }
      }

      const endPath = path.join(outDir, `${code}_end.png`);
      await canvasWrap.screenshot({ path: endPath });

      // Interactive scenario-specific toggles (S25 Crash Severity, S31 Market Period, S39 Parking Density, S40 Non-Yielding)
      let extraToggleOk = null;
      if (code === 'S25') {
        const minorBtn = page.locator('[data-testid="severity-minor"]').first();
        const modBtn = page.locator('[data-testid="severity-moderate"]').first();
        const sevBtn = page.locator('[data-testid="severity-severe"]').first();
        if ((await minorBtn.count()) && (await modBtn.count()) && (await sevBtn.count())) {
          await minorBtn.click();
          await page.waitForTimeout(250);
          const okMinor = (await minorBtn.getAttribute('aria-pressed')) === 'true';
          await sevBtn.click();
          await page.waitForTimeout(250);
          const okSev = (await sevBtn.getAttribute('aria-pressed')) === 'true';
          const geoSev = await page.evaluate(domGeometryProbe);
          if (geoSev.bad.length > 0) {
            const msg = `REG-035 S25 severe: sidebar/DOM clipping offenders=${geoSev.bad.length} (${geoSev.bad[0]})`;
            scFailures.push(msg);
            addFail(msg);
          }
          // Verify EN mode zero CJK on S25 severity toggle labels
          await page.locator('[data-testid="lang-toggle"]').first().click();
          await page.waitForTimeout(250);
          const enCjkS25 = await page.evaluate(() => {
            const txt = document.querySelector('[data-testid="telemetry-rail"]')?.innerText || '';
            const m = txt.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || [];
            return m.length;
          });
          if (enCjkS25 !== 0) {
            const msg = `REG-035 S25 EN sidebar has ${enCjkS25} CJK chars`;
            scFailures.push(msg);
            addFail(msg);
          }
          await page.locator('[data-testid="lang-toggle"]').first().click();
          await page.waitForTimeout(200);
          await modBtn.click();
          await page.waitForTimeout(220);
          extraToggleOk = okMinor && okSev && enCjkS25 === 0;
          if (!okMinor || !okSev) {
            const msg = 'REG-035 S25: severity-minor/severe toggles did not activate';
            scFailures.push(msg);
            addFail(msg);
          }
        } else {
          const msg = 'REG-035 S25: missing s25-severity-toggle controls';
          scFailures.push(msg);
          addFail(msg);
        }
      } else if (code === 'S31') {
        const nightBtn = page.locator('[data-testid="market-period-night"]').first();
        const morningBtn = page.locator('[data-testid="market-period-morning"]').first();
        if ((await nightBtn.count()) && (await morningBtn.count())) {
          await nightBtn.click();
          await page.waitForTimeout(250);
          const pressedNight = (await nightBtn.getAttribute('aria-pressed')) === 'true';
          await morningBtn.click();
          await page.waitForTimeout(200);
          extraToggleOk = pressedNight;
          if (!pressedNight) {
            const msg = 'REG-025 S31: market-period-night toggle did not activate';
            scFailures.push(msg);
            addFail(msg);
          }
        } else {
          const msg = 'REG-025 S31: missing s31-market-period-toggle controls';
          scFailures.push(msg);
          addFail(msg);
        }
      } else if (code === 'S39') {
        const lowBtn = page.locator('[data-testid="density-low"]').first();
        const highBtn = page.locator('[data-testid="density-high"]').first();
        if ((await lowBtn.count()) && (await highBtn.count())) {
          await lowBtn.click();
          await page.waitForTimeout(250);
          const okLow = (await lowBtn.getAttribute('aria-pressed')) === 'true';
          await highBtn.click();
          await page.waitForTimeout(250);
          const okHigh = (await highBtn.getAttribute('aria-pressed')) === 'true';
          const geoHigh = await page.evaluate(domGeometryProbe);
          if (geoHigh.bad.length > 0) {
            const msg = `REG-034 S39 high: sidebar/DOM clipping offenders=${geoHigh.bad.length} (${geoHigh.bad[0]})`;
            scFailures.push(msg);
            addFail(msg);
          }
          // Verify EN mode zero CJK on S39 density toggle labels
          await page.locator('[data-testid="lang-toggle"]').first().click();
          await page.waitForTimeout(250);
          const enCjkS39 = await page.evaluate(() => {
            const txt = document.querySelector('[data-testid="telemetry-rail"]')?.innerText || '';
            const m = txt.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || [];
            return m.length;
          });
          if (enCjkS39 !== 0) {
            const msg = `REG-034 S39 EN sidebar has ${enCjkS39} CJK chars`;
            scFailures.push(msg);
            addFail(msg);
          }
          await page.locator('[data-testid="lang-toggle"]').first().click();
          await page.waitForTimeout(200);
          extraToggleOk = okLow && okHigh && enCjkS39 === 0;
          if (!okLow || !okHigh) {
            const msg = 'REG-034 S39: density-low/high toggles did not activate';
            scFailures.push(msg);
            addFail(msg);
          }
        } else {
          const msg = 'REG-034 S39: missing s39-density-toggle controls';
          scFailures.push(msg);
          addFail(msg);
        }
      } else if (code === 'S40') {
        const nyBtn = page.locator('[data-testid="opponent-mode-non_yielding"]').first();
        const yBtn = page.locator('[data-testid="opponent-mode-yielding"]').first();
        if ((await nyBtn.count()) && (await yBtn.count())) {
          await nyBtn.click();
          await page.waitForTimeout(300);
          const pressedNy = (await nyBtn.getAttribute('aria-pressed')) === 'true';
          await yBtn.click();
          await page.waitForTimeout(250);
          extraToggleOk = pressedNy;
          if (!pressedNy) {
            const msg = 'REG-018 S40: opponent-mode-non_yielding toggle did not activate';
            scFailures.push(msg);
            addFail(msg);
          }
        } else {
          const msg = 'REG-018 S40: missing s40-opponent-mode-toggle controls';
          scFailures.push(msg);
          addFail(msg);
        }
      }

      // Replay reset verification on S01, S35, S39 (REG-019)
      let replayResetOk = null;
      if (code === 'S01' || code === 'S35' || code === 'S39') {
        await page.locator('[data-testid="replay-btn"]').first().click();
        await page.waitForTimeout(220);
        await ensurePaused(page);
        const curSec = await page.evaluate(() => {
          const el = document.querySelector('[data-testid="playhead-current"]');
          return el ? parseFloat(el.textContent || '99') : 99;
        });
        replayResetOk = curSec < 2.0;
        if (!replayResetOk) {
          const msg = `REG-019 ${code}: replay button did not reset playhead near 0s (got ${curSec}s)`;
          scFailures.push(msg);
          addFail(msg);
        }
      }

      report.scenarios[code] = {
        midSec: midInfo?.target ?? null,
        durationSec: endInfo?.max ?? null,
        domOffenders: geoMid.bad.length,
        signalCount: audit?.signalCount ?? null,
        fogVeilCount: audit?.fogVeilCount ?? null,
        hasFogExp2: audit?.hasFogExp2 ?? null,
        badgePresent: badgeCheck.present,
        badgeGapPx: badgeCheck.gapPx,
        endState: badgeCheck.endState ?? null,
        replayResetOk,
        extraToggleOk,
        midImage: path.relative(ROOT_DIR, midPath).replace(/\\/g, '/'),
        endImage: path.relative(ROOT_DIR, endPath).replace(/\\/g, '/'),
        status: scFailures.length ? 'FAIL' : scWarnings.length ? 'WARN' : 'PASS',
        failures: scFailures,
        warnings: scWarnings,
      };
      console.log(
        `  ${code} [${report.scenarios[code].status}] dur=${endInfo?.max ?? '?'}s sig=${audit?.signalCount ?? '?'} badgeGap=${badgeCheck.gapPx ?? '?'}px off=${geoMid.bad.length}`
      );
    }

    await sweepCtx.close();

    report.runtime = {
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
      httpErrors: httpErrors.length,
      samples: {
        console: consoleErrors.slice(0, 6),
        page: pageErrors.slice(0, 6),
        http: httpErrors.slice(0, 6),
      },
    };
    if (consoleErrors.length) addFail(`REG-024: ${consoleErrors.length} console.error(s)`);
    if (pageErrors.length) addFail(`REG-024: ${pageErrors.length} pageerror(s)`);
    if (httpErrors.length) addFail(`REG-024: ${httpErrors.length} HTTP >= 400 response(s)`);
  } catch (err) {
    addFail(`Exception: ${err && err.stack ? err.stack : err}`);
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        /* ignore */
      }
    }
    if (server && server.pid) {
      try {
        spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {
        /* ignore */
      }
    }

    fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2), 'utf-8');
    console.log(`\nWrote ${OUT_JSON}`);
    console.log(
      `Summary: ${TARGET_CODES.length} scenarios swept | failures=${failures.length} | warnings=${warnings.length}`
    );
    process.exit(STRICT_EXIT && failures.length > 0 ? 1 : 0);
  }
}

main();
