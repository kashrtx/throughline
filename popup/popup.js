/* Throughline — memory keeper for Gemini, ChatGPT and Claude
 * Copyright 2026 Kaushal Bhingaradia
 * SPDX-License-Identifier: Apache-2.0
 */
/* Throughline — popup */

// Firefox's own promise-based API when it's there, Chrome's otherwise.
const EXT = globalThis.browser || globalThis.chrome;

const DEFAULTS = {
  enabled: true,
  autoAttach: true,
  autoBy: {},
  every: 8,
  everyBy: {},
  nameIndex: true,
  extension: 'txt',
  logFormat: 'tagged',
  showPill: true,
  notes: '',
  trimOlder: false,
  charBudget: 400000,
  keepOpening: 10,
  keepVerbatim: 14,
  maxConversations: 60,
  debug: true,
  efficient: 'auto'
};

const el = (id) => document.getElementById(id);
const ui = {
  body: el('body'),
  scope: el('scope'),
  power: el('power'),
  meter: el('meter'),
  meterCard: el('meterCard'),
  tally: el('tally'),
  verdict: el('verdict'),
  logged: el('logged'),
  chars: el('chars'),
  site: el('site'),
  carryBox: el('carryBox'),
  carryLinked: el('carryLinked'),
  carryText: el('carryText'),
  carryDrop: el('carryDrop'),
  carryPick: el('carryPick'),
  carryList: el('carryList'),
  carryAway: el('carryAway'),
  carryPromptRow: document.querySelector('.carry-prompt'),
  chatActions: el('chatActions'),
  chatSave: el('chatSave'),
  chatDelete: el('chatDelete'),
  chatConfirm: el('chatConfirm'),
  chatConfirmText: el('chatConfirmText'),
  chatConfirmDelete: el('chatConfirmDelete'),
  chatConfirmSave: el('chatConfirmSave'),
  chatConfirmCancel: el('chatConfirmCancel'),
  carryFilter: el('carryFilter'),
  carryGo: el('carryGo'),
  nameIndex: el('nameIndex'),
  chatNotes: el('chatNotes'),
  allNotesBox: el('allNotesBox'),
  siteSteps: el('siteSteps'),
  autoAttach: el('autoAttach'),
  everyReset: el('everyReset'),
  tabMemory: el('tabMemory'),
  tabPrompts: el('tabPrompts'),
  promptsPane: el('promptsPane'),
  promptPick: el('promptPick'),
  rpFields: el('rpFields'),
  rpFieldList: el('rpFieldList'),
  rpMissing: el('rpMissing'),
  rpClear: el('rpClear'),
  promptNote: el('promptNote'),
  promptPut: el('promptPut'),
  promptCopy: el('promptCopy'),
  promptPreviewBox: el('promptPreviewBox'),
  promptPreview: el('promptPreview'),
  carryPrompt: el('carryPrompt'),
  carryPromptKind: el('carryPromptKind'),
  notes: el('notes'),
  anchor: el('anchor'),
  save: el('save'),
  backfill: el('backfill'),
  trimOlder: el('trimOlder'),
  showPill: el('showPill'),
  extension: el('extension'),
  logFormat: el('logFormat'),
  debug: el('debug'),
  efficient: el('efficient'),
  version: el('version'),
  forget: el('forget'),
  status: el('status')
};

/* ----------------------------------------------------------- site access */

// Firefox can leave site access off after an install; without it nothing runs.
const ORIGINS = ['https://gemini.google.com/*', 'https://chatgpt.com/*', 'https://chat.openai.com/*', 'https://claude.ai/*'];

async function checkAccess() {
  const box = document.getElementById('access');
  try {
    const ok = await EXT.permissions.contains({ origins: ORIGINS });
    box.hidden = !!ok;
  } catch (_) {
    box.hidden = true; // a browser without the API grants access at install
  }
}

document.getElementById('accessGrant').addEventListener('click', () => {
  // Called straight from the click: Firefox only shows the prompt for a direct
  // user action, so nothing may be awaited before it.
  EXT.permissions.request({ origins: ORIGINS }).then(
    (granted) => {
      setStatus(granted ? 'Access allowed. Reload your chat tabs and Throughline starts.' : 'Access not allowed, so Throughline cannot run on those sites.', granted ? 'good' : 'bad');
      checkAccess();
    },
    () => setStatus('Firefox did not show the request. Allow it in about:addons, Throughline, Permissions.', 'bad')
  );
});

const SITES = [
  { id: 'gemini', label: 'Gemini', prefix: 'https://gemini.google.com/' },
  { id: 'chatgpt', label: 'ChatGPT', prefix: 'https://chatgpt.com/' },
  { id: 'chatgpt', label: 'ChatGPT', prefix: 'https://chat.openai.com/' },
  { id: 'claude', label: 'Claude', prefix: 'https://claude.ai/' }
];
const LABEL = { gemini: 'Gemini', chatgpt: 'ChatGPT', claude: 'Claude' };

/** Same rule as the page: a site's own number, else the shared default. */
// Same as the page: where each site starts until you change it.
const SITE_EVERY = { gemini: 13, chatgpt: 80, claude: 100 };

function everyFor(site) {
  const own = settings.everyBy && Number(settings.everyBy[site]);
  if (Number.isFinite(own) && own >= 1) return Math.round(own);
  if (SITE_EVERY[site]) return SITE_EVERY[site];
  return Math.round(Number(settings.every) || DEFAULTS.every);
}

