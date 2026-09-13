/* Throughline — memory keeper for Gemini
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */

/* Building the anchor file.
 *
 * Two layouts. `tagged` is the default: each exchange sits inside delimiters, so
 * a model can find the exact boundary of every turn even when the writing itself
 * contains things like "[12] ME:" or markdown headings — which roleplay prose
 * does constantly, and which a plain-text marker cannot survive. `plain` is the
 * older readable layout, kept for anyone who wants to eyeball the file.
 *
 * In both, the prose is written exactly as it came, never escaped or indented.
 * A file that alters the text is a file that quietly rewrites the story.
 */
(() => {
  const TL = (window.__throughline ||= {});

  const PREFIX = 'throughline-';

  const GUIDANCE = [
    'This file is the record of our conversation in this chat, written',
    'automatically as we went. If the earlier part of this conversation has',
    'fallen out of what you can see, this file is the authoritative version of it.',
    '',
    '1. Read it to reload the context. Do not summarise it back to me.',
    '2. Do not restart the conversation or re-introduce what we established.',
    '3. Keep every established fact, name, decision, character, place, and open',
    '   thread exactly as written here. Do not contradict the log, and do not',
    '   invent details it does not contain.',
    '4. The earliest entries bind you exactly as tightly as the latest ones.',
    '   Something set up at the very start is still true now unless a later entry',
    '   changed it. Age is not the same as being superseded, and detail you have',
    '   not seen recently has not expired.',
    '5. Hold the same tone, style, format, and point of view as the most recent',
    '   entries.',
    '6. Continue from the final entry as if no time had passed. My next message',
    '   follows on from it directly.',
    '',
    'If more than one of these files appears in this chat, the newest one wins.'
  ].join('\n');

  const COMPLETE_NOTE = 'Complete. Every exchange appears in full, from the very first.';
  const PARTIAL_NOTE = [
    'INCOMPLETE: this log may not reach the very beginning of the conversation.',
    'It starts at the earliest exchange available. Anything discussed before the',
    'first entry is not recorded here, so treat earlier context as missing rather',
    'than as never having happened, and ask me if something seems to be',
    'referenced but absent.'
  ].join('\n');

  function slug(s) {
    return (
      (s || 'chat')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'chat'
    );
  }

  function trimBody(body, limit) {
    if (body.length <= limit) return body;
    return body.slice(0, limit).replace(/\s+\S*$/, '') + ` … [${body.length - limit} characters trimmed]`;
  }

  /**
   * Fit the log inside a character budget.
   *
   * Off by default: nothing is shortened, ever. If it is switched on as a last
   * resort, the squeeze goes into the middle — the opening establishes who
   * everyone is, the recent turns carry the current scene, and both ends are
   * load-bearing.
   */
  function fit(turns, settings) {
    const untouched = () => turns.map((t) => ({ ...t, trimmed: false }));
    if (!settings.trimOlder) return untouched();

    const total = turns.reduce((n, t) => n + t.u.length + t.m.length, 0);
    if (total <= settings.charBudget) return untouched();

    const opening = Math.min(settings.keepOpening ?? 10, turns.length);
    const recent = Math.min(settings.keepVerbatim ?? 14, Math.max(0, turns.length - opening));
    const middleStart = opening;
    const middleEnd = turns.length - recent;
    if (middleEnd <= middleStart) return untouched();

    const protectedChars = turns
      .filter((_, i) => i < middleStart || i >= middleEnd)
      .reduce((n, t) => n + t.u.length + t.m.length, 0);

    const middleCount = middleEnd - middleStart;
    const remaining = Math.max(settings.charBudget - protectedChars, middleCount * 240);
    const perTurn = Math.max(240, Math.floor(remaining / middleCount));

    return turns.map((t, i) => {
      if (i < middleStart || i >= middleEnd) return { ...t, trimmed: false };
      const u = trimBody(t.u, Math.max(140, Math.floor(perTurn * 0.3)));
      const m = trimBody(t.m, Math.max(180, Math.floor(perTurn * 0.7)));
      return { ...t, u, m, trimmed: u !== t.u || m !== t.m };
    });
  }

  /** A rough identity for an exchange, used to line two lists up. */
  function signature(turn) {
    return (turn.u || '').slice(0, 120) + '\u0000' + (turn.m || '').slice(0, 120);
  }

  /**
   * Which record of the conversation to send.
   *
   * Server history is authoritative for the past — it starts at the true first
   * message — but it is a snapshot, and the page holds anything that has happened
   * since it was taken. Using history alone meant the count sat still while you
   * kept chatting, and the next anchor never came due.
   *
   * So the two are lined up on the last exchange they share, and the newer tail
   * from the page is carried across.
   */
  function source(rec) {
    const stored = TL.store.orderedTurns(rec).filter((t) => t.u || t.m);
    const page = (rec.page || []).filter((t) => t.u || t.m);
    const history = (rec.history || []).filter((t) => t.u || t.m);

    if (!history.length) {
      return { turns: stored, fromStart: !!rec.reachedStart, origin: 'page', pending: 0 };
    }
    if (!page.length) {
      return { turns: history, fromStart: !!rec.historyComplete, origin: 'history', pending: 0 };
    }

    // Where each exchange sits in the server's copy.
    const at = new Map();
    history.forEach((t, i) => at.set(signature(t), i));

    // The page is a window on the end of the conversation, so find the last thing
    // it shares with the server and line the two up there.
    let pageAt = -1;
    let histAt = -1;
    for (let i = page.length - 1; i >= 0; i--) {
      const found = at.get(signature(page[i]));
      if (found !== undefined) {
        pageAt = i;
        histAt = found;
        break;
      }
    }

    // Nothing in common. The page is always a window on the *end* of the
    // conversation, so whatever it holds came after everything the server told us
    // — which happens when several messages arrive before the next history fetch.
    // Ignoring them, as this used to, meant new messages stopped counting.
    if (pageAt === -1) {
      return {
        turns: history.concat(page),
        fromStart: !!rec.historyComplete,
        origin: 'history + page',
        pending: page.length,
        replaced: 0
      };
    }

    // Everything after the shared point is laid over the server's copy rather than
    // added to it. That distinction is the whole point: editing a message or
    // regenerating a reply *replaces* an exchange, and treating those as new is
    // what made the total creep past the real number.
    const tail = page.slice(pageAt + 1);
    const combined = history.slice(0, histAt + 1).concat(tail);
    const turns = combined.length >= history.length ? combined : history;
    const added = Math.max(0, turns.length - history.length);

    return {
      turns,
      fromStart: !!rec.historyComplete,
      origin: added ? 'history + page' : 'history',
      pending: added,
      replaced: Math.max(0, tail.length - added)
    };
  }

  /**
   * Did this exchange carry an anchor file?
   *
   * The history endpoint gives real filenames; the page reader writes a label
   * into the text. Either is enough to spot one.
   */
  function carriesAnchor(turn) {
    if (Array.isArray(turn.files) && turn.files.some((f) => /throughline-/i.test(String(f)))) return true;
    return /\[attached:[^\]]*memory anchor/i.test(turn.u || '');
  }

  /**
   * Where we stand: how much of the chat we hold, and how long since the last
   * anchor actually landed in it.
   *
   * The spacing is worked out from the conversation itself rather than from a
   * number we saved. That way it stays right when the log is rebuilt from the
   * server, when storage is cleared, when the chat was anchored from another
   * device, and when an attachment was removed before sending — all cases where
   * a saved counter would quietly drift.
   */
  function coverage(rec) {
    const picked = source(rec);
    const turns = picked.turns;
    const total = turns.length;

    let lastAnchorIndex = -1;
    let anchors = 0;
    const anchorsAt = [];
    for (let i = 0; i < total; i++) {
      if (!carriesAnchor(turns[i])) continue;
      lastAnchorIndex = i;
      anchors++;
      anchorsAt.push(i + 1);
    }

    // A checkpoint we can see is not necessarily a checkpoint this chat received.
    // Branching a conversation copies the earlier turns across, attachments and
    // all, so a branch inherits the parent's file. We have no way to know whether
    // its contents really came with it, and the two mistakes are not equally
    // costly: one surplus file costs a single upload, while wrongly assuming the
    // history is present costs the story. So a checkpoint is only trusted for
    // spacing once we have actually sent one in this chat ourselves.
    // Deliberately keyed on anchoredTotal, not anchoredOn. The latter is stamped
    // when a file is put in the composer, so merely attaching one in a branched
    // chat (and then taking it off again) would have been enough to start trusting
    // the inherited file. anchoredTotal is only ever set once a send is confirmed.
    const ours = typeof rec.anchoredTotal === 'number' && rec.anchoredTotal > 0;
    const inherited = lastAnchorIndex >= 0 && !ours;

    let since;
    let basis;
    if (lastAnchorIndex >= 0 && ours) {
      since = total - (lastAnchorIndex + 1);
      basis = 'conversation';
    } else if (inherited) {
      // Treat the whole branch as unlogged and send a fresh one. After that our
      // own record exists and normal counting takes over.
      since = total;
      basis = 'inherited';
    } else if (typeof rec.anchoredTotal === 'number') {
      // Only ever set once a file has actually gone out. A file merely sitting in
      // the composer must not shorten the count, because it can still be removed.
      // Nothing found in the chat, but we know we placed one — it may not have
      // been sent yet, so fall back to what we recorded.
      since = Math.max(0, total - rec.anchoredTotal);
      basis = 'recorded';
    } else {
      // No anchor has ever been placed here. Every exchange is unanchored.
      since = total;
      basis = 'never';
    }

    return {
      turns,
      total,
      since,
      lastAnchorIndex,
      anchors,
      anchorsAt,
      checkpoint: anchors + 1,
      basis,
      inherited,
      // An inherited file does not count as this chat having been anchored.
      everAnchored: (lastAnchorIndex >= 0 && ours) || typeof rec.anchoredTotal === 'number',
      fromStart: picked.fromStart,
      origin: picked.origin,
      pending: picked.pending || 0,
      replaced: picked.replaced || 0
    };
  }

  /* ------------------------------------------------------------ tagged form */

  const attr = (v) =>
    String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  /**
   * Pick tag names the conversation cannot accidentally close.
   *
   * If the writing happens to contain "</me>", a reader would stop the turn
   * early, so in that case every tag gets a short random suffix and the header
   * says what it is.
   */
  function chooseTags(bodies) {
    const base = { t: 't', me: 'me', you: 'you', root: 'log' };
    const clash = (names) =>
      bodies.some((b) =>
        Object.values(names).some((n) => b.includes('</' + n + '>') || b.includes('<' + n + '>'))
      );
    if (!clash(base)) return { names: base, suffix: '' };
    for (let i = 0; i < 8; i++) {
      const suffix = '-' + Math.random().toString(36).slice(2, 6);
      const names = { t: 't' + suffix, me: 'me' + suffix, you: 'you' + suffix, root: 'log' + suffix };
      if (!clash(names)) return { names, suffix };
    }
    return { names: base, suffix: '' };
  }

  function buildTagged(shaped, meta) {
    const bodies = shaped.flatMap((t) => [t.u || '', t.m || '']);
    const { names, suffix } = chooseTags(bodies);
    const out = [];

    out.push(
      `<${names.root} format="throughline/1"` +
        ` chat="${attr(meta.title)}"` +
        ` checkpoint="${meta.checkpoint}"` +
        ` exchanges="${shaped.length}"` +
        ` reaches-start="${meta.fromStart ? 'true' : 'false'}"` +
        ` written="${meta.written}">`
    );
    out.push('');
    out.push('<read-first>');
    out.push(GUIDANCE);
    out.push('');
    out.push(`This is checkpoint ${meta.checkpoint} in this conversation.`);
    out.push(meta.fromStart ? COMPLETE_NOTE : PARTIAL_NOTE);
    if (meta.trimmedCount) {
      out.push('');
      out.push(
        `${meta.trimmedCount} entries from the middle are shortened to keep this file a workable ` +
          'size. The opening and recent exchanges are complete.'
      );
    }
    out.push('');
    out.push(
      `Layout: each exchange is one <${names.t} n="N"> block containing <${names.me}> ` +
        `(what I said) then <${names.you}> (what you said). Text inside is verbatim and unescaped.`
    );
    if (suffix) {
      out.push(
        `Note: tag names carry the suffix "${suffix}" because the conversation itself contains ` +
          'text that looks like a tag.'
      );
    }
    out.push('</read-first>');

    if (meta.notes) {
      out.push('');
      out.push('<standing-notes>');
      out.push('These always apply, at every point in the conversation.');
      out.push('');
      out.push(meta.notes);
      out.push('</standing-notes>');
    }

    out.push('');
    shaped.forEach((t, i) => {
      out.push(`<${names.t} n="${i + 1}">`);
      if (t.u) {
        out.push(`<${names.me}>`);
        out.push(t.u);
        out.push(`</${names.me}>`);
      }
      if (t.m) {
        out.push(`<${names.you}>`);
        out.push(t.m);
        out.push(`</${names.you}>`);
      }
      out.push(`</${names.t}>`);
    });

    out.push('');
    out.push(`</${names.root}>`);
    out.push('');
    out.push('Continue from the final entry above.');
    return out.join('\n');
  }

  /* ------------------------------------------------------------- plain form */

  function buildPlain(shaped, meta) {
    const out = [];
    out.push('================================================================');
    out.push('CONVERSATION LOG — read this before replying');
    out.push('================================================================');
    out.push('');
    out.push(GUIDANCE);
    out.push('');
    out.push('Chat: ' + meta.title);
    out.push('Checkpoint: ' + meta.checkpoint);
    out.push('Exchanges in this log: ' + shaped.length);
    out.push('Written: ' + meta.writtenLocal);
    out.push(meta.fromStart ? COMPLETE_NOTE : PARTIAL_NOTE);
    if (meta.trimmedCount) {
      out.push(
        `Note: ${meta.trimmedCount} entries from the middle of the conversation are shortened to ` +
          'keep this file a workable size. The opening exchanges and the recent ones are complete.'
      );
    }
    out.push('');

    if (meta.notes) {
      out.push('--- STANDING NOTES (these always apply) ---');
      out.push('');
      out.push(meta.notes);
      out.push('');
    }

    out.push('--- LOG ---');
    out.push('');
    shaped.forEach((t, i) => {
      const n = i + 1;
      if (t.u) {
        out.push(`[${n}] ME:`);
        out.push(t.u);
        out.push('');
      }
      if (t.m) {
        out.push(`[${n}] YOU:`);
        out.push(t.m);
        out.push('');
      }
    });
    out.push('--- END OF LOG — continue from here ---');
    return out.join('\n');
  }

  /* ------------------------------------------------------------------ entry */

  function build(rec, settings, title) {
    const picked = source(rec);
    const shaped = fit(picked.turns, settings);
    // Which checkpoint this is, counted from the anchors already in the chat, so
    // the files sort and read in order and a missing one is obvious.
    const checkpoint = picked.turns.filter(carriesAnchor).length + 1;
    const now = new Date();
    const meta = {
      checkpoint,
      title: title || rec.title || 'Untitled chat',
      fromStart: picked.fromStart,
      trimmedCount: shaped.filter((t) => t.trimmed).length,
      notes: (settings.notes || '').trim(),
      written: now.toISOString(),
      writtenLocal: now.toLocaleString()
    };
    const text = settings.logFormat === 'plain' ? buildPlain(shaped, meta) : buildTagged(shaped, meta);
    return {
      text,
      count: shaped.length,
      checkpoint,
      fromStart: picked.fromStart,
      origin: picked.origin,
      pending: picked.pending || 0
    };
  }

  /** e.g. throughline-c04-royal-palace-67-exchanges.txt */
  function fileName(rec, settings, title, count, checkpoint) {
    const c = 'c' + String(checkpoint || 1).padStart(2, '0');
    return `${PREFIX}${c}-${slug(title || rec.title)}-${count}-exchanges.${settings.extension}`;
  }

  function toFile(rec, settings, title) {
    const built = build(rec, settings, title);
    const name = fileName(rec, settings, title, built.count, built.checkpoint);
    const type = settings.extension === 'md' ? 'text/markdown' : 'text/plain';
    return { ...built, file: new File([built.text], name, { type }), name };
  }

  TL.anchor = { PREFIX, build, toFile, fileName, slug, source, chooseTags, coverage, carriesAnchor, signature };
})();
