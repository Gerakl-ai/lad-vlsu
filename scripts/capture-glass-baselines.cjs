#!/usr/bin/env node
/**
 * Скриншоты glass-ios для artifacts/design/glass-ios/
 * QA_URL=http://127.0.0.1:4173/ node scripts/capture-glass-baselines.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const { launchChromium } = require('./qa-chromium-launch.cjs');

const root = process.env.QA_URL || 'http://127.0.0.1:4173/';
const group = '7936a2a43b11b20b01d30f5b00c73166';
const institute = '5b42fa53ec1dd1892e5ec44a3a60a896';
const outDir = path.join(process.cwd(), 'artifacts', 'design', 'glass-ios');

const tabLabels = {
  today: 'Сегодня',
  week: 'Неделя',
  notes: 'Записи',
  settings: 'Настройки',
};

const scheduleUrl = new URL(`?glass=1&group=${group}&institute=${institute}`, root).href;

const viewports = [
  { name: '390x844-today', width: 390, height: 844, tab: 'today' },
  { name: '430x932-week', width: 430, height: 932, tab: 'week' },
  { name: '390x844-notes', width: 390, height: 844, tab: 'notes' },
  { name: '1280x800-settings', width: 1280, height: 800, tab: 'settings', desktop: true },
  { name: '1280x800-theme-sheet', width: 1280, height: 800, tab: 'settings', desktop: true, themeSheet: true },
  { name: '1440x900-comparison', width: 1440, height: 900, tab: 'week', desktop: true, comparison: true },
  { name: '1280x800-command-palette', width: 1280, height: 800, tab: 'today', desktop: true, commandPalette: true },
];

async function openTab(page, tab) {
  if (tab === 'today') return;
  await page.getByRole('button', { name: tabLabels[tab], exact: true }).click();
  await page.waitForTimeout(400);
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await launchChromium({ args: ['--disable-gpu'] });
  try {
    for (const vp of viewports) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      await page.addInitScript(() => {
        localStorage.setItem('lad.subgroup.v1:7936a2a43b11b20b01d30f5b00c73166', '0');
        localStorage.setItem('lad.theme-schema', '2026-08-ember');
        localStorage.setItem('lad.theme', 'ember');
      });
      await page.clock.install({ time: new Date('2026-10-05T16:00:00Z') });
      await page.goto(scheduleUrl, { waitUntil: 'domcontentloaded' });
      await page.locator('.bottom-nav').waitFor({ timeout: 45000 });
      await openTab(page, vp.tab);

      if (vp.comparison) {
        await page.locator('.week-compare-button').click();
        await page.locator('.comparison-sheet').waitFor({ timeout: 15000 });
        await page.waitForTimeout(350);
      } else if (vp.themeSheet) {
        await page.getByRole('button', { name: 'Сменить тему' }).click();
        await page.getByRole('dialog', { name: 'Характер интерфейса' }).waitFor();
        await page.waitForTimeout(350);
      } else if (vp.commandPalette) {
        await page.keyboard.press('Control+K');
        await page.locator('.desktop-command-palette').waitFor({ timeout: 10000 });
        await page.waitForTimeout(250);
      }

      const file = path.join(outDir, `${vp.name}.png`);
      await page.screenshot({ path: file, animations: 'disabled', fullPage: false });
      await page.close();
      console.log('wrote', file);
    }
    console.log(JSON.stringify({ ok: true, outDir }));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});