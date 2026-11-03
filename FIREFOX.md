# Throughline on Firefox

This branch is the Firefox build. You need **Firefox 128 or newer**, on desktop
or Android. It's the same Throughline as the main branch; only the setup
around it is different.

What's different here:

- The manifest has a Firefox add-on ID (`throughline@kashrtx.github.io`) and
  says it collects no data, which Mozilla asks for before it will sign an add-on.
- History requests to Gemini, ChatGPT and Claude go out the way Firefox prefers
  for extensions, as if the page itself made them, so your sign-in works the
  same as it does on the site.
- If Firefox hasn't given Throughline access to the chat sites yet, the panel
  tells you and asks for it with one button.

To build the package, run `sh tools/build-firefox.sh` from the repo. It makes
`throughline-<version>-firefox.zip` with `manifest.json` at the top level of the
zip, which is how Firefox wants it.

---

## Installing

### Quick test (gone after a restart)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and pick `manifest.json` in this folder, or
   the built zip.
3. Open the Throughline panel. If it says it can't see your chats yet, press
   **Allow on Gemini, ChatGPT and Claude**.
4. Reload your chat tabs.

This is great for checking everything works. Firefox removes temporary add-ons
when it restarts, so don't rely on it for a long story.

### Permanent install (what I'd recommend)

Regular Firefox only installs add-ons that Mozilla has signed. Signing is free,
it's automatic for add-ons you distribute yourself, and it doesn't put anything
on the public store.

1. Sign in at <https://addons.mozilla.org/developers/> and choose **Submit a New
   Add-on**.
2. Pick **On your own**.
3. Upload `throughline-<version>-firefox.zip`. It gets checked automatically,
   usually within a few minutes. You'll see some warnings about `innerHTML`;
   those are normal and don't stop it being signed.
4. Download the signed `.xpi` and drag it onto a Firefox window, or go to
   `about:addons`, click the gear and choose **Install Add-on From File**.
5. Allow site access if the panel asks, then reload your chat tabs.

Each new version needs a higher version number in `manifest.json` and a fresh
upload. If you prefer the command line, `npx web-ext sign --channel=unlisted`
does the same thing with API keys from the developer hub.

### Unsigned permanent install (Developer Edition, Nightly or ESR only)

1. In `about:config`, set `xpinstall.signatures.required` to `false`.
2. Rename the built zip to end in `.xpi` and install it from `about:addons`, the
   gear, **Install Add-on From File**.

Regular Firefox ignores that setting, so this only works in those versions.

### Android

Firefox for Android runs the same add-on. Installing from a file needs Firefox
Nightly: go to Settings, then About Firefox Nightly, tap the logo five times, and
**Install add-on from file** shows up. Use the signed `.xpi` from the steps above.

---

## First run checklist

Open a chat on each site, open the console on that tab (Ctrl+Shift+K) and filter
for `Throughline`.

1. You should see a line saying it's watching the tab. If not, site access isn't
   allowed yet.
2. Look for "loaded whole chat from the server". If it says the server history
   is unavailable instead, it gives a reason, and that reason is what I need to
   fix it.
3. Let a checkpoint attach and send it. The pill says "checkpoint on your next
   message", then drops back to 0, and nothing attaches again straight away.
4. Try **Put in message box** on the Prompts tab.

---

## Keeping this branch up to date

New work goes on `main` first. To bring it over:

```
git checkout firefox
git merge main
```

If there's a conflict it'll almost always be in `manifest.json`. Keep this
branch's `browser_specific_settings` block and take everything else from `main`.
