# OsStorage

Files in this folder live on the real disk when the local server
(`node server.js`) is running, and are mirrored into the browser's
IndexedDB on static hosting.

- `Desktop/` — desktop icons and shortcuts
- `Documents/` — Notepad's default save target
- `Downloads/` — browser / app downloads
- `Pictures/` — Paint, Snipping Tool, Photos
- `Music/` — Media Player library

`manifest.json` indexes the folder so a static host can discover the
starter files without directory listing.
