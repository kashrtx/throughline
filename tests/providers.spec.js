const { test, expect } = require('@playwright/test');
const path = require('node:path');

async function load(page, provider, html) {
  await page.setContent(html);
  for (const file of ['markdown.js', 'common.js', `providers/${provider}.js`]) {
    await page.addScriptTag({ path: path.join(__dirname, '..', 'content', file) });
  }
}

for (const provider of ['chatgpt', 'claude']) {
  const editor = provider === 'chatgpt'
    ? '<div id="prompt-textarea" contenteditable="true">Draft</div>'
    : '<div data-testid="chat-input" contenteditable="true">Draft</div>';
  const region = provider === 'chatgpt' ? 'data-chatgpt-composer' : 'data-perf-region="composer"';
  const tag = provider === 'chatgpt' ? 'form' : 'fieldset';
  const chip = provider === 'chatgpt'
    ? '<div class="group/composer-attachment" title="throughline-c1-test.txt">throughline-c1-test.txt</div>'
    : '<div data-testid="file-thumbnail" title="throughline-c1-test.txt">throughline-c1-test.txt</div>';

  test(`${provider}: active visible composer owns pending files and input ranking`, async ({ page }) => {
    await load(page, provider, `
      <${tag} ${region} id="stale" hidden>${editor}${chip}<input type="file" id="stale-file"></${tag}>
      <form id="profile"><input type="file" id="profile-file" aria-label="Upload files"></form>
      <input type="file" id="portal-file">
      <${tag} ${region} id="active">
        ${chip}
        ${editor}
        <input type="file" accept="image/*" id="photo-file">
        <input type="file" capture id="camera-file">
        <input type="file" disabled id="disabled-file">
        <input type="file" accept="application/pdf" id="pdf-file">
        <input type="file" accept="text/html" id="html-file">
        <input type="file" accept=".txt,text/plain" id="local-file">
      </${tag}>`);
    const result = await page.evaluate((provider) => {
      const dom = window.__throughline.providers[provider].dom;
      return {
        region: dom.composerRegion().id,
        text: dom.composer().textContent,
        files: dom.fileInputs().map((input) => input.id),
        count: dom.attachmentCount(),
        names: dom.attachedFileNames()
      };
    }, provider);
    expect(result.region).toBe('active');
    expect(result.text).toBe('Draft');
    expect(result.files).toEqual(['local-file', 'portal-file']);
    expect(result.count).toBe(1);
    expect(result.names).toContain('throughline-c1-test.txt');
  });

  test(`${provider}: removable tool toggles are not file attachments`, async ({ page }) => {
    await load(page, provider, `<${tag} ${region}>${editor}<div><span>Search</span><button aria-label="Remove Search">×</button></div></${tag}>`);
    expect(await page.evaluate((provider) => window.__throughline.providers[provider].dom.attachmentCount(), provider)).toBe(0);
  });

  test(`${provider}: absent editor cannot expose stale attachments or owned file inputs`, async ({ page }) => {
    await load(page, provider, `<${tag} ${region}>${chip}<input type="file"></${tag}>`);
    const state = await page.evaluate((provider) => {
      const dom = window.__throughline.providers[provider].dom;
      return { region: dom.composerRegion(), count: dom.attachmentCount(), inputs: dom.fileInputs().length };
    }, provider);
    expect(state).toEqual({ region: null, count: 0, inputs: 0 });
  });
}

test('ChatGPT: attachments beside data-composer-body are scoped to their shared layout', async ({ page }) => {
  await load(page, 'chatgpt', `
    <main>
      <div data-turn-key="sent"><div data-testid="attachment" title="sent.txt">sent.txt</div></div>
      <div data-composer-layout id="layout">
        <div data-composer-attachments><div class="group/composer-attachment" title="pending.txt">pending.txt</div></div>
        <div data-composer-body><div id="prompt-textarea" contenteditable="true">draft.txt</div></div>
      </div>
    </main>`);
  const state = await page.evaluate(() => {
    const dom = window.__throughline.providers.chatgpt.dom;
    return { region: dom.composerRegion().id, count: dom.attachmentCount(), names: dom.attachedFileNames() };
  });
  expect(state.region).toBe('layout');
  expect(state.count).toBe(1);
  expect(state.names).toContain('pending.txt');
  expect(state.names).not.toContain('sent.txt');
  expect(state.names).not.toContain('draft.txt');
});

