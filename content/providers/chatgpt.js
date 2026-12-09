/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */

/* Provider: ChatGPT
 *
 * ChatGPT only keeps a handful of exchanges in the page at once and swaps the
 * rest out as you scroll, so the page can never be the record of a long chat.
 * The record comes from ChatGPT's own conversation endpoint, which returns every
 * message along the branch you are currently on. The page is read for what has
 * happened since, and to tell when a reply has finished.
 *
 * Two page layouts are understood: the current one (turns keyed with
 * data-turn-key, styled text in data attributes) and the older one
 * (data-message-author-role). All selectors are in SEL.
 */
(() => {
  const TL = (window.__throughline ||= {});
  const C = TL.common;

  const SEL = {
    // Current layout: one element per exchange, keyed by the user message's id.
    turn: '[data-turn-key]',
    userUnit: '[data-chatgpt-search-unit-key$=":user"]',
    userRoleLabel: '[data-conversation-role="user"]',
    userBody: ['[data-user-message-bubble] .whitespace-pre-wrap', '[data-user-message-bubble]', '.whitespace-pre-wrap'],
    assistantMsg: '[data-chatgpt-selection-message-id]',
    assistantBody: [
      '[data-markdown-text-style="assistant-message"]',
      '.markdown',
      '[class*="MarkdownRoot"]'
    ],
    turnState: '[data-talvt-turn-state]',
    // Older layout, still served to some accounts and apps.
    legacyMessage: '[data-message-author-role]',
    // File cards, in a message or in the composer.
    fileCard: '[class*="resource-card"], [class*="resource-row"], [data-testid*="attachment" i], [data-testid*="file-tile" i]',
    // Interface furniture inside a message body.
    noise: [
      'button', '.sr-only', '[data-markdown-copy="exclude"]', '[role="separator"]',
      '[class*="turn-action"]', 'saveai-chat-export-btn', 'template', 'svg'
    ].join(','),
    composer: [
      '#prompt-textarea',
      'form[data-chatgpt-composer] [contenteditable="true"]',
      '[contenteditable="true"][data-composer-markdown]',
      'form [contenteditable="true"].ProseMirror'
    ],
    composerRegion: ['form[data-chatgpt-composer]', 'form[data-type="unified-composer"]'],
    stop: 'button[data-testid="stop-button"], button[aria-label*="Stop" i]'
  };

  /* ------------------------------------------------------------ the address */

  /** /c/<id>, also inside a project or a custom GPT: /g/<gpt>/c/<id> */
  function conversationId(pathname) {
    const path = String(pathname === undefined ? location.pathname : pathname);
    const m = /\/c\/([0-9a-f]{8}-[0-9a-f-]{20,}|[0-9a-z_-]{16,})\/?$/i.exec(path);
    return m ? m[1] : null;
  }

  function chatTitle() {
    let t = (document.title || '').trim();
    t = t.replace(/^\s*ChatGPT\s*[-–—|:]\s*/i, '').replace(/\s*[-–—|]\s*ChatGPT\s*$/i, '').trim();
    if (t && !/^chatgpt$/i.test(t) && !/^new chat$/i.test(t)) return t;
    return 'Untitled chat';
  }

  /* ------------------------------------------------------------- the page */

  function stopVisible() {
    const region = composerRegion();
    const scope = region || document;
    return Array.from(scope.querySelectorAll(SEL.stop)).some(C.visible);
  }

  /** A turn whose own state says it is still being written. */
  function turnStreaming(turn) {
    const flag = turn.matches(SEL.turnState) ? turn : turn.querySelector(SEL.turnState);
    const state = flag ? flag.getAttribute('data-talvt-turn-state') || '' : '';
    return /(stream|pend|progress|generat|running|loading|thinking|working)/i.test(state);
  }

  function exchanges() {
    const turns = Array.from(document.querySelectorAll(SEL.turn));
    if (turns.length) {
      const stop = stopVisible();
      return turns.map((turn, i) => {
        let user = Array.from(turn.querySelectorAll(SEL.userUnit));
        if (!user.length) {
          // The unit key is the newest marker; the spoken role label is older and
          // sits directly before the user's content.
          const label = turn.querySelector(SEL.userRoleLabel);
          if (label && label.nextElementSibling) user = [label.nextElementSibling];
        }
        // Rollouts can add the turn wrapper before replacing the older
        // role-tagged message bodies. Keep reading those during the transition.
        if (!user.length) user = Array.from(turn.querySelectorAll('[data-message-author-role="user"]'));
        let model = Array.from(turn.querySelectorAll(SEL.assistantMsg));
        if (!model.length) model = Array.from(turn.querySelectorAll('[data-message-author-role="assistant"]'));
        // A message nested in another counts once.
        model = model.filter((el, _, all) => !all.some((o) => o !== el && o.contains(el)));
        const last = i === turns.length - 1;
        return {
          id: turn.getAttribute('data-turn-key'),
          user,
          model,
          streaming: turnStreaming(turn) || (last && stop)
        };
      });
    }
    // Older layout: a flat run of role-tagged messages.
    const messages = Array.from(document.querySelectorAll(SEL.legacyMessage))
      .filter((el) => /^(user|assistant)$/.test(el.getAttribute('data-message-author-role')))
      .map((el) => ({
        role: el.getAttribute('data-message-author-role'),
        id: el.getAttribute('data-message-id') || '',
        el
      }));
    const paired = C.pairMessages(messages);
    if (paired.length && stopVisible()) paired[paired.length - 1].streaming = true;
    return paired;
  }

  const FILE_NAME = /^[^\s\\/][^\\/]{0,200}\.[a-z][a-z0-9]{0,5}$/i;

  /**
   * Files attached to a sent message. ChatGPT has drawn these several ways, so
   * the name is taken from a card's title, from any label that reads like a
   * filename, and as a last resort from visible "throughlin…" text beside the
   * message bubble, which is enough to know a checkpoint went with it.
   */
  // A file picked from the ChatGPT library (with @ or from the menu) sits inline
  // in the message text as a link, not as a card beside it.
  const LIBRARY_LINK = '[data-prompt-link-href^="chatgpt-library-file:" i]';
  const LIBRARY_MD = /\[([^\]\n]+)\]\(chatgpt-library-file:[^)\s]*\)/gi;
  // Our own filenames, wherever ChatGPT keeps them in a message's details.
  const ANCHOR_IN_JSON = /throughline-c\d+-[^"\\\s]*?\.(?:txt|md)/gi;

  /** Close the gap left where an inline file was taken out of a sentence. */
  function closeGaps(text) {
    return String(text || '').replace(/(\S)[ \t]{2,}(?=\S)/g, '$1 ').replace(/[ \t]+$/gm, '');
  }

  function fileNamesIn(el) {
    const names = [];
    el.querySelectorAll(LIBRARY_LINK).forEach((n) => {
      const name = (n.getAttribute('data-prompt-link-label') || n.textContent || '').trim();
      if (name) names.push(name);
    });
    el.querySelectorAll(SEL.fileCard).forEach((card) => {
      const titled = card.matches('[title]') ? card : card.querySelector('[title]');
      const name = (titled && titled.getAttribute('title')) || '';
      if (name.trim()) names.push(name.trim());
    });
    const bubble = C.first(el, SEL.userBody);
    el.querySelectorAll('[title], [aria-label]').forEach((n) => {
      if (bubble && bubble.contains(n)) return;
      for (const attr of ['title', 'aria-label']) {
        const v = (n.getAttribute(attr) || '').trim();
        // Button labels describe an action on a file ("Open preview of x.md",
        // "Remove x.txt"); only a label that is the name itself counts.
        if (v && !/^(remove|open|preview|download|view|copy|delete|close|show|hide|expand)\b/i.test(v) && FILE_NAME.test(v)) names.push(v);
      }
    });
    if (!names.some((n) => C.ANCHOR_NAME.test(n))) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        if (bubble && bubble.contains(t)) continue;
        if (/throughlin/i.test(t.nodeValue)) {
          names.push('throughline-checkpoint');
          break;
        }
      }
    }
    // A longer label that merely contains a name already found is the same file.
    const unique = [...new Set(names)];
    return unique.filter((n) => !unique.some((o) => o !== n && n.includes(o)));
  }

  function readUser(unit) {
    const body = C.first(unit, SEL.userBody) || unit;
    const clone = body.cloneNode(true);
    // Library files are listed as attachments, not left in the words.
    clone.querySelectorAll(LIBRARY_LINK).forEach((n) => n.replaceWith(document.createTextNode(' ')));
    C.strip(clone, SEL.noise + ',' + SEL.fileCard);
    const text = closeGaps(C.stripSpokenLabel(TL.htmlToMarkdown(clone)));
    return C.withAttachments(text, fileNamesIn(unit));
  }

  function readModel(msg) {
    const body = C.first(msg, SEL.assistantBody) || msg;
    // Files the reply hands over can sit beside the text rather than inside it.
    const handed = body === msg ? [] : fileNamesIn(msg).filter((n) => !body.textContent.includes(n));
    const clone = body.cloneNode(true);
    // A file the reply hands over becomes a short note rather than its card text.
    clone.querySelectorAll(SEL.fileCard).forEach((card) => {
      const titled = card.matches('[title]') ? card : card.querySelector('[title]');
      const name = titled && titled.getAttribute('title');
      card.replaceWith(document.createTextNode(name ? `[file: ${name}]` : ''));
    });
    C.strip(clone, SEL.noise);
    const text = C.stripSpokenLabel(TL.htmlToMarkdown(clone));
    return handed.length ? text + '\n\n' + handed.map((n) => `[file: ${n}]`).join('\n') : text;
  }

  function readTurns(known) {
    return C.readExchanges(exchanges(), readUser, readModel, known);
  }

  function hasTurns() {
    return !!document.querySelector(SEL.turn + ',' + SEL.legacyMessage);
  }

  function isStreaming() {
    if (stopVisible()) return true;
    const turns = document.querySelectorAll(SEL.turn);
    const last = turns[turns.length - 1];
    return !!(last && turnStreaming(last));
  }

  function scroller() {
    const any = document.querySelector(SEL.turn + ',' + SEL.legacyMessage);
    return any ? C.scrollableAncestor(any) : null;
  }

  /* ---------------------------------------------------------- the composer */

  function composer() {
    return C.firstVisible(document, SEL.composer);
  }

  /**
   * The part of the page that holds both the text box and its file tiles.
   *
   * Older layouts wrap it all in a <form>. The current one has no form, and the
   * nearest layout box around the text is only the typing row; the tiles sit in
   * a sibling attachments area. So the region is whichever ancestor holds both,
   * and a candidate that doesn't contain the text box is never used.
   */
  function composerRegion() {
    const box = composer();
    if (!box) return null;
    for (const sel of SEL.composerRegion) {
      const form = box.closest(sel);
      if (form) return form;
    }
    const form = box.closest('form');
    if (form) return form;
    // The typing row can be a sibling of the attachments area. Do not stop at
    // data-composer-body before checking their shared layout container.
    for (let node = box.parentElement, i = 0; node && node !== document.body && i < 12; node = node.parentElement, i++) {
      if (node.querySelector('[data-composer-attachments]')) return node;
      if (node.matches('[data-composer-layout]')) return node;
    }
    return box.closest('[data-composer-layout], [data-composer-body]');
  }

  function dropTargets() {
    return [...new Set([composerRegion(), composer(), document.querySelector('main'), document.body].filter(Boolean))];
  }

  /** General file pickers, scoped to this composer when they have an owner. */
  function fileInputs() {
    const box = composer();
    if (!box) return [];
    const region = composerRegion();
    return Array.from(document.querySelectorAll('input[type="file"]'))
      .filter((input) => {
        if (!C.takesText(input)) return false;
        const owner = input.closest('form, fieldset, [data-composer-layout], [data-composer-body]');
        return !owner || owner.contains(box) || !!(region && region.contains(input));
      })
      .map((input) => {
        const accept = (input.getAttribute('accept') || '').toLowerCase();
        const label = (input.getAttribute('aria-label') || '').toLowerCase();
        let score = 0;
        if (/attach files|upload files|add files/.test(label)) score += 8;
        if (!accept) score += 4;
        if (region && region.contains(input)) score += 12;
        if (input.multiple) score += 1;
        return { input, score };
      })
      .sort((a, b) => b.score - a.score)
      .map((x) => x.input);
  }

  const CHIP = '[class*="group/composer-attachment"], [class*="resource-card"], [class*="resource-row"], [data-testid*="attachment" i], [data-testid*="file-tile" i]';

  function normaliseChip(n) {
    return (
      n.closest(CHIP) ||
      (n.matches('button') ? n.parentElement : n)
    );
  }

  function pendingAttachments() {
    return C.chipsIn(
      composerRegion(),
      composer(),
      [
        '[class*="group/composer-attachment"]',
        '[data-composer-attachments] [aria-label^="Remove" i]',
        '[class*="group/resource-card"]',
        '[class*="resource-card"]',
        '[data-testid*="attachment" i]',
        '[data-testid*="file-tile" i]'
      ],
      normaliseChip
    );
  }

  /* ----------------------------------------------------- the whole history */

  let token = { value: '', at: 0 };

  async function accessToken(force) {
    if (!force && token.value && Date.now() - token.at < 10 * 60 * 1000) return token.value;
    const res = await C.fetchWithTimeout('/api/auth/session', { credentials: 'include' }, 15000);
    if (!res.ok) throw new Error('session check failed: HTTP ' + res.status);
    const data = await C.readJson(res, null);
    if (!data || !data.accessToken) throw new Error('not signed in');
    token = { value: data.accessToken, at: Date.now() };
    return token.value;
  }

  async function fetchConversation(id) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const headers = { Accept: 'application/json', Authorization: 'Bearer ' + (await accessToken(attempt > 0)) };
      const device = C.readCookie('oai-did');
      if (device) headers['oai-device-id'] = device;
      const res = await C.fetchWithTimeout('/backend-api/conversation/' + encodeURIComponent(id), {
        method: 'GET',
        credentials: 'include',
        headers
      });
      // An expired token is the usual cause; fetch a fresh one once and retry.
      if ((res.status === 401 || res.status === 403) && attempt === 0) continue;
      if (!res.ok) throw new Error('conversation request failed: HTTP ' + res.status);
      return C.readJson(res, null);
    }
    throw new Error('conversation request was refused');
  }

  /**
   * The messages on the branch you are actually looking at.
   *
   * The response is a tree: every edit and regeneration is a sibling branch.
   * `current_node` is the tip of the visible one, so walking up from it gives the
   * conversation exactly as shown, with abandoned branches left out. That is what
   * stops an edited message counting as a new one.
   */
  function activePath(data) {
    const map = (data && data.mapping) || {};
    let tip = data && data.current_node && map[data.current_node] ? data.current_node : null;
    if (!tip) {
      let best = null;
      for (const [id, node] of Object.entries(map)) {
        if (node && (!node.children || !node.children.length)) {
          const t = (node.message && node.message.create_time) || 0;
          if (!best || t > best.t) best = { id, t };
        }
      }
      tip = best && best.id;
    }
    const path = [];
    const seen = new Set();
    while (tip && map[tip] && !seen.has(tip)) {
      seen.add(tip);
      if (map[tip].message) path.push(map[tip].message);
      tip = map[tip].parent;
    }
    return path.reverse();
  }

  /**
   * Citation markers and editor directives, which read as noise to a model.
   * Inline citations arrive wrapped in private-use characters.
   */
  function clean(text) {
    return C.tidyReply(C.unwrapLayout(text))
      .replace(/^:::writing\{[^\n]*\}[ \t]*$/gm, '')
      .replace(/^:::[ \t]*$/gm, '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function partsText(content) {
    const parts = Array.isArray(content && content.parts) ? content.parts : [];
    return parts
      .map((p) => {
        if (typeof p === 'string') return p;
        if (p && p.content_type === 'audio_transcription' && typeof p.text === 'string') return p.text;
        return '';
      })
      .filter((s) => s.trim())
      .join('\n\n');
  }

  /** Newer replies may only carry their text in a structured block's fallback. */
  function dilFallback(meta) {
    if (!meta || typeof meta !== 'object') return '';
    let best = null;
    for (const [k, v] of Object.entries(meta)) {
      const m = /^model_dil_v(\d+)$/.exec(k);
      if (m && v && typeof v.fallbackMarkdown === 'string' && (!best || +m[1] > best.v)) best = { v: +m[1], text: v.fallbackMarkdown };
    }
    return best ? best.text : '';
  }

  const READABLE = new Set(['text', 'multimodal_text']);

  /**
   * Turn the active path into exchanges: a user message, then every reply to it.
   *
   * Before a web search ChatGPT often sends a short note of what it is about to
   * do ("I'll check the earlier story details…"), as its own message, then calls
   * the tool, then writes the real reply. Those notes are not part of the story,
   * and a model reading them back may start writing them too. They are easy to
   * recognise by where they sit: text followed by a tool call in the same turn.
   * They are dropped whenever the turn also has a real reply.
   */
  function toTurns(messages) {
    const turns = [];
    let cur = null;
    const finish = () => {
      if (!cur || !cur.parts) return;
      const real = cur.parts.filter((p) => !p.beforeTool);
      cur.m = (real.length ? real : cur.parts).map((p) => p.text).join('\n\n');
      delete cur.parts;
    };
    for (const msg of messages) {
      if (!msg || !msg.author) continue;
      const meta = msg.metadata || {};
      if (meta.is_visually_hidden_from_conversation) continue;
      const role = msg.author.role;
      const type = msg.content && msg.content.content_type;

      if (role === 'user') {
        if (!READABLE.has(type)) continue; // custom instructions and other context blocks
        finish();
        const files = (Array.isArray(meta.attachments) ? meta.attachments : [])
          .map((a) => (a && (a.name || a.file_name)) || '')
          .filter(Boolean);
        // Library files arrive as inline links in the text.
        let said = partsText(msg.content);
        said = String(said || '').replace(LIBRARY_MD, (_, label) => {
          files.push(label.trim());
          return ' ';
        });
        // Wherever else ChatGPT records a file (library references and the
        // like), our own filename is enough to know a checkpoint went with it.
        // Only the message's details are searched, never the words typed.
        const details = JSON.stringify([meta, (msg.content.parts || []).filter((p) => p && typeof p === 'object')]);
        for (const name of details.match(ANCHOR_IN_JSON) || []) files.push(name);
        const unique = [...new Set(files)];
        cur = { id: msg.id, u: C.withAttachments(closeGaps(clean(said)), unique), m: '', files: unique, parts: [] };
        turns.push(cur);
        continue;
      }
      const toolStep = role === 'tool' || (role === 'assistant' && msg.recipient && msg.recipient !== 'all');
      if (toolStep) {
        // Whatever was said before this in the turn was a note about the tool call.
        if (cur && cur.parts) cur.parts.forEach((p) => (p.beforeTool = true));
        continue;
      }
      if (role !== 'assistant') continue; // system notes
      if (msg.channel === 'commentary' || msg.channel === 'analysis') continue; // notes, not the reply
      if (!READABLE.has(type)) continue; // reasoning, code runs, browsing displays
      const text = clean(partsText(msg.content) || dilFallback(meta));
      if (!text) continue;
      if (!cur) {
        cur = { id: msg.id, u: '', m: '', files: [], parts: [] };
        turns.push(cur);
      }
      cur.parts.push({ text, beforeTool: false });
    }
    finish();
    return turns;
  }

  /**
   * The whole conversation, oldest first.
   * @returns {Promise<{ok: boolean, turns?: Array, complete?: boolean, pages?: number, reason?: string}>}
   */
  async function fetchAll(conversationId) {
    if (!conversationId) return { ok: false, reason: 'no chat open' };
    try {
      const data = await fetchConversation(conversationId);
      const turns = toTurns(activePath(data));
      return { ok: true, turns, complete: true, pages: 1, title: (data && data.title) || '' };
    } catch (err) {
      return { ok: false, reason: (err && err.message) || 'history request failed' };
    }
  }

  (TL.providers ||= {}).chatgpt = {
    id: 'chatgpt',
    label: 'ChatGPT',
    hosts: ['chatgpt.com', 'chat.openai.com'],
    storageKey: (raw) => 'chatgpt:' + raw,
    pendingKey: 'chatgpt:_pending',
    uploadMenu: null,
    dom: {
      SEL,
      conversationId,
      chatTitle,
      scroller,
      isStreaming,
      hasTurns,
      readTurns,
      ANCHOR_LABEL: C.ANCHOR_LABEL,
      dropTargets,
      composer,
      composerRegion,
      fileInputs,
      pendingAttachments,
      attachmentCount: () => pendingAttachments().length,
      attachedFileNames: () => C.chipNames(pendingAttachments())
    },
    history: { fetchAll, activePath, toTurns, clean }
  };
})();
