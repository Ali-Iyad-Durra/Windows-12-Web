# Windows 12 Web — Project Report

_Generated from a full read of the workspace source. Describes the state of the code as it exists on disk._

---

## 1. Project Overview & Architecture

### What it is

A Windows 11/12-style desktop environment that runs entirely in the browser. There is no build step, no package manager, no framework and no bundler: it is a static site made of one HTML entry point, one stylesheet and one large vanilla-JS controller.

### Tech stack

| Layer    | Technology                                                                                                                                                                          |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Markup   | Vanilla HTML5, ARIA roles throughout (`role="dialog"`, `role="tablist"`, `role="listbox"`, `role="option"`, `role="switch"`)                                                        |
| Styling  | Pure CSS3 — custom properties (`--taskbar-h`, `--fw-*` legacy tokens, `--m-*` macOS tokens), `backdrop-filter`, `clip-path`, CSS grid/flex, media queries, `prefers-reduced-motion` |
| Logic    | Vanilla ES2020 JavaScript, single IIFE-style controller, no dependencies                                                                                                            |
| Storage  | `localStorage` (filesystem, settings, theme, wallpaper, registry, notes) + `navigator.storage` for quota reporting                                                                  |
| Graphics | HTML5 Canvas (Paint, Snipping), WebGL (GPU detection), CSS transforms (window animation)                                                                                            |
| Media    | `<video>`/`<audio>` element APIs (Camera via `getUserMedia`, Media Player)                                                                                                          |
| Comms    | WebSocket (optional relay) + `BroadcastChannel` (cross-tab collaboration)                                                                                                           |

### File structure

```
Windows 12 Emulate - Copy/
├── index.html        Entry point — boot manager, BIOS utility, boot screen,
│                     desktop shell, taskbar, start menu, popups, lock screen
├── style.css         ~8.4k lines — all UI including the UEFI/BIOS skin
├── app.js            ~12.3k lines — window manager, VFS, apps, hardware, collab
├── minecraft.html    Self-contained game loaded in an iframe
├── bloom.jpg         Desktop wallpaper
├── PROJECT_REPORT.md This report
└── .vscode/          Editor settings and recommended extensions
```

> **Note on project layout.** A second copy of this project exists at `C:\Users\Ali\Desktop\Programing\Windows 12`. That folder was the one launched previously and was out of date; it has since been synchronised with this workspace. Keep one authoritative copy to avoid divergent builds.

### Boot / operating flow

The document loads in a strict sequence, and each stage is a mutually exclusive full-screen layer:

1. **`#uefi-boot-manager`** — visible on first paint. The user picks a boot target.
2. **`#uefi-bios`** — entered by choosing _BIOS / UEFI Setup_ or pressing `F2` / `Del`. Fully keyboard-driven.
3. **`#boot-screen`** — the "Please wait…" transition with a Fluent spinner.
4. **`#desktop`** — the shell: icons, taskbar, windows, popups.

State is driven by a single variable, `bootStage`, with the values `manager | bios | boot | desktop`. Every transition (`showBootManager`, `enterBios`, `startBootSequence`) hides the other layers and updates `bootStage` first, so key handlers can never fire against a screen that is no longer on top.

A small inline script in `<head>`/`<body>` publishes shell geometry before `app.js` runs:

- `syncTaskbarHeight()` keeps `--taskbar-h` equal to the taskbar's **real** rendered height, so a maximized window is exactly `calc(100vh - var(--taskbar-h))` tall.
- It ignores non-positive measurements, because `#desktop` starts hidden (`display:none`) and a latched `0` would push a maximized window 48px under the taskbar.
- A `MutationObserver` on `#desktop`'s class re-measures the moment the desktop actually becomes visible, instead of guessing a timeout.

---

## 2. Boot & Firmware Layer (UEFI / BIOS)

### UEFI Boot Manager

A floating card with two boot targets rendered as `role="option"` buttons:

| Target                  | Behaviour                                                               |
| ----------------------- | ----------------------------------------------------------------------- |
| **Windows Web Version** | Starts the boot sequence (`startBootSequence`) and lands on the desktop |
| **BIOS / UEFI Setup**   | Enters the BIOS utility (`enterBios`)                                   |

Features:

- **Selection model** — `chooseBootOption(index)` marks `.is-selected` and keeps `aria-selected` truthful. Pointer hover, focus and keyboard all funnel through the same function, so the visual state can never desync from the logical index.
- **Readiness strip** — a POST progress line with stage labels (CPU / MEMORY / GRAPHICS / NVMe / USB).
- **Hotkey legend** — `↑↓ Select`, `Enter Confirm`, `F2 / DEL Setup`, rendered as pill key caps.
- **Build footer** — firmware version and `Secure Boot enabled`.

