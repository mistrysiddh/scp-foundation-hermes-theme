# Installed snapshot (Windows)

Exact copy of the SCP Foundation desktop plugin as installed on Windows at
`%LOCALAPPDATA%\hermes\desktop-plugins\scp-foundation`, taken 2026-12-03.

`plugin.js` here is newer than `dist/plugin.js` and than what `src/` builds: it carries later
runtime changes (favorites, text size, redaction, approval tracking, watermark/motion effects,
lighter status checks). Keep it until `src/runtime.js` is brought up to date.

`source/` is the copy of the build scripts that sat beside the installed plugin.
Skins and dashboard themes were identical to `dist/` at snapshot time, so they are not duplicated.
