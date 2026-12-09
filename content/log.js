/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */

/* What the extension is doing, said out loud.
 *
 * Everything is prefixed so it can be isolated from Gemini's own console noise
 * with a `Throughline` filter, and every line reports a number rather than a
 * vague reassurance — counts, milliseconds, which route worked, where the
 * checkpoints are. Silence it with `Throughline.debug = false` in the panel.
 */
(() => {
  const TL = (window.__throughline ||= {});

  const TAG = '%cThroughline';
  const STYLE = 'background:#0e2a2c;color:#f2b032;padding:1px 5px;border-radius:3px;font-weight:600';

  let on = true;
  const timers = new Map();

  function say(level, message, detail) {
    if (!on) return;
    const args = [TAG + ' ' + message, STYLE];
    if (detail !== undefined) args.push(detail);
    (console[level] || console.log)(...args);
  }

  const log = {
    setEnabled(v) {
      on = !!v;
    },
    get enabled() {
      return on;
    },
    info: (m, d) => say('log', m, d),
    warn: (m, d) => say('warn', m, d),
    error: (m, d) => say('error', m, d),

    /** Start a stopwatch. */
    start(key) {
      timers.set(key, performance.now());
    },

    /** Report how long something took, in whole milliseconds. */
    done(key, message, detail) {
      const from = timers.get(key);
      timers.delete(key);
      const ms = from === undefined ? null : Math.round(performance.now() - from);
      if (ms === null) return say('log', message, detail);
      return say('log', `${message} — ${ms}ms`, detail);
    },

    /** Milliseconds since a stopwatch started, without stopping it. */
    since(key) {
      const from = timers.get(key);
      return from === undefined ? 0 : Math.round(performance.now() - from);
    },

    table(rows) {
      if (on && rows && rows.length) console.table(rows);
    }
  };

  TL.log = log;
})();