### Real hardware detection

`detectHardware()` in `app.js` reads standard browser APIs. Every reading is individually wrapped so a blocked or unsupported call degrades to an explicit fallback instead of throwing:

| Reading            | API                                                                               | Notes                                                                                             |
| ------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Logical processors | `navigator.hardwareConcurrency`                                                   | Shown as a value plus a tick bar, one tick per thread (capped at 32)                              |
| System memory      | `navigator.deviceMemory`                                                          | **Coarsened tier by spec** — reported as e.g. "8 GB+ System Memory", never falsely precise        |
| GPU renderer       | `WEBGL_debug_renderer_info` → `UNMASKED_RENDERER_WEBGL`                           | Context is created on a detached 1×1 canvas and released immediately via `WEBGL_lose_context`     |
| Display            | `screen.width/height`, `availWidth/availHeight`, `colorDepth`, `devicePixelRatio` | e.g. `1280 × 720`, `24-bit`, `@1x`                                                                |
| Platform           | `navigator.userAgentData` → `navigator.platform` → UA string                      | Three-level fallback; async `getHighEntropyValues` upgrades it to architecture + bitness          |
| Power              | `navigator.getBattery()`                                                          | Battery pill, percentage bar and AC/charging state; listens to `levelchange` and `chargingchange` |
| Storage quota      | `navigator.storage.estimate()`                                                    | Virtual-disk quota, used bytes and percentage                                                     |

GPU strings are normalised (`ANGLE (Intel, Intel(R) UHD Graphics (0x…) Direct3D11 vs_5_0 …)` → `UHD Graphics`), keeping the raw name in the detail line and the short name in pills and cards.

**Everything shown is real, or says it is unavailable.** The Hardware Monitor previously animated invented CPU temperature / fan / voltage values; those are gone. It now shows genuine page frame-time and JS heap usage, plus an explicit **"Sensor limits — Browser-restricted"** note explaining that CPU temperature, fan RPM and core voltage are not exposed to web pages and are deliberately not simulated.

### BIOS settings

All settings are staged in a draft and only persisted on save:

- **Main** — system date and time (date/time inputs bound to `data-bios-setting`), hardware spec cards, hardware monitor.
- **Ai Tweaker / Performance** — CPU overclocking toggle, CPU ratio slider (24×–55×, with a live value readout), XMP profile select (Disabled / XMP I DDR5-5600 / XMP II DDR5-6000), and fan profile (Silent / Performance / Turbo).
- **Advanced** — USB controller and legacy USB toggles, onboard audio toggle, primary graphics select.
- **Boot** — boot priority list where clicking a device promotes it to first; Fast Boot toggle.
- **Exit** — Save changes & reset, discard changes, and per-device boot override.

Persistence keys: `win11web.uefi.settings` (committed) and `win11web.uefi.draft` (in-progress). Saved settings are validated on read — a missing or corrupt payload falls back to defaults with a `console.warn`, and `bootPriority` is repaired if it is not a valid two-entry array. Changing the XMP profile updates the memory readout pill in the header (5600 → 6000 MHz).

A slide-in notice (`#bios-notice`, `role="status"`, `aria-live="polite"`) reports transient results such as "Unsaved changes discarded."

### Keyboard navigation

One capture-phase `keydown` listener drives all three boot stages:

| Context      | Keys                                                                                                                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Boot manager | `↑` / `↓` move selection, `Enter` confirm, `F2` / `Del` enter BIOS, `Tab` / `Shift+Tab` cycle                                                                                                   |
| Boot screen  | `F2` / `Del` enters BIOS mid-boot                                                                                                                                                               |
| BIOS utility | `←` / `→` switch tabs (when a tab has focus), `↑` / `↓` move focus through controls, `Tab` wraps within the dialog, `Enter` activates, `Esc` returns to the boot manager, `F10` saves and exits |

Two details worth noting: the BIOS handler calls `event.stopImmediatePropagation()` first and _then_ decides, so shell-level shortcuts can never leak through; and the arrow-key focus walker excludes `range`, `select`, `date` and `time` inputs so native widget behaviour still works.

### Firmware UI design

The current skin is a macOS/Apple HIG treatment: `#121214` matte background, frosted-glass floating cards (20px radius, `backdrop-filter: blur(28px) saturate(1.6)`), a single vibrant system blue `#0A84FF`, `#F5F5F7` values against `#86868B` labels, capsule navigation tabs, iOS-style switches and a floating bottom hint bar with pill key caps. Tab panels fade in on switch, and a `prefers-reduced-motion` block disables animation for users who ask for that.

