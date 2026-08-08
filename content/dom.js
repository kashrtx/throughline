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
    // Confirmed against the live page: the visible label is truncated and drops
    // the extension, while the button's aria-label carries the full filename.
    userFiles: [
      '[data-test-id="filename-label"]', '.filename-label',
      '[data-test-id="file-name"]', '.file-name', '.new-file-name'
    ],
    userFileNameAttr: '.new-file-preview-file[aria-label], [data-test-id="uploaded-file"] button[aria-label]',
    userFileFallback:
      'user-query-file-preview, .new-file-preview-container, [data-test-id="uploaded-file"], ' +
      'uploader-file-preview-container, uploader-file-preview',
    modelTurn: 'model-response',
    // Screen-reader-only labels ("You said", "Gemini said") live in the markup
    // and are invisible on screen, so they leak into naive text extraction.
    hiddenText: [
      '.cdk-visually-hidden', '.visually-hidden', '.sr-only', '.screen-reader-only',
      '.screen-reader-user-query-label', '.screen-reader-model-response-label',
      '.model-response-label-announcer',
      '.a11y-only', '[class*="visually-hidden"]', '.cdk-live-announcer-element'
    ].join(','),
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
    // What a file looks like once it is sitting in the composer. Note that an
    // empty .file-preview-container is present on every turn, so only chips with
    // actual text count.
    attachmentChips: [
      '[data-test-id="filename-label"]',
      '.filename-label',
      '[data-test-id="uploaded-file"]',
      '.new-file-preview-container',
      'user-query-file-preview',
      'uploader-file-preview-container',
      'uploader-file-preview',
      '.file-preview-container',
      '[data-test-id="file-preview"]'
    ],
    stopButton: 'button[aria-label*="Stop" i], .stop-icon, button[aria-label*="Cancel" i]'
  };

  // How an anchor attachment is written into the log. Both the page reader and
  // the history reader use it, and the spacing check looks for it.
  const ANCHOR_LABEL = 'memory anchor';

  /**
   * A cheap hash that samples across the whole turn.
   *
   * Hashing only the tail wasn't enough: a reply's last characters are footer
   * chrome, so an edit inside the prose changed nothing we looked at. This reads
   * about 120 characters spread over the text plus the very end, where a
   * streaming reply grows.
   */
  function textHash(t) {
    if (!t) return 0;
    const n = t.length;
    let h = n;
    const step = Math.max(1, Math.floor(n / 96));
    for (let i = 0; i < n; i += step) h = (h * 31 + t.charCodeAt(i)) | 0;
    for (let i = Math.max(0, n - 24); i < n; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
    return h;
  }

  const first = (root, list) => {
    for (const s of list) {
      const found = root.querySelector(s);
      if (found) return found;
    }
    return null;
  };

  /** @param {string} [pathname] defaults to the current URL; passed in for tests */
  function conversationId(pathname) {
    const parts = String(pathname === undefined ? location.pathname : pathname)
      .split('/')
      .filter(Boolean);
    const last = parts[parts.length - 1] || '';
    if (!last || ['app', 'chat', 'gem', 'gems', 'library', 'search'].includes(last)) return null;
    // /gem/<gemId> is a Gem's landing page, not a conversation. A real chat
    // inside a Gem is /gem/<gemId>/<chatId>, so a lone id after /gem is not one.
    if (parts[0] === 'gem' && parts.length < 3) return null;
    if (!/^[0-9a-z_-]{6,}$/i.test(last)) return null;
    return last;
  }

  /**
   * The chat's name, without the browser tab furniture.
   *
   * Gemini appends its own product name, and it varies: "- Google Gemini",
   * "- Gemini", "| Gemini". Left in, it ends up in the file header and in the
   * anchor's filename.
   */
  function chatTitle() {
    let t = (document.title || '').trim();
    t = t.replace(/^\s*(?:Google\s+)?Gemini\s*[-–—|:]\s*/i, '');
    t = t.replace(/\s*[-–—|]\s*(?:Google\s+)?Gemini\s*$/i, '');
    t = t.replace(/\s*[-–—|]\s*Google\s*$/i, '');
    t = t.trim();
    if (t && !/^(?:google\s*)?gemini$/i.test(t)) return t;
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
    if (!model || !model.textContent.trim()) return true;
    // Gemini marks a finished reply's footer "complete"; mid-stream it doesn't.
    // This is a far more dependable signal than hunting for a stop button.
    const footer = model.querySelector('.response-footer');
    if (footer && !footer.classList.contains('complete')) return true;
    return false;
  }

  /** Drop interface furniture and anything only a screen reader should hear. */
  function scrub(clone) {
    clone.querySelectorAll(SEL.hiddenText).forEach((n) => n.remove());
    return clone;
  }

  /**
   * Gemini labels each turn for screen readers, and those labels sit in the
   * markup as real text. Belt and braces: remove the elements, then shave off
   * any label that still made it to the front of the string.
   */
  function stripSpokenLabel(text) {
    return text
      .replace(/^\s*(?:you\s+said|you\s+asked|your\s+message|prompt)\s*[:.]?\s*\n+/i, '')
      .replace(/^\s*(?:gemini\s+said|gemini\s+response|model\s+response)\s*[:.]?\s*\n+/i, '')
      .trim();
  }

  function readUser(userEl) {
    const body = first(userEl, SEL.userBody) || userEl;
    const clone = scrub(body.cloneNode(true));
    clone.querySelectorAll('button, mat-icon, .buttons').forEach((n) => n.remove());
    let out = stripSpokenLabel(TL.htmlToMarkdown(clone));

    const names = new Set();
    userEl.querySelectorAll(SEL.userFileNameAttr).forEach((n) => {
      const label = (n.getAttribute('aria-label') || '').trim();
      if (label && label.length < 200) names.add(label);
    });
    if (!names.size) {
      for (const s of SEL.userFiles) {
        userEl.querySelectorAll(s).forEach((n) => {
          const t = n.textContent.trim();
          if (t && t.length < 200 && !/^(TXT|PDF|DOC|DOCX|CSV|MD|PNG|JPG)$/i.test(t)) names.add(t);
        });
      }
    }
    if (!names.size && userEl.querySelector(SEL.userFileFallback)) names.add('attachment');
    if (names.size) {
      const listed = [...names]
        .map((n) => (/throughline-/i.test(n) ? ANCHOR_LABEL : n))
        .join(', ');
      out += (out ? '\n\n' : '') + `[attached: ${listed}]`;
    }
    return out.trim();
  }

  function readModel(modelEl) {
    const body = first(modelEl, SEL.modelBody) || modelEl;
    const clone = scrub(body.cloneNode(true));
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
    return stripSpokenLabel(TL.htmlToMarkdown(clone));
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
      // Read each subtree's text once. Every `.textContent` call re-serialises the
      // whole subtree, so asking for it twice per element doubled the cost of the
      // hot path for nothing.
      const userText = userEl ? userEl.textContent : '';
      const modelText = modelEl ? modelEl.textContent : '';
      // Length alone misses an edit that keeps the same length, so mix in a hash.
      const fp =
        userText.length + ':' + modelText.length + ':' +
        textHash(modelText) + ':' + textHash(userText);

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

  /** The composer area, where a pending attachment shows up. */
  function composerRegion() {
    return (
      document.querySelector('input-container') ||
      document.querySelector('input-area-v2') ||
      document.querySelector('.input-area-container') ||
      null
    );
  }

  function insideHistory(el) {
    const history = scroller();
    return !!(history && history.contains(el));
  }

  /**
   * Files attached to the message you are about to send.
   *
   * Deliberately scoped to the composer. Past messages in the conversation also
   * render file chips, and counting those made the extension believe an anchor
   * was already attached when it wasn't — so it would report success and attach
   * nothing. Chips in the transcript are history, not a pending attachment.
   */
  /**
   * The distinct attachment chips waiting in the composer.
   *
   * Counting them is the only dependable signal. The composer shortens long
   * filenames in the middle — "throughlin...-exchanges" — so the displayed text
   * doesn't even contain the word "throughline", and matching on the name told us
   * nothing had attached when it had. A change in the number of chips can't lie.
   */
  function pendingAttachments() {
    const found = new Set();
    for (const sel of SEL.attachmentChips) {
      document.querySelectorAll(sel).forEach((n) => {
        // A chip inside the transcript records a message already sent; only the
        // composer holds files that are still waiting to go.
        if (insideHistory(n)) return;
        if (!n.textContent.trim()) return; // an empty container sits on every turn
        // Several selectors match parts of the same chip, so normalise to the
        // outermost wrapper first.
        const chip =
          n.closest('user-query-file-preview, uploader-file-preview') ||
          n.closest('.new-file-preview-container, [data-test-id="uploaded-file"]') ||
          n;
        found.add(chip);
      });
    }
    // Then drop anything nested inside another match, so one file is one chip.
    const nodes = [...found];
    return nodes.filter((n) => !nodes.some((other) => other !== n && other.contains(n)));
  }

  function attachmentCount() {
    return pendingAttachments().length;
  }

  /** Names where we can get them: aria-label is full, visible text is truncated. */
  function attachedFileNames() {
    const names = new Set();
    for (const chip of pendingAttachments()) {
      const labelled = chip.matches('[aria-label]')
        ? chip
        : chip.querySelector('[aria-label]');
      const label = labelled && (labelled.getAttribute('aria-label') || '').trim();
      if (label && label.length < 300) names.add(label);
      const text = chip.textContent.trim();
      if (text) names.add(text);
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
    stripSpokenLabel,
    ANCHOR_LABEL,
    dropTargets,
    composer,
    composerRegion,
    pendingAttachments,
    attachmentCount,
    attachedFileNames
  };
})();
