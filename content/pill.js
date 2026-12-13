/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */
/* Throughline — the on-page marker
 *
 * A small pill so you can tell at a glance that the log is being kept, plus a
 * one-line notice when an anchor lands in the composer. Lives in a shadow root
 * so the site's stylesheet can't reach it and it can't reach the site's.
 *
 * It sits bottom right, and lifts itself above the composer whenever the
 * composer reaches the bottom of the screen, so it never covers the send button.
 */
(() => {
  const TL = (window.__throughline ||= {});

  const CSS = `
    :host { all: initial; }
    .wrap {
      position: fixed; right: 14px; bottom: 18px; z-index: 2147483000;
      display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      pointer-events: none;
    }
    .pill, .toast {
      pointer-events: auto;
      background: rgba(11, 36, 38, 0.92);
      color: #E6F1EC;
      border: 1px solid rgba(242, 176, 50, 0.28);
      border-radius: 999px;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28);
      backdrop-filter: blur(8px);
    }
    .pill {
      display: flex; align-items: center; gap: 8px;
      padding: 6px 12px 6px 10px;
      font-size: 11.5px; letter-spacing: 0.01em;
      cursor: pointer;
      opacity: 0.62;
      transition: opacity 160ms ease, transform 160ms ease;
    }
    .pill:hover { opacity: 1; transform: translateY(-1px); }
    .pill:focus-visible { outline: 2px solid #F2B032; outline-offset: 2px; }
    .dot {
      width: 7px; height: 7px; border-radius: 50%;
      background: #F2B032; flex: none;
      box-shadow: 0 0 0 0 rgba(242, 176, 50, 0.5);
    }
    .paused .dot { background: #6C8B89; }
    .beat { animation: beat 900ms ease-out; }
    @keyframes beat {
      0%   { box-shadow: 0 0 0 0 rgba(242, 176, 50, 0.55); }
      100% { box-shadow: 0 0 0 9px rgba(242, 176, 50, 0); }
    }
    .count { font-variant-numeric: tabular-nums; }
    .ready { color: #F2B032; }
    .sep { opacity: 0.55; }
    .toast {
      max-width: 300px; border-radius: 12px;
      padding: 10px 13px; font-size: 12.5px; line-height: 1.45;
      border-color: rgba(242, 176, 50, 0.45);
      animation: rise 220ms ease-out;
    }
    .toast b { color: #F2B032; font-weight: 600; }
    .toast.warn { border-color: rgba(224, 120, 95, 0.5); }
    .toast.warn b { color: #E0785F; }
    @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) {
      .pill, .toast, .beat { transition: none; animation: none; }
    }
  `;

  let host = null;
  let root = null;
  let pill = null;
  let label = null;
  let dot = null;
  let hiddenForSession = false;
  let onClick = null;

  function mount() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'throughline-marker';
    root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    pill = document.createElement('button');
    pill.className = 'pill';
    pill.type = 'button';
    dot = document.createElement('span');
    dot.className = 'dot';
    label = document.createElement('span');
    label.className = 'count';
    pill.append(dot, label);
    pill.addEventListener('click', () => onClick && onClick());
    wrap.append(pill);
    root.append(style, wrap);
    document.documentElement.append(host);
    window.addEventListener('resize', place, { passive: true });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', place, { passive: true });
  }

  /** Stay clear of the composer: above it when it sits at the bottom edge. */
  function place() {
    if (!host) return;
    const wrap = root.querySelector('.wrap');
    let bottom = 18;
    try {
      const region = TL.dom && TL.dom.composerRegion();
      const r = region && region.getBoundingClientRect();
      const view = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
      if (r && r.height > 0 && r.bottom > view - 90 && r.top > 80) {
        bottom = Math.round(view - r.top + 10);
      }
    } catch (_) {
      /* keep the default */
    }
    wrap.style.bottom = bottom + 'px';
  }

  function update({ logged, since, every, enabled, visible, waiting, manual, paused }) {
    if (hiddenForSession || !visible) {
      if (host) host.style.display = 'none';
      return;
    }
    mount();
    host.style.display = '';
    place();
    pill.classList.toggle('paused', !enabled);
    if (!enabled) {
      label.textContent = 'Throughline paused';
      pill.title = 'Logging is off. Open Throughline to switch it back on.';
      return;
    }
    if (manual && !waiting) {
      label.textContent = `${logged} logged · tap to attach`;
      pill.title = 'Manual mode. Attach a checkpoint to your next message.';
      return;
    }
    if (paused && !waiting) {
      label.innerHTML =
        `<span>${logged} logged</span> <span class="sep">·</span> <span class="ready">auto paused, tap to attach</span>`;
      pill.title = "An automatic attach couldn't be confirmed, so Throughline stopped to avoid duplicate uploads. Tap to attach.";
      return;
    }
    if (waiting) {
      // The count only resets once the message actually goes out, so while the
      // file waits, say that rather than show a number that looks like a failure.
      label.innerHTML =
        `<span>${logged} logged</span> <span class="sep">·</span> <span class="ready">checkpoint on your next message</span>`;
      pill.title = 'The log is in your composer. Type as normal and send.';
      return;
    }
    label.innerHTML =
      `<span>${logged} logged</span> <span class="sep">·</span> <span>${since}/${every} to anchor</span>`;
    pill.title = 'Attach the log to your next message now';
  }

  function beat() {
    if (!dot) return;
    dot.classList.remove('beat');
    void dot.offsetWidth;
    dot.classList.add('beat');
  }

  function say(html, { warn = false, ms = 6000 } = {}) {
    mount();
    host.style.display = '';
    const wrap = root.querySelector('.wrap');
    const toast = document.createElement('div');
    toast.className = 'toast' + (warn ? ' warn' : '');
    toast.innerHTML = html;
    wrap.prepend(toast);
    place();
    setTimeout(() => toast.remove(), ms);
  }

  TL.pill = {
    update,
    beat,
    say,
    onClick: (fn) => { onClick = fn; },
    hide: () => { hiddenForSession = true; if (host) host.style.display = 'none'; }
  };
})();
