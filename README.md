# Throughline

**A memory keeper for Gemini on the web.**
By Kaushal Bhingaradia.

Gemini forgets. In a long chat, a roleplay running for hours or a story you are
drafting over days, the earlier turns fall out of what it can see and it starts
contradicting things you settled twenty messages ago.

Throughline keeps its own record. It writes down every exchange as it happens,
and every few exchanges it quietly attaches that record to your composer as a
text file. You type your next message as normal, hit send, and Gemini gets the
whole conversation back alongside it.

You never have to export anything by hand.

---

## Installing it in Brave

1. Open `brave://extensions` in a new tab.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked**.
4. Select the `throughline` folder, the one containing `manifest.json`.
5. Open Gemini. If a Gemini tab was already open, reload it once so the extension
   attaches to the page.

The same steps work in Chrome, Edge, and other Chromium browsers at their own
extensions page. It also runs in Orion on iOS.

**One thing to know:** the browser identifies an unpacked extension by its folder
path. If you move or rename the folder, it becomes a different extension with
empty storage. Nothing is really lost, because it refetches each chat from
Gemini, but you will see it re-sync once per conversation.

---

## Updating

Paste the new files over your folder, press **Reload** on the Throughline card at
`brave://extensions`, then reload any open Gemini tab. That last step matters:
the page loads its copy of the code when it opens, so an already-open tab keeps
running the old version until you refresh it.

The panel shows the version next to the name. It reads that from the running
extension rather than from anything written by hand, so if the number matches
what you just pasted in, the browser really is running it.

The panel also checks the repo once a day and tells you when a newer release is
out. It cannot install it for you. A browser will not let an extension rewrite
its own files, which is a sensible rule, so updating stays a paste and a reload.

---

## Using it

There is usually nothing to set up. Open a chat and it starts keeping the log.

A small pill sits in the bottom right of the page showing how much has been
recorded and how far off the next checkpoint is. Click it to attach the log right
away.

When a checkpoint lands you get a one line notice saying so. The file is now in
your composer. Write your message and send as usual.

### The panel

Click the Throughline icon in your toolbar.

| Control | What it does |
| --- | --- |
| The switch, top right | Pauses recording |
| **Attach the log every** | How many exchanges between checkpoints. Pick a preset or type any number from 1 to 200 in the box next to them |
| **Standing notes** | Text pinned to the top of every file |
| **Attach now** | Attaches the log this instant, whatever the count |
| **Save a copy** | Downloads the log as a file |
| **Load the full history for this chat** | Fetches the chat from its first message |

The tally marks show exchanges since the last checkpoint, struck through in
fives. The number under them reads "5 of 12" once a checkpoint has been sent, or
"27 unlogged" when none has, so you can always see where you stand.

The presets are 4, 6, 8, 12 and 16, and the box beside them takes any number you
want. Type it and press Enter, or just click away. It lights up when it holds a
number that is not one of the presets, and an empty or silly value snaps back to
what was already set rather than being saved. Twelve tends to suit roleplay,
since edits and retries are common and a longer gap gives you room to work.

### Standing notes

The most useful setting for long running fiction. Anything here goes at the top
of every file, so it never gets buried:

```
Kaito is left-handed and never uses honorifics.
The city is always raining.
Never break third-person past tense.
Mira does not know about the ledger yet.
```

For other work the same field holds project constraints, house style, naming
conventions, or decisions that must not drift.

### Under "More"

**Power use.** Auto, Battery saver, or Full speed. Auto turns the saver on for
phones and tablets, which is what you want on a device that gets warm.

**Log layout.** Tagged is the default and wraps every exchange in delimiters:

```
<log format="throughline/1" chat="…" checkpoint="6" exchanges="68" reaches-start="true">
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
lines like `[2] ME:`, but roleplay prose contains that sort of thing all the
time, and a character saying "END OF LOG" could convince the model the file had
finished. Delimiters make every boundary clear. It costs about 2% more
characters, measured, and nothing inside a turn is ever escaped or re-indented.
Plain is the older layout if you would rather read the file yourself.

**Shorten the middle if the log gets too big to send.** Off, and it should stay
off. By default nothing is ever shortened. Every exchange goes out in full from
the very first one, which is the whole point. It exists only for chats so long
that Gemini refuses the upload, and even then it protects both ends: the first 10
exchanges where the characters and rules get established, and the most recent 14
which carry the current scene.

**Report to the browser console.** See below.

**File type.** `.txt` by default because Gemini's uploader is happiest with it.

**Clear the log for this chat.** Starts that chat's record over.

---

## Watching it work

Open the console (F12) and filter for **Throughline**. Gemini's own console is
noisy, and warnings like `No ID or name found in config` come from Google's code
rather than this, so the filter matters.

```
Throughline v2.1.0 watching this tab       {every: 12, batterySaver: false, checkEvery: "3000ms"}
Throughline chat opened                     {id: "512caf…", kept: 0, history: 0}
Throughline loaded whole chat from the server, 67 exchanges over 1 page(s) - 412ms
Throughline recorded, 68 exchanges, 9 since checkpoint  {source: "history + page"}
Throughline checkpoint due, 12 exchanges since the last one (every 12)
                                            {checkpointsFound: 5, atExchanges: [8,20,32,44,56]}
