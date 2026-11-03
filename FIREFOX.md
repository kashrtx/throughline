# Throughline on Firefox

This branch is the Firefox build. It needs **Firefox 128 or newer**, on desktop
or Android.

What differs from the Chrome build:

- The manifest has a Firefox add-on ID (`throughline@kashrtx.github.io`) and
  declares that it collects no data, which Mozilla requires for signing.
- Extension calls go through Firefox's own `browser` API.
- History requests to Gemini, ChatGPT and Claude are made with `content.fetch`,
  Firefox's way of sending a request as the page itself, so sign-in cookies and
  origin match what the sites expect.
- The panel notices when Firefox hasn't given it access to the chat sites and
  asks for it in one tap.

Build the package with `tools/build-firefox.sh`. It makes
`throughline-<version>-firefox.zip` with `manifest.json` at its root, which is
what Firefox expects.

---

## Installing

### Quick test (removed when Firefox restarts)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and pick `manifest.json` in this folder (or
   the built zip).
3. Open the Throughline panel. If it says it can't see your chats yet, press
   **Allow on Gemini, ChatGPT and Claude**.
4. Reload your chat tabs.

Good for checking it works. Firefox removes it on restart, so don't rely on it
for a long story.

### Permanent install (recommended): signed by Mozilla, not listed

Regular Firefox only installs signed add-ons. Mozilla signs self-distributed
ones for free, and doesn't list them anywhere public.

1. Sign in at <https://addons.mozilla.org/developers/> and choose
   **Submit a New Add-on**.
2. Pick **On your own** (self-distribution).
3. Upload `throughline-<version>-firefox.zip`. It's checked automatically,
   usually within minutes. Warnings about `innerHTML` are expected and don't
   block signing.
4. Download the signed `.xpi`, then drag it onto a Firefox window, or use
   `about:addons` → gear → **Install Add-on From File…**.
5. Allow site access if the panel asks, and reload your chat tabs.

Every new version needs a higher version number in `manifest.json` and a fresh
upload. From the command line the same signing is
`npx web-ext sign --channel=unlisted --api-key=… --api-secret=…`, with keys
from the developer hub.

### Unsigned permanent install (Developer Edition, Nightly or ESR only)

1. In `about:config`, set `xpinstall.signatures.required` to `false`.
2. Rename the built zip to `.xpi` and install it from `about:addons` → gear →
   **Install Add-on From File…**.

This setting is ignored by regular Firefox.

### Android

Firefox for Android supports the same add-on. Installing from a file needs
Firefox Nightly (Settings → About Firefox Nightly, tap the logo five times, then
**Install add-on from file**) and a signed `.xpi` from the steps above.

---

## First run checklist

Open a chat on each site with the browser console open (Ctrl+Shift+K on the
chat tab) and filter for `Throughline`:

1. `watching this … tab` appears. If not, site access isn't allowed yet.
2. `loaded whole chat from the server — N exchanges`. If it says the server
   history is unavailable, send the reason it gives.
3. Let a checkpoint attach and send. The pill shows "checkpoint on your next
   message", then drops to 0, and nothing attaches again straight away.
4. Try **Put in message box** on the Prompts tab.

## Keeping this branch up to date

New work lands on `main`. To bring it here:

```
git checkout firefox
git merge main
```

Conflicts, if any, will almost always be in `manifest.json`. Keep this branch's
`browser_specific_settings` block and take everything else from `main`.
