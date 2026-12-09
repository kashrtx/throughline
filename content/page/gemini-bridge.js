/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */

/* Gemini bridge — runs in the page itself, not in the extension's sandbox.
 *
 * Gemini's history endpoint now expects the same `x-goog-ext-*` headers the
 * page sends with its own requests. Without them it answers with an empty error
 * frame instead of the conversation. Extension scripts can't see the page's
 * requests, so this watches them as they go out and copies three things onto
 * the <html> element, where the extension can read them:
 *
 *   - the `x-goog-ext-*` headers, preferring those from the history call itself
 *   - the page's latest request number, so ours follows on from it
 *   - the sign-in values from WIZ_global_data
 *
 * It only reads. Every request goes out exactly as the page made it.
 */
(() => {
  if (window.__throughlineBridge) return;
  window.__throughlineBridge = true;

  const ATTR = 'data-throughline-gemini';
  let exact = {};   // from a history (hNvQHb) request
  let other = {};   // from any other Gemini request, as a fallback
  let reqId = '';

  function publish() {
    try {
      const w = window.WIZ_global_data || {};
      const useExact = Object.keys(exact).length > 0;
      document.documentElement.setAttribute(
        ATTR,
        JSON.stringify({
          headers: useExact ? exact : other,
          exact: useExact,
          reqId,
          tokens: { sid: w.FdrFJe || '', bl: w.cfb2h || '', at: w.SNlM0e || '', base: w.Im6cmf || '' },
          at: Date.now()
        })
      );
    } catch (_) {
      /* never get in the page's way */
    }
  }

  function note(url, headers) {
    try {
      const u = new URL(String(url), location.origin);
      if (!/\/data\/batchexecute|StreamGenerate/.test(u.pathname)) return;
      const id = u.searchParams.get('_reqid');
      if (id) reqId = id;
      const ext = {};
      for (const [k, v] of Object.entries(headers || {})) {
        if (/^x-goog-ext-/i.test(k) && typeof v === 'string') ext[k.toLowerCase()] = v;
      }
      if (Object.keys(ext).length) {
        const rpcs = (u.searchParams.get('rpcids') || '').split(',');
        if (rpcs.includes('hNvQHb')) exact = ext;
        else other = { ...other, ...ext };
      }
      publish();
    } catch (_) {
      /* ignore */
    }
  }

  const XHR = XMLHttpRequest.prototype;
  const open = XHR.open;
  const setHeader = XHR.setRequestHeader;
  const send = XHR.send;
  XHR.open = function (method, url) {
    this.__tlUrl = url;
    this.__tlHeaders = {};
    return open.apply(this, arguments);
  };
  XHR.setRequestHeader = function (name, value) {
    if (this.__tlHeaders) this.__tlHeaders[name] = value;
    return setHeader.apply(this, arguments);
  };
  XHR.send = function () {
    if (this.__tlUrl) note(this.__tlUrl, this.__tlHeaders);
    return send.apply(this, arguments);
  };

  const pageFetch = window.fetch;
  if (typeof pageFetch === 'function') {
    window.fetch = function (input, init) {
      try {
        const url = typeof input === 'string' ? input : input && input.url;
        const source = (init && init.headers) || (input && typeof input === 'object' && input.headers);
        const headers = {};
        if (source) new Headers(source).forEach((v, k) => (headers[k] = v));
        if (url) note(url, headers);
      } catch (_) {
        /* ignore */
      }
      return pageFetch.apply(this, arguments);
    };
  }

  publish();
  document.addEventListener('DOMContentLoaded', publish, { once: true });
  window.addEventListener('load', publish, { once: true });
})();
