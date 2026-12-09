/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */

/* Which site this tab is on.
 *
 * Every provider file registers itself; this picks the one whose address
 * matches and exposes it as TL.site, with its page reader as TL.dom and its
 * history fetcher as TL.history. Nothing after this point needs to know which
 * site it is running on.
 */
(() => {
  const TL = (window.__throughline ||= {});
  const host = location.hostname;
  const site = Object.values(TL.providers || {}).find((p) =>
    p.hosts.some((h) => host === h || host.endsWith('.' + h))
  );
  TL.site = site || null;
  TL.dom = site ? TL.layout.adapt(site.dom) : null;
  TL.history = site ? site.history : null;
})();