let settings = { ...DEFAULTS };
let tabSite = null; // which supported site the active tab is on
let tabId = null;
let live = false;

/* ------------------------------------------------------------------ talking */

async function activeTab() {
  const [tab] = await EXT.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

function ask(type, extra = {}) {
  if (tabId == null) return Promise.resolve(null);
  // The promise form works in both browsers; Firefox ignores callbacks here.
  try {
    return Promise.resolve(EXT.tabs.sendMessage(tabId, { type, ...extra })).then(
      (response) => response || null,
      () => null // no listener in the tab: it predates the install, or access isn't granted
    );
  } catch (_) {
    return Promise.resolve(null);
  }
}

async function saveSettings(patch) {
  settings = { ...settings, ...patch };
  await EXT.storage.local.set({ settings });
  render();
}

/* ----------------------------------------------------------------- drawing */

function compact(n) {
  if (n < 1000) return String(n);
  if (n < 1000000) return (n / 1000).toFixed(n < 10000 ? 1 : 0) + 'k';
  return (n / 1000000).toFixed(1) + 'm';
}

/** Tally strokes, struck through in fives. */
function drawMeter(since, every) {
  // If the count has run well past the threshold, stop drawing and let the
  // number underneath carry it rather than filling the panel with strokes.
  const total = Math.min(Math.max(every, since), 30);
  ui.meter.textContent = '';
  let group = null;
  for (let i = 0; i < total; i++) {
    if (i % 5 === 0) {
      group = document.createElement('div');
      group.className = 'group';
      ui.meter.append(group);
    }
    const stroke = document.createElement('span');
    stroke.className = 'stroke' + (i < since ? ' lit' : '');
    group.append(stroke);
  }
  ui.meter.querySelectorAll('.group').forEach((g, gi) => {
    const lit = g.querySelectorAll('.stroke.lit').length;
    g.classList.toggle('struck', lit === 5 && (gi + 1) * 5 <= since);
  });
}

/**
 * Say what the next anchor will actually contain. People need to know whether
 * anything is being held back, and roughly how big the file is getting.
 */
function renderFidelity() {
  let note = ui.fidelity;
  if (!note) {
    note = document.createElement('p');
    note.className = 'fidelity';
    note.id = 'fidelity';
    document.querySelector('.figures').after(note);
    ui.fidelity = note;
  }
  if (!state.logged && !state.willSend) { note.textContent = ''; return; }

  // Coverage matters more than size: a log that misses the opening is the one
  // failure the person can't see for themselves.
  if (!state.fromStart) {
    note.className = 'fidelity warn';
    if (state.historyBusy) {
      note.innerHTML = `<b>Loading this chat from the beginning…</b> ${state.willSend} exchanges so far.`;
    } else if (state.historyError) {
      note.innerHTML =
        `<b>Couldn't reach the start.</b> ${state.willSend} exchanges ready. ` +
        `Retrying — or click “Load the full history” below.`;
    } else {
      note.innerHTML =
        `<b>Doesn't reach the start yet.</b> ${state.willSend} exchanges ready. ` +
        `Click “Load the full history” below.`;
    }
    return;
  }

  const kb = Math.round(state.chars / 1024);
  if (!settings.trimOlder) {
    note.className = 'fidelity';
    note.innerHTML =
      `<b>Complete from message one</b> — ${state.willSend} exchanges, every one in full. ` +
      `Next file is checkpoint ${state.checkpoint || 1}, about ${kb} KB (roughly ${tokens(state.chars)} tokens).`;
    if (state.chars > 1200000) {
      note.className = 'fidelity loud';
      note.innerHTML =
        `<b>Complete log — now about ${kb} KB.</b> Still going out in full. This is a very long ` +
        `chat; raising the interval to 12 sends it less often. There's a fallback under More if ` +
        `${LABEL[tabSite] || 'the site'} starts refusing it.`;
    }
  } else {
    note.className = 'fidelity loud';
    note.innerHTML =
      `<b>Shortening the middle</b> when the log passes ${Math.round(settings.charBudget / 1024)} KB. ` +
      `The opening and recent exchanges stay whole.`;
  }
}

/** Rough token count: about four characters each for English prose. */
function tokens(chars) {
  const t = Math.round((chars || 0) / 4);
  return t < 1000 ? String(t) : t < 1000000 ? Math.round(t / 1000) + 'k' : (t / 1000000).toFixed(1) + 'M';
}

let statusAt = 0;
function setStatus(text, tone = '') {
  ui.status.textContent = text;
  ui.status.className = tone;
  statusAt = Date.now();
}

/** A routine line that never covers up something you just did. */
function quietStatus(text) {
  if (Date.now() - statusAt < 8000 && ui.status.textContent !== text) return;
  ui.status.textContent = text;
  ui.status.className = '';
}

let state = { logged: 0, since: 0, chars: 0, title: '', hasChat: false,
              willSend: 0, fromStart: false, origin: 'live', historyError: '', historyBusy: false,
              everAnchored: false, basis: 'never', checkpoint: 1 };

function render() {
  ui.power.setAttribute('aria-checked', String(settings.enabled));
  ui.body.classList.toggle('off', !settings.enabled);

  const every = everyFor(tabSite || 'gemini');
  ui.tally.title = '';
  drawMeter(state.since, every);
  ui.tally.textContent = state.everAnchored
    ? `${state.since} of ${every}`
    : `${state.since} unlogged`;

  const manual = settings.autoAttach === false || settings.autoBy?.[tabSite] === false;
  const ready = !manual && state.since >= every;
  ui.verdict.textContent = !live
    ? ''
    : ready && !state.everAnchored && state.willSend
      ? '— no log in this chat yet, adding one'
      : ready
        ? '— attaching on your next reply'
        : `— ${every - state.since} to go`;
  if (live && state.autoPaused && !state.waiting) {
    ui.verdict.textContent = "— automatic attach paused for this chat. Check your message box, or press Attach now.";
  }
  if (live && manual) ui.verdict.textContent = '— manual mode · use Attach now';
  if (live && state.waiting) {
    // The count resets once the message goes out; until then say what is
    // happening instead of showing a number that looks like a failure.
    drawMeter(every, every);
    ui.tally.textContent = `Checkpoint ${state.checkpoint || 1}`;
    ui.tally.title = 'The log is in your composer';
    ui.verdict.textContent = '— in your composer, goes with your next message';
  }
  ui.verdict.classList.toggle('ready', ready || (live && state.waiting));
  ui.meterCard.classList.toggle('full', (ready || state.waiting) && live);

  ui.logged.textContent = compact(Math.max(state.logged, state.willSend));
  ui.chars.textContent = compact(state.chars);
  renderFidelity();

  renderEvery();
  renderCarry();
  renderCarryPrompt();
  renderPrompts();

  if (document.activeElement !== ui.notes) ui.notes.value = settings.notes || '';
  // Notes written before they could be per chat live in the shared box; show
  // it open while it holds something, so nobody wonders where theirs went.
  if (!allNotesTouched) ui.allNotesBox.open = !!(settings.notes || '').trim();
  ui.chatNotes.disabled = !live;
  ui.chatNotes.placeholder = live
    ? 'Mira is left-handed and never says sorry. It is always raining in the port city. Keep the story in second person.'
    : 'Open a chat to give it its own notes.';
  if (document.activeElement !== ui.chatNotes && !chatNotesPending) ui.chatNotes.value = live ? state.chatNotes || '' : '';
  ui.trimOlder.checked = !!settings.trimOlder;
  ui.showPill.checked = !!settings.showPill;
  ui.nameIndex.checked = settings.nameIndex !== false;
  ui.extension.value = settings.extension;
  ui.logFormat.value = settings.logFormat || 'tagged';
  ui.debug.checked = settings.debug !== false;
  ui.efficient.value = settings.efficient || 'auto';

  const usable = live && (state.logged > 0 || !!state.carry);
  ui.anchor.disabled = !usable;
  ui.save.disabled = !usable;
  ui.backfill.disabled = !live;
}

async function refresh() {
  // Storage is the authority on settings, so a change made here isn't briefly
  // overwritten by an in-flight status reply from the page.
  const stored = await EXT.storage.local.get('settings');
  settings = { ...DEFAULTS, ...(stored.settings || {}) };

  const status = await ask('status');
  if (!status) {
    live = false;
    render();
    if (tabId != null) {
      // We're on a supported site but nothing answered — the tab predates the install.
      ui.scope.textContent = 'Reload this tab to start';
      quietStatus(`Refresh the ${LABEL[tabSite] || ''} page once and Throughline will pick it up.`);
    } else {
      ui.scope.textContent = 'Open a Gemini, ChatGPT or Claude chat to start';
      quietStatus('Throughline works on gemini.google.com, chatgpt.com and claude.ai.');
    }
    return;
  }
  live = true;
  state = {
    logged: status.logged,
    since: status.since,
    chars: status.chars,
    title: status.title,
    hasChat: status.hasChat,
    willSend: status.willSend || 0,
    fromStart: !!status.fromStart,
    origin: status.origin || 'live',
    historyError: status.historyError || '',
    historyBusy: !!status.historyBusy,
    everAnchored: !!status.everAnchored,
    basis: status.basis || 'never',
    checkpoint: status.checkpoint || 1,
    carry: status.carry || null,
    canType: status.canType !== false,
    waiting: !!status.waiting,
    autoPaused: !!status.autoPaused,
    chatNotes: typeof status.chatNotes === 'string' ? status.chatNotes : '',
    key: status.key || ''
  };
  if (status.site && !tabSite) tabSite = status.site;
  ui.scope.textContent = state.logged
    ? state.title
    : status.hasChat
      ? 'Watching — send a message to begin'
      : 'New chat — the log starts with your first reply';
  render();
  if (!ui.status.textContent) {
    setStatus(
      status.anchoredOn
        ? 'Last anchor ' + new Date(status.anchoredOn).toLocaleTimeString()
        : 'No anchor attached yet.'
    );
  }
}

/* ------------------------------------------------------------------ events */

ui.power.addEventListener('click', async () => {
  await saveSettings({ enabled: !settings.enabled });
  setStatus(settings.enabled ? 'Keeping the log.' : 'Paused. Nothing new will be recorded.');
});

/* --------------------------------------------------------------- interval */

const EVERY_MIN = 1;
const EVERY_MAX = 500;
const STEP_SITES = ['gemini', 'chatgpt', 'claude'];

/**
 * Any number from 1 to 500, kept separately for each site, and all three can
 * be changed from any tab. Sites behave differently with a long chat, so one
 * number for everything never suits all of them.
 */
function setEvery(site, n, announce = true) {
  n = Math.max(EVERY_MIN, Math.min(EVERY_MAX, Math.round(n)));
  if (!Number.isFinite(n)) return;
  if (n === everyFor(site)) return;
  saveSettings({ everyBy: { ...(settings.everyBy || {}), [site]: n } });
  if (announce) setStatus(`${LABEL[site]}: a checkpoint every ${n} exchange${n === 1 ? '' : 's'}.`);
}

const steps = {};
ui.autoAttach.addEventListener('change', () => saveSettings({ autoAttach: ui.autoAttach.checked }));

function buildSteps() {
  if (ui.siteSteps.childElementCount) return;
  for (const site of STEP_SITES) {
    const row = document.createElement('div');
    row.className = 'site-step';
    row.dataset.site = site;
    const name = document.createElement('label');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.setAttribute('aria-label', `Auto-attach on ${LABEL[site]}`);
    toggle.addEventListener('change', () => saveSettings({ autoBy: { ...settings.autoBy, [site]: toggle.checked } }));
    name.className = 'name';
    name.textContent = LABEL[site];
    const here = document.createElement('em');
    here.textContent = 'this tab';
    name.prepend(toggle);
    name.append(here);
    const box = document.createElement('div');
    box.className = 'stepper';
    const down = document.createElement('button');
    down.type = 'button';
    down.textContent = '\u2212';
    down.setAttribute('aria-label', `Fewer exchanges between checkpoints on ${LABEL[site]}`);
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.maxLength = 3;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', `Exchanges between checkpoints on ${LABEL[site]}`);
    const up = document.createElement('button');
    up.type = 'button';
    up.textContent = '+';
    up.setAttribute('aria-label', `More exchanges between checkpoints on ${LABEL[site]}`);
    box.append(down, input, up);
    row.append(name, box);
    ui.siteSteps.append(row);
    steps[site] = { row, down, input, up, toggle };
    wireStepper(site);
  }
}

function renderEvery() {
  buildSteps();
  ui.autoAttach.checked = settings.autoAttach !== false;
  for (const site of STEP_SITES) {
    const s = steps[site];
    const n = everyFor(site);
    if (document.activeElement !== s.input && !s.holding) s.input.value = String(n);
    s.toggle.checked = settings.autoBy?.[site] !== false;
    s.toggle.disabled = !ui.autoAttach.checked;
    const manual = s.toggle.disabled || !s.toggle.checked;
    s.input.disabled = manual;
    s.down.disabled = manual || n <= EVERY_MIN;
    s.up.disabled = manual || n >= EVERY_MAX;
    s.row.classList.toggle('here', site === tabSite);
  }
  const suggested = STEP_SITES.every((site) => everyFor(site) === SITE_EVERY[site]);
  ui.everyReset.hidden = suggested;
  ui.everyReset.textContent = `Use suggested (${STEP_SITES.map((x) => `${LABEL[x]} ${SITE_EVERY[x]}`).join(', ')})`;
}

/** Press to step by one; hold to keep going, faster the longer you hold. */
function wireStepper(site) {
  const s = steps[site];
  const hold = (button, delta) => {
    let timer = null;
    let ticks = 0;
    const step = () => {
      const cur = Number(s.input.value) || everyFor(site);
      const size = ticks > 20 ? 10 : ticks > 8 ? 5 : 1;
      s.input.value = String(Math.max(EVERY_MIN, Math.min(EVERY_MAX, cur + delta * size)));
      ticks++;
    };
    const stop = () => {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
      s.holding = false;
      setEvery(site, Number(s.input.value));
    };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ticks = 0;
      s.holding = true;
      step();
      const loop = () => {
        step();
        timer = setTimeout(loop, ticks > 8 ? 60 : 120);
      };
      timer = setTimeout(loop, 420);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(ev, stop);
    button.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      ticks = 0;
      step();
      setEvery(site, Number(s.input.value));
    });
  };
  hold(s.down, -1);
  hold(s.up, +1);

  let typing = null;
  s.input.addEventListener('input', () => {
    // Digits only; a text field gives phones a number pad without the quirks
    // number inputs have in some mobile browsers.
    const digits = s.input.value.replace(/\D+/g, '').slice(0, 3);
    if (digits !== s.input.value) s.input.value = digits;
    clearTimeout(typing);
    typing = setTimeout(() => digits && setEvery(site, Number(digits)), 700);
  });
  s.input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      setEvery(site, (Number(s.input.value) || 1) + (e.key === 'ArrowUp' ? 1 : -1));
      s.input.value = String(everyFor(site));
    } else if (e.key === 'Enter') {
      clearTimeout(typing);
      if (s.input.value) setEvery(site, Number(s.input.value));
      s.input.blur();
    }
  });
  s.input.addEventListener('blur', () => {
    clearTimeout(typing);
    const n = Number(s.input.value);
    // An empty or silly value snaps back rather than being saved.
    if (!n || n < EVERY_MIN) s.input.value = String(everyFor(site));
    else setEvery(site, n);
  });
}

