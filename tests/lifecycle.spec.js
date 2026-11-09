const { test, expect } = require('@playwright/test');
const path = require('node:path');

async function fixture(page) {
  await page.route('https://fixture.test/**', route => route.fulfill({
    contentType: 'text/html', body: '<main><div contenteditable="true"></div></main>'
  }));
  await page.goto('https://fixture.test/c/chat-a');
  await page.evaluate(() => {
    const rec = { order: ['t1'], turns: { t1: { u: 'hello', m: 'world' } }, historyAt: Date.now(), title: 'A' };
    const noop = () => {};
    const state = window.fixture = { rec, saved: [], historySaved: [], says: [], attachments: 0 };
    window.chrome = {
      runtime: { id: 'fixture', getManifest: () => ({ version: '4.2.4' }), onMessage: { addListener: fn => { state.message = msg => new Promise(resolve => fn(msg, {}, resolve)); } } },
      storage: { onChanged: { addListener: noop }, local: { get: async () => ({ prunedOn: Date.now() }), set: async () => {} } }
    };
    window.__throughline = {
      site: { id: 'chatgpt', label: 'ChatGPT', pendingKey: 'chatgpt:_pending', storageKey: raw => 'chatgpt:' + raw },
      dom: {
        conversationId: () => location.pathname.split('/').pop(), chatTitle: () => 'A',
        composer: () => document.querySelector('[contenteditable]'), hasTurns: () => true,
        readTurns: () => [], isStreaming: () => false, attachmentCount: () => 0
      },
      common: { ourFileVisible: () => false },
      store: {
        DEFAULTS: { enabled: false }, getSettings: async () => ({ enabled: false }), everyFor: () => 10,
        loadChat: async () => rec, stats: () => ({ logged: 1, chars: 10 }), fingerprints: () => ({}),
        saveChat: async (key, record) => state.saved.push({ key, record: JSON.parse(JSON.stringify(record)) }),
        saveHistory: async (...args) => state.historySaved.push(args)
      },
      anchor: {
        coverage: () => ({ total: 1, since: 1, turns: [{ u: 'hello', m: 'world' }], checkpoint: 1 }),
        toFile: () => ({ file: new File(['hello'], 'throughline-test.txt'), name: 'throughline-test.txt', count: 1, own: 1, checkpoint: 1 })
      },
      history: { fetchAll: async () => new Promise(resolve => { state.releaseHistory = resolve; }) },
      attach: {
        sleep: ms => new Promise(r => setTimeout(r, ms)), waiting: () => false, forgetPlaced: noop,
        alreadyAttached: () => false,
        attach: async () => { state.attachments++; return new Promise(resolve => { state.releaseAttach = resolve; }); }
      },
      pill: { update: noop, beat: noop, onClick: noop, say: text => state.says.push(text) }
    };
  });
  await page.addScriptTag({ path: path.join(__dirname, '../content/main.js') });
  await expect.poll(() => page.evaluate(async () => (await fixture.message({ type: 'status' })).key)).toBe('chatgpt:chat-a');
}

async function beginAnchor(page) {
  await page.evaluate(() => { fixture.result = fixture.message({ type: 'anchorNow' }); });
}

test('does not attach stale chat data before the debounced navigation check runs', async ({ page }) => {
  await fixture(page);
  await page.evaluate(() => history.pushState({}, '', '/c/chat-b'));
  const result = await page.evaluate(() => fixture.message({ type: 'anchorNow' }));
  expect(result).toMatchObject({ ok: false, cancelled: true, reason: 'chat changed' });
  expect(await page.evaluate(() => fixture.attachments)).toBe(0);
});

test('navigation during history lookup cancels the anchor before upload', async ({ page }) => {
  await fixture(page);
  await page.evaluate(() => { fixture.rec.historyAt = 0; });
  await beginAnchor(page);
  await expect.poll(() => page.evaluate(() => !!fixture.releaseHistory)).toBe(true);
  const result = await page.evaluate(async () => {
    history.pushState({}, '', '/c/chat-b');
    fixture.releaseHistory({ ok: true, complete: true, turns: [{ id: 'old', u: 'old chat', m: 'reply' }] });
    return fixture.result;
  });
  expect(result).toMatchObject({ ok: false, cancelled: true });
  expect(await page.evaluate(() => ({ uploads: fixture.attachments, history: fixture.historySaved.length }))).toEqual({ uploads: 0, history: 0 });
});

test('navigation during attachment never records success against the new chat', async ({ page }) => {
  await fixture(page);
  await beginAnchor(page);
  await expect.poll(() => page.evaluate(() => !!fixture.releaseAttach)).toBe(true);
  const result = await page.evaluate(async () => {
    history.pushState({}, '', '/c/chat-b');
    fixture.releaseAttach({ ok: true, how: 'file input' });
    return fixture.result;
  });
  expect(result).toMatchObject({ ok: false, cancelled: true });
  expect(await page.evaluate(() => fixture.saved)).toEqual([]);
  expect(await page.evaluate(() => fixture.says)).toEqual([]);
});

