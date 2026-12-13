/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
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


  const C = TL.common;
  function transferFor(file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    return dt;
  }

  let placed = null;
  let inFlight = null;
  const chips = () => TL.dom.pendingAttachments ? TL.dom.pendingAttachments() : [];
  const namesFile = (value, name) => {
    const label = String(value || '').toLowerCase();
    const stem = name.replace(/\.[a-z0-9]+$/i, '').toLowerCase();
    return label.includes(name.toLowerCase()) || label.includes(stem);
  };
  const namedInComposer = (name) => TL.dom.attachedFileNames().some((n) => namesFile(n, name)) || C.ourFileVisible(name);

  function sameScope(scope) {
    return location.pathname === scope.path && TL.dom.conversationId() === scope.chat &&
      scope.editor.isConnected && (scope.uploadMenuOpen || TL.dom.composer() === scope.editor);
  }

  function alreadyAttached(name) {
    if (namedInComposer(name)) return !chips().some((n) => uploading(n) || failed(n));
    return !!(placed && placed.name === name && sameScope(placed.scope) &&
      chips().some((tile) => !uploading(tile) && !failed(tile) && shortened([tile], name)));
  }

  // Require the random suffix even when a provider hides the middle of the name.
  function shortened(tiles, name) {
    const stem = name.toLowerCase().replace(/\.[a-z0-9]+$/, '');
    const marker = stem.match(/tl[a-f0-9]{8}$/)?.[0];
    if (!marker) return false;
    return C.chipNames(tiles).some((label) => {
      const match = label.toLowerCase().match(/^(throughl[a-z0-9-]*)\s*(?:…|\.{3})\s*([a-z0-9.-]+)$/);
      return match && match[2].includes(marker) && stem.startsWith(match[1]) &&
        (name.toLowerCase().endsWith(match[2]) || stem.endsWith(match[2]));
    });
  }

  const UNCONFIRMED = { unconfirmed: true };
  const CANCELLED = { cancelled: true };
  const DEFERRED = { deferred: true };
  const authorised = (ctx) => !ctx.check || ctx.check();
  const within = (tile, selector) => tile.matches(selector) || !!tile.querySelector(selector);
  const uploading = (tile) => within(tile, 'progress, [role=progressbar], [aria-busy="true"], [data-state="uploading"], [data-state="pending"], [data-upload-state="uploading"], [data-upload-state="pending"]');
  const failed = (tile) => within(tile, '[role=alert], [aria-invalid="true"], [data-state="error"], [data-state="failed"], [data-upload-state="error"], [data-upload-state="failed"]');

  function landed(ctx) {
    if (!sameScope(ctx.scope)) return false;
    const pending = chips();
    // A tile can appear as soon as upload begins. Do not claim completion
    // while it is still a spinner or already showing an error.
    if (pending.some((n) => failed(n) && (!ctx.before.has(n) || C.chipNames([n]).some((v) => namesFile(v, ctx.file.name))))) return false;
    if (pending.some(uploading)) return false;
    if (C.chipNames(pending).some((label) => namesFile(label, ctx.file.name)) ||
        C.ourFileVisible(ctx.file.name)) return true;
    const fresh = pending.filter((n) => !ctx.before.has(n) && !failed(n));
    if (fresh.length !== 1 || pending.length <= ctx.before.size) return false;
    // A matching truncated label is useful. A generic new tile could be a
    // different file the user added while we were waiting.
    return shortened(fresh, ctx.file.name);
  }

  async function waitFor(ctx, ms) {
    const until = Date.now() + ms;
    do {
      if (!sameScope(ctx.scope)) return CANCELLED;
      if (landed(ctx)) {
        // Let optimistic previews settle before a delayed progress/error state.
        await sleep(180);
        if (!sameScope(ctx.scope)) return CANCELLED;
        if (landed(ctx)) return true;
      }
      await sleep(100);
    } while (Date.now() < until);
    return false;
  }

  // Kept for callers inspecting attachment growth; internal routes use the
  // snapshot above so they can also stop on navigation.
  async function grew(before, ms, name) {
    const until = Date.now() + ms;
    do {
      if ((name && namedInComposer(name)) || TL.dom.attachmentCount() > before) return true;
      await sleep(100);
    } while (Date.now() < until);
    return false;
  }

  function rankedInputs() {
    return TL.dom.fileInputs().filter(C.takesText).slice(0, 3);
  }

  async function handToInput(input, ctx, how, afterDispatch) {
    if (!await authorised(ctx)) return DEFERRED;
    if (!sameScope(ctx.scope)) return CANCELLED;
    try {
      input.files = transferFor(ctx.file).files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (_) {
      return null;
    }
    if (afterDispatch) await afterDispatch();
    const result = await waitFor(ctx, 3500);
    if (result === CANCELLED) return CANCELLED;
    if (result) return how;
    // Once a pending tile exists, a slow upload must not be retried elsewhere.
    return UNCONFIRMED;
  }

  async function viaFileInput(ctx) {
    // One well-ranked general input. Trying every picker is how one anchor
    // becomes several uploads when processing is slow.
    const input = rankedInputs()[0];
    return input ? handToInput(input, ctx, 'file input') : null;
  }

  async function viaDrop(ctx) {
    for (const zone of [...new Set(TL.dom.dropTargets())].slice(0, 4)) {
      if (!await authorised(ctx)) return DEFERRED;
      if (!sameScope(ctx.scope)) return CANCELLED;
      try {
        const opts = { bubbles: true, cancelable: true, composed: true, dataTransfer: transferFor(ctx.file) };
        zone.dispatchEvent(new DragEvent('dragenter', opts));
        zone.dispatchEvent(new DragEvent('dragover', opts));
        const taken = !zone.dispatchEvent(new DragEvent('drop', opts));
        const result = await waitFor(ctx, taken ? 3500 : 700);
        if (result === CANCELLED) return CANCELLED;
        if (result) return 'drop';
        if (taken || chips().some((n) => !ctx.before.has(n))) return UNCONFIRMED;
      } catch (_) { /* another route may be supported */ }
    }
    return null;
  }

  async function viaPaste(ctx) {
    if (!await authorised(ctx)) return DEFERRED;
    if (!sameScope(ctx.scope)) return CANCELLED;
    // The event bubbles to document. Dispatching there a second time duplicates
    // a paste handled by a document listener.
    try {
      const editor = ctx.scope.editor;
      editor.focus({ preventScroll: true });
      const taken = !editor.dispatchEvent(new ClipboardEvent('paste', {
        bubbles: true, cancelable: true, composed: true, clipboardData: transferFor(ctx.file)
      }));
      const result = await waitFor(ctx, taken ? 3500 : 700);
      if (result === CANCELLED) return CANCELLED;
      if (result) return 'paste';
      if (taken || chips().some((n) => !ctx.before.has(n))) return UNCONFIRMED;
    } catch (_) { /* synthetic clipboard events may be unavailable */ }
    return null;
  }

  const OVERLAY = '.cdk-overlay-backdrop-showing, .cdk-overlay-pane mat-bottom-sheet-container, ' +
    '.cdk-overlay-pane [role="menu"], .cdk-overlay-pane [role="dialog"]';

  const SURFACE = OVERLAY + ', [role="menu"], [role="dialog"], dialog[open], [popover]:popover-open';
  const surfaces = () => Array.from(document.querySelectorAll(SURFACE)).filter(C.visible);

  async function closeMenus(ctx, existing) {
    // Only dismiss the overlay this attempt opened. Leave the user's existing
    // dialogs alone, and never close a menu after they have switched chats.
    for (let i = 0; i < 3 && sameScope(ctx.scope); i++) {
      const owned = surfaces().filter((n) => !existing.has(n));
      if (!owned.length) return;
      const backdrop = owned.find((n) => n.matches('.cdk-overlay-backdrop-showing'));
      if (backdrop) backdrop.click();
      else {
        const esc = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
        Object.defineProperty(esc, 'keyCode', { get: () => 27 });
        Object.defineProperty(esc, 'which', { get: () => 27 });
        owned[0].dispatchEvent(esc);
      }
      await sleep(100);
    }
  }

  async function viaUploadMenu(ctx) {
    const menu = TL.site && TL.site.uploadMenu;
    const region = TL.dom.composerRegion();
    if (!region) return null;
    const opener = (menu && C.firstVisible(region, [menu])) || TL.dom.uploadOpener?.();
    if (!opener || opener.disabled) return null;
    const existing = new Set(surfaces());
    if (existing.size) return null;
    const known = new Set(document.querySelectorAll('input[type="file"]'));
    try {
      if (!await authorised(ctx)) return DEFERRED;
      if (!sameScope(ctx.scope)) return CANCELLED;
      // CDK marks the background app aria-hidden while its sheet is open.
      // Keep this original connected editor as the owner until we dismiss it.
      ctx.scope.uploadMenuOpen = true;
      opener.click();
      // Retain the 4.2.3 sheet fix: wait for lazily created, text-capable inputs,
      // including those in Google's overlay container on narrow screens.
      for (let waited = 0; waited < 2000; waited += 100) {
        await sleep(100);
        if (!sameScope(ctx.scope)) return CANCELLED;
        if (landed(ctx)) return 'upload menu';
        const opened = surfaces().filter((n) => !existing.has(n));
        const linked = document.getElementById(opener.getAttribute('aria-controls') || '');
        const inputs = Array.from(document.querySelectorAll('input[type="file"]')).filter(C.takesText)
          .filter((n) => opened.some((surface) => surface.contains(n)) ||
            (linked && C.visible(linked) && linked.contains(n)) ||
            (!known.has(n) && region.contains(n)) ||
            // Gemini also mounts the picker next to its menu inside the CDK portal.
            (menu && n.closest('.cdk-overlay-container') &&
              (!known.has(n) || opened.some((surface) => surface.parentElement?.contains(n)))));
        if (inputs.length) return await handToInput(inputs[0], ctx, 'upload menu', () => closeMenus(ctx, existing));
      }
      return null;
    } finally {
      await closeMenus(ctx, existing);
      ctx.scope.uploadMenuOpen = false;
    }
  }

  const ROUTES = { fileinput: viaFileInput, drop: viaDrop, paste: viaPaste, uploadmenu: viaUploadMenu };
  let preferred = null;
  const routeKey = () => TL.site && TL.site.id !== 'gemini' ? 'attachRoute:' + TL.site.id : 'attachRoute';
  const preferredReady = (async () => {
    try {
      const got = await EXT.storage.local.get(routeKey());
      if (ROUTES[got[routeKey()]]) preferred = got[routeKey()];
    } catch (_) { /* no remembered route */ }
  })();

  function order() {
    const own = (TL.site && TL.site.attachOrder) || (TL.dom.uploadOpener?.() ? ['fileinput', 'uploadmenu'] : []);
    const names = [...new Set([...own, ...Object.keys(ROUTES)])].filter((n) => ROUTES[n]);
    // Gemini's swallowed drop/paste must not override its native upload sheet.
    if (!preferred || (own.includes('uploadmenu') && !own.includes(preferred))) return names;
    return [preferred, ...names.filter((n) => n !== preferred)];
  }

  async function runAttach(file, check) {
    const editor = TL.dom.composer();
    if (!editor) return { ok: false, reason: 'no message box on this page' };
    const scope = { editor, path: location.pathname, chat: TL.dom.conversationId() };
    await preferredReady;
    if (!sameScope(scope)) return { ok: false, cancelled: true, reason: 'chat changed' };
    if (alreadyAttached(file.name)) return { ok: true, how: 'already there' };
    if (namedInComposer(file.name)) return { ok: false, unconfirmed: true, tried: [], reason: 'existing upload is not ready' };
    const ctx = { file, scope, check, before: new Set(chips()) };
    const tried = [];
    const cancelled = () => ({ ok: false, cancelled: true, reason: 'chat changed', tried });
    TL.log.start('attach');
    const succeeded = async (how, route) => {
      placed = { name: file.name, scope };
      if (route && route !== preferred) {
        preferred = route;
        try { await EXT.storage.local.set({ [routeKey()]: route }); } catch (_) { /* optional */ }
      }
      if (!sameScope(scope)) return cancelled();
      TL.log.done('attach', `attached via ${how}`, { file: file.name, tried });
      return { ok: true, how, tried, ms: TL.log.since('attach') };
    };
    for (const route of order()) {
      if (!sameScope(scope)) return cancelled();
      if (landed(ctx)) return succeeded('a moment later', tried[tried.length - 1]);
      tried.push(route);
      let result;
      try { result = await ROUTES[route](ctx); }
      catch (err) {
        TL.log.warn('attachment route failed', { route, reason: String(err && err.message) });
        result = chips().some((n) => !ctx.before.has(n)) ? UNCONFIRMED : null;
      }
      if (result === CANCELLED || !sameScope(scope)) return cancelled();
      if (result === DEFERRED) return { ok: false, deferred: true, reason: 'chat tab lost focus', tried };
      if (result === UNCONFIRMED) {
        if (route === preferred) {
          preferred = null;
          try { await EXT.storage.local.remove(routeKey()); } catch (_) { /* optional */ }
        }
        const late = await waitFor(ctx, 4000);
        if (late === CANCELLED) return cancelled();
        if (late) return succeeded(route, route);
        return { ok: false, unconfirmed: true, tried };
      }
      if (result) return succeeded(result, route);
    }
    const late = await waitFor(ctx, 2000);
    if (late === CANCELLED) return cancelled();
    if (late) return succeeded('a moment later', tried[tried.length - 1]);
    return { ok: false, tried };
  }

  function attach(file, check) {
    if (inFlight) return inFlight.name === file.name ? inFlight.promise : Promise.resolve({ ok: false, reason: 'busy' });
    const promise = runAttach(file, check).finally(() => { inFlight = null; });
    inFlight = { name: file.name, promise };
    return promise;
  }

  function waiting() {
    const pending = chips();
    if (pending.some((n) => uploading(n) || failed(n))) return false;
    const names = C.chipNames(pending);
    if (placed && sameScope(placed.scope)) {
      return names.some((n) => namesFile(n, placed.name)) ||
        shortened(pending, placed.name) || C.ourFileVisible(placed.name);
    }
    return names.some((n) => /throughline-c\d+-[^\s…]+\.(txt|md)\b/i.test(n)) ||
      (!pending.length && C.ourFileVisible());
  }

  function forgetPlaced() {
    placed = null;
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