ui.everyReset.addEventListener('click', () => {
  saveSettings({ everyBy: { ...SITE_EVERY } });
  setStatus(`Back to the suggested numbers: ${STEP_SITES.map((x) => `${LABEL[x]} ${SITE_EVERY[x]}`).join(', ')}.`, 'good');
});

/* ------------------------------------------------------------- carry over */

let chats = [];

async function loadChats() {
  const got = await EXT.storage.local.get('index');
  chats = Object.entries(got.index || {})
    .map(([cid, e]) => ({ cid, provider: e.p, title: e.t, count: e.n, seen: e.s }))
    .sort((a, b) => b.seen - a.seen);
}

function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + ' h ago';
  const d = Math.round(h / 24);
  return d < 30 ? d + (d === 1 ? ' day ago' : ' days ago') : new Date(ms).toLocaleDateString();
}

let picked = '';
let listSig = '';

function renderCarry() {
  const linked = live && state.carry;
  // Always shown: saving or deleting an old chat's log works from any tab.
  // Only bringing one in needs a chat open.
  ui.carryBox.hidden = false;
  ui.carryLinked.hidden = !linked;
  ui.carryPick.hidden = !!linked;
  ui.carryAway.hidden = live;
  ui.carryPromptRow.hidden = !live;
  if (linked) {
    ui.carryText.textContent =
      `Continuing “${state.carry.title}” from ${LABEL[state.carry.provider] || 'another chat'}. ` +
      `Its ${state.carry.count} exchanges ride along in every checkpoint.`;
    return;
  }

  const all = chats.filter((c) => c.cid !== state.key);
  ui.carryFilter.hidden = all.length <= 6;
  const q = ui.carryFilter.hidden ? '' : ui.carryFilter.value.trim().toLowerCase();
  const shown = q
    ? all.filter((c) => (c.title + ' ' + (LABEL[c.provider] || '')).toLowerCase().includes(q))
    : all;

  // Rebuild only when something changed, so the list doesn't flicker or lose
  // its scroll position on the two-second refresh.
  const sig = shown.map((c) => c.cid + ':' + c.count + ':' + c.title).join('|') + '#' + picked;
  if (sig !== listSig) {
    listSig = sig;
    const scroll = ui.carryList.scrollTop;
    ui.carryList.textContent = '';
    if (!shown.length) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = all.length ? 'No chat matches that.' : 'No other chats logged yet. Open one and it will show up here.';
      ui.carryList.append(empty);
    }
    for (const c of shown.slice(0, 60)) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'chat';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(c.cid === picked));
      row.dataset.cid = c.cid;
      const badge = document.createElement('span');
      badge.className = 'badge ' + (c.provider || 'gemini');
      badge.textContent = LABEL[c.provider] || c.provider;
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = c.title;
      title.title = c.title;
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = `${c.count} exchange${c.count === 1 ? '' : 's'} · ${ago(c.seen)}`;
      row.append(badge, title, meta);
      ui.carryList.append(row);
    }
    ui.carryList.scrollTop = scroll;
  }
  if (picked && !all.some((c) => c.cid === picked)) picked = '';
  const choice = all.find((c) => c.cid === picked);
  if (!choice) confirming = '';
  ui.chatActions.hidden = !choice || !!confirming;
  ui.chatConfirm.hidden = !confirming;
  ui.carryGo.hidden = !!confirming || !live;
  ui.carryGo.disabled = !choice;
  ui.carryGo.textContent = choice ? `Bring it here (${choice.count} exchanges)` : 'Pick a chat to bring here';
}

