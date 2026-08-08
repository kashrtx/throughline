/* Throughline — memory keeper for Gemini
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */
/* Throughline — reading the Gemini page
 *
 * Every Gemini-specific selector lives in SEL below. If Google reshuffles the
 * DOM, this is the only block you need to edit.
 */
(() => {
  const TL = (window.__throughline ||= {});

  const SEL = {
    // One per user+model exchange. Carries a stable id we use as the turn key.
    turn: '.conversation-container',
    userTurn: 'user-query',
    userBody: ['.query-text', 'user-query-content', '.user-query-bubble-with-background'],
    userFiles: ['[data-test-id="file-name"]', '.file-name', '.new-file-name'],
    userFileFallback: 'uploader-file-preview-container, uploader-file-preview',
    modelTurn: 'model-response',
    modelBody: [
      'message-content .markdown',
      'message-content .model-response-text',
      'message-content',
      '.model-response-text'
    ],
    // Removed before conversion: chrome, controls, citations, reasoning panels.
    modelNoise: [
      'model-thoughts', '.thoughts-content', '.thought-container',
      'message-actions', '.response-footer', '.actions-container-v2',
      'sources-carousel', 'sources-carousel-inline', 'sources-list', 'source-inline-chip',
      '.attribution', 'tts-control', 'tts-control-v2', 'mat-icon', 'button',
      '.code-block-decoration', '.buttons', 'sensitive-memories-banner',
      '.disclaimer', 'user-feedback', 'extension-card', 'follow-up-chips'
    ].join(','),
    scroller: ['#chat-history', 'infinite-scroller.chat-history', '.chat-history-scroll-container'],
    composerEditor: 'rich-textarea .ql-editor, rich-textarea [contenteditable="true"]',
    dropZones: [
      'input-container',
      '.xap-uploader-dropzone',
      'input-area-v2',
      '.text-input-field',
      'rich-textarea'
    ],
    // Chips shown once a file is attached to the composer.
    attachmentChips: [
      'uploader-file-preview-container',
      'uploader-file-preview',
      '.file-preview-container',
      '[data-test-id="file-preview"]'
    ],
    stopButton: 'button[aria-label*="Stop" i], .stop-icon, button[aria-label*="Cancel" i]'
  };

  const first = (root, list) => {
    for (const s of list) {
      const found = root.querySelector(s);
      if (found) return found;
    }
    return null;
  };

  function conversationId() {
    const parts = location.pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1] || '';
    if (!last || ['app', 'chat', 'gem', 'gems'].includes(last)) return null;
    if (!/^[0-9a-z_-]{6,}$/i.test(last)) return null;
    return last;
  }

  function chatTitle() {
    const raw = (document.title || '').trim();
    const cleaned = raw.replace(/^Gemini\s*[-–—]\s*/i, '').replace(/\s*[-–—]\s*Gemini$/i, '');
    if (cleaned && !/^gemini$/i.test(cleaned)) return cleaned;
    return 'Untitled chat';
  }

  function scroller() {
    return first(document, SEL.scroller);
  }

  function isStreaming() {
    if (document.querySelector(SEL.stopButton)) return true;
    const turns = document.querySelectorAll(SEL.turn);
    const last = turns[turns.length - 1];
    if (!last) return false;
    const model = last.querySelector(SEL.modelTurn);
    // A user turn with no reply yet means a response is on its way.
    return !model || !model.textContent.trim();
  }

  function readUser(userEl) {
    const body = first(userEl, SEL.userBody) || userEl;
    const clone = body.cloneNode(true);
    clone.querySelectorAll('button, mat-icon, .buttons').forEach((n) => n.remove());
    let out = TL.htmlToMarkdown(clone);

    const names = new Set();
    for (const s of SEL.userFiles) {
      userEl.querySelectorAll(s).forEach((n) => {
        const t = n.textContent.trim();
        if (t && t.length < 200) names.add(t);
      });
    }
    if (!names.size && userEl.querySelector(SEL.userFileFallback)) names.add('attachment');
    if (names.size) {
      const listed = [...names]
        .map((n) => (n.startsWith('throughline-') ? 'memory anchor' : n))
        .join(', ');
      out += (out ? '\n\n' : '') + `[attached: ${listed}]`;
    }
    return out.trim();
  }

  function readModel(modelEl) {
    const body = first(modelEl, SEL.modelBody) || modelEl;
    const clone = body.cloneNode(true);
    // Tag code fences with their language before we strip the decoration bar.
    clone.querySelectorAll('code-block').forEach((block) => {
      const label = block.querySelector('.code-block-decoration span, [data-test-id="code-block-language"]');
      const pre = block.querySelector('pre');
      if (label && pre) {
        const lang = label.textContent.trim().toLowerCase().replace(/\s+/g, '');
        if (lang && lang.length < 20) pre.dataset.tlLang = lang;
      }
    });
    clone.querySelectorAll(SEL.modelNoise).forEach((n) => n.remove());
    return TL.htmlToMarkdown(clone);
  }

  /**
   * Every exchange currently present in the page, in reading order.
   *
   * Converting a turn means cloning it and walking the tree, which is wasted
   * work on the hundreds of turns that haven't changed since the last look. So
   * each turn gets a cheap fingerprint from its text length; pass in the ones
   * you already hold and anything matching comes back marked `unchanged`.
   *
   * @param {Record<string, number>} known  turn id -> last known fingerprint
   */
  function readTurns(known) {
    const out = [];
    const seen = known || {};
    document.querySelectorAll(SEL.turn).forEach((turn) => {
      const id = turn.id || turn.getAttribute('id');
      if (!id) return;
      const userEl = turn.querySelector(SEL.userTurn);
      const modelEl = turn.querySelector(SEL.modelTurn);
      const fp =
        (userEl ? userEl.textContent.length : 0) * 8191 +
        (modelEl ? modelEl.textContent.length : 0);

      if (seen[id] === fp) {
        out.push({ id, fp, unchanged: true, user: '', model: '' });
        return;
      }
      out.push({
        id,
        fp,
        user: userEl ? readUser(userEl) : '',
        model: modelEl ? readModel(modelEl) : ''
      });
    });
    return out;
  }

  function dropTargets() {
    const found = [];
    for (const s of SEL.dropZones) {
      document.querySelectorAll(s).forEach((n) => found.push(n));
    }
    found.push(document.body);
    return found;
  }

  function composer() {
    return document.querySelector(SEL.composerEditor);
  }

  function attachedFileNames() {
    const names = new Set();
    for (const s of SEL.attachmentChips) {
      document.querySelectorAll(s).forEach((n) => {
        const t = n.textContent.trim();
        if (t) names.add(t);
      });
    }
    return [...names];
  }

  TL.dom = {
    SEL,
    conversationId,
    chatTitle,
    scroller,
    isStreaming,
    readTurns,
    dropTargets,
    composer,
    attachedFileNames
  };
})();
