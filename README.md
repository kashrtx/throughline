# Throughline

**A memory keeper for Gemini on the web.**
By Kaushal Bhingaradia.

Gemini forgets. In a long chat — a roleplay running for hours, a design
discussion, a novel you're drafting — the earlier turns fall out of its context
and it starts contradicting things you settled twenty messages ago.

Throughline fixes that by keeping its own record. It writes down every exchange
as it happens, and every few exchanges it quietly attaches that record to your
composer as a text file. You type your next message as normal, hit send, and
Gemini gets the whole conversation back alongside it.

You never have to export anything by hand.

---

## Installing it in Brave

1. Open `brave://extensions` in a new tab.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the `throughline` folder — the one containing `manifest.json`.
5. Open Gemini. **If a Gemini tab was already open, reload it once** so the
   extension attaches to the page.

The same steps work in Chrome, Edge, and any other Chromium browser at their
own `extensions` page.

---

## Using it

For most people there is nothing to configure. Open a chat and it starts
keeping the log.

A small pill sits in the bottom-right of the page showing how much has been
recorded and how far off the next anchor is. Click it to attach the log
immediately.

When an anchor lands you'll see a one-line notice: *"Memory anchor attached."*
The file is now sitting in your composer. Write your message and send as usual.

### The panel

Click the Throughline icon in your toolbar.

| Control | What it does |
| --- | --- |
| The switch, top right | Pauses recording entirely |
| **Attach the log every** | How many exchanges pass between anchors (4, 6, 8, or 12) |
| **Standing notes** | Text pinned to the top of every anchor file |
| **Attach now** | Attaches the log this instant, whatever the count |
| **Save a copy** | Downloads the log as a file |
| **Load older turns from this chat** | Scrolls back through a chat that started before you installed this, and records what it finds |

The tally marks show exchanges since the last anchor, struck through in fives.

### Standing notes

This is the most useful setting for long-running fiction. Anything you put here
goes at the top of every anchor, so it never gets buried or trimmed:

```
Kaito is left-handed and never uses honorifics.
The city is always raining.
Never break third-person past tense.
Mira does not know about the ledger yet.
```

For non-fiction work the same field holds project constraints, house style,
naming conventions, or decisions that must not drift.

### Under "More"

- **Shorten the middle if the log gets too big to send** — **off, and it should
  stay off.** By default nothing is ever shortened: every exchange goes out in
  full, from the very first one. That is the whole point.

  It exists only as a last resort for chats so long that Gemini refuses the
  upload. Even then it protects both ends — the first 10 exchanges, where the
  characters and rules get established, and the most recent 14, which carry the
  current scene. Only the middle gets squeezed, because that's the material a
  scene can survive losing.
- **Show the status pill on the page** — hides the on-page marker.
- **File type** — `.txt` by default because Gemini's uploader is happiest with
  it. `.md` is available if you prefer.
- **Clear the log for this chat** — starts that chat's record over.

---

## What it's good for

It was built for roleplay, which is where context loss hurts most — a forgotten
character trait breaks the whole illusion. But nothing about it is
fiction-specific. It works just as well for:

- long technical discussions where earlier decisions matter
- drafting anything chapter by chapter
- research threads you return to over days
- any chat you'd otherwise have to keep re-explaining yourself in

---

## Your data stays on your machine

Everything is stored locally in the browser, through the extension's own
storage. Nothing is sent anywhere. There is no server, no account, and no
analytics. The extension can only read `gemini.google.com` and has no
permission to touch any other site.

Logs for your 60 most recently used chats are kept; older ones are cleared out
automatically.

---

## If something stops working

**Nothing is being recorded.** Reload the Gemini tab. If a tab was open when
you installed or updated the extension, the content script isn't in it yet.

**"Couldn't attach the file."** Gemini's uploader changed shape, or the composer
wasn't ready. Your log is safe either way — open the panel, click **Save a
copy**, and drag the file into Gemini yourself. Then let me know so the
selectors can be updated.

**An old chat only shows recent exchanges.** That chat predates the extension.
Open it, scroll to the bottom, then use **Load older turns from this chat**.

**Gemini re-summarises the scene after an anchor.** The file asks it not to. If
it does anyway, add a line to your standing notes: *"Never recap. Continue
directly from the last entry."*

**A character forgot something established early on.** The file explicitly tells
the model that the earliest entries bind it as tightly as the most recent, and
that age is not the same as being superseded. If a specific detail keeps
slipping, promote it to **Standing notes** — that text sits above the log and is
never shortened or buried.

**Gemini rejects the upload.** You've hit its file size limit, which takes a
very long chat. In order of preference: raise the anchor interval to 12 so the
file goes out less often, then use **Save a copy** and attach it manually, and
only as a last resort turn on **Shorten the middle**. Measured sizes for a
typical prose roleplay:

| Exchanges | Anchor file | Roughly |
| --- | --- | --- |
| 50 | 107 KB | 27k tokens |
| 150 | 318 KB | 81k tokens |
| 300 | 634 KB | 162k tokens |
| 600 | 1.3 MB | 325k tokens |
| 1000 | 2.1 MB | 541k tokens |

A thousand exchanges still fits inside Gemini's context window, so for any
realistic roleplay you should never need to shorten anything.

---

## For anyone maintaining this

Everything Gemini-specific lives in one place: the `SEL` object at the top of
`content/dom.js`. If Google reshuffles the DOM, that block is the only thing
that needs editing.

```
manifest.json
content/
  markdown.js   HTML to Markdown, so logged replies read cleanly
  dom.js        every Gemini selector, plus reading turns off the page
  store.js      settings and per-chat logs, and the ordered merge
  anchor.js     builds the anchor file, including trimming
  attach.js     three routes for getting a file into the composer
  pill.js       the on-page marker, in a shadow root
  main.js       the loop that ties it together
popup/          the panel
icons/
```

A few decisions worth knowing about:

- **Turns are recorded as they appear, not scraped later.** This is the whole
  point. Nothing depends on old turns still being in the page, which is what
  makes it survive Gemini dropping them.
- **The log is complete by default and trimming is opt-in.** A detail you
  shortened is a detail the model can contradict later. When trimming is
  switched on, the squeeze goes into the middle rather than the oldest entries,
  because both ends of a conversation are load-bearing.
- **Turns are keyed by Gemini's own container id**, so re-reading the page
  updates entries instead of duplicating them.
- **Unchanged turns are skipped** using a cheap text-length fingerprint. On a
  300-exchange chat this takes a pass from ~36ms down to under 1ms, which is
  what keeps it from dragging while a reply streams in.
- **Attachment is verified, not assumed.** Each route waits for the attachment
  chip to name the file before reporting success, so a silent failure falls
  through to the next route rather than losing your log.
- **A finished exchange is written to storage immediately.** Mid-stream edits
  are batched, but a completed reply is saved at once so closing the tab can't
  lose it.

---

Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