/* ------------------------------------------- saving and deleting a chat */

let confirming = '';

/**
 * Build any stored chat's log right here in the panel, with the same builder
 * the chat tabs use, so a chat can be recovered without opening it anywhere.
 */
async function buildLogFor(cid) {
  const TL = window.__throughline;
  const rec = await TL.store.loadChat(cid);
  const stored = await TL.store.getSettings();
  const site = rec.provider || 'gemini';
  const prev = TL.site;
  TL.site = { id: site, label: LABEL[site] || site };
  try {
    return TL.anchor.toFile(rec, stored, rec.title);
  } finally {
    TL.site = prev;
  }
}

function downloadHere(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function saveChatLog(cid) {
  const chat = chats.find((c) => c.cid === cid);
  let built;
  try {
    built = await buildLogFor(cid);
  } catch (err) {
    setStatus('Could not build that log: ' + ((err && err.message) || 'unknown error'), 'bad');
    return false;
  }
  if (!built || !built.count) {
    setStatus('That chat has nothing logged to save.', 'bad');
    return false;
  }
  // From a chat tab the page saves it, the same proven way as Save a copy;
  // anywhere else the panel saves it itself.
  const viaPage = live && (await ask('downloadText', { text: built.text, name: built.name }));
  if (!(viaPage && viaPage.ok)) downloadHere(built.text, built.name);
  setStatus(`Saved the log for “${chat ? chat.title : 'that chat'}” (${built.count} exchanges).`, 'good');
  return true;
}

ui.chatSave.addEventListener('click', () => picked && saveChatLog(picked));

ui.chatDelete.addEventListener('click', () => {
  const chat = chats.find((c) => c.cid === picked);
  if (!chat) return;
  confirming = chat.cid;
  ui.chatConfirmText.textContent =
    `Delete Throughline's log for “${chat.title}” (${LABEL[chat.provider] || chat.provider}, ${chat.count} exchanges)? ` +
    `This only removes Throughline's copy, never the chat on the site. But if you've already deleted the chat there, ` +
    `this copy is the last one, so save it first if you might want it back.`;
  renderCarry();
  ui.chatConfirmCancel.focus();
});

ui.chatConfirmCancel.addEventListener('click', () => {
  confirming = '';
  renderCarry();
  setStatus('Kept it.');
});

ui.chatConfirmSave.addEventListener('click', () => confirming && saveChatLog(confirming));

ui.chatConfirmDelete.addEventListener('click', async () => {
  const cid = confirming;
  const chat = chats.find((c) => c.cid === cid);
  if (!cid) return;
  ui.chatConfirmDelete.disabled = true;
  try {
    await window.__throughline.store.dropChat(cid);
    setStatus(`Deleted the log for “${chat ? chat.title : 'that chat'}”. If that chat is still open in a tab, it will start logging again.`, 'good');
  } catch (err) {
    setStatus('Could not delete it: ' + ((err && err.message) || 'unknown error'), 'bad');
  }
  ui.chatConfirmDelete.disabled = false;
  confirming = '';
  picked = '';
  listSig = '';
  await loadChats();
  renderCarry();
});

ui.carryList.addEventListener('click', (e) => {
  const row = e.target.closest('button.chat');
  if (!row) return;
  picked = picked === row.dataset.cid ? '' : row.dataset.cid;
  confirming = '';
  renderCarry();
});
ui.carryList.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...ui.carryList.querySelectorAll('button.chat')];
  const at = rows.indexOf(document.activeElement);
  const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
  if (next) { e.preventDefault(); next.focus(); }
});
ui.carryFilter.addEventListener('input', () => renderCarry());

