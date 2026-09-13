/* Throughline, memory keeper for Gemini
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */
/* Throughline, popup */

const DEFAULTS = {
  enabled: true,
  every: 8,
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
  every: el('every'),
  everyCustom: el('everyCustom'),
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

let settings = { ...DEFAULTS };
let tabId = null;
let live = false;

/* ------------------------------------------------------------------ talking */

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

function ask(type, extra = {}) {
  return new Promise((resolve) => {
    if (tabId == null) return resolve(null);
    chrome.tabs.sendMessage(tabId, { type, ...extra }, (response) => {
      void chrome.runtime.lastError;
      resolve(response || null);
    });
  });
}

async function saveSettings(patch) {
  settings = { ...settings, ...patch };
  await chrome.storage.local.set({ settings });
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
        `Retrying, or click “Load the full history” below.`;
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
      `<b>Complete from message one</b>. ${state.willSend} exchanges, every one in full. ` +
      `Next file is checkpoint ${state.checkpoint || 1}, about ${kb} KB.`;
    if (state.chars > 1200000) {
      note.className = 'fidelity loud';
      note.innerHTML =
        `<b>Complete log, now about ${kb} KB.</b> Still going out in full. This is a very long ` +
        `chat; raising the interval to 12 sends it less often. There's a fallback under More if ` +
        `Gemini starts refusing it.`;
    }
  } else {
    note.className = 'fidelity loud';
    note.innerHTML =
      `<b>Shortening the middle</b> when the log passes ${Math.round(settings.charBudget / 1024)} KB. ` +
      `The opening and recent exchanges stay whole.`;
  }
}

function setStatus(text, tone = '') {
  ui.status.textContent = text;
  ui.status.className = tone;
}

let state = { logged: 0, since: 0, chars: 0, title: '', hasChat: false,
              willSend: 0, fromStart: false, origin: 'live', historyError: '', historyBusy: false,
              everAnchored: false, basis: 'never', inherited: false, checkpoint: 1 };

function render() {
  ui.power.setAttribute('aria-checked', String(settings.enabled));
  ui.body.classList.toggle('off', !settings.enabled);

  drawMeter(state.since, settings.every);
  ui.tally.textContent = state.everAnchored
    ? `${state.since} of ${settings.every}`
    : `${state.since} unlogged`;
  ui.tally.title = state.everAnchored
    ? `${state.since} exchanges since checkpoint ${Math.max(1, (state.checkpoint || 1) - 1)}`
    : 'No checkpoint has been sent in this chat yet';

  const ready = state.since >= settings.every;
  ui.verdict.textContent = !live
    ? ''
    : !state.everAnchored && state.willSend
      ? (state.inherited ? 'branched chat, sending a fresh log' : 'no log in this chat yet, adding one')
      : ready
        ? 'attaching on your next reply'
        : `${settings.every - state.since} to go`;
  ui.verdict.classList.toggle('ready', ready);
  ui.meterCard.classList.toggle('full', ready && live);

  ui.logged.textContent = compact(Math.max(state.logged, state.willSend));
  ui.chars.textContent = compact(state.chars);
  renderFidelity();

  const presets = [...ui.every.querySelectorAll('button')].map((b) => Number(b.dataset.value));
  const isPreset = presets.includes(settings.every);
  ui.every.querySelectorAll('button').forEach((b) => {
    b.setAttribute('aria-checked', String(Number(b.dataset.value) === settings.every));
  });
  // The field shows the current number whether or not it came from a preset, so
  // there is never any doubt about what is actually set.
  if (document.activeElement !== ui.everyCustom) ui.everyCustom.value = String(settings.every);
  ui.everyCustom.classList.toggle('active', !isPreset);

  if (document.activeElement !== ui.notes) ui.notes.value = settings.notes || '';
  ui.trimOlder.checked = !!settings.trimOlder;
  ui.showPill.checked = !!settings.showPill;
  ui.extension.value = settings.extension;
  ui.logFormat.value = settings.logFormat || 'tagged';
  ui.debug.checked = settings.debug !== false;
  ui.efficient.value = settings.efficient || 'auto';

  const usable = live && state.logged > 0;
  ui.anchor.disabled = !usable;
  ui.save.disabled = !usable;
  ui.backfill.disabled = !live;
}