test('attachment cancellation does not pause automatic checkpoints or show a failure', async ({ page }) => {
  await fixture(page);
  await beginAnchor(page);
  await expect.poll(() => page.evaluate(() => !!fixture.releaseAttach)).toBe(true);
  await page.evaluate(() => fixture.releaseAttach({ ok: false, cancelled: true, reason: 'chat changed' }));
  expect(await page.evaluate(() => fixture.result)).toMatchObject({ ok: false, cancelled: true });
  expect(await page.evaluate(async () => (await fixture.message({ type: 'status' })).autoPaused)).toBe(false);
  expect(await page.evaluate(() => fixture.says)).toEqual([]);
});

test('a confirmed upload in the original chat records coverage and success', async ({ page }) => {
  await fixture(page);
  await beginAnchor(page);
  await expect.poll(() => page.evaluate(() => !!fixture.releaseAttach)).toBe(true);
  await page.evaluate(() => fixture.releaseAttach({ ok: true, how: 'file input' }));
  expect(await page.evaluate(() => fixture.result)).toMatchObject({ ok: true, count: 1 });
  const saved = await page.evaluate(() => fixture.saved);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ key: 'chatgpt:chat-a', record: { anchoredTotal: 1 } });
  expect(saved[0].record.anchoredOn).toBeGreaterThan(0);
});

test('continuing from a stored chat cancels if the destination changes during load', async ({ page }) => {
  await fixture(page);
  await page.evaluate(() => {
    __throughline.store.loadChat = async () => new Promise(resolve => { fixture.releaseSource = resolve; });
    __throughline.anchor.source = src => ({ turns: src.history });
    fixture.result = fixture.message({ type: 'carryFrom', from: 'chatgpt:source' });
  });
  await expect.poll(() => page.evaluate(() => !!fixture.releaseSource)).toBe(true);
  const result = await page.evaluate(async () => {
    history.pushState({}, '', '/c/chat-b');
    fixture.releaseSource({ history: [{ u: 'source', m: 'reply' }] });
    return fixture.result;
  });
  expect(result).toMatchObject({ ok: false, cancelled: true });
  expect(await page.evaluate(() => ({ carry: fixture.rec.carry || null, uploads: fixture.attachments, saved: fixture.saved }))).toEqual({ carry: null, uploads: 0, saved: [] });
});

test('navigation during server backfill does not start a crawl of the new chat', async ({ page }) => {
  await fixture(page);
  await page.evaluate(() => {
    fixture.scrollRequests = 0;
    __throughline.dom.scroller = () => { fixture.scrollRequests++; return document.querySelector('main'); };
    fixture.result = fixture.message({ type: 'backfill' });
  });
  await expect.poll(() => page.evaluate(() => !!fixture.releaseHistory)).toBe(true);
  const result = await page.evaluate(async () => {
    history.pushState({}, '', '/c/chat-b');
    fixture.releaseHistory({ ok: false, reason: 'unavailable' });
    return fixture.result;
  });
  expect(result).toMatchObject({ ok: false, cancelled: true });
  expect(await page.evaluate(() => fixture.scrollRequests)).toBe(0);
});

test('a page crawl stops on navigation without restoring another chat scroll position', async ({ page }) => {
  await fixture(page);
  await page.evaluate(() => {
    const main = document.querySelector('main');
    main.style = 'height: 80px; overflow: auto';
    const filler = document.createElement('div');
    filler.style.height = '1000px';
    main.appendChild(filler);
    main.scrollTop = 80;
    __throughline.dom.scroller = () => main;
    fixture.reads = 0;
    __throughline.dom.readTurns = () => { fixture.reads++; return []; };
    fixture.result = fixture.message({ type: 'backfill' });
  });
  await expect.poll(() => page.evaluate(() => !!fixture.releaseHistory)).toBe(true);
  await page.evaluate(() => fixture.releaseHistory({ ok: false, reason: 'unavailable' }));
  await expect.poll(() => page.evaluate(() => document.querySelector('main').scrollTop)).toBe(0);
  const result = await page.evaluate(async () => {
    history.pushState({}, '', '/c/chat-b');
    document.querySelector('main').scrollTop = 45;
    return fixture.result;
  });
  expect(result).toMatchObject({ ok: false, cancelled: true });
  expect(await page.evaluate(() => ({ reads: fixture.reads, scroll: document.querySelector('main').scrollTop }))).toEqual({ reads: 0, scroll: 45 });
});