ui.carryGo.addEventListener('click', async () => {
  const from = picked;
  if (!from) return;
  ui.carryGo.disabled = true;
  setStatus('Bringing it over…');
  const source = chats.find((c) => c.cid === from);
  const out = await ask('carryFrom', { from });
  if (out && out.ok) {
    picked = '';
    setStatus(`Attached ${out.count} exchanges. Write your next message and send.`, 'good');
    if (uiState.carryPrompt) {
      const kind = uiState.carryPromptKind || 'continue-rp';
      const text = P.build(kind, { from: source ? LABEL[source.provider] || '' : '' });
      if (await putPrompt(text)) {
        setStatus(`Attached ${out.count} exchanges, with the starter prompt in the message box. Read it over, then send.`, 'good');
      }
    }
  } else {
    setStatus((out && out.reason) || 'Could not bring that chat over.', 'bad');
  }
  await loadChats();
  await refresh();
});

ui.carryDrop.addEventListener('click', async () => {
  await ask('dropCarry');
  setStatus('Unlinked. Checkpoints from here only cover this chat.');
  await refresh();
});

let allNotesTouched = false;
let chatNotesPending = false;
let chatNotesTimer = null;
ui.allNotesBox.addEventListener('toggle', () => { allNotesTouched = true; });
ui.chatNotes.addEventListener('input', () => {
  chatNotesPending = true;
  clearTimeout(chatNotesTimer);
  chatNotesTimer = setTimeout(async () => {
    const out = await ask('setChatNotes', { text: ui.chatNotes.value });
    chatNotesPending = false;
    setStatus(out && out.ok ? 'Notes saved for this chat.' : 'Could not save the notes. Reload the chat tab and try again.', out && out.ok ? 'good' : 'bad');
  }, 600);
});

