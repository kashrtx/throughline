/* Throughline — memory keeper for Gemini
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */
/* Throughline — the loop
 *
 * Watch the chat, write every finished exchange down, and once enough have gone
 * by, put the log back into the composer so the next message carries it.
 */
(() => {
  const TL = (window.__throughline ||= {});
  if (TL.started) return;
  TL.started = true;

  const PENDING = '_pending';
  const SETTLE_MS = 1400;   // quiet period before we treat a reply as finished
  const SAVE_MS = 2000;

  let settings = { ...TL.store.DEFAULTS };
  let cid = null;
  let rec = null;
  let dirty = false;
  let attaching = false;
  let backfilling = false;
  let lastPath = location.pathname;

  const sleep = TL.attach.sleep;

  function debounce(fn, ms) {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  /* ---------------------------------------------------------------- state */

  async function switchChat() {
    const id = TL.dom.conversationId() || PENDING;
    if (id === cid) return;
    if (dirty && cid && rec) await persist();

    // A fresh chat starts life without an id; carry those turns over once it lands.
    if (cid === PENDING && id !== PENDING) {
      const moved = await TL.store.rename(PENDING, id);
      cid = id;
      rec = moved || (await TL.store.loadChat(id));
    } else {
      cid = id;
      rec = await TL.store.loadChat(id);
    }
    rec.title = TL.dom.chatTitle();
    statsStale = true;
    paint();
  }

  async function persist() {
    if (!cid || !rec) return;
    dirty = false;
    await TL.store.saveChat(cid, rec);
  }
  const persistSoon = debounce(persist, SAVE_MS);

  let stats = { logged: 0, since: 0, chars: 0 };
  let statsStale = true;

  function counts() {
    if (!rec) return { logged: 0, since: 0, chars: 0 };
    if (statsStale) {
      stats = TL.store.stats(rec);
      statsStale = false;
    }
    return stats;
  }

  function paint() {
    const { logged, since } = counts();
    TL.pill.update({
      logged,
      since,
      every: settings.every,
      enabled: settings.enabled,
      visible: settings.showPill
    });
  }

  /* ------------------------------------------------------------- capturing */

  async function readPage() {
    if (!rec) return;
    const seen = TL.dom.readTurns(TL.store.fingerprints(rec));
    if (!seen.length) return;
    const before = counts().logged;
    const merged = TL.store.mergeInto(rec, seen);
    const changed = merged.changed;
    delete merged.changed;
    merged.title = TL.dom.chatTitle();
    rec = merged;
    statsStale = true;
    if (changed) {
      dirty = true;
      TL.pill.beat();
      // A finished exchange is worth keeping even if the tab closes a second
      // later, so write it straight away. Mid-stream edits can wait.
      if (counts().logged > before) await persist();
      else persistSoon();
    }
    paint();
  }

  const tick = debounce(async () => {
    await switchChat();
    if (!settings.enabled) { paint(); return; }
    await readPage();
    await maybeAnchor();
  }, SETTLE_MS);

  /* -------------------------------------------------------------- anchoring */

  async function maybeAnchor() {
    if (attaching || backfilling || !settings.enabled) return;
    const { since, logged } = counts();
    if (!logged || since < settings.every) return;
    if (TL.dom.isStreaming()) return;
    await placeAnchor({ automatic: true });
  }

  async function placeAnchor({ automatic }) {
    if (attaching || !rec) return { ok: false, reason: 'busy' };
    attaching = true;
    try {
      const built = TL.anchor.toFile(rec, settings, rec.title);
      if (!built.count) return { ok: false, reason: 'nothing logged yet' };

      if (TL.attach.alreadyAttached(built.name) && automatic) {
        return { ok: false, reason: 'an anchor is already attached' };
      }

      const result = await TL.attach.attach(built.file);
      if (result.ok) {
        rec.anchoredAt = counts().logged;
        rec.anchoredOn = Date.now();
        statsStale = true;
        dirty = true;
        await persist();
        paint();
        TL.pill.say(
          `<b>Memory anchor attached.</b> ${built.count} exchanges are on your next message — ` +
          `type as normal and send.`
        );
      } else {
        TL.pill.say(
          `<b>Couldn't attach the file.</b> The log is safe — open Throughline and use ` +
          `“Save a copy”, then drag it in.`,
          { warn: true, ms: 9000 }
        );
      }
      return { ...result, count: built.count, name: built.name };
    } finally {
      attaching = false;
    }
  }

  /* --------------------------------------------------------------- backfill */

  async function backfill(report) {
    if (backfilling) return { ok: false, reason: 'already running' };
    const scroller = TL.dom.scroller();
    if (!scroller) return { ok: false, reason: 'no chat open' };
    backfilling = true;
    const resting = scroller.scrollTop;
    try {
      let previous = -1;
      let quiet = 0;
      for (let pass = 0; pass < 250; pass++) {
        scroller.scrollTop = 0;
        await sleep(650);
        await readPage();
        const total = rec.order.length;
        report && report(total);
        if (total === previous) {
          if (++quiet >= 3) break;
        } else {
          quiet = 0;
        }
        previous = total;
      }
      await persist();
      return { ok: true, total: rec.order.length };
    } finally {
      scroller.scrollTop = resting || scroller.scrollHeight;
      backfilling = false;
      paint();
    }
  }

  /* ---------------------------------------------------------------- wiring */

  function watchDom() {
    const target = TL.dom.scroller() || document.body;
    const observer = new MutationObserver(() => tick());
    observer.observe(target, {
      childList: true,
      subtree: true,
      characterData: true
    });
    // Gemini rebuilds the scroll container between chats; re-point if it goes.
    setInterval(() => {
      const now = TL.dom.scroller();
      if (now && now !== target && document.contains(now)) {
        observer.disconnect();
        watchDom();
      }
    }, 5000);
  }

  function watchUrl() {
    const check = () => {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        tick();
      }
    };
    for (const method of ['pushState', 'replaceState']) {
      const original = history[method];
      history[method] = function (...args) {
        const out = original.apply(this, args);
        setTimeout(check, 50);
        return out;
      };
    }
    window.addEventListener('popstate', () => setTimeout(check, 50));
    setInterval(check, 1200);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    (async () => {
      switch (msg && msg.type) {
        case 'status': {
          const { logged, since, chars } = counts();
          reply({
            ok: true,
            onGemini: true,
            hasChat: !!(rec && rec.order.length) || !!TL.dom.conversationId(),
            title: (rec && rec.title) || TL.dom.chatTitle(),
            logged,
            since,
            chars,
            anchoredOn: (rec && rec.anchoredOn) || 0,
            settings
          });
          break;
        }
        case 'anchorNow': {
          const out = await placeAnchor({ automatic: false });
          reply(out);
          break;
        }
        case 'save': {
          if (!rec || !rec.order.length) { reply({ ok: false, reason: 'nothing logged yet' }); break; }
          const built = TL.anchor.toFile(rec, settings, rec.title);
          TL.attach.download(built.text, built.name, built.file.type);
          reply({ ok: true, name: built.name, count: built.count });
          break;
        }
        case 'backfill': {
          const out = await backfill();
          reply(out);
          break;
        }
        case 'forget': {
          if (cid) await TL.store.dropChat(cid);
          rec = await TL.store.loadChat(cid || PENDING);
          statsStale = true;
          paint();
          reply({ ok: true });
          break;
        }
        default:
          reply({ ok: false, reason: 'unknown request' });
      }
    })();
    return true; // keep the channel open for the async reply
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    settings = { ...TL.store.DEFAULTS, ...changes.settings.newValue };
    paint();
    if (settings.enabled) tick();
  });

  window.addEventListener('beforeunload', () => {
    if (dirty && cid && rec) TL.store.saveChat(cid, rec);
  });

  /** Pruning reads every stored chat, so it runs at most once a day. */
  async function tidyStorageOccasionally() {
    const DAY = 86400000;
    const got = await chrome.storage.local.get('prunedOn');
    if (got.prunedOn && Date.now() - got.prunedOn < DAY) return;
    await TL.store.prune(settings.maxConversations);
    await chrome.storage.local.set({ prunedOn: Date.now() });
  }

  (async function start() {
    settings = await TL.store.getSettings();
    TL.pill.onClick(() => placeAnchor({ automatic: false }));
    await switchChat();
    watchDom();
    watchUrl();
    await tidyStorageOccasionally();
    tick();
  })();
})();
