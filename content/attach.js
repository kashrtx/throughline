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

  function shortName(name) {
    // Chips often truncate, so match on a distinctive leading slice.
    return name.slice(0, 18);
  }

  function alreadyAttached(name) {
    const needle = shortName(name);
    return TL.dom.attachedFileNames().some((n) => n.includes(needle) || n.includes(TL.anchor.PREFIX));
  }

  async function confirm(name, ms) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (alreadyAttached(name)) return true;
      await sleep(150);
    }
    return false;
  }

  async function viaFileInput(file) {
    const inputs = Array.from(document.querySelectorAll('input[type="file"]'));
    for (const input of inputs) {
      try {
        input.files = transferFor(file).files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        if (await confirm(file.name, 2500)) return 'file input';
      } catch (_) {
        /* some inputs refuse assignment; move on */
      }
    }
    return null;
  }

  async function viaDrop(file) {
    for (const zone of TL.dom.dropTargets()) {
      const dt = transferFor(file);
      const opts = { bubbles: true, cancelable: true, composed: true, dataTransfer: dt };
      try {
        zone.dispatchEvent(new DragEvent('dragenter', opts));
        zone.dispatchEvent(new DragEvent('dragover', opts));
        zone.dispatchEvent(new DragEvent('drop', opts));
        if (await confirm(file.name, 2500)) return 'drop';
      } catch (_) {
        /* fall through */
      }
    }
    return null;
  }

  async function viaPaste(file) {
    const editor = TL.dom.composer();
    if (!editor) return null;
    try {
      editor.focus();
      editor.dispatchEvent(
        new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: transferFor(file)
        })
      );
      if (await confirm(file.name, 3000)) return 'paste';
    } catch (_) {
      /* fall through */
    }
    return null;
  }

  /** @returns {Promise<{ok: boolean, how?: string}>} */
  async function attach(file) {
    if (alreadyAttached(file.name)) return { ok: true, how: 'already there' };
    for (const route of [viaFileInput, viaDrop, viaPaste]) {
      const how = await route(file);
      if (how) return { ok: true, how };
    }
    return { ok: false };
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

  TL.attach = { attach, download, alreadyAttached, sleep };
})();
