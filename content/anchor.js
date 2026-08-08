/* Throughline — memory keeper for Gemini
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */
/* Throughline — building the anchor file
 *
 * The file is written for a reader that may have lost the earlier turns, so it
 * opens by saying what it is and what to do with it before the log begins.
 */
(() => {
  const TL = (window.__throughline ||= {});

  const PREFIX = 'throughline-';

  const PREAMBLE = [
    '================================================================',
    'CONVERSATION LOG — read this before replying',
    '================================================================',
    '',
    'This file is the record of our conversation in this chat, written',
    'automatically as we went. If the earlier part of this conversation has',
    'fallen out of what you can see, this file is the authoritative version of',
    'it.',
    '',
    'How to use it:',
    '  1. Read it to reload the context. Do not summarise it back to me.',
    '  2. Do not restart the conversation or re-introduce what we established.',
    '  3. Keep every established fact, name, decision, character, place, and',
    '     open thread exactly as written here. Do not contradict the log, and',
    '     do not invent details it does not contain.',
    '  4. The earliest entries bind you exactly as tightly as the latest ones.',
    '     Something set up at the very start of this conversation is still true',
    '     now unless a later entry changed it. Age is not the same as being',
    '     superseded, and detail you have not seen recently has not expired.',
    '  5. Hold the same tone, style, format, and point of view as the most',
    '     recent entries.',
    '  6. Continue from the final entry as if no time had passed. My next',
    '     message follows on from it directly.',
    '',
    'If more than one of these files appears in this chat, the newest one wins.',
    ''
  ].join('\n');

  function slug(s) {
    return (s || 'chat')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'chat';
  }

  function trimBody(body, limit) {
    if (body.length <= limit) return body;
    return body.slice(0, limit).replace(/\s+\S*$/, '') + ` … [${body.length - limit} characters trimmed]`;
  }

  /**
   * Fit the log inside a character budget.
   *
   * Off by default: nothing is shortened, ever. The whole point of the log is
   * that early detail survives, and a detail you shortened is a detail the
   * model can contradict later.
   *
   * If it is switched on as a last resort, the squeeze goes into the *middle*
   * of the conversation. The opening exchanges establish who everyone is and
   * what the rules are, and the recent ones carry the current scene — both ends
   * are load-bearing, so the expendable material is what lies between them.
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

  function build(rec, settings, title) {
    const all = TL.store.orderedTurns(rec).filter((t) => t.u || t.m);
    const shaped = fit(all, settings);
    const trimmedCount = shaped.filter((t) => t.trimmed).length;

    const lines = [PREAMBLE];
    lines.push('Chat: ' + (title || rec.title || 'Untitled chat'));
    lines.push('Exchanges in this log: ' + shaped.length);
    lines.push('Written: ' + new Date().toLocaleString());
    if (trimmedCount) {
      lines.push(
        `Note: ${trimmedCount} entries from the middle of the conversation are shortened to keep ` +
        'this file a workable size. The opening exchanges and the recent ones are complete.'
      );
    } else {
      lines.push('This log is complete. Every exchange appears in full, from the very first.');
    }
    lines.push('');

    const notes = (settings.notes || '').trim();
    if (notes) {
      lines.push('--- STANDING NOTES (these always apply) ---');
      lines.push('');
      lines.push(notes);
      lines.push('');
    }

    lines.push('--- LOG ---');
    lines.push('');

    shaped.forEach((t, i) => {
      const n = i + 1;
      if (t.u) {
        lines.push(`[${n}] ME:`);
        lines.push(t.u);
        lines.push('');
      }
      if (t.m) {
        lines.push(`[${n}] YOU:`);
        lines.push(t.m);
        lines.push('');
      }
    });

    lines.push('--- END OF LOG — continue from here ---');
    return { text: lines.join('\n'), count: shaped.length };
  }

  function fileName(rec, settings, title, count) {
    return `${PREFIX}${slug(title || rec.title)}-${count}-exchanges.${settings.extension}`;
  }

  function toFile(rec, settings, title) {
    const { text, count } = build(rec, settings, title);
    const name = fileName(rec, settings, title, count);
    const type = settings.extension === 'md' ? 'text/markdown' : 'text/plain';
    return { file: new File([text], name, { type }), text, name, count };
  }

  TL.anchor = { PREFIX, build, toFile, fileName, slug };
})();
