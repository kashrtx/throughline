/* Throughline — memory keeper for Gemini
 * Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
 */
/* Throughline — popup */

const DEFAULTS = {
  enabled: true,
  every: 8,
  extension: 'txt',
  showPill: true,
  notes: '',
  trimOlder: false,
  charBudget: 400000,
  keepOpening: 10,
  keepVerbatim: 14,
  maxConversations: 60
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
  notes: el('notes'),
  anchor: el('anchor'),
  save: el('save'),
  backfill: el('backfill'),
  trimOlder: el('trimOlder'),
  showPill: el('showPill'),
  extension: el('extension'),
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
  if (!state.logged) { note.textContent = ''; return; }

  const kb = Math.round(state.chars / 1024);
  if (!settings.trimOlder) {
    note.className = 'fidelity';
    note.innerHTML = `<b>Complete log</b> — every exchange in full, from the first. About ${kb} KB per anchor.`;
    if (state.chars > 1200000) {
      note.className = 'fidelity loud';
      note.innerHTML =
        `<b>Complete log — now about ${kb} KB.</b> Still going out in full. This is a very long ` +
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

let state = { logged: 0, since: 0, chars: 0, title: '', hasChat: false };

function render() {
  ui.power.setAttribute('aria-checked', String(settings.enabled));
  ui.body.classList.toggle('off', !settings.enabled);

  drawMeter(state.since, settings.every);
  ui.tally.textContent = `${state.since} of ${settings.every}`;

  const ready = state.since >= settings.every;
  ui.verdict.textContent = !live
    ? ''
    : ready
      ? '— attaching on your next reply'
      : `— ${settings.every - state.since} to go`;
  ui.verdict.classList.toggle('ready', ready);
  ui.meterCard.classList.toggle('full', ready && live);

  ui.logged.textContent = compact(state.logged);
  ui.chars.textContent = compact(state.chars);
  renderFidelity();

  ui.every.querySelectorAll('button').forEach((b) => {
    b.setAttribute('aria-checked', String(Number(b.dataset.value) === settings.every));
  });

  if (document.activeElement !== ui.notes) ui.notes.value = settings.notes || '';
  ui.trimOlder.checked = !!settings.trimOlder;
  ui.showPill.checked = !!settings.showPill;
  ui.extension.value = settings.extension;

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
      // We're on Gemini but nothing answered — the tab predates the install.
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
    hasChat: status.hasChat
  };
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

ui.every.addEventListener('click', (e) => {
  const button = e.target.closest('button[data-value]');
  if (!button) return;
  saveSettings({ every: Number(button.dataset.value) });
  setStatus(`Anchoring every ${button.dataset.value} exchanges.`);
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
ui.extension.addEventListener('change', () => saveSettings({ extension: ui.extension.value }));

ui.anchor.addEventListener('click', async () => {
  ui.anchor.disabled = true;
  setStatus('Attaching…');
  const out = await ask('anchorNow');
  if (out && out.ok) {
    setStatus(`Attached ${out.count} exchanges. Type your message and send.`, 'good');
  } else {
    setStatus((out && out.reason) || 'Couldn\u2019t attach — try “Save a copy” instead.', 'bad');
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
  setStatus('Scrolling back through this chat…');
  const out = await ask('backfill');
  if (out && out.ok) setStatus(`Found ${out.total} exchanges in total.`, 'good');
  else setStatus((out && out.reason) || 'Could not read the chat.', 'bad');
  await refresh();
});

ui.forget.addEventListener('click', async () => {
  const out = await ask('forget');
  setStatus(out && out.ok ? 'Log cleared for this chat.' : 'Nothing to clear.');
  await refresh();
});

/* -------------------------------------------------------------------- start */

(async () => {
  const tab = await activeTab();
  if (tab && tab.url && tab.url.startsWith('https://gemini.google.com/')) tabId = tab.id;
  await refresh();
  setInterval(refresh, 2000);
})();
