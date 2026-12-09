/**
 * Playwright Chromium: пустой PLAYWRIGHT_CHROMIUM_PATH → bundled Chromium.
 * Не задан → Edge (Windows QA), иначе указанный путь.
 */
const fs = require('node:fs');
const { chromium } = require('playwright');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

function resolveExecutablePath() {
  const { PLAYWRIGHT_CHROMIUM_PATH: raw } = process.env;
  if (raw !== undefined) {
    const trimmed = String(raw).trim();
    return trimmed || undefined;
  }
  if (fs.existsSync(EDGE)) return EDGE;
  try {
    const bundled = chromium.executablePath();
    if (bundled && fs.existsSync(bundled)) return bundled;
  } catch {
    /* ignore */
  }
  return undefined;
}

function chromiumLaunchOptions(extra = {}) {
  const executablePath = resolveExecutablePath();
  return executablePath ? { executablePath, ...extra } : { ...extra };
}

async function launchChromium(extra = {}) {
  return chromium.launch(chromiumLaunchOptions(extra));
}

module.exports = { launchChromium, chromiumLaunchOptions, resolveExecutablePath };