test('ChatGPT: mixed turn markup reads legacy bodies and ignores hidden stop controls', async ({ page }) => {
  await load(page, 'chatgpt', `
    <div data-turn-key="turn-1" data-talvt-turn-state="complete">
      <div data-message-author-role="user"><div class="whitespace-pre-wrap">Remember the blue door.</div></div>
      <div data-message-author-role="assistant"><div class="markdown">The door is blue.</div></div>
    </div>
    <form data-chatgpt-composer><div id="prompt-textarea" contenteditable="true">Draft</div>
      <button data-testid="stop-button" hidden>Stop</button>
    </form>`);
  const turns = await page.evaluate(() => window.__throughline.providers.chatgpt.dom.readTurns());
  expect(turns).toHaveLength(1);
  expect(turns[0]).toMatchObject({ id: 'turn-1', user: 'Remember the blue door.', model: 'The door is blue.', streaming: false });
  await page.locator('[data-turn-key]').evaluate((el) => el.setAttribute('data-talvt-turn-state', 'streaming'));
  const streaming = await page.evaluate(() => window.__throughline.providers.chatgpt.dom.readTurns());
  expect(streaming[0]).toMatchObject({ streaming: true, model: '' });
});

test('ChatGPT: history follows selected branch and preserves library anchor references', async ({ page }) => {
  await load(page, 'chatgpt', '<main></main>');
  const turns = await page.evaluate(() => {
    const history = window.__throughline.providers.chatgpt.history;
    const user = { id: 'user', author: { role: 'user' }, content: { content_type: 'text', parts: ['Continue [throughline-c2-notes.txt](chatgpt-library-file:file-123) please'] }, metadata: {} };
    const reply = { id: 'chosen', author: { role: 'assistant' }, content: { content_type: 'text', parts: ['Selected reply'] }, metadata: {} };
    const alternate = { ...reply, id: 'other', content: { content_type: 'text', parts: ['Abandoned reply'] }, create_time: 999 };
    const data = { current_node: 'chosen', mapping: {
      user: { parent: null, children: ['chosen', 'other'], message: user },
      chosen: { parent: 'user', children: [], message: reply },
      other: { parent: 'user', children: [], message: alternate }
    } };
    return history.toTurns(history.activePath(data));
  });
  expect(turns).toHaveLength(1);
  expect(turns[0]).toMatchObject({ id: 'user', m: 'Selected reply', files: ['throughline-c2-notes.txt'] });
  expect(turns[0].u).toBe('Continue please\n\n[attached: memory anchor]');
});

test('Claude: hidden streaming remnants do not block a completed conversation', async ({ page }) => {
  await load(page, 'claude', `
    <div data-is-streaming="true" hidden>Old response</div>
    <fieldset data-perf-region="composer"><div data-testid="chat-input" contenteditable="true">Draft</div>
      <button aria-label="Stop response" hidden>Stop</button>
    </fieldset>`);
  expect(await page.evaluate(() => window.__throughline.providers.claude.dom.isStreaming())).toBe(false);
  await page.locator('[data-is-streaming]').evaluate((el) => { el.hidden = false; });
  expect(await page.evaluate(() => window.__throughline.providers.claude.dom.isStreaming())).toBe(true);
});

test('Gemini ignores stale stop buttons and picker cancellation but respects active generation', async ({ page }) => {
  await load(page, 'gemini', '<button hidden aria-label="Stop generation">Stop</button><div role="dialog"><button aria-label="Cancel">Cancel</button></div>');
  expect(await page.evaluate(() => window.__throughline.providers.gemini.dom.isStreaming())).toBe(false);
  await page.locator('[hidden]').evaluate(el => el.hidden = false);
  expect(await page.evaluate(() => window.__throughline.providers.gemini.dom.isStreaming())).toBe(true);
});
