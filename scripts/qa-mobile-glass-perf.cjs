#!/usr/bin/env node
/** Glass + mobile perf: отдельный порог (blur на хроме). */
const assert = require('node:assert/strict');

process.env.QA_URL = process.env.QA_URL || 'http://127.0.0.1:4173/';
const url = new URL('?glass=1&group=7936a2a43b11b20b01d30f5b00c73166&institute=5b42fa53ec1dd1892e5ec44a3a60a896', process.env.QA_URL).href;

const { launchChromium } = require('./qa-chromium-launch.cjs');
const viewport = { width: 390, height: 844 };

(async () => {
  const browser = await launchChromium({ args: ['--disable-gpu'] });
  try {
    const page = await browser.newPage({ viewport });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.locator('.topbar h1').filter({ hasNotText: 'Выберите' }).waitFor({ timeout: 30000 });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.surfaceUi), 'glass-ios');
    const rafSample = await page.evaluate(async () => {
      const intervals = [];
      let prev = 0;
      let frames = 0;
      await new Promise((resolve) => {
        const tick = (t) => {
          if (prev) intervals.push(t - prev);
          prev = t;
          if (++frames < 90) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      const sorted = [...intervals].sort((a, b) => a - b);
      return { p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0, max: sorted.at(-1) ?? 0 };
    });
    assert.ok(rafSample.p95 <= 64, JSON.stringify(rafSample));
    assert.ok(rafSample.max <= 220, JSON.stringify(rafSample));
    console.log(JSON.stringify({ ok: true, glass: true, rafSample }));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});