/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */
/* Throughline — the loop
 *
 * Watch the chat, write every finished exchange down, and once enough have gone
 * by, put the log back into the composer so the next message carries it.
 */
(() => {
  const TL = (window.__throughline ||= {});
  // Firefox's own promise-based API when it's there, Chrome's otherwise.
  const EXT = globalThis.browser || globalThis.chrome;
  if (TL.started || !TL.site) return;
  TL.started = true;
  const SITE = TL.site;

  // A logger is a convenience, never a dependency: if it isn't loaded, calls
  // become no-ops rather than exceptions.
  TL.log = TL.log || {
    setEnabled() {}, info() {}, warn() {}, error() {},
    start() {}, done() {}, since: () => 0, table() {}, get enabled() { return false; }
  };


  // A new chat has no address yet; its turns wait under this key until it does.
  const PENDING = SITE.pendingKey;
  // ChatGPT and Claude give every message its own id, which lets an edit be
  // recognised as a branch. Gemini keeps the merge it has always used.
  const BRANCH_AWARE = SITE.id !== 'gemini';
  const SETTLE_MS = 1400;   // quiet period before we treat a reply as finished
  const SAVE_MS = 2000;

  let settings = { ...TL.store.DEFAULTS };
  let cid = null;     // storage key for this chat
  let rawId = null;   // the site's own id, which its history endpoint wants
  let rec = null;
  let chatGeneration = 0; // changes even when a later navigation returns to this chat
  let dirty = false;
  let attaching = false;
  let backfilling = false;
  let lastAttemptAt = 0;
  let failedAttempts = 0;
  // Set when an automatic attach couldn't be confirmed; see maybeAnchor.
  let autoPaused = false;
  let pausedLayout = null;
  let coveredByOtherTab = 0;
  let readNeeded = true;
  let lastReadAt = 0;
  let lastRecoveryAt = -Infinity;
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

  /** Exchanges between checkpoints on this site. */
  const automaticOn = () => settings.enabled && settings.autoAttach !== false && settings.autoBy?.[SITE.id] !== false;
  const every = () => TL.store.everyFor(settings, SITE.id);

  function debounce(fn, ms) {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  /* ---------------------------------------------------------------- state */

  async function switchChat() {
    const raw = TL.dom.conversationId();
    const id = raw ? SITE.storageKey(raw) : PENDING;
    if (id === cid) return;
    chatGeneration++;
    readNeeded = true;
    lastRecoveryAt = -Infinity;
    if (dirty && cid && rec) await persist();

    // A fresh chat starts life without an id; carry those turns over once it lands.
    if (cid === PENDING && id !== PENDING) {
      const moved = await TL.store.rename(PENDING, id);
      cid = id;
      rawId = raw;
      rec = moved || (await TL.store.loadChat(id));
      // We watched this one from its opening message, so we know we have it all.
      rec.reachedStart = true;
      dirty = true;
      TL.log.info('new chat got its address', { id: raw, kept: rec.order.length, continuing: !!rec.carry });
    } else {
      cid = id;
      rawId = raw;
      if (id === PENDING && !TL.dom.hasTurns()) {
        // A blank new-chat page. Whatever an abandoned draft left behind must not
        // leak into this one; a chat you just chose to continue from is kept.
        rec = await TL.store.freshPending(id);
      } else {
        rec = await TL.store.loadChat(id);
      }
      TL.log.info('chat opened', { site: SITE.id, id: raw || 'new chat', kept: rec.order.length, history: (rec.history || []).length });
      // An empty chat we're seeing from scratch also starts at the beginning.
      if (!rec.order.length && !TL.dom.hasTurns()) {
        rec.reachedStart = true;
      }
    }
    rec.provider = SITE.id;
    rec.title = TL.dom.chatTitle();
    statsStale = true;
    historyTries = 0;
    autoPaused = false;
    coveredByOtherTab = 0;
    lastAttemptAt = 0;
    failedAttempts = 0;
    TL.attach.forgetPlaced();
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
      return EXT.runtime.getManifest().version;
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
      waiting: TL.attach.waiting(),
      paused: autoPaused,
      manual: !automaticOn(),
      every: every(),
      enabled: settings.enabled,
      visible: settings.showPill
    });
  }

  /* ------------------------------------------------------------- capturing */

  async function readPage() {
    if (!rec) return;
    const incoming = TL.dom.readTurns(TL.store.fingerprints(rec));
    const recovering = incoming.some((t) => t.id.startsWith('adaptive:'));
    const seen = TL.layout ? TL.layout.alignTurns(incoming, rec) : incoming;
    if (!seen.length) {
      if (rawId && TL.dom.needsHistory?.() && !historyBusy && Date.now() - lastRecoveryAt >= 60000) {
        lastRecoveryAt = Date.now();
        void syncHistory({});
      }
      return;
    }
    const before = counts().logged;
    const merged = TL.store.mergeInto(rec, seen, { branchAware: BRANCH_AWARE && !recovering && !rec.order.some((id) => id.startsWith('adaptive:')) });
    const changed = merged.changed;
    delete merged.changed;
    merged.title = TL.dom.chatTitle();
    // A snapshot of what the page shows right now, which is what the count is
    // measured against. Edits and regenerations change this; the accumulated
    // store cannot, which is why it drifted.
    merged.page = seen.map((t) => {
      const stored = merged.turns[t.id] || {};
      return { id: t.id, u: stored.u || '', m: stored.m || '' };
    });
    rec = merged;
    statsStale = true;
    // Recheck pending evidence without clearing the retry cooldown.
    if (TL.dom.attachmentCount() === 0 && !TL.common.ourFileVisible()) {
      TL.attach.forgetPlaced();
    }
    // A checkpoint turned up in the chat itself, so the one we couldn't confirm
    // was sent after all. Automatic checkpoints can carry on.
    if (autoPaused && counts().since === 0) {
      autoPaused = false;
      TL.log.info('a checkpoint reached the chat, automatic checkpoints resume');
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

  /**
   * One check of the page: which chat, what's new, whether a checkpoint is due.
   *
   * The page-change watcher and the poll both ask for this, and left alone they
   * could run at the same moment, each loading and saving the chat over the
   * other. So checks go through here one at a time; a request that arrives
   * while one is running just asks for one more pass after it.
   */
  let checking = null;
  let checkAgain = false;

  /*
   * After the extension is updated or reloaded, this copy keeps running in tabs
   * that were already open, but the browser cuts it off: every storage call
   * fails. Browsers don't load the new version into those tabs, so the right
   * thing is to stop quietly and ask for a refresh, rather than poll and fail
   * every few seconds while saving nothing.
   */
  let retired = false;
  let domObserver = null;
  const readId = () => {
    try {
      return EXT.runtime && EXT.runtime.id;
    } catch (_) {
      return undefined;
    }
  };
  // Only an id that was there and then vanished means we were cut off; a
  // browser that never provides one keeps working as normal.
  const hadId = !!readId();
  function stillConnected() {
    return !hadId || !!readId();
  }
  function retire() {
    if (retired) return;
    retired = true;
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
    if (domObserver) domObserver.disconnect();
    try {
      TL.pill.say('<b>Throughline was updated.</b> Refresh this tab to keep logging. Nothing already saved is lost.', {
        warn: true,
        ms: 60 * 60 * 1000
      });
    } catch (_) {
      /* the page may be going away */
    }
  }

  async function check() {
    if (retired || document.hidden) return;
    if (!stillConnected()) return retire();
    if (checking) {
      checkAgain = true;
      return checking;
    }
    checking = (async () => {
      try {
        do {
          checkAgain = false;
          await switchChat();
          if (!settings.enabled) {
            paint();
            continue;
          }
          const now = Date.now();
          // Mutation-driven reads with an occasional sweep for silent changes.
          if (readNeeded || now - lastReadAt >= (saving() ? 90000 : 45000)) {
            readNeeded = false;
            lastReadAt = now;
            await readPage();
          }
          await maybeAnchor();
        } while (checkAgain);
      } catch (err) {
        if (!stillConnected() || /context invalidated/i.test(String(err && err.message))) retire();
        else TL.log.error('check failed', err && err.message);
      } finally {
        checking = null;
      }
    })();
    return checking;
  }

  const tick = debounce(check, SETTLE_MS);

  // An async operation belongs to the chat that requested it. The address can
  // change before the debounced page check has loaded that chat, so checking
  // only cid is not enough. A generation also catches leaving and returning.
  function chatScope() {
    const key = cid;
    const raw = rawId;
    const path = location.pathname;
    const generation = chatGeneration;
    return () => key === cid && raw === rawId && generation === chatGeneration &&
      path === location.pathname && raw === TL.dom.conversationId();
  }

  const chatChanged = () => ({ ok: false, cancelled: true, reason: 'chat changed' });

  /* ---------------------------------------------------------------- history */

  let historyBusy = false;
  let historyTries = 0;
  const HISTORY_TTL = 20000; // don't re-ask the server more than once per 20s
  const HISTORY_RETRIES = 4;

  /**
   * Ask the site for the conversation from its first message.
   *
   * This is what makes a chat you joined late still come out whole, so it runs
   * as soon as we see a chat and again before every anchor.
   */
  async function syncHistory({ force = false, report, ttl } = {}) {
    if (historyBusy || !rec || !cid || cid === PENDING || !rawId) return { ok: false, reason: 'not ready' };
    const fresh = rec.historyAt && Date.now() - rec.historyAt < (ttl || HISTORY_TTL);
    if (fresh && !force) return { ok: true, cached: true, count: (rec.history || []).length };

    const stillHere = chatScope();
    if (!stillHere()) return chatChanged();
    historyBusy = true;
    try {
      TL.log.start('history');
      // The chat may have changed while we waited; only the one asked about counts.
      const asked = cid;
      const got = await TL.history.fetchAll(rawId, report);
      if (!stillHere()) return chatChanged();
      if (got.ok && Array.isArray(got.turns) && got.turns.length) {
        if (got.title && (!rec.title || rec.title === 'Untitled chat')) rec.title = got.title;
        historyTries = 0;
        rec.historyError = '';
        TL.log.done('history',
          `loaded whole chat from the server — ${got.turns.length} exchanges over ${got.pages} page(s)`,
          { reachesStart: !!got.complete });
        rec.history = got.turns;
        rec.historyComplete = !!got.complete;
        rec.historyAt = Date.now();
        statsStale = true;
        await TL.store.saveHistory(asked, got.turns, got.complete);
        if (!stillHere()) return chatChanged();
        dirty = true;
        await persist();
        if (!stillHere()) return chatChanged();
        paint();
        return { ok: true, count: got.turns.length, complete: !!got.complete };
      }
      // Remember that it didn't work so the UI can be honest about coverage.
      rec.historyAt = Date.now();
      rec.historyError = got.reason || 'unavailable';
      // A fallback, not a fault, so it is reported as information rather than as a
      // warning the browser lists on the extension's Errors page.
      TL.log.info(`server history unavailable (${rec.historyError}), using the page instead`);
      paint();
      // An existing chat is exactly the case that needs this to succeed, so
      // keep trying for a while — the page may still have been booting.
      if (++historyTries <= HISTORY_RETRIES) {
        const wait = 2000 * historyTries;
        setTimeout(() => { if (stillHere() && !document.hidden) syncHistory({ force: true }); }, wait);
      }
      return { ok: false, reason: rec.historyError };
    } finally {
      historyBusy = false;
    }
  }

  /* -------------------------------------------------------------- anchoring */

  async function maybeAnchor() {
    if (attaching || backfilling || !automaticOn()) return;
    if (Date.now() - startedAt < SETTLE_IN_MS) return;
    const { since, logged, everAnchored } = counts();
    if (!logged || since < every() || (coveredByOtherTab && logged - coveredByOtherTab < every()) || document.hidden || !document.hasFocus() || !TL.dom.composer() || TL.dom.isStreaming()) return;

    // Something is already waiting in the composer, so don't pile another on
    // top. Any Throughline file on the page counts, whatever the site's layout.
    if (TL.dom.attachmentCount() > 0 || TL.common.ourFileVisible()) return;

    // After an automatic attach that couldn't be confirmed, stop. The file may
    // well have gone up anyway, and trying again on a timer is how a layout
    // change turns into a stream of duplicate uploads. Tapping the pill retries.
    if (autoPaused && (pausedLayout === null || pausedLayout === TL.dom.layoutEpoch?.())) return;

    // Once due, the threshold stays crossed until the anchor is actually sent, so
    // without a pause between attempts this would fire on every single check.
    // Repeated failures back off further rather than hammering the composer.
    const wait = failedAttempts ? Math.min(60000 * failedAttempts, 300000) : 45000;
    if (Date.now() - lastAttemptAt < wait) return;

    // When a chat has never been anchored, `since` is its whole length — so a
    // chat that was already long when we arrived crosses the threshold on the
    // first look and gets its log straight away, with no special case needed.
    const cov = TL.anchor.coverage(rec);
    TL.log.info(
      `checkpoint due — ${since} exchanges since the last one (every ${every()})`,
      { total: cov.total, checkpointsFound: cov.anchors, atExchanges: cov.anchorsAt, basis: cov.basis }
    );
    await placeAnchor({ automatic: true, reason: everAnchored ? 'due' : 'first' });
  }

  async function placeAnchor({ automatic, reason }) {
    if (attaching || !rec) return { ok: false, reason: 'busy' };
    const stillHere = chatScope();
    if (!stillHere()) return chatChanged();
    attaching = true;
    let lease;
    try {
      // Top up from the server first; a stale anchor is a forgetful anchor. A
      // short window, so a reply regenerated a moment ago goes out as it is now.
      await syncHistory({ ttl: 6000 });
      if (!stillHere()) return chatChanged();
      // The server records every file that was sent, so with fresh history in
      // hand, look again. If a checkpoint already reached the chat (one the page
      // didn't show us), attaching another would only be a duplicate.
      if (automatic) {
        statsStale = true;
        if (counts().since < every()) {
          TL.log.info('the server shows a checkpoint is already in the chat, not attaching another');
          paint();
          return { ok: false, reason: 'already in the chat' };
        }
      }
      const built = TL.anchor.toFile(rec, settings, rec.title);
      if (!built.count) return { ok: false, reason: 'nothing logged yet' };

      if (TL.attach.waiting()) {
        TL.pill.say('A checkpoint is already in your message box. Remove it first to replace it.');
        return { ok: true, how: 'already there' };
      }
      if (TL.common.ourFileVisible()) {
        TL.pill.say('Check the existing upload before trying again.', { warn: true });
        return { ok: false, unconfirmed: true, reason: 'Check the existing upload.' };
      }

      if (TL.lease) {
        lease = await TL.lease.acquire(automatic);
        if (!stillHere()) return chatChanged();
        if (!lease) return { ok: false, deferred: true, reason: 'another tab is active or attaching' };
      }
      // Read the last checkpoint while holding the browser-wide lease.
      // A copy of this chat may have attached while we were syncing history.
      if (automatic && cid) {
        const onDisk = await TL.store.loadChat(cid);
        if (!stillHere()) return chatChanged();
        if (onDisk.anchoredOn && onDisk.anchoredOn > (rec.anchoredOn || 0)) {
          rec.anchoredOn = onDisk.anchoredOn;
          rec.anchoredTotal = onDisk.anchoredTotal;
          statsStale = true;
          coveredByOtherTab = onDisk.anchoredTotal || 0;
          if (onDisk.anchoredTotal >= built.own || counts().since < every()) {
            return { ok: false, reason: 'another tab just anchored' };
          }
        }
      }
      if (automatic) {
        if (!automaticOn() || counts().since < every() || TL.dom.isStreaming() || TL.dom.attachmentCount() || TL.common.ourFileVisible()) {
          return { ok: false, deferred: true, reason: 'composer is busy' };
        }
        lastAttemptAt = Date.now();
      }
      // Recheck after async focus negotiation, including lazy mobile menus.
      const check = async () => (!lease || await lease.check()) &&
        (!automatic || (automaticOn() && counts().since >= every() &&
          !TL.dom.isStreaming() && !TL.dom.attachmentCount() && !TL.common.ourFileVisible()));
      // A fresh local marker survives middle truncation. Downloads keep their readable names.
      const marker = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0');
      const upload = new File([built.file], built.name.replace(/(\.[^.]+)$/, `-tl${marker}$1`), { type: built.file.type });
      const result = await TL.attach.attach(upload, check);
      if (result.deferred) {
        if (automatic) lastAttemptAt = 0;
        return result;
      }
      if (!stillHere()) return chatChanged();
      if (result.cancelled) return result;
      if (result.ok) {
        autoPaused = false;
        failedAttempts = 0;
        rec.anchoredAt = counts().logged;
        // What the file covers of this chat, which is what the next anchor is
        // measured against. A carried-over transcript is not part of the count.
        rec.anchoredTotal = built.own;
        rec.anchoredOn = Date.now();
        statsStale = true;
        dirty = true;
        await persist();
        if (!stillHere()) return chatChanged();
        paint();
        TL.log.info(`checkpoint ${built.checkpoint} on your next message`, {
          file: built.name, exchanges: built.count, via: result.how, ms: result.ms
        });
        if (result.how === 'already there') {
          TL.pill.say('<b>An anchor is already on your next message.</b> Type as normal and send.');
        } else TL.pill.say(
          reason === 'carry'
            ? `<b>Earlier chat attached.</b> All ${built.count} exchanges from ` +
              `${escapeHtml((rec.carry && rec.carry.title) || 'the other chat')} are on your next message — ` +
              `type as normal and send, and ${SITE.label} picks up where it left off.`
            : reason === 'first'
            ? `<b>Memory anchor attached.</b> This chat had no log yet, so all ${built.count} ` +
              `exchanges are on your next message — type as normal and send.`
            : `<b>Memory anchor attached.</b> ${built.count} exchanges are on your next message — ` +
              `type as normal and send.`
        );
      } else {
        failedAttempts++;
        if (automatic) {
          autoPaused = true;
          // An attempt that may have been received stays paused until a sent
          // checkpoint is seen. A definitive miss can recover on a new layout.
          pausedLayout = result.unconfirmed ? null : TL.dom.layoutEpoch?.() ?? null;
          TL.log.warn('automatic checkpoints paused for this chat: the attach could not be confirmed', { tried: result.tried });
        }
        TL.pill.say(
          automatic
            ? `<b>Couldn't confirm the file attached.</b> Check your message box: if it's there, just send. ` +
              `Automatic checkpoints are paused for this chat so nothing gets uploaded twice. Tap this pill to try again.`
            : `<b>Couldn't attach the file.</b> Tried ${(result.tried || []).join(', ') || 'every route'}. ` +
              `The log is safe. Open Throughline, use “Save a copy”, then drag it in.`,
          { warn: true, ms: 15000 }
        );
        paint();
      }
      return { ...result, count: built.count, name: built.name };
    } finally {
      lease?.release();
      attaching = false;
    }
  }

  function escapeHtml(t) {
    return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }

  /**
   * Continue another chat here, on this site or any other.
   *
   * The other chat's whole record is copied into this one and attached at once,
   * so the first message here carries the story so far. It also rides along at
   * the top of every checkpoint this chat sends later, numbered as the opening
   * exchanges, so nothing from before the move can fall out of view.
   */
  async function carryFrom(fromKey) {
    if (!rec) return { ok: false, reason: 'not ready' };
    if (!fromKey || fromKey === cid) return { ok: false, reason: 'pick a different chat' };
    const stillHere = chatScope();
    if (!stillHere()) return chatChanged();
    if (attaching || TL.attach.waiting() || TL.common.ourFileVisible()) {
      return { ok: false, reason: 'Remove the current checkpoint before continuing another chat.' };
    }
    const destination = cid;
    const src = await TL.store.loadChat(fromKey);
    if (!stillHere()) return chatChanged();
    // Its own earlier chat comes too, so a chain of moves keeps the whole story.
    const own = TL.anchor.source(src).turns.map((t) => ({ u: t.u || '', m: t.m || '' }));
    const turns = (src.carried || []).map((t) => ({ u: t.u || '', m: t.m || '' })).concat(own);
    if (!turns.length) return { ok: false, reason: 'that chat has nothing logged' };
    rec.carry = {
      from: fromKey,
      provider: src.provider || 'gemini',
      title: src.title || 'Untitled chat',
      count: turns.length,
      at: Date.now()
    };
    rec.carried = turns;
    // The story's notes come with it, unless this chat already has its own.
    if (src.notes && !(rec.notes || '').trim()) rec.notes = src.notes;
    await TL.store.saveCarry(destination, turns);
    if (!stillHere()) return chatChanged();
    statsStale = true;
    dirty = true;
    await persist();
    if (!stillHere()) return chatChanged();
    TL.log.info('continuing from another chat', { from: fromKey, site: rec.carry.provider, exchanges: turns.length });
    return placeAnchor({ automatic: false, reason: 'carry' });
  }

  async function dropCarry() {
    if (!rec) return { ok: false };
    const stillHere = chatScope();
    if (!stillHere()) return chatChanged();
    rec.carry = null;
    rec.carried = [];
    if (cid) await TL.store.dropCarry(cid);
    if (!stillHere()) return chatChanged();
    dirty = true;
    await persist();
    return stillHere() ? { ok: true } : chatChanged();
  }

  /* --------------------------------------------------------------- backfill */

  async function backfill(report) {
    if (backfilling) return { ok: false, reason: 'already running' };
    const stillHere = chatScope();
    if (!stillHere()) return chatChanged();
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
        if (!stillHere()) return chatChanged();
        await readPage();
        if (!stillHere()) return chatChanged();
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
      if (!stillHere()) return chatChanged();
      return { ok: true, total: rec.order.length };
    } finally {
      // Sites reuse their scroll container between chats. Do not move the new
      // conversation after the old crawl has been cancelled.
      if (stillHere() && scroller.isConnected) scroller.scrollTop = resting || scroller.scrollHeight;
      backfilling = false;
      if (stillHere()) paint();
    }
  }

  /* ---------------------------------------------------------------- wiring */

  /**
   * Watch the whole document, not just the chat container.
   *
   * Sites replace the scroll container when you switch chats, and an observer
   * pointed at the old one silently stops reporting — which looks exactly like
   * the extension having died. Watching the document costs a few more callbacks,
   * but the work behind them is debounced and fingerprinted, so it's cheap.
   */
  function watchDom() {
    const observer = (domObserver = new MutationObserver((records) => {
      if (document.hidden || !settings.enabled) return;
      const editor = TL.dom.cachedEditor?.();
      if (records.every(({ target, type }) => (editor?.contains(target) && type !== 'attributes') ||
        target.parentElement?.closest('#throughline-marker') || target.id === 'throughline-marker')) return;
      readNeeded = true;
      lastChangeAt = Date.now(); // activity, so keep checking briskly
      tick();
    }));
    // Text and semantic state can change without replacing a message node.
    // The debounced check reads only once the stream quiets down.
    observer.observe(document.body, {
      childList: true, characterData: true, subtree: true, attributes: true,
      attributeFilter: ['hidden', 'aria-hidden', 'aria-busy', 'data-state', 'data-is-streaming', 'data-talvt-turn-state',
        'data-upload-state', 'data-filename', 'data-file-name', 'aria-invalid', 'readonly', 'aria-readonly']
    });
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
        if (!document.hidden && settings.enabled && !backfilling && !attaching) await check();
      } catch (err) {
        TL.log.error('check failed', err && err.message);
      } finally {
        if (!retired) pollTimer = setTimeout(run, pollDelay());
      }
    };
    pollTimer = setTimeout(run, pollDelay());

    // Come straight back to life when the tab is looked at again.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || retired) return;
      readNeeded = true;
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
    // These sites change chats without loading a page. A content script can't
    // see the site's own pushState calls (it runs in a separate world), but the
    // Navigation API reports them to every world, so a chat switch is noticed
    // at once. Browsers without it fall back on the poll, which re-reads the
    // address on every pass.
    const resized = debounce(() => {
      if (document.hidden || retired) return;
      TL.dom.invalidateLayout?.();
      readNeeded = true;
      tick();
    }, 250);
    window.addEventListener('resize', resized);
    window.addEventListener('focus', () => { readNeeded = true; tick(); });
    const nav = globalThis.navigation;
    if (nav && typeof nav.addEventListener === 'function') {
      nav.addEventListener('currententrychange', () => setTimeout(check, 50));
    }
    window.addEventListener('popstate', () => setTimeout(check, 50));
  }

  EXT.runtime.onMessage.addListener((msg, _sender, reply) => {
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
            onGemini: SITE.id === 'gemini',
            site: SITE.id,
            siteLabel: SITE.label,
            key: cid,
            every: every(),
            carry: rec && rec.carry ? { ...rec.carry } : null,
            waiting: TL.attach.waiting(),
            autoPaused,
            chatNotes: (rec && rec.notes) || '',
            canType: !!TL.dom.composer(),
            willSend: picked.turns.length,
            fromStart: picked.fromStart,
            origin: picked.origin,
            historyError: (rec && rec.historyError) || '',
            historyBusy,
            everAnchored: cov.everAnchored,
            basis: cov.basis,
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
          if (!rec) { reply({ ok: false, reason: 'nothing logged yet' }); break; }
          const built = TL.anchor.toFile(rec, settings, rec.title);
          if (!built.count) { reply({ ok: false, reason: 'nothing logged yet' }); break; }
          TL.attach.download(built.text, built.name, built.file.type);
          reply({ ok: true, name: built.name, count: built.count });
          break;
        }
        case 'backfill': {
          // Ask the server first; only crawl the page if that route is shut.
          const viaServer = await syncHistory({ force: true });
          if (viaServer.cancelled) { reply(viaServer); break; }
          if (viaServer.ok) {
            reply({ ok: true, total: viaServer.count, complete: viaServer.complete, how: 'server' });
            break;
          }
          const out = await backfill();
          reply({ ...out, how: 'page', serverReason: viaServer.reason });
          break;
        }
        case 'insertText': {
          const out = await TL.attach.insertText(String((msg && msg.text) || ''));
          TL.log.info(out.ok ? `prompt put in the message box (${out.how})` : `could not put the prompt in: ${out.reason}`);
          reply(out);
          break;
        }
        case 'downloadText': {
          TL.attach.download(String((msg && msg.text) || ''), String((msg && msg.name) || 'throughline-log.txt'), 'text/plain');
          reply({ ok: true });
          break;
        }
        case 'setChatNotes': {
          if (!rec) { reply({ ok: false }); break; }
          rec.notes = String((msg && msg.text) || '').slice(0, 20000);
          dirty = true;
          await persist();
          reply({ ok: true });
          break;
        }
        case 'carryFrom': {
          reply(await carryFrom(msg.from));
          break;
        }
        case 'dropCarry': {
          reply(await dropCarry());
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

  EXT.storage.onChanged.addListener((changes, area) => {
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
    const got = await EXT.storage.local.get('prunedOn');
    if (got.prunedOn && Date.now() - got.prunedOn < DAY) return;
    await TL.store.prune(settings.maxConversations);
    await EXT.storage.local.set({ prunedOn: Date.now() });
  }

  (async function start() {
    settings = await TL.store.getSettings();
    TL.log.setEnabled(settings.debug !== false);
    TL.log.info(`v${buildVersion()} watching this ${SITE.label} tab`, {
      every: every(),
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
