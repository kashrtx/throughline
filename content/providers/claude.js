/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */

/* Provider: Claude
 *
 * Claude draws one row per message and only keeps the rows near the screen in
 * the page, so as on ChatGPT the record comes from Claude's own conversation
 * endpoint, walked along the branch you are on. The page supplies what has
 * happened since, and the streaming flag on each reply.
 *
 * All selectors are in SEL.
 */
(() => {
  const TL = (window.__throughline ||= {});
  const C = TL.common;

  const ROOT = '00000000-0000-4000-8000-000000000000';

  const SEL = {
    message: '[data-testid="user-message"], [data-testid="assistant-message"]',
    legacyAssistant: '[data-is-streaming]',
    userContainer: '[data-cds="UserMessage"], [data-turn-key]',
    userFile: '[data-cds="MessageAttachmentsFile"], [data-testid="file-thumbnail"]',
    prose: '[data-cds="Prose"]',
    legacyProse: '.standard-markdown, .font-claude-message, .font-claude-response, .prose',
    // Tool runs, thinking summaries and action bars sit inside a reply.
    replyNoise: '[data-cds="TurnStatus"], [data-cds="MessageActions"], [data-testid="message-actions"]',
    noise: 'button, .sr-only, [data-testid="code-block-copy"], [data-find-omitted], template',
    composer: [
      '[data-testid="chat-input"]',
      'fieldset [contenteditable="true"].ProseMirror',
      'div[contenteditable="true"][role="textbox"]'
    ],
    composerRegion: ['fieldset[data-perf-region="composer"]', '[data-cds="ChatComposer"]'],
    stop: 'button[aria-label*="Stop" i], [data-testid="stop-button"]'
  };

  /* ------------------------------------------------------------ the address */

  function conversationId(pathname) {
    const path = String(pathname === undefined ? location.pathname : pathname);
    const m = /\/chat\/([0-9a-f]{8}-[0-9a-f-]{20,})\/?$/i.exec(path);
    return m ? m[1] : null;
  }

  function chatTitle() {
    let t = (document.title || '').trim();
    t = t.replace(/\s*[-–—|]\s*Claude\s*$/i, '').replace(/^\s*Claude\s*[-–—|:]\s*/i, '').trim();
    if (t && !/^claude$/i.test(t) && !/^new chat$/i.test(t)) return t;
    return 'Untitled chat';
  }

  /* ------------------------------------------------------------- the page */

  function messages() {
    let nodes = Array.from(document.querySelectorAll(SEL.message));
    if (!nodes.some((n) => n.getAttribute('data-testid') === 'assistant-message')) {
      // Older layout: replies are marked only by their streaming flag.
      nodes = Array.from(document.querySelectorAll('[data-testid="user-message"], ' + SEL.legacyAssistant));
    }
    return nodes.map((el) => {
      const isUser = el.getAttribute('data-testid') === 'user-message';
      const holder = isUser ? el.closest(SEL.userContainer) || el : el;
      const id =
        holder.getAttribute('data-turn-key') ||
        el.getAttribute('data-turn-key') ||
        (el.id || '').replace(/^.*?_(?=[0-9a-f]{8}-)/i, '');
      return {
        role: isUser ? 'user' : 'assistant',
        id,
        el: holder,
        streaming: !isUser && el.getAttribute('data-is-streaming') === 'true'
      };
    });
  }

  function exchanges() {
    return C.pairMessages(messages());
  }

  function readUser(holder) {
    const body = holder.matches('[data-testid="user-message"]')
      ? holder
      : holder.querySelector('[data-testid="user-message"]') || holder;
    const clone = body.cloneNode(true);
    C.strip(clone, SEL.noise + ',' + SEL.userFile);
    const text = C.stripSpokenLabel(TL.htmlToMarkdown(clone));
    const names = [];
    holder.querySelectorAll(SEL.userFile).forEach((f) => {
      const label = f.querySelector('.sr-only, bdi');
      const name = ((label && label.textContent) || '').trim();
      if (name) names.push(name);
    });
    return C.withAttachments(text, names);
  }

  function readModel(reply) {
    let blocks = Array.from(reply.querySelectorAll(SEL.prose)).filter((p) => !p.closest(SEL.replyNoise));
    if (!blocks.length) blocks = Array.from(reply.querySelectorAll(SEL.legacyProse)).slice(0, 1);
    if (!blocks.length) blocks = [reply];
    // Prose blocks can nest inside one another; each is read once.
    blocks = blocks.filter((b, _, all) => !all.some((o) => o !== b && o.contains(b)));
    return blocks
      .map((b) => {
        const clone = b.cloneNode(true);
        C.strip(clone, SEL.replyNoise + ',' + SEL.noise);
        return C.stripSpokenLabel(TL.htmlToMarkdown(clone));
      })
      .filter(Boolean)
      .join('\n\n');
  }

  function readTurns(known) {
    return C.readExchanges(exchanges(), readUser, readModel, known);
  }

  function isStreaming() {
    if (Array.from(document.querySelectorAll('[data-is-streaming="true"]')).some(C.visible)) return true;
    const region = composerRegion();
    return !!(region && Array.from(region.querySelectorAll(SEL.stop)).some(C.visible));
  }

  function scroller() {
    const any = document.querySelector(SEL.message);
    return any ? C.scrollableAncestor(any) : null;
  }

  /* ---------------------------------------------------------- the composer */

  function composer() {
    return C.firstVisible(document, SEL.composer);
  }

  function composerRegion() {
    const box = composer();
    if (!box) return null;
    for (const selector of SEL.composerRegion) {
      const direct = box.closest(selector);
      if (direct) return direct;
    }
    return box.closest('fieldset, form');
  }

  function dropTargets() {
    return [...new Set([composerRegion(), composer(), document.querySelector('main'), document.body].filter(Boolean))];
  }

  function fileInputs() {
    const box = composer();
    if (!box) return [];
    const region = composerRegion();
    return Array.from(document.querySelectorAll('input[type="file"]'))
      .filter((input) => {
        if (!C.takesText(input)) return false;
        const owner = input.closest('form, fieldset, [data-cds="ChatComposer"]');
        return !owner || owner.contains(box) || !!(region && region.contains(input));
      })
      .map((input) => {
        const accept = (input.getAttribute('accept') || '').toLowerCase();
        let score = 0;
        if (input.matches('[data-testid="file-upload"]')) score += 10;
        if (!accept) score += 3;
        if (region && region.contains(input)) score += 12;
        if (input.multiple) score += 1;
        return { input, score };
      })
      .sort((a, b) => b.score - a.score)
      .map((x) => x.input);
  }

  function normaliseChip(n) {
    return (
      n.closest('[data-testid="file-thumbnail"], [data-cds="MessageAttachmentsFile"], [data-testid*="attachment" i]') ||
      (n.matches('button') ? n.parentElement : n)
    );
  }

  function pendingAttachments() {
    return C.chipsIn(
      composerRegion(),
      composer(),
      [
        '[data-testid="file-thumbnail"]',
        '[data-cds="MessageAttachmentsFile"]',
        '[data-cds*="AttachmentFile"]',
        '[data-cds*="FileTile"]',
        '[data-testid*="attachment" i]'
      ],
      normaliseChip
    );
  }

  /* ----------------------------------------------------- the whole history */

  let org = '';

  async function organisation() {
    const fromCookie = C.readCookie('lastActiveOrg');
    if (fromCookie) return (org = fromCookie);
    if (org) return org;
    const res = await C.fetchWithTimeout('/api/organizations', { credentials: 'include', headers: { Accept: 'application/json' } }, 15000);
    if (!res.ok) throw new Error('organisation lookup failed: HTTP ' + res.status);
    const list = await C.readJson(res, []);
    const pick =
      (Array.isArray(list) && (list.find((o) => Array.isArray(o.capabilities) && o.capabilities.includes('chat')) || list[0])) || null;
    if (!pick || !pick.uuid) throw new Error('not signed in');
    return (org = pick.uuid);
  }

  async function fetchConversation(id) {
    const orgId = await organisation();
    const url =
      `/api/organizations/${encodeURIComponent(orgId)}/chat_conversations/${encodeURIComponent(id)}` +
      '?tree=True&rendering_mode=messages&render_all_tools=true';
    const res = await C.fetchWithTimeout(url, { method: 'GET', credentials: 'include', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('conversation request failed: HTTP ' + res.status);
    return C.readJson(res, null);
  }

  /**
   * The messages on the branch you are looking at.
   *
   * Every edit or retry is a sibling in a tree. `current_leaf_message_uuid` is
   * the tip of the visible branch, so walking up its parents gives the chat as
   * shown and leaves abandoned attempts out.
   */
  function activePath(data) {
    const all = (data && data.chat_messages) || [];
    const byId = new Map(all.map((m) => [m.uuid, m]));
    let tip = data && byId.has(data.current_leaf_message_uuid) ? data.current_leaf_message_uuid : null;
    if (!tip) {
      const parents = new Set(all.map((m) => m.parent_message_uuid).filter(Boolean));
      let best = null;
      for (const m of all) {
        if (parents.has(m.uuid)) continue;
        const t = Date.parse(m.updated_at || m.created_at || '') || 0;
        if (!best || t > best.t) best = { id: m.uuid, t };
      }
      tip = best && best.id;
    }
    const path = [];
    const seen = new Set();
    while (tip && tip !== ROOT && byId.has(tip) && !seen.has(tip)) {
      seen.add(tip);
      path.push(byId.get(tip));
      tip = byId.get(tip).parent_message_uuid;
    }
    if (!path.length) return all.slice().sort((a, b) => (a.index || 0) - (b.index || 0));
    return path.reverse();
  }

  function blocksText(msg) {
    const blocks = Array.isArray(msg.content) ? msg.content : [];
    const text = blocks
      .filter((b) => b && b.type === 'text' && typeof b.text === 'string' && b.text.trim())
      .map((b) => b.text)
      .join('\n\n');
    return text || (typeof msg.text === 'string' ? msg.text : '');
  }

  /**
   * Long pastes are turned into attachments by Claude, but they are part of what
   * you wrote, so their text is kept. Real files are named only, and our own
   * checkpoint files are never inlined, since that would nest the log in itself.
   */
  function humanText(msg) {
    let text = blocksText(msg).trim();
    const names = [];
    for (const a of Array.isArray(msg.attachments) ? msg.attachments : []) {
      const name = String((a && a.file_name) || '').trim();
      const pasted = !name || /^paste/i.test(name);
      if (pasted && a.extracted_content && !C.ANCHOR_NAME.test(name)) {
        text = (text ? text + '\n\n' : '') + String(a.extracted_content).trim();
      } else if (name) {
        names.push(name);
      }
    }
    for (const list of [msg.files, msg.files_v2]) {
      for (const f of Array.isArray(list) ? list : []) {
        const name = String((f && (f.file_name || f.name)) || '').trim();
        if (name) names.push(name);
      }
    }
    return { text, names: [...new Set(names)] };
  }

  function toTurns(messages) {
    const turns = [];
    let cur = null;
    for (const msg of messages) {
      if (!msg || msg.truncated) continue;
      if (msg.sender === 'human') {
        const { text, names } = humanText(msg);
        cur = { id: msg.uuid, u: C.withAttachments(text, names), m: '', files: names };
        turns.push(cur);
        continue;
      }
      const text = blocksText(msg).trim();
      if (!text) continue;
      if (!cur) {
        cur = { id: msg.uuid, u: '', m: '', files: [] };
        turns.push(cur);
      }
      cur.m = cur.m ? cur.m + '\n\n' + text : text;
    }
    return turns;
  }

  async function fetchAll(conversationId) {
    if (!conversationId) return { ok: false, reason: 'no chat open' };
    try {
      const data = await fetchConversation(conversationId);
      return { ok: true, turns: toTurns(activePath(data)), complete: true, pages: 1, title: (data && data.name) || '' };
    } catch (err) {
      return { ok: false, reason: (err && err.message) || 'history request failed' };
    }
  }

  (TL.providers ||= {}).claude = {
    id: 'claude',
    label: 'Claude',
    hosts: ['claude.ai'],
    storageKey: (raw) => 'claude:' + raw,
    pendingKey: 'claude:_pending',
    uploadMenu: null,
    dom: {
      SEL,
      conversationId,
      chatTitle,
      scroller,
      isStreaming,
      hasTurns: () => !!document.querySelector(SEL.message),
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
    history: { fetchAll, activePath, toTurns }
  };
})();