async function refresh() {
  // Storage is the authority on settings, so a change made here isn't briefly
  // overwritten by an in-flight status reply from the page.
  const stored = await chrome.storage.local.get('settings');
  settings = { ...DEFAULTS, ...(stored.settings || {}) };

  const status = await ask('status');
  if (!status) {
    live = false;
    render();
    if (tabId != null) {
      // We're on Gemini but nothing answered, the tab predates the install.
      ui.scope.textContent = 'Reload this tab to start';
      setStatus('Refresh the Gemini page once and Throughline will pick it up.');
    } else {
      ui.scope.textContent = 'Open a Gemini chat to start';
      setStatus('Throughline works on gemini.google.com.');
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
    inherited: !!status.inherited,
    checkpoint: status.checkpoint || 1
  };
  ui.scope.textContent = state.logged
    ? state.title
    : status.hasChat
      ? 'Watching, send a message to begin'
      : 'New chat, the log starts with your first reply';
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

ui.every.addEventListener('click', (e) => {
  const button = e.target.closest('button[data-value]');
  if (!button) return;
  saveSettings({ every: Number(button.dataset.value) });
  setStatus(`A checkpoint every ${button.dataset.value} exchanges.`);
});

/** Type any number you like; 1 to 200. */
function applyCustomEvery(announce) {
  const n = Math.round(Number(ui.everyCustom.value));
  if (!Number.isFinite(n) || n < 1 || n > 200) return false;
  if (n === settings.every) return true;
  saveSettings({ every: n });
  if (announce) setStatus(`A checkpoint every ${n} exchanges.`);
  return true;
}

let everyTimer = null;
ui.everyCustom.addEventListener('input', () => {
  clearTimeout(everyTimer);
  everyTimer = setTimeout(() => applyCustomEvery(true), 500);
});
ui.everyCustom.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  clearTimeout(everyTimer);
  if (applyCustomEvery(true)) ui.everyCustom.blur();
});
ui.everyCustom.addEventListener('blur', () => {
  clearTimeout(everyTimer);
  // An empty or silly value snaps back rather than being saved.
  if (!applyCustomEvery(false)) ui.everyCustom.value = String(settings.every);
});

let notesTimer = null;
ui.notes.addEventListener('input', () => {
  clearTimeout(notesTimer);
  notesTimer = setTimeout(() => {
    saveSettings({ notes: ui.notes.value });
    setStatus('Notes saved.', 'good');
  }, 500);
});

ui.trimOlder.addEventListener('change', () => saveSettings({ trimOlder: ui.trimOlder.checked }));
ui.showPill.addEventListener('change', () => saveSettings({ showPill: ui.showPill.checked }));
ui.efficient.addEventListener('change', () => {
  saveSettings({ efficient: ui.efficient.value });
  setStatus(
    ui.efficient.value === 'on'
      ? 'Battery saver, checks less often.'
      : ui.efficient.value === 'off'
        ? 'Full speed, checks every few seconds.'
        : 'Auto, battery saver on phones and tablets.'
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
      ? 'Using the tagged layout, clearer turn boundaries for the model.'
      : 'Using the plain layout, easier for you to read.'
  );
});

ui.anchor.addEventListener('click', async () => {
  ui.anchor.disabled = true;
  setStatus('Attaching…');
  const out = await ask('anchorNow');
  if (out && out.ok && out.how === 'already there') {
    setStatus('An anchor is already on your next message.', 'good');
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

const REPO = 'kashrtx/throughline';

/** True when b is a newer version than a. */
function isNewer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (y > x) return true;
    if (y < x) return false;
  }
  return false;
}

/**
 * Look for a newer release in the repo.
 *
 * An extension loaded from a folder cannot replace its own files, which is a
 * sensible rule, so this can only tell you and link you there. Checked once a day
 * and the result is remembered either way, so opening the panel does not hit the
 * network every time.
 */
async function checkForUpdate() {
  const box = el('update');
  let mine = '0.0.0';
  try {
    mine = chrome.runtime.getManifest().version;
  } catch (_) {
    return;
  }

  const cached = await chrome.storage.local.get(['updateSeen', 'updateLatest']);
  let latest = cached.updateLatest || '';
  const fresh = cached.updateSeen && Date.now() - cached.updateSeen < 86400000;

  if (!fresh) {
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (res.ok) {
        const data = await res.json();
        latest = String(data.tag_name || data.name || '').replace(/^v/i, '');
      }
    } catch (_) {
      /* offline or rate limited; fall through and record the attempt */
    }
    await chrome.storage.local.set({ updateSeen: Date.now(), updateLatest: latest });
  }

  if (latest && isNewer(mine, latest)) {
    box.innerHTML =
      `<b>Version ${latest} is out</b> (you have ${mine}). Paste it over your folder, then ` +
      `press Reload on the card. <a href="https://github.com/${REPO}/releases/latest" ` +
      `target="_blank" rel="noreferrer">Open the release</a>`;
    box.hidden = false;
  }
}

function showVersion() {
  // Reading it from the loaded manifest is the only way to be sure which build
  // the browser is actually running after a reload.
  try {
    const v = chrome.runtime.getManifest().version;
    ui.version.textContent = 'v' + v;
    ui.version.title = 'Loaded build: v' + v;
  } catch (_) {
    ui.version.textContent = '';
  }
}

(async () => {
  showVersion();
  checkForUpdate();
  const tab = await activeTab();
  if (tab && tab.url && tab.url.startsWith('https://gemini.google.com/')) tabId = tab.id;
  await refresh();
  setInterval(refresh, 2000);
})();
