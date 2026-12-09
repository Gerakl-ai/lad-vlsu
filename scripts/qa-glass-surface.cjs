#!/usr/bin/env node
/**
 * Glass experiment: флаг, хром без blur на карточках контента, perf budget.
 * QA_URL=http://127.0.0.1:4173/ node scripts/qa-glass-surface.cjs
 */
const assert = require('node:assert/strict');
const { launchChromium } = require('./qa-chromium-launch.cjs');

const root = process.env.QA_URL || 'http://127.0.0.1:4173/';
const via = 'glass=1';
const url = new URL(`?${via}&group=7936a2a43b11b20b01d30f5b00c73166&institute=5b42fa53ec1dd1892e5ec44a3a60a896`, root).href;
const viewport = { width: 390, height: 844 };

(async () => {
  const browser = await launchChromium({ args: ['--disable-gpu'] });
  try {
    const page = await browser.newPage({ viewport });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('.bottom-nav').waitFor({ timeout: 30000 });

    const audit = await page.evaluate(() => {
      const rootEl = document.documentElement;
      const timeline = document.querySelector('.timeline-card');
      const topbar = document.querySelector('.topbar');
      const nav = document.querySelector('.bottom-nav');
      const timelineBf = timeline ? getComputedStyle(timeline).backdropFilter : 'n/a';
      const topbarBf = topbar ? getComputedStyle(topbar).backdropFilter : 'n/a';
      const chromeBlur = [topbarBf, getComputedStyle(nav).backdropFilter].some((v) => v && v !== 'none');
      const skip = new Set(['spin', 'shimmer', 'pulse']);
      let infinite = 0;
      for (const el of document.querySelectorAll('.phone-frame, .phone-frame *')) {
        for (const pseudo of [null, '::before', '::after']) {
          const s = getComputedStyle(el, pseudo);
          if (s.animationName === 'none' || skip.has(s.animationName)) continue;
          if (s.animationIterationCount.split(',').some((c) => c.trim() === 'infinite')) infinite += 1;
        }
      }
      return {
        surfaceUi: rootEl.dataset.surfaceUi,
        theme: rootEl.dataset.theme,
        timelineBackdrop: timelineBf,
        chromeHasBlur: chromeBlur,
        infiniteAnimations: infinite,
      };
    });

    assert.equal(audit.surfaceUi, 'glass-ios', JSON.stringify(audit));
    assert.equal(audit.timelineBackdrop, 'none', JSON.stringify(audit));
    assert.equal(audit.chromeHasBlur, true, JSON.stringify(audit));
    assert.ok(audit.infiniteAnimations <= 12, JSON.stringify(audit));

    console.log(JSON.stringify({ ok: true, audit }));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});