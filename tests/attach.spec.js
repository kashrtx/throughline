const { test, expect } = require('@playwright/test');
const path = require('node:path');
const NAME = 'throughline-c1-story-20-exchanges.txt';

async function setup(page, provider = 'chatgpt', extra = '') {
  await page.route('https://fixture.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }));
  await page.goto('https://fixture.test/c/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  await page.setContent(provider === 'gemini'
    ? `<input-container><rich-textarea><div class="ql-editor" contenteditable="true">Draft stays here</div></rich-textarea>${extra}</input-container>`
    : `<form data-chatgpt-composer><div id="prompt-textarea" contenteditable="true">Draft stays here</div>${extra}</form>`);
  await page.evaluate(() => {
    window.chrome = { storage: { local: {
      async get() { return {}; }, async set() {}, async remove() {}
    } } };
  });
  for (const file of ['common.js', `providers/${provider}.js`, 'attach.js']) {
    if (file === 'attach.js') await page.evaluate((provider) => {
      const TL = window.__throughline;
      TL.site = TL.providers[provider]; TL.dom = TL.site.dom;
    }, provider);
    await page.addScriptTag({ path: path.join(__dirname, '..', 'content', file) });
  }
}
const attach = (page) => page.evaluate((name) => window.__throughline.attach.attach(new File(['memory'], name, { type: 'text/plain' })), NAME);

// Browser-native DataTransfer, FileList, drag and clipboard events exercise the
// same attachment code on Chromium and Firefox without requiring chat accounts.
test('Gemini mobile sheet: waits for lazy input, rejects camera, uploads once and closes backdrop', async ({ page }) => {
  await setup(page, 'gemini', '<button type="button" aria-label="Upload files">+</button>');
  await page.evaluate((name) => {
    window.uploads = 0;
    document.querySelector('button').onclick = () => setTimeout(() => {
      const layer = document.createElement('div');
      layer.className = 'cdk-overlay-container';
      layer.innerHTML = '<div class="cdk-overlay-backdrop-showing">Backdrop</div><div class="cdk-overlay-pane"><mat-bottom-sheet-container role="dialog"><input type="file" accept="image/*" capture><input type="file" accept=".txt,text/plain" id="upload-text"></mat-bottom-sheet-container></div>';
      document.body.append(layer);
      layer.querySelector('.cdk-overlay-backdrop-showing').onclick = () => layer.remove();
      layer.querySelector('#upload-text').onchange = (e) => {
        window.uploads++;
        window.uploadedName = e.target.files[0].name;
        const tile = document.createElement('uploader-file-preview');
        tile.setAttribute('title', name); tile.textContent = 'throughlin…exchanges';
        document.querySelector('input-container').append(tile);
      };
    }, 250);
  }, NAME);
  expect(await attach(page)).toMatchObject({ ok: true, how: 'upload menu' });
  expect(await page.evaluate(() => ({ uploads, uploadedName }))).toEqual({ uploads: 1, uploadedName: NAME });
  await expect(page.locator('.cdk-overlay-container')).toHaveCount(0);
  await expect(page.locator('.ql-editor')).toHaveText('Draft stays here');
});

test('Gemini: transcript and hidden tiles cannot suppress a new anchor', async ({ page }) => {
  await setup(page, 'gemini', '<input type="file" accept=".txt"><uploader-file-preview hidden title="throughline-c1-story-20-exchanges.txt">throughline-c1-story-20-exchanges.txt</uploader-file-preview>');
  await page.evaluate((name) => {
    document.body.insertAdjacentHTML('afterbegin', `<div class="conversation-container"><user-query><uploader-file-preview title="${name}">${name}</uploader-file-preview></user-query></div>`);
    document.querySelector('input[type="file"]').onchange = () => {
      document.querySelector('input-container').insertAdjacentHTML('beforeend', `<uploader-file-preview title="${name}">${name}</uploader-file-preview>`);
    };
  }, NAME);
  expect(await page.evaluate((name) => window.__throughline.attach.alreadyAttached(name), NAME)).toBe(false);
  expect(await attach(page)).toMatchObject({ ok: true, how: 'file input' });
});

test('ChatGPT: concurrent attempts share one upload and preserve draft', async ({ page }) => {
  await setup(page, 'chatgpt', '<input type="file">');
  await page.evaluate((name) => {
    window.uploads = 0;
    document.querySelector('input').onchange = () => {
      window.uploads++;
      setTimeout(() => document.querySelector('form').insertAdjacentHTML('beforeend', `<div data-testid="attachment" title="${name}">${name}</div>`), 250);
    };
  }, NAME);
  const results = await page.evaluate(async (name) => {
    const file = new File(['memory'], name, { type: 'text/plain' });
    return Promise.all([window.__throughline.attach.attach(file), window.__throughline.attach.attach(file)]);
  }, NAME);
  expect(results.every((r) => r.ok)).toBe(true);
  expect(await page.evaluate(() => uploads)).toBe(1);
  await expect(page.locator('#prompt-textarea')).toHaveText('Draft stays here');
});

test('ChatGPT: replacing a removed anchor with another file does not claim it is still waiting', async ({ page }) => {
  await setup(page, 'chatgpt', '<input type="file">');
  await page.evaluate((name) => {
    document.querySelector('input').onchange = () => document.querySelector('form').insertAdjacentHTML('beforeend', `<div data-testid="attachment" title="${name}">${name}</div>`);
  }, NAME);
  expect((await attach(page)).ok).toBe(true);
  await page.locator('[data-testid="attachment"]').evaluate((el) => el.remove());
  await page.locator('form').evaluate((el) => el.insertAdjacentHTML('beforeend', '<div data-testid="attachment" title="notes.txt">notes.txt</div>'));
  expect(await page.evaluate((name) => window.__throughline.attach.alreadyAttached(name), NAME)).toBe(false);
  expect(await page.evaluate(() => window.__throughline.attach.waiting())).toBe(false);
});

test('A named upload is confirmed only after its progress indicator clears', async ({ page }) => {
  await setup(page, 'chatgpt', '<input type="file">');
  await page.evaluate((name) => {
    document.querySelector('input').onchange = () => {
      document.querySelector('form').insertAdjacentHTML('beforeend', `<div data-testid="attachment" title="${name}" aria-busy="true">${name}<span role="progressbar">Uploading</span></div>`);
      setTimeout(() => {
        const tile = document.querySelector('[data-testid="attachment"]');
        tile.removeAttribute('aria-busy'); tile.querySelector('[role="progressbar"]').remove();
      }, 700);
    };
    window.done = false;
    window.result = window.__throughline.attach.attach(new File(['memory'], name, { type: 'text/plain' })).then((r) => { window.done = true; return r; });
  }, NAME);
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => done)).toBe(false);
  expect(await page.evaluate(() => result)).toMatchObject({ ok: true });
});

