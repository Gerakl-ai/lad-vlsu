const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

const root = new URL(process.env.QA_URL || 'http://127.0.0.1:4173/');
const catalog = fs.readFileSync('public/data/catalog.json', 'utf8');
const institute = JSON.parse(catalog).institutes.find((entry) => entry.groups.some((group) => group.name === 'ЛГ-126'));
const group = institute.groups.find((entry) => entry.name === 'ЛГ-126');
const selectedKey = 'lad.selected-group.v2';
const output = 'artifacts/qa/first-run-group';
const firstRunName = 'Найдите свою группу';

async function withFreshPage(browser, viewport, run) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', hasTouch: viewport.width < 600 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let releaseCatalog;
  const catalogGate = new Promise((resolve) => { releaseCatalog = resolve; });
  const fulfillCatalog = (route) => route.fulfill({ contentType: 'application/json', body: catalog });
  await page.route('**/data/catalog.json', async (route) => {
    await catalogGate;
    await fulfillCatalog(route);
  });
  try {
    await run(page, releaseCatalog);
    assert.deepEqual(errors, []);
  } finally {
    releaseCatalog();
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  });
  fs.mkdirSync(output, { recursive: true });
  try {
    const phone = { width: 402, height: 874 };
    const desktop = { width: 1440, height: 900 };
    for (const viewport of [phone, desktop]) {
      await withFreshPage(browser, viewport, async (page, releaseCatalog) => {
        await page.goto(root.href, { waitUntil: 'domcontentloaded' });
        await page.locator('.topbar').waitFor();
        const picker = page.getByRole('dialog', { name: firstRunName, exact: true });
        await picker.waitFor({ timeout: 5000 });
        assert.equal(await page.evaluate((key) => localStorage.getItem(key), selectedKey), null);
        assert.equal(await picker.getByRole('button', { name: 'Закрыть выбор группы' }).count(), 0);
        releaseCatalog();
        await picker.getByRole('textbox').fill('лг126');
        const result = picker.getByRole('button', { name: /ГИ ЛГ-126/ });
        await result.waitFor();
        await page.screenshot({ path: `${output}/${viewport.width}-picker.png`, animations: 'disabled' });
        await result.click();
        await picker.waitFor({ state: 'detached' });
        assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).nrec, selectedKey), group.nrec);

        await page.goto(root.href, { waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: /Сменить группу.*ЛГ-126/ }).waitFor();
        assert.equal(await page.locator('.group-picker-sheet').count(), 0);
        console.log(`PASS ${viewport.width}x${viewport.height}: first run before catalog, selection, saved-group return`);
      });
    }

    for (const valid of [true, false]) {
      await withFreshPage(browser, phone, async (page, releaseCatalog) => {
        const link = new URL(root.href);
        link.searchParams.set('group', valid ? group.nrec : 'missing-group');
        link.searchParams.set('institute', institute.id);
        const request = page.waitForRequest('**/data/catalog.json');
        await page.goto(link.href, { waitUntil: 'domcontentloaded' });
        await request;
        assert.equal(await page.locator('.group-picker-sheet').count(), 0);
        releaseCatalog();
        if (valid) {
          await page.getByRole('button', { name: /Сменить группу.*ЛГ-126/ }).waitFor();
          assert.equal(await page.locator('.group-picker-sheet').count(), 0);
        } else {
          await page.getByRole('dialog', { name: firstRunName, exact: true }).waitFor();
        }
        console.log(`PASS ${valid ? 'valid' : 'unknown'} group link`);
      });
    }
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
