/* Throughline — memory keeper for Gemini
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */
/* Throughline — storage
 *
 * One record per conversation, keyed by Gemini's own conversation id. Turns are
 * stored by their DOM id so re-reading the page updates rather than duplicates.
 */
(() => {
  const TL = (window.__throughline ||= {});

  const DEFAULTS = {
    enabled: true,
    every: 8,             // exchanges between anchors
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

  async function getSettings() {
    const got = await chrome.storage.local.get('settings');
    return { ...DEFAULTS, ...(got.settings || {}) };
  }

  async function setSettings(patch) {
    const current = await getSettings();
    const next = { ...current, ...patch };
    await chrome.storage.local.set({ settings: next });
    return next;
  }

  function emptyRecord() {
    return {
      order: [], turns: {}, page: [],
      anchoredAt: 0, anchoredOn: 0,
      placedAt: null,     // a file is in the composer but has not been sent yet
      placedName: '',
      removedAt: null,    // a file was taken off; wait for the chat to move on
      title: '', seen: Date.now()
    };
  }

  async function loadChat(cid) {
    const got = await chrome.storage.local.get([key(cid), historyKey(cid)]);
    const rec = { ...emptyRecord(), ...(got[key(cid)] || {}) };
    const stored = got[historyKey(cid)];
    if (stored) {
      rec.history = stored.turns || [];
      rec.historyComplete = !!stored.complete;
      rec.historyAt = stored.at || 0;
    }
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
    await chrome.storage.local.set({ [key(cid)]: live });
  }

  async function saveHistory(cid, turns, complete) {
    await chrome.storage.local.set({
      [historyKey(cid)]: { turns, complete: !!complete, at: Date.now() }
    });
  }

  async function dropChat(cid) {
    await chrome.storage.local.remove([key(cid), historyKey(cid)]);
  }

  /** Move a record captured before the URL had an id onto its real id. */
  async function rename(fromCid, toCid) {
    const from = await loadChat(fromCid);
    if (!from.order.length) return null;
    const to = await loadChat(toCid);
    const merged = mergeInto(to, from.order.map((id) => ({ id, ...from.turns[id] })));
    merged.anchoredAt = Math.max(merged.anchoredAt, from.anchoredAt);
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
  function mergeInto(rec, incoming) {
    const known = new Set(rec.order);
    const order = rec.order.slice();
    let changed = false;

    const ids = incoming.map((t) => t.id);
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

    const turns = { ...rec.turns };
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
    const all = await chrome.storage.local.get(null);
    const chats = Object.keys(all)
      .filter((k) => k.startsWith('chat:'))
      .map((k) => ({ k, seen: all[k].seen || 0 }))
      .sort((a, b) => b.seen - a.seen);
    const stale = chats.slice(maxConversations).flatMap((c) => [c.k, c.k.replace(/^chat:/, 'hist:')]);
    if (stale.length) await chrome.storage.local.remove(stale);
  }

  TL.store = {
    DEFAULTS,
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
