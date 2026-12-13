# Throughline

**Keep the conversation. Skip the recap.**

Three hours into a roleplay, the AI forgets who knows the secret. Halfway through
a project, it suggests the plan you ruled out yesterday. Even in a casual chat,
you can end up explaining the same thing twice.

I built Throughline because I wanted to pick up where I left off. It keeps a
local log of your chats in Gemini, ChatGPT, and Claude. At the interval you
choose, it attaches a **memory anchor** to your next message. The file gives the
AI earlier messages and any notes you pinned. You keep typing and send when
you're ready.

Use it to stay in character, carry a decision through a long project, or keep a
conversation going without having to tell the whole story again.

Made by Kaushal Bhingaradia. [Get Throughline](https://github.com/kashrtx/throughline/releases/latest).

---

## What it does

- Keeps a local chat log and fetches earlier messages when the provider makes
  them available.
- Attaches an anchor at the interval you choose for each site. Automatic uploads
  run one at a time, in the focused chat tab.
- Reads the rendered page for message roles, editors, menus, and file tiles so
  it can recover from changes to desktop and mobile layouts.
- Knows when you edit a message or regenerate a reply, so those don't count as
  new messages.
- Lets you pin notes to a chat (character sheets, rules, anything that must not
  slip) so they ride along at the top and bottom of every file.
- Moves a chat from one site to another with its whole history, so you can start
  a story on ChatGPT and carry on in Gemini or Claude.
- Has a Prompts tab with ready made first messages that make the AI rebuild
  everything it needs to remember, right in the chat.

---

## Installing

### Chrome, Brave, Edge and other Chromium browsers

Download the Chrome ZIP from [Releases](https://github.com/kashrtx/throughline/releases)
and extract it first, or use the source folder from this repo.

1. Open your browser's extensions page (`chrome://extensions`,
   `brave://extensions` or `edge://extensions`).
2. Turn on **Developer mode** in the top right corner.
3. Click **Load unpacked** and pick the `throughline` folder, the one with
   `manifest.json` in it.
4. If you already had a chat tab open, reload it once so Throughline can attach
   to the page.

Desktop and mobile layouts can differ. The mobile upload tests exercise a
narrow viewport and Gemini's bottom sheet. Installation on iPhone and Android
depends on the extension APIs supported by your browser.

One thing to know: the browser recognises an unpacked extension by its folder
path. If you move or rename the folder, it counts as a new extension with empty
storage. Your chats aren't lost, since Throughline fetches them again, but you'll
see it resync each one.

### Firefox

Download the Firefox ZIP from [Releases](https://github.com/kashrtx/throughline/releases).
For a temporary test install, extract it, open `about:debugging`, choose
**This Firefox → Load Temporary Add-on**, and select `manifest.json`.
A permanent install needs Mozilla signing; the release ZIP is unsigned.
Both browser packages now come from the same source on `main`.
See [building and releasing](docs/RELEASING.md) for signing and release details.

### Updating

Browser store installations receive approved updates through the browser.
For a GitHub ZIP installation, replace the files in the same folder and reload
the extension. Refresh open chat tabs after an update. The panel shows the
version currently loaded.

---

## Day to day

Open a chat and it starts keeping the log. That's really it.

### The pill

A small pill sits in the bottom right of the page, just above the message box,
showing how many exchanges are logged and how far you are from the next
checkpoint. Tap it to attach the log right away. When a file is waiting in your
message box it says "checkpoint on your next message", and after you send, the
count starts over.

### The Memory tab

Click the Throughline icon in your toolbar.

| Control | What it does |
| --- | --- |
| The switch, top right | Pauses logging |
| The tally marks | Exchanges since the last checkpoint, crossed off in fives |
| **Auto-attach** | One row per site. Tap minus or plus, hold to go faster, or type any number from 1 to 500 |
| **Standing notes for this chat** | Notes pinned to every checkpoint in this chat |
| **Notes for every chat** | Notes added to every checkpoint everywhere |
| **Attach now** | Attaches the log this second, whatever the count says |
| **Save a copy** | Downloads the log as a file |
| **Continue from another chat** | Brings another chat's whole log into this one, or saves or deletes a chat's log |
| **Load the full history for this chat** | Fetches the chat from its very first message |

### How often to attach

Prefer to choose when ChatGPT gets a recap? Uncheck **ChatGPT** under **Auto-attach**.
Gemini and Claude keep their own schedules. Turn off the main checkbox for manual
mode everywhere. The extension keeps logging and remembers your site choices.
Re-enabling automation can attach a checkpoint immediately if one is due.

Every site handles a long chat differently, so each one has its own number.
These are the ones that work for me:

| Site | Every | Why |
| --- | --- | --- |
| Gemini | 13 | It lets go of recent messages early, so it needs the file often |
| ChatGPT | 80 | The thinking models keep a lot in view; drop to 30 or 40 if you use Instant |
| Claude | 100 | It remembers recent messages really well, but every file stays in the chat at full size, so attaching often just fills it up |

Those are the starting numbers. Change any of them from any tab, and if you ever
want them back there's a **Use suggested** link right under the rows.

If the AI forgets something shortly before a checkpoint is due, lower that
site's number a little. On Claude, if you see it "organizing its thoughts", that
means it's summarising older parts of the chat, which is a good moment to press
**Attach now**.

### Standing notes

This is the setting I'd tell anyone to use. Whatever you put here goes at the top
of every file and again at the very end, which is where an AI pays the most
attention. Each chat has its own notes, and they travel with it when you move it
to another site.

```
Mira is left-handed and never says sorry.
It is always raining in the port city.
Juno doesn't know Mira sold a year of her memories.
Keep the story in second person.
```

There's also a box for notes that apply to every chat, which is better for how
you like replies written ("around 400 words, British spelling") than for story
details.

### Moving a chat to another site

Say you started on ChatGPT and want to carry on in Gemini because it writes
emotion better. Open a new chat on Gemini, open the panel, pick the old chat from
the list under **Continue from another chat**, and press **Bring it here**.

The whole log goes into your message box, along with a starter prompt if you
leave that box ticked. From then on every checkpoint in the new chat starts with
the old story, numbered first, with a note saying where it came from. The chat's
standing notes come along too.

### Saving or deleting an old chat's log

Throughline remembers chats even after you delete them on the site, which has
saved me more than once: if a chat gets deleted by accident, the whole story is
still in that list, ready to bring into a new chat.

Tap a chat in the **Continue from another chat** list and two options show up
under it. **Save its log** downloads the full log as a file, and it works from any
tab, so you don't need a chat open. **Delete** gets rid of Throughline's copy
for good, after asking you first. It never touches the chat on the site itself,
but if you already deleted it there, this is the last copy, so the confirm box
offers to save it before you go ahead.

One thing to know: if the chat is still open in a tab, Throughline will start
logging it again. Close the tab first.

---

## The Prompts tab

The log carries the whole conversation, but the AI still has to read it properly,
and its first reply is what stays in the chat as you keep going. These prompts
make that first reply count.

| Prompt | Use it when | What happens |
| --- | --- | --- |
| **Continue a roleplay** | A story moves to a new chat or a new site | The AI reads the whole log, checks the source material online, and writes a full story bible: the premise and your rules, every character's looks, voice and whereabouts, relationships, who knows what, a timeline, places, important objects, open threads and the current scene. Then it waits for you |
| **New roleplay** | You're starting a fresh story | Fill in a few boxes and it researches the world, then opens the scene from your first move |
| **Continue a project** | Work moves to a new chat | It writes a project brief: the goal, requirements, decisions and why they were made, where things stand, problems already solved, and next steps |
| **Refresh the summary** | Every hundred exchanges or so | It updates the story bible or brief with what changed, or rebuilds it if it's scrolled out of view |
| **Just continue** | Any time | It reads the log and carries straight on, no recap |

Both roleplay prompts come with the same set of rules for the whole chat. The AI
stays in character and only steps out when you write `OOC:` or use [square
brackets]. Dialogue looks like `Name: "words"`, actions are in *italics*, and the
narration talks to you as "you". It never writes your character for you.
Anything in (parentheses) is you directing the story, so you can make another
character speak or act and it'll play it out. Only characters who are actually in
the scene can react, and they only know what they saw, heard or were told. They
get their own goals and moods, and they're allowed to leave, distrust you or get
the wrong idea. The world keeps moving in the background, nothing gets forced,
and consequences stick.

**Put in message box** types the prompt into the chat for you without sending it,
so you can read it over first. **Copy** is there if you'd rather paste it
yourself. If a phone browser won't let it copy, the prompt opens in the preview
already selected.

### Filling in New roleplay

Only World, My character and Opening are needed. The others are optional and
simply drop out of the prompt if you leave them empty. Write the opening the way
you'd write any message: (parentheses) to set the scene, *asterisks* for what you
do, and plain lines for what you say.

Here are a few to show the range.

**A real place and time**

| Box | What I'd put |
| --- | --- |
| World | A pirate radio station on an abandoned sea fort off the English coast, 1966 |
| My character | Juno Hale, 22, the station's newest DJ. Bleached hair, a borrowed leather jacket, never without her headphones. Quick talking and fearless on air, but terrified of the open water all around the fort |
| Where things stand | The government has just announced it will shut the pirate stations down. A supply boat hasn't come in four days. The station manager is hiding how little money is left |
| Who's around | Teddy the engineer, Mags the cook, Victor the station manager |
| Tone | Warm and funny, with a growing sense that something is about to end |
| Opening | (Midnight, a storm rolling in. The generator keeps cutting out.) *taps the microphone and flips the switch* Good evening, sailors and insomniacs. This is Radio Gull, and we're still here. |

**Cosy fantasy**

| Box | What I'd put |
| --- | --- |
| World | An original world: a mountain town where the night market only appears when the fog rolls in, and the stallholders are spirits who trade in favours, not coins |
| My character | Bram Oduya, 30, a half giant baker who moved to town to open a bakery. Seven feet tall, flour on everything, gentle voice. Can't lie, physically, which the spirits find fascinating |
| Where things stand | Bram's bakery opened a week ago. Last night a fox spirit paid for a loaf with "one small favour, to be named later" |
| Tone | Cosy slice of life, gentle mystery |
| Opening | (Early morning. Fog is pressing against the bakery window and a small fox is sitting on the doorstep.) *wipes my hands on my apron and opens the door* You're early. The bread isn't out yet. |

**A classic story world**

| Box | What I'd put |
| --- | --- |
| World | Sherlock Holmes's London, 1891, during the weeks Holmes is believed dead |
| My character | Ada Kemp, 26, a typist at a London insurance office who notices patterns other people miss. Practical boots, ink stained cuffs, a bicycle she isn't supposed to ride in a skirt |
| Where things stand | Ada has found three insurance claims that don't add up, all linked to the same shipping firm. Dr Watson is grieving and has stopped taking cases |
| Who's around | Dr Watson, Mrs Hudson, Inspector Lestrade |
| Tone | Slow burn mystery, foggy and atmospheric |
| Opening | (A grey afternoon on Baker Street. The door of 221B is closed and the curtains are drawn.) *knocks twice, holding a folder of claim papers against my chest* Dr Watson? I'm sorry to call unannounced. I think someone is getting away with murder. |

After that, start a new chat on whichever site you like, press **Put in message
box**, read it over and send. Throughline logs from there, and that first message
stays at the top of every checkpoint, so the setup never gets forgotten.

---

## What the AI actually gets

Each checkpoint is a plain text file. It opens with a short set of instructions
(read all of it, don't recap, treat the earliest entries as just as binding as the
latest, and continue from the final one), then your standing notes, then a short
list of names that recur in the story with where each one first appears, then
every exchange in order:

```
<t n="1">
<me>
what you wrote, exactly as you wrote it
</me>
<you>
what the AI wrote, exactly as it wrote it
</you>
</t>
```

Nothing inside a turn is rewritten. The only things taken out are bits of the
site's own interface that sneak into replies, like citation tags, hidden
reasoning, tool output and layout markup. Code blocks are never touched.

Files are numbered (`throughline-c04-...`) so they sort in order and a missing one
is obvious.

---

## Your data

Throughline saves chat logs, notes, and preferences in browser extension
storage. It requests chat history from Gemini, ChatGPT, or Claude using the
signed-in session. An anchor goes to the active provider when Throughline
uploads it to the composer. Throughline has no separate server, account, or
analytics.

By default it keeps a local copy of the 60 most recently used chats. Removing
one of those copies leaves the original conversation in your provider account.

---

## When something goes wrong

**A provider changed its layout.** Throughline can recover when the new page
still exposes enough information to identify messages or the composer. If
attachment confirmation is uncertain, it pauses and keeps the log available
under **Save a copy**.

**Nothing is being logged.** Reload the chat tab. If a tab was open when you
installed or updated, the new code isn't in it yet. On Firefox, check the panel
isn't asking for site access.

**The log doesn't reach the start of an old chat.** Click **Load the full history
for this chat**. The panel tells you if it can't get there, and why.

**The pill says "auto paused, tap to attach".** An automatic attach couldn't
confirm the file arrived, so Throughline stopped rather than risk uploading it
twice. Look at your message box: if the file is there, just send and it carries on
by itself. If it isn't, tap the pill to try again.

**"Couldn't attach the file."** Your log is safe. Click **Save a copy** and drag
the file into the chat yourself. The message says which methods it tried, which
is the useful bit if something needs fixing.

**The AI recaps everything after a checkpoint.** The file asks it not to. If it
keeps doing it, add "Never recap. Continue straight from the last entry." to your
standing notes.

**A character forgot something from early on.** Put it in the chat's standing
notes. Those are never shortened and sit at both ends of the file.

**The site rejects the file because it's too big.** Raise that site's interval,
or as a last resort turn on **Shorten the middle** under More, which keeps the
opening and the recent exchanges whole.

To watch what it's doing, open the browser console on the chat tab and filter
for `Throughline`. Every line comes with real numbers: how many exchanges, which
method attached the file, how long things took.

---

## For anyone poking at the code

```
manifest.json
content/
  page/gemini-bridge.js    runs in the Gemini page, copies the headers its history call needs
  log.js                   console output
  markdown.js              turns replies into clean Markdown
  common.js                shared helpers for every site
  layout.js                semantic layout recovery and transcript matching
  coordinator.js           browser-wide attachment coordination
  lease.js                 focused-tab upload access
  providers/               one file per site: where things are on the page, and its history endpoint
  site.js                  picks the right provider for the tab
  store.js                 settings, per chat records, the chat list, carried over chats
  anchor.js                builds the file
  attach.js                gets the file into the message box
  pill.js                  the on page pill
  main.js                  the loop that ties it all together
popup/
  prompts.js               every starter prompt, all the wording in one place
  popup.html, .js, .css    the panel
scripts/                   validation and Chrome/Firefox packaging
tests/                     browser regressions and package checks
.github/workflows/         checks and releases for both browsers
```

Everything specific to one site lives in its provider file, with its selectors in
one object at the top. If a site changes its page, that's the only place to look.

---

## What changed

**4.4.0** Turn off **Auto-attach** everywhere or uncheck just one provider. Your site choices and intervals survive the global switch. Logging continues, and you can tap the pill or use **Attach now**. Switching off leaves existing uploads in place. Each new upload gets a random filename suffix so Throughline can check a shortened preview against the file it just added. This check runs locally and cannot verify that a model read the file.

**4.3.0** Throughline can recover a redesigned chat by reading the live HTML for
message roles, the editor, upload menus, and attachment labels. It remembers the
active layout, works with Gemini's desktop menu and mobile sheet, and checks the
file before marking it ready. Automatic anchors run only in the focused tab,
with one upload at a time across all providers and duplicate tabs. Browser store
publishing is available in the release workflow.

**4.2.3** Works with Gemini's new upload sheet on phones. The upload menu is now
a sheet that slides up from the bottom; Throughline hands the file to the right
picker in it (never the camera or photo ones) and closes the sheet again instead
of leaving it over the message box.

ChatGPT and Claude now use the visible message box and ignore hidden controls,
photo-only pickers and removable tool buttons. Attachments are checked beside
the current message box, with uploads still processing kept out of the success
state. Switching chats cancels any attachment or history work for the old chat.
Concurrent attachment requests share one upload; an uncertain upload pauses
instead of trying another route and risking a second copy.

Chrome and Firefox packages are built from one source and tested in both browser
engines. Version tags create a GitHub release with both ZIPs and checksums;
[release instructions](docs/RELEASING.md) cover local builds and Firefox signing.

**4.2.2** Lighter and steadier for daily use. Each new message now saves a few
kilobytes instead of rewriting the whole chat (in a 400-exchange chat that was
half a megabyte every time you sent something). The daily tidy-up no longer loads
every stored chat at once. Switching chats is picked up straight away. After you
update Throughline, open tabs say so and ask for a refresh instead of quietly
failing in the background.

**4.2.1** Works with ChatGPT's file library. When you pick a file with @ or from
the library, ChatGPT puts it inline in your message instead of as a card.
Throughline now lists it as an attachment instead of logging its name as words,
recognises a library copy of a log as a checkpoint (on the page and in ChatGPT's
history), and won't attach a log while you already have one picked in the box.

**4.2** Tap a chat in the Continue from another chat list to save its log or
delete it, with a confirm step so nothing goes by accident. Saving works from any
tab. Messages in the panel no longer get replaced by routine ones a second later.

**4.1.3** Right before an automatic checkpoint, Throughline now checks the site's
own history to see whether one was just sent. If the page didn't show the file on
your last message, it won't attach another one. ChatGPT's sent file cards are also
read in more of the ways ChatGPT draws them.

**4.1.2** The duplicate upload protection from 4.1.1 now covers Gemini and Claude
just as fully. Throughline also recognises its file when a site shows the name
only as text next to the message box, which is how Claude draws its tiles.

**4.1.1** Fixes ChatGPT attaching the log over and over. ChatGPT's new message
box draws file tiles somewhere Throughline wasn't looking, so it thought every
upload had failed and kept trying. It now finds them, also recognises its own file
by name whatever the layout, and stops after the first route the site accepts. If
an automatic attach ever can't be confirmed, it pauses automatic checkpoints for
that chat instead of retrying, so a future redesign can't eat your upload limit.

**4.1** Each site gets its own interval out of the box (Gemini 13, ChatGPT 80,
Claude 100), and all three can be changed from any tab. Standing notes can belong
to one chat and travel with it. The panel shows the next file's size in tokens.

**4.0** The Prompts tab, with starter prompts for roleplay and work, and the option
to put one in the message box when you move a chat.

**3.0** ChatGPT and Claude joined Gemini, with intervals per site, moving chats
between sites, cleaner files and a fix for Gemini refusing history requests.

**2.0** The Gemini version this all grew out of.

---

Copyright © 2026 Kaushal Bhingaradia. Licensed under [Apache 2.0](LICENSE).
