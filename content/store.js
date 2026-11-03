/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */
/* Throughline — storage
 *
 * One record per conversation, keyed by the site's own conversation id. Gemini
 * keys are bare, as they always were, so existing logs carry straight over;
 * ChatGPT and Claude keys carry a prefix. Turns are stored by their page id so
 * re-reading the page updates rather than duplicates.
 *
 * Alongside the records sits a small index of every chat (site, title, size),
 * so the panel can list chats without loading megabytes of history to do it.
 */
(() => {
  const TL = (window.__throughline ||= {});
  // Firefox's own promise-based API when it's there, Chrome's otherwise.
  const EXT = globalThis.browser || globalThis.chrome;

  const DEFAULTS = {
    enabled: true,
    every: 8,             // exchanges between anchors, unless a site has its own
    everyBy: {},          // per site: { gemini: 8, chatgpt: 10, claude: 20 }
    nameIndex: true,      // list recurring names at the top of each file
    extension: 'txt',     // txt is the safest thing to hand Gemini's uploader
    logFormat: 'tagged',  // 'tagged' for machines, 'plain' for eyeballs
    showPill: true,
    notes: '',
    trimOlder: false,     // off: the log goes out complete, always
    charBudget: 400000,   // only consulted if trimming is switched on
    keepOpening: 10,      // establishing exchanges, protected from any squeeze
    keepVerbatim: 14,     // current scene, protected from any squeeze
    maxConversations: 60,
    debug: true,           // console logging, so it can be watched while it works
    efficient: 'auto'      // 'auto' | 'on' | 'off' — battery saver
  };

  const key = (cid) => 'chat:' + cid;
  const historyKey = (cid) => 'hist:' + cid;
  const carryKey = (cid) => 'carry:' + cid;
  const INDEX = 'index';

  /**
   * Where each site starts, from how they behave in practice: Gemini lets go of
   * recent messages early, ChatGPT's thinking models keep a lot in view, and
   * Claude keeps the whole chat in view but carries every file at full size.
   */
  const SITE_EVERY = { gemini: 13, chatgpt: 80, claude: 100 };

  /** The interval for one site: its own number, else its suggested one, else the default. */
  function everyFor(settings, site) {
    const own = settings && settings.everyBy && Number(settings.everyBy[site]);
    if (Number.isFinite(own) && own >= 1) return Math.round(own);
    if (SITE_EVERY[site]) return SITE_EVERY[site];
    const base = Number(settings && settings.every);
    return Number.isFinite(base) && base >= 1 ? Math.round(base) : DEFAULTS.every;
  }

  async function getSettings() {
    const got = await EXT.storage.local.get('settings');
    return { ...DEFAULTS, ...(got.settings || {}) };
  }

  async function setSettings(patch) {
    const current = await getSettings();
    const next = { ...current, ...patch };
    await EXT.storage.local.set({ settings: next });
    return next;
  }

  function emptyRecord() {
    return { order: [], turns: {}, page: [], anchoredAt: 0, anchoredOn: 0, title: '', seen: Date.now() };
  }

  async function loadChat(cid) {
    const got = await EXT.storage.local.get([key(cid), historyKey(cid), carryKey(cid)]);
    const rec = { ...emptyRecord(), ...(got[key(cid)] || {}) };
    const stored = got[historyKey(cid)];
    if (stored) {
      rec.history = stored.turns || [];
      rec.historyComplete = !!stored.complete;
      rec.historyAt = stored.at || 0;
    }
    const carried = got[carryKey(cid)];
    rec.carried = carried && Array.isArray(carried.turns) ? carried.turns : [];
    if (!rec.carried.length) rec.carry = null;
    return rec;
  }

  /**
   * Save the small, fast-changing part of the record.
   *
   * The server history is megabytes in a long chat and only changes when it is
   * refetched, so it lives under its own key. Writing it on every message meant
   * serialising the whole conversation each time someone spoke.
   */
  async function saveChat(cid, rec) {
    rec.seen = Date.now();
    const live = { ...rec };
    delete live.history;        // its own key
    delete live.historyComplete;
    delete live.historyAt;
    delete live.page;           // re-read from the page within seconds anyway
    delete live.changed;
    delete live.carried;        // its own key
    await EXT.storage.local.set({ [key(cid)]: live });
    await touchIndex(cid, rec);
  }

  /** Keep the chat list current. Pending records are never listed. */
  async function touchIndex(cid, rec) {
    if (/_pending$/.test(cid)) return;
    const size = Math.max(rec.order ? rec.order.length : 0, (rec.history || []).length);
    if (!size) return;
    const got = await EXT.storage.local.get(INDEX);
    const index = got[INDEX] || {};
    const entry = { p: rec.provider || 'gemini', t: rec.title || 'Untitled chat', n: size, s: rec.seen || Date.now() };
    const prev = index[cid];
    if (prev && prev.p === entry.p && prev.t === entry.t && prev.n === entry.n && entry.s - prev.s < 60000) return;
    index[cid] = entry;
    await EXT.storage.local.set({ [INDEX]: index });
  }

  async function listChats() {
    const got = await EXT.storage.local.get(INDEX);
    return Object.entries(got[INDEX] || {})
      .map(([cid, e]) => ({ cid, provider: e.p, title: e.t, count: e.n, seen: e.s }))
      .sort((a, b) => b.seen - a.seen);
  }

  /** The earlier transcript a chat continues from, kept apart because it is big. */
  async function saveCarry(cid, turns) {
    await EXT.storage.local.set({ [carryKey(cid)]: { turns, at: Date.now() } });
  }

  async function dropCarry(cid) {
    await EXT.storage.local.remove(carryKey(cid));
  }

  async function saveHistory(cid, turns, complete) {
    await EXT.storage.local.set({
      [historyKey(cid)]: { turns, complete: !!complete, at: Date.now() }
    });
  }

  async function dropChat(cid) {
    await EXT.storage.local.remove([key(cid), historyKey(cid), carryKey(cid)]);
    const got = await EXT.storage.local.get(INDEX);
    if (got[INDEX] && got[INDEX][cid]) {
      delete got[INDEX][cid];
      await EXT.storage.local.set({ [INDEX]: got[INDEX] });
    }
  }

  /**
   * A new-chat page starts clean. Turns left in the pending record by a draft you
   * abandoned must not leak into the next chat you start, but a chat you chose to
   * continue from a moment ago should still be linked when you send.
   */
  async function freshPending(cid) {
    const old = await loadChat(cid);
    const keep = old.carry && old.carried.length && Date.now() - (old.carry.at || 0) < 6 * 3600 * 1000;
    const notes = (old.notes || '').trim() && Date.now() - (old.seen || 0) < 6 * 3600 * 1000 ? old.notes : '';
    await EXT.storage.local.remove([key(cid), historyKey(cid)]);
    if (!keep) await dropCarry(cid);
    const rec = await loadChat(cid);
    if (keep) rec.carry = old.carry;
    // Notes written for a chat you are about to start are kept the same way.
    if (notes) rec.notes = notes;
    return rec;
  }

  /** Move a record captured before the URL had an id onto its real id. */
  async function rename(fromCid, toCid) {
    const from = await loadChat(fromCid);
    const linked = from.carry && from.carried.length;
    if (!from.order.length && !linked && !from.notes && typeof from.anchoredTotal !== 'number') return null;
    const to = await loadChat(toCid);
    const merged = mergeInto(to, from.order.map((id) => ({ id, user: from.turns[id].u, model: from.turns[id].m, fp: from.turns[id].f })));
    merged.anchoredAt = Math.max(merged.anchoredAt, from.anchoredAt);
    // Anchors and a continued-from link made before the chat had an address
    // belong to it just the same.
    if (typeof from.anchoredTotal === 'number' && typeof merged.anchoredTotal !== 'number') merged.anchoredTotal = from.anchoredTotal;
    merged.anchoredOn = Math.max(merged.anchoredOn || 0, from.anchoredOn || 0);
    if (from.notes && !merged.notes) merged.notes = from.notes;
    if (from.carry && from.carried.length && !merged.carried.length) {
      merged.carry = from.carry;
      merged.carried = from.carried;
      await saveCarry(toCid, from.carried);
    }
    delete merged.changed;
    await saveChat(toCid, merged);
    await dropChat(fromCid);
    return merged;
  }

  /**
   * Fold a run of turns read from the page into a stored record.
   *
   * The page always holds a contiguous run of the real conversation, so we line
   * the two up on shared ids: anything before the first match is older history
   * (scrolled into view), anything after the last match is new.
   */
  function mergeInto(rec, incoming, options = {}) {
    let known = new Set(rec.order);
    const order = rec.order.slice();
    const turns = { ...rec.turns };
    let changed = false;

    const ids = incoming.map((t) => t.id);

    // Sites that give each message its own id (ChatGPT, Claude) start a fresh id
    // when you edit a message or retry a reply. A new id directly after one we
    // know, where our copy had something else next, means the conversation
    // branched there, and what followed in our copy is the abandoned branch.
    // Gemini is left exactly as it was.
    if (options.branchAware && order.length) {
      const onPage = new Set(ids);
      for (let i = 1; i < ids.length; i++) {
        if (known.has(ids[i]) || !known.has(ids[i - 1])) continue;
        const at = order.indexOf(ids[i - 1]);
        const next = order[at + 1];
        if (next !== undefined && !onPage.has(next)) {
          for (const id of order.splice(at + 1)) delete turns[id];
          known = new Set(order);
          changed = true;
        }
        break;
      }
    }

    const firstShared = ids.findIndex((id) => known.has(id));

    if (!order.length) {
      order.push(...ids);
      changed = true;
    } else if (firstShared === -1) {
      // No overlap at all — treat the page as the newer end of the chat.
      for (const id of ids) if (!known.has(id)) { order.push(id); changed = true; }
    } else {
      const older = ids.slice(0, firstShared).filter((id) => !known.has(id));
      if (older.length) {
        const at = order.indexOf(ids[firstShared]);
        order.splice(Math.max(at, 0), 0, ...older);
        changed = true;
      }
      let lastShared = -1;
      ids.forEach((id, i) => { if (known.has(id)) lastShared = i; });
      for (const id of ids.slice(lastShared + 1)) {
        if (!known.has(id)) { order.push(id); changed = true; }
      }
    }

    for (const t of incoming) {
      const prev = turns[t.id];
      const user = t.user || (prev && prev.u) || '';
      // A blank body means the reply is still streaming — keep what we had.
      const model = t.model || (prev && prev.m) || '';
      const fp = t.fp !== undefined ? t.fp : prev && prev.f;
      if (!prev || prev.u !== user || prev.m !== model) {
        turns[t.id] = { u: user, m: model, t: (prev && prev.t) || Date.now(), f: fp };
        changed = true;
      } else if (prev.f !== fp) {
        // The markup shifted but the text came out the same. Record the new
        // fingerprint so we don't convert this turn again, but nothing changed.
        turns[t.id] = { ...prev, f: fp };
      }
    }

    return { ...rec, order: dedupe(order), turns, changed };
  }

  /** Turn id -> fingerprint, for handing back to readTurns. */
  function fingerprints(rec) {
    const out = {};
    for (const id of rec.order) {
      const t = rec.turns[id];
      if (t && t.f !== undefined) out[id] = t.f;
    }
    return out;
  }

  function dedupe(list) {
    const seen = new Set();
    return list.filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
  }

  /** One walk of the log for every figure we display. */
  function stats(rec) {
    let logged = 0;
    let chars = 0;
    for (const id of rec.order) {
      const t = rec.turns[id];
      if (!t) continue;
      if (t.m) logged++;
      chars += (t.u || '').length + (t.m || '').length;
    }
    return { logged, chars, since: Math.max(0, logged - (rec.anchoredAt || 0)) };
  }

  /** Exchanges with a recorded reply — a half-finished turn shouldn't count. */
  function completeCount(rec) {
    return rec.order.reduce((n, id) => {
      const t = rec.turns[id];
      return n + (t && t.m ? 1 : 0);
    }, 0);
  }

  function charCount(rec) {
    return rec.order.reduce((n, id) => {
      const t = rec.turns[id];
      return n + (t ? (t.u || '').length + (t.m || '').length : 0);
    }, 0);
  }

  function orderedTurns(rec) {
    return rec.order.map((id) => ({ id, ...(rec.turns[id] || { u: '', m: '' }) }));
  }

  /** Keep storage tidy by dropping the least recently seen chats. */
  async function prune(maxConversations) {
    const all = await EXT.storage.local.get(null);
    const chats = Object.keys(all)
      .filter((k) => k.startsWith('chat:'))
      .map((k) => ({ k, seen: all[k].seen || 0 }))
      .sort((a, b) => b.seen - a.seen);
    const old = chats.slice(maxConversations).map((c) => c.k.replace(/^chat:/, ''));
    const stale = old.flatMap((cid) => [key(cid), historyKey(cid), carryKey(cid)]);
    // Carried transcripts and history whose chat record has already gone.
    for (const k of Object.keys(all)) {
      const m = /^(hist|carry):(.*)$/.exec(k);
      if (m && !all[key(m[2])]) stale.push(k);
    }
    if (stale.length) await EXT.storage.local.remove(stale);
    const index = all[INDEX] || {};
    let touched = false;
    for (const cid of Object.keys(index)) {
      if (!all[key(cid)] || old.includes(cid)) {
        delete index[cid];
        touched = true;
      }
    }
    if (touched) await EXT.storage.local.set({ [INDEX]: index });
  }

  TL.store = {
    DEFAULTS,
    SITE_EVERY,
    everyFor,
    listChats,
    saveCarry,
    dropCarry,
    freshPending,
    getSettings,
    setSettings,
    loadChat,
    saveChat,
    saveHistory,
    dropChat,
    rename,
    mergeInto,
    fingerprints,
    stats,
    completeCount,
    charCount,
    orderedTurns,
    prune
  };
})();
