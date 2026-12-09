const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, devices } = require("playwright");

const url = process.env.QA_URL || "http://127.0.0.1:4173/";
const output = path.resolve("artifacts/qa/cold-viewport");
const group = {
  id: "7936a2a43b11b20b01d30f5b00c73166",
  nrec: "7936a2a43b11b20b01d30f5b00c73166",
  name: "ПИ-124",
  instituteId: "5b42fa53ec1dd1892e5ec44a3a60a896",
  instituteName: "Институт информационных технологий и электроники",
  instituteShortName: "ИИТЭ",
  visualKey: "institute-1"
};

async function run() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
  try {
    const { defaultBrowserType, ...phone } = devices["iPhone 14"];
    const width = 393;
    const fullHeight = 852;
    const context = await browser.newContext({
      ...phone,
      viewport: { width, height: fullHeight },
      serviceWorkers: "block",
      reducedMotion: "reduce"
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));

    // Simulate a short dynamic viewport on iOS launch while the large CSS viewport is intact.
    await page.addInitScript((groupProfile) => {
      Object.defineProperty(navigator, "standalone", { value: true });
      const viewport = window.visualViewport;
      const nativeHeight = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height").get;
      window.qaVisualHeight = 510;
      Object.defineProperty(viewport, "height", {
        get: () => window.qaVisualHeight ?? nativeHeight.call(viewport)
      });
      localStorage.setItem("lad.selected-group.v2", JSON.stringify(groupProfile));
      localStorage.setItem("lad.theme-schema", "2026-08-ember");
      localStorage.setItem("lad.theme", "obsidian");
    }, group);
    const simulateDynamicHeight = (text) => text.replace(
      /(--(?:app|visual)-viewport-height:\s*)100dvh\b/g,
      "$1var(--qa-dynamic-height, 100dvh)"
    );
    await page.route(url, async (route) => {
      const response = await route.fetch();
      const body = simulateDynamicHeight(await response.text())
        .replace('<html lang="ru">', '<html lang="ru" style="--qa-dynamic-height: 510px">');
      await route.fulfill({ response, body });
    });
    await page.route("**/*.css", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: simulateDynamicHeight(await response.text()) });
    });

    let allowAppModule;
    const moduleGate = new Promise((resolve) => { allowAppModule = resolve; });
    await page.route("**/assets/index-*.js", async (route) => {
      await moduleGate;
      await route.continue();
    });

    await page.goto(url, { waitUntil: "commit" });
    const launchHeight = await page.locator("#root").evaluate((root) => root.getBoundingClientRect().height);
    allowAppModule();
    const nav = page.locator(".bottom-nav");
    await nav.waitFor();
    const readBottom = () => nav.evaluate((element) => Math.round(element.getBoundingClientRect().bottom));
    const startupBottom = await readBottom();
    await page.screenshot({ path: path.join(output, "startup.png") });
    assert.deepEqual({ launchHeight, startupBottom }, { launchHeight: fullHeight, startupBottom: fullHeight });
    assert.equal(await page.locator("html").getAttribute("data-keyboard"), "closed");

    const setVisualHeight = (height) => page.evaluate((height) => {
      window.qaVisualHeight = height;
      if (height === null) document.documentElement.style.removeProperty("--qa-dynamic-height");
      else document.documentElement.style.setProperty("--qa-dynamic-height", `${height}px`);
      window.visualViewport.dispatchEvent(new Event("resize"));
    }, height);
    await setVisualHeight(null);
    await nav.getByRole("button", { name: "Неделя", exact: true }).click();
    assert.equal(await readBottom(), fullHeight);

    await nav.getByRole("button", { name: "Записи", exact: true }).click();
    await page.getByTestId("open-note-composer").click();
    await page.locator(".rich-note-surface").focus();
    await setVisualHeight(490);
    const composerLayer = page.locator(".composer-layer");
    await page.waitForFunction(() => {
      const layer = document.querySelector(".composer-layer");
      return document.documentElement.dataset.keyboard === "open" && layer?.getBoundingClientRect().height === 490;
    }, null, { timeout: 5000 });
    assert.equal(await readBottom(), fullHeight, "The keyboard must not move the underlying navigation");
    const composer = await composerLayer.evaluate((layer) => {
      const { top, height } = layer.getBoundingClientRect();
      return { top, height, visualTop: Math.round(window.visualViewport.offsetTop) };
    });
    await page.screenshot({ path: path.join(output, "keyboard.png") });
    assert.deepEqual(composer, { top: composer.visualTop, height: 490, visualTop: composer.visualTop });
    await setVisualHeight(null);
    await page.waitForFunction(() => document.documentElement.dataset.keyboard === "closed");
    await page.getByRole("button", { name: "Закрыть запись", exact: true }).click();

    const waitForShellHeight = (height) => page.waitForFunction(
      (height) => document.querySelector(".app-shell")?.getBoundingClientRect().height === height,
      height,
      { timeout: 5000 }
    );
    await page.setViewportSize({ width: fullHeight, height: width });
    await waitForShellHeight(width);
    await page.setViewportSize({ width, height: fullHeight });
    await waitForShellHeight(fullHeight);
    assert.equal(await readBottom(), fullHeight);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ launchHeight, startupBottom, keyboardComposerHeight: composer.height, fullHeight }));
  } finally {
    await browser.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
