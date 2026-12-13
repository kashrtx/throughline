/* Throughline — semantic layout recovery for the active conversation.
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */
(() => {
  const TL = (window.__throughline ||= {});
  const C = TL.common;
  const EDITOR = '[contenteditable="true"], [contenteditable="plaintext-only"], textarea';
  const CONTROL = 'button, [role="button"]';
  const SHELL = 'nav, aside, header, [role="navigation"], [role="menu"], [role="dialog"], [inert], [hidden], [aria-hidden="true"]';
  const ROLE = '[data-message-author-role], [data-message-role], [data-author-role], [aria-label]';
  const LOG = '[role="log"], [aria-label*="conversation" i], [aria-label*="chat history" i], main, [role="main"]';
  const UPLOAD = /\b(?:upload|attach|add)\b.{0,24}\b(?:files?|attachments?|photos?)\b|\battachments\b/i;
  const SEND = /^(?:send(?: (?:message|prompt))?|submit(?: prompt)?)\b/i;
  const STOP = /^(?:stop (?:generating|response|responding|generation|streaming)|cancel generation)$/i;
  const filename = /throughline-c\d+-[^\s"'<>]*?\.(?:txt|md)\b/i;
  const label = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();
  const controls = (root) => Array.from(root.querySelectorAll(CONTROL));

  function role(el) {
    const explicit = el.getAttribute('data-message-author-role') || el.getAttribute('data-message-role') || el.getAttribute('data-author-role');
    const value = (explicit || label(el)).trim().toLowerCase().replace(/[:.]$/, '');
    if (/^(?:user(?: message| prompt)?|you(?: said| asked)?|your message|human)$/.test(value)) return 'user';
    if (/^(?:(?:assistant|model)(?: message| response| reply)?|(?:gemini|chatgpt|claude|assistant) (?:said|responded|response|reply))$/.test(value)) return 'assistant';
    return null;
  }

  function messageNodes(root, composer) {
    const nodes = [];
    for (const node of root.querySelectorAll(ROLE)) {
      if (!role(node) || node.matches(EDITOR + ', ' + CONTROL) || node.closest(SHELL) ||
          (composer && (composer.contains(node) || node.contains(composer)))) continue;
      // Ignore role markers inside a message body, such as quoted HTML.
      // querySelectorAll is in document order, so only the latest accepted
      // message can contain this one, even in a very long transcript.
      if (!nodes.at(-1)?.contains(node)) nodes.push(node);
    }
    return nodes;
  }

  function body(el) {
    const clone = el.cloneNode(true);
    C.strip(clone, '[data-filename], [data-file-name], ' + CONTROL + ', svg, [hidden], [aria-hidden="true"], .sr-only, [role="toolbar"], [role="status"], [role="progressbar"]');
    const text = C.stripSpokenLabel(TL.htmlToMarkdown(clone));
    if (role(el) !== 'user') return text;
    const files = [];
    for (const n of [el, ...el.querySelectorAll('[title], [aria-label], [download], [data-filename], [data-file-name]')]) {
      const match = (n.getAttribute('download') || n.getAttribute('data-filename') || n.getAttribute('data-file-name') || label(n)).match(filename);
      if (match) files.push(match[0]);
    }
    return C.withAttachments(text, files);
  }

  function findRegion(editor) {
    if (!editor) return null;
    const fallback = editor.closest('form');
    for (let n = editor.parentElement, depth = 0; n && depth < 6; n = n.parentElement, depth++) {
      if (n.matches('main, [role="main"], body, [role="log"]') || n.querySelector('[role="log"]')) break;
      if (controls(n).some((b) => !editor.contains(b) && (SEND.test(label(b)) || UPLOAD.test(label(b))))) return n;
    }
    return fallback;
  }

  function usable(editor) {
    return editor && C.visible(editor) && !editor.matches(':disabled, [readonly], [aria-readonly="true"], [aria-disabled="true"], [contenteditable="false"]') &&
      !editor.closest('[role="search"], [role="log"], nav, [role="navigation"]');
  }

  function discoverEditor() {
    let best = null;
    let high = 0;
    let tied = false;
    for (const editor of document.querySelectorAll(EDITOR)) {
      if (!usable(editor) || editor.closest(SHELL)) continue;
      const region = findRegion(editor);
      if (!region) continue;
      const evidence = controls(region).filter((b) => !editor.contains(b) && C.visible(b));
      const send = evidence.some((b) => SEND.test(label(b)));
      const upload = evidence.some((b) => UPLOAD.test(label(b)));
      const prompt = /\b(?:message|prompt|ask|reply|chat)\b/i.test(label(editor) + ' ' +
        (editor.getAttribute('placeholder') || editor.getAttribute('data-placeholder') || ''));
      // A message editor needs independent evidence outside the editor.
      if (!send && !(prompt && upload)) continue;
      const score = (send ? 4 : 0) + (prompt ? 3 : 0) + (upload ? 2 : 0) + (region.matches('form') ? 1 : 0);
      if (score > high) { high = score; best = { editor, region }; tied = false; }
      else if (score === high) tied = true;
    }
    return tied ? null : best;
  }

  function attachControls(region) {
    return controls(region).filter((el) => {
      if (!C.visible(el) || el.matches(':disabled, [aria-disabled="true"]') || !UPLOAD.test(label(el))) return false;
      // A trigger opens a menu or sheet. Direct file buttons can open a native picker.
      return /^(menu|dialog|true)$/.test(el.getAttribute('aria-haspopup') || '') ||
        el.hasAttribute('aria-expanded') || el.hasAttribute('aria-controls');
    });
  }

  function adapt(native) {
    let layout = null;
    let path = '';
    let nextProbe = 0;
    let transcript = null;
    let nextTranscriptProbe = 0;
    let epoch = 0;
    let recovering = false;
    const invalidate = () => {
      layout = transcript = null;
      nextProbe = nextTranscriptProbe = 0;
      epoch++;
    };
    const refresh = () => {
      if (path !== location.pathname) {
        path = location.pathname;
        invalidate();
      }
    };

    function surface() {
      refresh();
      if (layout && layout.region.isConnected && layout.region.contains(layout.editor) && usable(layout.editor)) return layout;
      if (layout) { layout = null; nextProbe = 0; epoch++; }
      if (Date.now() < nextProbe) return null;
      nextProbe = Date.now() + 2000;
      const editor = native.composer();
      const region = editor && (native.composerRegion() || findRegion(editor));
      layout = usable(editor) && region && region.contains(editor) ? { editor, region } : discoverEditor();
      return layout;
    }

    function semanticMessages() {
      refresh();
      const region = surface()?.region;
      if (transcript?.isConnected) {
        const nodes = messageNodes(transcript, region);
        if (nodes.length) return nodes;
        transcript = null;
      }
      if (Date.now() < nextTranscriptProbe) return [];
      nextTranscriptProbe = Date.now() + 5000;
      // Look through the rendered conversation once. Cache a common ancestor so
      // subsequent reads stay inside the transcript even when messages mount or unmount.
      const roots = Array.from(document.querySelectorAll(LOG)).filter((n) => !n.closest(SHELL));
      const candidates = roots.filter((n) => !roots.some((parent) => parent !== n && parent.contains(n)));
      const groups = candidates.map((root) => ({ root, nodes: messageNodes(root, region) }))
        .filter(({ nodes }) => nodes.some((n) => role(n) === 'user') && nodes.some((n) => role(n) === 'assistant'));
      if (groups.length !== 1) return [];
      const { root, nodes } = groups[0];
      transcript = nodes[0].parentElement;
      while (transcript !== root && nodes.some((n) => !transcript.contains(n))) transcript = transcript.parentElement;
      return nodes;
    }

    const composer = () => surface()?.editor || null;
    const composerRegion = () => surface()?.region || null;
    function isStreaming() {
      const region = composerRegion();
      return native.isStreaming() || !!(region && controls(region).some((n) => STOP.test(label(n)) && C.visible(n)));
    }
    function readTurns(known) {
      const primary = native.readTurns(known);
      recovering = !primary.some((t) => t.unchanged || t.user || t.model);
      if (!recovering) return primary;
      const repeats = new Map();
      const messages = semanticMessages().map((el) => {
        const value = el.textContent.trim();
        const stem = role(el) + ':' + value.length + ':' + C.textHash(value);
        const count = (repeats.get(stem) || 0) + 1;
        repeats.set(stem, count);
        const stable = el.getAttribute('data-message-id') || el.id;
        return { el, role: role(el), id: 'adaptive:' + (stable || stem + ':' + count) };
      });
      const exchanges = C.pairMessages(messages);
      for (const ex of exchanges) {
        ex.streaming ||= ex.model.some((n) => n.closest('[aria-busy="true"], [data-state="streaming"]'));
      }
      if (exchanges.length && isStreaming()) exchanges[exchanges.length - 1].streaming = true;
      // Parse fallback messages even if their text fingerprint matches, since
      // an attachment label may be added without changing visible text.
      return C.readExchanges(exchanges, body, body);
    }

    function pendingAttachments() {
      const region = composerRegion();
      if (!region) return [];
      const editor = composer();
      const nativeChips = (native.pendingAttachments?.() || []).filter((n) => region.contains(n));
      const semantic = C.chipsIn(region, editor, ['[data-filename]', '[data-file-name]', '[data-upload-state]']);
      const all = [...new Set([...nativeChips, ...semantic])];
      return all.filter((n) => !all.some((parent) => parent !== n && parent.contains(n)));
    }

    return {
      ...native,
      composer, composerRegion, isStreaming, readTurns, pendingAttachments,
      hasTurns: () => native.hasTurns() || !!semanticMessages().length,
      needsHistory: () => recovering && !transcript,
      cachedEditor: () => layout?.editor,
      scroller: () => native.scroller() || (transcript && C.scrollableAncestor(transcript)),
      fileInputs() {
        const region = composerRegion();
        if (!region) return [];
        const local = Array.from(region.querySelectorAll('input[type="file"]')).filter(C.takesText);
        const preferred = native.composer() === composer()
          ? native.fileInputs().filter((n) => !n.closest(SHELL)) : [];
        return [...new Set([...local, ...preferred])];
      },
      dropTargets: () => [...new Set([composerRegion(), composer(), ...native.dropTargets()].filter(Boolean))],
      attachmentCount: () => pendingAttachments().length,
      attachedFileNames: () => C.chipNames(pendingAttachments()),
      uploadOpener: () => {
        const region = composerRegion();
        const candidates = region ? attachControls(region) : [];
        return candidates.length === 1 ? candidates[0] : null;
      },
      layoutEpoch: () => epoch,
      invalidateLayout: invalidate
    };
  }

  // If a provider changes its markup mid-chat, recover the IDs of unique
  // matching exchanges before merging. Duplicate prompts can't identify edits.
  function alignTurns(incoming, record) {
    const adaptive = (id) => id.startsWith('adaptive:');
    if (!incoming.some((t) => adaptive(t.id)) && !record.order.some(adaptive)) return incoming;
    const key = (u, m) => u?.trim() && m?.trim() ? JSON.stringify([u.trim(), m.trim()]) : '';
    const byText = new Map();
    const claimed = new Set(incoming.map((t) => t.id));
    for (const id of record.order) {
      const turn = record.turns[id];
      const signature = turn && key(turn.u, turn.m);
      if (signature) byText.set(signature, byText.has(signature) ? null : id);
    }
    const counts = new Map();
    for (const t of incoming) {
      const signature = key(t.user, t.model);
      if (signature) counts.set(signature, (counts.get(signature) || 0) + 1);
    }
    return incoming.map((turn) => {
      if (record.turns[turn.id]) return turn;
      const signature = key(turn.user, turn.model);
      const id = byText.get(signature);
      return id && counts.get(signature) === 1 && !claimed.has(id) && (adaptive(id) || adaptive(turn.id))
        ? { ...turn, id }
        : turn;
    });
  }

  TL.layout = { adapt, alignTurns };
})();
