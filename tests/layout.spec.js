const { test, expect } = require('@playwright/test');
const path = require('node:path');

async function load(page, provider, markup) {
  const url = provider === 'gemini' ? 'https://gemini.google.com/app/abcdef123456' : 'https://chatgpt.com/c/12345678-1234-4234-8234-123456789abc';
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: markup }));
  await page.goto(url);
  await page.evaluate(() => {
    window.chrome = { storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } } };
  });
  for (const file of ['common.js', 'markdown.js', `providers/${provider}.js`, 'layout.js', 'site.js', 'attach.js']) {
    await page.addScriptTag({ path: path.resolve(__dirname, '../content', file) });
  }
}

const composer = `<section id="new-composer">
  <textarea aria-label="Write a message">My draft</textarea>
  <button aria-label="Send message">↑</button>
  <button aria-label="Add attachments" aria-haspopup="menu">+</button>
</section>`;
const anchor = 'throughline-c02-story-20-exchanges.txt';

test('recovers redesigned role-labelled transcript and reconciles old IDs across a responsive redraw', async ({ page }) => {
  await load(page, 'chatgpt', `<main><nav><div aria-label="User message">Old navigation item</div></nav>
    <div role="log">
      <div aria-label="You said" data-message-id="u1">Tell me about the coast.</div>
      <div aria-label="Assistant response">The coast is windy.</div>
      <div data-message-role="user" data-message-id="u2">What about the lighthouse?</div>
      <div data-message-role="assistant" aria-busy="true">The lamp is still running.</div>
    </div>${composer}</main>`);
  const result = await page.evaluate(() => {
    const TL = window.__throughline;
    const turns = TL.dom.readTurns({});
    const previous = { order: ['original'], turns: { original: { u: 'Tell me about the coast.', m: 'The coast is windy.' } } };
    const aligned = TL.layout.alignTurns(turns, previous);
    return { turns: aligned, editor: TL.dom.composer().value };
  });
  expect(result.editor).toBe('My draft');
  expect(result.turns).toEqual([
    expect.objectContaining({ id: 'original', user: 'Tell me about the coast.', model: 'The coast is windy.' }),
    expect.objectContaining({ id: 'adaptive:u2', user: 'What about the lighthouse?', model: '', streaming: true })
  ]);
  await page.locator('[aria-busy]').evaluate((n) => n.removeAttribute('aria-busy'));
  expect(await page.evaluate(() => window.__throughline.dom.readTurns({}).at(-1).model)).toBe('The lamp is still running.');
});

test('selector recovery caches its discovery and switches away from a disconnected editor', async ({ page }) => {
  await load(page, 'chatgpt', `<main>${composer}</main>`);
  const result = await page.evaluate(() => {
    const TL = window.__throughline;
    const listen = document.querySelectorAll.bind(document);
    let probes = 0;
    document.querySelectorAll = (selector) => {
      if (selector.includes('[contenteditable="plaintext-only"]')) probes++;
      return listen(selector);
    };
    const first = TL.dom.composer();
    for (let i = 0; i < 20; i++) TL.dom.composerRegion();
    const warm = probes;
    first.closest('section').outerHTML = '<form><textarea aria-label="Reply">Mobile draft</textarea><button aria-label="Send">↑</button></form>';
    return { warm, probesAfter: probes + Number(TL.dom.composer() !== first), second: TL.dom.composer().value };
  });
  expect(result).toEqual({ warm: 1, probesAfter: 2, second: 'Mobile draft' });
});

test('ambiguous editors are left alone', async ({ page }) => {
  await load(page, 'gemini', `<main>${composer}${composer}</main>`);
  expect(await page.evaluate(() => window.__throughline.dom.composer())).toBeNull();
});

