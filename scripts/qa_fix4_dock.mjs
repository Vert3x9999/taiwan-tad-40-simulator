#!/usr/bin/env node
/**
 * Patch P4 Layout / Dock QA (strict DOM geometry + runtime health).
 * Env: QA_PROBE=1 -> never exit non-zero (just print offenders), QA_BASE_URL -> test a remote Preview URL.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const OUT_DIR = 'd:\\TAD\\renders\\fix4_dock_qa';
const PORT = 4173;
const REMOTE = process.env.QA_BASE_URL || '';
const BASE_URL = REMOTE || `http://127.0.0.1:${PORT}`;
const PROBE = process.env.QA_PROBE === '1';
const SHOTS = process.env.QA_NO_SHOTS !== '1';

const { chromium } = await import(
  pathToFileURL(path.join(WEB_DIR, 'node_modules', 'playwright', 'index.mjs')).href
);

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const failures = [];
const report = {};
const fail = (msg) => {
  failures.push(msg);
  console.log('  [FAIL]', msg);
};

function startPreview() {
  const viteBin = path.join(WEB_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  return spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PORT), '--host', '--strictPort'],
    { cwd: WEB_DIR, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  );
}

async function waitForServer(url, ms = 20000) {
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

async function stageReady(page, code) {
  if (code) {
    await page.waitForFunction(
      (c) =>
        document.querySelector('[data-testid="stage-section"]')?.getAttribute('data-scenario-code') === c,
      code,
      { timeout: 20000 }
    );
  }
  await page.waitForFunction(
    () => {
      const s = document.querySelector('[data-testid="stage-section"]');
      if (!s || !s.querySelector('canvas')) return false;
      const t = s.innerText || '';
      return !t.includes('載入 10 Hz') && !t.includes('Loading 10 Hz');
    },
    null,
    { timeout: 20000 }
  );
  await page.waitForTimeout(1200);
}

async function pickScenario(page, code) {
  const cur = await page.locator('[data-testid="stage-section"]').getAttribute('data-scenario-code');
  if (cur === code) return;
  await page.locator('[data-testid="open-cmdk"]').first().click();
  const input = page.locator('[data-testid="cmdk-input"]');
  await input.waitFor({ state: 'visible', timeout: 8000 });
  await input.fill(code);
  await page.waitForTimeout(250);
  await page.evaluate((c) => {
    for (const item of document.querySelectorAll('[cmdk-item]')) {
      const sp = item.querySelector('span');
      if (sp && sp.textContent?.trim() === c) {
        item.click();
        return;
      }
    }
  }, code);
  await stageReady(page, code);
}

async function pausePlayback(page) {
  const btn = page.locator('[data-testid="play-pause"]').first();
  if (await btn.count()) {
    const pressed = await btn.getAttribute('aria-pressed');
    if (pressed === 'true') {
      await btn.click();
      await page.waitForTimeout(150);
    }
  }
}

async function scrubTo(page, val) {
  const slider = page.locator('#stage input[type="range"]').first();
  if (!(await slider.count())) return null;
  const r = await slider.evaluate((el, v) => {
    const max = parseFloat(el.max || '30');
    const n = v === 'END' ? max : Math.min(max, parseFloat(v));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    setter ? setter.call(el, String(n)) : (el.value = String(n));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { val: n, max };
  }, String(val));
  await page.waitForTimeout(900);
  return r;
}

async function scrollStage(page) {
  await page.evaluate(() => {
    const s = document.querySelector('[data-testid="stage-section"]');
    if (!s) return;
    const r = s.getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, window.scrollY + r.top - 64), behavior: 'instant' });
  });
  await page.waitForTimeout(350);
}

/** Collect every visible leaf-ish element that crosses the viewport's horizontal edges (or is text-clipped). */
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
  const describe = (el) =>
    `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''} "${(el.textContent || '').trim().slice(0, 28)}"`;
  for (const root of roots) {
    for (const el of root.querySelectorAll('*')) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.tagName === 'CANVAS') continue;
      if (el.closest('canvas')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const leaf = el.children.length === 0 || el.matches('button,a,input,select,h1,h2,h3');
      if (!leaf) continue;
      if (r.left < -1 || r.right > W + 1) {
        bad.push(`OFF-VIEWPORT ${describe(el)} left=${r.left.toFixed(1)} right=${r.right.toFixed(1)} W=${W}`);
        continue;
      }
      if (
        clipRoots.some((s) => el.closest(s)) &&
        el.scrollWidth > el.clientWidth + 1 &&
        el.children.length === 0 &&
        (el.textContent || '').trim().length > 0 &&
        el.matches('button,span,div,h2,a')
      ) {
        const o = cs.overflowX;
        if (o !== 'visible' || cs.textOverflow === 'ellipsis') {
          bad.push(`TEXT-CLIPPED ${describe(el)} sw=${el.scrollWidth} cw=${el.clientWidth}`);
        }
      }
    }
  }
  return { scrollWidth: document.documentElement.scrollWidth, innerWidth: W, bad };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = REMOTE ? null : startPreview();
  let browser = null;
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      headless: true,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });

    const VIEWPORTS = [
      { w: 1280, h: 720 },
      { w: 1366, h: 768 },
      { w: 1440, h: 900 },
      { w: 390, h: 844 },
    ];

    let mainPage = null;
    let mainCtx = null;

    for (const vp of VIEWPORTS) {
      console.log(`== viewport ${vp.w}x${vp.h} ==`);
      const isMobile = vp.w < 768;
      const ctx = await browser.newContext({
        viewport: { width: vp.w, height: vp.h },
        deviceScaleFactor: 1,
        hasTouch: isMobile,
        isMobile,
      });
      const page = await ctx.newPage();
      page.on('console', (m) => m.type() === 'error' && consoleErrors.push(`[${vp.w}] ${m.text()}`));
      page.on('pageerror', (e) => pageErrors.push(`[${vp.w}] ${e.message || e}`));
      page.on('response', (r) => r.status() >= 400 && httpErrors.push(`[${vp.w}] ${r.status()} ${r.url()}`));

      await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForSelector('[data-testid="stage-section"]', { timeout: 30000 });
      await stageReady(page);
      await pickScenario(page, 'S01');
      await pausePlayback(page);
      await scrollStage(page);

      const geo = await page.evaluate(domGeometryProbe);
      report[`${vp.w}x${vp.h}`] = { scrollWidth: geo.scrollWidth, innerWidth: geo.innerWidth, offenders: geo.bad.length };
      console.log(`  scrollWidth=${geo.scrollWidth} innerWidth=${geo.innerWidth} offenders=${geo.bad.length}`);
      if (geo.scrollWidth > geo.innerWidth) fail(`${vp.w}: documentElement.scrollWidth ${geo.scrollWidth} > innerWidth ${geo.innerWidth}`);
      for (const b of geo.bad.slice(0, 25)) fail(`${vp.w}: ${b}`);

      if (SHOTS && vp.w === 1280) {
        await page.screenshot({ path: path.join(OUT_DIR, '01_1280x720_full_zero_clip.png') });
      }
      if (SHOTS && isMobile) {
        await page.screenshot({ path: path.join(OUT_DIR, '05_mobile_390x844.png') });
      }

      if (!isMobile && vp.w === 1440) {
        mainPage = page;
        mainCtx = ctx;
      } else {
        await ctx.close();
      }
    }

    // ---------- Desktop-only functional checks on 1440x900 ----------
    const page = mainPage;
    console.log('== functional checks @1440x900 ==');
    await pickScenario(page, 'S01');
    await pausePlayback(page);
    await scrubTo(page, '4.0');
    await scrollStage(page);

    // Hover EGO: speed delta must be exactly 0
    const proj = await page.evaluate(() =>
      typeof window.__TAD_PROJECT_ENTITIES__ === 'function' ? window.__TAD_PROJECT_ENTITIES__() : null
    );
    if (!proj) {
      fail('window.__TAD_PROJECT_ENTITIES__ missing');
    } else {
      const canvasRect = await page.evaluate(() => {
        const r = document.querySelector('[data-testid="stage-canvas-wrap"]')?.getBoundingClientRect();
        return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null;
      });
      const ego = proj.entities.find((e) => e.id === 'EGO');
      if (ego) {
        await page.mouse.move(ego.px - 8, ego.py);
        await page.mouse.move(ego.px, ego.py, { steps: 4 });
        await page.waitForTimeout(500);
        const speeds = await page.evaluate(() => ({
          hover: document.querySelector('[data-testid="hover-ego-speed"]')?.textContent?.trim() ?? null,
          rail: document.querySelector('[data-testid="rail-ego-speed"]')?.textContent?.trim() ?? null,
        }));
        console.log('  EGO speed hover/rail:', JSON.stringify(speeds));
        report.egoSpeed = speeds;
        if (!speeds.hover || !speeds.rail || speeds.hover !== speeds.rail) {
          fail(`S01 hover vs rail EGO speed mismatch: ${JSON.stringify(speeds)}`);
        }
      } else {
        fail('EGO not projectable on canvas');
      }

      // Hover the right-most visible vehicle -> tooltip must stay inside canvas rect
      const cand = proj.entities
        .filter((e) => e.visible && e.px > canvasRect.left + 20 && e.px < canvasRect.right - 2 && e.py > canvasRect.top + 60 && e.py < canvasRect.bottom - 170)
        .sort((a, b) => b.px - a.px);
      const target = cand[0];
      if (!target) {
        fail('no visible hoverable entity found for edge-flip test');
      } else {
        await page.mouse.move(target.px - 6, target.py);
        await page.mouse.move(target.px, target.py, { steps: 4 });
        await page.waitForTimeout(500);
        const tip = await page.evaluate(() => {
          const el = document.querySelector('[data-testid="entity-hover-tooltip"]');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        });
        console.log(`  rightmost entity ${target.id} @ (${target.px.toFixed(0)},${target.py.toFixed(0)}); tooltip=${JSON.stringify(tip)}; canvasRight=${canvasRect.right.toFixed(0)}`);
        report.tooltip = { entity: target.id, tip, canvasRect };
        if (!tip) fail('hover tooltip did not appear');
        else {
          if (tip.right > canvasRect.right + 0.5) fail(`tooltip.right ${tip.right} > canvas.right ${canvasRect.right}`);
          if (tip.left < canvasRect.left - 0.5) fail(`tooltip.left ${tip.left} < canvas.left ${canvasRect.left}`);
          if (tip.top < canvasRect.top - 0.5 || tip.bottom > canvasRect.bottom + 0.5) fail('tooltip vertical overflow');
        }
      }
      // Synthetic extreme: park the cursor at the far-right edge of the canvas above an entity (force flip)
      const extreme = proj.entities.filter((e) => e.visible).sort((a, b) => b.px - a.px)[0];
      if (extreme) {
        await page.mouse.move(Math.min(extreme.px, canvasRect.right - 3), extreme.py, { steps: 3 });
        await page.waitForTimeout(400);
        const tip2 = await page.evaluate(() => {
          const el = document.querySelector('[data-testid="entity-hover-tooltip"]');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { right: r.right };
        });
        if (tip2 && tip2.right > canvasRect.right + 0.5) fail(`edge tooltip.right ${tip2.right} > canvas.right ${canvasRect.right}`);
      }
    }
    await page.mouse.move(8, 8);

    // Dock geometry & Layers popover
    const layersBtn = page.locator('[data-testid="layers-toggle"]').first();
    if (!(await layersBtn.count())) fail('layers-toggle button missing');
    else {
      await layersBtn.click();
      await page.waitForTimeout(350);
      const pop = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="layers-popover"]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const items = [...el.querySelectorAll('button')].map((b) => b.getAttribute('data-testid'));
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, items, W: window.innerWidth };
      });
      console.log('  layers popover:', JSON.stringify(pop));
      if (!pop) fail('layers popover did not open');
      else {
        if (pop.left < -1 || pop.right > pop.W + 1) fail('layers popover off-viewport');
        for (const id of ['toggle-obb', 'toggle-lanes', 'toggle-occlusion', 'toggle-meters', 'quality-toggle', 'toggle-legend']) {
          if (!pop.items.includes(id)) fail(`layers popover missing ${id}`);
        }
        const geo = await page.evaluate(domGeometryProbe);
        for (const b of geo.bad) fail(`popover-open: ${b}`);
      }
      if (SHOTS) await page.screenshot({ path: path.join(OUT_DIR, '02_layers_popover_open.png') });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    }

    // FSD camera bumper-above-dock screenshot
    await scrubTo(page, '6.0');
    await page.locator('[data-testid="camera-fsd"]').first().click();
    await page.waitForTimeout(2200);
    const fsd = await page.evaluate(() => {
      const dock = document.querySelector('[data-testid="telemetry-scrubber-dock"]')?.getBoundingClientRect();
      const p = typeof window.__TAD_PROJECT_ENTITIES__ === 'function' ? window.__TAD_PROJECT_ENTITIES__() : null;
      const ego = p?.entities.find((e) => e.id === 'EGO');
      return { dockTop: dock ? dock.top : null, egoRearPy: ego ? ego.rearPy : null, egoPy: ego ? ego.py : null };
    });
    console.log('  FSD ego rear screen-Y vs dock top:', JSON.stringify(fsd));
    report.fsd = fsd;
    if (fsd.dockTop != null && fsd.egoRearPy != null && fsd.egoRearPy > fsd.dockTop - 20) {
      fail(`FSD: ego rear bumper projected Y ${fsd.egoRearPy.toFixed(0)} is not >=20px above dock top ${fsd.dockTop.toFixed(0)}`);
    }
    if (SHOTS) await page.screenshot({ path: path.join(OUT_DIR, '03_fsd_cam_bumper_above_dock.png') });
    await page.locator('[data-testid="camera-25d"]').first().click();
    await page.waitForTimeout(600);

    // End despawn badge (S11 drives fully out & fades)
    await pickScenario(page, 'S11');
    await pausePlayback(page);
    await scrubTo(page, 'END');
    await page.waitForTimeout(700);
    const badge = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="sim-complete-badge"]');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      const dock = document.querySelector('[data-testid="telemetry-scrubber-dock"]')?.getBoundingClientRect();
      return { text: b.textContent?.trim(), right: r.right, left: r.left, bottom: r.bottom, dockTop: dock?.top ?? null, W: window.innerWidth };
    });
    console.log('  completion badge:', JSON.stringify(badge));
    if (!badge) fail('completion badge missing at end frame');
    else if (badge.left < -1 || badge.right > badge.W + 1) fail('completion badge off-viewport');
    if (SHOTS) await page.screenshot({ path: path.join(OUT_DIR, '04_end_despawn_badge.png') });

    // EN mode: zero CJK
    await page.locator('[data-testid="lang-toggle"]').first().click();
    await page.waitForTimeout(700);
    const enText = await page.evaluate(() => document.body.innerText);
    const cjkCount = (enText.match(CJK) || []).length;
    const cjkSample = [...new Set(enText.match(CJK) || [])].slice(0, 12).join('');
    console.log(`  EN-mode CJK chars: ${cjkCount} ${cjkSample}`);
    report.enCjk = cjkCount;
    if (cjkCount !== 0) fail(`EN mode has ${cjkCount} CJK chars: ${cjkSample}`);
    // Layers popover text in EN
    await page.locator('[data-testid="layers-toggle"]').first().click();
    await page.waitForTimeout(300);
    const enPop = await page.evaluate(() => document.querySelector('[data-testid="layers-popover"]')?.textContent || '');
    const enPopCjk = (enPop.match(CJK) || []).length;
    if (enPopCjk) fail(`EN layers popover has ${enPopCjk} CJK chars`);
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="lang-toggle"]').first().click();
    await page.waitForTimeout(500);

    // CPU 4x throttled FPS on S31 for 5s + context-lost watch
    await pickScenario(page, 'S31');
    await scrollStage(page);
    await page.evaluate(() => {
      window.__ctxLost = 0;
      const c = document.querySelector('[data-testid="stage-section"] canvas');
      c?.addEventListener('webglcontextlost', () => (window.__ctxLost += 1));
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const playBtn = page.locator('[data-testid="play-pause"]').first();
    if ((await playBtn.getAttribute('aria-pressed')) !== 'true') await playBtn.click();
    const fps = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let n = 0;
          const t0 = performance.now();
          const loop = () => {
            n += 1;
            if (performance.now() - t0 < 5000) requestAnimationFrame(loop);
            else resolve({ frames: n, fps: (n / ((performance.now() - t0) / 1000)).toFixed(1), ctxLost: window.__ctxLost });
          };
          requestAnimationFrame(loop);
        })
    );
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    console.log('  CPU 4x S31 5s:', JSON.stringify(fps));
    report.cpu4x = fps;
    if (fps.ctxLost) fail(`webglcontextlost fired ${fps.ctxLost}x under CPU 4x`);
    await mainCtx.close();

    // ---------- global runtime health ----------
    report.runtime = { consoleErrors: consoleErrors.length, pageErrors: pageErrors.length, httpErrors: httpErrors.length };
    console.log('== runtime ==', JSON.stringify(report.runtime));
    consoleErrors.slice(0, 6).forEach((e) => fail(`console.error: ${e}`));
    pageErrors.slice(0, 6).forEach((e) => fail(`pageerror: ${e}`));
    httpErrors.slice(0, 6).forEach((e) => fail(`http>=400: ${e}`));
  } catch (err) {
    fail(`exception: ${err && err.stack ? err.stack : err}`);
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
    console.log('\n==== SUMMARY ====');
    console.log(JSON.stringify(report, null, 1));
    console.log(failures.length ? `FAILURES: ${failures.length}` : 'ALL DOM/RUNTIME ASSERTIONS PASS');
    process.exit(failures.length && !PROBE ? 1 : 0);
  }
}

main();
