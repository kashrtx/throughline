const { test, expect, chromium } = require('@playwright/test');
const path = require('node:path');
const manifest = require('../manifest.json');

// Provider fixtures exercise the installed manifest and isolated content-script
// world. No scripts are injected by the test and no signed-in account is used.
const fixtures = [
  {
    url: 'https://gemini.google.com/app/abcdef123456',
    html: `<main><div id="chat-history"><div class="conversation-container" id="gemini-turn">
      <user-query><div class="query-text">Remember the lighthouse.</div></user-query>
      <model-response><message-content><div class="markdown">The lighthouse is blue.</div></message-content><div class="response-footer complete"></div></model-response>
      </div></div><input-container><rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea></input-container></main>`
  },
  {
    url: 'https://chatgpt.com/c/12345678-1234-4234-8234-123456789abc',
    html: `<main><article data-turn-key="chatgpt-turn">
      <div data-chatgpt-search-unit-key="turn:user"><div data-user-message-bubble>Remember the lighthouse.</div></div>
      <div data-chatgpt-selection-message-id="reply"><div class="markdown">The lighthouse is blue.</div></div>
      </article><form data-chatgpt-composer><div id="prompt-textarea" contenteditable="true"></div></form></main>`
  },
  {
    url: 'https://claude.ai/chat/12345678-1234-4234-8234-123456789abc',
    html: `<main><div data-testid="user-message" id="claude-turn">Remember the lighthouse.</div>
      <div data-testid="assistant-message" id="claude-reply"><div data-cds="Prose">The lighthouse is blue.</div></div>
      <fieldset data-perf-region="composer"><div data-testid="chat-input" contenteditable="true" role="textbox"></div></fieldset></main>`
  }
];

test('installed Chrome extension logs all providers and opens its popup', async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'Playwright cannot load an unsigned Firefox extension. Firefox DOM coverage runs in the fixture suite.');
  test.setTimeout(60000);
  const extension = path.resolve(__dirname, '..');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  const errors = [];
  let extensionOrigin;
  const observe = page => {
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      const url = message.location().url;
      const match = /^chrome-extension:\/\/[a-p]+/.exec(url);
      if (match) extensionOrigin = match[0];
      if (message.type() === 'error') errors.push(message.text());
    });
  };
  context.on('page', observe);
  try {
    await context.route(/^https:\/\//, route => {
      const fixture = fixtures.find(f => f.url === route.request().url());
      if (route.request().isNavigationRequest() && fixture) {
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fixture chat</title>' + fixture.html });
      }
      // History endpoints have no signed-in session in these deterministic
      // pages. The extension must fall back to its DOM reader cleanly.
      return route.fulfill({ contentType: 'application/json', body: '{}' });
    });
    for (const fixture of fixtures) {
      const page = await context.newPage();
      await page.goto(fixture.url);
      await expect(page.locator('#throughline-marker .pill')).toContainText('1 logged', { timeout: 15000 });
      if (fixture.url.includes('gemini.google.com')) {
        expect(await page.evaluate(() => window.__throughlineBridge)).toBe(true);
        expect(await page.locator('html').getAttribute('data-throughline-gemini')).toBeTruthy();
      }
    }
    expect(extensionOrigin, 'console source must come from the installed content script').toMatch(/^chrome-extension:\/\/[a-p]{32}$/);
    const popup = await context.newPage();
    await popup.goto(extensionOrigin + '/popup/popup.html');
    await expect(popup.locator('#version')).toHaveText('v' + manifest.version);
    expect(await popup.evaluate(() => chrome.runtime.getManifest().manifest_version)).toBe(3);
    const global = popup.locator('#autoAttach');
    const chat = popup.getByRole('checkbox', { name: 'Auto-attach on ChatGPT' });
    await chat.uncheck();
    await expect(popup.locator('[data-site="chatgpt"] .stepper input')).toBeDisabled();
    await global.uncheck();
    await expect(chat).toBeDisabled();
    await popup.reload();
    await expect(chat).toBeDisabled();
    await global.check();
    await expect(chat).toBeEnabled();
    await expect(chat).not.toBeChecked();
    await expect(popup.getByRole('checkbox', { name: 'Auto-attach on Gemini' })).toBeChecked();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

for (const manual of [false, true]) test(manual
  ? 'manual Gemini accepts one explicit anchor while ChatGPT stays automatic'
  : 'automatic uploads follow focus across providers and skip another tab of the same chat', async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'This test installs the browser extension.');
  test.setTimeout(60000);
  const extension = path.resolve(__dirname, '..');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(manual => chrome.storage.local.set({
      settings: { autoBy: { gemini: !manual }, everyBy: { chatgpt: 1, gemini: 1 } }
    }), manual);
    await context.route(/^https:\/\//, (route) => {
      const source = fixtures.find((f) => f.url === route.request().url());
      if (!source || !route.request().isNavigationRequest()) return route.fulfill({ json: {} });
      const gemini = source === fixtures[0];
      const selector = gemini ? 'input-container' : 'form';
      const upload = `<script>document.querySelector('input[type=file]').onchange = (event) => {
        const tile = document.createElement('${gemini ? 'uploader-file-preview' : 'div'}');
        tile.dataset.testid = 'attachment';
        tile.title = tile.textContent = event.target.files[0].name;
        document.querySelector('${selector}').append(tile);
      }</script>`;
      const html = source.html.replace(`</${selector}>`, `<input type="file"></${selector}>`);
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' + html + upload });
    });
    const first = await context.newPage();
    const duplicate = await context.newPage();
    const gemini = await context.newPage();
    await Promise.all([first.goto(fixtures[1].url), duplicate.goto(fixtures[1].url), gemini.goto(fixtures[0].url)]);
    await first.bringToFront();
    const tile = (page) => page.locator('[data-testid="attachment"]');
    await expect(tile(first)).toHaveCount(1, { timeout: 18000 });
    await expect(tile(duplicate)).toHaveCount(0);
    await expect(tile(gemini)).toHaveCount(0);

    await expect(tile(first)).toHaveAttribute('title', /-tl[a-f0-9]{8}\.txt$/);
    await duplicate.bringToFront();
    await expect(duplicate.locator('#throughline-marker .pill')).toContainText('1 logged');
    await gemini.bringToFront();
    const pill = gemini.locator('#throughline-marker .pill');
    if (manual) {
      await expect(pill).toContainText('1 logged · tap to attach');
      await expect(tile(gemini)).toHaveCount(0);
      await pill.click();
    }
    await expect(tile(gemini)).toHaveCount(1, { timeout: 18000 });
    await expect(pill).toContainText('checkpoint on your next message');
    if (manual) {
      await pill.click();
      await expect(gemini.locator('#throughline-marker')).toContainText('already in your message box');
      await expect(tile(gemini)).toHaveCount(1);
    }
    await expect(tile(duplicate)).toHaveCount(0);

  } finally {
    await context.close();
  }
});
