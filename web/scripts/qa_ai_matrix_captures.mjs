import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

const WEB_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const ROOT_DIR = path.resolve(WEB_DIR, '..');
const OUT_DIR = path.join(ROOT_DIR, 'renders', 'ai_matrix_qa');
const PORT = 4176;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const srv = spawn('npx.cmd', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], {
    cwd: WEB_DIR,
    stdio: 'ignore',
    shell: true,
  });
  let browser;
  const errs = [];
  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      headless: true,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });

    // 1) Desktop 1280x720: AI FAB + Tier 1 crash prompt + Jump to S25 severe + Tier 3 unlisted
    const ctx1280 = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await ctx1280.newPage();
    page.on('console', (m) => m.type() === 'error' && errs.push(`console: ${m.text()}`));
    page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
    page.on('response', (r) => r.status() >= 400 && errs.push(`http ${r.status()}: ${r.url()}`));

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 30000 });
    await page.waitForTimeout(900);
    await page.locator('[data-testid="stage-section"]').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);

    // Open circular AI FAB and ask severe crash question
    await page.locator('[data-testid="tad-ai-fab"]').first().click();
    await page.waitForTimeout(250);
    await page.locator('[data-testid="tad-ai-input"]').first().fill('前方車禍很嚴重怎麼辦？');
    await page.locator('[data-testid="tad-ai-send"]').first().click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT_DIR, '01_ai_fab_and_panel_1280.png') });

    // Click S25 jump button -> verify S25 + severe active
    await page.locator('[data-testid="ai-jump-btn"][data-jump-code="S25"]').first().click();
    await page.waitForTimeout(1400);
    await page.locator('[data-testid="stage-section"]').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(350);
    const s25State = await page.evaluate(() => ({
      code: document.querySelector('[data-testid="stage-section"]')?.getAttribute('data-scenario-code'),
      severePressed: document.querySelector('[data-testid="severity-severe"]')?.getAttribute('aria-pressed'),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    await page.screenshot({ path: path.join(OUT_DIR, '02_ai_jump_s25_severe.png') });

    // Re-open AI panel and ask unlisted Tier 3 question
    await page.locator('[data-testid="tad-ai-fab"]').first().click();
    await page.waitForTimeout(250);
    await page.locator('[data-testid="tad-ai-input"]').first().fill('遇到路面天坑或野生動物突然衝出');
    await page.locator('[data-testid="tad-ai-send"]').first().click();
    await page.waitForTimeout(450);
    const tier3State = await page.evaluate(() => ({
      tier3Count: document.querySelectorAll('[data-ai-tier="3"]').length,
      unmappedBadge: document.querySelectorAll('[data-testid="ai-unmapped-badge"]').length,
      logged: JSON.parse(window.localStorage.getItem('tad_unmapped_questions') || '[]'),
    }));
    await page.screenshot({ path: path.join(OUT_DIR, '03_ai_tier3_unlisted.png') });
    await ctx1280.close();

    // 2) Mobile 390x844: Circular AI FAB zero-overlap check & screenshot
    const ctxMob = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
    });
    const mPage = await ctxMob.newPage();
    mPage.on('console', (m) => m.type() === 'error' && errs.push(`mob console: ${m.text()}`));
    mPage.on('pageerror', (e) => errs.push(`mob pageerror: ${e.message}`));
    mPage.on('response', (r) => r.status() >= 400 && errs.push(`mob http ${r.status()}: ${r.url()}`));

    await mPage.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await mPage.waitForSelector('[data-testid="stage-section"]', { timeout: 30000 });
    await mPage.waitForTimeout(900);
    await mPage.locator('[data-testid="stage-section"]').first().scrollIntoViewIfNeeded();
    await mPage.waitForTimeout(400);
    const mobRects = await mPage.evaluate(() => {
      const r = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) };
      };
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        fab: r('[data-testid="tad-ai-fab"]'),
        dock: r('[data-testid="telemetry-scrubber-dock"]'),
        sheet: r('[data-testid="mobile-bottom-sheet"]'),
      };
    });
    await mPage.screenshot({ path: path.join(OUT_DIR, '04_mobile_390_ai_fab.png') });
    await ctxMob.close();

    console.log(JSON.stringify({ s25State, tier3State, mobRects, errors: errs }, null, 2));
    if (errs.length > 0) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    if (srv && srv.pid) {
      spawnSync('taskkill', ['/pid', String(srv.pid), '/T', '/F'], { stdio: 'ignore' });
    }
  }
}

main();