let notesTimer = null;
ui.notes.addEventListener('input', () => {
  clearTimeout(notesTimer);
  notesTimer = setTimeout(() => {
    saveSettings({ notes: ui.notes.value });
    setStatus('Notes saved for every chat.', 'good');
  }, 500);
});

ui.trimOlder.addEventListener('change', () => saveSettings({ trimOlder: ui.trimOlder.checked }));
ui.showPill.addEventListener('change', () => saveSettings({ showPill: ui.showPill.checked }));
ui.nameIndex.addEventListener('change', () => saveSettings({ nameIndex: ui.nameIndex.checked }));
ui.efficient.addEventListener('change', () => {
  saveSettings({ efficient: ui.efficient.value });
  setStatus(
    ui.efficient.value === 'on'
      ? 'Battery saver — checks less often.'
      : ui.efficient.value === 'off'
        ? 'Full speed — checks every few seconds.'
        : 'Auto — battery saver on phones and tablets.'
  );
});
ui.debug.addEventListener('change', () => {
  saveSettings({ debug: ui.debug.checked });
  setStatus(ui.debug.checked ? 'Reporting to the console.' : 'Console reporting off.');
});
ui.extension.addEventListener('change', () => saveSettings({ extension: ui.extension.value }));
ui.logFormat.addEventListener('change', () => {
  saveSettings({ logFormat: ui.logFormat.value });
  setStatus(
    ui.logFormat.value === 'tagged'
      ? 'Using the tagged layout — clearer turn boundaries for the model.'
      : 'Using the plain layout — easier for you to read.'
  );
});

ui.anchor.addEventListener('click', async () => {
  ui.anchor.disabled = true;
  setStatus('Attaching…');
  const out = await ask('anchorNow');
  if (out && out.ok && out.how === 'already there') {
    setStatus('An anchor is already on your next message.', 'good');
  } else if (out?.unconfirmed) {
    setStatus('Check your message box before retrying. The upload may still be processing.', 'bad');
  } else if (out && out.ok) {
    setStatus(`Attached ${out.count} exchanges. Type your message and send.`, 'good');
  } else {
    const tried = out && out.tried && out.tried.length ? ` Tried: ${out.tried.join(', ')}.` : '';
    setStatus(
      ((out && out.reason) || 'Couldn\u2019t attach.') + tried + ' Use “Save a copy” and drag it in.',
      'bad'
    );
  }
  await refresh();
});