Throughline attached via file input - 507ms  {file: "throughline-c06-…-68-exchanges.txt"}
Throughline checkpoint sent with your message  {atExchange: 69}
```

Every line carries a number rather than a reassurance, so a miscount or a slow
attach shows up instead of being guessed at.

---

## Numbered checkpoints

Each file is numbered by how many are already in the chat, like
`throughline-c06-royal-palace-68-exchanges.txt`. The number appears in the
filename, in the file's header and in the panel, so the files sort in order and a
missing one is obvious.

---

## Attaching, and what happens if you remove the file

There are four ways it tries to put the file in the composer. Success is
confirmed by watching the number of attachments go up, not by reading the
filename, because the composer shortens long names in the middle
("throughlin...-exchanges") and the visible label does not even contain the word
"throughline". Between attempts it re-checks, because uploading is not instant
and a slow one can land after an attempt has given up.

It also remembers which method worked and tries that one first next time, so
after the first attach it is usually under a second.

**If you take the file off before sending**, which you would do to go back and
edit an earlier message, the log has not gone out. Throughline notices the
difference between a file that was sent and one that was removed, and it does not
count a removed file as delivered. It will not immediately push another one at
you either, because that would fight you while you are editing. It waits until
the conversation moves on and then puts it back. You will see a note saying so,
and you can always click the pill to add it straight away.

---

## Power use

Three things keep the load down, and one of them mattered far more than the
others.

The one that mattered: earlier versions re-downloaded the entire conversation a
few seconds after every message. That was around 800 KB and a radio wakeup every
time you spoke, which on a phone costs much more battery than any amount of
calculation. It was also unnecessary, since new messages are read from the page.
History is now fetched when a chat opens and before a checkpoint, and not
otherwise.

The other two: nothing is checked while the tab is hidden, and checks slow right
down when the chat is quiet, speeding back up the moment anything moves. On
phones the gap between checks is 9 seconds rather than 3, which is still well
inside the time it takes to read a reply.

---

## How it keeps up

Three independent things keep the log current, so no single failure loses a
message.

A page watcher, pointed at the whole document rather than the chat container,
because Gemini replaces that container when you switch chats and a watcher
pointed at the old one stops reporting without saying so.

A check on a timer, as a safety net. Reading the page costs about 3ms on a 300
exchange chat once turns are fingerprinted, so this is close to free, and it
means a missed page event cannot cost you a message.

And the server copy, fetched when a chat opens, which is what lets a chat you
joined late come out whole.

The count you see is the server's copy with anything sent since laid over the
top, lined up on the last exchange the two share.

---

## Edge cases it handles

- A chat that was long before you installed this. The full history is fetched on
  open and a log is attached at once.
- A branched chat. Branching copies the earlier turns across, attachments and
  all, so the branch inherits whatever checkpoint file the parent had. There is no
  way to be sure its contents really came with it, so an inherited file is not
  trusted for counting. The branch is treated as unlogged and gets a fresh
  checkpoint, after which counting works normally. The numbering carries on from
  the inherited file rather than restarting.
- Storage cleared, or a new machine. The spacing is read back out of the chat, so
  it picks up where it left off.
- You removed the file before sending. It knows, and it waits for you.
- Two tabs open on the same chat. Each re-checks what the other may have just
  done before attaching.
- A reply still streaming in. Attaching waits for it to finish, using the marker
  Gemini itself puts on a finished reply.
- The page still loading. Nothing is attached for the first few seconds.
- Gem pages. `/gem/<id>` is a Gem's landing page and is ignored. A chat inside a
  Gem is treated as a chat.
- Editing a message or regenerating a reply. Those replace an exchange rather
  than adding one, so the total stays right.
- Prose containing `[2] ME:` or `</me>`. Turn boundaries stay clear and your text
  is never altered.
- Gemini's hidden "You said" labels. Removed, so they stay out of the log.
- A checkpoint sent earlier in the same chat. Its file chip is part of the
  transcript, not something waiting to go, so it does not block a new one.

---

## Your data stays on your machine

Everything is stored locally in the browser through the extension's own storage.
Nothing is sent anywhere. There is no server, no account and no analytics. The
extension can read `gemini.google.com` and nothing else, apart from checking the
GitHub releases page for a version number.

Records for your 60 most recently used chats are kept and older ones are cleared
out. That only removes Throughline's cached copy, never your actual conversation,
and reopening such a chat refetches it in a second or two.

---

## If something stops working

**A branched chat says 2 of 14 when I never sent a checkpoint in it.** That was
fixed in 2.2.0. Earlier versions counted the file the branch inherited from its
parent. If you are on an older build, click the pill once to send a fresh one.

**The count does not move when I send a message.** Reload the Gemini tab first,
since an already-open tab runs the old code until you refresh it. If it persists,
open the console and filter for Throughline: the `recorded` lines show the count
after every exchange.

**Nothing is being recorded.** Reload the Gemini tab. If a tab was open when you
installed or updated, the code is not in it yet.

**"Couldn't attach the file."** Your log is safe. Open the panel, click **Save a
copy** and drag the file in yourself. The message names which methods were tried,
which is the useful detail if it needs fixing.

**An old chat only shows recent exchanges.** This normally sorts itself out, since
the full history is fetched whenever a chat opens and retried a few times if the
first attempt comes back empty. If it does not, click **Load the full history for
this chat**. The panel tells you where you stand: red text saying it does not
reach the start means the next file would be missing the opening.

**Gemini re-summarises the scene.** The file asks it not to. If it does anyway,
add a line to your standing notes: "Never recap. Continue directly from the last
entry."

**A character forgot something established early on.** The file tells the model
that the earliest entries bind it as tightly as the most recent, and that age is
not the same as being superseded. If one detail keeps slipping, promote it to
**Standing notes**, which sits above the log and is never shortened.

**Gemini rejects the upload.** You have hit its size limit, which takes a very
long chat. In order of preference: raise the interval to 12 or 16, use **Save a
copy** and attach it by hand, and only as a last resort turn on **Shorten the
middle**. Measured sizes for a typical prose roleplay:

| Exchanges | File | Roughly |
| --- | --- | --- |
| 150 | 318 KB | 81k tokens |
| 300 | 634 KB | 162k tokens |
| 600 | 1.3 MB | 325k tokens |
| 1000 | 2.1 MB | 541k tokens |

A thousand exchanges still fits inside Gemini's context window, so for any
realistic roleplay you should never need to shorten anything.

---

## Known limitation

The history endpoint is Google's own internal one. It is not documented and not
promised to anyone, so a future Gemini update could change its shape. If that
happens, Throughline falls back to reading the page and the panel tells you it
cannot reach the start. Nothing is lost when it happens: the log you have is
still saved and still sent.

---

## For anyone maintaining this

Everything Gemini specific lives in one place, the `SEL` object at the top of
`content/dom.js`. If Google reshuffles the DOM, that block is the only thing that
needs editing.

```
manifest.json
content/
  log.js        console reporting
  markdown.js   HTML to Markdown, so logged replies read cleanly
  dom.js        every Gemini selector, and reading turns off the page
  history.js    fetching the conversation from Gemini's own endpoint
  store.js      settings and per chat records
  anchor.js     builds the file, indexes checkpoints, decides what to send
  attach.js     four ways to get a file into the composer
  pill.js       the on page marker, in a shadow root
  main.js       the loop that ties it together
