# SCP Foundation for Hermes

A containment-console theme for Hermes Desktop, the Hermes terminal and the web dashboard.
Ported from [herdr-scp-foundation](https://github.com/mistrysiddh/herdr-scp-foundation).

## What you get

- 14 department themes for the desktop, terminal and dashboard
- Containment panel: chats sorted by urgency, search and filters, approve or deny, agent dock, scheduled jobs
- Header, document banner, status bar, incident archive, login screen, sounds, Content Archives
- Settings page, welcome screen on empty chats, Windows alert on a breach

## Install (Windows)

```powershell
./install.ps1
```

The script copies files and changes no setting. An existing plugin is backed up beside the new one.

## Remove

1. In SCP options, choose **Restore previous theme**.
2. Turn off **SCP Foundation** in Capabilities > Plugins.
3. If you chose an SCP terminal skin, run `hermes skin use default`.
4. Delete `desktop-plugins/scp-foundation`, `skins/scp-term-*.yaml` and `dashboard-themes/scp-*.yaml` from your Hermes folder.

## Approving from the panel

The panel shows the command as Hermes sends it, with secrets redacted by Hermes. Approving takes two
clicks and covers that one request. File edits, and permission for a session or for always, stay in the chat.
Turn the feature off in SCP options.

## Build and test

Needs Node. The tests also need a local Hermes Agent install (set `HERMES_AGENT_DIR` if it is not in
the default place). They use a stand-in for the Hermes plugin SDK, not the running app.

```powershell
node src/build.mjs upstream dist/plugin.js
node src/skins.mjs
node src/dashboard.mjs
node test/dom-test.mjs
```

## Layout

| Folder | Contents |
|---|---|
| `src/` | plugin source and build scripts |
| `upstream/` | theme data from the original repository |
| `dist/` | built files that `install.ps1` copies |
| `test/` | click-through tests |

## Credits and licence

- Unofficial fan content. It is not made by, endorsed by or affiliated with the SCP Foundation wiki or its authors.
- The Foundation emblem is from Wikimedia Commons, CC BY-SA 3.0. SCP Foundation content is CC BY-SA 3.0.
- Wiki articles open in your browser from scp-wiki.wikidot.com; none are included here.
- The sounds are the simple tones shipped with the original theme.
- This port is released under CC BY-SA 3.0, matching the original.
