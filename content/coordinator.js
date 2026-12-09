/* Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 *
 * One attachment at a time across all Throughline tabs and providers.
 */
(() => {
  const EXT = globalThis.browser || globalThis.chrome;
  const PORT = 'throughline-attachment';
  let owner = null;

  async function focused(tab) {
    if (!tab || tab.id == null) return false;
    const [active] = await EXT.tabs.query({ active: true, lastFocusedWindow: true });
    if (active?.id !== tab.id) return false;
    if (typeof EXT.windows?.get === 'function') {
      const win = await EXT.windows.get(active.windowId);
      return win.focused;
    }
    // Mobile browsers can omit the windows API. The content script also
    // checks document.hasFocus before an automatic upload.
    return true;
  }

  EXT.runtime.onConnect.addListener((port) => {
    if (port.name !== PORT || !port.sender?.tab || port.sender.frameId !== 0) return;
    let connected = true;
    let automatic = true;
    port.onDisconnect.addListener(() => {
      connected = false;
      if (owner === port) owner = null;
    });

    port.onMessage.addListener(async ({ request, type, auto }) => {
      let ok = false;
      try {
        if (type === 'acquire' && (!auto || await focused(port.sender.tab))) {
          if (connected && !owner) {
            owner = port;
            automatic = !!auto;
            ok = true;
          }
        } else if (type === 'check' && owner === port) {
          ok = (!automatic || await focused(port.sender.tab)) && connected && owner === port;
        }
      } catch (_) { /* A closed tab or unavailable API cannot acquire a lease. */ }
      if (connected) {
        try { port.postMessage({ request, ok }); } catch (_) { /* Port closed during the query. */ }
      }
    });
  });
})();
