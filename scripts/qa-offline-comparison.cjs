const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { waitForAsyncCondition } = require('./qa-async-condition.cjs');

const root = new URL(process.env.QA_URL || 'http://127.0.0.1:4173/');
const catalog = JSON.parse(fs.readFileSync('public/data/catalog.json', 'utf8'));
const institute = catalog.institutes.find((entry) => entry.groups.some((group) => group.name === 'ПИ-124'));
const primary = institute.groups.find((group) => group.name === 'ПИ-124');
const secondary = institute.groups.find((group) => group.name === 'ПРИ-124');
const entry = new URL(root.href);
entry.searchParams.set('group', primary.nrec);
entry.searchParams.set('institute', institute.id);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  try {
    const context = await browser.newContext({ viewport: { width: 402, height: 874 }, timezoneId: 'Europe/Moscow' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-11-26T09:20:00+03:00'));
    await page.goto(entry.href, { waitUntil: 'domcontentloaded' });
    const week = page.locator('.bottom-nav').getByRole('button', { name: 'Неделя', exact: true });
    await week.click();
    await page.locator('.week-list .mini-lesson').first().waitFor();
    const catalogUrl = new URL('data/catalog.json', root).href;
    const bundleUrl = new URL('data/university-schedule.json', root).href;
    await waitForAsyncCondition(page, async ({ catalogUrl, bundleUrl }) => {
      return navigator.serviceWorker.controller?.state === 'activated'
        && Boolean(await caches.match(catalogUrl)) && Boolean(await caches.match(bundleUrl));
    }, { catalogUrl, bundleUrl }, 25000);
    const cacheKey = `lad.schedule.v2:${secondary.nrec}`;
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), cacheKey), null);
    assert.equal(await page.evaluate(async ({ bundleUrl, nrec }) => {
      return Boolean((await (await caches.match(bundleUrl)).json()).groups[nrec]);
    }, { bundleUrl, nrec: secondary.nrec }), true);

    await context.setOffline(true);
    const workerRequests = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.includes('/app-api/')) workerRequests.push(request.url());
    });
    await page.getByRole('button', { name: /Сравнить группы/ }).first().click();
    await page.getByRole('button', { name: 'Выбрать вторую группу', exact: true }).first().click();
    await page.getByPlaceholder('Группа или институт, например ПИ-124').fill('при124');
    await page.locator('.university-group-results').getByRole('button', { name: /ПРИ-124/ }).first().click();
    const rows = page.locator('.comparison-week-row');
    await rows.first().waitFor({ timeout: 15000 });
    assert.equal(await page.locator('.comparison-footer span').innerText(), 'Сохранённое расписание');
    assert.ok(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).allLessons.length, cacheKey));
    assert.deepEqual(workerRequests, []);
    assert.deepEqual(errors, []);
    fs.mkdirSync('artifacts/qa/offline-comparison', { recursive: true });
    await page.screenshot({ path: 'artifacts/qa/offline-comparison/402-first-offline-comparison.png', animations: 'disabled' });
    console.log(`PASS: first offline comparison reads ${await rows.count()} rows from the cached university package`);
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
