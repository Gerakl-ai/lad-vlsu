import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const bootstrap = html.match(/<script>\s*(window\.__ladBootComplete = false;[\s\S]*?)<\/script>/)[1]
  .replace("%BASE_URL%", "/lad-vlsu/");

function setup({ online = true, worker } = {}) {
  const events = new Map();
  const timers = new Map();
  const button = { addEventListener: vi.fn() };
  const message = { textContent: "" };
  const card = { querySelector: () => message, appendChild: vi.fn() };
  const location = new URL("https://example.test/lad-vlsu/?group=pi-124");
  location.replace = vi.fn();
  location.reload = vi.fn();
  const registration = { installing: null, waiting: worker, update: vi.fn(async () => {}) };
  const serviceWorker = {
    controller: {},
    register: vi.fn(async () => registration),
    getRegistration: vi.fn(async () => registration),
    addEventListener: vi.fn()
  };
  const fetch = vi.fn(async () => ({ ok: true, text: async () => '<meta name="lad-release" content="new-release">' }));
  const window = {
    location,
    addEventListener: (name, callback) => events.set(name, callback),
    setTimeout: (callback, time) => { timers.set(time, callback); return time; },
    clearTimeout: (time) => timers.delete(time)
  };
  const document = {
    createElement: (tag) => tag === "button" ? button : {},
    querySelector: () => card
  };
  runInNewContext(bootstrap, {
    window, document, navigator: { onLine: online, serviceWorker }, location, URL,
    AbortController, fetch, sessionStorage: { getItem: () => null, setItem: vi.fn() }
  });
  return { button, events, timers, fetch, location, message, registration, serviceWorker };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("HTML startup recovery with React unavailable", () => {
  it("requests and activates a waiting worker instead of waiting indefinitely", async () => {
    const listeners = new Set();
    const worker = {
      state: "installed",
      addEventListener: (_, listener) => listeners.add(listener),
      removeEventListener: (_, listener) => listeners.delete(listener),
      postMessage: vi.fn(() => {
        worker.state = "activated";
        for (const listener of listeners) listener();
      })
    };
    const h = setup({ worker });
    h.timers.get(5000)();
    await flush();
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "activate-update" });
    expect(h.location.replace).toHaveBeenCalledOnce();
    expect(h.location.replace.mock.calls[0][0]).toContain("group=pi-124");
  });

  it("recovers automatically after a bundle error already displayed the controls", async () => {
    const h = setup();
    h.events.get("error")({ target: { tagName: "SCRIPT", type: "module" } });
    h.timers.get(5000)();
    await flush();
    expect(h.fetch).toHaveBeenCalledOnce();
    expect(h.location.replace).toHaveBeenCalledOnce();
  });

  it("does not keep reloading a broken offline shell under a controller", () => {
    const h = setup({ online: false });
    h.timers.get(5000)();
    expect(h.location.reload).not.toHaveBeenCalled();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.button.disabled).not.toBe(true);
    expect(h.message.textContent).toContain("Нет сети");
  });
});