ui.save.addEventListener('click', async () => {
  const out = await ask('save');
  setStatus(
    out && out.ok ? `Saved ${out.name}` : (out && out.reason) || 'Nothing to save yet.',
    out && out.ok ? 'good' : 'bad'
  );
});

ui.backfill.addEventListener('click', async () => {
  ui.backfill.disabled = true;
  setStatus('Fetching this chat from the beginning…');
  const out = await ask('backfill');
  if (out && out.ok) {
    const whole = out.complete === false ? ' (as far back as it would go)' : ' back to the first message';
    setStatus(`Loaded ${out.total} exchanges${whole}.`, 'good');
  } else {
    setStatus((out && out.reason) || 'Could not load the history.', 'bad');
  }
  await refresh();
});

ui.forget.addEventListener('click', async () => {
  const out = await ask('forget');
  setStatus(out && out.ok ? 'Log cleared for this chat.' : 'Nothing to clear.');
  await refresh();
});

/* -------------------------------------------------------------------- start */

function showVersion() {
  // Reading it from the loaded manifest is the only way to be sure which build
  // the browser is actually running after a reload.
  try {
    const v = EXT.runtime.getManifest().version;
    ui.version.textContent = 'v' + v;
    ui.version.title = 'Loaded build: v' + v;
  } catch (_) {
    ui.version.textContent = '';
  }
}

/* ---------------------------------------------------------------- tabs */

// Panel state that isn't a setting: kept apart from `settings`, because every
// change to settings wakes the extension in every open chat tab.
const UI_DEFAULTS = { tab: 'memory', promptKind: 'continue-rp', carryPrompt: true, carryPromptKind: 'continue-rp' };
let uiState = { ...UI_DEFAULTS };
let fields = {};

async function loadUiState() {
  const got = await EXT.storage.local.get(['ui', 'promptFields']);
  uiState = { ...UI_DEFAULTS, ...(got.ui || {}) };
  fields = { ...(got.promptFields || {}) };
}

function saveUi(patch) {
  uiState = { ...uiState, ...patch };
  EXT.storage.local.set({ ui: uiState });
}

function showTab(name, focus) {
  const prompts = name === 'prompts';
  ui.tabMemory.setAttribute('aria-selected', String(!prompts));
  ui.tabPrompts.setAttribute('aria-selected', String(prompts));
  ui.tabMemory.tabIndex = prompts ? -1 : 0;
  ui.tabPrompts.tabIndex = prompts ? 0 : -1;
  ui.body.hidden = prompts;
  ui.promptsPane.hidden = !prompts;
  if (focus) (prompts ? ui.tabPrompts : ui.tabMemory).focus();
  if (uiState.tab !== name) saveUi({ tab: name });
  if (prompts) renderPrompts(true);
}

ui.tabMemory.addEventListener('click', () => showTab('memory'));
ui.tabPrompts.addEventListener('click', () => showTab('prompts'));
for (const tab of [ui.tabMemory, ui.tabPrompts]) {
  tab.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    showTab(ui.tabPrompts.getAttribute('aria-selected') === 'true' ? 'memory' : 'prompts', true);
  });
}

/* ------------------------------------------------------------- prompts */

const P = window.TLPrompts;

/** Where this chat came from, so a moved chat's prompt can say so. */
function promptContext(kind) {
  const ctx = { from: state.carry ? LABEL[state.carry.provider] || '' : '' };
  if (kind === 'new-rp') ctx.fields = fields;
  return ctx;
}

function currentPrompt() {
  return P.build(uiState.promptKind, promptContext(uiState.promptKind));
}

let pickBuilt = false;
let fieldsBuilt = false;

