import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
const nrec = 'a'.repeat(32);
const item = { schemaVersion: 3, group: { nrec }, quality: { valid: true }, scheduleHash: 'b'.repeat(64), schedule: [{ type: 'Lessons', n1: '111-3, лб, Преподаватель, Предмет' }] };
const json = (value) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const prefix = 'lad-vlsu-scope:%2Fapp%2F:';
const stable = 'lad-vlsu-data:%2Fapp%2F:v1';
const url = 'https://example.org/app/data/ocr-schedule/bundle.json';

function worker(initial = {}, network = async () => { throw new Error('Offline'); }) {
  const listeners = {};
  const messages = [];
  const stores = new Map(Object.entries(initial).map(([key, entries]) => [key, new Map(entries)]));
  const absolute = (value) => new URL(typeof value === 'string' ? value : value.url, 'https://example.org').href;
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        keys: async () => [...store.keys()].map((url) => new Request(url)),
        match: async (request) => store.get(absolute(request))?.clone(),
        put: async (request, response) => store.set(absolute(request), response.clone())
      };
    }
  };
  runInNewContext(source, { URL, Response, Headers, Request, AbortController, setTimeout, clearTimeout, caches, fetch: network,
    self: { location: new URL('https://example.org/app/sw.js?release=new'), registration: {}, clients: { claim: async () => {}, matchAll: async () => [{ postMessage: (data) => messages.push(data) }] }, addEventListener: (name, fn) => { listeners[name] = fn; } } });
  return { stores, listeners, caches, messages };
}

it.each([undefined, 'classes', 'exam', 'unconfirmed'])('persists dated entries with kind %s and explicit timing on an offline reload', async (scheduleKind) => {
  const general = 'https://example.org/app/data/university-schedule.json';
  const dated = { ...item, schedule: [{ type: 'DatedLesson', date: '2026-02-02', start: '15:50', end: '19:10', name: 'Subject',
    ...(scheduleKind && scheduleKind !== 'unconfirmed' ? { scheduleKind } : {}),
    ...(scheduleKind === 'unconfirmed' ? { end: undefined, timeStatus: 'unconfirmed' } : {}) }] };
  const bundle = { schemaVersion: 1, groups: { [nrec]: dated } };
  const state = worker({}, async () => json(bundle));
  let response;
  const background = [];
  state.listeners.fetch({ request: new Request(general), respondWith: (promise) => { response = promise; }, waitUntil: (promise) => background.push(promise) });
  expect(await (await response).json()).toEqual(bundle);
  await Promise.all(background);
  expect(await state.stores.get(stable).get(general).json()).toEqual(bundle);
  const offline = worker({ [stable]: [[general, json(bundle)]] });
  offline.listeners.fetch({ request: new Request(general), respondWith: (promise) => { response = promise; }, waitUntil: (promise) => background.push(promise) });
  expect(await (await response).json()).toEqual(bundle);
  await Promise.all(background);
});

it('migrates valid data before deleting old release assets, preserving other scopes', async () => {
  const bundle = { schemaVersion: 1, groups: { [nrec]: item } };
  const oldAsset = 'https://example.org/app/assets/old.js';
  const state = worker({ [prefix + 'old']: [[url, json(bundle)], [oldAsset, new Response('old')]], 'lad-vlsu-data:%2Fother%2F:v1': [] });
  let activation;
  state.listeners.activate({ waitUntil: (promise) => { activation = promise; } });
  await activation;
  expect(state.stores.has(prefix + 'old')).toBe(false);
  expect(state.stores.has('lad-vlsu-data:%2Fother%2F:v1')).toBe(true);
  expect(await state.stores.get(stable).get(url).json()).toEqual(bundle);
  expect(state.stores.get(stable).has(oldAsset)).toBe(false);
});

it.each([json({ schemaVersion: 1, groups: {} }), json({ schemaVersion: 1, groups: { [nrec]: { ...item, schedule: [] } } }),
  json({ schemaVersion: 1, groups: { [nrec]: { ...item, schedule: [...item.schedule,
    { type: 'DatedLesson', date: '2026-02-02', start: '16:00', name: 'Subject' }] } } }),
  new Response('<html>bad</html>', { headers: { 'Content-Type': 'text/html' } })])('does not replace a saved bundle with a bad response', async (bad) => {
  const bundle = { schemaVersion: 1, groups: { [nrec]: item } };
  const state = worker({ [stable]: [[url, json(bundle)]] }, async () => bad.clone());
  let response;
  const background = [];
  state.listeners.fetch({ request: new Request(url), respondWith: (promise) => { response = promise; }, waitUntil: (promise) => background.push(promise) });
  expect(await (await response).json()).toEqual(bundle);
  await Promise.all(background);
  expect(await state.stores.get(stable).get(url).json()).toEqual(bundle);
  expect(state.messages).toEqual([]);
});

