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

  // A logger is a convenience, never a dependency: if it isn't loaded, calls
  // become no-ops rather than exceptions.
  TL.log = TL.log || {
    setEnabled() {}, info() {}, warn() {}, error() {},
    start() {}, done() {}, since: () => 0, table() {}, get enabled() { return false; }
  };


  const PENDING = '_pending';
  const SETTLE_MS = 1400;   // quiet period before we treat a reply as finished
  const SAVE_MS = 2000;

  let settings = { ...TL.store.DEFAULTS };
  let cid = null;
  let rec = null;
  let dirty = false;
  let attaching = false;
  let backfilling = false;
  let lastAttemptAt = 0;
  let failedAttempts = 0;
  let lastPath = location.pathname;
  const startedAt = Date.now();
  const SETTLE_IN_MS = 4000; // let the page finish booting before anchoring
  const POLL_DESKTOP = 3000;
  const POLL_SAVER = 9000;
  const POLL_IDLE_FACTOR = 6;   // slow right down when nothing is happening
  const IDLE_AFTER_MS = 90000;
  let lastChangeAt = Date.now();
  let pollTimer = null;

  /** Battery saver: on by default on phones and tablets. */
  function saving() {
    if (settings.efficient === 'on') return true;
    if (settings.efficient === 'off') return false;
    return (
      /Mobile|iPhone|iPad|iPod|Android|Silk/i.test(navigator.userAgent) ||
      (navigator.maxTouchPoints || 0) > 1
    );
  }

  function pollDelay() {
    const base = saving() ? POLL_SAVER : POLL_DESKTOP;
    const quiet = Date.now() - lastChangeAt > IDLE_AFTER_MS;
    return quiet ? base * POLL_IDLE_FACTOR : base;
  }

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
      // We watched this one from its opening message, so we know we have it all.
      rec.reachedStart = true;
      dirty = true;
    } else {
      cid = id;
      rec = await TL.store.loadChat(id);
      TL.log.info('chat opened', { id, kept: rec.order.length, history: (rec.history || []).length });
      // An empty chat we're seeing from scratch also starts at the beginning.
      if (!rec.order.length && !document.querySelectorAll(TL.dom.SEL.turn).length) {
        rec.reachedStart = true;
      }
    }
    rec.title = TL.dom.chatTitle();
    statsStale = true;
    historyTries = 0;
    paint();
    if (cid !== PENDING) syncHistory({});
  }

  async function persist() {
    if (!cid || !rec) return;
    dirty = false;
    await TL.store.saveChat(cid, rec);
  }
  const persistSoon = debounce(persist, SAVE_MS);

  let stats = { logged: 0, since: 0, chars: 0 };
  let statsStale = true;

  /** The version actually loaded, guarded so status can never fail on it. */
  function buildVersion() {
    try {
      return chrome.runtime.getManifest().version;
    } catch (_) {
      return '';
    }
  }

  /**
   * The figures the rest of the loop runs on.
   *
   * `logged` and `since` come from whichever record we would actually send, so
   * the threshold is measured against the same conversation the file contains.
   */
  function counts() {
    if (!rec) return { logged: 0, since: 0, chars: 0, everAnchored: false, basis: 'never', fromStart: false };
    if (statsStale) {
      const raw = TL.store.stats(rec);
      const cov = TL.anchor.coverage(rec);
      stats = {
        logged: Math.max(cov.total, raw.logged),
        since: cov.since,
        chars: cov.turns.reduce((n, t) => n + (t.u || '').length + (t.m || '').length, 0) || raw.chars,
        everAnchored: cov.everAnchored,
        basis: cov.basis,
        fromStart: cov.fromStart,
        origin: cov.origin,
        total: cov.total,
        pending: cov.pending || 0
      };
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
    // A snapshot of what the page shows right now, which is what the count is
    // measured against. Edits and regenerations change this; the accumulated
    // store cannot, which is why it drifted.
    merged.page = seen.map((t) => {
      const stored = merged.turns[t.id] || {};
      return { u: stored.u || '', m: stored.m || '' };
    });
    rec = merged;
    statsStale = true;
    // An empty composer means whatever we placed has been sent. That clears the
    // pause between attempts, so the next anchor can go the moment it's due
    // rather than waiting out a cooldown meant for failures.
    if (TL.dom.attachmentCount() === 0) {
      TL.attach.forgetPlaced();
      lastAttemptAt = 0;
      failedAttempts = 0;

      if (rec.placedAt != null) {
        // Three different things empty the composer and they need opposite
        // answers. Whether the conversation moved on is the reliable tell, since
        // it does not depend on recognising a file chip.
        const cov = TL.anchor.coverage(rec);
        const ourFileInChat = cov.lastAnchorIndex >= 0 && cov.lastAnchorIndex + 1 >= rec.placedAt;
        const chatMovedOn = cov.total > rec.placedAt;

        if (ourFileInChat) {
          rec.anchoredTotal = cov.lastAnchorIndex + 1;
          rec.removedAt = null;
          TL.log.info('checkpoint sent with your message', { atExchange: cov.lastAnchorIndex + 1 });
        } else if (chatMovedOn) {
          // A message went out but our file is not visible in the chat. Rather
          // than assume it made it, leave the count alone so another goes soon.
          rec.removedAt = null;
          TL.log.warn('could not confirm the checkpoint went out, will send another shortly');
        } else {
          // Still on the same exchange, so you took it off. Do not push another one
          // straight away: that would fight you while you go back and edit. Wait
          // until the conversation moves on, then put it back.
          rec.removedAt = cov.total;
          TL.log.warn('checkpoint removed before sending, will re-attach when you continue', {
            atExchange: cov.total
          });
          TL.pill.say(
            "<b>Log removed, so it has not gone out.</b> It will come back on your next " +
            'message, or click the pill to add it now.',
            { ms: 8000 }
          );
        }
        rec.placedAt = null;
        rec.placedName = '';
        dirty = true;
      }
    }
    if (changed) {
      dirty = true;
      TL.pill.beat();
      const c = counts();
      TL.log.info(
        `recorded — ${c.logged} exchanges, ${c.since} since checkpoint`,
        { source: c.origin, pageOnly: c.pending, onPage: seen.length }
      );
      // A finished exchange is worth keeping even if the tab closes a second
      // later, so write it straight away. Mid-stream edits can wait.
      if (counts().logged > before) {
        await persist();
      } else {
        persistSoon();
      }
    }
    paint();
  }

  const tick = debounce(async () => {
    await switchChat();
    if (!settings.enabled) { paint(); return; }
    await readPage();
    await maybeAnchor();
  }, SETTLE_MS);

  /* ---------------------------------------------------------------- history */

  let historyBusy = false;
  let historyTries = 0;
  const HISTORY_TTL = 20000; // don't re-ask the server more than once per 20s
  const HISTORY_RETRIES = 4;

  /**
   * Ask Gemini for the conversation from its first message.
   *
   * This is what makes a chat you joined late still come out whole, so it runs
   * as soon as we see a chat and again before every anchor.
   */
  async function syncHistory({ force = false, report } = {}) {
    if (historyBusy || !rec || !cid || cid === PENDING) return { ok: false, reason: 'not ready' };
    const fresh = rec.historyAt && Date.now() - rec.historyAt < HISTORY_TTL;
    if (fresh && !force) return { ok: true, cached: true, count: (rec.history || []).length };

    historyBusy = true;
    try {
      TL.log.start('history');
      const got = await TL.history.fetchAll(cid, report);
      if (got.ok && Array.isArray(got.turns) && got.turns.length) {
        historyTries = 0;
        rec.historyError = '';
        TL.log.done('history',
          `loaded whole chat from the server — ${got.turns.length} exchanges over ${got.pages} page(s)`,
          { reachesStart: !!got.complete });
        rec.history = got.turns;
        rec.historyComplete = !!got.complete;
        rec.historyAt = Date.now();
        statsStale = true;
        await TL.store.saveHistory(cid, got.turns, got.complete);
        dirty = true;
        await persist();
        paint();
        return { ok: true, count: got.turns.length, complete: !!got.complete };
      }
      // Remember that it didn't work so the UI can be honest about coverage.
      rec.historyAt = Date.now();
      rec.historyError = got.reason || 'unavailable';
      TL.log.warn('server history unavailable, using the page instead', rec.historyError);
      paint();
      // An existing chat is exactly the case that needs this to succeed, so
      // keep trying for a while — the page may still have been booting.
      if (++historyTries <= HISTORY_RETRIES) {
        const wait = 2000 * historyTries;
        setTimeout(() => syncHistory({ force: true }), wait);
      }
      return { ok: false, reason: rec.historyError };
    } finally {
      historyBusy = false;
    }
  }

  /* -------------------------------------------------------------- anchoring */

  async function maybeAnchor() {
    if (attaching || backfilling || !settings.enabled) return;
    if (Date.now() - startedAt < SETTLE_IN_MS) return;
    if (TL.dom.isStreaming()) return;

    // Something is already waiting in the composer — don't pile another on top.
    if (TL.dom.attachmentCount() > 0) return;

    // Once due, the threshold stays crossed until the anchor is actually sent, so
    // without a pause between attempts this would fire on every single check.
    // Repeated failures back off further rather than hammering the composer.
    const wait = failedAttempts ? Math.min(60000 * failedAttempts, 300000) : 45000;
    if (Date.now() - lastAttemptAt < wait) return;

    const { since, logged, everAnchored, total } = counts();
    if (!logged || since < settings.every) return;

    // A log was taken back off. Hold until the conversation actually moves on, so
    // editing an earlier message is not interrupted by a file reappearing.
    if (rec.removedAt != null) {
      if (total <= rec.removedAt) return;
      rec.removedAt = null;
      TL.log.info('conversation moved on, putting the checkpoint back');
    }
    lastAttemptAt = Date.now();

    // When a chat has never been anchored, `since` is its whole length — so a
    // chat that was already long when we arrived crosses the threshold on the
    // first look and gets its log straight away, with no special case needed.
    const cov = TL.anchor.coverage(rec);
    TL.log.info(
      `checkpoint due — ${since} exchanges since the last one (every ${settings.every})`,
      { total: cov.total, checkpointsFound: cov.anchors, atExchanges: cov.anchorsAt, basis: cov.basis }
    );
    await placeAnchor({ automatic: true, reason: everAnchored ? 'due' : 'first' });
  }

  async function placeAnchor({ automatic, reason }) {
    if (attaching || !rec) return { ok: false, reason: 'busy' };
    attaching = true;
    try {
      // Another tab on the same chat may have anchored since we last looked.
      if (automatic && cid) {
        const onDisk = await TL.store.loadChat(cid);
        if (onDisk.anchoredOn && onDisk.anchoredOn > (rec.anchoredOn || 0)) {
          rec.anchoredOn = onDisk.anchoredOn;
          rec.anchoredTotal = onDisk.anchoredTotal;
          statsStale = true;
          if (counts().since < settings.every) return { ok: false, reason: 'another tab just anchored' };
        }
      }
      // Top up from the server first; a stale anchor is a forgetful anchor.
      await syncHistory({});
      const built = TL.anchor.toFile(rec, settings, rec.title);
      if (!built.count) return { ok: false, reason: 'nothing logged yet' };

      if (TL.attach.alreadyAttached(built.name) && automatic) {
        return { ok: false, reason: 'an anchor is already attached' };
      }

      const result = await TL.attach.attach(built.file);
      if (result.ok) {
        failedAttempts = 0;
        rec.anchoredAt = counts().logged;
        // Attaching is not sending. Until the file actually reaches the chat this
        // is only pending: if you take it back off to go and edit an earlier
        // message, the context never went out and the count must not pretend it
        // did. Confirmed below, once the composer empties.
        rec.placedAt = built.count;
        rec.placedName = built.name;
        rec.anchoredOn = Date.now();
        statsStale = true;
        dirty = true;
        await persist();
        paint();
        TL.log.info(`checkpoint ${built.checkpoint} on your next message`, {
          file: built.name, exchanges: built.count, via: result.how, ms: result.ms
        });
        if (result.how === 'already there') {
          TL.pill.say('<b>An anchor is already on your next message.</b> Type as normal and send.');
        } else TL.pill.say(
          reason === 'first'
            ? `<b>Memory anchor attached.</b> This chat had no log yet, so all ${built.count} ` +
              `exchanges are on your next message — type as normal and send.`
            : `<b>Memory anchor attached.</b> ${built.count} exchanges are on your next message — ` +
              `type as normal and send.`
        );
      } else {
        failedAttempts++;
        TL.pill.say(
          `<b>Couldn't attach the file.</b> Tried ${(result.tried || []).join(', ') || 'every route'}. ` +
          `The log is safe — open Throughline, use “Save a copy”, then drag it in.`,
          { warn: true, ms: 12000 }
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

  /**
   * Watch the whole document, not just the chat container.
   *
   * Gemini replaces the scroll container when you switch chats, and an observer
   * pointed at the old one silently stops reporting — which looks exactly like
   * the extension having died. Watching the document costs a few more callbacks,
   * but the work behind them is debounced and fingerprinted, so it's cheap.
   */
  function watchDom() {
    const observer = new MutationObserver(() => {
      lastChangeAt = Date.now(); // activity, so keep checking briskly
      tick();
    });
    // Deliberately not watching characterData: a streaming reply changes text
    // constantly and would fire this thousands of times for no benefit, since only
    // finished exchanges are recorded. New turns arrive as nodes, and the poll
    // below catches anything that changes in place.
    observer.observe(document.body, { childList: true, subtree: true });
  }

  /**
   * The safety net.
   *
   * Everything above depends on being told when the page changes. This asks
   * instead. Re-reading is around a millisecond once turns are fingerprinted, so
   * a few times a minute is free, and it means a missed mutation can no longer
   * cost you a message.
   */
  function watchByPolling() {
    const run = async () => {
      pollTimer = null;
      try {
        // Nothing changes in a tab you can't see, and waking a sleeping processor
        // costs far more on a phone than the work itself.
        if (!document.hidden && settings.enabled && !backfilling && !attaching) {
          await switchChat();
          await readPage();
          await maybeAnchor();
        }
      } catch (err) {
        TL.log.error('check failed', err && err.message);
      } finally {
        pollTimer = setTimeout(run, pollDelay());
      }
    };
    pollTimer = setTimeout(run, pollDelay());

    // Come straight back to life when the tab is looked at again.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      lastChangeAt = Date.now();
      if (pollTimer) clearTimeout(pollTimer);
      run();
    });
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
    // No timer here: pushState is patched above and the poll re-reads the address
    // on every pass, so a heartbeat purely for the URL was a wasted wakeup.
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    (async () => {
      switch (msg && msg.type) {
        case 'status': {
          const { logged, since, chars } = counts();
          const cov = rec
            ? TL.anchor.coverage(rec)
            : { turns: [], fromStart: false, origin: 'page', everAnchored: false, basis: 'never', checkpoint: 1 };
          const picked = cov;
          reply({
            ok: true,
            onGemini: true,
            willSend: picked.turns.length,
            fromStart: picked.fromStart,
            origin: picked.origin,
            historyError: (rec && rec.historyError) || '',
            historyBusy,
            everAnchored: cov.everAnchored,
            basis: cov.basis,
            inherited: !!cov.inherited,
            checkpoint: cov.checkpoint || 1,
            version: buildVersion(),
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
          // Ask the server first; only crawl the page if that route is shut.
          const viaServer = await syncHistory({ force: true });
          if (viaServer.ok) {
            reply({ ok: true, total: viaServer.count, complete: viaServer.complete, how: 'server' });
            break;
          }
          const out = await backfill();
          reply({ ...out, how: 'page', serverReason: viaServer.reason });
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
    TL.log.setEnabled(settings.debug !== false);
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
    TL.log.setEnabled(settings.debug !== false);
    TL.log.info(`v${buildVersion()} watching this tab`, {
      every: settings.every,
      layout: settings.logFormat,
      batterySaver: saving(),
      checkEvery: pollDelay() + 'ms'
    });
    TL.pill.onClick(() => placeAnchor({ automatic: false }));
    await switchChat();
    // A chat we've never seen needs its past before the first anchor fires.
    syncHistory({});
    watchDom();
    watchUrl();
    watchByPolling();
    await tidyStorageOccasionally();
    tick();
  })();
})();
