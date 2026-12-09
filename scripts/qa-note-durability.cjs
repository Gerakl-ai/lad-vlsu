const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const root = process.env.QA_URL || 'http://127.0.0.1:4173/';
const group = { id: 'qa', nrec: 'qa', name: 'QA', instituteId: 'qa', instituteName: 'QA', instituteShortName: 'QA', visualKey: 'iite' };
const oldDraft = { id: 'new', text: 'Старая копия', contentHtml: '<p>Старая копия</p>', pinned: false, updatedAt: '2026-11-21T12:00:00Z' };
const newDraft = { ...oldDraft, text: 'Свежий текст в базе', contentHtml: '<p>Свежий текст в базе</p>', updatedAt: '2026-11-22T12:00:00Z' };
const note = { id: 'qa-note', title: 'Запись из базы', text: 'Запись из базы', kind: 'note', space: 'Входящие', confidence: 1, status: 'open', pinned: false, createdAt: '2026-11-21T12:00:00Z', updatedAt: '2026-11-21T12:00:00Z', classificationSource: 'local' };
const event = { id: 'qa-event', title: 'Встреча', start: '2026-11-28T18:00:00+03:00', end: '2026-11-28T19:00:00+03:00', location: '', description: '' };

async function useStore(page, storeName, mode, put) {
  return page.evaluate(({ storeName, mode, put }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('lad-personal', 2);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const request = put ? store.put(put) : store.getAll();
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  }), { storeName, mode, put });
}

async function exportBackup(page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт', exact: true }).click();
  const download = await pending;
  const buffers = [];
  for await (const chunk of await download.createReadStream()) buffers.push(chunk);
  return { name: download.suggestedFilename(), archive: JSON.parse(Buffer.concat(buffers).toString('utf8')) };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  try {
    const context = await browser.newContext({ viewport: { width: 402, height: 874 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript((groupProfile) => localStorage.setItem('lad.selected-group.v2', JSON.stringify(groupProfile)), group);
    await page.goto(root, { waitUntil: 'domcontentloaded' });
    const nav = (name) => page.locator('.bottom-nav').getByRole('button', { name, exact: true });
    await nav('Записи').click();
    await page.getByText('Здесь пока тихо', { exact: false }).or(page.getByText('Начни с чистого листа', { exact: true })).waitFor();
    await useStore(page, 'drafts', 'readwrite', newDraft);
    await useStore(page, 'notes', 'readwrite', note);
    await page.evaluate(({ oldDraft, event }) => {
      localStorage.setItem('lad.note-drafts.fallback', JSON.stringify({ new: oldDraft }));
      localStorage.setItem('lad.personal-events.v1', JSON.stringify([event]));
    }, { oldDraft, event });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await nav('Записи').click();
    await page.getByTestId('open-note-composer').click();
    const editor = page.locator('.rich-note-surface');
    await editor.getByText(newDraft.text, { exact: true }).waitFor();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Закрыть запись', exact: true }).click();
    await editor.waitFor({ state: 'detached' });
    assert.deepEqual(await useStore(page, 'drafts', 'readonly'), [newDraft]);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('lad.note-drafts.fallback')).new), oldDraft);

    await nav('Настройки').click();
    await page.evaluate(() => {
      window.__qaMirrorWrites = [];
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'lad.notes.fallback' || key === 'lad.note-folders.fallback') window.__qaMirrorWrites.push(key);
        return write.call(this, key, value);
      };
    });
    const confirmation = page.getByRole('button', { name: 'Файл сохранён', exact: true });
    const full = await exportBackup(page);
    assert.doesNotMatch(full.name, /partial/);
    assert.equal(full.archive.notes[0].id, note.id);
    assert.deepEqual(full.archive.drafts, [newDraft]);
    await confirmation.click();
    await page.getByText('Копия подтверждена.', { exact: false }).waitFor();
    const confirmedSignature = await page.evaluate(() => localStorage.getItem('lad.notes.backup-verified-at'));
    const otherTab = await context.newPage();
    await otherTab.goto(root, { waitUntil: 'domcontentloaded' });
    const parallelDraft = { ...newDraft, id: 'parallel', text: 'Черновик из второй вкладки' };
    await useStore(otherTab, 'drafts', 'readwrite', parallelDraft);
    const refreshed = await exportBackup(page);
    assert.ok(refreshed.archive.drafts.some((draft) => draft.id === parallelDraft.id));
    await useStore(otherTab, 'drafts', 'readwrite', { ...parallelDraft, text: 'Новые правки во второй вкладке' });
    await confirmation.click();
    await page.getByText('Данные изменились или недоступны.', { exact: false }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('lad.notes.backup-verified-at')), confirmedSignature);
    assert.deepEqual(await page.evaluate(() => window.__qaMirrorWrites), []);
    await otherTab.close();

    await page.addInitScript(() => {
      localStorage.removeItem('lad.notes.fallback');
      const transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (store, mode, options) {
        if (store === 'notes' && mode === 'readonly') throw new DOMException('QA: notes store unavailable', 'InvalidStateError');
        return transaction.call(this, store, mode, options);
      };
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await nav('Настройки').click();
    const partial = await exportBackup(page);
    assert.match(partial.name, /partial/);
    assert.deepEqual(partial.archive.notes, []);
    assert.deepEqual(partial.archive.events, [event]);
    await page.getByText('Скачана частичная копия:', { exact: false }).waitFor();
    assert.equal(await confirmation.count(), 0);

    await page.evaluate(() => {
      window.__qaFailDraftRead = true;
      const transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (store, mode, options) {
        if (window.__qaFailDraftRead && store === 'drafts' && mode === 'readonly') {
          throw new DOMException('QA: draft read unavailable', 'InvalidStateError');
        }
        return transaction.call(this, store, mode, options);
      };
    });
    await nav('Записи').click();
    await page.getByTestId('open-note-composer').click();
    await editor.getByText(oldDraft.text, { exact: true }).waitFor();
    await page.getByText('Изменения сохранятся отдельной копией', { exact: true }).waitFor();
    await editor.fill('Правка при недоступном чтении');
    await page.evaluate(() => { window.__qaFailDraftRead = false; });
    await page.getByText('Сохранена отдельная копия', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Закрыть запись', exact: true }).click();
    await editor.waitFor({ state: 'detached' });
    const draftsAfterFailure = await useStore(page, 'drafts', 'readonly');
    assert.deepEqual(draftsAfterFailure.find((draft) => draft.id === newDraft.id), newDraft);
    assert.ok(draftsAfterFailure.some((draft) => draft.id.startsWith('recovered-') && draft.text === 'Правка при недоступном чтении'));
    assert.deepEqual(errors, []);
    console.log('PASS: newest draft survives both read paths; full, partial and cross-tab backups behave as expected');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