test('A cancelled slow drop is not repeated through paste or another drop target', async ({ page }) => {
  await setup(page);
  await page.clock.install();
  await page.evaluate((name) => {
    window.drops = 0; window.pastes = 0;
    document.addEventListener('drop', (e) => { e.preventDefault(); window.drops++; });
    document.addEventListener('paste', () => { window.pastes++; });
    window.result = window.__throughline.attach.attach(new File(['memory'], name, { type: 'text/plain' }));
  }, NAME);
  await page.clock.runFor(8000);
  expect(await page.evaluate(() => result)).toMatchObject({ ok: false, unconfirmed: true });
  expect(await page.evaluate(() => ({ drops, pastes }))).toEqual({ drops: 1, pastes: 0 });
});

test('Paste reaches document handlers once through bubbling', async ({ page }) => {
  await setup(page);
  await page.evaluate((name) => {
    window.pastes = 0;
    window.__throughline.site.attachOrder = ['paste'];
    document.addEventListener('paste', () => {
      window.pastes++;
      document.querySelector('form').insertAdjacentHTML('beforeend', `<div data-testid="attachment" title="${name}">${name}</div>`);
    });
  }, NAME);
  expect(await attach(page)).toMatchObject({ ok: true, how: 'paste' });
  expect(await page.evaluate(() => pastes)).toBe(1);
});

test('Navigating while an input waits cancels fallback routes', async ({ page }) => {
  await setup(page, 'chatgpt', '<input type="file">');
  await page.evaluate((name) => {
    window.drops = 0;
    document.addEventListener('drop', () => window.drops++);
    document.querySelector('input').onchange = () => history.pushState({}, '', '/c/11111111-2222-3333-4444-555555555555');
    window.result = window.__throughline.attach.attach(new File(['memory'], name, { type: 'text/plain' }));
  }, NAME);
  expect(await page.evaluate(() => result)).toMatchObject({ ok: false, cancelled: true });
  expect(await page.evaluate(() => drops)).toBe(0);
});

test('Missing editor returns an actionable failure without dispatching uploads', async ({ page }) => {
  await setup(page, 'chatgpt', '<input type="file">');
  await page.locator('#prompt-textarea').evaluate((el) => el.remove());
  expect(await attach(page)).toMatchObject({ ok: false, reason: 'no message box on this page' });
});

test('Specific anchor detection excludes typed names and other anchors', async ({ page }) => {
  await setup(page, 'chatgpt', '<div data-testid="attachment" title="throughline-c2-other.txt">throughlin…txt</div>');
  await page.locator('#prompt-textarea').fill(NAME);
  expect(await page.evaluate((name) => window.__throughline.attach.alreadyAttached(name), NAME)).toBe(false);
  expect(await page.evaluate(() => window.__throughline.attach.waiting())).toBe(true);
});