it.each([false, true])('notifies open clients only when a valid cached schedule changes: changed=%s', async (changed) => {
  const previous = { schemaVersion: 1, groups: { [nrec]: item } };
  const next = changed ? { schemaVersion: 1, groups: { [nrec]: { ...item, scheduleHash: 'c'.repeat(64) } } } : previous;
  const state = worker({ [stable]: [[url, json(previous)]] }, async () => json(next));
  let response;
  const background = [];
  state.listeners.fetch({ request: new Request(url), respondWith: (promise) => { response = promise; }, waitUntil: (promise) => background.push(promise) });
  expect(await (await response).json()).toEqual(previous);
  await Promise.all(background);
  expect(await state.stores.get(stable).get(url).json()).toEqual(next);
  expect(state.messages).toEqual(changed ? [{ type: 'static-schedule-updated', pathname: '/app/data/ocr-schedule/bundle.json' }] : []);
});

it('rejects wrong group identity during legacy migration', async () => {
  const individual = `https://example.org/app/data/schedule/${nrec}.json`;
  const state = worker({ [prefix + 'old']: [[individual, json({ ...item, group: { nrec: 'c'.repeat(32) } })]] });
  let activation;
  state.listeners.activate({ waitUntil: (promise) => { activation = promise; } });
  await activation;
  expect(state.stores.get(stable).size).toBe(0);
});

it('preserves the general university package when a network update is empty', async () => {
  const general = 'https://example.org/app/data/university-schedule.json';
  const bundle = { schemaVersion: 1, groups: { [nrec]: item } };
  const state = worker({ [stable]: [[general, json(bundle)]] }, async () => json({ schemaVersion: 1, groups: {} }));
  let response;
  const background = [];
  state.listeners.fetch({ request: new Request(general), respondWith: (promise) => { response = promise; }, waitUntil: (promise) => background.push(promise) });
  expect(await (await response).json()).toEqual(bundle);
  await Promise.all(background);
  expect(await state.stores.get(stable).get(general).json()).toEqual(bundle);
  expect(state.messages).toEqual([]);
});

it('keeps all nine real IEIT archives and their four unknown endings through an offline data-cache read', async () => {
  const reviews = JSON.parse(readFileSync(new URL('../pdf/reviewed-dated-ieit-january-2026.json', import.meta.url), 'utf8')).groups;
  const snapshots = reviews.map((group) => JSON.parse(readFileSync(new URL(`../../public/data/reviewed-schedule/${group.groupNrec}.json`, import.meta.url), 'utf8')));
  const bundle = { schemaVersion: 1, groups: Object.fromEntries(snapshots.map((snapshot) => [snapshot.group.nrec, snapshot])) };
  const general = 'https://example.org/app/data/university-schedule.json';
  const online = worker({}, async () => json(bundle));
  const background = [];
  let response;
  const request = (state) => state.listeners.fetch({ request: new Request(general), respondWith: (promise) => { response = promise; }, waitUntil: (promise) => background.push(promise) });
  request(online);
  expect(await (await response).json()).toEqual(bundle);
  await Promise.all(background);
  expect(await online.stores.get(stable).get(general).json()).toEqual(bundle);
  const offline = worker({ [stable]: [[general, json(bundle)]] });
  request(offline);
  const restored = await (await response).json();
  await Promise.all(background);
  expect(restored).toEqual(bundle);
  expect(Object.keys(restored.groups)).toHaveLength(9);
  expect(Object.values(restored.groups).flatMap((snapshot) => snapshot.schedule)).toHaveLength(106);
  const unknown = Object.values(restored.groups).flatMap((snapshot) => snapshot.schedule).filter((lesson) => lesson.timeStatus === 'unconfirmed');
  expect(unknown).toHaveLength(4);
  expect(unknown.every((lesson) => !Object.hasOwn(lesson, 'end'))).toBe(true);
});

it('caches teacher index and schedule without treating them as group snapshots', async () => {
  const teacherNrec = 'e0c6e4a98b0f7d15af0bf5a3ebb4a2d5';
  const indexUrl = 'https://example.org/app/data/teachers/index.json';
  const scheduleUrl = `https://example.org/app/data/teachers/schedule/${teacherNrec}.json`;
  const index = {
    schemaVersion: 1,
    teachers: [{ nrec: teacherNrec, fio: 'Абдуллаев Низами Видади оглы', labels: ['Абдуллаев Н.В.'] }]
  };
  const schedule = {
    schemaVersion: 1,
    teacher: { nrec: teacherNrec, fio: 'Абдуллаев Низами Видади оглы' },
    schedule: [{ type: 'Lessons', name: 'Понедельник', n1: 'лк, 119-3, ПИ-124, Базы данных' }],
    scheduleHash: 'd'.repeat(64)
  };
  const background = [];
  let response;
  const online = worker({}, async (request) => {
    const href = typeof request === 'string' ? request : request.url;
    if (href === indexUrl) return json(index);
    if (href === scheduleUrl) return json(schedule);
    throw new Error(`unexpected ${href}`);
  });
  online.listeners.fetch({
    request: new Request(scheduleUrl),
    respondWith: (promise) => { response = promise; },
    waitUntil: (promise) => background.push(promise)
  });
  expect(await (await response).json()).toEqual(schedule);
  await Promise.all(background);
  expect(await online.stores.get(stable).get(scheduleUrl).json()).toEqual(schedule);

  online.listeners.fetch({
    request: new Request(indexUrl),
    respondWith: (promise) => { response = promise; },
    waitUntil: (promise) => background.push(promise)
  });
  expect(await (await response).json()).toEqual(index);
  await Promise.all(background);
  expect(await online.stores.get(stable).get(indexUrl).json()).toEqual(index);
});

