# Throughline

**A memory keeper for Gemini, ChatGPT and Claude on the web.**
By Kaushal Bhingaradia.

Chatbots forget. In a long chat — a roleplay running for hours, a design
discussion, a novel you're drafting — the earlier turns fall out of the model's
context and it starts contradicting things you settled twenty messages ago.

Throughline fixes that by keeping its own record. It writes down every exchange
as it happens, and every few exchanges it quietly attaches that record to your
composer as a text file. You type your next message as normal, hit send, and the
model gets the whole conversation back alongside it.

You never have to export anything by hand. It knows which site it is on by
itself, and you can carry a chat from one site to another without losing a line.

### What's new in 4.0.0

- **A Prompts tab.** Starter prompts for the first message of a chat, so the
  model reads your log properly and rebuilds what it needs to remember right in
  the chat. Each one goes straight into the message box with one tap, or copies.
  See [Starter prompts](#starter-prompts).
- **Moving a chat brings its prompt.** When you use **Bring it here**, Throughline
  can put the matching starter prompt in the message box along with the log.

### What's new in 3.0.0

- **ChatGPT and Claude**, alongside Gemini. Each is read the way it needs to be:
  ChatGPT and Claude only keep a few messages in the page at once, so the full
  record comes from each site's own conversation endpoint, along the branch you
  are actually on.
- **Any interval you like**, from 1 to 500, set separately for each site.
- **Continue from another chat.** Move a roleplay from Gemini to Claude (or any
  pair) and the earlier transcript rides along in every checkpoint.
- **A tidier file for the model**: a short index of recurring names, standing
  notes repeated at the end where they are read last, and no bookkeeping lines.
- Built on 2.0.0. The send-confirmation changes from 2.2.0 are not in this
  release: they could leave a chat marked "inherited" and re-attaching the log
  over and over. Counting works exactly as it did in 2.0.0.

---

## Installing it in Brave

1. Open `brave://extensions` in a new tab.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the `throughline` folder — the one containing `manifest.json`.
5. Open Gemini, ChatGPT or Claude. **If one was already open, reload the tab
   once** so the extension attaches to the page.

The same steps work in Chrome, Edge, and any other Chromium browser at their
own `extensions` page, and in Mises on Android and Orion on iPhone.

For Firefox, use the `firefox` branch and see [FIREFOX.md](FIREFOX.md).

---

## The three sites

| | Gemini | ChatGPT | Claude |
| --- | --- | --- | --- |
| Address | gemini.google.com | chatgpt.com | claude.ai |
| Where the full history comes from | Gemini's history endpoint, page by page | `backend-api/conversation`, one request | `chat_conversations?tree=True`, one request |
| An edited message or a retried reply | replaces the exchange | replaces the exchange | replaces the exchange |
| Left out of the log | hidden labels, thoughts, sources | reasoning, tool calls, citation marks | thinking, tool runs |

ChatGPT and Claude draw only the few messages near the screen, so reading the
page alone could never capture a long chat there. The site's own copy is used
for everything up to the last time it was fetched, and the page for whatever has
happened since. If the site's endpoint ever stops answering, Throughline falls
back to the page and the panel says it can't reach the start.

Each site keeps its own interval. Claude keeps every attachment in view for the
rest of the chat, so a large log on every eighth message fills its context
quickly; something like 20 suits it better. Gemini and ChatGPT are fine at 8.

---

## How it decides when to send a log

It works this out from the conversation itself, not from a number it saved.

Every anchor arrives in the chat as an attachment on one of your messages, so
Throughline looks for the most recent message carrying one and counts the
exchanges after it. That stays correct in all the situations a saved counter
gets wrong: when the log is rebuilt from the server, when browser storage is
cleared, when you anchored the chat from another machine, or when you removed the
attachment before sending.

If it finds no anchor anywhere in the chat, then *every* exchange is unlogged. So
a long conversation you open for the first time crosses the threshold
immediately and gets a complete log straight away, rather than waiting for
another eight exchanges while it keeps forgetting. The panel says *"no log in
this chat yet, adding one"* while that happens.

## Watching it work

Open the browser console (F12) and filter for **Throughline**. Gemini's own
console is noisy — CSP report-only warnings and `No ID or name found in config`
come from Google's bundle, not from this — so the filter matters.

You'll see lines like:

```
Throughline v1.8.0 watching this tab            {every: 12, layout: "tagged"}
Throughline chat opened                          {id: "512caf…", kept: 0, history: 0}
Throughline loaded whole chat from the server — 67 exchanges over 1 page(s) — 412ms
Throughline recorded — 68 exchanges, 9 since checkpoint  {source: "history + page", pageOnly: 1}
Throughline checkpoint due — 12 exchanges since the last one (every 12)
                                                 {checkpointsFound: 5, atExchanges: [8,20,32,44,56]}
Throughline attached via file input — 507ms      {file: "throughline-c06-…-68-exchanges.txt"}
```

Every line carries a number rather than a reassurance, so a miscount or a slow
attach is visible rather than guessed at. Turn it off under **More** if you'd
rather have a quiet console.

## Updating it after a fix

Because the extension is loaded from a folder, the browser reads whatever is in
that folder — so pasting new files over the old ones is all that's needed. Two
steps make the change take effect:

1. Paste the new files into the folder you picked in **Load unpacked**.
2. Go to `brave://extensions` and press **Reload** on the Throughline card.
3. Reload any open Gemini tab. Content scripts are injected when a page loads,
   so an already-open tab keeps running the old code until you refresh it.

**Confirming you're on the new build:** the version sits next to the name at the
top of the panel. It's read from the running extension, not written by hand, so
if the number matches the release you just pasted in, the browser really is
running it. If it still shows the old number, the Reload in step 2 didn't happen.

Every fix ships with the version bumped, so this number is the check.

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
| **Attach the log every** | How many exchanges pass between anchors on this site. Tap − or +, hold to move faster, or type any number from 1 to 500. The line underneath shows the other sites' numbers |
| **Standing notes** | Text pinned to the top of every anchor file |
| **Attach now** | Attaches the log this instant, whatever the count |
| **Save a copy** | Downloads the log as a file |
| **Continue from another chat** | Brings another chat's whole log onto your next message here. See below |
| **Load the full history for this chat** | Fetches the chat from its very first message, however long ago it started |

The tally marks show exchanges since the last anchor, struck through in fives.

### Continue from another chat

Open a new chat on whichever site you're moving to, open the panel, pick the old
chat from the list and press **Bring it here**. Its whole log, including anything
it was itself continued from, lands in the composer. Write your message and send.

From then on every checkpoint in the new chat starts with those earlier
exchanges, numbered first, with a line saying where they came from. Nothing from
before the move can fall out of view. **Unlink** in the panel stops carrying it.

### What the model sees

The file is the record, but a few things make it easier to use:

- **Names.** A short list of the characters and places that recur, each with the
  exchange where it first and last appears, so the model knows where to look
  back. It is strict on purpose: only words that recur across several exchanges,
  appear mid-sentence, and are almost never written in lower case. You can turn
  it off under More.
- **Standing notes twice.** Once at the top, and again at the very end, because a
  model weighs the end of a long file most heavily.
- **No bookkeeping.** The note that a checkpoint file was attached to a message is
  left out of the file. Your own attachments are still listed. A log attached to
  the very first message is the one exception: it is noted as an earlier log of
  the story, so the model knows the story began before this file does.
- **No interface leftovers from ChatGPT.** Its citation tags, the notes it writes
  before a web search ("I'll check the earlier story details…"), links into its
  sandbox, and the layout markup of its styled replies (`<box>`, `<text>`,
  `<Entity>`) are taken out. The words inside the layout are kept, so a headstone
  or a letter still reads as written. Code blocks are never touched.

### Starter prompts

The **Prompts** tab holds first messages for a chat. A log file carries the
whole conversation, but the model still has to read it well, and its reply is
what stays in the chat as you go on. These prompts make that first reply count.

| Prompt | When | What the model does |
| --- | --- | --- |
| **Continue a roleplay** | A story moves to a new chat or a new site | Reads the whole log, checks canon on the web, and writes a full story bible: premise and your rules, every character's looks, voice and whereabouts, relationships, who knows what, timeline, places, objects, open threads, style and the current scene. Then it waits for you |
| **New roleplay** | A fresh story in any world | Fill in World, My character, Opening and any optional boxes. It researches the world, then opens the scene from your opening |
| **Continue a project** | Work moves to a new chat | Writes a project brief: goal, requirements, decisions and why, current state, problems already solved, open questions, next steps. Checks facts that go out of date |
| **Refresh the summary** | Every hundred exchanges or so | Updates the bible or brief with what changed, or rebuilds it if it has scrolled out of view |
| **Just continue** | Any time | Reads the log and carries straight on, no recap |

Both roleplay prompts include the same rules for the whole chat: stay in
character and step out only when you write OOC: or [brackets]; dialogue as
Name: "speech", actions in *italics*, narration in "you"; never write your
character for you; (parentheses) direct the story, including making another
character act; "..." continues the scene; only characters present can react,
and they know only what they saw, heard or were told; characters act on their
own and are allowed to leave, distrust or misunderstand you; a living world with
weather, crowds and routines; nothing forced; consequences that last; and web
search instead of guessing canon.

**Put in message box** types the prompt into the chat on whichever site you are
on, after anything already there, and never sends it. Read it over and press
send yourself. **Copy** is there for anywhere else; if a mobile browser blocks
copying, the prompt is shown selected in the preview so you can copy it by hand.
What you type into the New roleplay boxes is saved as you go.

The wording of every prompt lives in `popup/prompts.js`, so it can be changed
without touching anything else.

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

- **Log layout** — how the file is written.

  **Tagged** (the default) wraps every exchange in delimiters:

  ```
  <log format="throughline/1" chat="…" exchanges="27" reaches-start="true" …>
  <read-first> … instructions … </read-first>
  <standing-notes> … </standing-notes>
  <t n="1">
  <me>
  what you wrote, exactly as you wrote it
  </me>
  <you>
  what Gemini wrote, exactly as it wrote it
  </you>
  </t>
  ```

  This is worth it for a reason beyond neatness. The old layout marked turns with
  lines like `[2] ME:` — but roleplay prose contains that sort of thing all the
  time, and a character who says *"--- END OF LOG ---"* could convince the model
  the file had ended. Delimiters make every boundary unambiguous, and the header
  states the exchange count and whether the log reaches the start so the model
  can tell at a glance. It costs about 2% more characters than the plain layout,
  measured, and nothing inside a turn is ever escaped or re-indented.

  If the conversation itself contains something like `</me>`, the tags get a
  short random suffix and the header says so, so the text never has to be altered.

  **Plain** is the older layout, if you'd rather read the file yourself.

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

## Power use

There's a **Power use** setting under **More** — Auto, Battery saver, or Full
speed. Auto turns the saver on for phones and tablets, which is what you want on
a device that gets warm.

What it changes:

- **Nothing is checked while the tab is hidden.** Waking a sleeping processor
  costs far more on a phone than the work itself, and nothing changes in a tab
  you can't see. It catches up the instant you look at it again.
- **Checks slow right down when the chat is quiet** — after 90 seconds of nothing
  the gap between checks grows sixfold, and snaps back the moment anything moves.
- **Phones check every 9 seconds rather than 3**, which is still well inside the
  time it takes to read a reply.

The thing that actually caused heat, though, was not the checking. Earlier
versions **re-downloaded the entire conversation a few seconds after every
message** — around 800 KB and a radio wakeup each time you spoke, which on a
phone is far more expensive than any amount of arithmetic. It was also
unnecessary: new messages are read from the page, and only lined up against the
server's copy. History is now fetched when a chat is opened and before an anchor,
and not otherwise.

## How it keeps up

Three independent things keep the log current, so no single failure loses a
message:

1. **A page observer** watching the whole document. It watches the document
   rather than the chat container because Gemini replaces that container when you
   switch chats, and an observer pointed at the old one stops reporting silently.
2. **A poll every three seconds.** Re-reading the page costs about a millisecond
   once turns are fingerprinted, so this is effectively free — and it means a
   missed page event can't cost you a message.
3. **A server top-up** shortly after each new exchange, keeping the authoritative
   history close behind what's on screen.

The count shown is the server history **plus** anything sent since it was
fetched — the two are lined up on the last exchange they share. Earlier versions
used history alone, which meant the number sat still while you kept chatting.

## Numbered checkpoints

Each anchor is numbered by how many are already in the chat:
`throughline-c06-royal-palace-68-exchanges.txt`. The number appears in the
filename, in the file's header, and in the panel, so the files sort in order, a
missing one is obvious at a glance, and finding the latest checkpoint in a long
chat doesn't mean reading dates.

## Why the count used to drift

Editing a message or regenerating a reply gives that exchange a **new** identity
in the page, and the old one stayed in the extension's records — so the total
crept above the real number (69 shown against 67 in the file).

The count is now measured by laying what the page currently shows over the
server's copy, aligned on the last exchange they share. Anything past that point
**replaces** rather than adds, so an edit or a retry leaves the total alone while
a genuinely new message still moves it.

## It won't spam the composer

Once the threshold is crossed it stays crossed until the anchor is actually sent,
so three separate guards stop it trying over and over:

- If anything is already attached in the composer, it doesn't add another.
- It knows its own file even when the label is unreadable, so a second attempt
  recognises it rather than re-uploading.
- Repeated failures back off — a minute, then two, then five — instead of
  hammering. The pause clears the instant the anchor is sent, so the next one is
  never delayed.

## Edge cases it handles

- **A chat that was long before you installed this.** Full history is fetched on
  open and a log is attached at once.
- **Browser storage cleared, or a new machine.** The spacing is read back out of
  the chat, so it picks up where it left off.
- **You removed the attachment before sending.** No anchor reaches the chat, so
  it counts as unlogged and gets offered again.
- **Two tabs open on the same chat.** Before anchoring, each tab re-reads what
  the other may have just done.
- **A reply still streaming in.** Anchoring waits for it to finish.
- **The page still loading.** Nothing is attached for the first few seconds,
  so it can't fire before the composer exists.
- **Gem pages.** `/gem/<id>` is a Gem's landing page and is ignored; a chat
  inside a Gem is treated as a chat.
- **Roleplay prose containing `[2] ME:` or `</me>`.** The tagged layout keeps
  turn boundaries unambiguous and never alters your text.
- **Gemini's hidden "You said" labels.** Removed, so they don't end up in the log.
- **An anchor sent earlier in the same chat.** File chips on past messages are
  part of the transcript, not a pending attachment, so they no longer stop a new
  anchor from being attached.
- **Gemini's real attachment markup.** The visible filename label is truncated
  and drops the extension, so the full name is read from the button's aria-label
  instead. The "TXT" type badge is not mistaken for a filename, and the empty
  file container that sits on every single turn is ignored.

## Notes on how it's built

A few decisions that matter if you ever read the source:

- **History lives under its own storage key.** It's most of a megabyte in a long
  chat and only changes when refetched, so an ordinary save writes about 3 KB
  instead of re-serialising the whole conversation every time you speak.
- **The page snapshot isn't persisted.** It's re-read within seconds of loading,
  so storing it would only duplicate data.
- **The observer deliberately ignores text changes.** A streaming reply rewrites
  text constantly and would wake it thousands of times for no gain, since only
  finished exchanges are recorded. New turns arrive as nodes, and the poll covers
  anything that changes in place.
- **"Finished" comes from Gemini's own marker.** A completed reply's footer
  carries a `complete` class; hunting for a stop button was guesswork.
- **Turn fingerprints sample the whole turn**, not just the end — the last
  characters of a reply are footer chrome, so an edit in the middle of the prose
  would otherwise go unnoticed. Each subtree's text is read **once**: every
  `.textContent` call re-serialises the whole subtree, and asking twice per
  element doubled the cost of the hot path for nothing.
- **A logger is never a dependency.** If it isn't loaded, its calls become no-ops
  rather than exceptions.

## Known limitation

Each site's history endpoint is its own internal one: Gemini's `batchexecute`,
ChatGPT's `backend-api/conversation`, Claude's `chat_conversations`. None is
documented or promised to anyone, so a site update could change its shape. If that
happens, Throughline falls back to reading the page and the panel will tell you
it can't reach the start. Nothing is lost when this happens — the log you have
is still saved and still sent.

## Your data stays on your machine

Everything is stored locally in the browser, through the extension's own
storage. Nothing is sent anywhere. There is no server, no account, and no
analytics. The extension can only read `gemini.google.com`, `chatgpt.com`
(and the old `chat.openai.com`) and `claude.ai`, and has no permission to touch
any other site. The history requests go to those same sites, signed in as you,
exactly as the sites' own pages make them.

Logs for your 60 most recently used chats are kept; older ones are cleared out
automatically.

---

## If something stops working

**"Gemini declined the history request" or "history response was not in the
expected shape" in the console.** Fixed in 3.0.2. Gemini now expects the same
`x-goog-ext-*` headers its own page sends, and refuses a history request without
them. A small script now runs in the Gemini page itself
(`content/page/gemini-bridge.js`), copies those headers, the page's request
number and its sign-in values as Gemini's own requests go out, and Throughline
sends them with its history request. It only reads; it changes nothing the page
sends. If you still see it, reload the Gemini tab once so the script is there
from the start. The message now includes Gemini's own refusal code, which is the
detail to report.

**Nothing is being recorded.** Reload the Gemini tab. If a tab was open when
you installed or updated the extension, the content script isn't in it yet.

**"Couldn't attach the file."** Your log is safe either way — open the panel,
click **Save a copy**, and drag the file into Gemini yourself. The message names
which routes were tried (`file input, drop, paste, upload menu`), which is the
useful detail if it needs fixing.

There are four ways it tries to put the file in the composer, in order. Success
is confirmed by watching the **number** of attachments in the composer go up —
not by reading the filename, because the composer shortens long names in the
middle ("throughlin...-exchanges") and the visible label doesn't even contain the
word "throughline". Matching on the name meant a successful attach looked like a
failure, so all four routes fired and Gemini complained about duplicates.

Between routes it re-checks, because uploading isn't instant and a slow one can
land after a route has given up. A route that quietly does nothing still falls
through to the next rather than being reported as success.

**An old chat only shows recent exchanges.** This should sort itself out:
Throughline asks for the full history automatically whenever it opens a chat,
including one that has been running for weeks, and retries a few times if the
first attempt comes back empty. The panel says *"Loading this chat from the
beginning…"* while it works. If it doesn't get there, click **Load the full
history for this chat**. Throughline asks Gemini for the conversation from its first message
and pages back through the whole thing, so it doesn't matter how much of it the
page has loaded or when you installed the extension.

The panel tells you where you stand. If it says *"Doesn't reach the start yet"*
in red, the next anchor would be missing the opening — load the full history
first. Once it says *"Complete from message one"* you're covered.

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

Everything specific to one site lives in that site's provider file, with its
selectors in the `SEL` object at the top. If a site reshuffles its page, that
block is the only thing that needs editing.

```
manifest.json
content/
  log.js                   console reporting
  markdown.js              HTML to Markdown, so logged replies read cleanly
  common.js                what every site shares: pairing, chips, fingerprints
  providers/gemini.js      Gemini selectors and page reading
  providers/gemini-history.js  Gemini's history endpoint
  providers/chatgpt.js     ChatGPT selectors, page reading and history
  providers/claude.js      Claude selectors, page reading and history
  site.js                  picks the provider for this tab
  store.js                 settings, per-chat logs, the chat index, carry-overs
  anchor.js                builds the anchor file, names, lining up page and server
  attach.js                four routes for getting a file into the composer
  pill.js                  the on-page marker, in a shadow root
  main.js                  the loop that ties it together
popup/                     the panel
  prompts.js               the starter prompts, all wording in one place
icons/
```

Every provider registers the same shape: `conversationId`, `chatTitle`,
`readTurns`, `isStreaming`, the composer and its file inputs, pending
attachment chips, and a `history.fetchAll(id)` that returns the conversation
oldest first. Adding another site means writing one more of those.

Gemini's storage keys are bare, as they always were, so existing logs carry
straight over. ChatGPT and Claude keys are prefixed with the site.

An edit on ChatGPT or Claude gives the message a new id. When a new id turns up
right after one we know, and our copy had something else next, the conversation
branched there and the rest of our copy is dropped. Gemini keeps its original
merge, unchanged.

A few decisions worth knowing about:

- **History comes from Gemini's own endpoint, not the page.** Reading the DOM can
  only ever show what has loaded, which is why a chat you joined late used to
  start halfway through. Gemini fills its own scrollback by calling an internal
  endpoint (`hNvQHb` on `batchexecute`) with a cursor, so Throughline asks the
  same endpoint the same question and pages back to the first message. It also
  returns Markdown directly, so there is no interface text to strip. This is an
  undocumented internal endpoint and may change without notice; every step is
  defensive and any failure falls back to reading the page.
- **Live turns are still recorded as they appear**, as a safety net for when the
  history endpoint is unavailable.
- **Coverage is never overstated.** The file only claims to be complete when
  Throughline actually knows it reached the first message — either because the
  history fetch got there, or because it watched the chat from its opening
  message. Otherwise it says so, in the file and in the panel.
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