function buildPick() {
  if (pickBuilt) return;
  pickBuilt = true;
  let group = '';
  for (const k of P.KINDS) {
    if (k.group !== group) {
      group = k.group;
      const g = document.createElement('p');
      g.className = 'eyebrow group';
      g.textContent = group;
      ui.promptPick.append(g);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kind';
    b.setAttribute('role', 'radio');
    b.dataset.kind = k.id;
    const t = document.createElement('span');
    t.className = 'title';
    t.textContent = k.title;
    const a = document.createElement('span');
    a.className = 'about';
    a.textContent = k.about;
    b.append(t, a);
    ui.promptPick.append(b);
  }
}

function buildFields() {
  if (fieldsBuilt) return;
  fieldsBuilt = true;
  const LONG = new Set(['me', 'where', 'opening']);
  for (const f of P.FIELDS) {
    const id = 'rp_' + f.key;
    const wrap = document.createElement('div');
    wrap.className = 'rp-field';
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = f.label + (f.required ? '' : ' (optional)');
    const input = document.createElement(LONG.has(f.key) ? 'textarea' : 'input');
    input.id = id;
    input.dataset.key = f.key;
    input.placeholder = f.short || f.hint;
    if (input.tagName === 'TEXTAREA') input.rows = f.key === 'opening' ? 4 : 3;
    else input.type = 'text';
    input.value = fields[f.key] || '';
    wrap.append(label, input);
    ui.rpFieldList.append(wrap);
  }
}

let fieldsTimer = null;
ui.rpFieldList.addEventListener('input', (e) => {
  const key = e.target && e.target.dataset && e.target.dataset.key;
  if (!key) return;
  fields[key] = e.target.value;
  renderPrompts(true);
  clearTimeout(fieldsTimer);
  // Saved as you type, so closing the panel halfway through loses nothing.
  fieldsTimer = setTimeout(() => EXT.storage.local.set({ promptFields: fields }), 400);
});

ui.rpClear.addEventListener('click', () => {
  fields = {};
  EXT.storage.local.set({ promptFields: {} });
  ui.rpFieldList.querySelectorAll('[data-key]').forEach((n) => (n.value = ''));
  renderPrompts(true);
  setStatus('Boxes cleared.');
});

ui.promptPick.addEventListener('click', (e) => {
  const b = e.target.closest('button.kind');
  if (!b) return;
  saveUi({ promptKind: b.dataset.kind });
  renderPrompts(true);
});
ui.promptPick.addEventListener('keydown', (e) => {
  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  const all = [...ui.promptPick.querySelectorAll('button.kind')];
  const at = all.indexOf(document.activeElement);
  const next = all[Math.max(0, Math.min(all.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
  if (next) { e.preventDefault(); next.focus(); next.click(); }
});

let lastPreview = '';

/** Redraw the Prompts tab. Cheap when nothing changed; never steals focus. */
function renderPrompts(force) {
  if (ui.promptsPane.hidden && !force) return;
  buildPick();
  buildFields();
  const kind = P.KINDS.find((k) => k.id === uiState.promptKind) || P.KINDS[0];
  ui.promptPick.querySelectorAll('button.kind').forEach((b) => {
    const on = b.dataset.kind === kind.id;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  ui.rpFields.hidden = kind.id !== 'new-rp';

  const gaps = kind.id === 'new-rp' ? P.missing(fields) : [];
  ui.rpMissing.textContent = gaps.length ? `Still to fill in: ${gaps.join(', ')}. Empty boxes show as {placeholders} in the prompt.` : '';

  // Tell people what to send it with.
  let note = '';
  if (kind.needsLog) {
    if (live && state.waiting) note = 'A log is already in your message box, so this goes with it.';
    else if (live) note = 'Send it with a log attached: use Attach now on the Memory tab, or Continue from another chat.';
    else note = 'Open a chat on Gemini, ChatGPT or Claude to put it in the message box, or copy it from here.';
  } else {
    note = live ? 'Start a new chat, then put this in the message box and send.' : 'Open a new chat on Gemini, ChatGPT or Claude, then come back here.';
  }
  if (state.carry && kind.needsLog) note += ` It says the chat moved over from ${LABEL[state.carry.provider] || 'another site'}.`;
  ui.promptNote.textContent = note;

  ui.promptPut.disabled = !live || state.canType === false;
  ui.promptPut.title = ui.promptPut.disabled ? 'No message box on this page' : '';

  const text = currentPrompt();
  if (text !== lastPreview && document.activeElement !== ui.promptPreview) {
    ui.promptPreview.value = text;
    lastPreview = text;
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    /* fall back below; some mobile browsers refuse the clipboard API */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (_) {
    ok = false;
  }
  ta.remove();
  return ok;
}

ui.promptCopy.addEventListener('click', async () => {
  const text = currentPrompt();
  if (await copyText(text)) {
    setStatus('Copied. Paste it into your message.', 'good');
  } else {
    // Last resort: show it selected, so a long-press copies it.
    ui.promptPreviewBox.open = true;
    ui.promptPreview.focus();
    ui.promptPreview.select();
    setStatus('This browser blocked copying. The prompt is selected in the preview; copy it from there.', 'bad');
  }
});

async function putPrompt(text) {
  const out = await ask('insertText', { text });
  if (out && out.ok) {
    setStatus(out.how === 'already there' ? 'That prompt is already in the message box.' : 'In the message box. Read it over, then send.', 'good');
    return true;
  }
  setStatus(((out && out.reason) || 'Could not reach the page') + '. Use Copy instead.', 'bad');
  return false;
}

ui.promptPut.addEventListener('click', async () => {
  ui.promptPut.disabled = true;
  await putPrompt(currentPrompt());
  ui.promptPut.disabled = false;
});

/* ------------------------------------- starter prompt with a carry-over */

ui.carryPrompt.addEventListener('change', () => saveUi({ carryPrompt: ui.carryPrompt.checked }));
ui.carryPromptKind.addEventListener('change', () => saveUi({ carryPromptKind: ui.carryPromptKind.value }));

function renderCarryPrompt() {
  ui.carryPrompt.checked = !!uiState.carryPrompt;
  if (document.activeElement !== ui.carryPromptKind) ui.carryPromptKind.value = uiState.carryPromptKind;
  ui.carryPromptKind.disabled = !uiState.carryPrompt;
}

(async () => {
  showVersion();
  checkAccess();
  await loadUiState();
  const tab = await activeTab();
  const match = tab && tab.url && SITES.find((s) => tab.url.startsWith(s.prefix));
  if (match) {
    tabId = tab.id;
    tabSite = match.id;
    ui.site.textContent = match.label;
    ui.site.hidden = false;
  }
  await loadChats();
  await refresh();
  showTab(uiState.tab === 'prompts' ? 'prompts' : 'memory');
  setInterval(refresh, 2000);
})();