test('An existing failed or processing upload is never reported as attached or duplicated', async ({ page }) => {
  await setup(page, 'chatgpt', `<input type="file"><div data-testid="attachment" title="${NAME}" data-state="error">${NAME}<span role="alert">Upload failed</span></div>`);
  await page.evaluate(() => { window.uploads = 0; document.querySelector('input').onchange = () => window.uploads++; });
  expect(await attach(page)).toMatchObject({ ok: false, unconfirmed: true, reason: 'existing upload is not ready' });
  expect(await page.evaluate(() => window.__throughline.attach.waiting())).toBe(false);
  await page.locator('[data-testid="attachment"]').evaluate((el) => { el.removeAttribute('data-state'); el.querySelector('[role="alert"]').remove(); el.setAttribute('aria-busy', 'true'); });
  expect(await attach(page)).toMatchObject({ ok: false, unconfirmed: true });
  expect(await page.evaluate(() => uploads)).toBe(0);
});

test('Gemini does not open or dismiss a menu while a user dialog is already open', async ({ page }) => {
  await setup(page, 'gemini', '<button type="button" aria-label="Upload files">+</button>');
  await page.clock.install();
  await page.evaluate((name) => {
    window.opens = 0;
    document.querySelector('button').onclick = () => window.opens++;
    document.body.insertAdjacentHTML('beforeend', '<div class="cdk-overlay-pane"><div role="dialog">User dialog</div></div>');
    document.addEventListener('drop', (e) => e.preventDefault());
    window.result = window.__throughline.attach.attach(new File(['memory'], name, { type: 'text/plain' }));
  }, NAME);
  await page.clock.runFor(10000);
  expect(await page.evaluate(() => result)).toMatchObject({ ok: false, unconfirmed: true });
  expect(await page.evaluate(() => opens)).toBe(0);
  await expect(page.getByRole('dialog')).toHaveText('User dialog');
});

test('Gemini modal sheet can hide the background editor and restore it after uploading', async ({ page }) => {
  await setup(page, 'gemini', '<button type="button" aria-label="Upload files">+</button>');
  await page.evaluate((name) => {
    const app = document.createElement('main');
    document.querySelector('input-container').before(app);
    app.append(document.querySelector('input-container'));
    window.uploads = 0;
    document.querySelector('button').onclick = () => {
      // Angular CDK dialogs hide non-overlay siblings from accessibility while
      // the sheet is open; the editor itself stays connected and unchanged.
      app.setAttribute('aria-hidden', 'true');
      const layer = document.createElement('div');
      layer.className = 'cdk-overlay-container';
      layer.innerHTML = '<div class="cdk-overlay-backdrop-showing">Backdrop</div><div class="cdk-overlay-pane"><mat-bottom-sheet-container role="dialog"><input type="file" accept=".txt,text/plain"></mat-bottom-sheet-container></div>';
      document.body.append(layer);
      layer.querySelector('.cdk-overlay-backdrop-showing').onclick = () => {
        layer.remove();
        app.removeAttribute('aria-hidden');
      };
      layer.querySelector('input').onchange = (event) => {
        window.uploads++;
        window.uploadedName = event.target.files[0].name;
        app.querySelector('input-container').insertAdjacentHTML('beforeend', `<uploader-file-preview title="${name}">${name}</uploader-file-preview>`);
      };
    };
  }, NAME);
  expect(await attach(page)).toMatchObject({ ok: true });
  expect(await page.evaluate(() => ({ uploads, uploadedName }))).toEqual({ uploads: 1, uploadedName: NAME });
  await expect(page.locator('mat-bottom-sheet-container')).toHaveCount(0);
  await expect(page.locator('main')).not.toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.ql-editor')).toHaveText('Draft stays here');
});

test('revoking permission during a lazy Gemini menu prevents file dispatch', async ({ page }) => {
  await setup(page, 'gemini', '<button type="button" aria-label="Upload files">+</button>');
  const result = await page.evaluate(async name => {
    let allowed = true;
    let uploads = 0;
    document.querySelector('button').onclick = () => {
      allowed = false;
      document.querySelector('input-container').insertAdjacentHTML('beforeend', '<input type="file">');
      document.querySelector('input').onchange = () => uploads++;
    };
    const outcome = await window.__throughline.attach.attach(new File(['x'], name), () => allowed);
    return [outcome.deferred, uploads];
  }, NAME);
  expect(result).toEqual([true, 0]);
});

test('a late nested failure invalidates an optimistic preview', async ({ page }) => {
  await setup(page, 'chatgpt', '<input type="file">');
  await page.clock.install();
  await page.evaluate(name => {
    document.querySelector('input').onchange = () => {
      document.querySelector('form').insertAdjacentHTML('beforeend', `<div data-testid="attachment" title="${name}">File</div>`);
      setTimeout(() => document.querySelector('[data-testid]').insertAdjacentHTML('beforeend', '<span data-upload-state="failed">Failed</span>'), 80);
    };
    window.result = window.__throughline.attach.attach(new File(['x'], name));
  }, NAME);
  await page.clock.runFor(9000);
  expect(await page.evaluate(() => result)).toMatchObject({ ok: false, unconfirmed: true });
});
