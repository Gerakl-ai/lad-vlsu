#!/usr/bin/env node
/**
 * Glass experiment: флаг, хром без blur на карточках контента, perf budget,
 * центр highlight pill vs слот tab bar, типографика (--font-sans / веса).
 * QA_URL=http://127.0.0.1:4173/ node scripts/qa-glass-surface.cjs
 */
const assert = require('node:assert/strict');
const { launchChromium } = require('./qa-chromium-launch.cjs');

const root = process.env.QA_URL || 'http://127.0.0.1:4173/';
const via = 'glass=1';
const url = new URL(`?${via}&group=7936a2a43b11b20b01d30f5b00c73166&institute=5b42fa53ec1dd1892e5ec44a3a60a896`, root).href;
const viewport = { width: 390, height: 844 };
const CENTER_TOL_PX = 1.5;

function measureNavAndDate() {
  const nav = document.querySelector('.bottom-nav');
  if (!nav) return { error: 'no nav' };
  const pill = nav.querySelector('.nav-selection');
  const pr = pill?.getBoundingClientRect();
  const tabs = [...nav.querySelectorAll('button')].map((btn, i) => {
    const br = btn.getBoundingClientRect();
    const ir = btn.querySelector('.nav-icon')?.getBoundingClientRect();
    const slotCx = br.left + br.width / 2;
    const pillCx = pr ? pr.left + pr.width / 2 : null;
    const iconCx = ir ? ir.left + ir.width / 2 : null;
    return {
      i,
      label: btn.getAttribute('aria-label'),
      slotCx,
      pillCx,
      iconCx,
      deltaSlot: pillCx != null ? pillCx - slotCx : null,
      deltaIcon: pillCx != null && iconCx != null ? pillCx - iconCx : null,
    };
  });

  const launch = document.querySelector('.today-date-launch');
  const tile = document.querySelector('.today-date-tile');
  let date = null;
  if (launch && tile) {
    const cs = getComputedStyle(launch);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const lr = launch.getBoundingClientRect();
    const tr = tile.getBoundingClientRect();
    const colW = parseFloat(cs.gridTemplateColumns?.split(/\s+/)[0]) || tr.width;
    const colCx = lr.left + padL + colW / 2;
    const tileCx = tr.left + tr.width / 2;
    date = { colCx, tileCx, delta: tileCx - colCx, colW };
  }

  const rootEl = document.documentElement;
  const bodyCs = getComputedStyle(document.body);
  return {
    surfaceUi: rootEl.dataset.surfaceUi,
    fontFamily: bodyCs.fontFamily,
    fontWeightBody: bodyCs.fontWeight,
    activeIndex: nav.dataset.activeIndex,
    tabs,
    date,
  };
}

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
    assert.ok(
      audit.timelineBackdrop === 'none' || /blur\(/.test(String(audit.timelineBackdrop)),
      JSON.stringify(audit)
    );
    assert.equal(audit.chromeHasBlur, true, JSON.stringify(audit));
    assert.ok(audit.infiniteAnimations <= 12, JSON.stringify(audit));

    const tabLabels = ['Сегодня', 'Неделя', 'Записи', 'Настройки'];
    const navMetrics = [];

    for (const label of tabLabels) {
      if (label !== 'Сегодня') {
        await page.locator('.bottom-nav').getByRole('button', { name: label, exact: true }).click();
        await page.waitForTimeout(280);
      }
      const snap = await page.evaluate(measureNavAndDate);
      navMetrics.push({ label, snap });
      const active = snap.tabs[Number(snap.activeIndex)];
      assert.ok(active, JSON.stringify(snap));
      assert.ok(
        Math.abs(active.deltaSlot) <= CENTER_TOL_PX,
        `pill vs slot ${label}: ${active.deltaSlot}px ${JSON.stringify(active)}`
      );
    }

    await page.locator('.bottom-nav').getByRole('button', { name: 'Сегодня', exact: true }).click();
    await page.waitForTimeout(280);
    const todaySnap = await page.evaluate(measureNavAndDate);
    const todayTab = todaySnap.tabs[0];
    assert.ok(Math.abs(todayTab.deltaSlot) <= CENTER_TOL_PX, JSON.stringify(todayTab));
    assert.ok(todaySnap.fontFamily.toLowerCase().includes('onest'), JSON.stringify(todaySnap));
    assert.ok(Number(todaySnap.fontWeightBody) >= 400, JSON.stringify(todaySnap));
    if (todaySnap.date) {
      assert.ok(
        Math.abs(todaySnap.date.delta) <= CENTER_TOL_PX,
        `date tile vs column: ${todaySnap.date.delta}px ${JSON.stringify(todaySnap.date)}`
      );
    }

    await page.evaluate(() => {
      localStorage.setItem('lad.theme', 'porcelain');
      document.documentElement.dataset.theme = 'porcelain';
      document.documentElement.dataset.themeMode = 'light';
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.bottom-nav').waitFor({ timeout: 30000 });

    const lightTopbar = await page.evaluate(() => {
      const rootEl = document.documentElement;
      const mark = document.querySelector('.group-brand-mark strong');
      if (!mark) return { error: 'no group mark' };
      const textLuma = (value) => {
        const rgb = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (rgb) return (Number(rgb[1]) + Number(rgb[2]) + Number(rgb[3])) / 3;
        const srgb = value.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
        if (srgb) return ((Number(srgb[1]) + Number(srgb[2]) + Number(srgb[3])) / 3) * 255;
        return 255;
      };
      const avg = textLuma(getComputedStyle(mark).color);
      return {
        themeMode: rootEl.dataset.themeMode,
        surfaceUi: rootEl.dataset.surfaceUi,
        markColor: getComputedStyle(mark).color,
        textRgbAvg: avg,
        h1Color: getComputedStyle(document.querySelector('.brand-button h1')).color,
      };
    });
    assert.equal(lightTopbar.themeMode, 'light', JSON.stringify(lightTopbar));
    assert.equal(lightTopbar.surfaceUi, 'glass-ios', JSON.stringify(lightTopbar));
    assert.ok(lightTopbar.textRgbAvg < 120, `group mark text too light: ${JSON.stringify(lightTopbar)}`);

    console.log(
      JSON.stringify({
        ok: true,
        audit,
        navCenterTolPx: CENTER_TOL_PX,
        todayTabDeltaSlot: todayTab.deltaSlot,
        dateTileDelta: todaySnap.date?.delta ?? null,
        fontFamily: todaySnap.fontFamily,
        lightTopbar,
        navMetrics: navMetrics.map((m) => ({
          label: m.label,
          deltaSlot: m.snap.tabs[Number(m.snap.activeIndex)]?.deltaSlot,
        })),
      })
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});