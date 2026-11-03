/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */

/* Provider: Gemini — fetching the conversation from Gemini's own history endpoint.
 *
 * Reading the page can only ever show what the page has loaded, which is why a
 * chat you joined late starts halfway through. Gemini's web app fills its own
 * scrollback by calling an internal endpoint (`hNvQHb`) with a cursor, so we ask
 * the same endpoint the same question and page back to the very first message.
 *
 * Two bonuses over scraping: the server hands back Markdown already, and there
 * is no hidden interface text to strip out.
 *
 * This talks to an internal, undocumented Google endpoint. It can change
 * without warning, so every step is defensive and any failure falls back to
 * reading the page instead of breaking.
 */
(() => {
  const TL = (window.__throughline ||= {});

  const RPC = 'hNvQHb';
  const FRAME = 'wrb.fr';
  const PAGE_SIZE = 100;
  const MAX_PAGES = 80; // 8000 exchanges is far past any real chat

  /** Safe nested lookup: at(x, [3,0,1]) === x?.[3]?.[0]?.[1] */
  function at(source, path, fallback = null) {
    let node = source;
    for (const step of path) {
      if (node == null || typeof node !== 'object') return fallback;
      node = node[step];
    }
    return node === undefined ? fallback : node;
  }

  /**
   * The page's bootstrap values, which the request has to carry.
   *
   * These live on `window.WIZ_global_data`, which a content script can't reach —
   * so read them out of the inline script markup instead, which it can.
   */
  /** What the page bridge copied from Gemini's own requests, if it has run. */
  function bridge() {
    try {
      const raw = document.documentElement.getAttribute('data-throughline-gemini');
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function tokens() {
    // The bridge reads WIZ_global_data directly, which is the most reliable source.
    const fromPage = bridge();
    const t = fromPage && fromPage.tokens;
    if (t && t.sid && t.bl && t.at) return { sid: t.sid, bl: t.bl, at: t.at, base: t.base || '/_/BardChatUi' };
    const html = document.documentElement.innerHTML;
    const pick = (key) => {
      const m = new RegExp('"' + key + '":"((?:[^"\\\\]|\\\\.)*)"').exec(html);
      if (!m) return '';
      try {
        return JSON.parse('"' + m[1] + '"');
      } catch (_) {
        return m[1];
      }
    };
    return {
      sid: pick('FdrFJe'),
      bl: pick('cfb2h'),
      at: pick('SNlM0e'),
      base: pick('Im6cmf') || '/_/BardChatUi'
    };
  }

  function usable(t) {
    return !!(t && t.sid && t.bl && t.at);
  }

  /** Strip the anti-JSON prefix and pull out the JSON frames. */
  function frames(text) {
    const body = text.replace(/^\)\]\}'\s*\n/, '');
    const out = [];
    for (const line of body.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || /^\d+$/.test(trimmed) || trimmed[0] !== '[') continue;
      try {
        out.push(JSON.parse(trimmed));
      } catch (_) {
        /* chunk boundaries can split a frame; skip it */
      }
    }
    return out;
  }

  /** Attachment file names on a user message. */
  function attachments(item) {
    const list = at(item, [2, 0, 4, 0, 3], []);
    if (!Array.isArray(list)) return [];
    return list
      .map((entry) => String(at(entry, [2], '') || '').trim())
      .filter(Boolean);
  }

  function toTurn(item) {
    if (!Array.isArray(item) || !item.length) return null;
    const renderId = String(at(item, [0, 1], '') || '');
    const askId = String(at(item, [2, 4], '') || '');
    const answerId = String(at(item, [3, 3], '') || '');
    if (!renderId && !askId && !answerId) return null;

    const user = String(at(item, [2, 0, 0], '') || '').trim();
    const lines = at(item, [3, 0, 0, 1], []);
    const model = Array.isArray(lines)
      ? lines.filter((l) => typeof l === 'string').join('\n').trim()
      : '';

    const files = attachments(item);
    const turn = { id: askId || renderId || answerId, u: user, m: model, files };
    // Note our own file plainly so the log reads well and the spacing check
    // can find it without depending on the exact filename.
    if (files.length) turn.u = TL.common.withAttachments(turn.u, files);
    return turn;
  }

  /**
   * Find the frame for our RPC.
   *
   * A response carries several frames — ours plus bookkeeping like `["di",34]`
   * and `["af.httprm",...]` — and the order isn't guaranteed, so hunt for the
   * one tagged with our RPC rather than trusting a position.
   */
  function findFrame(node, depth = 0) {
    if (!Array.isArray(node) || depth > 6) return null;
    if (node[0] === FRAME && node[1] === RPC && typeof node[2] === 'string') return node;
    for (const child of node) {
      const found = findFrame(child, depth + 1);
      if (found) return found;
    }
    return null;
  }

  /**
   * Gemini's way of saying no: our RPC's frame with no payload and a status code
   * where the payload would be, e.g. ["wrb.fr","hNvQHb",null,null,null,[3],"generic"].
   */
  function refusal(text) {
    const find = (node, depth = 0) => {
      if (!Array.isArray(node) || depth > 6) return null;
      if (node[0] === FRAME && node[1] === RPC && node[2] == null) {
        const code = node.find((x, i) => i > 2 && Array.isArray(x) && typeof x[0] === 'number');
        return { code: code ? code[0] : null };
      }
      for (const child of node) {
        const hit = find(child, depth + 1);
        if (hit) return hit;
      }
      return null;
    };
    for (const frame of frames(text)) {
      const hit = find(frame);
      if (hit) return hit;
    }
    return null;
  }

  function readPayload(text) {
    for (const frame of frames(text)) {
      const head = findFrame(frame);
      if (!head) continue;
      let payload;
      try {
        payload = JSON.parse(head[2]);
      } catch (_) {
        continue;
      }
      const items = at(payload, [0], []);
      const cursor = at(payload, [1], '') || '';
      if (!Array.isArray(items)) continue;
      // The endpoint answers newest first; we want reading order.
      const turns = items.map(toTurn).filter(Boolean).reverse();
      return { turns, cursor: typeof cursor === 'string' ? cursor : '' };
    }
    return null;
  }

  function chatKey(conversationId) {
    return /^c_/.test(conversationId) ? conversationId : 'c_' + conversationId;
  }

  async function fetchPage(conversationId, cursor, tok) {
    const url = new URL('https://gemini.google.com' + tok.base + '/data/batchexecute');
    url.searchParams.set('rpcids', RPC);
    url.searchParams.set('source-path', location.pathname);
    url.searchParams.set('bl', tok.bl);
    url.searchParams.set('f.sid', tok.sid);
    url.searchParams.set('hl', 'en');
    // Follow on from the page's own request numbers, as its own requests do.
    const seen = bridge();
    const last = seen && parseInt(seen.reqId, 10);
    url.searchParams.set('_reqid', String(Number.isFinite(last) ? last + 100000 : Math.floor(Math.random() * 900000) + 100000));
    url.searchParams.set('rt', 'c');

    const inner = JSON.stringify([chatKey(conversationId), PAGE_SIZE, cursor || null, 1, [0], [4], null, 1]);
    const form = new URLSearchParams();
    form.append('f.req', JSON.stringify([[[RPC, inner, null, 'generic']]]));
    form.append('at', tok.at);

    // A request that never settles would leave the fetch flagged as in-flight for
    // the rest of the session, so give every page a hard ceiling.
    const abort = new AbortController();
    const bell = setTimeout(() => abort.abort(), 15000);
    let res;
    try {
      res = await fetch(url.toString(), {
        method: 'POST',
        credentials: 'include',
        headers: {
          ...((seen && seen.headers) || {}),
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'x-same-domain': '1'
        },
        body: form.toString(),
        signal: abort.signal
      });
    } catch (err) {
      throw new Error(abort.signal.aborted ? 'history request timed out' : (err && err.message) || 'network error');
    } finally {
      clearTimeout(bell);
    }
    if (!res.ok) throw new Error('history request failed: HTTP ' + res.status);
    const text = await res.text();
    const parsed = readPayload(text);
    if (parsed) return parsed;
    const no = refusal(text);
    const err = new Error(
      no
        ? `Gemini declined the history request (code ${no.code == null ? 'unknown' : no.code})` +
          (seen && Object.keys(seen.headers || {}).length ? '' : ', page headers not captured yet')
        : 'history response was not in the expected shape'
    );
    err.refused = !!no;
    throw err;
  }

  /**
   * The whole conversation, oldest first.
   *
   * @returns {Promise<{ok: boolean, turns?: Array, complete?: boolean, reason?: string}>}
   */
  async function fetchAll(conversationId, onProgress) {
    if (!conversationId) return { ok: false, reason: 'no chat open' };
    const tok = tokens();
    if (!usable(tok)) return { ok: false, reason: 'page details unavailable' };

    let cursor = '';
    let collected = [];
    let pages = 0;

    // Gemini loads the chat itself just after the page opens, and that request
    // is where the headers come from. If we were refused before seeing it, give
    // the page a moment and ask once more.
    const pageWithRetry = async () => {
      try {
        return await fetchPage(conversationId, cursor, tok);
      } catch (err) {
        if (!err.refused) throw err;
        const before = JSON.stringify((bridge() || {}).headers || {});
        for (let i = 0; i < 12; i++) {
          await new Promise((r) => setTimeout(r, 500));
          if (JSON.stringify((bridge() || {}).headers || {}) !== before) break;
        }
        return fetchPage(conversationId, cursor, tok);
      }
    };

    try {
      while (pages < MAX_PAGES) {
        const page = await pageWithRetry();
        pages++;
        // Each request returns an older slice, so it goes in front.
        collected = page.turns.concat(collected);
        onProgress && onProgress(collected.length);
        if (!page.cursor || page.cursor === cursor || !page.turns.length) {
          return { ok: true, turns: collected, complete: true, pages };
        }
        cursor = page.cursor;
      }
      // Ran out of pages before running out of conversation.
      return { ok: true, turns: collected, complete: false, pages };
    } catch (err) {
      return {
        ok: false,
        reason: (err && err.message) || 'history request failed',
        turns: collected.length ? collected : undefined
      };
    }
  }

  const api = { fetchAll, readPayload, refusal, bridge, tokens, usable, at, toTurn, frames, chatKey, findFrame };
  if (TL.providers && TL.providers.gemini) TL.providers.gemini.history = api;
})();