---

## 3. Desktop Environment & Window Management

### Windows

Each app window is created by the window manager in `#window-layer` and carries a `data-app` attribute that ties it to its taskbar button.

**Window controls**

- **Minimize** — `.minimized`, removed from the visual layer but kept in memory; taskbar pill dims.
- **Maximize / restore** — `.maximized` with `!important` geometry in `<style id="shell-geometry">` so no later rule can leave a gap. Height is `calc(100vh - var(--taskbar-h))`; the resize grip is hidden and the open animation cleared.
- **Close** — destroys the window node; taskbar `running` state clears.
- **Drag** — pointer-driven title-bar dragging.
- **Resize** — bottom-right resize grip (hidden when maximized).
- **Focus / z-order** — clicking or focusing raises the window and marks the taskbar button.
- **Snap Layouts** — hovering a maximize button reveals the Windows 11 snap flyout (`#snap-layouts`).
- **Drag-to-snap** — a translucent `#snap-preview` overlay previews where a window will land when dropped against a screen edge.
- **Per-app extras** — some apps declare `fullscreenBtn` (Minecraft) or `dark` chrome (VS Code, Minecraft).

### Taskbar

- **Left** — Widgets button with a live temperature/condition chip.
- **Centre** — Start, Search, Task View, then pinned app launchers (Explorer, Chrome, Gemini, Snipping Tool, Task Manager, Command Prompt, Settings).
- **Right** — hidden-icons chevron, **Bluetooth** status (opens the Hardware & Device Manager), a **real battery pill** with fill level and charging bolt, quick-settings cluster, live clock/date, notifications bell, and a Show Desktop strip.
- **Pills** — a running app shows a pill; minimized apps show a dimmed pill; the focused window shows the accent pill.

### Start menu & shell popups

- Searchable Start menu with **Pinned** and **Recommended** (recent files) sections.
- Power flyout: Lock, Sleep, Restart, Shut Down — anchored _inside_ the Start footer, and Start is deliberately kept open while it is visible.
- **Quick Settings**: Wi-Fi, Bluetooth, Airplane mode, Battery saver, Night light, Accessibility, and a Dark-mode toggle whose icon switches between sun and crescent; plus brightness and volume sliders and a battery readout.
- **Calendar flyout** on the clock (month grid, prev/next, today, live clock).
- **Notification centre** (notifications + agenda).
- **Context menu** (`#ctx-menu`) and per-app **jump lists** (`#jump-list`).
- **Toasts** (`#toast-host`) — a live notification stack driven by a toast engine.
- **Lock screen** — blurred wallpaper behind a frosted acrylic sheet, large clock/date, and click-or-swipe-to-unlock.

### Widgets, theme and personalisation