popup/          the panel
icons/
```

Decisions worth knowing about:

History comes from Gemini's own endpoint rather than the page. Reading the DOM
can only show what has loaded, which is why a chat you joined late used to start
halfway through. Gemini fills its own scrollback by calling `hNvQHb` on
`batchexecute` with a cursor, so Throughline asks the same endpoint the same
question and pages back to the first message. It returns Markdown directly, so
there is no interface text to strip.

Coverage is never overstated. The file only claims to be complete when it is
known to reach the first message, either because the history fetch got there or
because it watched the chat from the opening message.

Attaching is not sending. A file in the composer can still be removed, so it is
recorded as pending and only counted once it actually reaches the chat.

History lives under its own storage key. It is most of a megabyte in a long chat
and only changes when refetched, so an ordinary save writes about 3 KB instead of
re-serialising the whole conversation every time someone speaks.

The page watcher ignores text changes on purpose. A streaming reply rewrites text
constantly and would wake it thousands of times for no gain, since only finished
exchanges are recorded.

Turn fingerprints sample the whole turn rather than just the end, because the
last characters of a reply are footer furniture and an edit in the middle of the
prose would otherwise go unnoticed. Each subtree's text is read once, since every
`textContent` call re-serialises the whole subtree.

A logger is never a dependency. If it is not loaded its calls do nothing rather
than throwing.

---

Copyright (c) 2026 Kaushal Bhingaradia. All rights reserved.
