#!/usr/bin/env node
/**
 * Live Production Vercel Smoke Test (Playwright 1440x900 Headless Chromium WebGL)
 * ==============================================================================
 * Usage:
 *   node d:\TAD\scripts\smoke_live_url.mjs <live_url> <out_screenshot_path>
 *
 * Asserts:
 *   1. Homepage loads with HTTP 200 and mounts the 3D stage & WebGL canvas
 *   2. Key .glb models (all local web/public/models/*.glb plus ego_sedan.glb & scooter_rider.glb)
 *      and /draco/draco_decoder.wasm + /draco/draco_wasm_wrapper.js return HTTP 200
 *      with valid Content-Type & binary magic headers (not SPA HTML fallback)
 *   3. 0 CORS errors, 0 HTTP 4xx/5xx, 0 requestfailed, 0 console.error, 0 pageerror
 *   4. Both zh-TW and en locales render cleanly, with 0 /[\u4e00-\u9fff]/ CJK matches in en
 *   5. Captures a 1440x900 production stage screenshot to <out_screenshot_path>
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB_DIR = 'd:\\TAD\\web';
const LOCAL_MODELS_DIR = path.join(WEB_DIR, 'public', 'models');

const playwrightUrl = pathToFileURL(
  path.join(WEB_DIR, 'node_modules', 'playwright', 'index.mjs')
).href;
const { chromium } = await import(playwrightUrl);

function usageAndExit(msg) {
  if (msg) console.error(`[smoke] ERROR: ${msg}`);
  console.error(
    'Usage: node d:\\TAD\\scripts\\smoke_live_url.mjs <live_url> <out_screenshot_path>'
  );
  process.exit(2);
}

const rawUrl = process.argv[2];
const outScreenshotPath = process.argv[3];
if (!rawUrl || !outScreenshotPath) {
  usageAndExit('Missing required arguments <live_url> and/or <out_screenshot_path>.');
}

let liveUrl;
try {
  const parsed = new URL(rawUrl);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`);
  }
  liveUrl = parsed.href;
} catch (err) {
  usageAndExit(`Invalid <live_url>: ${err.message}`);
}

const baseOriginUrl = liveUrl.endsWith('/') ? liveUrl : `${liveUrl}/`;

function discoverExpectedGlbFiles() {
  const set = new Set(['ego_sedan.glb', 'scooter_rider.glb']);
  if (fs.existsSync(LOCAL_MODELS_DIR)) {
    for (const entry of fs.readdirSync(LOCAL_MODELS_DIR)) {
      if (entry.toLowerCase().endsWith('.glb')) {
        set.add(entry);
      }
    }
  }
  return Array.from(set).sort();
}

async function getCurrentLocale(page) {
  return page.evaluate(() => {
    const htmlLang = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (htmlLang.startsWith('en')) return 'en';
    if (htmlLang.startsWith('zh')) return 'zh-TW';
    const stored = localStorage.getItem('tad-locale');
    return stored === 'en' ? 'en' : 'zh-TW';
  });
}

async function ensureLocale(page, desired) {
  const cur = await getCurrentLocale(page);
  if (cur !== desired) {
    const btn = page.locator('[data-testid="lang-toggle"]').first();
    await btn.waitFor({ state: 'visible', timeout: 10000 });
    await btn.click();
    await page.waitForTimeout(600);
  }
  const after = await getCurrentLocale(page);
  if (after !== desired) {
    throw new Error(`Failed to switch locale to ${desired} (got ${after})`);
  }
}

async function auditEnNoCjk(page) {
  return page.evaluate(() => {
    const re = /[\u4e00-\u9fff]/g;
    const issues = [];

    const bodyText = document.body.innerText || '';
    const textMatches = bodyText.match(re);
    if (textMatches && textMatches.length > 0) {
      const lines = bodyText.split(/\r?\n/).filter((l) => /[\u4e00-\u9fff]/.test(l));
      for (const l of lines.slice(0, 8)) {
        issues.push(`innerText CJK: "${l.trim().slice(0, 90)}"`);
      }
    }

    const attrs = ['title', 'aria-label', 'placeholder', 'alt'];
    let attrHits = 0;
    for (const el of document.querySelectorAll('*')) {
      for (const attr of attrs) {
        const v = el.getAttribute(attr);
        if (v && /[\u4e00-\u9fff]/.test(v)) {
          attrHits++;
          if (attrHits <= 8) {
            issues.push(`attr ${attr} on <${el.tagName.toLowerCase()}> has CJK: "${v.slice(0, 80)}"`);
          }
        }
      }
    }

    return {
      textCjkCount: textMatches ? textMatches.length : 0,
      attrCjkCount: attrHits,
      issues,
    };
  });
}

async function scrollToStage(page) {
  await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage-section"]');
    if (stage) {
      const y = stage.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
    }
  });
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage-section"]');
    if (stage) {
      const top = stage.getBoundingClientRect().top;
      if (Math.abs(top) > 16) {
        window.scrollTo({ top: Math.max(0, window.scrollY + top), behavior: 'instant' });
      }
    }
  });
  await page.waitForTimeout(400);
}

async function main() {
  fs.mkdirSync(path.dirname(path.resolve(outScreenshotPath)), { recursive: true });

  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  const httpErrors = [];
  const failedRequests = [];
  const corsErrors = [];
  const failures = [];

  const expectedGlbs = discoverExpectedGlbFiles();
  console.log(`[smoke] Target URL: ${liveUrl}`);
  console.log(`[smoke] Screenshot: ${outScreenshotPath}`);
  console.log(`[smoke] Checking ${expectedGlbs.length} GLB asset(s): ${expectedGlbs.join(', ')}`);

  let browser = null;
  try {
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
    page.setDefaultTimeout(25000);

    page.on('console', (msg) => {
      const text = msg.text();
      if (/cors|access-control-allow-origin/i.test(text)) {
        corsErrors.push(`[console.${msg.type()}] ${text}`);
      }
      if (msg.type() === 'error') {
        consoleErrors.push(text);
      } else if (msg.type() === 'warning') {
        consoleWarnings.push(text);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        httpErrors.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on('requestfailed', (req) => {
      const errText = req.failure()?.errorText || 'unknown';
      const entry = `${req.url()} (${errText})`;
      failedRequests.push(entry);
      if (/cors|blocked_by_response|failed/i.test(errText)) {
        corsErrors.push(`[requestfailed] ${entry}`);
      }
    });

    // 1. Homepage load (HTTP 200)
    const navRes = await page.goto(liveUrl, { waitUntil: 'networkidle', timeout: 45000 });
    if (!navRes) {
      failures.push('Homepage navigation returned null response');
    } else if (navRes.status() !== 200) {
      failures.push(`Homepage returned HTTP ${navRes.status()} (expected 200)`);
    } else {
      console.log(`[smoke] Homepage HTTP ${navRes.status()} OK`);
    }

    await page.waitForSelector('[data-testid="stage-section"]', { timeout: 25000 });
    await page.waitForSelector('[data-testid="stage-section"] canvas', { timeout: 25000 });
    await page.waitForTimeout(2500);

    const canvasInfo = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="stage-section"] canvas');
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return { width: Math.round(r.width), height: Math.round(r.height) };
    });
    if (!canvasInfo || canvasInfo.width < 300 || canvasInfo.height < 200) {
      failures.push(`WebGL canvas missing or collapsed: ${JSON.stringify(canvasInfo)}`);
    } else {
      console.log(`[smoke] WebGL canvas mounted: ${canvasInfo.width}x${canvasInfo.height}`);
    }

    // 2. Verify GLB models, Draco decoder files, and core data endpoints via in-page fetch
    const assetChecks = [
      ...expectedGlbs.map((name) => ({
        label: `models/${name}`,
        relPath: `models/${name}`,
        expectType: 'model/gltf-binary',
        magic: [0x67, 0x6c, 0x54, 0x46], // 'glTF'
      })),
      {
        label: 'draco/draco_decoder.wasm',
        relPath: 'draco/draco_decoder.wasm',
        expectType: 'application/wasm',
        magic: [0x00, 0x61, 0x73, 0x6d], // '\0asm'
      },
      {
        label: 'draco/draco_wasm_wrapper.js',
        relPath: 'draco/draco_wasm_wrapper.js',
        expectType: 'javascript',
        forbidHtml: true,
      },
      {
        label: 'data/scenarios_index.json',
        relPath: 'data/scenarios_index.json',
        expectType: 'json',
        forbidHtml: true,
      },
    ];

    const assetResults = await page.evaluate(
      async ({ base, checks }) => {
        const results = [];
        for (const item of checks) {
          const url = new URL(item.relPath, base).href;
          try {
            const res = await fetch(url, { cache: 'no-store' });
            const contentType = res.headers.get('content-type') || '';
            const cacheControl = res.headers.get('cache-control') || '';
            const buf = new Uint8Array(await res.arrayBuffer());
            const head4 = Array.from(buf.slice(0, 4));
            const textPrefix = new TextDecoder().decode(buf.slice(0, 64)).trimStart();
            results.push({
              label: item.label,
              url,
              status: res.status,
              contentType,
              cacheControl,
              bytes: buf.length,
              head4,
              isHtmlFallback: /^<!doctype html|^<html/i.test(textPrefix),
              expectType: item.expectType,
              magic: item.magic || null,
              forbidHtml: Boolean(item.forbidHtml),
            });
          } catch (err) {
            results.push({
              label: item.label,
              url,
              error: err?.message || String(err),
            });
          }
        }
        return results;
      },
      { base: baseOriginUrl, checks: assetChecks }
    );

    for (const r of assetResults) {
      if (r.error) {
        failures.push(`Asset fetch error [${r.label}]: ${r.error}`);
        continue;
      }
      const ctLower = (r.contentType || '').toLowerCase();
      if (r.status !== 200) {
        failures.push(`Asset HTTP ${r.status} [${r.label}] (${r.url})`);
        continue;
      }
      if (r.bytes === 0) {
        failures.push(`Asset empty (0 bytes) [${r.label}]`);
        continue;
      }
      if (r.isHtmlFallback) {
        failures.push(`Asset returned HTML SPA fallback [${r.label}] (Content-Type: ${r.contentType})`);
        continue;
      }
      if (r.expectType && !ctLower.includes(r.expectType)) {
        failures.push(
          `Asset bad Content-Type [${r.label}]: got "${r.contentType}", expected "${r.expectType}"`
        );
      }
      if (r.magic) {
        const match = r.magic.every((b, idx) => r.head4[idx] === b);
        if (!match) {
          failures.push(
            `Asset magic header mismatch [${r.label}]: got [${r.head4.join(',')}] expected [${r.magic.join(',')}]`
          );
        }
      }
      console.log(
        `[smoke] Asset OK: ${r.label} -> HTTP ${r.status} | ${r.contentType} | ${r.bytes} bytes | CC: ${r.cacheControl}`
      );
    }

    // 3. Verify zh-TW locale renders cleanly
    await ensureLocale(page, 'zh-TW');
    const zhTextLen = await page.evaluate(() => (document.body.innerText || '').trim().length);
    const zhHasCjk = await page.evaluate(() => /[\u4e00-\u9fff]/.test(document.body.innerText || ''));
    if (zhTextLen < 100 || !zhHasCjk) {
      failures.push(`zh-TW locale did not render Traditional Chinese content (len=${zhTextLen}, hasCjk=${zhHasCjk})`);
    } else {
      console.log(`[smoke] zh-TW locale rendered cleanly (${zhTextLen} chars)`);
    }

    // Scroll to 3D stage and capture production screenshot in default zh-TW
    await scrollToStage(page);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: outScreenshotPath, fullPage: false });
    console.log(`[smoke] Captured live production screenshot -> ${outScreenshotPath}`);

    // 4. Switch to en locale and assert 0 CJK matches across text & attributes
    await ensureLocale(page, 'en');
    await page.waitForTimeout(800);
    const enAudit = await auditEnNoCjk(page);
    if (enAudit.textCjkCount > 0 || enAudit.attrCjkCount > 0) {
      failures.push(
        `EN locale leaked CJK (text=${enAudit.textCjkCount}, attr=${enAudit.attrCjkCount}): ${enAudit.issues.join(' ; ')}`
      );
    } else {
      console.log('[smoke] EN locale verified: 0 CJK matches in innerText & attributes');
    }

    // Also verify non-empty EN text
    const enTextLen = await page.evaluate(() => (document.body.innerText || '').trim().length);
    if (enTextLen < 100) {
      failures.push(`EN locale rendered too little text (${enTextLen} chars)`);
    }

    // 5. Network / runtime cleanliness gates
    if (corsErrors.length > 0) {
      failures.push(`CORS errors (${corsErrors.length}): ${corsErrors.slice(0, 5).join(' | ')}`);
    }
    if (httpErrors.length > 0) {
      failures.push(`HTTP >=400 responses (${httpErrors.length}): ${httpErrors.slice(0, 10).join(' | ')}`);
    }
    if (failedRequests.length > 0) {
      failures.push(`Failed network requests (${failedRequests.length}): ${failedRequests.slice(0, 10).join(' | ')}`);
    }
    if (consoleErrors.length > 0) {
      failures.push(`console.error (${consoleErrors.length}): ${consoleErrors.slice(0, 10).join(' | ')}`);
    }
    if (pageErrors.length > 0) {
      failures.push(`pageerror (${pageErrors.length}): ${pageErrors.slice(0, 10).join(' | ')}`);
    }

    if (consoleWarnings.length > 0) {
      console.log(`[smoke] console.warning count: ${consoleWarnings.length} (non-fatal)`);
    }

    if (failures.length > 0) {
      console.error('\n[smoke] FAILED LIVE PRODUCTION SMOKE TEST:');
      for (const f of failures) {
        console.error(`  - ${f}`);
      }
      process.exitCode = 1;
    } else {
      console.log('\n[smoke] PASS — Live Vercel production smoke test verified (0 errors, 0 CJK leaks in EN, all GLB/Draco assets HTTP 200).');
    }
  } finally {
    if (browser) await browser.close();
  }
}

main().catch((err) => {
  console.error('[smoke] Fatal error:', err);
  process.exit(1);
});