- **Widgets board** — a sliding acrylic panel with To-Do, Clock and Sticky Notes cards, dismissed with a scrim.
- **Theme** — light/dark via `win11web.theme`, applied across shell chrome with a CSS cross-fade.
- **Wallpaper** — `win11web.wallpaper`, with built-in wallpapers, setting by id, and setting from an uploaded file (`shellSetWallpaperFromFile`).
- **Taskbar pins** — `win11web.taskbarPins`.
- **Sticky notes** — free-floating coloured cards that live directly on the desktop (`#sticky-layer`), persisted in `win11web.stickyNotes`.
- **Sound** — UI sounds plus a startup sound, gated behind an unlock gesture (the boot screen's "click to power on") so browsers permit audio.

---

## 4. Built-in Applications & Tools

### Fully implemented

| App                 | Window         | What it actually does                                                                                                                                                                                                                                                                      |
| ------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **File Explorer**   | `explorer`     | Browses the virtual filesystem; create folders/files, rename, delete, upload real files from disk, open files in Notepad, media and image viewers                                                                                                                                          |
| **VS Code Web**     | `code`         | Dark editor surface demo with a file tree and code pane                                                                                                                                                                                                                                    |
| **Command Prompt**  | `terminal`     | A **working shell** over the real VFS — commands: `help`, `dir`/`ls`, `cd`, `type`, `md`, `del`, `download`, `echo`, `regedit`, `devices`, `collab`, `ver`, `date`, `cls`, `exit`. Supports "Open Command Prompt Here" from a folder's context menu                                        |
| **Notepad**         | `notepad`      | Full text editor: save to Documents, download a copy to Downloads, rename, read-only mode for opened files, and fresh-launch reset so it never inherits a previous read-only state                                                                                                         |
| **Calculator**      | `calc`         | Working calculator keypad                                                                                                                                                                                                                                                                  |
| **Paint**           | `paint`        | HTML5 canvas editor — brush, eraser, colour swatches + picker, thickness slider, clear; exports to the VFS Pictures folder or straight to the desktop wallpaper                                                                                                                            |
| **Photos**          | `photos`       | Image viewer for files in the VFS                                                                                                                                                                                                                                                          |
| **Media Player**    | `music`        | Audio/video playback for media in the VFS                                                                                                                                                                                                                                                  |
| **Camera**          | `camera`       | Live `getUserMedia` camera preview                                                                                                                                                                                                                                                         |
| **Snipping Tool**   | `snipping`     | Screen capture utility                                                                                                                                                                                                                                                                     |
| **Task Manager**    | `taskmanager`  | Live process/window list with usage readouts                                                                                                                                                                                                                                               |
| **Settings**        | `settings`     | Multi-page settings including appearance, wallpaper, personalisation                                                                                                                                                                                                                       |
| **Control Panel**   | `controlpanel` | Classic panel surface with system applets                                                                                                                                                                                                                                                  |
| **Registry Editor** | `regedit`      | Editable registry tree persisted to `win11web.registry`; launchable from the terminal too                                                                                                                                                                                                  |
| **Microsoft Store** | `store`        | Catalogue with install/remove state persisted in `win11web.installedApps`                                                                                                                                                                                                                  |
| **Recycle Bin**     | `recyclebin`   | Deleted items, restore and purge (`win11web.recycleBin`)                                                                                                                                                                                                                                   |
| **Sticky Notes**    | `stickynotes`  | Create/edit floating desktop notes                                                                                                                                                                                                                                                         |
| **Chess**           | `chess`        | Playable chess board                                                                                                                                                                                                                                                                       |
| **Minesweeper**     | `minesweeper`  | Playable classic minesweeper                                                                                                                                                                                                                                                               |
| **Minecraft**       | `minecraft`    | A self-contained game in `minecraft.html`, loaded in an iframe with a custom loader and fullscreen support                                                                                                                                                                                 |
| **Gemini**          | `gemini`       | Native chat assistant surface — acrylic header, message stream, markdown code blocks and composer. Built from own markup; **no iframe and no network calls**                                                                                                                               |
| **Google Chrome**   | `chrome`       | Back/forward/reload/home, a real address bar that shows friendly labels, and a **self-contained search engine**: a Google-style home page plus a results page composed deterministically from the query (no third-party search APIs). A live web iframe is offered as an _opt-in_ fallback |

### Placeholder

| App                | Status                                                                               |
| ------------------ | ------------------------------------------------------------------------------------ |
| **Microsoft Edge** | Registered in the app table but renders `placeholderApp(...)` — a titled empty shell |
| **Mail**           | Same — registered, renders a placeholder                                             |

Both still open as real windows with real window controls, so the shell treats them as first-class apps; they simply have no content logic yet.

### Store catalogue

The Store lists six recommended apps — Weather, Flappy Bird, To-Do List, Paint Studio, World Clock and Snake Game — as catalogue entries. Install state is tracked, but only apps with a real implementation elsewhere in the controller (Paint, To-Do) actually launch content.

---

## 5. Performance & Offline Capabilities

### Offline behaviour

Everything required to run ships with the page: no CDN links, no fonts fetched at runtime, no image hosts, no analytics, no third-party scripts. Once the four local assets are cached by the browser, the entire desktop — including Chrome's search engine and Gemini — works with no network connection.

### PWA status

There is **no service worker, no web app manifest and no install prompt** in this build. The site is offline-capable only in the sense that it has zero external dependencies; it will not install as a standalone app or cache itself proactively.

### Caching strategy

- Asset links are versioned (`style.css?v=3`, `app.js?v=3`) to defeat stale HTTP caches after UI updates.
- No custom cache layer, no cache API usage.

### Local storage

| Key                                                                  | Purpose                                                   |
| -------------------------------------------------------------------- | --------------------------------------------------------- |
| `win11web.filesystem`                                                | The entire virtual file tree                              |
| `win11web.installedApps`                                             | Store install state                                       |
| `win11web.recentFiles`                                               | Start-menu "Recommended" list                             |
| `win11web.recycleBin`                                                | Deleted items                                             |
| `win11web.registry`                                                  | Registry Editor tree                                      |
| `win11web.stickyNotes`                                               | Desktop notes                                             |
| `win11web.taskbarPins`                                               | Pinned taskbar apps                                       |
| `win11web.theme`                                                     | Light/dark preference                                     |
| `win11web.wallpaper`                                                 | Current wallpaper                                         |
| `win11web.todo`, `win11web.widgetsTodo`                              | To-Do items (app + widget)                                |
| `win11web.widgetsNotes`, `win11web.widgetsTz`                        | Widget notes and time zone                                |
| `win11web.uefi.settings`, `win11web.uefi.draft`                      | BIOS committed settings / in-flight draft                 |
| `win12web.displayName`, `win12web.userColor`                         | Collaboration identity                                    |
| `win12web.hwlog`, `win12web.hwsettings`, `win12web.lowBatteryWarned` | Hardware log, hardware settings, low-battery warning flag |

All storage access is wrapped in `try/catch`, so a quota error or a privacy-mode block surfaces a warning instead of breaking the app.

### Optimisation techniques

- **One keydown listener** in the capture phase for the entire boot flow, rather than per-element handlers.
- **Secretary-pass-through fix for layers** — `#window-layer` is `pointer-events: none` with hit-testing re-enabled only on `.window`, so the layer never swallows desktop clicks.
- **Measurement guarding** — non-positive geometry readings are ignored so the taskbar height never latches to `0`.
- **Cheap visuals** — GPU detection uses a 1×1 canvas that is released immediately; tunnel effects use CSS-only `clip-path` and `backdrop-filter`.
- **Bounded work on hidden screens** — GIF/soft periodic updates check `classList.contains("hidden")` before doing DOM work (e.g. the JS-heap poller only updates while the BIOS is on screen).
- **Reduced motion respected** — animations and transitions are disabled under `prefers-reduced-motion`.
- **Shadow-free hovers** — hover states shift background/border only, avoiding layout thrash.

### Collaboration

Two transports coexist:

- **`BroadcastChannel("win12web-collab")`** — syncs cursors, windows and Notepad documents across tabs of the same browser, with no server at all.
- **Optional WebSocket relay** — enabled only when a server is supplied via `?server=` (the same URL parameter used for the relay connection). Without it, collaboration stays local to the browser.

Sessions are opened with a `?collab=<room>` invite link; the terminal's `collab` command mints one.

---

## 6. Current Status & Missing/Placeholder Items

### Fully functional

- Boot manager → BIOS → boot screen → desktop flow, including all keyboard paths (`↑↓`, `Enter`, `←→`, `Esc`, `F2`/`Del`, `F10`).
- Real hardware detection feeding the boot manager and BIOS header, sidebar and spec cards.
- BIOS settings with draft staging, save/discard, boot priority and persistence validation.
- Window manager: minimize, maximize, close, drag, resize, focus/z-order, snap layouts, drag-to-snap.
- Taskbar, Start menu, Quick Settings, calendar, notification centre, toasts, lock screen, context menus, jump lists.
- Virtual filesystem with persistence, used consistently by File Explorer, Notepad, Paint, Photos, Media Player, Task Manager, Recycle Bin, Registry Editor and the terminal.
- Documented apps: Explorer, VS Code demo, Terminal, Notepad, Calculator, Paint, Photos, Media Player, Camera, Snipping Tool, Task Manager, Settings, Control Panel, Registry Editor, Store, Recycle Bin, Sticky Notes, Chess, Minesweeper, Minecraft, Gemini, Chrome.
- Themes, wallpaper switching (including uploaded images), sticky notes, widgets.

### Placeholder or incomplete

| Item                                                                     | State                                                                                                                   |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| **Microsoft Edge**                                                       | Opens a titled placeholder window; no browsing logic                                                                    |
| **Mail**                                                                 | Opens a titled placeholder window; no mail logic                                                                        |
| **Store catalogue apps** (Weather, Flappy Bird, World Clock, Snake Game) | Listed and installable, but have no implementation behind them                                                          |
| **PWA / service worker / manifest**                                      | Not present — no installability, no proactive caching                                                                   |
| **CPU temperature, fan RPM, core voltage**                               | Not obtainable from a web page. Displayed as an explicit "browser-restricted" explanation rather than simulated numbers |
| **Remote collaboration**                                                 | Requires an externally supplied WebSocket relay; cross-tab sync works without one                                       |

### Interpretation notes

- **"Chrome" is not a real browser engine.** It is a convincing shell with a deterministic, dependency-free search results page, plus an opt-in live iframe. It cannot render arbitrary third-party sites inline.
- **"Gemini" is not a live model endpoint.** It is a native chat UI; responses are local.
- **Everything under the firmware layer is genuine.** If a reading appears in the BIOS, either the browser reported it or the UI explicitly says it is unavailable. That was a deliberate rule for this build.
