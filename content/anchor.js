/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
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
  const C = TL.common;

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
   * The same identity with formatting taken out. The page and the server can
   * render one reply slightly differently (a stray asterisk, a quote mark), and
   * an exact match then fails; letters and digits alone survive that.
   */
  const bare = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/\[attached:[^\]]*\]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, '');
  const looseSig = (t) => bare(t.u).slice(0, 80) + '|' + bare(t.m).slice(0, 80);
  const userSig = (t) => {
    const u = bare(t.u);
    return u.length >= 12 ? u.slice(0, 160) : '';
  };

  /**
   * Where a page exchange sits in the server's copy, or undefined.
   *
   * Tried in order of certainty: the message id, which ChatGPT and Claude share
   * between page and server; the exact text; the text without formatting; and
   * finally your own words alone, as long as they are distinctive and appear only
   * once, which covers a reply the server caught mid-stream.
   */
  function locator(history) {
    const byId = new Map();
    const exact = new Map();
    const loose = new Map();
    const byUser = new Map();
    const repeated = new Set();
    history.forEach((t, i) => {
      if (t.id) byId.set(t.id, i);
      exact.set(signature(t), i);
      loose.set(looseSig(t), i);
      const su = userSig(t);
      if (su) {
        if (byUser.has(su)) repeated.add(su);
        byUser.set(su, i);
      }
    });
    return (t) => {
      if (t.id && byId.has(t.id)) return byId.get(t.id);
      let at = exact.get(signature(t));
      if (at !== undefined) return at;
      at = loose.get(looseSig(t));
      if (at !== undefined) return at;
      const su = userSig(t);
      if (su && !repeated.has(su)) return byUser.get(su);
      return undefined;
    };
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

    const find = locator(history);

    // The page is a window on the end of the conversation, so find the last thing
    // it shares with the server and line the two up there.
    let pageAt = -1;
    let histAt = -1;
    for (let i = page.length - 1; i >= 0; i--) {
      const found = find(page[i]);
      if (found !== undefined) {
        pageAt = i;
        histAt = found;
        break;
      }
    }

    // Nothing in common. The page is always a window on the *end* of the
    // conversation, so whatever it holds came after everything the server told us
    // — which happens when several messages arrive before the next history fetch.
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
    const head = history.slice(0, histAt + 1);
    // If the server caught the shared exchange before its reply had finished, the
    // page has the finished reply.
    const shared = page[pageAt];
    if (shared.m && !head[histAt].m) head[histAt] = { ...head[histAt], m: shared.m };
    const tail = page.slice(pageAt + 1);
    const combined = head.concat(tail);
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

    let since;
    let basis;
    if (lastAnchorIndex >= 0) {
      since = total - (lastAnchorIndex + 1);
      basis = 'conversation';
    } else if (typeof rec.anchoredTotal === 'number') {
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
      everAnchored: lastAnchorIndex >= 0 || typeof rec.anchoredTotal === 'number',
      fromStart: picked.fromStart,
      origin: picked.origin,
      pending: picked.pending || 0,
      replaced: picked.replaced || 0
    };
  }

  /* ---------------------------------------------------------- file helpers */

  const SITE_LABELS = { gemini: 'Gemini', chatgpt: 'ChatGPT', claude: 'Claude' };
  const siteLabel = (id) => SITE_LABELS[id] || id || 'another chat';

  function carriedNote(meta) {
    const from = meta.carriedFrom || {};
    return (
      `Exchanges 1 to ${meta.carriedCount} happened earlier, in a chat on ${from.site || 'another service'}` +
      (from.title ? ` called "${from.title}"` : '') +
      '. This chat continues that same conversation, so they count exactly as much as ' +
      'everything after them.'
    );
  }

  /**
   * Our own checkpoint files are bookkeeping, not part of the story, so the note
   * that one was attached is left out of the file. Any other attachment stays.
   */
  function cleanForFile(t, { site = '', first = false } = {}) {
    const strip = (text) =>
      String(text || '')
        .replace(/\n*\[attached: ([^\]]*)\]/g, (whole, list) => {
          const names = list.split(',').map((x) => x.trim()).filter(Boolean);
          const ours = names.some((x) => x === 'memory anchor' || /throughline-/i.test(x));
          const rest = names.filter((x) => x !== 'memory anchor' && !/throughline-/i.test(x));
          // A log on the very first message is the story from before this
          // conversation. Its contents aren't in this file, so say so rather than
          // let the model assume the story started here.
          if (ours && first) rest.unshift('an earlier log of this story, not reproduced in this file');
          return rest.length ? `\n\n[attached: ${rest.join(', ')}]` : '';
        })
        .trim();
    let m = t.m || '';
    if (site === 'chatgpt') m = dropProgressNote(C.unwrapLayout(m));
    m = C.tidyReply(m);
    return { u: strip(t.u), m };
  }

  /**
   * Older ChatGPT records can still hold the note it writes before a web search
   * ("I'll check the earlier story details…") at the top of a reply. Recognised
   * narrowly: a short opening paragraph in the assistant's own voice that talks
   * about checking or reading, followed by a reply several times its length.
   */
  function dropProgressNote(m) {
    const at = m.indexOf('\n\n');
    if (at < 0) return m;
    const head = m.slice(0, at);
    const rest = m.slice(at + 2);
    if (head.length > 420 || rest.length < head.length * 3) return m;
    if (!/^(?:I[’']ll|I[’']m|I will|Let me|First,? I[’']ll)\b/.test(head)) return m;
    if (!/\b(?:check|checking|search|look(?:ing)? (?:up|at|through|back)|verify|read|reading|review|go(?:ing)? through|confirm)\b/i.test(head)) return m;
    return rest;
  }

  const NAMES_NOTE =
    'Names that recur in this log, with the exchange where each first and last ' +
    'appears. When one comes up, its first appearance says who or what it is.';

  // Capitalised words that are not names, however often they appear.
  const NOT_NAMES = new Set(
    ('the a an and but or so then when what why how who where which while this that these those there here ' +
      'you your yours she her hers he him his they them their we our it its my me mine i im ive id ill ' +
      'yes no not okay ok oh ah ahh uh um hmm huh hey hi hello well just still even now if as at in on of to ' +
      'for with from by all some one two three any each every both either neither once again also too very ' +
      'today tonight tomorrow yesterday morning evening night later before after meanwhile suddenly finally ' +
      'maybe perhaps please thanks thank sorry sure right wait look let lets don dont can cant won wont ' +
      'monday tuesday wednesday thursday friday saturday sunday january february march april may june july ' +
      'august september october november december chapter scene part note notes ooc end log me you said ' +
      'is are was were be been being do does did have has had will would could should might must shall ' +
      'mr mrs ms dr sir lady lord miss ' +
      // Sounds and interjections that get capitalised at the start of a line of dialogue.
      'yeah yep yup nope nah mhm mm mmm hm hmm hmph huh eh ehh heh hah ha haha hahaha ahaha hehe ehehe ' +
      'hehehe ohoho ufufu fufu fufufu tch ugh urgh gah whoa wow ooh oooh aww aw yay ow ouch phew psst ' +
      'shh hush ahem uhh umm er erm oops welp ok okay alright fine good great thanks bye ' +
      'midnight noon dawn dusk sunrise sunset ' +
      // Forms of address, not names.
      'lordship ladyship majesty highness grace excellency milady milord sire madam master mistress').split(/\s+/)
  );

  /**
   * Proper names that recur across the log.
   *
   * A long roleplay is mostly names, and the ones introduced early are exactly
   * what a model loses. A short index gives it somewhere to look. Kept strict, so
   * it lists real names rather than every word that started a sentence: a name
   * has to recur across several exchanges, appear mid-sentence at least twice,
   * and almost never appear in lower case.
   */
  function nameIndex(turns) {
    if (turns.length < 4) return '';
    const caps = new Map();
    const lower = new Map();
    const WORD = /[\p{L}][\p{L}'’-]*/gu;
    turns.forEach((t, i) => {
      const text = (t.u || '') + '\n' + (t.m || '');
      WORD.lastIndex = 0;
      let m;
      while ((m = WORD.exec(text))) {
        const w = m[0].replace(/['’]s$/, '').replace(/['’-]+$/, '');
        if (w.length < 3) continue;
        const first = w[0];
        if (first === first.toLowerCase()) {
          const k = w.toLowerCase();
          lower.set(k, (lower.get(k) || 0) + 1);
          continue;
        }
        if (w === w.toUpperCase()) continue; // shouting, not a name
        // Sentence start: nothing but spaces and quote or emphasis marks since
        // the last full stop, line break, or the start.
        let j = m.index - 1;
        while (j >= 0 && /[\s"“”'‘’*_(\[]/.test(text[j]) && text[j] !== '\n') j--;
        const starts = j < 0 || /[.!?…:\n—–-]/.test(text[j]);
        let e = caps.get(w);
        if (!e) caps.set(w, (e = { first: i + 1, last: i + 1, hits: 0, mid: 0, in: new Set() }));
        e.last = i + 1;
        e.hits++;
        e.in.add(i);
        if (!starts) e.mid++;
      }
    });
    const picked = [];
    for (const [w, e] of caps) {
      const k = w.toLowerCase();
      if (NOT_NAMES.has(k) || NOT_NAMES.has(k.replace(/['’]/g, ''))) continue;
      // Drawn-out sounds ("Aaaah", "Mmmmy", "Mma") and stammers ("Ah-ba") are not names.
      if (/(\p{L})\1\1/u.test(k) || (k.length <= 4 && /^(\p{L})\1/u.test(k))) continue;
      if (k.includes('-') && NOT_NAMES.has(k.split('-')[0])) continue;
      // Laughter and other doubled sounds: "Hehe", "Ehehe", "Ohoho", "Fufu".
      if (k.length <= 8 && /^\p{L}?(\p{L}{2})\1+\p{L}?$/u.test(k)) continue;
      if (e.in.size < 3 || e.mid < 2) continue;
      if ((lower.get(k) || 0) > e.hits * 0.15) continue;
      picked.push([w, e]);
    }
    // "Emilia-sama" and "Kaushal-kun" are the same people as "Emilia" and
    // "Kaushal". When the plain name is listed, its honorific forms are folded in.
    const HONORIFIC = /^(.+?)-(?:sama|san|kun|chan|tan|dono|sensei|senpai|sempai|nee|nii|neesan|niisan|neesama|niisama|onee|onii)$/i;
    const plain = new Map(picked.map(([w, e]) => [w.toLowerCase(), e]));
    for (let i = picked.length - 1; i >= 0; i--) {
      const m = HONORIFIC.exec(picked[i][0]);
      const base = m && plain.get(m[1].toLowerCase());
      if (!base) continue;
      const e = picked[i][1];
      base.first = Math.min(base.first, e.first);
      base.last = Math.max(base.last, e.last);
      picked.splice(i, 1);
    }
    picked.sort((a, b) => b[1].in.size - a[1].in.size || a[1].first - b[1].first);
    return picked
      .slice(0, 40)
      .sort((a, b) => a[1].first - b[1].first)
      .map(([w, e]) => `${w}: first #${e.first}, last #${e.last}`)
      .join('\n');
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
        ` site="${attr(meta.site)}"` +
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
    if (meta.carriedCount) out.push('', carriedNote(meta));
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

    if (meta.names) {
      out.push('');
      out.push('<names>');
      out.push(NAMES_NOTE);
      out.push(meta.names);
      out.push('</names>');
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
    if (meta.notes && meta.notes.length <= 2000) {
      // Models weigh the end of a long file most heavily, so the rules that must
      // never slip are said again where they will be read last.
      out.push('Standing notes, repeated because they always apply:');
      out.push(meta.notes);
      out.push('');
    }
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
    out.push('Chat: ' + meta.title + (meta.site ? ' (' + meta.site + ')' : ''));
    out.push('Checkpoint: ' + meta.checkpoint);
    out.push('Exchanges in this log: ' + shaped.length);
    out.push('Written: ' + meta.writtenLocal);
    out.push(meta.fromStart ? COMPLETE_NOTE : PARTIAL_NOTE);
    if (meta.carriedCount) out.push(carriedNote(meta));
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

    if (meta.names) {
      out.push('--- NAMES ---');
      out.push(NAMES_NOTE);
      out.push(meta.names);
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
    if (meta.notes && meta.notes.length <= 2000) {
      out.push('');
      out.push('Standing notes, repeated because they always apply:');
      out.push(meta.notes);
    }
    return out.join('\n');
  }

  /* ------------------------------------------------------------------ entry */

  function build(rec, settings, title) {
    const picked = source(rec);
    // Which checkpoint this is, counted from the anchors already in the chat, so
    // the files sort and read in order and a missing one is obvious. Only this
    // chat's own exchanges count; a carried-over transcript has its own files.
    const checkpoint = picked.turns.filter(carriesAnchor).length + 1;
    const carried = (rec.carry && Array.isArray(rec.carried) ? rec.carried : []).filter((t) => t.u || t.m);
    const carriedFrom = rec.carry ? rec.carry.provider : '';
    const here = (TL.site && TL.site.id) || '';
    const all = carried
      .map((t, i) => cleanForFile(t, { site: carriedFrom, first: i === 0 }))
      .concat(picked.turns.map((t, i) => cleanForFile(t, { site: here, first: !carried.length && i === 0 })));
    const shaped = fit(all, settings);
    const now = new Date();
    const site = (TL.site && TL.site.label) || '';
    const meta = {
      checkpoint,
      title: title || rec.title || 'Untitled chat',
      site,
      fromStart: picked.fromStart,
      trimmedCount: shaped.filter((t) => t.trimmed).length,
      // This chat's own notes first, then the ones meant for every chat.
      notes: [(rec.notes || '').trim(), (settings.notes || '').trim()].filter(Boolean).join('\n\n'),
      carriedCount: carried.length,
      carriedFrom: rec.carry ? { title: rec.carry.title, site: siteLabel(rec.carry.provider) } : null,
      names: settings.nameIndex === false ? '' : nameIndex(all),
      written: now.toISOString(),
      writtenLocal: now.toLocaleString()
    };
    const text = settings.logFormat === 'plain' ? buildPlain(shaped, meta) : buildTagged(shaped, meta);
    return {
      text,
      count: shaped.length,
      // This chat's own exchanges, which is what the spacing is measured against.
      own: picked.turns.length,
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
    // A chat the site hasn't named yet takes the name of the one it continues.
    if ((!title || title === 'Untitled chat') && rec.carry && rec.carry.title) title = rec.carry.title;
    const built = build(rec, settings, title);
    const name = fileName(rec, settings, title, built.count, built.checkpoint);
    const type = settings.extension === 'md' ? 'text/markdown' : 'text/plain';
    return { ...built, file: new File([built.text], name, { type }), name };
  }

  TL.anchor = { PREFIX, build, toFile, fileName, slug, source, chooseTags, coverage, carriesAnchor, signature, locator, nameIndex, cleanForFile };
})();