it('navigation refetches when the cached shell belongs to another release', async () => {
  const listeners = {};
  const released = source.replace('"__BUILD_RELEASE__"', '"current"');
  const shellUrl = 'https://example.org/app/';
  const store = new Map([[shellUrl, new Response('<meta name="lad-release" content="stale">', { headers: { 'Content-Type': 'text/html' } })]]);
  const fresh = new Response('<meta name="lad-release" content="current">', { headers: { 'Content-Type': 'text/html' } });
  runInNewContext(released, {
    URL, Response, Headers, Request, AbortController, setTimeout, clearTimeout,
    caches: {
      open: async () => ({
        match: async (request) => store.get(new URL(request.url ?? request, 'https://example.org').href)?.clone(),
        put: async () => {}
      })
    },
    fetch: async () => fresh.clone(),
    self: {
      location: new URL('https://example.org/app/sw.js'),
      registration: {},
      addEventListener: (name, fn) => { listeners[name] = fn; }
    }
  });
  let navigateResponse;
  listeners.fetch({
    request: { url: shellUrl, method: 'GET', mode: 'navigate' },
    respondWith: (promise) => { navigateResponse = promise; },
    preloadResponse: Promise.resolve(undefined)
  });
  expect(await (await navigateResponse).text()).toContain('content="current"');
});

it('does not serve cached build assets whose content-type is HTML', async () => {
  const listeners = {};
  const released = source.replace('"__BUILD_RELEASE__"', '"current"');
  const assetPath = '/app/assets/index.js';
  const assetUrl = `https://example.org${assetPath}`;
  const poisoned = new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
  const valid = new Response('console.log("ok")', { status: 200, headers: { 'Content-Type': 'text/javascript' } });
  const store = new Map([[assetUrl, poisoned]]);
  runInNewContext(released, {
    URL, Response, Headers, Request, AbortController, setTimeout, clearTimeout,
    caches: {
      open: async () => ({
        match: async (request) => {
          const href = new URL(request.url ?? request, 'https://example.org').href;
          return store.get(href)?.clone();
        },
        put: async () => {}
      })
    },
    fetch: async () => valid.clone(),
    self: {
      location: new URL('https://example.org/app/sw.js'),
      registration: {},
      addEventListener: (name, fn) => { listeners[name] = fn; }
    }
  });
  let assetResponse;
  listeners.fetch({
    request: new Request(assetUrl),
    respondWith: (promise) => { assetResponse = promise; },
    waitUntil: () => {}
  });
  expect((await assetResponse).headers.get('Content-Type')).toMatch(/javascript/i);
});

it('uses default HTTP cache on first data fill, no-cache on revalidation, and skips re-parsing when ETag matches', async () => {
  const bundle = { schemaVersion: 1, groups: { [nrec]: item } };
  const general = 'https://example.org/app/data/university-schedule.json';
  const cacheModes = [];
  let jsonReads = 0;
  const withEtag = () => {
    const res = new Response(JSON.stringify(bundle), {
      headers: { 'Content-Type': 'application/json', ETag: 'W/"abc-123"' }
    });
    const origClone = res.clone.bind(res);
    res.clone = () => {
      const cloned = origClone();
      const origJson = cloned.json.bind(cloned);
      cloned.json = () => { jsonReads += 1; return origJson(); };
      return cloned;
    };
    return res;
  };
  const state = worker({}, async (_req, init) => {
    cacheModes.push(init?.cache);
    return withEtag();
  });
  const background = [];
  let response;
  state.listeners.fetch({
    request: new Request(general),
    respondWith: (promise) => { response = promise; },
    waitUntil: (promise) => background.push(promise)
  });
  expect((await response).ok).toBe(true);
  await Promise.all(background);
  expect(cacheModes).toEqual(['default']);
  expect(jsonReads).toBe(1);

  state.listeners.fetch({
    request: new Request(general),
    respondWith: (promise) => { response = promise; },
    waitUntil: (promise) => background.push(promise)
  });
  expect((await response).ok).toBe(true);
  await Promise.all(background);
  expect(cacheModes).toEqual(['default', 'no-cache']);
  expect(jsonReads).toBe(1);
  expect(state.messages).toEqual([]);
});
