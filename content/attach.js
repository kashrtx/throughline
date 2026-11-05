/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */
/* Throughline — putting the file into the composer
 *
 * Three routes, tried in order of reliability. Each one is confirmed by waiting
 * for the attachment chip to name our file, so a silent failure falls through to
 * the next route instead of being reported as a success.
 */
(() => {
  const TL = (window.__throughline ||= {});
  // Firefox's own promise-based API when it's there, Chrome's otherwise.
  const EXT = globalThis.browser || globalThis.chrome;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // A logger is a convenience, never a dependency: if it isn't loaded, calls
  // become no-ops rather than exceptions.
  TL.log = TL.log || {
    setEnabled() {}, info() {}, warn() {}, error() {},
    start() {}, done() {}, since: () => 0, table() {}, get enabled() { return false; }
  };


  function transferFor(file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    return dt;
  }

  // What we last put in the composer, so a second attempt can tell that the file
  // is already sitting there even though the chip's label is unrecognisable.
  let placed = { name: '', at: 0 };

  function namedInComposer(name) {
    return TL.dom.attachedFileNames().some((n) => n === name || n.includes(name));
  }

  /**
   * Is our file already waiting in the composer?
   *
   * The composer shortens the middle of long filenames, so the visible label is
   * no help. Instead: if we placed this exact file recently and something is
   * still attached, it's ours.
   */
  function alreadyAttached(name) {
    if (namedInComposer(name)) return true;
    if (TL.common.ourFileVisible(name)) return true;
    const recent = placed.name === name && Date.now() - placed.at < 20 * 60 * 1000;
    return recent && TL.dom.attachmentCount() > 0;
  }

  /**
   * Wait for the number of attachments to grow.
   *
   * Uploading takes a moment, so this polls quickly rather than guessing a delay,
   * and gives up in a few seconds so a dead route doesn't hold everything up.
   */
  async function grew(before, ms, name) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (landed(before, name)) return true;
      await sleep(100);
    }
    return false;
  }

  /**
   * Did the file arrive? Either the site's own tile count went up, or a tile
   * labelled with our filename appeared. The second needs no knowledge of the
   * site's layout, so it still works after a redesign.
   */
  let current = '';
  function landed(before, name) {
    return TL.dom.attachmentCount() > before || TL.common.ourFileVisible(name || current);
  }

  /**
   * The page's file inputs, best guess first.
   *
   * Each site has several (photos only, camera, general files). Trying them
   * blindly and waiting seconds on each is where delay comes from, so the site's
   * own ranking goes first, the best gets the real wait and the rest a quick probe.
   */
  function rankedInputs() {
    return TL.dom.fileInputs().slice(0, 3);
  }

  async function viaFileInput(file, before) {
    const inputs = rankedInputs();
    for (let i = 0; i < inputs.length; i++) {
      try {
        const input = inputs[i];
        input.files = transferFor(file).files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        if (await grew(before, i === 0 ? 2500 : 400)) return 'file input';
      } catch (_) {
        /* some inputs refuse assignment; move on */
      }
    }
    return null;
  }

  async function viaDrop(file, before) {
    for (const zone of TL.dom.dropTargets().slice(0, 4)) {
      const dt = transferFor(file);
      const opts = { bubbles: true, cancelable: true, composed: true, dataTransfer: dt };
      try {
        zone.dispatchEvent(new DragEvent('dragenter', opts));
        zone.dispatchEvent(new DragEvent('dragover', opts));
        // A page that takes the file cancels the browser's own handling of the
        // drop. If it did, the file is on its way even if we can't see a tile,
        // so dropping it on the next target would only upload it again.
        const taken = !zone.dispatchEvent(new DragEvent('drop', opts));
        if (await grew(before, taken ? 2500 : 700)) return 'drop';
        if (taken) return UNCONFIRMED;
      } catch (_) {
        /* fall through */
      }
    }
    return null;
  }

  async function viaPaste(file, before) {
    const editor = TL.dom.composer();
    // Some handlers listen on the editor, others on the document, so try both.
    for (const target of [editor, document]) {
      if (!target) continue;
      try {
        if (target === editor) editor.focus();
        // Same as a drop: a cancelled paste means the page took the file.
        const taken = !target.dispatchEvent(
          new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: transferFor(file)
          })
        );
        if (await grew(before, taken ? 2500 : 700)) return 'paste';
        if (taken) return UNCONFIRMED;
      } catch (_) {
        /* fall through */
      }
    }
    return null;
  }

  /**
   * Last resort: open the composer's upload menu, which is what causes Gemini to
   * put a file input in the page, then hand the file to that input and close the
   * menu again. Only the menu is opened — no file dialog is triggered.
   */
  async function viaUploadMenu(file, before) {
    // Only Gemini needs this: its file input only exists once the menu is open.
    const menu = TL.site && TL.site.uploadMenu;
    if (!menu) return null;
    const known = new Set(document.querySelectorAll('input[type="file"]'));
    const opener = document.querySelector(menu);
    if (!opener) return null;
    try {
      opener.click();
      await sleep(500);
      const fresh = Array.from(document.querySelectorAll('input[type="file"]')).filter(
        (i) => !known.has(i)
      );
      for (const input of fresh) {
        try {
          input.files = transferFor(file).files;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          if (await grew(before, 1500)) return 'upload menu';
        } catch (_) {
          /* try the next one */
        }
      }
    } finally {
      // Put the interface back how we found it.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.body.click();
    }
    return null;
  }

  /**
   * Put the file in the composer.
   *
   * Every route is confirmed by watching the composer for a chip naming the
   * file, so a route that quietly does nothing falls through to the next one
   * instead of being reported as a success. `tried` is returned so a failure can
   * actually be diagnosed rather than guessed at.
   *
   * @returns {Promise<{ok: boolean, how?: string, tried?: string[]}>}
   */
  const ROUTES = { fileinput: viaFileInput, drop: viaDrop, paste: viaPaste, uploadmenu: viaUploadMenu };
  let preferred = null; // whichever worked last time, remembered per site
  // Gemini keeps the key it always had, so its learned route survives the update.
  const routeKey = () => (TL.site && TL.site.id !== 'gemini' ? 'attachRoute:' + TL.site.id : 'attachRoute');

  async function loadPreferred() {
    try {
      const got = await EXT.storage.local.get(routeKey());
      const name = got[routeKey()];
      if (name && ROUTES[name]) preferred = name;
    } catch (_) {
      /* nothing saved yet */
    }
  }

  function order() {
    const names = Object.keys(ROUTES);
    if (!preferred) return names;
    return [preferred, ...names.filter((n) => n !== preferred)];
  }

  // A route's way of saying "the page took the file, but I can't see it".
  const UNCONFIRMED = { unconfirmed: true };

  async function attach(file) {
    const log = TL.log;
    if (alreadyAttached(file.name)) {
      log.info('already in the composer, leaving it alone', file.name);
      return { ok: true, how: 'already there' };
    }

    const before = TL.dom.attachmentCount();
    const tried = [];
    current = file.name;
    log.start('attach');

    const succeeded = async (how, name) => {
      placed = { name: file.name, at: Date.now() };
      if (name && name !== preferred) {
        preferred = name;
        try {
          await EXT.storage.local.set({ [routeKey()]: name });
        } catch (_) {
          /* not important enough to fail over */
        }
      }
      log.done('attach', `attached via ${how}`, { file: file.name, tried });
      return { ok: true, how, tried, ms: log.since('attach') };
    };

    for (const name of order()) {
      // A slow upload may have landed after the previous route gave up. Check
      // before firing another, or the same file goes up twice and Gemini rejects
      // the duplicate.
      if (landed(before, file.name)) return succeeded('a moment later', tried[0]);

      const how = await ROUTES[name](file, before);
      tried.push(name);
      if (how === UNCONFIRMED) {
        // Give it a last moment to show, then stop: trying another route now
        // would only upload a second copy.
        if (await grew(before, 3000, file.name)) return succeeded(name, name);
        log.warn('the page took the file but no tile appeared; not trying again', { file: file.name, route: name });
        return { ok: false, unconfirmed: true, tried };
      }
      if (how) {
        tried.pop();
        return succeeded(how, name);
      }
    }

    // Everything has fired; give the uploads a final chance to land.
    if (await grew(before, 4000, file.name)) return succeeded('a moment later', tried[0]);
    log.warn('could not attach', { file: file.name, tried });
    return { ok: false, tried };
  }

  loadPreferred();

  /**
   * Is our file the one waiting in the composer right now? Only for display:
   * the counting never relies on it, since a file can still be taken off.
   */
  function waiting() {
    if (placed.name && TL.common.ourFileVisible(placed.name)) return true;
    return !!placed.name && Date.now() - placed.at < 20 * 60 * 1000 && TL.dom.attachmentCount() > 0;
  }

  /** Forget what we placed — used once the message has been sent. */
  function forgetPlaced() {
    placed = { name: '', at: 0 };
  }

  /* --------------------------------------------------- typing a prompt */

  const bare = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

  function boxText(box) {
    return box.tagName === 'TEXTAREA' || box.tagName === 'INPUT' ? box.value : box.innerText || box.textContent || '';
  }

  function caretToEnd(box) {
    const range = document.createRange();
    range.selectNodeContents(box);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  /**
   * Put text in the message box without sending it.
   *
   * Each site's editor is different (Gemini's Quill, ChatGPT's ProseMirror,
   * Claude's Tiptap), so this tries the gentlest way first and confirms it
   * worked before trying the next. Text already in the box is kept and the
   * prompt goes after it. Nothing is ever sent.
   *
   * @returns {Promise<{ok: boolean, how?: string, reason?: string}>}
   */
  async function insertText(text) {
    const box = TL.dom.composer();
    if (!box) return { ok: false, reason: 'no message box on this page' };
    const probe = bare(text).slice(0, 80);
    const landed = () => bare(boxText(box)).includes(probe);
    if (landed()) return { ok: true, how: 'already there' };
    const lead = boxText(box).trim() ? '\n\n' : '';
    const payload = lead + text;

    // A plain text field: set the value the way the page's framework will notice.
    if (box.tagName === 'TEXTAREA' || box.tagName === 'INPUT') {
      const proto = box.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      box.focus();
      setter.call(box, box.value + payload);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      return landed() ? { ok: true, how: 'typed' } : { ok: false, reason: 'the message box would not take the text' };
    }

    box.focus();
    caretToEnd(box);
    // Typing is the gentlest: the editor sees ordinary input. A long paste, by
    // contrast, gets turned into an attachment on some sites.
    try {
      document.execCommand('insertText', false, payload);
    } catch (_) {
      /* fall through */
    }
    await sleep(220);
    if (landed()) return { ok: true, how: 'typed' };

    caretToEnd(box);
    const dt = new DataTransfer();
    dt.setData('text/plain', payload);
    box.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    await sleep(260);
    if (landed()) return { ok: true, how: 'pasted' };

    box.dispatchEvent(
      new InputEvent('beforeinput', { inputType: 'insertFromPaste', data: payload, dataTransfer: dt, bubbles: true, cancelable: true })
    );
    await sleep(260);
    if (landed()) return { ok: true, how: 'inserted' };
    return { ok: false, reason: 'the message box would not take the text' };
  }

  function download(text, name, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  TL.attach = { attach, download, alreadyAttached, sleep, grew, forgetPlaced, rankedInputs, waiting, insertText };
})();
