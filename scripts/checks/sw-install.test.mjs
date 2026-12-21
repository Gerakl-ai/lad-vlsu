import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
  .replace('"__BUILD_RELEASE__"', '"new-build"')
  .replace('/* __BUILD_ASSETS__ */ null', '["assets/main.js", "assets/lazy.js", "assets/main.css"]');

it.each([false, true])('installs all chunks atomically; missing chunk=%s', async (missing) => {
  const listeners = {};
  const stored = [];
  let activated = false;
  let installation;
  let cacheName;
  runInNewContext(source, {
    URL, Response, Headers, AbortController, setTimeout, clearTimeout,
    self: {
      location: new URL('https://example.org/app/sw.js?release=old-build'),
      addEventListener: (name, fn) => { listeners[name] = fn; },
      skipWaiting: async () => { activated = true; }
    },
    caches: { open: async (name) => {
      cacheName = name;
      return { put: async (path) => { stored.push(path); } };
    } },
    fetch: async (path) => {
      if (missing && path.endsWith('lazy.js')) return new Response('', { status: 503 });
      const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html';
      return new Response('<meta name="lad-release" content="new-build">', { headers: { 'Content-Type': type } });
    }
  });
  listeners.install({ waitUntil: (promise) => { installation = promise; } });
  if (missing) await expect(installation).rejects.toThrow('Cannot install');
  else await installation;
  expect(cacheName).toBe('lad-vlsu-scope:%2Fapp%2F:new-build');
  expect(activated).toBe(!missing);
  if (!missing) expect(stored).toEqual(expect.arrayContaining(['/app/', '/app/assets/main.js', '/app/assets/lazy.js', '/app/assets/main.css']));
});

it('does not require optional images or icons to install the offline shell', async () => {
  const listeners = {};
  const requested = [];
  let installation;
  let activated = false;
  runInNewContext(source, {
    URL, Response, Headers, AbortController, setTimeout, clearTimeout,
    self: {
      location: new URL('https://example.org/app/sw.js?release=old-build'),
      addEventListener: (name, fn) => { listeners[name] = fn; },
      skipWaiting: async () => { activated = true; }
    },
    caches: { open: async () => ({ put: async () => {} }) },
    fetch: async (resource) => {
      requested.push(resource);
      if (resource.includes('/icons/') || resource.includes('/images/')) {
        return new Response('', { status: 503 });
      }
      const type = resource.endsWith('.js') ? 'text/javascript' : resource.endsWith('.css') ? 'text/css' : 'text/html';
      return new Response('<meta name="lad-release" content="new-build">', { headers: { 'Content-Type': type } });
    }
  });
  listeners.install({ waitUntil: (promise) => { installation = promise; } });
  await installation;
  expect(activated).toBe(true);
  expect(requested).not.toContain('/app/images/hero-obsidian-campus.jpg');
  expect(requested).not.toContain('/app/icons/icon-192.png');
});

it('waits for the app to authorize activation when an older worker is active', async () => {
  const listeners = {};
  let skipped = false;
  let pending;
  runInNewContext(source, {
    URL, Response, Headers, AbortController, setTimeout, clearTimeout,
    self: {
      location: new URL('https://example.org/app/sw.js'), registration: { active: {} },
      addEventListener: (name, fn) => { listeners[name] = fn; },
      skipWaiting: async () => { skipped = true; }
    },
    caches: { open: async () => ({ put: async () => {} }) },
    fetch: async (resource) => new Response('<meta name="lad-release" content="new-build">', {
      headers: { 'Content-Type': resource.endsWith('.js') ? 'text/javascript' : resource.endsWith('.css') ? 'text/css' : 'text/html' }
    })
  });
  listeners.install({ waitUntil: (promise) => { pending = promise; } });
  await pending;
  expect(skipped).toBe(false);
  listeners.message({ data: { type: 'activate-update' }, waitUntil: (promise) => { pending = promise; } });
  await pending;
  expect(skipped).toBe(true);
});

it('reuses HTTP cache for content-hashed assets during install and serves cached release assets Cache-First', async () => {
  const listeners = {};
  const cacheModes = new Map();
  const networkRequests = [];
  const store = new Map();
  let installation;
  runInNewContext(source, {
    URL, Response, Headers, AbortController, setTimeout, clearTimeout,
    self: {
      location: new URL('https://example.org/app/sw.js'),
      addEventListener: (name, fn) => { listeners[name] = fn; },
      skipWaiting: async () => {}
    },
    caches: {
      open: async () => ({
        put: async (key, value) => { store.set(typeof key === 'string' ? key : key.url, value.clone()); },
        match: async (key) => {
          const href = typeof key === 'string' ? key : new URL(key.url).pathname;
          return store.get(href)?.clone();
        }
      })
    },
    fetch: async (resource, init) => {
      const key = typeof resource === 'string' ? resource : resource.url;
      cacheModes.set(key, init?.cache);
      networkRequests.push(key);
      const type = key.endsWith('.js') ? 'text/javascript' : key.endsWith('.css') ? 'text/css' : 'text/html';
      return new Response('<meta name="lad-release" content="new-build">', { headers: { 'Content-Type': type } });
    }
  });
  listeners.install({ waitUntil: (promise) => { installation = promise; } });
  await installation;
  expect(cacheModes.get('/app/')).toBe('no-store');
  expect(cacheModes.get('/app/assets/main.js')).toBe('default');
  expect(cacheModes.get('/app/assets/main.css')).toBe('default');

  const countBeforeFetch = networkRequests.length;
  let served;
  const background = [];
  listeners.fetch({
    request: { method: 'GET', mode: 'cors', url: 'https://example.org/app/assets/main.js' },
    respondWith: (promise) => { served = promise; },
    waitUntil: (promise) => background.push(promise)
  });
  expect((await served).ok).toBe(true);
  await Promise.all(background);
  expect(networkRequests.length).toBe(countBeforeFetch);
});