for (const mobile of [false, true]) {
  test(`Gemini recovers renamed ${mobile ? 'mobile sheet' : 'desktop menu'} and confirms the intended file`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
    await load(page, 'gemini', `<main><div role="log"><div title="${anchor}">Anchor from a sent message</div></div>${composer}</main>`);
    await page.evaluate(({ mobile, anchor }) => {
      const root = document.querySelector('#new-composer');
      const menu = root.querySelector('[aria-haspopup]');
      menu.setAttribute('aria-haspopup', mobile ? 'dialog' : 'menu');
      window.uploaded = [];
      menu.onclick = () => {
        const surface = document.createElement('div');
        surface.setAttribute('role', mobile ? 'dialog' : 'menu');
        surface.innerHTML = '<input type="file" accept="image/*" capture><input type="file" accept=".txt">';
        const app = document.querySelector('main');
        if (mobile) app.setAttribute('aria-hidden', 'true');
        document.body.append(surface);
        surface.onkeydown = (e) => {
          if (e.key !== 'Escape') return;
          surface.remove();
          app.removeAttribute('aria-hidden');
        };
        surface.querySelector('[accept=".txt"]').onchange = (e) => {
          window.uploaded.push(e.target.files[0].name);
          const tile = document.createElement('div');
          tile.dataset.filename = anchor;
          tile.dataset.uploadState = 'pending';
          tile.textContent = 'Memory file';
          root.append(tile);
          setTimeout(() => tile.dataset.uploadState = 'ready', 250);
        };
      };
    }, { mobile, anchor });
    const result = await page.evaluate((name) =>
      window.__throughline.attach.attach(new File(['memory'], name, { type: 'text/plain' })), anchor);
    expect(result).toMatchObject({ ok: true, how: 'upload menu' });
    expect(await page.evaluate(() => uploaded)).toEqual([anchor]);
    await expect(page.getByRole(mobile ? 'dialog' : 'menu')).toHaveCount(0);
    await expect(page.locator('textarea')).toHaveValue('My draft');
  });
}

test('an unidentified tile cannot confirm an anchor or cause a repeat upload', async ({ page }) => {
  await load(page, 'chatgpt', `<main>${composer.replace('</section>', '<input type="file" accept=".txt"></section>')}</main>`);
  await page.clock.install();
  await page.evaluate((name) => {
    window.uploaded = 0;
    const root = document.querySelector('#new-composer');
    root.querySelector('input').onchange = () => {
      window.uploaded++;
      const other = document.createElement('div');
      other.dataset.uploadState = 'ready';
      other.textContent = 'A file';
      root.append(other);
    };
    window.result = window.__throughline.attach.attach(new File(['memory'], name, { type: 'text/plain' }));
  }, anchor);
  await page.clock.runFor(9000);
  expect(await page.evaluate(() => result)).toMatchObject({ ok: false, unconfirmed: true });
  expect(await page.evaluate(() => uploaded)).toBe(1);
});

test('a cached composer that becomes read-only yields to the new mobile editor', async ({ page }) => {
  await load(page, 'chatgpt', '<main>' + composer + '</main>');
  expect(await page.evaluate(() => {
    const dom = window.__throughline.dom;
    const editor = dom.composer();
    editor.readOnly = true;
    const mobile = editor.parentElement.cloneNode(true);
    mobile.id = 'mobile';
    mobile.querySelector('textarea').readOnly = false;
    document.querySelector('main').append(mobile);
    return dom.composerRegion()?.id;
  })).toBe('mobile');
});

test('a shortened filename needs the matching marker, even when a tile is reused', async ({ page }) => {
  await load(page, 'chatgpt', '<main>' + composer.replace('</section>', '<input type="file"></section>') + '</main>');
  const result = await page.evaluate(async () => {
    const name = 'throughline-c02-story-20-exchanges-tl1234abcd.txt';
    const tile = document.createElement('div');
    tile.dataset.uploadState = 'complete';
    const api = window.__throughline.attach;
    document.querySelector('input').onchange = () => {
      tile.textContent = 'throughlin…tl1234abcd.txt';
      document.querySelector('section').append(tile);
    };
    const outcome = await api.attach(new File(['x'], name, { type: 'text/plain' }));
    const ready = api.waiting();
    tile.textContent = 'throughlin…tl00000000.txt';
    return [outcome.ok, ready, api.alreadyAttached(name), api.waiting()];
  });
  expect(result).toEqual([true, true, false, false]);
});
