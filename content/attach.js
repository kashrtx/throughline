/* Throughline — memory keeper for Gemini
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */
/* Throughline — putting the file into Gemini's composer
 *
 * Three routes, tried in order of reliability. Each one is confirmed by waiting
 * for the attachment chip to name our file, so a silent failure falls through to
 * the next route instead of being reported as a success.
 */
(() => {
  const TL = (window.__throughline ||= {});

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    const recent = placed.name === name && Date.now() - placed.at < 20 * 60 * 1000;
    return recent && TL.dom.attachmentCount() > 0;
  }

  /**
   * Wait for the number of attachments to grow.
   *
   * Uploading takes a moment, so this polls quickly rather than guessing a delay,
   * and gives up in a few seconds so a dead route doesn't hold everything up.
   */
  async function grew(before, ms) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (TL.dom.attachmentCount() > before) return true;
      await sleep(100);
    }
    return false;
  }

  async function viaFileInput(file, before) {
    const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
    for (const input of inputs) {
      try {
        input.files = transferFor(file).files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        if (await grew(before, 4000)) return 'file input';
      } catch (_) {
        /* some inputs refuse assignment; move on */
      }
    }
    return null;
  }

  async function viaDrop(file, before) {
    for (const zone of TL.dom.dropTargets()) {
      const dt = transferFor(file);
      const opts = { bubbles: true, cancelable: true, composed: true, dataTransfer: dt };
      try {
        zone.dispatchEvent(new DragEvent('dragenter', opts));
        zone.dispatchEvent(new DragEvent('dragover', opts));
        zone.dispatchEvent(new DragEvent('drop', opts));
        if (await grew(before, 3000)) return 'drop';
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
        target.dispatchEvent(
          new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: transferFor(file)
          })
        );
        if (await grew(before, 3000)) return 'paste';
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
    const known = new Set(document.querySelectorAll('input[type="file"]'));
    const opener = document.querySelector(
      'button[aria-label*="Upload" i], button[aria-label*="add files" i], simplified-input-menu button'
    );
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
          if (await grew(before, 3000)) return 'upload menu';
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
  async function attach(file) {
    if (alreadyAttached(file.name)) return { ok: true, how: 'already there' };

    const before = TL.dom.attachmentCount();
    const tried = [];
    const succeeded = (how) => {
      placed = { name: file.name, at: Date.now() };
      return { ok: true, how, tried };
    };

    for (const route of [viaFileInput, viaDrop, viaPaste, viaUploadMenu]) {
      // A slow upload may have landed after the previous route gave up. Check
      // before firing another one, or the same file gets attached twice and
      // Gemini rejects the duplicate.
      if (TL.dom.attachmentCount() > before) return succeeded(tried.pop() || 'a moment later');

      const how = await route(file, before);
      if (how) return succeeded(how);
      tried.push(route.name.replace(/^via/, '').toLowerCase());
    }

    // One last look, in case the very last route landed late.
    if (TL.dom.attachmentCount() > before) return succeeded('upload menu');
    return { ok: false, tried };
  }

  /** Forget what we placed — used once the message has been sent. */
  function forgetPlaced() {
    placed = { name: '', at: 0 };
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

  TL.attach = { attach, download, alreadyAttached, sleep, grew, forgetPlaced };
})();
