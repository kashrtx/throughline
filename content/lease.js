/* Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */
(() => {
  const TL = (window.__throughline ||= {});
  const EXT = globalThis.browser || globalThis.chrome;

  async function acquire(automatic) {
    const hasFocus = () => !document.hidden && document.hasFocus();
    if (automatic && !hasFocus()) return null;
    let port;
    try { port = EXT.runtime.connect({ name: 'throughline-attachment' }); }
    catch (_) { return null; }

    let connected = true;
    let sequence = 0;
    const pending = new Map();
    const disconnected = () => {
      connected = false;
      for (const finish of pending.values()) finish(false);
    };
    const release = () => {
      disconnected();
      port.disconnect();
    };
    port.onDisconnect.addListener(disconnected);
    port.onMessage.addListener(({ request, ok }) => pending.get(request)?.(ok));

    function ask(type) {
      if (!connected || (automatic && !hasFocus())) return Promise.resolve(false);
      return new Promise((resolve) => {
        const request = ++sequence;
        const finish = (ok) => {
          clearTimeout(timer);
          pending.delete(request);
          resolve(ok && (!automatic || hasFocus()));
        };
        const timer = setTimeout(() => finish(false), 2000);
        pending.set(request, finish);
        try { port.postMessage({ request, type, auto: automatic }); } catch (_) { finish(false); }
      });
    }

    if (!await ask('acquire')) {
      release();
      return null;
    }
    return { check: () => ask('check'), release };
  }

  TL.lease = { acquire };
})();
