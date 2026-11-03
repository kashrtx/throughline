/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */

/* What every provider shares.
 *
 * Each site has its own markup, but the questions asked of it are the same:
 * which messages are on screen, which one is still streaming, what is sitting in
 * the composer. The answers that do not depend on the site live here, so each
 * provider file only has to say where things are.
 */
(() => {
  const TL = (window.__throughline ||= {});

  // How an anchor attachment is written into the log. Every reader uses it, and
  // the spacing check looks for it.
  const ANCHOR_LABEL = 'memory anchor';
  const ANCHOR_NAME = /throughline-/i;

  /**
   * A cheap hash that samples across the whole text.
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

  /** Remove every match of a selector from a cloned subtree. */
  function strip(clone, selector) {
    if (selector) clone.querySelectorAll(selector).forEach((n) => n.remove());
    return clone;
  }

  /**
   * Screen-reader labels ("You said", "ChatGPT said", "Claude responded") sit
   * in the markup as real text. Belt and braces: the elements are removed, then
   * any label that still made it to the front of the string is shaved off.
   */
  function stripSpokenLabel(text) {
    return String(text || '')
      .replace(/^\s*(?:you\s+said|you\s+asked|your\s+message|prompt)\s*[:.]?\s*\n+/i, '')
      .replace(/^\s*(?:gemini|chatgpt|claude|model)\s+(?:said|responded|response)\s*[:.]?\s*\n+/i, '')
      .trim();
  }

  /** "[attached: a.txt, memory anchor]" for the end of a user turn. */
  function attachedLine(names) {
    const list = [...new Set((names || []).map((n) => String(n || '').trim()).filter(Boolean))];
    if (!list.length) return '';
    const shown = list.map((n) => (ANCHOR_NAME.test(n) ? ANCHOR_LABEL : n));
    return `[attached: ${[...new Set(shown)].join(', ')}]`;
  }

  function withAttachments(text, names) {
    const line = attachedLine(names);
    if (!line) return String(text || '').trim();
    return ((text || '').trim() ? text.trim() + '\n\n' : '') + line;
  }

  /**
   * Read a run of exchanges into the shape the store expects.
   *
   * Converting a message means cloning it and walking the tree, which is wasted
   * work on the hundreds that haven't changed since the last look. Each exchange
   * gets a fingerprint; pass in the ones already held and anything matching
   * comes back marked `unchanged`.
   *
   * A reply that is still streaming is returned blank, so a half-written answer
   * is never recorded or counted. It is read properly once it has finished.
   *
   * @param {Array<{id:string, user:Element[], model:Element[], streaming?:boolean}>} exchanges
   * @param {(el: Element) => string} readUser
   * @param {(el: Element) => string} readModel
   * @param {Record<string, string>} known  exchange id -> last known fingerprint
   */
  function readExchanges(exchanges, readUser, readModel, known) {
    const seen = known || {};
    const out = [];
    for (const ex of exchanges) {
      if (!ex || !ex.id) continue;
      // Each subtree's text is read once: every `.textContent` call re-serialises
      // the whole subtree, so asking twice per element doubled the hot path.
      const userText = ex.user.map((e) => e.textContent || '').join('\n');
      const modelText = ex.streaming ? '' : ex.model.map((e) => e.textContent || '').join('\n');
      // Length alone misses an edit that keeps the same length, so mix in a hash.
      const fp = ex.streaming
        ? 'streaming'
        : userText.length + ':' + modelText.length + ':' + textHash(modelText) + ':' + textHash(userText);

      if (!ex.streaming && seen[ex.id] === fp) {
        out.push({ id: ex.id, fp, unchanged: true, user: '', model: '' });
        continue;
      }
      out.push({
        id: ex.id,
        fp: ex.streaming ? undefined : fp,
        streaming: !!ex.streaming,
        user: ex.user.map(readUser).filter(Boolean).join('\n\n'),
        model: ex.streaming ? '' : ex.model.map(readModel).filter(Boolean).join('\n\n')
      });
    }
    return out;
  }

  /**
   * Pair a flat run of messages into exchanges.
   *
   * A user message opens an exchange and everything the assistant says after it
   * belongs to that exchange, however many separate bubbles it took. A reply
   * with nothing before it (a custom bot's greeting) gets an exchange of its own.
   */
  function pairMessages(messages) {
    const out = [];
    let cur = null;
    for (const m of messages) {
      if (m.role === 'user') {
        cur = { id: m.id, user: [m.el], model: [], streaming: false };
        out.push(cur);
      } else {
        if (!cur) {
          cur = { id: m.id, user: [], model: [], streaming: false };
          out.push(cur);
        }
        cur.model.push(m.el);
        if (m.streaming) cur.streaming = true;
      }
    }
    return out;
  }

  /** The nearest ancestor that actually scrolls, for the page-crawling fallback. */
  function scrollableAncestor(el) {
    let node = el && el.parentElement;
    while (node && node !== document.body) {
      const style = getComputedStyle(node);
      if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 20) return node;
      node = node.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  // A name with a real extension: "notes.txt", "scene 4.md". Version numbers like
// "Opus 5.5" are not filenames, so the extension has to start with a letter.
  const FILE_LIKE = /^[^\s\\/][^\\/]{0,200}\.[a-z][a-z0-9]{0,5}$/i;
  // Pickers and menus in the composer (model, style, tools) are never files.
  const NOT_A_CHIP = '[aria-haspopup], [role="menu"], [role="listbox"], [role="combobox"], [data-testid*="model" i]';

  /**
   * Distinct attachment chips waiting in the composer.
   *
   * Counting chips is the dependable signal. Composers shorten long filenames in
   * the middle ("throughlin...-exchanges"), so matching on the visible name says
   * nothing; a change in how many there are cannot lie.
   *
   * Deliberately scoped to the composer, and never inside the text editor itself,
   * so a filename typed into a message, or a file chip in the transcript, is not
   * mistaken for a pending attachment.
   *
   * @param {Element|null} region   the composer
   * @param {Element|null} editor   the text box, excluded
   * @param {string[]} selectors    provider-specific chip selectors
   * @param {(n: Element) => Element} [normalise]  map a match to its chip
   */
  function chipsIn(region, editor, selectors, normalise) {
    if (!region) return [];
    const inEditor = (n) => !!(editor && (editor === n || editor.contains(n)));
    const found = new Set();
    for (const sel of selectors) {
      region.querySelectorAll(sel).forEach((n) => {
        if (inEditor(n)) return;
        const chip = normalise ? normalise(n) : n;
        if (chip && !inEditor(chip)) found.add(chip);
      });
    }
    // Fallback for markup we have not seen yet: anything in the composer whose
    // label reads like a filename. Interface controls never do.
    if (!found.size) {
      region.querySelectorAll('[title], [aria-label], span, div').forEach((n) => {
        if (inEditor(n) || n.children.length > 2 || n.closest(NOT_A_CHIP)) return;
        const label = (n.getAttribute('title') || '').trim() || (n.children.length ? '' : (n.textContent || '').trim());
        if (!label || !FILE_LIKE.test(label)) return;
        const chip = (normalise && normalise(n)) || n;
        if (!inEditor(chip)) found.add(chip);
      });
    }
    // One file is one chip: drop anything nested inside another match.
    const nodes = [...found];
    return nodes.filter((n) => !nodes.some((other) => other !== n && other.contains(n)));
  }

  /** Full names where we can get them: title and aria-label are rarely shortened. */
  function chipNames(chips) {
    const names = new Set();
    for (const chip of chips) {
      for (const attr of ['title', 'aria-label']) {
        const holder = chip.matches(`[${attr}]`) ? chip : chip.querySelector(`[${attr}]`);
        const v = holder && (holder.getAttribute(attr) || '').trim();
        if (v && v.length < 300) names.add(v);
      }
      const text = (chip.textContent || '').trim();
      if (text && text.length < 300) names.add(text);
    }
    return [...names];
  }

  function readCookie(name) {
    try {
      const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name.replace(/[-.]/g, '\\$&') + '=([^;]+)'));
      return m ? decodeURIComponent(m[1]) : '';
    } catch (_) {
      return '';
    }
  }

  /** fetch with a hard ceiling, so a request that never settles can't wedge us. */
  async function fetchWithTimeout(url, options = {}, ms = 20000) {
    const abort = new AbortController();
    const bell = setTimeout(() => abort.abort(), ms);
    try {
      return await fetch(url, { ...options, signal: abort.signal });
    } catch (err) {
      throw new Error(abort.signal.aborted ? 'request timed out' : (err && err.message) || 'network error');
    } finally {
      clearTimeout(bell);
    }
  }

  TL.common = {
    ANCHOR_LABEL,
    ANCHOR_NAME,
    textHash,
    first,
    strip,
    stripSpokenLabel,
    attachedLine,
    withAttachments,
    readExchanges,
    pairMessages,
    scrollableAncestor,
    chipsIn,
    chipNames,
    readCookie,
    fetchWithTimeout
  };
})();
