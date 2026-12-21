/* ============================================================
   windows 12 WebV — application logic
   ============================================================ */
(() => {
  "use strict";

  /* ---------- helpers ---------- */
  const $ = (id) => document.getElementById(id);
  const bootScreen = $("boot-screen");
  const desktop = $("desktop");
  const windowsLayer = $("window-layer");
  const REGISTRY_STORAGE_KEY = "win12web.registry";

  function createDefaultRegistry() {
    const emptyKey = (name) => ({ name, values: [], children: [] });
    return [
      emptyKey("HKEY_CLASSES_ROOT"),
      {
        ...emptyKey("HKEY_CURRENT_USER"),
        children: [{
          ...emptyKey("Software"),
          children: [{
            ...emptyKey("3indows4us"),
            children: [
              {
                ...emptyKey("System"),
                values: [
                  { name: "AccentColor", type: "REG_SZ", data: "#168cff" },
                  { name: "WindowAnimationSpeed", type: "REG_DWORD", data: "300" },
                ],
              },
              {
                ...emptyKey("Personalization"),
                values: [
                  { name: "TransparencyEnabled", type: "REG_DWORD", data: "1" },
                ],
              },
              {
                ...emptyKey("Desktop"),
                values: [
                  { name: "ShowDesktopIcons", type: "REG_DWORD", data: "1" },
                ],
              },
            ],
          }],
        }],
      },
      emptyKey("HKEY_LOCAL_MACHINE"),
      emptyKey("HKEY_USERS"),
    ];
  }

  function sanitizeRegistryKey(key, depth = 0) {
    if (!key || typeof key !== "object" || typeof key.name !== "string" || depth > 32) return null;
    const values = Array.isArray(key.values)
      ? key.values.filter((value) =>
          value && typeof value.name === "string" &&
          (value.type === "REG_SZ" || value.type === "REG_DWORD") &&
          typeof value.data === "string",
        ).map((value) => ({ name: value.name, type: value.type, data: value.data }))
      : [];
    const children = Array.isArray(key.children)
      ? key.children.map((child) => sanitizeRegistryKey(child, depth + 1)).filter(Boolean)
      : [];
    return { name: key.name, values, children };
  }

  function readRegistry() {
    try {
      const stored = localStorage.getItem(REGISTRY_STORAGE_KEY);
      if (!stored) return createDefaultRegistry();
      const parsed = JSON.parse(stored);
      if (!Array.isArray(parsed)) throw new TypeError("Registry data must be a list of root keys.");
      const roots = parsed.map((key) => sanitizeRegistryKey(key)).filter(Boolean);
      if (!roots.some((key) => key.name === "HKEY_CURRENT_USER")) {
        throw new TypeError("Registry data is missing HKEY_CURRENT_USER.");
      }
      return roots;
    } catch (error) {
      console.warn("Unable to load the virtual registry; defaults will be used.", error);
      return createDefaultRegistry();
    }
  }

  let registryRoots = readRegistry();

  function getRegistryKey(path) {
    if (!Array.isArray(path) || !path.length) return null;
    let current = registryRoots.find((key) => key.name === path[0]);
    for (const segment of path.slice(1)) {
      current = current && current.children.find((key) => key.name === segment);
    }
    return current || null;
  }

  function findRegistryValue(path, valueName) {
    const key = getRegistryKey(path);
    return key && key.values.find((value) => value.name.toLowerCase() === valueName.toLowerCase());
  }

  function applyRegistrySystemSettings() {
    const root = document.documentElement;
    const accent = findRegistryValue(["HKEY_CURRENT_USER", "Software", "3indows4us", "System"], "AccentColor");
    const animation = findRegistryValue(["HKEY_CURRENT_USER", "Software", "3indows4us", "System"], "WindowAnimationSpeed");
    const desktopIcons = findRegistryValue(["HKEY_CURRENT_USER", "Software", "3indows4us", "Desktop"], "ShowDesktopIcons");
    const accentColor = accent && /^#[0-9a-f]{6}$/i.test(accent.data) ? accent.data : "#168cff";
    const animationValue = animation && animation.data.toLowerCase().startsWith("0x")
      ? parseInt(animation.data.slice(2), 16)
      : Number(animation && animation.data);
    const animationMs = Number.isFinite(animationValue)
      ? Math.max(0, Math.min(2000, animationValue))
      : 300;
    root.style.setProperty("--accent", accentColor);
    root.style.setProperty("--accent-hover", `color-mix(in srgb, ${accentColor} 82%, #000)`);
    root.style.setProperty("--registry-animation-duration", `${animationMs}ms`);
    const icons = $("desktop-icons");
    if (icons) icons.classList.toggle("registry-hidden", !!desktopIcons && desktopIcons.data === "0");
  }

  function saveRegistry() {
    try {
      localStorage.setItem(REGISTRY_STORAGE_KEY, JSON.stringify(registryRoots));
      applyRegistrySystemSettings();
      window.dispatchEvent(new CustomEvent("shellregistrychange"));
      return true;
    } catch (error) {
      console.error("Could not save registry changes.", error);
      return false;
    }
  }

  /* ---------- synthesized system sounds ---------- */
  let audioContext = null;
  let masterGainNode = null;
  let audioUnlocked = false;
  let pendingBootSound = false;
  const pendingSounds = [];

  function playTone(frequency, duration, volume, waveform = "sine", endFrequency = frequency, offset = 0) {
    const start = audioContext.currentTime + offset;
    const oscillator = audioContext.createOscillator();
    const envelope = audioContext.createGain();
    oscillator.type = waveform;
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.frequency.linearRampToValueAtTime(endFrequency, start + duration);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.025, duration / 3));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(masterGainNode || audioContext.destination);
    oscillator.start(start);
    oscillator.stop(start + duration);
  }

  function synthesizeSound(name) {
    if (name === "startup") {
      [261.63, 329.63, 392, 523.25].forEach((frequency, index) =>
        playTone(frequency, 1.25, 0.12, "sine", frequency * 1.005, index * 0.025),
      );
    } else if (name === "launch") {
      playTone(740, 0.085, 0.2, "sine", 520);
    } else if (name === "theme") {
      playTone(480, 0.16, 0.16, "sine", 760);
      playTone(760, 0.2, 0.11, "sine", 520, 0.07);
    } else if (name === "window") {
      playTone(620, 0.07, 0.16, "sine", 430);
    }
  }

  function flushPendingSounds() {
    if (!audioContext || audioContext.state !== "running") return;
    if (pendingBootSound) {
      pendingBootSound = false;
      synthesizeSound("startup");
    }
    while (pendingSounds.length) synthesizeSound(pendingSounds.shift());
  }

  function unlockAudio() {
    audioUnlocked = true;
    if (!audioContext) {
      const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) return;
      try {
        audioContext = new AudioContextConstructor();
        masterGainNode = audioContext.createGain();
        masterGainNode.gain.value = Number($("qs-volume")?.value ?? 60) / 100;
        masterGainNode.connect(audioContext.destination);
      } catch (error) {
        console.warn("System sounds are unavailable:", error);
        return;
      }
    }
    if (audioContext.state === "running") {
      flushPendingSounds();
    } else {
      audioContext.resume().then(flushPendingSounds).catch((error) => {
        console.warn("Unable to enable system sounds:", error);
      });
    }
  }

  function playUISound(name) {
    if (!audioUnlocked || !audioContext) return;
    if (audioContext.state !== "running") {
      pendingSounds.push(name);
      unlockAudio();
      return;
    }
    synthesizeSound(name);
  }

  document.addEventListener("pointerdown", unlockAudio, { capture: true, once: true });
  document.addEventListener("keydown", unlockAudio, { capture: true, once: true });

  /* ---- Official 4-color Google Chrome logo (inline SVG) ----------------
     NOTE: this MUST be declared before APPS. APPS calls CHROME_LOGO(16)
     while building its object literal, so leaving this as a `const`
     further down the file put it in the temporal dead zone and threw
     "Cannot access 'CHROME_LOGO' before initialization" — which aborted
     the whole IIFE before the boot animation flow was ever wired up. */
  const CHROME_LOGO = (size) => `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}" role="img" aria-label="Google Chrome">
      <path fill="#ea4335" d="M24 24 5 13A22 22 0 0 1 43 13Z" />
      <path fill="#34a853" d="M24 24 5 13A22 22 0 0 0 24 46Z" />
      <path fill="#fbbc05" d="M24 24 43 13A22 22 0 0 1 24 46Z" />
      <circle cx="24" cy="24" r="12.7" fill="#fff" />
      <circle cx="24" cy="24" r="10.1" fill="#4285f4" />
    </svg>`;

  /* Classic Command Prompt (cmd.exe) console: a black window with a light
     title bar and a white “>_” prompt. Pure geometry (no <text>) so it
     stays crisp and correct at every size, from the 16px title-bar glyph
     to the 48px desktop icon. */
  const TERMINAL_LOGO = (size) => `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}" role="img" aria-label="Command Prompt">
      <rect x="3" y="6" width="42" height="36" rx="4" fill="#0c0c0c" stroke="#000" stroke-width="1" />
      <path d="M3 10a4 4 0 0 1 4-4h34a4 4 0 0 1 4 4v4H3z" fill="#d9d9d9" />
      <path d="M3 14h42" stroke="#9a9a9a" stroke-width="1" />
      <circle cx="7.2" cy="10" r="1" fill="#8a8a8a" />
      <path d="M10 25l5 4-5 4" fill="none" stroke="#d0d0d0" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M19 33h10" fill="none" stroke="#d0d0d0" stroke-width="2.4" stroke-linecap="round" />
    </svg>`;
  /* Recycle Bin icon. `full` swaps the tint to a lighter, filled can so the
     desktop shortcut visibly changes between empty and full. */
  const RECYCLE_LOGO = (size, full = false) => {
    const body = full ? "#9fd8ff" : "#c9d6e2";
    const lid = full ? "#6cb8f0" : "#9aa9b8";
    return `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}" role="img" aria-label="Recycle Bin">
      <path fill="${lid}" d="M14 12h20l-2 4H16z"/>
      <rect x="11" y="8" width="26" height="4" rx="2" fill="${lid}"/>
      <rect x="20" y="5" width="8" height="3" rx="1.5" fill="${lid}"/>
      <path fill="${body}" d="M15 17h18l-2 24a3 3 0 0 1-3 2.6H20a3 3 0 0 1-3-2.6z"/>
      <path d="M22 22v16M26 22v16" stroke="${full ? "#2f80c4" : "#7f8f9e"}" stroke-width="1.6" stroke-linecap="round"/>
    </svg>`;
  };
  /* Google Gemini spark — the four-point star with a soft gradient, as it
     appears in the Gemini app tile. */
  const GEMINI_LOGO = (size) => `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}" role="img" aria-label="Gemini">
      <defs>
        <linearGradient id="gem-a" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stop-color="#4285f4" />
          <stop offset="0.5" stop-color="#9b72cb" />
          <stop offset="1" stop-color="#d96570" />
        </linearGradient>
      </defs>
      <path fill="url(#gem-a)" d="M24 4c.6 8.4 3.4 13.6 7.8 16.2C34.6 21.9 39 23.4 44 24c-5 .6-9.4 2.1-12.2 3.8C27.4 30.4 24.6 35.6 24 44c-.6-8.4-3.4-13.6-7.8-16.2C13.4 26.1 9 24.6 4 24c5-.6 9.4-2.1 12.2-3.8C20.6 17.6 23.4 12.4 24 4z" />
    </svg>`;
  /* Snipping Tool — a pair of scissors cutting a dashed capture rectangle. */
  const SNIPPING_LOGO = (size) => `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}" role="img" aria-label="Snipping Tool">
      <rect x="5" y="7" width="38" height="30" rx="3" fill="#f3f6fb" stroke="#4a90d9" stroke-width="2" stroke-dasharray="5 3.5" />
      <circle cx="17" cy="32" r="5" fill="none" stroke="#e05b6a" stroke-width="2.4" />
      <circle cx="31" cy="32" r="5" fill="none" stroke="#e05b6a" stroke-width="2.4" />
      <path d="M20.5 28 32 9M27.5 28 16 9" fill="none" stroke="#6b7c8f" stroke-width="2.4" stroke-linecap="round" />
    </svg>`;
  const NOTEPAD_LOGO = (size) => `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}">
      <path d="M12 4h18l9 9v31H12z" fill="#f8fbff" stroke="#9caec2" stroke-width="2" />
      <path d="M30 4v10h9" fill="#dcecff" stroke="#9caec2" stroke-width="2" stroke-linejoin="round" />
      <path d="M18 22h15M18 28h15M18 34h11" stroke="#3987d7" stroke-width="2" stroke-linecap="round" />
    </svg>`;
  const SETTINGS_LOGO = (size) => `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}">
      <path d="m21 4 6 0 1.2 5.1a15.5 15.5 0 0 1 3.5 1.5l4.6-2.4 4.2 4.2-2.4 4.6a15.5 15.5 0 0 1 1.5 3.5L45 22v6l-5.1 1.2a15.5 15.5 0 0 1-1.5 3.5l2.4 4.6-4.2 4.2-4.6-2.4a15.5 15.5 0 0 1-3.5 1.5L27 46h-6l-1.2-5.1a15.5 15.5 0 0 1-3.5-1.5l-4.6 2.4-4.2-4.2 2.4-4.6a15.5 15.5 0 0 1-1.5-3.5L3 28v-6l5.1-1.2a15.5 15.5 0 0 1 1.5-3.5l-2.4-4.6 4.2-4.2 4.6 2.4a15.5 15.5 0 0 1 3.5-1.5z" fill="#4b92e5" />
      <circle cx="24" cy="25" r="8" fill="#eaf4ff" />
      <circle cx="24" cy="25" r="4" fill="#4b92e5" />
    </svg>`;
  const CONTROL_PANEL_LOGO = (size) => `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}" role="img" aria-label="Control Panel">
      <rect x="4" y="5" width="40" height="38" rx="5" fill="#e9f3fb" stroke="#527d9e" stroke-width="2"/>
      <path d="M5 11h38" stroke="#527d9e" stroke-width="2"/>
      <circle cx="9" cy="8" r="1" fill="#ef6254"/><circle cx="13" cy="8" r="1" fill="#f4c34e"/><circle cx="17" cy="8" r="1" fill="#62b66c"/>
      <rect x="10" y="16" width="11" height="9" rx="1.5" fill="#438ac2"/>
      <rect x="27" y="16" width="11" height="9" rx="1.5" fill="#8ab6d6"/>
      <rect x="10" y="30" width="11" height="8" rx="1.5" fill="#8ab6d6"/>
      <rect x="27" y="30" width="11" height="8" rx="1.5" fill="#438ac2"/>
      <path d="M13 19h5M13 22h4M30 19h5M30 22h4M13 33h5M13 36h4M30 33h5M30 36h4" stroke="#fff" stroke-width="1"/>
    </svg>`;
  const CHESS_LOGO = (size) => `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}" role="img" aria-label="Chess">
      <rect x="4" y="4" width="40" height="40" rx="10" fill="#e8f2ff"/>
      <path d="M24 8 19 14l3 4-5 4v6h14v-6l-5-4 3-4-5-6z" fill="#2867a8"/>
      <path d="M17 29h14l4 7H13z" fill="#4e93d0"/>
      <path d="M12 38h24" stroke="#2867a8" stroke-width="3" stroke-linecap="round"/>
      <circle cx="24" cy="6.5" r="2.5" fill="#f0b746"/>
    </svg>`;
  const CODE_LOGO = (size) => `
    <svg viewBox="0 0 48 48" width="${size}" height="${size}" role="img" aria-label="VS Code">
      <rect x="5" y="5" width="38" height="38" rx="9" fill="#0877c9"/>
      <path d="m34 10-15 13L12 18l-4 3 6 3-6 4 4 3 7-5 15 12 4-2V12zm-1 7v14l-9-7z" fill="#eaf7ff"/>
    </svg>`;

  const APPS = {
    code: {
      title: "VS Code Web",
      titleBar: "VS Code Web",
      icon: CODE_LOGO(16),
      w: 1120,
      h: 760,
      dark: true,
      content: contentCodeEditor,
    },
    chess: {
      title: "Chess - Windows Web Version",
      icon: CHESS_LOGO(16),
      w: 980,
      h: 690,
      content: contentChess,
    },
    regedit: {
      title: "Registry Editor",
      icon: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h6v6H4zM14 4h6v6h-6zM14 14h6v6h-6zM4 15h6v5H4z"/><path d="M10 8h4m3 2v4m-7 3h4"/></svg>`,
      w: 920,
      h: 610,
      content: contentRegistryEditor,
    },
    explorer: {
      title: "File Explorer",
      icon: "📁",
      w: 760,
      h: 520,
      content: contentExplorer,
    },
    chrome: {
      title: "Google Chrome",
      icon: CHROME_LOGO(16),
      w: 720,
      h: 500,
      content: contentChrome,
    },
    terminal: {
      title: "Command Prompt",
      titleBar: "Command Prompt",
      icon: TERMINAL_LOGO(16),
      w: 620,
      h: 360,
      content: contentTerminal,
    },
    notepad: {
      title: "Notepad",
      icon: NOTEPAD_LOGO(16),
      w: 520,
      h: 380,
      content: contentNotepad,
    },
    settings: {
      title: "Settings",
      icon: SETTINGS_LOGO(16),
      w: 1000,
      h: 700,
      content: contentSettings,
    },
    controlpanel: {
      title: "Control Panel",
      icon: CONTROL_PANEL_LOGO(16),
      w: 920,
      h: 640,
      content: contentControlPanel,
    },
    store: {
      title: "Microsoft Store",
      icon: "🛍️",
      w: 780,
      h: 560,
      content: contentStore,
    },
    edge: {
      title: "Microsoft Edge",
      icon: "🧭",
      w: 700,
      h: 480,
      content: () => placeholderApp("Microsoft Edge", "🧭"),
    },
    mail: {
      title: "Mail",
      icon: "✉️",
      w: 600,
      h: 420,
      content: () => placeholderApp("Mail", "✉️"),
    },
    calc: {
      title: "Calculator",
      icon: "🧮",
      w: 360,
      h: 540,
      content: contentCalculator,
    },
    photos: {
      title: "Photos",
      icon: "🖼️",
      w: 640,
      h: 440,
      content: contentPhotos,
    },
    music: {
      title: "Media Player",
      icon: "🎵",
      w: 600,
      h: 400,
      content: contentMediaPlayer,
    },
    camera: {
      title: "Camera",
      icon: "📷",
      w: 720,
      h: 560,
      content: contentCamera,
    },
    minecraft: {
      title: "Minecraft Web Edition",
      titleBar: "Minecraft",
      icon: `<div class="mc-block"></div>`,
      w: 1024,
      h: 576,
      dark: true,
      fullscreenBtn: true,
      content: contentMinecraft,
    },
    taskmanager: {
      title: "Task Manager",
      icon: `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="#4CC2FF" d="M4 20V10h4v10H4zm6 0V4h4v16h-4zm6 0v-7h4v7h-4z"/></svg>`,
      w: 780,
      h: 540,
      content: contentTaskManager,
    },
    paint: {
      title: "Paint",
      icon: "🎨",
      w: 880,
      h: 620,
      content: contentPaint,
    },
    gemini: {
      title: "Gemini",
      icon: GEMINI_LOGO(16),
      w: 720,
      h: 640,
      content: contentGemini,
    },
    snipping: {
      title: "Snipping Tool",
      icon: SNIPPING_LOGO(16),
      w: 760,
      h: 560,
      content: contentSnipping,
    },
    minesweeper: {
      title: "Minesweeper",
      icon: "💣",
      w: 560,
      h: 620,
      content: contentMinesweeper,
    },
    stickynotes: {
      title: "Sticky Notes",
      icon: "🗒️",
      w: 480,
      h: 520,
      content: contentStickyNotes,
    },
    recyclebin: {
      title: "Recycle Bin",
      icon: RECYCLE_LOGO(16),
      w: 720,
      h: 520,
      content: contentRecycleBin,
    },
    devicemanager: {
      title: "Hardware & Device Manager",
      icon: `<svg viewBox="0 0 48 48" width="16" height="16" role="img" aria-label="Hardware & Device Manager"><rect x="4" y="9" width="26" height="19" rx="3" fill="#1E6FD9"/><rect x="7" y="12" width="20" height="12" rx="1.5" fill="#7FD8FF"/><path d="m26 15 8-5 8 5-8 5z" fill="#4CC2FF"/><path d="M34 15v14" stroke="#0B6BCB" stroke-width="3" stroke-linecap="round"/><path d="M30 29h8" stroke="#0B6BCB" stroke-width="3" stroke-linecap="round"/><path d="M30 34h8" stroke="#6B4EFF" stroke-width="3" stroke-linecap="round"/></svg>`,
      w: 900,
      h: 700,
      content: contentDeviceManager,
    },
  };

  /* ============================================================
   THEME ENGINE — Windows 11 Light / Dark system theme
   ------------------------------------------------------------
   The whole shell is skinned by CSS custom properties defined on
   :root (Light) and [data-theme="dark"] (Dark), so switching the
   attribute on <html> re-skins every surface at once. The choice is
   persisted in localStorage and broadcast to any UI (Quick Settings
   flyout, Settings › Personalization) that mirrors the current mode.
   ============================================================ */
  const THEME_KEY = "win11web.theme";
  const THEMES = { LIGHT: "light", DARK: "dark" };
  const themeListeners = new Set();

  function readStoredTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === THEMES.LIGHT || saved === THEMES.DARK) return saved;
    } catch {
      /* Storage can be blocked (private mode / file:// quirks) — fall
         back to the OS preference instead of throwing. */
    }
    return matchMedia("(prefers-color-scheme: dark)").matches
      ? THEMES.DARK
      : THEMES.LIGHT;
  }

  let currentTheme = readStoredTheme();

  /* Apply the theme to <html>. `persist` is false for the initial paint so
     merely loading the page does not rewrite a value the user never chose. */
  function applyTheme(theme, persist = true) {
    const mode = theme === THEMES.DARK ? THEMES.DARK : THEMES.LIGHT;
    const changed = mode !== currentTheme;
    if (changed && persist) playUISound("theme");
    currentTheme = mode;
    document.documentElement.setAttribute("data-theme", mode);
    document.documentElement.style.colorScheme = mode;

    const toggle = $("qs-theme");
    if (toggle) {
      const isDark = mode === THEMES.DARK;
      toggle.classList.toggle("active", isDark);
      toggle.setAttribute("aria-pressed", String(isDark));
      toggle.title = isDark ? "Switch to Light mode" : "Switch to Dark mode";
    }
    const hint = $("qs-theme-hint");
    if (hint) {
      hint.textContent = `Theme: Windows ${mode === THEMES.DARK ? "Dark" : "Light"}`;
    }

    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, mode);
      } catch {
        /* ignore quota / disabled storage */
      }
    }
    /* Custom events let lazily-rendered surfaces (a Settings page opened
       later, a freshly launched window) pick up the change immediately. */
    themeListeners.forEach((fn) => {
      try {
        fn(mode, changed);
      } catch (err) {
        console.warn("theme listener failed:", err);
      }
    });
    window.dispatchEvent(new CustomEvent("shellthemechange", { detail: { theme: mode } }));
    return mode;
  }

  function toggleTheme() {
    return applyTheme(currentTheme === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK);
  }

  function onThemeChange(fn) {
    themeListeners.add(fn);
    return () => themeListeners.delete(fn);
  }

  /* Follow the OS preference until the user has explicitly chosen a theme. */
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    try {
      if (localStorage.getItem(THEME_KEY)) return;
    } catch {
      /* ignore */
    }
    applyTheme(e.matches ? THEMES.DARK : THEMES.LIGHT, false);
  });

  /* Quick Settings › Dark mode tile (index.html). */
  const qsThemeBtn = $("qs-theme");
  if (qsThemeBtn) {
    qsThemeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleTheme();
    });
  }

  /* Apply once the shell boots. The inline <html> default is Light, so a
     stored Dark preference is painted before the lock screen is shown. */
  applyTheme(currentTheme, false);
  applyRegistrySystemSettings();

  window.shellGetTheme = () => currentTheme;
  window.shellSetTheme = applyTheme;
  window.shellToggleTheme = toggleTheme;
  window.shellOnThemeChange = onThemeChange;

  /* ============================================================
   HARDWARE BRIDGE — Web Battery Status + Web Bluetooth
   ------------------------------------------------------------
   Shared plumbing for the two next-gen hardware features:
   • a live battery model (navigator.getBattery) that feeds the
     taskbar tray, Quick Settings and the Device Manager app, and
   • a CHIRP WebSocket radio that powers the in-OS Bluetooth scanner,
     with graceful fallbacks when the browser has no Web Bluetooth.
   The Device Manager window and the collaboration engine (appended at
   the end of this file) build on top of these helpers.
   ============================================================ */
  const HW_LOG_KEY = "win12web.hwlog";
  const HW_SETTINGS_KEY = "win12web.hwsettings";

  function hwReadJSON(key, fallback) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "null");
      return raw == null ? fallback : raw;
    } catch {
      return fallback;
    }
  }
  function hwWriteJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      console.warn("Could not persist hardware state:", error);
    }
  }

  /* ---------- battery ---------- */
  const hwState = { battery: null, batterySupported: null, bluetooth: null };
  const hwBatteryListeners = new Set();

  const batteryInfo = () => {
    const b = hwState.battery;
    return {
      supported: hwState.batterySupported === true,
      present: !!b,
      level: b ? Math.round((Number(b.level) || 0) * 100) : 0,
      charging: b ? !!b.charging : false,
      chargingTime: b && Number.isFinite(b.chargingTime) ? b.chargingTime : null,
      dischargingTime: b && Number.isFinite(b.dischargingTime) ? b.dischargingTime : null,
    };
  };

  function emitBattery() {
    const info = batteryInfo();
    hwBatteryListeners.forEach((fn) => {
      try {
        fn(info);
      } catch (error) {
        console.warn("battery listener failed:", error);
      }
    });
    window.dispatchEvent(new CustomEvent("shellbatterychange", { detail: info }));
    paintTrayBattery(info);
  }

  /* Paint the acrylic battery pill in the taskbar tray. */
  function paintTrayBattery(info) {
    const btn = $("tray-battery");
    if (!btn) return;
    const fill = btn.querySelector(".tray-battery-fill");
    const label = btn.querySelector(".tray-battery-level");
    const low = info.present && !info.charging && info.level <= 20;
    btn.classList.toggle("supported", info.supported);
    btn.classList.toggle("charging", info.charging);
    btn.classList.toggle("low", low);
    btn.title = info.supported
      ? `Battery ${info.level}%${info.charging ? " · Charging" : ""}`
      : "Battery status is not exposed by this browser";
    if (fill) fill.style.width = String(Math.max(6, Math.min(100, info.level))) + "%";
    if (label) label.textContent = info.supported ? info.level + "%" : "—";
  }

  function initBattery() {
    if (!navigator.getBattery) {
      hwState.batterySupported = false;
      emitBattery();
      return;
    }
    navigator.getBattery()
      .then((manager) => {
        hwState.batterySupported = true;
        hwState.battery = manager;
        const sync = () => emitBattery();
        ["levelchange", "chargingchange", "chargingtimechange", "dischargingtimechange"].forEach(
          (eventName) => manager.addEventListener(eventName, sync),
        );
        emitBattery();
      })
      .catch((error) => {
        console.warn("Web Battery API unavailable:", error);
        hwState.batterySupported = false;
        emitBattery();
      });
  }

  function onBatteryChange(fn) {
    hwBatteryListeners.add(fn);
    fn(batteryInfo());
    return () => hwBatteryListeners.delete(fn);
  }

  /* Human-friendly duration for the battery detail rows. */
  function hwFormatSeconds(raw) {
    if (raw == null || !Number.isFinite(raw) || raw === Infinity || raw <= 0) return "Calculating…";
    const minutes = Math.round(raw / 60);
    if (minutes < 60) return minutes + " min";
    return Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") + " m";
  }

  window.shellBattery = batteryInfo;
  window.shellOnBatteryChange = onBatteryChange;

  /* ---------- bluetooth ---------- */
  /* Adapters + mock nearby devices, so the scanner always has something
     to show even on a desktop with no radio and no Web Bluetooth. */
  const BT_MOCK_DEVICES = [
    { id: "mock-headset", name: "WH-1000XM5 Headset", rssi: -48, category: "audio", services: ["Audio Sink", "A2DP"], type: "headphones" },
    { id: "mock-keyboard", name: "Wireless Keyboard", rssi: -61, category: "input", services: ["Human Interface Device"], type: "keyboard" },
    { id: "mock-mouse", name: "MX Master Mouse", rssi: -67, category: "input", services: ["Human Interface Device"], type: "mouse" },
    { id: "mock-band", name: "Fitness Band 4", rssi: -72, category: "wearable", services: ["Heart Rate", "Generic Access"], type: "watch" },
    { id: "mock-speaker", name: "SoundLink Speaker", rssi: -76, category: "audio", services: ["Audio Sink"], type: "speaker" },
    { id: "mock-phone", name: "Pixel 9 Pro", rssi: -81, category: "phone", services: ["Phone Book Access", "Hands-Free"], type: "phone" },
  ];

  const btState = {
    supported: typeof navigator.bluetooth !== "undefined",
    scanning: false,
    scanSource: null,
    connection: null,
    connected: null,
    seen: new Map(),
    lastScan: 0,
    log: hwReadJSON(HW_LOG_KEY, []),
  };
  const btListeners = new Set();

  const btPublicState = () => ({
    supported: btState.supported,
    scanning: btState.scanning,
    scanSource: btState.scanSource,
    lastScan: btState.lastScan,
    connected: btState.connected,
    connectedId: btState.connection ? btState.connection.id : null,
    seen: [...btState.seen.values()],
  });

  function emitBluetooth(extra) {
    const snapshot = btPublicState();
    btListeners.forEach((fn) => {
      try {
        fn(snapshot, extra || null);
      } catch (error) {
        console.warn("bluetooth listener failed:", error);
      }
    });
    window.dispatchEvent(new CustomEvent("shellbluetoothchange", { detail: snapshot }));
    paintTrayBluetooth(snapshot);
  }

  function paintTrayBluetooth(snapshot) {
    const btn = $("tray-bluetooth");
    if (!btn) return;
    const live = snapshot.connected;
    btn.classList.toggle("active", !!live);
    btn.classList.toggle("scanning", snapshot.scanning);
    btn.title = live
      ? `Bluetooth: ${live.name} connected`
      : snapshot.scanning
        ? "Scanning for Bluetooth devices…"
        : "Bluetooth & devices";
  }

  function btLog(entry) {
    btState.log.unshift({ ...entry, at: Date.now() });
    btState.log = btState.log.slice(0, 40);
    hwWriteJSON(HW_LOG_KEY, btState.log);
    emitBluetooth({ log: true });
  }

  function btCategoryFrom(type) {
    if (type === "headphones" || type === "speaker") return "audio";
    if (type === "keyboard" || type === "mouse") return "input";
    if (type === "watch") return "wearable";
    if (type === "phone") return "phone";
    return "other";
  }

  /* Normalise a Web Bluetooth `device` into our own row shape. */
  function btDescribe(device) {
    const name = device.name || device.id || "Unknown device";
    const type = /head|audio|speaker|sound/i.test(name)
      ? "headphones"
      : /key|board/i.test(name)
        ? "keyboard"
        : /mouse/i.test(name)
          ? "mouse"
          : "other";
    return {
      id: device.id || name,
      name,
      rssi: -40 - Math.floor(Math.random() * 50),
      services: ["Web Bluetooth device"],
      type,
      category: btCategoryFrom(type),
      live: true,
    };
  }

  /* ---- CHIRP relay: a small, dependency-free multi-room WebSocket ----
     server protocol (used when the shell runs with ?server=<url>). It
     lets browsers that have no Web Bluetooth still discover devices that
     someone else's session announced, and is the same socket the
     collaborative desktop uses for its session presence. */
  const WS_ENDPOINT = (() => {
    const override = new URLSearchParams(location.search).get("server");
    if (override) return override.replace(/^http/i, "ws");
    if (location.protocol === "https:") return "wss://chirp.deno.dev";
    return ""; /* file:// and plain http have no safe default relay */
  })();

  let relaySocket = null;
  let relayReady = null;
  let relayQueue = [];

  function connectRelay() {
    if (!WS_ENDPOINT || typeof WebSocket === "undefined") return Promise.reject(new Error("No relay server configured"));
    if (relaySocket && relaySocket.readyState === WebSocket.OPEN) return Promise.resolve(relaySocket);
    if (relayReady) return relayReady;
    relayReady = new Promise((resolve, reject) => {
      let settled = false;
      const socket = new WebSocket(WS_ENDPOINT);
      relaySocket = socket;
      const fail = (error) => {
        relayReady = null;
        relaySocket = null;
        if (!settled) {
          settled = true;
          reject(error);
        }
      };
      socket.addEventListener("open", () => {
        settled = true;
        relayQueue.splice(0).forEach((message) => socket.send(message));
        resolve(socket);
      });
      socket.addEventListener("message", (event) => {
        let payload = null;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }
        window.dispatchEvent(new CustomEvent("shellrelaymessage", { detail: payload }));
      });
      socket.addEventListener("error", () => fail(new Error("Relay connection failed")));
      socket.addEventListener("close", () => {
        relayReady = null;
        relaySocket = null;
        window.dispatchEvent(new CustomEvent("shellrelayclosed"));
      });
      setTimeout(() => {
        if (!settled) fail(new Error("Relay connection timed out"));
      }, 6000);
    });
    return relayReady;
  }

  async function relaySend(payload) {
    const message = JSON.stringify(payload);
    if (relaySocket && relaySocket.readyState === WebSocket.OPEN) {
      relaySocket.send(message);
      return true;
    }
    relayQueue.push(message);
    await connectRelay();
    return true;
  }

  /* Merge a device announced over the relay into the live scan list. */
  function btIngestRemote(device) {
    if (!device || !device.name) return;
    btState.seen.set(device.id || device.name, {
      id: device.id || device.name,
      name: device.name,
      rssi: Number(device.rssi) || -70,
      services: Array.isArray(device.services) ? device.services : [],
      type: device.type || "other",
      category: btCategoryFrom(device.type || "other"),
      live: true,
      remote: true,
    });
    btState.lastScan = Date.now();
    emitBluetooth({ discovered: true });
  }

  window.addEventListener("shellrelaymessage", (event) => {
    const payload = event.detail;
    if (payload && payload.type === "bt-device" && payload.device) btIngestRemote(payload.device);
  });

  function btStopScan() {
    btState.scanning = false;
    if (relaySocket && relaySocket.readyState === WebSocket.OPEN) {
      relaySend({ type: "bt-scan-stop" }).catch(() => {});
    }
    emitBluetooth();
  }

  /* startScan({ mock = true, live = true }) — returns when the sweep is
     done. `live` opens the real Web Bluetooth chooser when available,
     while `mock` fills the list with realistic nearby devices so the UI
     is never empty on hardware without a radio. */
  async function btStartScan(options = {}) {
    if (btState.scanning) return btPublicState();
    const useMock = options.mock !== false;
    const useLive = options.live !== false;
    btState.scanning = true;
    btState.scanSource = useLive && btState.supported ? "live" : "simulated";
    emitBluetooth({ scanStarted: true });

    const mockTimers = [];
    if (useMock) {
      BT_MOCK_DEVICES.forEach((device, index) => {
        mockTimers.push(
          setTimeout(() => {
            if (!btState.scanning) return;
            btState.seen.set(device.id, { ...device, live: false });
            btState.lastScan = Date.now();
            emitBluetooth({ discovered: true });
          }, 260 + index * 340),
        );
      });
    }

    /* Ask other sessions (via the relay, when one is configured) to
       announce the Bluetooth devices they can see. */
    connectRelay()
      .then(() => relaySend({ type: "bt-scan-start" }))
      .catch(() => {});

    if (useLive && btState.supported) {
      try {
        const device = await navigator.bluetooth.requestDevice({
          acceptAllDevices: true,
          optionalServices: ["battery_service", "device_information", "generic_access"],
        });
        if (device) {
          const described = btDescribe(device);
          btState.seen.set(described.id, described);
          btState.lastScan = Date.now();
          emitBluetooth({ discovered: true, live: true });
        }
      } catch (error) {
        /* NotFoundError = the user dismissed the chooser; that is not an
           error worth surfacing, only a cancellation. */
        if (error && error.name !== "NotFoundError") {
          console.warn("Web Bluetooth scan failed:", error);
          btLog({ kind: "error", text: "Scan failed: " + (error.message || error.name) });
        }
      }
    }

    setTimeout(() => {
      mockTimers.forEach(clearTimeout);
      if (!btState.scanning) return;
      btState.scanning = false;
      btState.lastScan = Date.now();
      emitBluetooth({ scanComplete: true });
    }, 300 + BT_MOCK_DEVICES.length * 340);

    return btPublicState();
  }

  /* Connect to a device row. Live devices use the real GATT link and
     read the Battery Level characteristic when the device exposes it. */
  async function btConnect(row) {
    if (!row) return null;
    if (btState.connected && btState.connected.id === row.id) return btState.connected;
    if (btState.connected) await btDisconnect();

    let connected = { ...row, connectedAt: Date.now(), battery: null };
    const liveDevice = row.liveDevice;
    if (liveDevice && liveDevice.gatt) {
      try {
        const server = await liveDevice.gatt.connect();
        try {
          const batteryService = await server.getPrimaryService("battery_service");
          const level = await batteryService.getCharacteristic("battery_level");
          const value = await level.readValue();
          connected.battery = value.getUint8(0);
        } catch {
          /* Device has no GATT battery service — keep the mock estimate. */
          connected.battery = Math.max(12, Math.min(99, 40 + Math.round(Math.random() * 55)));
        }
        btState.liveServer = server;
      } catch (error) {
        btLog({ kind: "error", text: "Pairing failed: " + (error.message || error.name) });
        shellToast({ title: "Bluetooth", body: "Could not pair with " + row.name + ".", icon: "📶" });
        return null;
      }
    } else {
      connected.battery = Math.max(12, Math.min(99, 40 + Math.round(Math.random() * 55)));
    }

    btState.connection = { id: row.id, device: liveDevice || null };
    btState.connected = connected;
    btLog({ kind: "connect", text: "Paired with " + row.name });
    emitBluetooth({ connectedDevice: true });
    shellToast({ title: "Bluetooth device connected", body: row.name, icon: "📶" });
    if (typeof pushNotification === "function") pushNotification("Bluetooth", row.name + " is now connected.");
    return connected;
  }

  async function btDisconnect() {
    const previous = btState.connected;
    btState.connected = null;
    if (btState.liveServer && btState.liveServer.device && btState.liveServer.device.gatt && btState.liveServer.device.gatt.connected) {
      try {
        btState.liveServer.device.gatt.disconnect();
      } catch {
        /* already gone */
      }
    }
    btState.liveServer = null;
    btState.connection = null;
    if (previous) btLog({ kind: "disconnect", text: "Disconnected " + previous.name });
    emitBluetooth({ disconnected: true });
    return previous;
  }

  function onBluetoothChange(fn) {
    btListeners.add(fn);
    fn(btPublicState(), null);
    return () => btListeners.delete(fn);
  }

  window.shellBluetooth = {
    state: btPublicState,
    scan: btStartScan,
    stopScan: btStopScan,
    connect: btConnect,
    disconnect: btDisconnect,
    on: onBluetoothChange,
    log: () => btState.log.slice(),
  };

  /* ============================================================
   WALLPAPER ENGINE — Windows 11 Personalization › Background
   ------------------------------------------------------------
   Four built-in high-resolution wallpapers ship with the shell as
   self-contained CSS gradients (no external assets to 404), plus
   the original bloom.jpg. The active choice is persisted in
   localStorage and painted onto #desktop and #boot-screen. Any
   image file can also be promoted to the desktop from Explorer's
   right-click menu via setWallpaperFromFile().
   ============================================================ */
  const WALLPAPER_KEY = "win11web.wallpaper";
  const BUILTIN_WALLPAPERS = [
    {
      id: "bloom",
      name: "Windows Bloom",
      css: 'url("bloom.jpg")',
    },
    {
      id: "sunrise",
      name: "Windows Sunrise",
      css: "linear-gradient(135deg, #0b1e3f 0%, #1b4f9c 32%, #4cc2ff 66%, #ffd18c 100%)",
    },
    {
      id: "flow",
      name: "Flow",
      css: "linear-gradient(135deg, #2b0a4d 0%, #6b2fb5 35%, #b96bff 70%, #4cc2ff 100%)",
    },
    {
      id: "glow",
      name: "Glow",
      css: "radial-gradient(circle at 25% 25%, #ff8a5c 0%, #d6336c 38%, #3a0ca3 78%, #10002b 100%)",
    },
    {
      id: "darkabstract",
      name: "Dark Abstract",
      css: "radial-gradient(circle at 75% 20%, #1b3a5c 0%, #0d1b2a 55%, #04070d 100%)",
    },
  ];

  /* The chosen wallpaper is stored as a compact descriptor so that both
     the built-ins and user-picked files round-trip through localStorage. */
  function readStoredWallpaper() {
    try {
      const raw = localStorage.getItem(WALLPAPER_KEY);
      if (!raw) return { type: "builtin", id: "bloom" };
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      /* ignore malformed storage */
    }
    return { type: "builtin", id: "bloom" };
  }

  function wallpaperCss(descriptor) {
    if (!descriptor) return BUILTIN_WALLPAPERS[0].css;
    if (descriptor.type === "file" && descriptor.value) {
      return `url("${descriptor.value}")`;
    }
    const builtin = BUILTIN_WALLPAPERS.find((w) => w.id === descriptor.id);
    return (builtin || BUILTIN_WALLPAPERS[0]).css;
  }

  function applyWallpaper(descriptor, persist = true) {
    const target = descriptor || { type: "builtin", id: "bloom" };
    const css = wallpaperCss(target);
    const desktop = $("desktop");
    const boot = $("boot-screen");
    if (desktop) desktop.style.backgroundImage = css;
    if (boot) boot.style.backgroundImage = css;
    if (persist) {
      try {
        localStorage.setItem(WALLPAPER_KEY, JSON.stringify(target));
      } catch (error) {
        console.warn("Could not persist the wallpaper choice.", error);
      }
    }
    window.dispatchEvent(new CustomEvent("shellwallpaperchange", { detail: { wallpaper: target } }));
    return target;
  }

  function setWallpaperById(id) {
    return applyWallpaper({ type: "builtin", id });
  }

  /* Promote an arbitrary data-URL (or file URL) to the desktop background.
     Called from Explorer's “Set as Desktop Background” context action. */
  function setWallpaperFromFile(src, name) {
    if (!src) return null;
    return applyWallpaper({ type: "file", value: src, name: name || "Custom image" });
  }

  const currentWallpaper = readStoredWallpaper();
  applyWallpaper(currentWallpaper, false);

  window.shellGetWallpaper = () => readStoredWallpaper();
  window.shellSetWallpaper = applyWallpaper;
  window.shellSetWallpaperById = setWallpaperById;
  window.shellSetWallpaperFromFile = setWallpaperFromFile;
  window.shellWallpapers = () => BUILTIN_WALLPAPERS;

  /* ============================================================
   BOOT FLOW — UEFI selector → BIOS or Windows desktop
   ============================================================ */
  const bootManager = $("uefi-boot-manager");
  const bios = $("uefi-bios");
  const BIOS_SETTINGS_KEY = "win11web.uefi.settings";
  const BIOS_DRAFT_KEY = "win11web.uefi.draft";
  let bootStage = "manager"; /* manager | bios | boot | desktop */
  let bootTimer;
  const BOOT_FADE_MS = 720;
  let selectedBootOption = 0;
  let biosTabIndex = 0;
  let noticeTimer;
  const defaultBiosSettings = () => {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, "0");
    return {
      language: "English",
      systemDate: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      systemTime: `${pad(now.getHours())}:${pad(now.getMinutes())}:00`,
      overclock: false,
      cpuRatio: 32,
      xmp: "Disabled",
      fanProfile: "Performance",
      usbController: true,
      legacyUsb: true,
      onboardAudio: true,
      graphics: "Auto",
      fastBoot: true,
      bootPriority: ["windows", "usb"],
    };
  };
  let committedBiosSettings = defaultBiosSettings();
  let biosSettings = { ...committedBiosSettings, bootPriority: [...committedBiosSettings.bootPriority] };

  function readBiosSettings() {
    try {
      const stored = localStorage.getItem(BIOS_SETTINGS_KEY);
      if (!stored) return defaultBiosSettings();
      const parsed = JSON.parse(stored);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new TypeError("Saved UEFI settings must be an object.");
      }
      const settings = { ...defaultBiosSettings(), ...parsed };
      if (!Array.isArray(settings.bootPriority) ||
          settings.bootPriority.length !== 2 ||
          !settings.bootPriority.includes("windows") ||
          !settings.bootPriority.includes("usb")) {
        settings.bootPriority = ["windows", "usb"];
      }
      return settings;
    } catch (error) {
      console.warn("Unable to load saved UEFI settings:", error);
      return defaultBiosSettings();
    }
  }

  function writeBiosSettings(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      console.warn("Unable to save UEFI settings:", error);
      showBiosNotice("Unable to save settings in this browser.");
      return false;
    }
  }

  function showBiosNotice(message) {
    const notice = $("bios-notice");
    if (!notice) return;
    notice.textContent = message;
    notice.classList.add("visible");
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.classList.remove("visible"), 2800);
  }

  function renderBiosSettings() {
    const language = $("bios-language");
    if (language) language.value = biosSettings.language;
    document.querySelectorAll("[data-bios-setting]").forEach((control) => {
      const key = control.dataset.biosSetting;
      if (key === "fanProfile") {
        control.classList.toggle("is-active", control.dataset.value === biosSettings.fanProfile);
      } else if (control.matches('[role="switch"]')) {
        const enabled = Boolean(biosSettings[key]);
        control.classList.toggle("is-on", enabled);
        control.setAttribute("aria-checked", String(enabled));
        const label = control.querySelector("b");
        if (label) label.textContent = enabled ? "Enabled" : "Disabled";
      } else if (control.type === "range") {
        control.value = String(biosSettings[key]);
      } else if (control.matches("select, input")) {
        control.value = biosSettings[key];
      }
    });
    const ratio = $("bios-cpu-ratio-value");
    if (ratio) ratio.textContent = `${biosSettings.cpuRatio}×`;
    if (typeof window.syncBiosRangeThumbs === "function") window.syncBiosRangeThumbs();
    const memoryReadout = $("bios-memory-readout");
    if (memoryReadout) memoryReadout.textContent = biosSettings.xmp === "XMP II" ? "DDR5 · 6000 MHz" : "DDR5 · 5600 MHz";
    document.querySelectorAll("[data-boot-device]").forEach((device) => {
      const priority = biosSettings.bootPriority.indexOf(device.dataset.bootDevice);
      device.classList.toggle("is-priority", priority === 0);
      const number = device.querySelector(".bios-device-number");
      const label = device.querySelector(".bios-priority-label");
      if (number) number.textContent = String(priority + 1).padStart(2, "0");
      if (label) label.textContent = priority === 0 ? "FIRST" : "SECOND";
    });
    const priorityStack = $("bios-priority-stack");
    if (priorityStack) {
      priorityStack.querySelectorAll("li").forEach((item, index) => {
        const device = biosSettings.bootPriority[index];
        const name = item.querySelector(".bios-priority-name");
        const order = item.querySelector(".bios-priority-order");
        if (name) name.textContent = device === "usb" ? "UEFI USB" : "Windows Web OS";
        if (order) order.textContent = String(index + 1).padStart(2, "0");
      });
    }
  }

  function setBiosSetting(key, value) {
    biosSettings[key] = value;
    renderBiosSettings();
    writeBiosSettings(BIOS_DRAFT_KEY, biosSettings);
  }

  function selectBiosTab(index, focusTab = false) {
    const tabs = [...document.querySelectorAll("[data-bios-tab]")];
    if (!tabs.length) return;
    biosTabIndex = (index + tabs.length) % tabs.length;
    tabs.forEach((tab, tabIndex) => {
      const active = tabIndex === biosTabIndex;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll("[data-bios-panel]").forEach((panel) => {
      panel.classList.toggle("hidden", panel.dataset.biosPanel !== tabs[biosTabIndex].dataset.biosTab);
    });
    if (focusTab) tabs[biosTabIndex].focus();
  }

  /* Resolved lazily inside the helpers so ordering between this block and the
     OOBE block below can never leave an element out. */
  function bootOverlayNodes() {
    return [bootManager, bios, bootScreen, $("oobe")].filter(Boolean);
  }

  /* Clear any inline `display` the boot layers may have picked up from older
     revisions. Without this, `style.display = "block"` would outrank the
     stylesheet's `display: flex` and collapse the manager into block flow
     (card stuck in the top-left corner). Every show/hide below is driven
     purely by the `.hidden` class. */
  function resetBootLayerInlineStyles() {
    bootOverlayNodes().forEach((node) => {
      if (node.style.display) node.style.display = "";
    });
    if (desktop && desktop.style.display) desktop.style.display = "";
  }
  resetBootLayerInlineStyles();

  /* #desktop must stay display:none until the boot sequence actually reaches
     the desktop, otherwise the taskbar bleeds through behind the Boot Manager. */
  function syncDesktopVisibility() {
    if (!desktop) return;
    const reveal = bootStage === "desktop";
    /* The OOBE wizard mounts over a still-hidden desktop and reveals it on
       completion (finishOobe). Keep it hidden while the wizard is up. */
    const oobeNode = $("oobe");
    const oobeOpen = !!oobeNode && !oobeNode.classList.contains("hidden");
    const visible = reveal && !oobeOpen;
    desktop.classList.toggle("hidden", !visible);
    if (visible && getComputedStyle(desktop).display === "none") {
      /* Last-resort safety: an inline display:none from a stale style must
         not keep the shell invisible. */
      desktop.style.display = "block";
    }
  }

  function showBootManager() {
    clearTimeout(bootTimer);
    bootStage = "manager";
    bios.classList.add("hidden");
    bootScreen.classList.add("hidden");
    bootManager.classList.remove("hidden");
    resetBootLayerInlineStyles();
    syncDesktopVisibility();
    const choice = bootManager.querySelectorAll("[data-boot-option]")[selectedBootOption];
    if (choice) choice.focus();
  }

  function enterBios() {
    clearTimeout(bootTimer);
    bootStage = "bios";
    bootManager.classList.add("hidden");
    bootScreen.classList.add("hidden");
    syncDesktopVisibility();
    resetBootLayerInlineStyles();
    bios.classList.remove("hidden");
    selectBiosTab(biosTabIndex);
    const activeTab = document.querySelector(".bios-tab.active");
    if (activeTab) activeTab.focus();
  }

  function showSystemTransition(status = "Please wait...") {
    const statusElement = $("boot-screen").querySelector(".boot-status");
    if (statusElement) statusElement.textContent = status;
    bootScreen.setAttribute("aria-label", status);
    bootScreen.classList.remove("hidden", "gone", "away", "powered-off", "transition-blackout");
  }

  /* ============================================================
     OOBE — first-run setup wizard
     Runs once, between the boot screen and the desktop. Completion is
     recorded under win12web.oobeCompleted so later launches skip straight
     to the shell. Every transition is CSS; this only drives state.
     ============================================================ */
  const OOBE_KEY = "win12web.oobeCompleted";
  const OOBE_NAME_KEY = "win12web.displayName";
  const OOBE_COLOR_KEY = "win12web.userColor";
  const OOBE_AVATAR_KEY = "win12web.userAvatar";
  const oobe = $("oobe");

  const oobeState = {
    step: 1,
    region: "United States",
    language: "English",
    name: "",
    color: "#0a84ff",
    avatar: "initials",
    busy: false,
  };

  function readStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  /* The user's chosen identity, applied wherever the shell shows a person. */
  function applyUserIdentity() {
    const name = readStorage(OOBE_NAME_KEY) || "Local User";
    const color = readStorage(OOBE_COLOR_KEY) || "#0a84ff";
    const avatar = readStorage(OOBE_AVATAR_KEY) || "initials";
    const root = document.documentElement;
    root.style.setProperty("--user-accent", color);

    const initial = (name.trim()[0] || "L").toUpperCase();
    const glyph = avatar === "initials" ? initial : ({
      person: "👤", star: "★", laptop: "💻",
    }[avatar] || initial);

    /* Start menu footer */
    const smUser = document.querySelector("#start-menu .sm-user");
    if (smUser) {
      const nameNode = smUser.querySelector("span");
      if (nameNode) nameNode.textContent = name;
      const avatarNode = smUser.querySelector(".avatar");
      if (avatarNode) {
        avatarNode.textContent = avatar === "initials" ? initial : glyph;
        avatarNode.style.background = color;
        avatarNode.classList.add("has-image");
      }
    }

    /* Lock screen */
    const lockUser = document.querySelector("#lock-screen .lock-user");
    if (lockUser) {
      const strong = lockUser.querySelector("strong");
      if (strong) strong.textContent = name;
      const avatarNode = lockUser.querySelector(".avatar");
      if (avatarNode) {
        avatarNode.textContent = avatar === "initials" ? initial : glyph;
        avatarNode.style.background = color;
      }
    }

    /* Settings profile block */
    const settingsProfile = document.querySelector(".settings-profile strong");
    if (settingsProfile) settingsProfile.textContent = name;

    /* Collaboration identity is the same person. */
    if (window.shellCollab && typeof window.shellCollab.setName === "function") {
      window.shellCollab.setName(name);
      try {
        localStorage.setItem("win12web.userColor", color);
      } catch (error) {
        /* storage may be blocked; the shell palette is already applied */
      }
    }
  }

  function setOobeStep(step, direction = "forward") {
    if (!oobe) return;
    const current = oobe.querySelector('.oobe-step.is-active');
    const next = oobe.querySelector(`[data-oobe-panel="${step}"]`);
    if (!next || next === current) return;

    oobe.dataset.direction = direction;
    oobeState.step = step;

    oobe.querySelectorAll("[data-oobe-dot]").forEach((dot) => {
      dot.classList.toggle("is-active", Number(dot.dataset.oobeDot) <= step);
    });

    const reveal = () => {
      if (current) {
        current.classList.remove("is-active", "is-leaving", "is-entering");
        current.hidden = true;
      }
      next.hidden = false;
      next.classList.remove("is-leaving");
      next.classList.add("is-active", "is-entering");
      window.setTimeout(() => next.classList.remove("is-entering"), 450);
    };

    if (current) {
      current.classList.remove("is-entering");
      current.classList.add("is-leaving");
      window.setTimeout(reveal, 220);
    } else {
      reveal();
    }

    const backBtn = $("oobe-back");
    if (backBtn) backBtn.hidden = step === 1;
    const nextBtn = $("oobe-next");
    if (nextBtn) nextBtn.textContent = step === 2 ? "Finish setup" : "Continue";

    if (step === 2) {
      window.setTimeout(() => {
        const input = $("oobe-name");
        if (input && !input.value) input.focus();
      }, 260);
    }
  }

  function updateOobePreview() {
    const input = $("oobe-name");
    const raw = (input && input.value ? input.value : "").trim();
    const display = raw || "Local User";
    const initial = (display[0] || "L").toUpperCase();
    const avatar = oobeState.avatar;
    const glyph = avatar === "initials" ? initial : ({
      person: "👤", star: "★", laptop: "💻",
    }[avatar] || initial);

    const nameNode = $("oobe-preview-name");
    if (nameNode) nameNode.textContent = display;
    const avatarNode = $("oobe-preview-avatar");
    if (avatarNode) avatarNode.textContent = glyph;

    if (oobe) oobe.style.setProperty("--oobe-accent", oobeState.color);
  }

  function setOobeSelection(selector, active) {
    if (!oobe) return;
    oobe.querySelectorAll(selector).forEach((btn) => {
      const on = btn === active;
      btn.classList.toggle("is-selected", on);
      btn.setAttribute("aria-checked", String(on));
    });
  }

  function bindOobe() {
    if (!oobe) return;

    oobe.addEventListener("click", (event) => {
      const region = event.target.closest("[data-oobe-region]");
      if (region) {
        oobeState.region = region.dataset.oobeRegion;
        setOobeSelection("[data-oobe-region]", region);
        return;
      }
      const language = event.target.closest("[data-oobe-language]");
      if (language) {
        oobeState.language = language.dataset.oobeLanguage;
        setOobeSelection("[data-oobe-language]", language);
        return;
      }
      const color = event.target.closest("[data-oobe-color]");
      if (color) {
        oobeState.color = color.dataset.oobeColor;
        setOobeSelection("[data-oobe-color]", color);
        updateOobePreview();
        return;
      }
      const avatar = event.target.closest("[data-oobe-avatar]");
      if (avatar) {
        oobeState.avatar = avatar.dataset.oobeAvatar;
        setOobeSelection("[data-oobe-avatar]", avatar);
        updateOobePreview();
      }
    });

    const input = $("oobe-name");
    if (input) {
      input.addEventListener("input", () => {
        oobeState.name = input.value;
        $("oobe-name-hint").textContent = "";
        updateOobePreview();
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          const nextBtn = $("oobe-next");
          if (nextBtn && !nextBtn.disabled) nextBtn.click();
        }
      });
    }

    $("oobe-back").addEventListener("click", () => {
      if (oobeState.step > 1 && !oobeState.busy) setOobeStep(oobeState.step - 1, "back");
    });

    $("oobe-next").addEventListener("click", () => {
      if (oobeState.busy) return;
      if (oobeState.step === 1) {
        setOobeStep(2);
        return;
      }
      if (oobeState.step === 2) {
        const name = ($("oobe-name").value || "").trim();
        if (!name) {
          $("oobe-name-hint").textContent = "Please enter a display name to continue.";
          $("oobe-name").focus();
          return;
        }
        if (name.length < 2) {
          $("oobe-name-hint").textContent = "Use at least 2 characters.";
          $("oobe-name").focus();
          return;
        }
        oobeState.name = name;
        beginOobeFinish();
      }
    });
  }

  /* Step 3 runs a short, honest checklist — it persists real data, then
     hands over to the desktop once the bar completes. */
  function beginOobeFinish() {
    oobeState.busy = true;
    setOobeStep(3);
    updateOobePreview();

    const nextBtn = $("oobe-next");
    const backBtn = $("oobe-back");
    if (nextBtn) { nextBtn.disabled = true; nextBtn.textContent = "Setting up…"; }
    if (backBtn) backBtn.hidden = true;

    const bar = $("oobe-progressbar");
    const fill = bar ? bar.querySelector("i") : null;
    const status = $("oobe-status");
    const tasks = [...oobe.querySelectorAll("[data-oobe-task]")];
    const messages = [
      "Personalising your profile…",
      "Preparing the desktop…",
      "Restoring your files…",
      "Almost done…",
    ];

    /* Persist first so a reload mid-animation cannot lose the choices. */
    writeStorage(OOBE_NAME_KEY, oobeState.name);
    writeStorage(OOBE_COLOR_KEY, oobeState.color);
    writeStorage(OOBE_AVATAR_KEY, oobeState.avatar);
    writeStorage("win12web.region", oobeState.region);
    writeStorage("win12web.language", oobeState.language);

    let index = 0;
    const tick = () => {
      if (index < tasks.length) {
        tasks[index].classList.add("is-done");
        if (status) status.textContent = messages[index] || messages[messages.length - 1];
        index += 1;
        const pct = Math.round((index / tasks.length) * 100);
        if (fill) fill.style.width = `${pct}%`;
        if (bar) bar.setAttribute("aria-valuenow", String(pct));
        window.setTimeout(tick, index === tasks.length ? 520 : 460);
        return;
      }
      writeStorage(OOBE_KEY, "true");
      finishOobe();
    };
    window.setTimeout(tick, 320);
  }

  function finishOobe() {
    if (!oobe) return;
    const statusNode = $("oobe-status");
    if (statusNode) statusNode.textContent = "Ready.";
    applyUserIdentity();
    oobe.classList.add("is-closing");
    window.setTimeout(() => {
      oobe.classList.add("hidden");
      oobe.classList.remove("is-visible", "is-closing");
      oobe.setAttribute("aria-hidden", "true");
      oobeState.busy = false;
      /* Reveal the shell only now, with the identity already applied. */
      syncDesktopVisibility();
    }, 420);
  }

  function showOobe() {
    if (!oobe) return;
    /* Prefill when the user finished setup before but the flag was cleared. */
    const savedName = readStorage(OOBE_NAME_KEY);
    const savedColor = readStorage(OOBE_COLOR_KEY);
    if (savedName) {
      const input = $("oobe-name");
      if (input) input.value = savedName;
      oobeState.name = savedName;
    }
    if (savedColor) {
      oobeState.color = savedColor;
      const swatch = oobe.querySelector(`[data-oobe-color="${savedColor}"]`);
      if (swatch) setOobeSelection("[data-oobe-color]", swatch);
    }
    oobe.style.setProperty("--oobe-accent", oobeState.color);
    updateOobePreview();

    oobeState.busy = false;
    oobe.removeAttribute("aria-hidden");
    oobe.classList.remove("hidden", "is-closing");
    /* Next frame so the opacity transition actually runs. */
    requestAnimationFrame(() => oobe.classList.add("is-visible"));
    const nextBtn = $("oobe-next");
    if (nextBtn) {
      nextBtn.disabled = false;
      nextBtn.textContent = "Continue";
      nextBtn.focus({ preventScroll: true });
    }
  }

  bindOobe();
  applyUserIdentity();

  function startBootSequence(status = "Please wait...", duration = 3500) {
    clearTimeout(bootTimer);
    bootStage = "boot";
    bootManager.classList.add("hidden");
    bios.classList.add("hidden");
    desktop.classList.remove("reveal");
    syncDesktopVisibility();
    showSystemTransition(status);
    bootTimer = setTimeout(() => {
      if (bootStage !== "boot") return;
      bootStage = "desktop";
      desktop.classList.add("reveal");
      bootScreen.classList.add("away");
      if (audioUnlocked && audioContext && audioContext.state === "running") {
        playUISound("startup");
      } else {
        pendingBootSound = true;
      }
      bootTimer = setTimeout(() => bootScreen.classList.add("gone"), BOOT_FADE_MS);

      /* First run: the desktop stays behind the wizard and is only revealed
         once setup completes, so the user never sees an un-personalised shell. */
      if (readStorage(OOBE_KEY) !== "true") {
        showOobe();
      }
      /* Reveal the shell only when no wizard is up; finishOobe() re-runs
         this once setup completes. */
      syncDesktopVisibility();
    }, duration);
  }

  committedBiosSettings = readBiosSettings();
  biosSettings = { ...committedBiosSettings, bootPriority: [...committedBiosSettings.bootPriority] };
  renderBiosSettings();
  selectBiosTab(0);
  bootStage = "manager";
  bootManager.classList.remove("hidden");
  bootScreen.classList.add("hidden");
  resetBootLayerInlineStyles();
  syncDesktopVisibility();

  const bootChoices = [...bootManager.querySelectorAll("[data-boot-option]")];
  function chooseBootOption(index) {
    selectedBootOption = (index + bootChoices.length) % bootChoices.length;
    bootChoices.forEach((choice, choiceIndex) => {
      const selected = choiceIndex === selectedBootOption;
      choice.classList.toggle("is-selected", selected);
      choice.setAttribute("aria-selected", String(selected));
    });
  }
  bootChoices.forEach((choice, index) => {
    choice.addEventListener("pointerenter", () => chooseBootOption(index));
    choice.addEventListener("focus", () => chooseBootOption(index));
    choice.addEventListener("click", () => {
      chooseBootOption(index);
      if (choice.dataset.bootOption === "bios") enterBios();
      else startBootSequence();
    });
  });

  document.querySelectorAll("[data-bios-tab]").forEach((tab, index) => {
    tab.addEventListener("click", () => selectBiosTab(index));
  });
  document.querySelectorAll('[data-bios-setting][role="switch"]').forEach((control) => {
    control.addEventListener("click", () => {
      const key = control.dataset.biosSetting;
      setBiosSetting(key, !biosSettings[key]);
    });
  });
  document.querySelectorAll('[data-bios-setting]:not([role="switch"]):not([data-value])').forEach((control) => {
    const eventName = control.type === "range" ? "input" : "change";
    control.addEventListener(eventName, () => {
      const value = control.type === "range" ? Number(control.value) : control.value;
      setBiosSetting(control.dataset.biosSetting, value);
    });
  });
  document.querySelectorAll('[data-bios-setting="fanProfile"]').forEach((button) => {
    button.addEventListener("click", () => setBiosSetting("fanProfile", button.dataset.value));
  });
  $("bios-cpu-ratio").addEventListener("input", () => {
    $("bios-cpu-ratio-value").textContent = `${$("bios-cpu-ratio").value}×`;
  });
  /* The slider's thumb is drawn by CSS, which needs the value as a percentage
     (--range-pct). Kept as a pure presentation sync — the value itself is
     still owned by the data-bios-setting handler above. */
  function syncRangeThumb(input) {
    if (!input || input.type !== "range") return;
    const min = Number(input.min) || 0;
    const max = Number(input.max) || 100;
    const pct = max > min ? ((Number(input.value) - min) / (max - min)) * 100 : 0;
    input.style.setProperty("--range-pct", `${Math.min(100, Math.max(0, pct))}%`);
  }
  document.querySelectorAll('input[type="range"][data-bios-setting]').forEach((input) => {
    syncRangeThumb(input);
    input.addEventListener("input", () => syncRangeThumb(input));
  });
  window.syncBiosRangeThumbs = () =>
    document.querySelectorAll('input[type="range"][data-bios-setting]').forEach(syncRangeThumb);
  $("bios-boot-priority").addEventListener("click", (event) => {
    const device = event.target.closest("[data-boot-device]");
    if (!device) return;
    const selected = device.dataset.bootDevice;
    setBiosSetting("bootPriority", [selected, ...biosSettings.bootPriority.filter((item) => item !== selected)]);
  });
  $("bios-language").addEventListener("change", (event) => setBiosSetting("language", event.target.value));

  function saveBiosAndExit() {
    if (!writeBiosSettings(BIOS_SETTINGS_KEY, biosSettings)) return;
    committedBiosSettings = { ...biosSettings, bootPriority: [...biosSettings.bootPriority] };
    try {
      localStorage.removeItem(BIOS_DRAFT_KEY);
    } catch (error) {
      console.warn("Unable to clear temporary UEFI settings:", error);
    }
    startBootSequence();
  }

  document.querySelectorAll('[data-bios-action="save-exit"]').forEach((button) => {
    button.addEventListener("click", saveBiosAndExit);
  });
  document.querySelector('[data-bios-action="discard"]').addEventListener("click", () => {
    biosSettings = { ...committedBiosSettings, bootPriority: [...committedBiosSettings.bootPriority] };
    renderBiosSettings();
    try {
      localStorage.removeItem(BIOS_DRAFT_KEY);
    } catch (error) {
      console.warn("Unable to clear temporary UEFI settings:", error);
    }
    showBiosNotice("Unsaved changes discarded.");
  });
  document.querySelector('[data-bios-action="boot-windows"]').addEventListener("click", startBootSequence);
  document.querySelector('[data-bios-action="boot-usb"]').addEventListener("click", () => {
    showBiosNotice("No bootable UEFI USB media is connected.");
  });

  function moveBiosFocus(direction) {
    const focusable = [...bios.querySelectorAll(
      'button:not(:disabled), select, input:not(:disabled), [tabindex="0"]',
    )].filter((element) => element.getClientRects().length > 0);
    const currentIndex = focusable.indexOf(document.activeElement);
    const nextIndex = currentIndex < 0
      ? 0
      : (currentIndex + direction + focusable.length) % focusable.length;
    if (focusable[nextIndex]) focusable[nextIndex].focus();
  }

  document.addEventListener("keydown", (event) => {
    if (bootStage === "manager") {
      const key = event.key;
      if (key === "ArrowUp" || key === "ArrowDown") {
        event.preventDefault();
        event.stopImmediatePropagation();
        chooseBootOption(selectedBootOption + (key === "ArrowDown" ? 1 : -1));
      } else if (key === "Enter") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (bootChoices[selectedBootOption].dataset.bootOption === "bios") enterBios();
        else startBootSequence();
      } else if (key === "F2" || key === "Delete" || key === "Del") {
        event.preventDefault();
        event.stopImmediatePropagation();
        enterBios();
      } else if (key === "Tab") {
        const next = event.shiftKey ? (selectedBootOption + bootChoices.length - 1) % bootChoices.length : (selectedBootOption + 1) % bootChoices.length;
        event.preventDefault();
        event.stopImmediatePropagation();
        bootChoices[next].focus();
      } else {
        event.stopImmediatePropagation();
      }
      return;
    }

    if (bootStage === "boot" && (event.key === "F2" || event.key === "Delete" || event.key === "Del")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      enterBios();
      return;
    }

    if (bootStage !== "bios") return;
    event.stopImmediatePropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      showBootManager();
      return;
    }
    if (event.key === "F10") {
      event.preventDefault();
      saveBiosAndExit();
      return;
    }
    if (event.key === "Tab") {
      const focusable = [...bios.querySelectorAll(
        'button:not(:disabled), select, input:not(:disabled), [tabindex="0"]',
      )].filter((element) => element.getClientRects().length > 0);
      if (focusable.length) {
        const currentIndex = focusable.indexOf(document.activeElement);
        if ((!event.shiftKey && currentIndex === focusable.length - 1) || (event.shiftKey && currentIndex <= 0)) {
          event.preventDefault();
          focusable[event.shiftKey ? focusable.length - 1 : 0].focus();
        }
      }
      return;
    }
    if (document.activeElement.matches(".bios-tab") && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      selectBiosTab(biosTabIndex + (event.key === "ArrowRight" ? 1 : -1), true);
      return;
    }
    if ((event.key === "ArrowUp" || event.key === "ArrowDown") &&
        !document.activeElement.matches('input[type="range"], select, input[type="date"], input[type="time"]')) {
      event.preventDefault();
      moveBiosFocus(event.key === "ArrowDown" ? 1 : -1);
    }
  }, true);

  function tickBiosClock() {
    const clock = $("bios-clock");
    if (clock) clock.textContent = new Date().toLocaleTimeString([], { hour12: false });
  }
  tickBiosClock();
  setInterval(tickBiosClock, 1000);

  /* ============================================================
   REAL HARDWARE DETECTION
   Standard browser APIs only, each in its own try/catch: a blocked or
     unsupported reading degrades to an explicit fallback instead of
     throwing. Like the rest of this file, it only WRITES into [data-hw-*]
     nodes and never reads controls the settings code owns.
     ============================================================ */
  const hwText = (value, fallback = "Not available") =>
    value === null || value === undefined || value === "" ? fallback : String(value);

  /* UA Client Hints first (Chromium, a real platform + 64/32-bit info),
     then navigator.platform, then a conservative parse of the UA string. */
  function detectPlatformLabel() {
    try {
      const ua = navigator.userAgentData;
      if (ua && ua.platform && !/windows/i.test(ua.platform)) {
        return { os: ua.platform, bits: "", source: "userAgentData" };
      }
    } catch (error) {
      /* fall through to the legacy path */
    }
    const platform = navigator.platform || "";
    if (/win/i.test(platform)) return { os: "Windows", bits: /64/.test(platform) ? "x64" : "x86", source: "navigator.platform" };
    if (/mac/i.test(platform)) return { os: "macOS", bits: "ARM64/x64", source: "navigator.platform" };
    if (/linux/i.test(platform)) return { os: "Linux", bits: "x64", source: "navigator.platform" };
    return { os: ua_text_platform_fallback(), bits: "", source: "navigator.platform" };
  }
  function ua_text_platform_fallback() {
    const ua = navigator.userAgent || "";
    if (/Windows NT 10|Windows NT 11/.test(ua)) return "Windows";
    if (/Mac OS X/.test(ua)) return "macOS";
    if (/Android/.test(ua)) return "Android";
    if (/Linux/.test(ua)) return "Linux";
    return navigator.platform || "Unknown";
  }

  /* Real GPU name via WEBGL_debug_renderer_info. The context is created on a
     detached 1x1 canvas and thrown away immediately. */
  function detectGpu() {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (!gl) return { renderer: "Unavailable", vendor: "", note: "WebGL blocked by the browser" };
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "Masked by browser privacy";
      const vendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : "";
      const lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
      return { renderer: hwText(renderer, "Unavailable"), vendor: vendor || "", note: ext ? "WebGL renderer" : "Renderer masked (privacy)" };
    } catch (error) {
      return { renderer: "Unavailable", vendor: "", note: "WebGL unavailable" };
    }
  }

  /* deviceMemory is capped at 8 by spec (a coarsened tier, not an exact size). */
  function detectSystemMemory() {
    const tier = Number(navigator.deviceMemory);
    if (!Number.isFinite(tier) || tier <= 0) return { value: "Not exposed", note: "navigator.deviceMemory withheld", tier: 0 };
    const label = tier < 8 ? `${tier} GB System Memory` : "8 GB+ System Memory";
    const note = tier < 8 ? `deviceMemory tier · ${tier} GB` : "deviceMemory tier · 8 GB or more";
    return { value: label, note, tier };
  }

  function detectLogicalCores() {
    const cores = Number(navigator.hardwareConcurrency);
    if (!Number.isFinite(cores) || cores <= 0) return { value: "Not exposed", count: 0, note: "navigator.hardwareConcurrency withheld" };
    return {
      value: `${cores} Logical Cores`,
      count: Math.min(cores, 64),
      note: `${cores} threads reported by the browser`,
    };
  }

  function detectDisplay() {
    try {
      const s = window.screen || {};
      const w = s.width || 0;
      const h = s.height || 0;
      const availW = s.availWidth || w;
      const availH = s.availHeight || h;
      const depth = s.colorDepth || 0;
      const ratio = window.devicePixelRatio || 1;
      if (!w || !h) return { value: "Unavailable", note: "screen API blocked" };
      return {
        value: `${w} × ${h}`,
        note: `${availW}×${availH} usable · ${depth}-bit · @${Number(ratio.toFixed(2))}x`,
      };
    } catch (error) {
      return { value: "Unavailable", note: "screen API blocked" };
    }
  }

  const formatBytes = (bytes) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / 1024 ** power;
    return `${value >= 100 || power === 0 ? Math.round(value) : value.toFixed(1)} ${units[power]}`;
  };

  const hwSet = (id, text) => {
    const node = $(id);
    if (node) node.textContent = text;
  };

  function detectStorage() {
    if (!navigator.storage || !navigator.storage.estimate) {
      hwSet("bios-hw-storage", "Not exposed");
      hwSet("bios-hw-storage-card", "Not exposed");
      hwSet("bios-hw-storage-card-detail", "navigator.storage.estimate() unavailable");
      hwSet("bios-hw-storage-foot", "Restricted");
      return;
    }
    hwSet("bios-hw-storage", "Measuring…");
    navigator.storage.estimate().then((estimate) => {
      const quota = Number(estimate && estimate.quota) || 0;
      const usage = Number(estimate && estimate.usage) || 0;
      const pct = quota > 0 ? Math.min(100, Math.round((usage / quota) * 100)) : 0;
      hwSet("bios-hw-storage", formatBytes(quota));
      hwSet("bios-hw-storage-card", formatBytes(quota));
      hwSet("bios-hw-storage-card-detail", `${formatBytes(usage)} used · ${pct}% of quota`);
      hwSet("bios-hw-storage-foot", `${formatBytes(usage)} / ${formatBytes(quota)}`);
      const bar = $("bios-hw-storage-bar");
      /* usage is usually <1% of quota, which rendered as an invisible sliver.
         Show the real value, floored to a visible minimum. */
      if (bar) bar.style.width = `${quota > 0 ? Math.max(pct, 4) : 0}%`;
    }).catch(() => {
      hwSet("bios-hw-storage", "Restricted");
      hwSet("bios-hw-storage-card", "Restricted");
      hwSet("bios-hw-storage-card-detail", "Storage quota withheld by the browser");
      hwSet("bios-hw-storage-foot", "—");
    });
  }

  function detectBattery() {
    if (!navigator.getBattery) {
      hwSet("bios-hw-power", "AC Power");
      hwSet("bios-hw-power-card", "AC Power");
      hwSet("bios-hw-power-card-detail", "Battery API unavailable — desktop or blocked");
      hwSet("bios-hw-battery", "No battery");
      hwSet("bios-hw-battery-note", "navigator.getBattery() unavailable");
      return;
    }
    navigator.getBattery().then((battery) => {
      const render = () => {
        const level = Math.round(battery.level * 100);
        const charging = battery.charging;
        const state = charging ? `Charging · ${level}%` : `On battery · ${level}%`;
        hwSet("bios-hw-power", state);
        hwSet("bios-hw-power-card", state);
        hwSet("bios-hw-power-card-detail", charging ? "AC connected · charging" : "Running on battery power");
        hwSet("bios-hw-battery", `${level}%`);
        hwSet("bios-hw-battery-note", charging ? "AC connected · charging" : "Discharging");
        const bar = $("bios-hw-battery-bar");
        if (bar) {
          bar.style.width = `${Math.max(level, 2)}%`;
          bar.style.background = level <= 15 && !charging ? "var(--fw-bad)" : charging ? "var(--fw-ok)" : "var(--fw-accent)";
        }
        const pill = $("bios-power-pill");
        if (pill) pill.classList.toggle("is-hot", level <= 15 && !charging);
      };
      render();
      ["levelchange", "chargingchange"].forEach((eventName) => {
        battery.addEventListener(eventName, render);
      });
    }).catch(() => {
      hwSet("bios-hw-power", "AC Power");
      hwSet("bios-hw-power-card", "AC Power");
      hwSet("bios-hw-power-card-detail", "Battery status withheld by the browser");
      hwSet("bios-hw-battery", "Unavailable");
    });
  }

  function detectHardware() {
    const cores = detectLogicalCores();
    hwSet("bios-hw-cores", cores.value);
    hwSet("bios-hw-cpu", cores.value);
    hwSet("bios-hw-cores-detail", cores.note);
    hwSet("bios-hw-cores-gauge", cores.count ? `${cores.count}` : "--");
    hwSet("bios-hw-cores-foot", cores.count ? `${cores.count} threads` : "Not exposed");
    const segbar = $("bios-core-segbar");
    if (segbar) {
      segbar.innerHTML = "";
      /* One tick per detected thread; beyond 32 the bar shows 32 lit plus a
         muted remainder so huge servers stay readable. */
      const total = cores.count ? Math.min(cores.count, 32) : 0;
      const lit = cores.count || 0;
      for (let i = 0; i < total; i++) {
        const seg = document.createElement("i");
        seg.className = i < lit ? "is-active" : "";
        seg.title = `Thread ${i + 1}`;
        segbar.appendChild(seg);
      }
      segbar.setAttribute("aria-label", cores.count ? `${cores.count} logical processors` : "Logical processor count unavailable");
    }
    hwSet("bios-hw-cores-pill", cores.value.replace(" Logical Cores", " cores"));

    const memory = detectSystemMemory();
    hwSet("bios-hw-memory", memory.value);
    hwSet("bios-hw-memory-detail", memory.note);
    hwSet("bios-hw-memory-side", memory.value.replace("System Memory", "RAM"));
    hwSet("bios-hw-memory-pill", memory.value.replace("System Memory", "RAM"));

    const gpu = detectGpu();
    /* Card + sidebar get a trimmed marketing-style name; the raw ANGLE/D3D
       renderer string would wrap four lines in a compact card. */
    const gpuShort = shortGpuName(gpu.renderer);
    const gpuPill = shortGpuName(gpu.renderer, 28);
    hwSet("bios-hw-gpu-card", gpuShort);
    hwSet("bios-hw-gpu-card-detail", gpu.vendor || gpu.note);
    hwSet("bios-hw-gpu-side", gpuShort);
    hwSet("bios-hw-gpu-short", gpuShort);
    hwSet("bios-hw-gpu-driver", gpu.note);
    hwSet("bios-hw-gpu-pill", gpuPill);

    const display = detectDisplay();
    hwSet("bios-hw-display-header", display.value);
    hwSet("bios-hw-display-card", display.value);
    hwSet("bios-hw-display-card-detail", display.note);
    hwSet("bios-hw-display-side", display.value);

    const platform = detectPlatformLabel();
    const hintBits = navigator.userAgentData && navigator.userAgentData.getHighEntropyValues
      ? navigator.userAgentData.getHighEntropyValues(["architecture", "bitness"])
      : Promise.reject(new Error("no high entropy values"));
    const applyPlatform = (bits) => {
      const arch = bits || platform.bits || "";
      const label = arch ? `${platform.os} ${arch}` : platform.os;
      hwSet("bios-hw-platform-header", label);
      hwSet("bios-hw-platform-card", label);
      hwSet("bios-hw-platform-card-detail", `${platform.source} · Web UEFI`);
      /* Footer credits: real, ordered by usefulness, built from the values
         already detected above rather than a second parse of the renderer. */
      const parts = [
        cores.count ? `${cores.count} logical cores` : null,
        memory.tier ? (memory.tier >= 8 ? "8 GB+ RAM" : `${memory.tier} GB RAM`) : null,
        /Unavailable|Masked/.test(gpu.renderer) ? null : (gpuShort || null),
        display.value,
      ].filter(Boolean);
      hwSet("bios-hw-footer", `POST COMPLETE · ${parts.join(" · ")}`);
      hwSet("bios-hw-status-sub", "Hardware detected via browser APIs");
    };
    hintBits.then((values) => {
      const bits = values && (values.architecture || values.bitness)
        ? [values.architecture, values.bitness ? `${values.bitness}-bit` : ""].filter(Boolean).join(" / ")
        : "";
      applyPlatform(bits);
    }).catch(() => applyPlatform(""));

    applyUsageMonitors();

    detectStorage();
    detectBattery();
  }
  /* Real measurements for the Hardware Monitor, replacing the old cosmetic
     drift: page jank from rAF frame times and the JS heap when the browser
     exposes performance.memory. Unsupported readings stay explicitly "--". */
  function applyUsageMonitors() {
    const cpuItem = document.querySelector('[data-usage="cpu"]');
    const memItem = document.querySelector('[data-usage="memory"]');
    if (cpuItem) {
      let last = performance.now();
      let smooth = 0;
      const target = (ms) => Math.min(100, Math.max(0, Math.round(((ms - 16.7) / 33.3) * 100)));
      const frame = (now) => {
        const delta = now - last;
        last = now;
        smooth = smooth * 0.9 + target(delta) * 0.1;
        const value = Math.round(smooth);
        const val = cpuItem.querySelector('[data-usage-value]');
        const bar = cpuItem.querySelector('[data-usage-bar]');
        if (val) val.textContent = `${value}%`;
        if (bar) {
          bar.style.width = `${Math.max(value, 2)}%`;
          bar.style.background = value > 60 ? "var(--fw-bad)" : value > 30 ? "var(--fw-warn)" : "var(--fw-accent)";
        }
        const note = cpuItem.querySelector('[data-usage-note]');
        if (note) note.textContent = `Frame time ~${delta.toFixed(1)} ms · 60 fps budget 16.7 ms`;
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
    if (memItem) {
      const memory = performance.memory;
      if (!memory || !Number.isFinite(memory.usedJSHeapSize) || !Number.isFinite(memory.jsHeapSizeLimit)) {
        const val = memItem.querySelector('[data-usage-value]');
        const bar = memItem.querySelector('[data-usage-bar]');
        const note = memItem.querySelector('[data-usage-note]');
        if (val) val.textContent = "N/A";
        if (bar) bar.style.width = "0%";
        if (note) note.textContent = "Not exposed by this browser";
      } else {
        const update = () => {
          const pct = Math.min(100, Math.round((memory.usedJSHeapSize / memory.jsHeapSizeLimit) * 100));
          const val = memItem.querySelector('[data-usage-value]');
          const bar = memItem.querySelector('[data-usage-bar]');
          const note = memItem.querySelector('[data-usage-note]');
          if (val) val.textContent = `${pct}%`;
          if (bar) bar.style.width = `${Math.max(pct, 2)}%`;
          if (note) note.textContent = `${formatBytes(memory.usedJSHeapSize)} of ${formatBytes(memory.jsHeapSizeLimit)}`;
        };
        update();
        setInterval(() => { if (!bios.classList.contains("hidden")) update(); }, 4000);
      }
    }
  }

  /* "ANGLE (Intel, Intel(R) UHD Graphics (0x0000A7A8) Direct3D11 vs_5_0 …)"
     is accurate but unreadable in a card; keep vendor + product words. */
  function shortGpuName(renderer, maxLength = 40) {
    if (!renderer || renderer === "Unavailable" || renderer === "Masked by browser privacy") return renderer;
    const inner = /^ANGLE\s*\((.*)\)$/i.exec(renderer);
    let name = inner ? inner[1] : renderer;
    name = name
      .replace(/Direct3D\d+.*$/i, "")
      .replace(/OpenGL.*$/i, "")
      .replace(/vs_\d+_\d+.*$/i, "")
      .replace(/\(0x[0-9a-f]+\)/gi, "")
      .replace(/\s*,\s*$/, "")
      .replace(/\s+/g, " ")
      .trim();
    /* Drop the duplicated vendor prefix ("Intel, Intel(R) UHD Graphics"). */
    const parts = name.split(/\s*,\s*/);
    if (parts.length > 1 && /intel/i.test(parts[0]) && /intel/i.test(parts[1])) name = parts.slice(1).join(", ");
    const clean = name.replace(/^(Intel|NVIDIA|AMD|Apple|Qualcomm|ARM)\s+/i, "").trim() || name;
    return clean.length > maxLength ? `${clean.slice(0, maxLength - 1)}…` : clean;
  }
  /* Compact label for the footer: first meaningful GPU words. */
  function shortLabel(renderer) {
    const cleaned = renderer
      .replace(/ANGLE \(/g, "")
      .replace(/Direct3D\d+.*?\)/gi, "")
      .replace(/\(0x[0-9a-f]+\)/gi, "")
      .replace(/vs_\d+_\d+.*$/i, "")
      .replace(/,.*$/, "")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned.length > 26 ? `${cleaned.slice(0, 24)}…` : cleaned || renderer;
  }
  detectHardware();

  /* Cosmetic firmware telemetry: gently drifts the sidebar gauges and the
     hardware-monitor bars while the BIOS is on screen. It only writes numbers
     into [data-gauge] / [data-usage] blocks, never touching any control the
     settings code reads, so all real bindings stay untouched. */
  const biosTelemetry = { cpu: 18, ram: 42, temp: 42, vcore: 1.248, fan: 1180, rpm: 0 };
  function driftBiosTelemetry() {
    if (!bios || bios.classList.contains("hidden")) return;
    const jitter = (amount) => (Math.random() - 0.5) * amount;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    biosTelemetry.cpu = clamp(biosTelemetry.cpu + jitter(4), 9, 34);
    biosTelemetry.ram = clamp(biosTelemetry.ram + jitter(1.6), 38, 47);
    biosTelemetry.temp = clamp(biosTelemetry.temp + jitter(1.2), 38, 53);
    biosTelemetry.vcore = clamp(biosTelemetry.vcore + jitter(0.008), 1.212, 1.284);
    biosTelemetry.fan = Math.round(clamp(biosTelemetry.fan + jitter(46), 1040, 1320));
    biosTelemetry.rpm = (biosTelemetry.rpm + 22) % 360;
    const cpuPct = Math.round(biosTelemetry.cpu);
    const ramPct = Math.round(biosTelemetry.ram);
    document.querySelectorAll('[data-gauge="cpu"]').forEach((block) => {
      const meter = block.querySelector(".bios-gauge-bar i");
      if (meter) meter.style.width = `${cpuPct}%`;
    });
    document.querySelectorAll('[data-gauge="ram"]').forEach((block) => {
      const meter = block.querySelector(".bios-gauge-bar i");
      if (meter) meter.style.width = `${ramPct}%`;
    });
  }
  setInterval(driftBiosTelemetry, 2000);

  function tickBiosHeaderDate() {
    const readout = $("bios-date-readout");
    if (!readout) return;
    readout.textContent = new Date().toLocaleDateString([], { year: "numeric", month: "short", day: "2-digit" }).toUpperCase();
  }
  tickBiosHeaderDate();
  setInterval(tickBiosHeaderDate, 60000);

  /* ============================================================
   CLOCK
   ============================================================ */
  function tick() {
    const d = new Date();
    const time = d.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    $("tb-time").textContent = time;
    $("tb-date").textContent = d.toLocaleDateString();
  }
  tick();
  setInterval(tick, 1000);

  /* ============================================================
   POPUPS (start / quick / power / calendar / notifications)
   ============================================================ */
  const popups = {
    start: $("start-menu"),
    quick: $("quick-panel"),
    power: $("power-menu"),
    calendar: $("calendar-panel"),
    notif: $("notif-panel"),
  };
  /* Any null entry would throw on .classList, so drop missing panels. */
  Object.keys(popups).forEach((k) => {
    if (!popups[k]) delete popups[k];
  });
  function togglePopup(name) {
    const target = popups[name];
    if (!target) return;
    /* The power flyout is a `.power-menu` driven by `.show`, while every
       other flyout is a `.popup` driven by `.open`. Track both so one
       toggle path can serve them all. */
    const wasOpen =
      target.classList.contains("open") || target.classList.contains("show");
    /* The power flyout lives INSIDE the Start menu footer, so closing the
       Start menu would hide its own popup. Keep the Start menu open while
       the power menu is shown, exactly like Windows 11. */
    const keepStart = name === "power";
    Object.entries(popups).forEach(([key, p]) => {
      if (keepStart && key === "start") return;
      p.classList.remove("open");
      p.classList.remove("show");
    });
    if (!wasOpen) {
      if (keepStart) {
        const start = popups.start;
        if (start) {
          start.classList.remove("hidden");
          start.classList.add("open", "show");
        }
      }
      target.classList.remove("hidden");
      /* The Recommended list may have changed since it was last shown. */
      if (name === "start" && typeof renderRecommended === "function") renderRecommended();
      requestAnimationFrame(() => {
        target.classList.add("open", "show");
        syncPowerAria();
      });
    } else {
      target.classList.add("hidden");
      syncPowerAria();
    }
  }
  function closePopups() {
    Object.values(popups).forEach((p) => {
      p.classList.remove("open");
      p.classList.remove("show");
      p.classList.add("hidden");
    });
    syncPowerAria();
  }
  /* Reflect the power flyout's open state on its trigger for a11y. */
  function syncPowerAria() {
    const btn = $("power-btn");
    const menu = $("power-menu");
    if (!btn || !menu) return;
    const open = menu.classList.contains("show") && !menu.classList.contains("hidden");
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  $("start-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    togglePopup("start");
  });
  $("quick-settings").addEventListener("click", (e) => {
    e.stopPropagation();
    togglePopup("quick");
  });
  $("power-btn").addEventListener("click", (e) => {
    /* Stop the same click from bubbling to the document-level
       click-outside listener, which would otherwise close the flyout
       on the very frame it opened. */
    e.stopPropagation();
    e.preventDefault();
    togglePopup("power");
  });
  document.addEventListener("click", (e) => {
    /* Clicks inside ANY flyout — the `.popup` panels or the
       `.power-menu` — must not dismiss it. */
    if (e.target.closest(".popup") || e.target.closest(".power-menu")) return;
    closePopups();
  });

  /* Start menu pinned grid — app launchers live here instead of cluttering
     the desktop grid. */
  const PINNED = [
    "gemini", "code", "notepad", "paint", "stickynotes", "snipping",
    "regedit", "minecraft", "minesweeper", "chess",
    "explorer", "chrome", "terminal", "settings", "controlpanel",
    "store", "edge", "mail", "calc", "photos", "music", "camera",
  ];
  PINNED.forEach((id) => {
    const a = APPS[id];
    const el = document.createElement("div");
    el.className = "sm-app";
    el.dataset.app = id;
    el.innerHTML = `<div class="sm-app-icon">${a.icon}</div><span>${a.title}</span>`;
    el.addEventListener("click", () => {
      closePopups();
      launchApp(id);
    });
    el.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openJumpList(event.clientX, event.clientY, id, el);
    });
    $("sm-pinned").appendChild(el);
  });

  /* ============================================================
   RECOMMENDED — recently opened / created / edited files
   ------------------------------------------------------------
   Any file Notepad or Explorer touches is recorded here (path +
   timestamp), persisted in localStorage, and rendered as a
   clickable shortcut under Start › Recommended. Opening one from
   the menu re-opens it in the right app and bumps it to the top.
   ============================================================ */
  const RECENT_FILES_KEY = "win11web.recentFiles";
  const RECENT_MAX = 6;

  function readRecentFiles() {
    try {
      const raw = JSON.parse(localStorage.getItem(RECENT_FILES_KEY) || "[]");
      if (Array.isArray(raw)) {
        return raw.filter((r) => r && Array.isArray(r.path) && r.path.length);
      }
    } catch {
      /* ignore malformed history */
    }
    return [];
  }

  /* Record a file as recently used. `path` is a fileSystem path array. */
  function recordRecentFile(path, action) {
    if (!Array.isArray(path) || !path.length) return;
    const key = path.join("\\").toLowerCase();
    const list = readRecentFiles().filter((r) => r.path.join("\\").toLowerCase() !== key);
    list.unshift({ path: [...path], name: path[path.length - 1], at: Date.now(), action: action || "opened" });
    try {
      localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
    } catch (error) {
      console.warn("Could not persist recent files.", error);
    }
    renderRecommended();
  }

  function relativeTime(ts) {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return mins + "m ago";
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + "h ago";
    const days = Math.floor(hours / 24);
    if (days === 1) return "Yesterday";
    if (days < 7) return days + "d ago";
    return new Date(ts).toLocaleDateString();
  }

  function renderRecommended() {
    const host = $("sm-recommended");
    if (!host) return;
    const files = readRecentFiles();
    host.innerHTML = "";
    if (!files.length) {
      host.innerHTML = `<div class="sm-recent-empty">Files you open or edit will show up here.</div>`;
      return;
    }
    files.forEach((f) => {
      const icon = iconForFile(f.name).glyph;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "sm-recent";
      el.innerHTML = `<span class="sm-recent-icon">${icon}</span><span><div class="sm-recent-name">${escapeHtml(f.name)}</div><div class="sm-recent-meta">${relativeTime(f.at)}</div></span>`;
      el.addEventListener("click", () => {
        const node = fileSystem.getNode(f.path);
        closePopups();
        if (node && node.kind === "file") {
          recordRecentFile(f.path, "opened");
          openFileNode(f.path, node);
        } else {
          notify(`“${f.name}” is no longer available.`);
          /* Drop the stale entry so the menu stays accurate. */
          const list = readRecentFiles().filter((r) => r.path.join("\\") !== f.path.join("\\"));
          try {
            localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(list));
          } catch {}
          renderRecommended();
        }
      });
      host.appendChild(el);
    });
  }
  /* The first paint is deferred until the virtual file system exists (see
     below), because rendering a stored entry needs iconForFile(). */

  /* Start search — filters the pinned grid in real time and reports when
     nothing matches, instead of silently showing an empty grid. */
  $("sm-search-input").addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase().trim();
    document.querySelectorAll(".sm-app").forEach((el) => {
      el.style.display = !q || el.textContent.toLowerCase().includes(q) ? "" : "none";
    });
    const anyVisible = [...document.querySelectorAll(".sm-app")].some(
      (el) => el.style.display !== "none",
    );
    let empty = $("sm-empty");
    if (!anyVisible && q) {
      if (!empty) {
        empty = document.createElement("div");
        empty.id = "sm-empty";
        empty.className = "sm-empty";
        $("sm-pinned").after(empty);
      }
      empty.textContent = `No apps match “${e.target.value}”`;
      empty.style.display = "";
    } else if (empty) {
      empty.style.display = "none";
    }
  });

  /* Task view: minimize/restore everything */
  let taskviewOn = false;
  $("tb-taskview").addEventListener("click", () => {
    if (!taskviewOn && document.querySelector(".window")) playUISound("window");
    taskviewOn = !taskviewOn;
    document
      .querySelectorAll(".window")
      .forEach((w) => w.classList.toggle("minimized", taskviewOn));
  });
  /* Search button opens start menu focused */
  $("tb-search").addEventListener("click", () => {
    togglePopup("start");
    setTimeout(() => $("sm-search-input").focus(), 120);
  });
  /* Notification bell opens the notification centre, as in Windows 11. */
  $("notif-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    renderNotifications();
    togglePopup("notif");
  });
  /* Show desktop strip minimizes / restores everything */
  let showDesktopOn = false;
  $("show-desktop").addEventListener("click", () => {
    if (!showDesktopOn && document.querySelector(".window")) playUISound("window");
    showDesktopOn = !showDesktopOn;
    document
      .querySelectorAll(".window")
      .forEach((w) => w.classList.toggle("minimized", showDesktopOn));
  });
  /* Widgets + hidden-icons tray buttons (visual no-ops for now) */
  $("tb-widgets").addEventListener("click", (e) => e.stopPropagation());
  $("tray-hidden").addEventListener("click", (e) => e.stopPropagation());

  /* ============================================================
   QUICK SETTINGS — real toggles, working sliders
   ============================================================ */
  const qsState = {
    wifi: true,
    bluetooth: false,
    airplane: false,
    saver: false,
    night: false,
    access: false,
    /* Mirrors the system theme. `true` means Dark mode is on. */
    theme: currentTheme === THEMES.DARK,
    brightness: 80,
    volume: 60,
  };

  const syncQsButtons = () => {
    qsState.theme = currentTheme === THEMES.DARK;
    document.querySelectorAll(".qs-btn[data-toggle]").forEach((b) => {
      b.classList.toggle("active", !!qsState[b.dataset.toggle]);
    });
  };

  /* Toggles that visibly change the shell. */
  function applyQsSideEffects(key) {
    if (key === "airplane" || key === "wifi") {
      /* Airplane mode forces the radios off; enabling Wi-Fi leaves it. */
      if (qsState.airplane) {
        qsState.wifi = false;
        qsState.bluetooth = false;
      } else if (key === "wifi" && qsState.wifi) {
        qsState.airplane = false;
      }
      syncQsButtons();
    }
    if (key === "theme") {
      /* The theme engine owns persistence + the html attribute; this just
         keeps the local mirror in step. */
      if ((currentTheme === THEMES.DARK) !== qsState.theme) {
        applyTheme(qsState.theme ? THEMES.DARK : THEMES.LIGHT);
      }
    }
    if (key === "night") desktop.classList.toggle("night-light", qsState.night);
    if (key === "saver") {
      refreshBatteryFooter();
    }
  }

  /* Quick Settings footer — real battery level from the Web Battery API,
     not a hard-coded 92%. */
  function refreshBatteryFooter() {
    const el = $("qs-battery");
    if (!el) return;
    const info = batteryInfo();
    const body = info.supported
      ? `Battery ${info.level}%`
      : "Battery status unavailable";
    el.textContent = `windows 11 WebV · ${qsState.saver ? "Battery saver on · " : ""}${body}`;
  }

  document.querySelectorAll(".qs-btn[data-toggle]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = btn.dataset.toggle;
      /* The Dark mode tile is driven by the theme engine (its own handler),
         so the generic state flip must not double-toggle it. */
      if (key === "theme") return;
      qsState[key] = !qsState[key];
      btn.classList.toggle("active", qsState[key]);
      applyQsSideEffects(key);
    });
  });
  syncQsButtons();

  /* Keep the tile in sync whenever the theme changes from anywhere
     (Settings, another tab, or the OS preference). */
  onThemeChange(() => syncQsButtons());

  const qsBrightness = $("qs-brightness");
  if (qsBrightness) {
    qsBrightness.addEventListener("input", () => {
      qsState.brightness = Number(qsBrightness.value);
      const lbl = $("qs-brightness-val");
      if (lbl) lbl.textContent = qsState.brightness + "%";
      /* Actually dim the desktop, so the slider is not decorative. */
      desktop.style.filter =
        qsState.brightness >= 100
          ? ""
          : `brightness(${(0.45 + (qsState.brightness / 100) * 0.55).toFixed(3)})`;
    });
  }
  const qsVolume = $("qs-volume");
  if (qsVolume) {
    qsVolume.addEventListener("input", () => {
      qsState.volume = Number(qsVolume.value);
      const lbl = $("qs-volume-val");
      if (lbl) lbl.textContent = qsState.volume + "%";
      if (masterGainNode && audioContext) {
        masterGainNode.gain.setTargetAtTime(qsState.volume / 100, audioContext.currentTime, 0.025);
      }
    });
  }

  /* Persist across tabs/windows: another tab changing the theme updates us. */
  addEventListener("storage", (e) => {
    if (e.key !== THEME_KEY) return;
    if (e.newValue === THEMES.LIGHT || e.newValue === THEMES.DARK) {
      applyTheme(e.newValue, false);
    }
  });

  /* Keep the tray's quick-settings button opening the panel. */
  $("quick-settings").addEventListener("click", (e) => {
    e.stopPropagation();
    togglePopup("quick");
  });

  /* ============================================================
   CALENDAR FLYOUT — a real month grid for the current date
   ============================================================ */
  const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  let calCursor = new Date();

  function renderCalendar() {
    const y = calCursor.getFullYear();
    const m = calCursor.getMonth();
    const title = $("cal-title");
    if (title) title.textContent = `${MONTHS[m]} ${y}`;

    const startDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const prevMonthDays = new Date(y, m, 0).getDate();
    const today = new Date();

    const cells = [];
    for (let i = startDow - 1; i >= 0; i--) {
      cells.push({ d: prevMonthDays - i, other: true });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        d,
        other: false,
        today:
          d === today.getDate() &&
          m === today.getMonth() &&
          y === today.getFullYear(),
      });
    }
    let trail = 1;
    while (cells.length % 7 !== 0) {
      cells.push({ d: trail++, other: true });
    }

    const grid = $("cal-grid");
    if (grid) {
      grid.innerHTML = cells
        .map(
          (c) =>
            `<div class="cal-day${c.other ? " other" : ""}${c.today ? " today" : ""}">${c.d}</div>`,
        )
        .join("");
    }
    const todayEl = $("cal-today");
    if (todayEl) {
      todayEl.textContent = today.toLocaleDateString([], {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      });
    }
  }

  const calPrev = $("cal-prev");
  const calNext = $("cal-next");
  if (calPrev) {
    calPrev.addEventListener("click", (e) => {
      e.stopPropagation();
      calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() - 1, 1);
      renderCalendar();
    });
  }
  if (calNext) {
    calNext.addEventListener("click", (e) => {
      e.stopPropagation();
      calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 1);
      renderCalendar();
    });
  }

  /* Clicking the taskbar clock opens the calendar flyout. */
  const trayClockEl = $("tray-clock");
  if (trayClockEl) {
    trayClockEl.addEventListener("click", (e) => {
      e.stopPropagation();
      renderCalendar();
      togglePopup("calendar");
    });
  }
  renderCalendar();

  /* ============================================================
   NOTIFICATION CENTRE — fed by real shell events
   ============================================================ */
  const notifLog = [];
  function renderNotifications() {
    const list = $("np-list");
    if (!list) return;
    if (!notifLog.length) {
      list.classList.add("np-empty");
      list.textContent = "No new notifications";
      return;
    }
    list.classList.remove("np-empty");
    list.innerHTML = notifLog
      .slice(0, 12)
      .map(
        (n) => `<div class="np-item">
          <div class="np-item-title">${n.title}</div>
          <div class="np-item-body">${n.body}</div>
          <div class="np-item-time">${n.at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
        </div>`,
      )
      .join("");
  }
  function pushNotification(title, body) {
    notifLog.unshift({ title, body, at: new Date() });
    renderNotifications();
  }
  window.pushNotification = pushNotification;

  /* Power actions */
  const powerMenuIconPaths = {
    lock: ["M7 10V7a5 5 0 0 1 10 0v3", "M5 10h14v11H5z"],
    sleep: ["M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5Z"],
    restart: ["M3 11a9 9 0 1 1 2.64 6.36", "M3 4v7h7"],
    power: ["M12 2.5v9", "M6.34 5.66a9 9 0 1 0 11.32 0"],
  };
  document.querySelectorAll("[data-power-icon]").forEach((container) => {
    const paths = powerMenuIconPaths[container.dataset.powerIcon];
    if (!paths) {
      console.warn("Unknown power-menu icon:", container.dataset.powerIcon);
      return;
    }
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("focusable", "false");
    paths.forEach((pathData) => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", pathData);
      svg.append(path);
    });
    container.replaceChildren(svg);
  });

  document.querySelectorAll(".pm-item").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      closePopups();
      const a = b.dataset.action;
      if (a === "lock") {
        lockSystem();
      } else if (a === "restart" || a === "shutdown") {
        runPowerAction(a);
      } else if (a === "sleep") {
        runPowerAction("sleep");
      }
    }),
  );


  /* Taskbar pinned app buttons */
  document
    .querySelectorAll(".app-launch")
    .forEach((b) =>
      b.addEventListener("click", () => launchApp(b.dataset.app)),
    );

  /* Magnify taskbar icons like a dock, using the nearest icon and its
     immediate neighbors as the pointer moves across the centered group. */
  const taskbarIcons = document.querySelector(".tb-center");
  if (taskbarIcons) {
    const resetTaskbarMagnification = () => {
      taskbarIcons.querySelectorAll(".tb-btn").forEach((button) => {
        button.style.transform = "";
        button.style.zIndex = "";
      });
    };

    taskbarIcons.addEventListener("mousemove", (event) => {
      const buttons = [...taskbarIcons.querySelectorAll(".tb-btn")];
      if (!buttons.length) return;

      const distances = buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        const dx = event.clientX - (rect.left + rect.width / 2);
        const dy = event.clientY - (rect.top + rect.height / 2);
        return Math.hypot(dx, dy);
      });
      const hoveredIndex = distances.indexOf(Math.min(...distances));

      buttons.forEach((button, index) => {
        const neighborDistance = Math.abs(index - hoveredIndex);
        if (neighborDistance === 0) {
          button.style.transform = "translateY(-10px) scale(1.4)";
          button.style.zIndex = "2";
        } else if (neighborDistance === 1) {
          button.style.transform = "translateY(-4px) scale(1.15)";
          button.style.zIndex = "1";
        } else {
          button.style.transform = "translateY(0) scale(1)";
          button.style.zIndex = "";
        }
      });
    });
    taskbarIcons.addEventListener("mouseleave", resetTaskbarMagnification);
  }

  const jumpList = $("jump-list");
  const TASKBAR_PINS_KEY = "win11web.taskbarPins";
  /* Taskbar dock keeps one core launcher per app alongside Settings,
     Command Prompt and Google (Chrome). Apps moved off the desktop — and
     the games/utilities that used to be force-pinned here — live in Start ›
     Pinned instead, so the dock stays free of duplicate clutter. */
  const CORE_TASKBAR_PINS = [
    "explorer", "chrome", "terminal", "settings", "taskmanager",
  ];
  const TASKBAR_PINS_VERSION = 2;
  let pinnedTaskbarApps = [...CORE_TASKBAR_PINS];
  try {
    const savedRaw = localStorage.getItem(TASKBAR_PINS_KEY);
    const savedPins = JSON.parse(savedRaw || "null");
    /* v1 lists carried every legacy auto-pill (chess, code, devicemanager,
       …). Only honour a v2 list so the curated taskbar actually applies. */
    if (savedRaw) {
      const savedVersion = JSON.parse(savedRaw)?.v;
      if (savedVersion === TASKBAR_PINS_VERSION && Array.isArray(savedPins?.apps)) {
        pinnedTaskbarApps = [
          ...new Set(savedPins.apps.filter((id) => typeof id === "string" && APPS[id])),
        ];
      }
    }
  } catch (error) {
    console.warn("Could not read pinned taskbar apps:", error);
  }
  /* The three quick-access launchers (Settings, Command Prompt, Google) are
     always part of the dock; append them if a saved list predates them. */
  ["settings", "terminal", "chrome"].forEach((id) => {
    if (!pinnedTaskbarApps.includes(id)) pinnedTaskbarApps = [...pinnedTaskbarApps, id];
  });

  function saveTaskbarPins() {
    try {
      localStorage.setItem(
        TASKBAR_PINS_KEY,
        JSON.stringify({ v: TASKBAR_PINS_VERSION, apps: pinnedTaskbarApps }),
      );
    } catch (error) {
      console.warn("Could not save pinned taskbar apps:", error);
    }
  }

  function syncTaskbarPins() {
    if (!taskbarIcons) return;
    taskbarIcons.querySelectorAll(".app-launch").forEach((button) => {
      if (!pinnedTaskbarApps.includes(button.dataset.app)) button.remove();
    });
    pinnedTaskbarApps.forEach((id) => {
      if (taskbarIcons.querySelector(`.app-launch[data-app="${id}"]`)) return;
      const app = APPS[id];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tb-btn app-launch";
      button.dataset.app = id;
      button.title = app.title;
      button.innerHTML = app.icon;
      button.addEventListener("click", () => launchApp(id));
      taskbarIcons.insertBefore(button, $("tb-taskview").nextSibling);
    });
    const orderedButtons = pinnedTaskbarApps
      .map((id) => taskbarIcons.querySelector(`.app-launch[data-app="${id}"]`))
      .filter(Boolean);
    orderedButtons.forEach((button) => taskbarIcons.appendChild(button));
  }
  syncTaskbarPins();
  try {
    saveTaskbarPins();
  } catch (error) {
    console.warn("Could not check saved taskbar pins:", error);
  }

  function hideJumpList() {
    jumpList.classList.add("hidden");
    jumpList.setAttribute("aria-hidden", "true");
    jumpList.innerHTML = "";
  }

  function openJumpList(x, y, appId, trigger) {
    if (!jumpList) return;
    const app = APPS[appId];
    const isPinned = pinnedTaskbarApps.includes(appId);
    const openWindow = appId && document.querySelector(`.window[data-app="${appId}"]`);
    jumpList.innerHTML = `
      <button type="button" class="jump-list-item" data-jump-action="launch">Launch app</button>
      ${app ? `<button type="button" class="jump-list-item" data-jump-action="pin">${isPinned ? "Unpin from Taskbar" : "Pin to Taskbar"}</button>` : ""}
      <button type="button" class="jump-list-item${openWindow ? "" : " disabled"}" data-jump-action="close" ${openWindow ? "" : "disabled"}>Close window</button>`;
    jumpList.dataset.app = appId || "";
    jumpList._trigger = trigger;
    jumpList.classList.remove("hidden");
    jumpList.setAttribute("aria-hidden", "false");
    jumpList.style.left = `${Math.min(x, innerWidth - jumpList.offsetWidth - 8)}px`;
    jumpList.style.top = `${Math.max(8, Math.min(y, innerHeight - jumpList.offsetHeight - 56))}px`;
  }

  if (taskbarIcons) {
    taskbarIcons.addEventListener("contextmenu", (event) => {
      const button = event.target.closest(".tb-btn");
      if (!button) return;
      event.preventDefault();
      const appId = button.dataset.app || button.id.replace(/^tb-/, "");
      openJumpList(event.clientX, event.clientY, appId, button);
    });
  }
  jumpList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-jump-action]");
    if (!button) return;
    const appId = jumpList.dataset.app;
    const trigger = jumpList._trigger;
    if (button.dataset.jumpAction === "launch") {
      if (APPS[appId]) launchApp(appId);
      else if (trigger) trigger.click();
    } else if (button.dataset.jumpAction === "pin") {
      if (pinnedTaskbarApps.includes(appId)) {
        pinnedTaskbarApps = pinnedTaskbarApps.filter((id) => id !== appId);
      } else {
        pinnedTaskbarApps.push(appId);
      }
      saveTaskbarPins();
      syncTaskbarPins();
    } else if (button.dataset.jumpAction === "close") {
      const win = document.querySelector(`.window[data-app="${appId}"]`);
      if (win) win.querySelector(".close").click();
    }
    hideJumpList();
  });
  document.addEventListener("mousedown", (event) => {
    if (!jumpList.classList.contains("hidden") && !event.target.closest("#jump-list")) {
      hideJumpList();
    }
  });
  addEventListener("resize", hideJumpList);
  addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideJumpList();
  });

  /* ============================================================
   WINDOW MANAGER
   ============================================================ */
  let zTop = 100;
  const running = new Set();

  /* Open File Explorer focused on a specific folder. `highlight` is the
     item to preselect once the folder renders. */
  function openExplorerAt(path, highlight) {
    launchApp("explorer");
    const win = document.querySelector('.window[data-app="explorer"]');
    if (!win) return;
    const body = win.querySelector(".app-explorer");
    if (body && body._fsRender) body._fsRender(path);
    if (highlight && body) {
      requestAnimationFrame(() => {
        const el = [...body.querySelectorAll(".exp-item")].find(
          (i) => i.dataset.name === highlight,
        );
        if (el) {
          body
            .querySelectorAll(".exp-item")
            .forEach((i) => i.classList.remove("selected"));
          el.classList.add("selected");
        }
      });
    }
  }
  window.openExplorerAt = openExplorerAt;

  /* Subtle full-screen "refresh" pulse, like Explorer's F5. */
  function flashRefresh(el) {
    const target = el || desktop;
    target.classList.remove("refreshing");
    /* force reflow so the animation restarts on repeat clicks */
    void target.offsetWidth;
    target.classList.add("refreshing");
    setTimeout(() => target.classList.remove("refreshing"), 340);
  }

  /* Legacy helper kept for any caller that still passes a folder path. */
  function previewFolderPath(path) {
    openExplorerAt(path);
  }

  /* Open Settings directly on a given page (used by the Control Panel's
     "Change the theme" link, which Windows 11 redirects into Settings).
     The Settings app reads data-start-page when it boots, so it can be
     opened fresh OR refocused while already running. */
  function openSettingsPage(pageId) {
    launchApp("settings");
    const win = document.querySelector('.window[data-app="settings"]');
    if (!win) return;
    win.dataset.startPage = pageId;
    /* The nav button click is the same code path the sidebar uses, so the
       page renders identically whichever way it was reached. */
    const nav = win.querySelector(`.settings-nav-item[data-settings-page="${pageId}"]`);
    if (nav) {
      nav.click();
    } else if (pageId === "display") {
      const displayCard = win.querySelector('[data-settings-card="Display"]');
      if (displayCard) displayCard.click();
    }
  }
  window.openSettingsPage = openSettingsPage;

  function launchApp(id) {
    playUISound("launch");
    // focus existing
    const existing = document.querySelector(`.window[data-app="${id}"]`);    if (existing) {
      // In Windows 11, clicking a taskbar icon for a minimized app
      // restores it rather than just focusing a hidden window.
      restore(existing);
      focusWin(existing);
      /* Launching an app with no file argument must start a fresh, editable
         document. Without this, a window previously showing a read-only file
         (e.g. About_Developer.txt) would stay locked forever. */
      if (typeof existing._resetForFreshLaunch === "function") existing._resetForFreshLaunch();
      return;
    }

    const a = APPS[id];
    const win = document.createElement("div");
    win.className = "window" + (a.dark ? " dark" : "");
    win.dataset.app = id;
    const dw = Math.min(a.w, innerWidth - 60),
      dh = Math.min(a.h, innerHeight - 140);
    win.style.width = dw + "px";
    win.style.height = dh + "px";
    win.style.left =
      Math.max(10, (innerWidth - dw) / 2 + (running.size * 28 - 60)) + "px";
    win.style.top =
      Math.max(10, (innerHeight - dh) / 2.4 + (running.size * 22 - 50)) + "px";
    win.innerHTML = `
    <div class="win-titlebar">
      <div class="win-title app-icon-${id}">${a.icon} ${a.titleBar || a.title}</div>
      <div class="win-controls">
        ${a.fullscreenBtn ? `<button class="full" title="Toggle Fullscreen"><svg viewBox="0 0 10 10"><path d="M1 3.5V1h2.5M9 3.5V1H6.5M1 6.5V9h2.5M9 6.5V9H6.5" fill="none" stroke="currentColor" stroke-width="1.1"/></svg></button>` : ""}
        <button class="min" title="Minimize"><svg viewBox="0 0 10 10"><path d="M1 5h8" stroke="currentColor"/></svg></button>
        <button class="max" title="Maximize"><svg viewBox="0 0 10 10"><rect x="1.5" y="1.5" width="7" height="7" fill="none" stroke="currentColor"/></svg></button>
        <button class="close" title="Close"><svg viewBox="0 0 10 10"><path d="M1 1l8 8M9 1l-8 8" stroke="currentColor"/></svg></button>
      </div>
    </div>
    <div class="win-body">${a.content()}</div>
    <div class="win-resize"></div>`;
    windowsLayer.appendChild(win);

    running.add(id);
    updateTaskRunState();
    makeDraggable(win, win.querySelector(".win-titlebar"));
    makeResizable(win, win.querySelector(".win-resize"));
    attachSnapHover(win);
    focusWin(win);

    win.querySelector(".close").addEventListener("click", () => {
      if (win.classList.contains("closing")) return;
      playUISound("window");
      if (typeof win._cleanup === "function") win._cleanup();
      win.classList.add("closing");
      // 200ms matches `.window.closing { transition: all 0.2s ... }`.
      setTimeout(() => {
        win.remove();
        running.delete(id);
        updateTaskRunState();
      }, 200);
    });
    win.querySelector(".min").addEventListener("click", () => {
      playUISound("window");
      win.classList.remove("maximized");
      win.style.animation = "none";
      win.classList.add("minimized");
      updateTaskRunState();
    });
    win.querySelector(".max").addEventListener("click", () => toggleMax(win));
    if (a.fullscreenBtn) {
      win
        .querySelector(".win-controls .full")
        .addEventListener("click", () => toggleFullscreen(win));
    }
    win.addEventListener("mousedown", () => focusWin(win));
    win
      .querySelector(".win-titlebar")
      .addEventListener("dblclick", () => toggleMax(win));
    initAppBody(win, id);
    /* Announce readiness so optional integrations (co-op sync) can attach
       listeners to the freshly built app DOM. */
    windowsLayer.dispatchEvent(
      new CustomEvent("coop:appready", { detail: { win, id }, bubbles: true }),
    );
  }
  /* Exposed so integrations (collaboration sync, scripts, tests) can open an
     app the same way the Start menu and taskbar do. */
  window.shellLaunchApp = launchApp;
  window.launchApp = launchApp;

  /* ============================================================
     WINDOW MANAGEMENT BRIDGE
     Small, uniform helpers used by the OS-action executor (Gemini)
     and the Task Manager so “close”, “minimize” and “end task” all
     follow the exact same code path the title bar buttons use.
     ============================================================ */
  function closeApp(appId) {
    const win = document.querySelector(`.window[data-app="${CSS.escape(appId)}"]`);
    if (!win || win.classList.contains("closing")) return false;
    playUISound("window");
    if (typeof win._cleanup === "function") win._cleanup();
    win.classList.add("closing");
    setTimeout(() => {
      win.remove();
      running.delete(appId);
      updateTaskRunState();
    }, 200);
    return true;
  }
  function minimizeApp(appId) {
    const win = document.querySelector(`.window[data-app="${CSS.escape(appId)}"]`);
    if (!win) return false;
    win.classList.remove("maximized");
    win.style.animation = "none";
    win.classList.add("minimized");
    updateTaskRunState();
    return true;
  }
  window.shellCloseApp = closeApp;
  window.shellMinimizeApp = minimizeApp;
  function restore(win) {
    win.classList.remove("minimized");
    updateTaskRunState();
  }
  function focusWin(win) {
    // A minimized window that gets focused must come back first.
    if (win.classList.contains("minimized")) win.classList.remove("minimized");
    document.querySelectorAll(".window").forEach((w) => (w.style.zIndex = 10));
    win.style.zIndex = ++zTop;
    document
      .querySelectorAll(".app-launch")
      .forEach((b) =>
        b.classList.toggle("active", b.dataset.app === win.dataset.app),
      );
    updateTaskRunState();
  }

  /* ------------------------------------------------------------
     MAXIMIZE / RESTORE
     Geometry lives in CSS (`.window.maximized`), not in inline styles:
     inline `height: calc(100% - 76px)` used to leave a 28px gap above
     the 48px taskbar. The non-maximized rect is snapshotted into data
     attributes so restore is exact, and `transform` is released before
     the geometry transition so it can actually animate.
     ------------------------------------------------------------ */
  const MAX_PROPS = ["left", "top", "width", "height", "borderRadius"];

  function toggleMax(win) {
    if (win.classList.contains("maximized")) {
      unmaximize(win);
    } else {
      maximize(win);
    }
  }

  function maximize(win) {
    if (win.classList.contains("maximized")) return;

    /* Maximizing a snapped window keeps the pre-snap (free-floating) rect
       so Restore returns there rather than to the snap region. */
    if (!win.classList.contains("snapped") && !win.dataset.saved) {
      win.dataset.saved = JSON.stringify({
        left: win.style.left,
        top: win.style.top,
        width: win.style.width,
        height: win.style.height,
        borderRadius: win.style.borderRadius,
      });
    }

    win.classList.remove("restoring", "snapped");
    delete win.dataset.snapRegion;
    // Force a style flush so the transition runs from the real rect,
    // not from the collapsed `auto` values the class swap would give.
    const rect = win.getBoundingClientRect();
    win.style.left = rect.left + "px";
    win.style.top = rect.top + "px";
    win.style.width = rect.width + "px";
    win.style.height = rect.height + "px";

    // The open keyframes hold `transform`; drop them first or the
    // maximized rect snaps instead of gliding.
    win.style.animation = "none";
    win.classList.add("maximized");
  }

  function unmaximize(win) {
    if (!win.classList.contains("maximized")) return;

    let saved = {};
    try {
      saved = JSON.parse(win.dataset.saved || "{}");
    } catch {}

    const rect = win.getBoundingClientRect();
    win.style.left = rect.left + "px";
    win.style.top = rect.top + "px";
    win.style.width = rect.width + "px";
    win.style.height = rect.height + "px";
    win.style.borderRadius = "12px";

    win.classList.remove("maximized", "snapped");
    delete win.dataset.snapRegion;
    win.classList.add("restoring");

    // Let the class change be committed, then animate back to the
    // snapshotted rect on the next frame.
    requestAnimationFrame(() => {
      MAX_PROPS.forEach((p) => {
        if (saved[p] != null && saved[p] !== "") win.style[p] = saved[p];
      });
      if (saved.borderRadius) win.style.borderRadius = saved.borderRadius;
      win.classList.remove("restoring");
    });
  }

  /* ============================================================
   WINDOWS 11 SNAP LAYOUTS
   Resting the pointer on a window's Maximize button opens a small
   translucent flyout with three layout presets. Clicking a zone
   snaps the window into that screen region; the window keeps its
   snap rect until the user maximizes or restores it.
   ============================================================ */
  const snapPopup = $("snap-layouts");
  const SNAP_LAYOUTS = [
    {
      id: "two-columns",
      label: "Snap left / right (50/50)",
      zones: [
        { rect: [0, 0, 0.5, 1] },
        { rect: [0.5, 0, 0.5, 1] },
      ],
    },
    {
      id: "two-thirds",
      label: "Snap 2/3 and 1/3",
      zones: [
        { rect: [0, 0, 0.6667, 1] },
        { rect: [0.6667, 0, 0.3333, 1] },
      ],
    },
    {
      id: "quadrants",
      label: "Snap into quadrants",
      zones: [
        { rect: [0, 0, 0.5, 0.5] },
        { rect: [0.5, 0, 0.5, 0.5] },
        { rect: [0, 0.5, 0.5, 0.5] },
        { rect: [0.5, 0.5, 0.5, 0.5] },
      ],
    },
  ];
  let snapTargetWin = null;
  let snapHideTimer = null;

  function buildSnapPopup() {
    if (!snapPopup) return;
    const grid = snapPopup.querySelector(".snap-grid");
    grid.innerHTML = SNAP_LAYOUTS.map(
      (layout, layoutIndex) =>
        `<div class="snap-option" data-layout="${layout.id}" title="${layout.label}">${layout.zones
          .map(
            (zone, zoneIndex) =>
              `<div class="snap-zone" data-layout-index="${layoutIndex}" data-zone-index="${zoneIndex}"></div>`,
          )
          .join("")}</div>`,
    ).join("");
  }
  buildSnapPopup();

  /* Snap the active window to a fractional region of the usable desktop
     (the viewport minus the taskbar). */
  function snapToRegion(win, zone) {
    if (!win || !zone) return;
    const [rx, ry, rw, rh] = zone.rect;
    const tbH = typeof window.__taskbarHeight === "function" ? window.__taskbarHeight() : 48;
    const availH = innerHeight - tbH;

    /* Remember the free-floating rect once, so Restore can return to it. */
    if (!win.dataset.saved && !win.classList.contains("maximized")) {
      win.dataset.saved = JSON.stringify({
        left: win.style.left,
        top: win.style.top,
        width: win.style.width,
        height: win.style.height,
        borderRadius: win.style.borderRadius,
      });
    }

    win.classList.remove("maximized", "restoring");
    win.style.animation = "none";

    const left = Math.round(rx * innerWidth);
    const top = Math.round(ry * availH);
    const width = Math.round(rw * innerWidth);
    const height = Math.round(rh * availH);

    win.style.left = left + "px";
    win.style.top = top + "px";
    win.style.width = width + "px";
    win.style.height = height + "px";
    win.style.borderRadius = "10px";
    win.classList.add("snapped");
    win.dataset.snapRegion = JSON.stringify(zone.rect);
    focusWin(win);
  }

  function hideSnapLayouts() {
    if (!snapPopup) return;
    snapPopup.classList.remove("show");
    /* Re-arm the initial `.hidden` state once the flyout is gone. */
    snapPopup.classList.add("hidden");
    snapPopup.setAttribute("aria-hidden", "true");
    snapTargetWin = null;
  }

  function scheduleSnapHide() {
    clearTimeout(snapHideTimer);
    snapHideTimer = setTimeout(hideSnapLayouts, 260);
  }

  function showSnapLayouts(win, maxBtn) {
    if (!snapPopup) return;
    clearTimeout(snapHideTimer);
    snapTargetWin = win;
    const r = maxBtn.getBoundingClientRect();
    /* The popup ships with `.hidden` (display:none) for first paint, so it
       must be cleared before `.show` can reveal it — otherwise the global
       `.hidden { display: none !important }` keeps it at zero size. */
    snapPopup.classList.remove("hidden");
    snapPopup.classList.add("show");
    snapPopup.setAttribute("aria-hidden", "false");
    /* Measure after showing, then centre the flyout under the button and
       clamp it inside the viewport. */
    const pw = snapPopup.offsetWidth;
    let left = r.left + r.width / 2 - pw / 2;
    left = Math.max(8, Math.min(left, innerWidth - pw - 8));
    snapPopup.style.left = left + "px";
    snapPopup.style.top = r.bottom + 6 + "px";
  }

  if (snapPopup) {
    snapPopup.addEventListener("mouseenter", () => clearTimeout(snapHideTimer));
    snapPopup.addEventListener("mouseleave", scheduleSnapHide);
    snapPopup.addEventListener("click", (event) => {
      const zoneEl = event.target.closest(".snap-zone");
      if (!zoneEl || !snapTargetWin) return;
      const layout = SNAP_LAYOUTS[Number(zoneEl.dataset.layoutIndex)];
      const zone = layout && layout.zones[Number(zoneEl.dataset.zoneIndex)];
      if (zone) snapToRegion(snapTargetWin, zone);
      hideSnapLayouts();
    });
  }
  /* A click elsewhere or Escape dismisses the flyout. */
  document.addEventListener("mousedown", (e) => {
    if (
      snapPopup &&
      snapPopup.classList.contains("show") &&
      !e.target.closest("#snap-layouts") &&
      !e.target.closest(".win-controls .max")
    ) {
      hideSnapLayouts();
    }
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideSnapLayouts();
  });

  /* Wire the hover behaviour onto every window's Maximize button. */
  function attachSnapHover(win) {
    const maxBtn = win.querySelector(".win-controls .max");
    if (!maxBtn) return;
    let dwellTimer = null;
    maxBtn.addEventListener("mouseenter", () => {
      clearTimeout(dwellTimer);
      /* A short dwell prevents the flyout flickering while the user just
         sweeps the pointer across the title bar. */
      dwellTimer = setTimeout(() => showSnapLayouts(win, maxBtn), 320);
    });
    maxBtn.addEventListener("mouseleave", () => {
      clearTimeout(dwellTimer);
      scheduleSnapHide();
    });
  }

  /* Running / focused / minimized pills on the centered taskbar. */
  function updateTaskRunState() {
    document.querySelectorAll(".app-launch").forEach((b) => {
      const win = document.querySelector(
        `.window[data-app="${b.dataset.app}"]`,
      );
      b.classList.toggle("running", !!win);
      b.classList.toggle(
        "minimized",
        !!(win && win.classList.contains("minimized")),
      );
      // Closing the focused window used to leave its pill lit as `active`
      // with no window behind it. Drop the spotlight when the app is gone.
      if (!win) b.classList.remove("active");
    });
  }

  /* In-window fullscreen (seamless desktop takeover, F11 / title-bar button) */
  function toggleFullscreen(win) {
    const on = win.classList.toggle("win-fullscreen");
    win.querySelector(".win-resize").style.display = on ? "none" : "";
  }

  /* ------------------------------------------------------------
     PROPERTY RESIZE SYNC
     A maximized window is sized off `100vh - var(--taskbar-h)` / `100vw`,
     both of which change when the viewport does (window resize, devtools
     docking, mobile orientation). Re-read the taskbar height so the
     window always lands exactly on top of the taskbar — no gap, no
     overshoot.
     ------------------------------------------------------------ */
  function syncMaximizedWindows() {
    if (typeof window.__syncTaskbarHeight === "function") {
      window.__syncTaskbarHeight();
    }
  }
  addEventListener("resize", syncMaximizedWindows);
  addEventListener("orientationchange", () => setTimeout(syncMaximizedWindows, 150));
  /* Is the game canvas holding the mouse (Pointer Lock)? While locked, the
     game owns the keyboard — the shell must not hijack F11/Escape. */
  function gamePointerLocked(win) {
    if (document.pointerLockElement) return true;
    try {
      const doc = win.querySelector(".mc-frame").contentDocument;
      return !!(doc && doc.pointerLockElement);
    } catch {
      return false;
    }
  }
  addEventListener("keydown", (e) => {
    if (bootStage !== "desktop") return;
    const focused = document.querySelector('.window[data-app="minecraft"]');
    if (!focused) return;
    if (gamePointerLocked(focused)) return; /* keys belong to the game */
    if (e.key === "F11") {
      e.preventDefault();
      toggleFullscreen(focused);
    } else if (
      e.key === "Escape" &&
      focused.classList.contains("win-fullscreen")
    ) {
      toggleFullscreen(focused);
    }
  });

  /* ============================================================
   DRAG-TO-SNAP EDGE ENGINE
   While a window is dragged, approaching the extreme left/right edge
   shows a translucent half-screen preview overlay. Releasing the mouse
   snaps the window to exactly 50% of the usable desktop on that side.
   ============================================================ */
  const snapPreview = $("snap-preview");
  const EDGE_TRIGGER = 18; /* px from the edge that arms the snap */
  let dragSnapSide = null; /* "left" | "right" | null */

  function usableHeight() {
    const tbH = typeof window.__taskbarHeight === "function" ? window.__taskbarHeight() : 48;
    return innerHeight - tbH;
  }

  function showSnapPreview(side) {
    if (!snapPreview || !side) return;
    const h = usableHeight();
    snapPreview.style.top = "0px";
    snapPreview.style.height = h + "px";
    snapPreview.style.width = Math.round(innerWidth / 2) + "px";
    snapPreview.style.left = side === "left" ? "0px" : Math.round(innerWidth / 2) + "px";
    snapPreview.classList.remove("hidden");
    requestAnimationFrame(() => snapPreview.classList.add("show"));
  }

  function hideSnapPreview() {
    if (!snapPreview) return;
    snapPreview.classList.remove("show");
    setTimeout(() => {
      if (!snapPreview.classList.contains("show")) snapPreview.classList.add("hidden");
    }, 140);
    dragSnapSide = null;
  }

  function snapWindowToSide(win, side) {
    if (!win || !side) return;
    const h = usableHeight();
    /* Remember the free-floating rect once so Restore returns to it. */
    if (!win.classList.contains("snapped") && !win.classList.contains("maximized") && !win.dataset.saved) {
      win.dataset.saved = JSON.stringify({
        left: win.style.left,
        top: win.style.top,
        width: win.style.width,
        height: win.style.height,
        borderRadius: win.style.borderRadius,
      });
    }
    win.classList.remove("maximized", "restoring");
    win.style.animation = "none";
    const half = Math.round(innerWidth / 2);
    win.style.left = (side === "left" ? 0 : half) + "px";
    win.style.top = "0px";
    win.style.width = half + "px";
    win.style.height = h + "px";
    win.style.borderRadius = "10px";
    win.classList.add("snapped");
    win.dataset.snapRegion = JSON.stringify(side === "left" ? [0, 0, 0.5, 1] : [0.5, 0, 0.5, 1]);
  }

  /* Window dragging. Uses Pointer Events and Touch Events so mouse, touch,
     tablet and stylus all share one reliable drag engine. Transitions on the
     window geometry are suppressed while dragging for instant 60fps tracking. */
  function makeDraggable(win, handle) {
    let sx = 0,
      sy = 0,
      ol = 0,
      ot = 0,
      drag = false,
      pointerId = null;

    const startDrag = (clientX, clientY, pId) => {
      drag = true;
      pointerId = pId;
      sx = clientX;
      sy = clientY;
      ol = win.offsetLeft;
      ot = win.offsetTop;
      win.classList.add("dragging");
      win.style.transition = "none";
    };

    const moveDrag = (clientX, clientY) => {
      if (!drag) return;
      /* Dragging a snapped or maximized window releases the snap and
         returns it to a normal floating window, like Windows 11. */
      if (win.classList.contains("snapped") || win.classList.contains("maximized")) {
        let saved = {};
        try {
          saved = JSON.parse(win.dataset.saved || "{}");
        } catch {}
        const restoreW = parseFloat(saved.width) || Math.min(720, innerWidth - 120);
        const restoreH = parseFloat(saved.height) || Math.min(480, innerHeight - 180);
        win.classList.remove("snapped", "maximized");
        delete win.dataset.snapRegion;
        win.style.width = restoreW + "px";
        win.style.height = restoreH + "px";
        win.style.borderRadius = "12px";
        ol = clientX - restoreW / 2;
        ot = Math.max(0, clientY - 18);
        sx = clientX;
        sy = clientY;
        win.style.left = ol + "px";
        win.style.top = ot + "px";
        return;
      }
      win.style.left =
        Math.min(
          innerWidth - 80,
          Math.max(-win.offsetWidth + 120, ol + clientX - sx),
        ) + "px";
      win.style.top =
        Math.min(innerHeight - 60, Math.max(0, ot + clientY - sy)) + "px";

      /* Edge detection: arm a half-screen snap when the pointer reaches
         the extreme left/right of the screen. */
      let side = null;
      if (clientX <= EDGE_TRIGGER) side = "left";
      else if (clientX >= innerWidth - EDGE_TRIGGER) side = "right";
      if (side !== dragSnapSide) {
        dragSnapSide = side;
        if (side) showSnapPreview(side);
        else hideSnapPreview();
      }
    };

    const stopDrag = () => {
      if (!drag) return;
      drag = false;
      pointerId = null;
      win.classList.remove("dragging");
      win.style.transition = "";
      if (dragSnapSide) {
        snapWindowToSide(win, dragSnapSide);
        hideSnapPreview();
      }
    };

    /* Pointer Events (modern mouse + touch + pen). */
    handle.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      startDrag(e.clientX, e.clientY, e.pointerId);
      try {
        handle.setPointerCapture && handle.setPointerCapture(e.pointerId);
      } catch {}
      e.preventDefault();
    });
    const onPointerMove = (e) => {
      if (pointerId != null && e.pointerId !== pointerId) return;
      moveDrag(e.clientX, e.clientY);
    };
    const onPointerUp = (e) => {
      if (pointerId != null && e.pointerId !== pointerId) return;
      stopDrag();
    };
    handle.addEventListener("pointermove", onPointerMove);
    handle.addEventListener("pointerup", onPointerUp);
    handle.addEventListener("pointercancel", onPointerUp);
    addEventListener("pointermove", onPointerMove);
    addEventListener("pointerup", onPointerUp);

    /* Touch Events (pure mobile/tablet browser fallback). */
    handle.addEventListener(
      "touchstart",
      (e) => {
        if (e.target.closest("button")) return;
        const touch = e.touches[0];
        if (!touch) return;
        startDrag(touch.clientX, touch.clientY, "touch-" + touch.identifier);
      },
      { passive: true },
    );
    addEventListener(
      "touchmove",
      (e) => {
        if (!drag) return;
        const touch = e.touches[0];
        if (!touch) return;
        moveDrag(touch.clientX, touch.clientY);
      },
      { passive: true },
    );
    addEventListener("touchend", stopDrag, { passive: true });
    addEventListener("touchcancel", stopDrag, { passive: true });
  }
  function makeResizable(win, grip) {
    let sx,
      sy,
      ow,
      oh,
      rs = false;
    grip.addEventListener("mousedown", (e) => {
      rs = true;
      sx = e.clientX;
      sy = e.clientY;
      ow = win.offsetWidth;
      oh = win.offsetHeight;
      e.preventDefault();
      e.stopPropagation();
    });
    addEventListener("mousemove", (e) => {
      if (!rs) return;
      win.style.width = Math.max(320, ow + e.clientX - sx) + "px";
      win.style.height = Math.max(200, oh + e.clientY - sy) + "px";
    });
    addEventListener("mouseup", () => (rs = false));
  }

  /* ============================================================
   APP CONTENT BUILDERS
   ============================================================ */
  function placeholderApp(title, icon) {
    return `<div class="app-placeholder"><div class="ph-icon">${icon}</div><div class="ph-title">${title}</div><div class="ph-sub">windows 11 WebV — demo app</div></div>`;
  }

  /* ============================================================
   MICROSOFT STORE
   A catalog of installable web apps. Installing one runs a mock
   download animation, registers it in APPS, and drops a real
   shortcut into the Desktop folder + Start menu so it behaves
   like any built-in app.
   ============================================================ */
  const STORE_APPS = [
    {
      id: "weather",
      name: "Weather",
      icon: "⛅",
      desc: "Live forecasts, radar and severe weather alerts.",
    },
    {
      id: "flappy",
      name: "Flappy Bird",
      icon: "🐦",
      desc: "The addictive one-tap arcade classic.",
    },
    {
      id: "todo",
      name: "To-Do List",
      icon: "✅",
      desc: "Plan your day with tasks and reminders.",
    },
    {
      id: "paint",
      name: "Paint Studio",
      icon: "🎨",
      desc: "A canvas to sketch, draw and export art.",
    },
    {
      id: "clock",
      name: "World Clock",
      icon: "🕒",
      desc: "Track the time across multiple cities.",
    },
    {
      id: "snake",
      name: "Snake Game",
      icon: "🐍",
      desc: "Grow the snake, dodge the walls.",
    },
  ];
  const STORE_INSTALLED_KEY = "win11web.installedApps";

  function readInstalledApps() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_INSTALLED_KEY) || "[]");
      return Array.isArray(raw) ? raw.filter((id) => STORE_APPS.some((a) => a.id === id)) : [];
    } catch {
      return [];
    }
  }
  function saveInstalledApps(list) {
    try {
      localStorage.setItem(STORE_INSTALLED_KEY, JSON.stringify(list));
    } catch (error) {
      console.warn("Could not persist installed apps.", error);
    }
  }
  let installedApps = readInstalledApps();

  /* Register a store app's APPS entry (idempotent). */
  function registerStoreApp(id) {
    const def = STORE_APPS.find((a) => a.id === id);
    if (!def || APPS[id]) return;
    APPS[id] = {
      title: def.name,
      icon: def.icon,
      w: 640,
      h: 460,
      content: () => storeAppContent(id),
    };
  }

  function contentStore() {
    return `<div class="app-store">
      <div class="store-hero">
        <h1>Microsoft Store</h1>
        <p>Install web apps to your desktop — no restart required.</p>
      </div>
      <div class="store-grid" id="store-grid"></div>
    </div>`;
  }

  /* Simple, self-contained apps that each store entry installs. */
  function storeAppContent(id) {
    if (id === "weather") {
      const cities = [
        ["Seattle", 18, "⛅"], ["New York", 24, "☀️"], ["London", 14, "🌧️"],
        ["Tokyo", 27, "⛅"], ["Dubai", 38, "☀️"], ["Sydney", 21, "🌤️"],
      ];
      return `<div class="store-mini-app weather-app">
        <div class="weather-now"><span class="weather-big">⛅</span><div><strong>18°C</strong><div>Partly cloudy • Seattle</div></div></div>
        <div class="weather-list">${cities.map(([c, t, e]) => `<div class="weather-row"><span>${e} ${c}</span><strong>${t}°C</strong></div>`).join("")}</div>
      </div>`;
    }
    if (id === "flappy") {
      return `<div class="store-mini-app game-app">
        <canvas class="flappy-canvas" width="360" height="480"></canvas>
        <div class="game-hint">Click / tap to flap</div>
      </div>`;
    }
    if (id === "snake") {
      return `<div class="store-mini-app game-app">
        <canvas class="snake-canvas" width="360" height="360"></canvas>
        <div class="game-hint">Arrow keys to move</div>
      </div>`;
    }
    if (id === "todo") {
      return `<div class="store-mini-app todo-app">
        <div class="wg-todo-add"><input class="todo-input" placeholder="Add a task…" aria-label="New task"><button class="todo-add">Add</button></div>
        <div class="todo-list"></div>
      </div>`;
    }
    if (id === "paint") {
      return `<div class="store-mini-app paint-app">
        <div class="paint-tools">
          <input type="color" class="paint-color" value="#0067c0" aria-label="Brush color">
          <input type="range" class="paint-size" min="1" max="40" value="6" aria-label="Brush size">
          <button class="paint-clear">Clear</button>
          <button class="paint-save">Save to Pictures</button>
        </div>
        <canvas class="paint-canvas" width="640" height="360"></canvas>
      </div>`;
    }
    if (id === "clock") {
      return `<div class="store-mini-app clock-app"><div class="world-clock-list"></div></div>`;
    }
    return placeholderApp(id, "📦");
  }
  /* ---- Fluent SVG icons used by the File Explorer ---- */
  const EXP_ICONS = {
    pc: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#0078D4" stroke-width="1.6"><rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M2 18.5h20" stroke-linecap="round"/></svg>`,
    monitor: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#0078D4" stroke-width="1.6"><rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M9 20h6M12 16v4" stroke-linecap="round"/></svg>`,
    folder: `<svg viewBox="0 0 48 48" width="36" height="36"><path fill="#FFB92E" d="M4 12a4 4 0 0 1 4-4h11l4 5h17a4 4 0 0 1 4 4v3H4v-8z"/><path fill="#FFD335" d="M4 17h40v19a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V17z"/></svg>`,
    folderDesktop: `<svg viewBox="0 0 48 48" width="36" height="36"><path fill="#FFB92E" d="M4 12a4 4 0 0 1 4-4h11l4 5h17a4 4 0 0 1 4 4v3H4v-8z"/><path fill="#FFD335" d="M4 17h40v19a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V17z"/><rect x="16" y="22" width="16" height="11" rx="1.5" fill="#4CC2FF"/></svg>`,
    folderDocs: `<svg viewBox="0 0 48 48" width="36" height="36"><path fill="#FFB92E" d="M4 12a4 4 0 0 1 4-4h11l4 5h17a4 4 0 0 1 4 4v3H4v-8z"/><path fill="#FFD335" d="M4 17h40v19a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V17z"/><path d="M19 22h10v10H19z" fill="#fff"/></svg>`,
    drive: `<svg viewBox="0 0 48 48" width="36" height="36"><rect x="6" y="14" width="36" height="20" rx="3" fill="#C7C7C7"/><rect x="6" y="14" width="36" height="8" rx="3" fill="#E8E8E8"/><circle cx="37" cy="28" r="2" fill="#4CC2FF"/></svg>`,
    driveWin: `<svg viewBox="0 0 48 48" width="36" height="36"><rect x="6" y="14" width="36" height="20" rx="3" fill="#CECECE"/><rect x="6" y="14" width="36" height="8" rx="3" fill="#EDEDED"/><g transform="translate(14,19) scale(0.42)"><rect width="10" height="10" fill="#0078D4"/><rect x="11" width="10" height="10" fill="#0078D4"/><rect y="11" width="10" height="10" fill="#0078D4"/><rect x="11" y="11" width="10" height="10" fill="#0078D4"/></g></svg>`,
  };

  /* ============================================================
     VIRTUAL FILE SYSTEM — the single source of truth for every
     directory the shell shows. Exposed as `window.fileSystem` so
     apps (Explorer, Chrome, Notepad, Terminal) all read and write
     the SAME state instead of each keeping its own pretend list.

     Node shape:
       { kind: "folder"|"file", name, children?, type?, size?,
         modified?, content?, starred? }

     Everything the UI shows is derived from this tree, so a file
     written by Notepad shows up in Explorer, in Downloads, and on
     the desktop without any of them knowing about each other.
     ============================================================ */
  const fileSystem = {
    root: null,
    /* The current user's profile lives in the real OsStorage directory. */
    DESKTOP_PATH: ["OsStorage", "Desktop"],
    DOWNLOADS_PATH: ["OsStorage", "Downloads"],
    PICTURES_PATH: ["OsStorage", "Pictures"],
    DOCUMENTS_PATH: ["OsStorage", "Documents"],
    MUSIC_PATH: ["OsStorage", "Music"],
    desktopPositions: {},
    listeners: new Set(),
  };
  const FILE_SYSTEM_STORAGE_KEY = "win11web.filesystem";
  let explorerClipboard = null;

  /* ============================================================
     OSSTORAGE — the real user directory
     ------------------------------------------------------------
     The project ships a real folder: ./OsStorage/{Desktop,Documents,
     Downloads,Pictures,Music}, indexed by OsStorage/manifest.json.

     DUAL-MODE ENGINE
       · Server mode (node server.js): /api/fs/* reads and writes those
         files directly on disk. Writes are fire-and-forget mirrors of
         every VFS mutation.
       · Static mode (windows12os.pages.dev): the same tree is seeded
         from manifest.json and persisted in IndexedDB, keyed by the
         exact same relative paths (Desktop/notes.txt, …).

     Either way the VFS user profile IS OsStorage: This PC > OsStorage
     > Desktop is the desktop grid, and every app saves into it.
     ============================================================ */
  const OS_STORE = {
    name: "OsStorage",
    version: 1,
    folders: ["Desktop", "Documents", "Downloads", "Pictures", "Music"],
    manifestUrl: "OsStorage/manifest.json",
    apiBase: "/api/fs/",
    api: false,          /* true once /api/fs/health answers */
    probed: false,
    db: null,            /* lazy IndexedDB handle */
    pending: new Map(),  /* relPath → content, coalesced disk writes */
    timer: 0,
  };
  const osRootPath = () => [OS_STORE.name];
  const driveNode = (name, children = []) => ({ kind: "drive", name, letter: name, children });

  /* ---- path mapping ---- */
  const stripDrive = (p) => (p && p[0] === "C:" ? p.slice(1) : p || []);
  const userRelFromPath = (path) => {
    const rel = stripDrive(path);
    return rel[0] === OS_STORE.name ? rel.slice(1) : null;
  };
  const osPathFromUserRel = (rel) => [OS_STORE.name, ...rel];
  const osRelFromNodePath = (path) => {
    const fromUser = userRelFromPath(path);
    if (fromUser) return fromUser.join("/");
    const rel = stripDrive(path);
    return rel[0] === OS_STORE.name ? rel.slice(1).join("/") : rel.join("/");
  };
  const osIsManagedPath = (path) => userRelFromPath(path) !== null;

  /* ---- IndexedDB: one record per real-relative path ---- */
  function osDb() {
    if (OS_STORE.db) return Promise.resolve(OS_STORE.db);
    if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB unavailable"));
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("win12web.osstorage", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: "path" });
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
      };
      req.onsuccess = () => {
        OS_STORE.db = req.result;
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    });
  }
  function osDbRequest(storeName, mode, run) {
    return osDb().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const out = run(tx.objectStore(storeName));
          tx.oncomplete = () => resolve(out && "result" in out ? out.result : out);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        }),
    );
  }
  const osIdbPut = (record) => osDbRequest("files", "readwrite", (store) => store.put(record));
  const osIdbDelete = (rel) => osDbRequest("files", "readwrite", (store) => store.delete(rel));
  const osIdbGet = (rel) => osDbRequest("files", "readonly", (store) => store.get(rel));

  /* Seed IndexedDB the first time (or when the manifest version moves on).
     Only manifest paths are written, so user files are never clobbered. */
  async function osSeedFromManifest() {
    const manifest = await fetch(OS_STORE.manifestUrl, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
    if (!manifest || !manifest.root) return false;
    const version = `${manifest.version || 1}:${JSON.stringify(manifest.root).length}`;
    let seeded = null;
    try {
      seeded = await osDbRequest("meta", "readonly", (store) => store.get("seeded"));
    } catch {
      return false;
    }
    if (seeded && seeded.value === version) return true;
    const records = [];
    const walk = (node, base) => {
      (node.children || []).forEach((child) => {
        const rel = base ? `${base}/${child.name}` : child.name;
        if (child.kind === "folder") return walk(child, rel);
        records.push({ path: rel, kind: "file", type: child.type || "txt", size: child.size || 0, content: "" });
      });
    };
    walk(manifest.root, "");
    for (const record of records) {
      const exists = await osIdbGet(record.path).catch(() => null);
      if (exists) continue;
      /* Pull the real starter bytes from the static host so the file has
         content the first time it is opened. */
      let content = "";
      try {
        const url = `${OS_STORE.name}/${record.path.split("/").map(encodeURIComponent).join("/")}`;
        const res = await fetch(url, { cache: "no-store" });
        if (res.ok) {
          content = /^(png|jpe?g|gif|webp|bmp)$/i.test(record.type || "") ? url : await res.text();
        }
      } catch {
        /* A missing starter file is fine — it stays empty. */
      }
      await osIdbPut({ ...record, content, modified: Date.now() }).catch(() => {});
    }
    await osDbRequest("meta", "readwrite", (store) => store.put({ key: "seeded", value: version })).catch(() => {});
    return true;
  }

  /* Build the OsStorage subtree from the mirrored records. */
  async function osTreeFromIdb() {
    try {
      const records = (await osDbRequest("files", "readonly", (store) => store.getAll())) || [];
      const root = folder(OS_STORE.name, []);
      const dirs = new Map();
      const ensureDir = (rel) => {
        if (!rel) return root;
        if (dirs.has(rel)) return dirs.get(rel);
        const cut = rel.lastIndexOf("/");
        const parent = ensureDir(cut < 0 ? "" : rel.slice(0, cut));
        const node = folder(cut < 0 ? rel : rel.slice(cut + 1), []);
        parent.children.push(node);
        dirs.set(rel, node);
        return node;
      };
      OS_STORE.folders.forEach((dir) => ensureDir(dir));
      records.forEach((record) => {
        if (!record || !record.path || record.kind === "folder") return;
        const cut = record.path.lastIndexOf("/");
        const parent = ensureDir(cut < 0 ? "" : record.path.slice(0, cut));
        if (parent.children.some((child) => child.name === record.name || child.name === record.path.slice(cut + 1))) return;
        const node = fileNode(record.name || record.path.slice(cut + 1), {
          type: record.type,
          size: record.size,
          modified: record.modified ? new Date(record.modified).toLocaleString() : nowStamp(),
          content: record.content || "",
        });
        parent.children.push(node);
      });
      return root;
    } catch (error) {
      console.warn("OsStorage: IndexedDB read failed; starting empty.", error);
      return folder(OS_STORE.name, []);
    }
  }

  /* ---- server mode ---- */
  async function osProbeServer() {
    if (OS_STORE.probed) return OS_STORE.api;
    OS_STORE.probed = true;
    try {
      const res = await fetch(OS_STORE.apiBase + "health", { cache: "no-store" });
      const data = await res.json();
      OS_STORE.api = !!(res.ok && data && data.ok && data.mode === "disk");
    } catch {
      OS_STORE.api = false;
    }
    return OS_STORE.api;
  }
  const osFetchTree = () =>
    fetch(OS_STORE.apiBase + "tree", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => (data && data.ok ? data.tree : null))
      .catch(() => null);

  function convertDiskTree(node) {
    if (!node) return null;
    const disk = (child) => {
      if (child.kind === "folder") return folder(child.name, (child.children || []).map(disk));
      const when = child.modified ? new Date(child.modified) : new Date();
      return fileNode(child.name, {
        type: child.type,
        size: child.size,
        modified: when.toLocaleDateString() + " " + when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        content: "",
      });
    };
    return driveNode(node.name, (node.children || []).map(disk));
  }

  /* Queue a disk write, coalescing bursts to the same path. */
  function osQueueDiskWrite(path) {
    if (!OS_STORE.api || !osIsManagedPath(path)) return;
    const rel = osRelFromNodePath(path);
    if (!rel) return;
    OS_STORE.pending.set(rel, path);
    if (OS_STORE.timer) return;
    OS_STORE.timer = setTimeout(osFlushDiskWrites, 400);
  }
  async function osFlushDiskWrites() {
    OS_STORE.timer = 0;
    const jobs = [...OS_STORE.pending.entries()];
    OS_STORE.pending.clear();
    for (const [rel, path] of jobs) {
      const node = fileSystem.getNode(path);
      if (!node || node.kind !== "file") continue;
      /* App shortcuts and the generated developer profile are virtual
         shell objects, not real documents — keep them out of the disk. */
      if (node.type === "shortcut" || node.readOnly) continue;
      try {
        await fetch(OS_STORE.apiBase + "write?path=" + encodeURIComponent(rel), {
          method: "PUT",
          headers: { "Content-Type": "application/octet-stream" },
          body: node.content || "",
        });
      } catch (error) {
        console.warn("OsStorage: disk write failed for", rel, error);
      }
    }
  }

  /* Mirror one VFS change down to IndexedDB (+ disk when in server mode).
     Fire-and-forget: it never blocks the UI thread. */
  function osMirror(evt) {
    if (!evt || !evt.path || !osIsManagedPath(evt.path)) return;
    const rel = osRelFromNodePath(evt.path);
    if (!rel) return;
    const type = evt.type;
    if (type === "delete") {
      osIdbDelete(rel).catch(() => {});
      if (OS_STORE.api) {
        fetch(OS_STORE.apiBase + "delete?path=" + encodeURIComponent(rel), { method: "DELETE" }).catch(() => {});
      }
      return;
    }
    const node = fileSystem.getNode(evt.path);
    if (!node) return;
    /* Virtual shell objects are never mirrored to disk / IndexedDB. */
    if (node.type === "shortcut" || node.readOnly) return;
    if (node.kind === "folder") {
      if (type === "create" && OS_STORE.api) {
        fetch(OS_STORE.apiBase + "mkdir?path=" + encodeURIComponent(rel), { method: "POST" }).catch(() => {});
      }
      return;
    }
    if (type === "rename") return; /* rename() mirrors the old key explicitly */
    const record = { path: rel, kind: "file", type: node.type, size: node.size, modified: Date.now(), content: node.content || "" };
    osIdbPut(record).catch(() => {});
    osQueueDiskWrite(evt.path);
  }
  window.osMirror = osMirror;

  /* Rename means a new IndexedDB key (old one removed) + a disk rename. */
  function osMirrorRename(fromPath, toPath) {
    if (!osIsManagedPath(fromPath)) return;
    const node = fileSystem.getNode(toPath);
    if (!node || node.type === "shortcut" || node.readOnly) return;
    const fromRel = osRelFromNodePath(fromPath);
    const toRel = osRelFromNodePath(toPath);
    if (OS_STORE.api && fromRel) {
      fetch(OS_STORE.apiBase + "rename?path=" + encodeURIComponent(fromRel) + "&to=" + encodeURIComponent(toPath[toPath.length - 1]), {
        method: "POST",
      }).catch(() => {});
    }
    osIdbDelete(fromRel).then(() => osMirror({ type: "write", path: toPath })).catch(() => {});
  }

  /* ---- boot-time merge ---- */
  function mergeTreeNode(target, source, key = "name") {
    (source.children || []).forEach((incoming) => {
      const existing = target.children.find(
        (child) => String(child[key] || "").toLowerCase() === String(incoming[key] || "").toLowerCase(),
      );
      if (!existing) {
        target.children.push(incoming);
      } else if (existing.children && incoming.children) {
        mergeTreeNode(existing, incoming);
      }
    });
  }

  function buildOsStorageNode() {
    /* Desktop is seeded below by seedDesktop(); the rest start empty and
       get filled from the manifest mirror / the disk tree. */
    return driveNode(OS_STORE.name, OS_STORE.folders.map((dir) => folder(dir, [])));
  }

  function attachOsStorage(root) {
    if (!root || !Array.isArray(root.children)) return;
    if (root.children.some((child) => child.name === OS_STORE.name)) return;
    root.children.unshift(buildOsStorageNode());
    root.children.sort((a, b) => (a.kind === "drive" ? 0 : 1) - (b.kind === "drive" ? 0 : 1));
  }

  /* Async content refresh: disk tree in server mode, manifest mirror
     otherwise. Never wipes nodes written locally since boot. */
  async function osRefreshFromSource() {
    const diskTree = OS_STORE.api ? await osFetchTree() : null;
    const source = diskTree ? convertDiskTree(diskTree) : await osTreeFromIdb();
    if (!source) return;
    let osNode = fileSystem.getNode(osRootPath());
    if (!osNode) {
      fileSystem.root.children.unshift(source);
      osNode = source;
    } else {
      mergeTreeNode(osNode, source);
    }
    /* The OsStorage source (disk / IndexedDB manifest) may still carry the
       legacy desktop starter text; re-apply the curated desktop cleanup so
       Welcome to OsStorage.txt stays in Documents and never returns to the
       grid after the async merge. */
    if (typeof fileSystem.cleanupDesktop === "function") fileSystem.cleanupDesktop();
    fileSystem.emit({ type: "refresh", path: osRootPath() });
  }

  /* Hydrate file contents that only exist on disk. */
  async function osHydrateContents() {
    if (!OS_STORE.api) return;
    const osNode = fileSystem.getNode(osRootPath());
    if (!osNode) return;
    const walk = (node, base) => {
      (node.children || []).forEach((child) => {
        const rel = base ? `${base}/${child.name}` : child.name;
        if (child.kind === "folder") return walk(child, rel);
        if (child.content === "") osFetchContent(rel, child).catch(() => {});
      });
    };
    walk(osNode, "");
  }
  async function osFetchContent(rel, node) {
    if (/^(txt|md|log|ini|csv|json|svg|url|m3u)$/i.test(node.type || "")) {
      const res = await fetch(OS_STORE.apiBase + "read?path=" + encodeURIComponent(rel), { cache: "no-store" });
      if (!res.ok) return;
      node.content = await res.text();
    } else if (/^(png|jpe?g|gif|webp|bmp)$/i.test(node.type || "")) {
      node.content = OS_STORE.apiBase + "read?path=" + encodeURIComponent(rel);
    }
    fileSystem.emit({ type: "refresh", path: osRootPath() });
  }

  fileSystem.os = {
    rootPath: osRootPath,
    isManagedPath: osIsManagedPath,
    relFromNodePath: osRelFromNodePath,
    pathFromRel: osPathFromUserRel,
    mode: () => (OS_STORE.api ? "disk" : "browser"),
  };

  const FOLDER_SVG = (size) =>
    `<svg viewBox="0 0 48 48" width="${size}" height="${size}"><path fill="#FFB92E" d="M4 12a4 4 0 0 1 4-4h11l4 5h17a4 4 0 0 1 4 4v3H4v-8z"/><path fill="#FFD335" d="M4 17h40v19a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V17z"/></svg>`;
  const FILE_ITEM_SVG = `<svg viewBox="0 0 48 48" width="36" height="36"><path fill="#fff" stroke="#B9B9B9" d="M10 4h20l8 8v32H10V4z"/><path fill="#E8E8E8" d="M30 4l8 8h-8V4z"/><g fill="#9A9A9A"><rect x="15" y="20" width="18" height="2"/><rect x="15" y="26" width="18" height="2"/><rect x="15" y="32" width="12" height="2"/></g></svg>`;

  /* ---- The blue This PC / computer monitor icon asked for on the desktop ---- */
  const THISPC_SVG = `<svg viewBox="0 0 48 48" width="48" height="48">
    <rect x="5" y="8" width="38" height="26" rx="3" fill="#1E6FD9"/>
    <rect x="7.5" y="10.5" width="33" height="21" rx="1.6" fill="#4CC2FF"/>
    <rect x="7.5" y="10.5" width="33" height="8" rx="1.6" fill="#7FD8FF"/>
    <rect x="19" y="34" width="10" height="5" fill="#2C5C94"/>
    <rect x="13" y="39" width="22" height="3.4" rx="1.7" fill="#1E6FD9"/>
  </svg>`;

  /* ---- Per-extension file icons so Explorer never shows a blank glyph ---- */
  const FILE_ICONS = {
    txt: { glyph: "📄", tint: "#41A5EE" },
    md: { glyph: "📄", tint: "#41A5EE" },
    docx: { glyph: "📘", tint: "#2B579A" },
    xlsx: { glyph: "📗", tint: "#217346" },
    exe: { glyph: "⚙️", tint: "#7A7A7A" },
    png: { glyph: "🖼️", tint: "#8E44AD" },
    jpg: { glyph: "🖼️", tint: "#8E44AD" },
    mp3: { glyph: "🎵", tint: "#E67E22" },
    m3u: { glyph: "🎵", tint: "#E67E22" },
    mp4: { glyph: "🎬", tint: "#C0392B" },
    avi: { glyph: "🎬", tint: "#C0392B" },
    folder: { glyph: "📁", tint: "#FFC24C" },
  };
  const iconForFile = (name) => {
    const ext = String(name || "").split(".").pop().toLowerCase();
    return FILE_ICONS[ext] || { glyph: "📄", tint: "#6B7280" };
  };

  /* ============================================================
   FILE SYSTEM IMPLEMENTATION
   ============================================================ */
  const nowStamp = () => {
    const d = new Date();
    return (
      d.toLocaleDateString() + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    );
  };
  const humanSize = (bytes) => {
    if (bytes == null) return "";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1024 / 1024).toFixed(1) + " MB";
  };
  const folder = (name, children = []) => ({ kind: "folder", name, children });
  const fileNode = (name, opts = {}) => ({
    kind: "file",
    name,
    type: opts.type || name.split(".").pop().toLowerCase(),
    size: opts.size != null ? opts.size : 1024 + Math.floor(Math.random() * 8192),
    modified: opts.modified || nowStamp(),
    content: opts.content || "",
    /* System / protected documents (e.g. the auto-generated About_Developer.txt)
       open in Notepad's read-only mode and cannot be rewritten from the UI. */
    readOnly: !!opts.readOnly,
  });

  /* Build the canonical machine tree. The real user profile is the
     OsStorage drive (see OS_STORE); C: keeps only the system volume. */
  fileSystem.root = folder("This PC", [
    buildOsStorageNode(),
    { kind: "drive", name: "Local Disk (C:)", letter: "C:", children: [
      folder("Program Files", [
        folder("Common Files"),
        folder("Internet Explorer"),
        folder("Windows Defender"),
        folder("Windows NT"),
      ]),
      folder("Program Files (x86)", [
        folder("Common Files"),
        folder("Internet Explorer"),
        folder("Microsoft"),
      ]),
      folder("Users", [folder("Public")]),
      folder("Windows", [
        folder("System32", [
          fileNode("cmd.exe", { size: 289792 }),
          fileNode("notepad.exe", { size: 201216 }),
          folder("drivers"),
          folder("config"),
        ]),
        folder("System"),
        folder("Logs", [folder("CBS"), folder("DISM")]),
        folder("Fonts"),
        folder("Temp"),
      ]),
      folder("PerfLogs", [folder("System Diagnostics")]),
    ]},
  ]);

  function validFileSystemNode(node) {
    if (!node || typeof node !== "object" || typeof node.name !== "string") return false;
    if (!["folder", "file", "drive"].includes(node.kind)) return false;
    if (node.kind === "folder" || node.kind === "drive") {
      return Array.isArray(node.children) && node.children.every(validFileSystemNode);
    }
    return (
      (node.content == null || typeof node.content === "string") &&
      (node.size == null || (Number.isFinite(node.size) && node.size >= 0)) &&
      (node.readOnly == null || typeof node.readOnly === "boolean")
    );
  }

  fileSystem.restore = () => {
    try {
      const serialized = localStorage.getItem(FILE_SYSTEM_STORAGE_KEY);
      if (!serialized) return;
      const saved = JSON.parse(serialized);
      const savedNodeAt = (root, path) =>
        path.reduce((node, segment) => {
          if (!node || !Array.isArray(node.children)) return null;
          return node.children.find(
            (child) =>
              child.name.toLowerCase() === segment.toLowerCase() ||
              (child.letter && child.letter.toLowerCase() === segment.toLowerCase()),
          );
        }, root);
      if (
        !saved ||
        saved.version !== 2 ||
        !validFileSystemNode(saved.root) ||
        saved.root.name !== "This PC" ||
        saved.root.kind !== "folder" ||
        (saved.desktopPositions != null &&
          (typeof saved.desktopPositions !== "object" ||
            Array.isArray(saved.desktopPositions) ||
            !Object.values(saved.desktopPositions).every(
              (position) =>
                position &&
                Number.isFinite(position.x) &&
                Number.isFinite(position.y) &&
                position.x >= 0 &&
                position.y >= 0,
            ))) ||
        ![
          fileSystem.DESKTOP_PATH,
          fileSystem.DOWNLOADS_PATH,
          fileSystem.PICTURES_PATH,
          fileSystem.DOCUMENTS_PATH,
        ].every((path) => savedNodeAt(saved.root, path))
      ) {
        throw new Error("Saved filesystem data has an unsupported or invalid structure.");
      }
      fileSystem.root = saved.root;
      fileSystem.desktopPositions = saved.desktopPositions || {};
    } catch (error) {
      console.warn("Could not restore the saved virtual filesystem; using the default files.", error);
    }
  };
  fileSystem.persist = () => {
    try {
      localStorage.setItem(
        FILE_SYSTEM_STORAGE_KEY,
        JSON.stringify({
          version: 2,
          root: fileSystem.root,
          desktopPositions: fileSystem.desktopPositions,
        }),
      );
      fileSystem.persistenceError = null;
      return true;
    } catch (error) {
      fileSystem.persistenceError = error;
      console.warn("Could not persist the virtual filesystem to localStorage.", error);
      return false;
    }
  };
  fileSystem.restore();

  /* ============================================================
     ABOUT DEVELOPER — auto-generated, read-only desktop document
     ============================================================
     The bilingual developer profile below is written into the VFS
     Desktop folder once, on initialization/boot. It is flagged
     `readOnly`, so Notepad opens it in view-only mode.
     ============================================================ */
  const ABOUT_DEVELOPER_FILENAME = "About_Developer.txt";
  const ABOUT_DEVELOPER_PATH = [...fileSystem.DESKTOP_PATH, ABOUT_DEVELOPER_FILENAME];
  /* Legacy starter text that older builds dropped straight onto the desktop.
     It is relocated into OsStorage/Documents so the desktop grid stays clean
     while the file remains reachable from File Explorer. */
  const WELCOME_STORAGE_FILENAME = "Welcome to OsStorage.txt";
  const WELCOME_STORAGE_CONTENT = [
    "Windows 12 Web — OsStorage",
    "==========================",
    "",
    "This folder is your real Windows user directory.",
    "",
    "  OsStorage/Desktop     → what shows on the desktop",
    "  OsStorage/Documents   → Notepad's default save location",
    "  OsStorage/Downloads   → every browser download lands here",
    "  OsStorage/Pictures    → Paint, Snipping Tool and Photos",
    "  OsStorage/Music       → Media Player",
    "",
    "Run the local server (node server.js) to read and write these files",
    "directly on disk. On static hosting the same tree is mirrored into the",
    "browser's IndexedDB, seeded from manifest.json.",
    "",
  ].join("\n");
  const ABOUT_DEVELOPER_CONTENT = [
    "==================================================",
    "        ABOUT THE DEVELOPER | عن المطور",
    "==================================================",
    "",
    "[ ENGLISH VERSION ]",
    "",
    "• Developer Identity:",
    "  Name: Ali Durra",
    "  Role: IT Student & Software Developer",
    "  System Profile: Win12OS\\localuser",
    "",
    "• Overview:",
    "  IT student specializing in Web-OS architecture, desktop applications, ",
    "  and high-performance web systems. Creator of Win12OS (Fluent 3D Edition) ",
    "  and FinixOS (Fedora/GNOME Edition).",
    "",
    "• Core Technical Skills:",
    "  - Software & Desktop: C++, C# (.NET / WPF), Linux OS Architecture, VFS.",
    "  - Game Engines & 3D: Unity (C# / URP), Unreal Engine 5, Blender 3D.",
    "  - Web Architecture: HTML5, CSS3 (Fluent & Adwaita Systems), JavaScript (ES6+).",
    "",
    "• Signature Web-OS Projects:",
    "  1. Win12OS: Fluent 3D Web-OS featuring dynamic C++/C# code execution, ",
    "     HTML2Canvas Snipping Tool, dynamic CLI network commands, and VFS storage.",
    "  2. FinixOS: Fedora Linux & GNOME 46 Web-OS with Libadwaita design, ",
    "     interactive Quick Settings, and Nautilus VFS integration.",
    "",
    "--------------------------------------------------",
    "",
    "• الهوية الشخصية:",
    "  الاسم: علي درّة (Ali Durra)",
    "  التخصص: طالب تكنولوجيا المعلومات (IT) ومطور برمجيات",
    "  حساب النظام: Win12OS\\localuser",
    "",
    "• نبذة عامة:",
    "  طالب تكنولوجيا معلومات ومتخصص في بناء بنى أنظمة التشغيل عبر الويب (Web-OS)، ",
    "  وتطوير تطبيقات سطح المكتب عالية الأداء. المطور والمهندس الأساسي لنظامي ",
    "  Win12OS و FinixOS.",
    "",
    "• المهارات البرمجية والتقنية:",
    "  - البرمجة والأنظمة: C++، C# (.NET / WPF)، معمارية أنظمة Linux ونظام الملفات VFS.",
    "  - المحركات وتطوير الألعاب: Unity (C# / URP)، Unreal Engine 5، والنمذجة بـ Blender.",
    "  - تقنيات الويب: HTML5، CSS3 (تصميم Fluent و Libadwaita)، و JavaScript الحديثة.",
    "",
    "• مشاريع Web-OS الرئيسية:",
    "  1. Win12OS: نظام تشغيل ويب بتصميم Fluent 3D محاكي لويندوز، يتضمن محرك تشغيل ",
    "     C++/C#، أداة التقاط الشاشة الحقيقية، وأوامر موجه الأوامر الديناميكية.",
    "  2. FinixOS: نظام تشغيل ويب مستوحى من Fedora Linux وواجهة GNOME 46.",
    "",
    "==================================================",
    '   "Building digital experiences from kernel to UI."',
    '   "بناء التجربة البرمجية بدءاً من النواة وحتى الواجهة."',
    "==================================================",
    "",
  ].join("\n");

  /* Called on every VFS boot: makes sure the About Developer document is
     present (and still read-only) without ever duplicating or clobbering it. */
  fileSystem.ensureAboutDeveloperFile = () => {
    const desk = fileSystem.getNode(fileSystem.DESKTOP_PATH);
    if (!desk || !desk.children) return false;
    const existing = desk.children.find(
      (n) => String(n.name).toLowerCase() === ABOUT_DEVELOPER_FILENAME.toLowerCase(),
    );
    if (existing) {
      /* Re-assert the read-only flag even on an older saved filesystem. */
      if (!existing.readOnly) {
        existing.readOnly = true;
        fileSystem.emit({ type: "write", path: ABOUT_DEVELOPER_PATH });
      }
      return false;
    }
    const node = fileNode(ABOUT_DEVELOPER_FILENAME, {
      content: ABOUT_DEVELOPER_CONTENT,
      size: ABOUT_DEVELOPER_CONTENT.length,
      readOnly: true,
    });
    desk.children.push(node);
    fileSystem.emit({ type: "create", path: ABOUT_DEVELOPER_PATH });
    return true;
  };

  /* Runs after restore() so BOTH a fresh install (no saved filesystem) and
     an existing localStorage profile end up with the document. It is invoked
     below, after the path helpers (getNode) exist — calling it here would hit
     a temporal-dead-zone error. */
  /* Desktop shortcuts that are no longer shown on the grid. Their apps stay
     fully available from Start › Pinned (and Explorer), but the Desktop grid
     is kept minimal. */
  const RETIRED_DESKTOP_SHORTCUTS = new Set([
    "code", "chess", "regedit", "chrome", "terminal", "notepad", "settings",
    "minecraft", "paint", "gemini", "snipping", "minesweeper", "stickynotes",
  ]);

  const buildCleanupDesktop = () => () => {
    const desk = fileSystem.getNode(fileSystem.DESKTOP_PATH);
    const docs = fileSystem.getNode(fileSystem.DOCUMENTS_PATH);
    if (desk && desk.children) {
      desk.children = desk.children.filter(
        (node) => !(node.type === "shortcut" && RETIRED_DESKTOP_SHORTCUTS.has(node.shortcutApp)),
      );
      const welcome = desk.children.find(
        (node) => node.kind === "file" && String(node.name).toLowerCase() === WELCOME_STORAGE_FILENAME.toLowerCase(),
      );
      if (welcome) {
        if (docs && docs.children && !docs.children.some((n) => n.name.toLowerCase() === WELCOME_STORAGE_FILENAME.toLowerCase())) {
          docs.children.push(welcome);
        }
        desk.children = desk.children.filter((node) => node !== welcome);
      }
    }
    /* On a brand-new profile the starter text has not been seeded yet; put it
       straight into Documents so it stays reachable in Explorer without ever
       appearing on the desktop grid. */
    if (docs && docs.children && !docs.children.some((n) => n.name.toLowerCase() === WELCOME_STORAGE_FILENAME.toLowerCase())) {
      docs.children.push(fileNode(WELCOME_STORAGE_FILENAME, {
        content: WELCOME_STORAGE_CONTENT,
        size: WELCOME_STORAGE_CONTENT.length,
      }));
    }
    fileSystem.persist();
  };
  let cleanupDesktopImpl = null;

  fileSystem.migrate = () => {
    fileSystem.ensureAboutDeveloperFile();
    cleanupDesktopImpl();
  };
  const samplePhotoSvg = (start, end, symbol) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient></defs><rect width="640" height="400" fill="url(#g)"/><circle cx="470" cy="95" r="52" fill="#fff" fill-opacity=".78"/><path d="M0 315 170 150l114 112 86-80 270 218H0z" fill="#10213b" fill-opacity=".48"/><text x="30" y="365" fill="white" font-family="Segoe UI,sans-serif" font-size="28">${symbol}</text></svg>`)}`;
  const picturesPath = fileSystem.PICTURES_PATH;
  const pictures = picturesPath.reduce((node, segment) =>
    node && node.children
      ? node.children.find(
          (child) =>
            child.name.toLowerCase() === segment.toLowerCase() ||
            (child.letter && child.letter.toLowerCase() === segment.toLowerCase()),
        )
      : null,
  fileSystem.root);
  [
    ["Aurora.svg", "#15396b", "#8bd3dd", "Aurora"],
    ["Coast.svg", "#f7b267", "#2b6f8a", "Coast"],
    ["Dusk.svg", "#9b5de5", "#f15bb5", "Dusk"],
  ].forEach(([name, from, to, label]) => {
    if (pictures && !pictures.children.some((node) => node.name === name)) {
      pictures.children.push({
        kind: "file",
        name,
        type: "svg",
        size: 0,
        modified: new Date().toLocaleDateString(),
        content: samplePhotoSvg(from, to, label),
      });
    }
  });

  /* ---- path helpers ---- */
  fileSystem.getNode = (path) => {
    let node = fileSystem.root;
    for (const seg of path) {
      if (!node || !node.children) return null;
      const want = String(seg).toLowerCase();
      /* A drive is displayed as "Local Disk (C:)" but addressed as "C:",
         so match the segment against the node name OR its drive letter. */
      const next = node.children.find(
        (c) =>
          String(c.name).toLowerCase() === want ||
          (c.letter && String(c.letter).toLowerCase() === want),
      );
      if (!next) return null;
      node = next;
    }
    return node;
  };
  fileSystem.exists = (path) => !!fileSystem.getNode(path);
  fileSystem.basename = (path) => (path.length ? path[path.length - 1] : "This PC");

  /* Now that getNode() exists, wire the desktop cleanup/migration helper that
     migrate() invokes (keeps the desktop grid to the curated core icons). */
  cleanupDesktopImpl = buildCleanupDesktop();
  fileSystem.cleanupDesktop = cleanupDesktopImpl;
  cleanupDesktopImpl();

  /* ---- mutation ---- */
  fileSystem.addFile = (dirPath, opts) => {
    const dir = fileSystem.getNode(dirPath);
    if (!dir || !dir.children) return null;
    const node = fileNode(opts.name, opts);
    dir.children.push(node);
    fileSystem.emit({ type: "create", path: [...dirPath, node.name] });
    return node;
  };
  fileSystem.addFolder = (dirPath, name) => {
    const dir = fileSystem.getNode(dirPath);
    if (!dir || !dir.children) return null;
    /* Windows never allows two identically named items in one folder. */
    if (dir.children.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      return { error: "exists" };
    }
    const node = folder(name, []);
    dir.children.push(node);
    fileSystem.emit({ type: "create", path: [...dirPath, name] });
    return node;
  };
  fileSystem.remove = (path) => {
    if (!path.length) return false;
    const parent = fileSystem.getNode(path.slice(0, -1));
    if (!parent || !parent.children) return false;
    const i = parent.children.findIndex(
      (c) => c.name.toLowerCase() === path[path.length - 1].toLowerCase(),
    );
    if (i < 0) return false;
    parent.children.splice(i, 1);
    fileSystem.emit({ type: "delete", path });
    return true;
  };

  /* ============================================================
     RECYCLE BIN
     ------------------------------------------------------------
     A real $RecycleBin folder lives at the root of the VFS. Deleting
     anything (Explorer, desktop context menu or Terminal) now moves the
     node there instead of destroying it, remembering where it came from
     so it can be restored. The bin is emptied only on explicit request.
     ============================================================ */
  fileSystem.RECYCLE_PATH = ["$RecycleBin"];
  const RECYCLE_STORAGE_KEY = "win11web.recycleBin";

  /* Ensure the $RecycleBin root folder exists in the tree. */
  function ensureRecycleFolder() {
    if (!fileSystem.getNode(fileSystem.RECYCLE_PATH)) {
      fileSystem.root.children.push(folder("$RecycleBin", []));
    }
    return fileSystem.getNode(fileSystem.RECYCLE_PATH);
  }
  ensureRecycleFolder();

  function readRecycleItems() {
    try {
      const raw = JSON.parse(localStorage.getItem(RECYCLE_STORAGE_KEY) || "[]");
      return Array.isArray(raw) ? raw.filter((e) => e && e.id && Array.isArray(e.origin)) : [];
    } catch {
      return [];
    }
  }
  function saveRecycleItems(list) {
    try {
      localStorage.setItem(RECYCLE_STORAGE_KEY, JSON.stringify(list));
    } catch (error) {
      console.warn("Could not persist the Recycle Bin.", error);
    }
  }
  let recycleItems = readRecycleItems();
  /* Rebuild the visible mirror inside the VFS after a reload. The metadata
     store is authoritative because it also retains each item's origin. */
  {
    const bin = ensureRecycleFolder();
    bin.children = recycleItems.map((entry) => ({ ...entry.node, _recycleId: entry.id }));
  }

  /* Soft-delete: detach the node from its parent and record it in the bin. */
  fileSystem.recycle = (path, meta = {}) => {
    const recyclePrefix = fileSystem.RECYCLE_PATH.join("/").toLowerCase();
    if (!path.length || path.join("/").toLowerCase() === recyclePrefix || path.slice(0, fileSystem.RECYCLE_PATH.length).join("/").toLowerCase() === recyclePrefix) return false;
    const parent = fileSystem.getNode(path.slice(0, -1));
    if (!parent || !parent.children) return false;
    const name = path[path.length - 1];
    const i = parent.children.findIndex(
      (c) => c.name.toLowerCase() === String(name).toLowerCase(),
    );
    if (i < 0) return false;
    const node = parent.children.splice(i, 1)[0];
    const entry = {
      id: "rb-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: node.name,
      kind: node.kind,
      origin: path.slice(0, -1),
      node,
      deletedAt: new Date().toISOString(),
      source: meta.source || "Explorer",
    };
    recycleItems.unshift(entry);
    ensureRecycleFolder().children.push({ ...node, _recycleId: entry.id });
    saveRecycleItems(recycleItems);
    fileSystem.emit({ type: "delete", path, recycled: true });
    refreshRecycleViews();
    return entry;
  };

  fileSystem.recycleItems = () => recycleItems;
  fileSystem.recycleCount = () => recycleItems.length;

  /* Restore one entry back to its original folder (unique-naming if taken). */
  fileSystem.restoreRecycleItem = (id) => {
    const entry = recycleItems.find((e) => e.id === id);
    if (!entry) return false;
    let dest = fileSystem.getNode(entry.origin);
    if (!dest) dest = fileSystem.getNode(fileSystem.DESKTOP_PATH);
    if (!dest || !dest.children) return false;
    const ext = entry.kind === "file" && entry.name.includes(".") ? entry.name.slice(entry.name.lastIndexOf(".")) : "";
    const base = ext ? entry.name.slice(0, -ext.length) : entry.name;
    const destinationPath = fileSystem.getNode(entry.origin) ? entry.origin : fileSystem.DESKTOP_PATH;
    const finalName = fileSystem.uniqueName(destinationPath, base, ext);
    dest.children.push({ ...entry.node, name: finalName });

    recycleItems = recycleItems.filter((e) => e.id !== id);
    saveRecycleItems(recycleItems);
    /* Drop the mirrored copy from the $RecycleBin folder. */
    const bin = ensureRecycleFolder();
    const bi = bin.children.findIndex((c) => c._recycleId === id);
    if (bi >= 0) bin.children.splice(bi, 1);
    fileSystem.emit({ type: "create", path: [...entry.origin, finalName] });
    refreshRecycleViews();
    return { name: finalName, origin: entry.origin };
  };

  /* Permanently purge everything in the bin. */
  fileSystem.emptyRecycleBin = () => {
    const n = recycleItems.length;
    recycleItems = [];
    saveRecycleItems(recycleItems);
    const bin = ensureRecycleFolder();
    bin.children.length = 0;
    fileSystem.emit({ type: "delete", path: fileSystem.RECYCLE_PATH });
    refreshRecycleViews();
    return n;
  };

  /* Notify any open Recycle Bin window to redraw. */
  function refreshRecycleViews() {
    document.querySelectorAll('.window[data-app="recyclebin"]').forEach((w) => {
      if (typeof w._refreshRecycle === "function") w._refreshRecycle();
    });
  }

  /* Soft-delete used everywhere in the shell so behaviour is consistent. */
  function softDelete(path, source) {
    const entry = fileSystem.recycle(path, { source });
    if (entry) {
      shellToast({
        title: "File deleted",
        body: `“${entry.name}” moved to Recycle Bin`,
        icon: "🗑️",
      });
      pushNotification("Recycle Bin", `“${entry.name}” was moved to the Recycle Bin.`);
    }
    return entry;
  }
  window.shellSoftDelete = softDelete;
  fileSystem.rename = (path, newName) => {
    const node = fileSystem.getNode(path);
    const parent = fileSystem.getNode(path.slice(0, -1));
    if (!node || !parent || !parent.children || !newName.trim() || /[\\/]/.test(newName)) {
      return false;
    }
    if (
      parent.children.some(
        (sibling) =>
          sibling !== node && sibling.name.toLowerCase() === newName.trim().toLowerCase(),
      )
    ) {
      return false;
    }
    node.name = newName.trim();
    const nextPath = [...path.slice(0, -1), node.name];
    osMirrorRename(path, nextPath);
    fileSystem.emit({ type: "rename", path: nextPath });
    return true;
  };

  /* The "save/download" entry point every app funnels through, so a file
     produced in Chrome, Terminal or Notepad lands in Downloads with a
     real date/time stamp and size. */
  fileSystem.download = (name, opts = {}) => {
    const dl = fileSystem.getNode(fileSystem.DOWNLOADS_PATH);
    if (!dl) return null;
    let finalName = name;
    let n = 1;
    while (dl.children.some((c) => c.name.toLowerCase() === finalName.toLowerCase())) {
      const dot = name.lastIndexOf(".");
      finalName = dot > 0
        ? `${name.slice(0, dot)} (${n})${name.slice(dot)}`
        : `${name} (${n})`;
      n++;
    }
    return fileSystem.addFile(fileSystem.DOWNLOADS_PATH, { ...opts, name: finalName });
  };

  /* ---- change notification ---- */
  fileSystem.subscribe = (fn) => {
    fileSystem.listeners.add(fn);
    return () => fileSystem.listeners.delete(fn);
  };
  fileSystem.emit = (evt) => {
    fileSystem.persist();
    /* Mirror every change inside OsStorage down to the disk (server mode)
       and to the IndexedDB mirror (static mode). */
    try {
      osMirror(evt);
    } catch (err) {
      console.warn("OsStorage mirror failed:", err);
    }
    fileSystem.listeners.forEach((fn) => {
      try {
        fn(evt);
      } catch (err) {
        console.warn("fileSystem listener failed:", err);
      }
    });
  };

  /* Skip this folder name when deciding what shows on the desktop. */
  fileSystem.isHidden = (node) => /^(desktop\.ini|thumbs\.db)$/i.test(node.name);

  /* Boot-time migration. This MUST run after getNode, persist and emit are
     all defined: ensureAboutDeveloperFile() calls all three, and invoking it
     any earlier throws on the not-yet-assigned fileSystem.emit. It creates
     the read-only About_Developer.txt on every initialization — fresh install
     and existing profile alike — without ever duplicating it. */
  fileSystem.migrate();

  /* Name used for a just-created item so repeated New > Folder is unique. */
  fileSystem.uniqueName = (dirPath, base, ext = "") => {
    const dir = fileSystem.getNode(dirPath);
    const taken = new Set((dir && dir.children ? dir.children : []).map((c) => c.name.toLowerCase()));
    if (!taken.has((base + ext).toLowerCase())) return base + ext;
    let n = 2;
    while (taken.has(`${base} (${n})${ext}`.toLowerCase())) n++;
    return `${base} (${n})${ext}`;
  };

  window.fileSystem = fileSystem;

  /* ============================================================
   DESKTOP — rendered FROM the file system
   The Desktop folder in This PC > Local Disk (C:) > Users >
   Local User > Desktop IS the desktop. Anything created there —
   by right-click > New, by a download, or by another app — shows
   up here because we re-render on every fileSystem change.
   ============================================================ */
  const deskIconLayer = $("desktop-icons");

  /* Desktop icon density, driven by the context menu's View submenu. Must
     be declared BEFORE renderDesktop() runs: a `let` further down the file
     is in the temporal dead zone and reading it here throws, which aborts
     the whole IIFE and leaves the desktop empty. */
  let desktopViewSize = "medium";

  /* Shortcuts are real entries in the Desktop folder, but they point at
     an installed app. `app:` marks that link.
     NOTE: "This PC" is deliberately NOT in this list — it is the virtual
     root of the FS tree, not a folder, so it is rendered separately and
     prepended in renderDesktop(). Seeding it here too produced two
     identical "This PC" icons. */
  /* Only the curated core icons stay on the desktop grid. Apps such as
     Gemini AI, VS Code, Notepad, Paint, Sticky Notes, Snipping Tool,
     Registry Editor, Minecraft, Minesweeper and Chess are launched from
     Start › Pinned instead (see PINNED). */
  const SHORTCUTS = [
    { app: "explorer", label: "File Explorer", build: (size = 48) => FOLDER_SVG(size) },
    { app: "controlpanel", label: "Control Panel", build: (size = 48) => CONTROL_PANEL_LOGO(size) },
    /* The Recycle Bin icon is rebuilt on every desktop render so it can
       switch between the empty and full graphic. */
    { app: "recyclebin", label: "Recycle Bin", build: () => RECYCLE_LOGO(48, fileSystem.recycleCount() > 0) },
  ];

  /* Seed the Desktop folder with one entry per shortcut. These live in the
     FS so Explorer shows the exact same items, and so `New > Folder`
     appears alongside them. */
  (function seedDesktop() {
    const desk = fileSystem.getNode(fileSystem.DESKTOP_PATH);
    if (!desk) return;
    SHORTCUTS.forEach((s) => {
      if (desk.children.some((node) => node.shortcutApp === s.app)) return;
      desk.children.push({
        kind: "file",
        name: s.label,
        type: "shortcut",
        shortcutApp: s.app,
        size: 1024,
        modified: nowStamp(),
        content: "",
      });
    });
  })();
  fileSystem.persist();


  /* "This PC" is a virtual root, not a C: folder, so it is prepended. */
  const desktopEntries = () => {
    const desk = fileSystem.getNode(fileSystem.DESKTOP_PATH);
    const items = (desk && desk.children ? desk.children : []).filter(
      (n) => !fileSystem.isHidden(n),
    );
    return { pc: true, items };
  };

  /* ============================================================
   DESKTOP PRIORITY SORT
   Windows orders desktop items by a fixed system priority rather
   than alphabetically. Each tier lists the app ids (or item names)
   that belong to it; anything unknown falls into the last tier and
   is then ordered by name so the layout stays deterministic.
   ============================================================ */
  const DESKTOP_PRIORITY = [
    /* 1 — System core */
    ["pc", "explorer", "recyclebin", "controlpanel", "settings"],
    /* 2 — System utilities */
    ["terminal", "chrome", "gemini", "edge"],
    /* 3 — Tools & apps */
    ["notepad", "paint", "snipping", "calc", "camera", "photos", "music", "stickynotes", "todo"],
    /* 4 — Games & entertainment */
    ["minecraft", "minesweeper"],
  ];
  const DESKTOP_PRIORITY_INDEX = (() => {
    const map = new Map();
    DESKTOP_PRIORITY.forEach((tier, i) =>
      tier.forEach((key, j) => map.set(key, i * 1000 + j)),
    );
    return map;
  })();

  /* Rank a desktop entry for the priority sort. The rank encodes both the
     tier and the position inside it, so File Explorer stays ahead of
     Control Panel exactly as listed (not alphabetically). */
  function desktopPriorityRank(node) {
    const key =
      node.type === "shortcut" ? node.shortcutApp : String(node.name || "").toLowerCase();
    const rank = DESKTOP_PRIORITY_INDEX.has(key)
      ? DESKTOP_PRIORITY_INDEX.get(key)
      : DESKTOP_PRIORITY.length * 1000;
    return [rank, String(node.name || key).toLowerCase()];
  }

  /* Sort desktop entries by system priority (stable, name tie-break). */
  function sortDesktopByPriority(items) {
    return [...items].sort((a, b) => {
      const [ta, na] = desktopPriorityRank(a);
      const [tb, nb] = desktopPriorityRank(b);
      if (ta !== tb) return ta - tb;
      return na.localeCompare(nb);
    });
  }

  /* Sort modes offered by the desktop "Sort by" cascade. */
  let desktopSortMode = "priority";

  function sortDesktopItems(items) {
    if (desktopSortMode === "name") {
      return [...items].sort((a, b) =>
        String(a.name || "").toLowerCase().localeCompare(String(b.name || "").toLowerCase()),
      );
    }
    if (desktopSortMode === "type") {
      return [...items].sort((a, b) => {
        const ka = a.type === "shortcut" ? a.shortcutApp : a.kind || "";
        const kb = b.type === "shortcut" ? b.shortcutApp : b.kind || "";
        return String(ka).localeCompare(String(kb)) ||
          String(a.name || "").toLowerCase().localeCompare(String(b.name || "").toLowerCase());
      });
    }
    return sortDesktopByPriority(items);
  }

  /* Auto-arrange: wipe every manual position and repaint into the grid. */
  function rearrangeDesktopIcons(mode) {
    if (mode) desktopSortMode = mode;
    fileSystem.desktopPositions = {};
    fileSystem.persist();
    if (deskIconLayer) {
      deskIconLayer.querySelectorAll(".desk-icon").forEach((icon) => {
        icon.classList.remove("placed", "dragging");
        icon.style.removeProperty("left");
        icon.style.removeProperty("top");
      });
    }
    renderDesktop();
  }
  window.rearrangeDesktopIcons = rearrangeDesktopIcons;

  const deskIconSvg = (node) => {
    if (node.type === "shortcut") {
      const s = SHORTCUTS.find((x) => x.app === node.shortcutApp);
      if (s) return s.build();
      /* Store-installed apps render as their emoji glyph. */
      const app = APPS[node.shortcutApp];
      if (app) return `<span class="installed-glyph">${app.icon}</span>`;
    }
    if (node.kind === "folder") return FOLDER_SVG(48);
    return FILE_ITEM_SVG;
  };

  function renderDesktop() {
    if (!deskIconLayer) return;
    const { items } = desktopEntries();

    /* View density applies to the desktop exactly as it does in Explorer. */
    deskIconLayer.dataset.view = desktopViewSize;

    /* Windows orders the desktop by system priority, not by insertion or
       alphabetical order. Sort before painting so the CSS Grid packs the
       icons into tidy top-to-bottom columns in the right sequence. */
    const orderedItems = sortDesktopItems(items);

    const html = [
      /* This PC first (priority tier 1), then the Desktop folder contents. */
      `<div class="desk-icon" data-app="pc" data-kind="pc" data-position-key="app:pc">
         <div class="desk-icon-img">${THISPC_SVG}</div>
         <span>This PC</span>
       </div>`,
      ...orderedItems.map((n) => {
        const isShortcut = n.type === "shortcut";
        const key = isShortcut ? `app:${n.shortcutApp}` : `item:${n.name}`;
        return `<div class="desk-icon" ${isShortcut ? `data-app="${n.shortcutApp}"` : ""} data-kind="${n.kind}" data-position-key="${escapeHtml(key)}" data-name="${escapeHtml(n.name)}">
          <div class="desk-icon-img">${deskIconSvg(n)}</div>
          <span>${escapeHtml(n.name)}</span>
        </div>`;
      }),
    ].join("");

    /* Only touch the DOM when something actually changed — a blind
       innerHTML rewrite on every emit would drop the .selected state the
       user just clicked. */
    if (deskIconLayer.dataset.sig !== html) {
      const selected = new Set(
        [...deskIconLayer.querySelectorAll(".desk-icon.selected")].map(
          (i) => i.dataset.name || i.dataset.app,
        ),
      );
      deskIconLayer.dataset.sig = html;
      deskIconLayer.innerHTML = html;
      deskIconLayer.querySelectorAll(".desk-icon").forEach((icon) => {
        const key = icon.dataset.name || icon.dataset.app;
        if (selected.has(key)) icon.classList.add("selected");
      });
      wireDeskIcons();
    }
  }

  function wireDeskIcons() {
    if (!deskIconLayer._dragHandlersInstalled) {
      deskIconLayer._dragHandlersInstalled = true;
      let drag = null;
      let moved = false;
      /* Pointer Events unify mouse + touch so icons drag by finger too. */
      deskIconLayer.addEventListener("pointerdown", (event) => {
        const icon = event.target.closest(".desk-icon");
        if (!icon) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        const layerRect = deskIconLayer.getBoundingClientRect();
        drag = {
          icon,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          offsetX: event.clientX - icon.getBoundingClientRect().left,
          offsetY: event.clientY - icon.getBoundingClientRect().top,
          layerRect,
        };
        moved = false;
      });
      const onIconMove = (event) => {
        if (!drag || !drag.icon.isConnected) return;
        if (event.pointerId !== drag.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!moved && Math.hypot(dx, dy) > 4) {
          moved = true;
          drag.icon.classList.add("dragging", "placed");
        }
        if (!moved) return;
        /* Constrain the drop point to the VISIBLE desktop: never above /
           left of the 10px safe margin, never past the right edge, and
           never under the 48px taskbar (or the window's bottom edge on a
           viewport shorter than the taskbar + icon). The icon is clamped
           in viewport coordinates first, then converted back to layer
           coordinates so the position matches what we persist. */
        const iconW = drag.icon.offsetWidth || 80;
        const iconH = drag.icon.offsetHeight || 90;
        const taskbarH = typeof window.__taskbarHeight === "function"
          ? window.__taskbarHeight()
          : 48;
        const MIN_TOP = 10;
        const MIN_LEFT = 10;
        const maxTop = Math.max(MIN_TOP, innerHeight - taskbarH - iconH);
        const maxLeft = Math.max(MIN_LEFT, innerWidth - iconW);
        const vx = event.clientX - drag.offsetX;
        const vy = event.clientY - drag.offsetY;
        const clampedVx = Math.max(MIN_LEFT, Math.min(maxLeft, vx));
        const clampedVy = Math.max(MIN_TOP, Math.min(maxTop, vy));
        const x = Math.max(0, Math.round(clampedVx - drag.layerRect.left));
        const y = Math.max(0, Math.round(clampedVy - drag.layerRect.top));
        drag.icon.style.setProperty("left", `${x}px`, "important");
        drag.icon.style.setProperty("top", `${y}px`, "important");
      };
      const onIconUp = (event) => {
        if (!drag) return;
        if (event && event.pointerId != null && event.pointerId !== drag.pointerId) return;
        if (moved) {
          const icon = drag.icon;
          /* Re-clamp the persisted point one last time, so a stored
             position can never describe a spot under the taskbar or off
             the visible desktop (e.g. saved on a larger monitor). */
          const iconW = icon.offsetWidth || 80;
          const iconH = icon.offsetHeight || 90;
          const taskbarH =
            typeof window.__taskbarHeight === "function"
              ? window.__taskbarHeight()
              : 48;
          const maxX = Math.max(10, innerWidth - iconW);
          const maxY = Math.max(10, innerHeight - taskbarH - iconH);
          const x = Math.max(10, Math.min(maxX, Number.parseFloat(icon.style.left) || 0));
          const y = Math.max(10, Math.min(maxY, Number.parseFloat(icon.style.top) || 0));
          icon.style.setProperty("left", `${x}px`, "important");
          icon.style.setProperty("top", `${y}px`, "important");
          fileSystem.desktopPositions[icon.dataset.positionKey] = { x, y };
          fileSystem.persist();
          /* Keep `.placed` (absolute) so the inline left/top keep governing
             the rendered box after the drop. Dropping back to the grid's
             `position: relative` would re-offset the icon by its saved
             coordinates and push it under the taskbar. */
          icon.classList.remove("dragging");
          icon._suppressClick = true;
          setTimeout(() => {
            icon._suppressClick = false;
          }, 0);
        }
        drag = null;
      };
      deskIconLayer.addEventListener("pointermove", onIconMove);
      deskIconLayer.addEventListener("pointerup", onIconUp);
      deskIconLayer.addEventListener("pointercancel", onIconUp);
      addEventListener("pointermove", onIconMove);
      addEventListener("pointerup", onIconUp);

      /* Direct touch events fallback for legacy/mobile tablet browsers. */
      deskIconLayer.addEventListener(
        "touchstart",
        (event) => {
          const icon = event.target.closest(".desk-icon");
          if (!icon) return;
          const touch = event.touches[0];
          if (!touch) return;
          const layerRect = deskIconLayer.getBoundingClientRect();
          drag = {
            icon,
            pointerId: "touch-" + touch.identifier,
            startX: touch.clientX,
            startY: touch.clientY,
            offsetX: touch.clientX - icon.getBoundingClientRect().left,
            offsetY: touch.clientY - icon.getBoundingClientRect().top,
            layerRect,
          };
          moved = false;
        },
        { passive: true },
      );
      addEventListener(
        "touchmove",
        (event) => {
          if (!drag || !drag.icon.isConnected) return;
          const touch = event.touches[0];
          if (!touch) return;
          onIconMove({
            clientX: touch.clientX,
            clientY: touch.clientY,
            pointerId: drag.pointerId,
          });
        },
        { passive: true },
      );
      addEventListener("touchend", () => onIconUp({ pointerId: drag && drag.pointerId }), { passive: true });
      addEventListener("touchcancel", () => onIconUp({ pointerId: drag && drag.pointerId }), { passive: true });
    }

    deskIconLayer.querySelectorAll(".desk-icon").forEach((icon) => {
      icon.addEventListener("click", (e) => {
        if (icon._suppressClick) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        deskIconLayer
          .querySelectorAll(".desk-icon")
          .forEach((i) => i.classList.remove("selected"));
        icon.classList.add("selected");
        /* Touch has no dblclick, so a double-tap opens the item. */
        if (e.pointerType === "touch" || e.detail === 0) {
          const now = Date.now();
          if (icon._lastTap && now - icon._lastTap < 400) {
            icon._lastTap = 0;
            openDesktopItem(icon);
            return;
          }
          icon._lastTap = now;
        }
      });
      icon.addEventListener("dblclick", (e) => {
        if (icon._suppressClick) {
          e.preventDefault();
          return;
        }
        e.stopPropagation();
        openDesktopItem(icon);
      });
    });
  }

  function openDesktopItem(icon) {
    /* A built-in app shortcut launches that app. */
    if (icon.dataset.app) {
      const id = icon.dataset.app;
      /* "This PC" is the virtual root, addressed as the empty path. */
      if (id === "pc") return openExplorerAt([]);
      return launchApp(id);
    }
    const name = icon.dataset.name;
    const path = [...fileSystem.DESKTOP_PATH, name];
    const node = fileSystem.getNode(path);
    if (node && node.kind === "folder") return openExplorerAt(path);
    if (node) return openFileNode(path, node);
  }

  /* A file in the FS opens in the app that makes sense for it. */
  function openFileNode(path, node) {
    if (/\.(txt|md|log|ini|csv|json)$/i.test(node.name)) {
      launchApp("notepad");
      const win = document.querySelector('.window[data-app="notepad"]');
      const ta = win && win.querySelector(".app-notepad");
      if (ta) {
        ta.value = node.content || "";
        win._fsFilePath = [...path];
        win.querySelector("#np-name").value = node.name;
        /* Protected system documents (e.g. About_Developer.txt) open
           view-only: the textarea is locked and the toolbar shows a
           “Read-Only Document” indicator instead of the edit actions. */
        if (typeof win._setReadOnly === "function") win._setReadOnly(!!node.readOnly);
      }
      recordRecentFile(path, "opened");
      return;
    }
    /* Images open natively in Photos, pre-selected to the file. */
    if (/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(node.name)) {
      launchApp("photos");
      const win = document.querySelector('.window[data-app="photos"]');
      if (win && typeof win._openPhotoByName === "function") win._openPhotoByName(node.name);
      recordRecentFile(path, "opened");
      return;
    }
    /* Audio / video open natively in Media Player, pre-selected. */
    if (/\.(mp3|wav|m4a|ogg|aac|flac|mp4|webm|mov|avi|mkv)$/i.test(node.name)) {
      launchApp("music");
      const win = document.querySelector('.window[data-app="music"]');
      if (win && typeof win._openTrackByName === "function") win._openTrackByName(node.name);
      recordRecentFile(path, "opened");
      return;
    }
    /* Anything else opens its containing folder so the user sees it. */
    openExplorerAt(path.slice(0, -1), path[path.length - 1]);
  }

  /* ============================================================
   REAL LOCAL FILE IMPORT BRIDGE
   Reads real files picked from the user's machine (via <input type=file>)
   and writes them into the VFS. Binary media is stored as a data-URL so
   it survives the localStorage round-trip and can be replayed natively
   by Photos / Media Player; text is stored as plain UTF-8 content.
   ============================================================ */
  const IMPORT_ACCEPT = /\.[a-z0-9]+$/i;
  const TEXT_IMPORT_EXT = /\.(txt|md|log|ini|csv|json)$/i;
  const IMAGE_IMPORT_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
  const AUDIO_IMPORT_EXT = /\.(mp3|wav|m4a|ogg|aac|flac)$/i;
  const VIDEO_IMPORT_EXT = /\.(mp4|webm|mov|avi|mkv)$/i;

  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });
  }
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  /* Import an array of File objects into `dirPath`. Returns a summary. */
  async function importLocalFiles(files, dirPath) {
    const list = [...(files || [])];
    if (!list.length) return { imported: 0, skipped: 0 };
    let imported = 0;
    let skipped = 0;
    for (const file of list) {
      const name = file.name || "imported";
      if (!IMPORT_ACCEPT.test(name)) {
        skipped++;
        continue;
      }
      try {
        let content = "";
        if (TEXT_IMPORT_EXT.test(name)) {
          content = await readFileAsText(file);
        } else if (
          IMAGE_IMPORT_EXT.test(name) ||
          AUDIO_IMPORT_EXT.test(name) ||
          VIDEO_IMPORT_EXT.test(name)
        ) {
          /* Preserve a non-SVG binary file as a data-URL; SVG is text. */
          content = /\.svg$/i.test(name) ? await readFileAsText(file) : await readFileAsDataUrl(file);
        } else {
          content = await readFileAsText(file);
        }
        const finalName = fileSystem.uniqueName(dirPath, name.replace(/\.[^.]+$/, ""), (name.match(/\.[^.]+$/) || [""])[0]);
        fileSystem.addFile(dirPath, {
          name: finalName,
          content,
          size: file.size || content.length,
          type: (name.match(/\.([^.]+)$/) || [null, "txt"])[1].toLowerCase(),
          modified: nowStamp(),
        });
        /* Server mode: also stream the original bytes straight to disk so
           large binaries aren't limited by localStorage / IndexedDB. */
        if (OS_STORE.api && osIsManagedPath(dirPath)) {
          const rel = [...osRelFromNodePath(dirPath).split("/").filter(Boolean), finalName].join("/");
          fetch(OS_STORE.apiBase + "write?path=" + encodeURIComponent(rel), {
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream" },
            body: file,
          }).catch((error) => console.warn("OsStorage: upload write failed", rel, error));
        }
        imported++;
      } catch (error) {
        console.warn("Could not import", name, error);
        skipped++;
      }
    }
    return { imported, skipped };
  }

  /* Collect file nodes matching an extension regex, walking the tree.
     `preferredPaths` are visited first so the natural folders lead. */
  function collectFilesByExt(re, preferredPaths = []) {
    const seen = new Set();
    const out = [];
    const add = (node) => {
      if (!node || node.kind !== "file") return;
      const key = node.name + "::" + (node.size || 0);
      if (seen.has(key) || !re.test(node.name)) return;
      seen.add(key);
      out.push(node);
    };
    preferredPaths.forEach((p) => {
      const dir = fileSystem.getNode(p);
      (dir && dir.children ? dir.children : []).forEach(add);
    });
    const walk = (node) => {
      if (!node) return;
      if (node.kind === "file") {
        add(node);
        return;
      }
      (node.children || []).forEach(walk);
    };
    walk(fileSystem.root);
    return out;
  }

  /* Resolve a usable background-image source for an image file node.
     Real stored content (data-URL) wins; otherwise a deterministic SVG
     placeholder is generated so sample Pictures still work. */
  function fileSystemImageSrc(node) {
    if (!node || node.kind !== "file") return null;
    /* A disk-served image (server mode) is referenced by URL directly. */
    if (node.content) {
      if (/^\/api\/fs\//.test(node.content)) {
        const osNode = fileSystem.getNode(osRootPath());
        const rel = (function findRel(n, base) {
          for (const child of n.children || []) {
            const childRel = base ? `${base}/${child.name}` : child.name;
            if (child === node) return childRel;
            if (child.kind === "folder") {
              const hit = findRel(child, childRel);
              if (hit) return hit;
            }
          }
          return null;
        })(osNode || { children: [] }, "");
        return rel ? node.content + (node.content.includes("?") ? "&" : "?") + "v=" + encodeURIComponent(node.modified || "") : node.content;
      }
      return node.content;
    }
    if (!/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(node.name)) return null;
    const hue = [...node.name].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
    const start = `hsl(${hue}, 70%, 42%)`;
    const end = `hsl(${(hue + 60) % 360}, 75%, 26%)`;
    return `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient></defs><rect width="1280" height="720" fill="url(#g)"/><circle cx="980" cy="170" r="110" fill="#fff" fill-opacity=".8"/><path d="M0 590 340 250l228 224 172-140 540 396H0z" fill="#0b1730" fill-opacity=".5"/></svg>`,
    )}`;
  }

  fileSystem.subscribe(renderDesktop);
  renderDesktop();
  /* Now that the file system (and iconForFile) exist, paint the
     Recommended section from any stored recent-file history. */
  renderRecommended();

  /* ============================================================
     OSSTORAGE BOOT
     Detect the local disk server, then merge the real OsStorage tree
     (server mode) or the manifest-seeded IndexedDB mirror (static mode)
     into the VFS. Runs after seedDesktop() so shortcut icons are kept.
     ============================================================ */
  (async function bootOsStorage() {
    try {
      await osProbeServer();
      if (!OS_STORE.api) {
        try {
          await osSeedFromManifest();
        } catch (error) {
          console.warn("OsStorage: manifest seed skipped.", error);
        }
      }
      await osRefreshFromSource();
      await osHydrateContents();
    } catch (error) {
      console.warn("OsStorage boot failed; using the in-memory tree.", error);
    }
  })();

  /* ============================================================
   WINDOWS 11 CONTEXT MENU
   One menu instance serves both the desktop and Explorer. The
   target is decided from the event's composed path, so a
   right-click on a file, on empty folder space, and on the bare
   desktop all produce the right item set.
   ============================================================ */
  const ctxMenu = $("ctx-menu");
  let ctxState = null; /* { path, targetNode, kind } */

  /* Which FS folder a right-click at `e` is acting on. */
  function contextTarget(e) {
    const inExplorer = e.target.closest && e.target.closest(".app-explorer");
    if (inExplorer) {
      const path = inExplorer._fsPath ? inExplorer._fsPath() : [];
      const item = e.target.closest(".exp-item");
      return {
        scope: "explorer",
        host: inExplorer,
        dirPath: path,
        itemName: item ? item.dataset.name : null,
      };
    }
    const icon = e.target.closest && e.target.closest(".desk-icon");
    return {
      scope: "desktop",
      host: null,
      dirPath: fileSystem.DESKTOP_PATH,
      itemName: icon ? icon.dataset.name || null : null,
      isThisPC: !!(icon && icon.dataset.app === "pc"),
    };
  }

  const ctxItem = (id, label, icon, opts = {}) =>
    `<div class="ctx-item${opts.disabled ? " disabled" : ""}" data-ctx="${id}"${
      opts.noop ? ' data-noop="1"' : ""
    }>${icon ? `<span class="ctx-ico">${icon}</span>` : '<span class="ctx-ico"></span>'}<span>${label}</span>${
      opts.submenu ? '<span class="ctx-arrow">›</span>' : ""
    }</div>`;
  const CTX_SEP = `<div class="ctx-sep"></div>`;

  const ICO = {
    view: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>`,
    sort: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 4h10M3 8h7M3 12h4" stroke-linecap="round"/></svg>`,
    refresh: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8a5 5 0 1 1-1.7-3.8M13 2.5V6h-3.5"/></svg>`,
    new: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M8 3v10M3 8h10" stroke-linecap="round"/></svg>`,
    personalize: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M8 2l1.6 3.3 3.6.5-2.6 2.6.6 3.6L8 10.3 4.8 12l.6-3.6L2.8 5.8l3.6-.5z"/></svg>`,
    display: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="3" width="12" height="8" rx="1"/><path d="M6 13h4M8 11v2" stroke-linecap="round"/></svg>`,
    open: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3 13V3h4l1.5 2H13v8z"/></svg>`,
    del: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5 5 13h6l.5-8.5"/></svg>`,
    rename: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3 13h10M6 11l6-6 1.5 1.5-6 6H6V11z"/></svg>`,
    down: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v7M5 8.5 8 11.5l3-3M3.5 13h9"/></svg>`,
    wallpaper: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="3" width="12" height="9" rx="1"/><circle cx="5.5" cy="6" r="1.2"/><path d="M2.5 11.5 6 8l2.5 2.5L11 8l2.5 3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    terminal: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M4.5 6l2.5 2-2.5 2M8.5 10h3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    recycle: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5 5 13h6l.5-8.5"/></svg>`,
  };

  function buildCtxMenu(state) {
    const rows = [];

    if (state.itemName && !state.isThisPC) {
      /* Item menu */
      rows.push(ctxItem("open", "Open", ICO.open));
      /* Image files can be promoted straight to the desktop background. */
      if (/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(state.itemName)) {
        rows.push(ctxItem("set-wallpaper", "Set as Desktop Background", ICO.wallpaper));
      }
      rows.push(ctxItem("download", "Download a copy", ICO.down));
      rows.push(CTX_SEP);
      rows.push(ctxItem("rename", "Rename", ICO.rename));
      rows.push(ctxItem("delete", "Delete", ICO.del));
      rows.push(CTX_SEP);
    } else {
      /* Background menu */
      rows.push(ctxItem("view", "View", ICO.view, { submenu: true }));
      rows.push(ctxItem("sort", "Sort by", ICO.sort, { submenu: true }));
      if (state.scope === "desktop") {
        rows.push(ctxItem("auto-arrange", "Auto arrange icons", ICO.view));
      }
      rows.push(ctxItem("refresh", "Refresh", ICO.refresh));
      rows.push(CTX_SEP);
      rows.push(ctxItem("new", "New", ICO.new, { submenu: true }));
      rows.push(CTX_SEP);
    }

    if (state.scope === "desktop") {
      rows.push(ctxItem("terminal-here", "Open Command Prompt Here", ICO.terminal));
    }
    rows.push(ctxItem("personalize", "Personalize", ICO.personalize));
    rows.push(ctxItem("display", "Display settings", ICO.display));

    return `<div class="ctx-list">${rows.join("")}</div>`;
  }

  /* The cascading submenu shown to the right of View / Sort / New. */
  function buildSubmenu(id, state) {
    if (id === "view") {
      const cur = state.host && state.host._fsViewState ? state.host._fsViewState() : "medium";
      return [
        ["view-large", "Large icons", cur === "large"],
        ["view-medium", "Medium icons", cur === "medium"],
        ["view-small", "Small icons", cur === "small"],
      ]
        .map(
          ([k, l, on]) =>
            `<div class="ctx-item" data-ctx="${k}"><span class="ctx-ico">${on ? "●" : ""}</span><span>${l}</span></div>`,
        )
        .join("");
    }
    if (id === "sort") {
      /* On the desktop the cascade offers the Windows system-priority order
         as well as the Explorer-style name / type / size / date keys. */
      if (state.scope === "desktop") {
        return [
          ["sort-name", "Name", desktopSortMode === "name"],
          ["sort-type", "Type", desktopSortMode === "type"],
          ["sort-priority", "Priority (System)", desktopSortMode === "priority"],
          ["sort-size", "Size", false],
          ["sort-date", "Date modified", false],
        ]
          .map(
            ([k, l, on]) =>
              `<div class="ctx-item" data-ctx="${k}"><span class="ctx-ico">${on ? "●" : ""}</span><span>${l}</span></div>`,
          )
          .join("");
      }
      const cur = state.host && state.host._fsSortState ? state.host._fsSortState() : "name";
      return [
        ["sort-name", "Name", cur === "name"],
        ["sort-size", "Size", cur === "size"],
        ["sort-date", "Date modified", cur === "date"],
      ]
        .map(
          ([k, l, on]) =>
            `<div class="ctx-item" data-ctx="${k}"><span class="ctx-ico">${on ? "●" : ""}</span><span>${l}</span></div>`,
        )
        .join("");
    }
    if (id === "new") {
      return [
        `<div class="ctx-item" data-ctx="new-folder"><span class="ctx-ico">📁</span><span>New Folder</span></div>`,
        `<div class="ctx-item" data-ctx="new-text"><span class="ctx-ico">📄</span><span>New Text Document</span></div>`,
      ].join("");
    }
    return "";
  }

  function openCtxMenu(x, y, state) {
    ctxState = state;
    ctxMenu.classList.remove("hidden", "sub-open");
    ctxMenu.innerHTML = buildCtxMenu(state);
    ctxMenu.setAttribute("aria-hidden", "false");

    /* Measure the menu plus its tallest cascade, then clamp inside the
       viewport. Measuring only the main menu is not enough: the submenu
       hangs to the right and can push the whole thing past the taskbar,
       where the taskbar (z-index 9999) swallows the clicks. */
    ctxMenu.style.left = "0px";
    ctxMenu.style.top = "0px";
    const r = ctxMenu.getBoundingClientRect();

    /* Worst-case submenu footprint for the rows that have one. */
    let extraW = 0;
    let extraH = 0;
    if (ctxMenu.querySelector('.ctx-item[data-ctx="view"], .ctx-item[data-ctx="sort"], .ctx-item[data-ctx="new"]')) {
      extraW = 196;
      extraH = 132; /* three submenu rows + padding */
    }

    const taskbarH = typeof window.__taskbarHeight === "function" ? window.__taskbarHeight() : 48;
    const limitX = innerWidth - 8;
    const limitY = innerHeight - taskbarH - 8;

    const totalW = r.width + extraW;
    const totalH = r.height;

    let left = x;
    let top = y;
    if (left + totalW > limitX) left = Math.max(8, limitX - totalW);
    if (top + Math.max(totalH, extraH) > limitY) top = Math.max(8, limitY - Math.max(totalH, extraH));

    ctxMenu.style.left = left + "px";
    ctxMenu.style.top = top + "px";
  }

  function closeCtxMenu() {
    ctxMenu.classList.add("hidden");
    ctxMenu.classList.remove("sub-open");
    ctxMenu.setAttribute("aria-hidden", "true");
    ctxMenu.innerHTML = "";
    ctxState = null;
  }

  /* Hover-open the cascades, exactly like the real shell. */
  ctxMenu.addEventListener("mouseover", (e) => {
    const row = e.target.closest(".ctx-item");
    if (!row || !ctxState) return;
    const id = row.dataset.ctx;
    if (["view", "sort", "new"].includes(id)) {
      const r = row.getBoundingClientRect();
      const menuBox = ctxMenu.getBoundingClientRect();
      let sub = ctxMenu.querySelector(".ctx-sub");
      if (!sub) {
        sub = document.createElement("div");
        sub.className = "ctx-sub";
        ctxMenu.appendChild(sub);
      }
      sub.dataset.for = id;
      sub.innerHTML = buildSubmenu(id, ctxState);

      /* Flip the cascade to the left when it would run off the right edge. */
      const SUB_W = 196;
      const opensRight = menuBox.right + SUB_W <= innerWidth - 8;
      sub.style.left = opensRight ? r.width - 6 + "px" : -(SUB_W - 6) + "px";
      sub.style.top = r.top - menuBox.top + "px";
      ctxMenu.classList.add("sub-open");
    } else if (e.target.closest(".ctx-sub")) {
      /* Moving INTO the open cascade must not close it — otherwise the
         user can never reach the submenu items. */
    } else {
      ctxMenu.classList.remove("sub-open");
    }
  });

  ctxMenu.addEventListener("click", (e) => {
    const row = e.target.closest(".ctx-item");
    if (!row || !ctxState) return;
    const id = row.dataset.ctx;
    const state = ctxState;
    handleCtxAction(id, state);
  });

  function handleCtxAction(id, state) {
    const host = state.host;
    const dirPath = state.dirPath;

    /* --- view / sort --- */
    if (id.startsWith("view-")) {
      const size = id.split("-")[1];
      if (host && host._fsSetView) host._fsSetView(size);
      else desktopViewSize = size, renderDesktop();
      closeCtxMenu();
      return;
    }
    if (id.startsWith("sort-")) {
      const key = id.split("-")[1];
      /* Desktop sort keys drive the local auto-arrange, not Explorer's. */
      if (state.scope === "desktop") {
        if (key === "name" || key === "type" || key === "priority") {
          playUISound("window");
          rearrangeDesktopIcons(key);
        }
        closeCtxMenu();
        return;
      }
      if (host && host._fsSetSort) host._fsSetSort(key);
      closeCtxMenu();
      return;
    }
    /* --- auto arrange: snap every icon back into the column grid --- */
    if (id === "auto-arrange") {
      playUISound("window");
      rearrangeDesktopIcons();
      closeCtxMenu();
      return;
    }
    if (id === "view" || id === "sort" || id === "new") return; /* submenu parents */

    /* --- refresh: real re-read plus a visible pulse --- */
    if (id === "refresh") {
      playUISound("window");
      flashRefresh(host || desktop);
      if (host && host._fsRender) host._fsRender();
      else renderDesktop();
      closeCtxMenu();
      return;
    }

    /* --- new folder / text document --- */
    if (id === "new-folder") {
      const name = fileSystem.uniqueName(dirPath, "New folder");
      const made = fileSystem.addFolder(dirPath, name);
      if (made && made.error) {
        notify("A file or folder with that name already exists.");
      } else {
        selectAfterCreate("folder", name);
      }
      closeCtxMenu();
      return;
    }
    if (id === "new-text") {
      const name = fileSystem.uniqueName(dirPath, "New Text Document", ".txt");
      fileSystem.addFile(dirPath, { name, content: "" });
      selectAfterCreate("file", name);
      closeCtxMenu();
      return;
    }

    /* --- item actions --- */
    const itemPath = state.itemName ? [...dirPath, state.itemName] : null;

    if (id === "open" && itemPath) {
      const node = fileSystem.getNode(itemPath);
      if (node) {
        if (node.kind === "folder") openExplorerAt(itemPath);
        else openFileNode(itemPath, node);
      }
      closeCtxMenu();
      return;
    }
    if (id === "download" && itemPath) {
      const node = fileSystem.getNode(itemPath);
      if (node && node.kind === "file") {
        fileSystem.download(node.name, {
          size: node.size,
          content: node.content,
          type: node.type,
        });
        notify(`“${node.name}” was saved to Downloads.`);
      } else if (node) {
        /* Folders are copied as a stub entry so it still lands in Downloads. */
        fileSystem.download(node.name + ".zip", { size: 20480, type: "zip" });
        notify(`“${node.name}” was compressed and saved to Downloads.`);
      }
      closeCtxMenu();
      return;
    }
    if (id === "set-wallpaper" && itemPath) {
      const node = fileSystem.getNode(itemPath);
      if (node && node.kind === "file") {
        /* The stored content is a data-URL for real images; SVG placeholders
           (used by the sample Pictures) are promoted directly too. */
        const src = node.content || fileSystemImageSrc(node);
        if (src) {
          window.shellSetWallpaperFromFile(src, node.name);
          notify(`Desktop background set to “${node.name}”.`);
        } else {
          notify("That image has no preview to use as a background.");
        }
      }
      closeCtxMenu();
      return;
    }
    if (id === "delete" && itemPath) {
      if (softDelete(itemPath, state.scope === "explorer" ? "File Explorer" : "Desktop")) {
        notify(`“${state.itemName}” was moved to the Recycle Bin.`);
        if (state.scope === "desktop") renderDesktop();
      }
      closeCtxMenu();
      return;
    }
    if (id === "rename" && itemPath) {
      const node = fileSystem.getNode(itemPath);
      const next = prompt("Rename to:", node ? node.name : "");
      if (next && next.trim() && next !== node.name) fileSystem.rename(itemPath, next.trim());
      closeCtxMenu();
      return;
    }

    /* --- settings shortcuts --- */
    if (id === "personalize") {
      openSettingsPage("personalization");
      closeCtxMenu();
      return;
    }
    if (id === "display") {
      openSettingsPage("display");
      closeCtxMenu();
      return;
    }
    if (id === "terminal-here") {
      launchApp("terminal");
      const termWin = document.querySelector('.window[data-app="terminal"]');
      if (termWin && typeof termWin._cdTerminal === "function") {
        termWin._cdTerminal(dirPath);
      }
      closeCtxMenu();
      return;
    }

    closeCtxMenu();
  }

  /* Highlight the freshly created item so the user sees what happened. */
  function selectAfterCreate(kind, name) {
    requestAnimationFrame(() => {
      const sel =
        ctxState && ctxState.scope === "explorer"
          ? `.app-explorer .exp-item[data-name="${name}"]`
          : `.desk-icon[data-name="${name}"]`;
      const el = document.querySelector(sel);
      if (el) {
        el.classList.add("selected");
        el.scrollIntoView({ block: "nearest" });
      }
    });
  }

  /* Global right-click interception: desktop + File Explorer only. */
  document.addEventListener("contextmenu", (e) => {
    const onDesktop = e.target.closest("#desktop") && !e.target.closest("#taskbar");
    const inExplorer = e.target.closest(".app-explorer");
    /* Let the native menu through inside text fields and the game frame. */
    if (e.target.closest("input, textarea, .mc-frame, #start-menu, .popup")) return;
    if (!onDesktop && !inExplorer) return;

    e.preventDefault();
    openCtxMenu(e.clientX, e.clientY, contextTarget(e));
  });

  /* Dismiss on outside click, scroll, Escape, or window blur. */
  document.addEventListener("mousedown", (e) => {
    if (!ctxMenu.classList.contains("hidden") && !e.target.closest("#ctx-menu")) {
      closeCtxMenu();
    }
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeCtxMenu();
  });
  addEventListener("blur", closeCtxMenu);
  addEventListener("resize", closeCtxMenu);

  /* A tiny toast used for delete/save feedback. */
  let toastEl = null;
  function notify(msg) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.id = "shell-toast";
      desktop.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }
  window.shellNotify = notify;

  /* ============================================================
     LIVE TOAST NOTIFICATION ENGINE
     ------------------------------------------------------------
     Windows 11-style acrylic cards that slide in at the bottom-right
     (above the taskbar tray) and stack. Each toast has an icon, title
     and body, auto-dismisses after a few seconds, and can be clicked to
     dismiss early. `shellToast({ title, body, icon })` is the public API.
     ============================================================ */
  const toastHost = $("toast-host");
  function shellToast({ title, body, icon = "🔔", timeout = 4200 } = {}) {
    if (!toastHost) return;
    const card = document.createElement("div");
    card.className = "toast";
    card.innerHTML = `
      <span class="toast-ico">${icon}</span>
      <div class="toast-text">
        ${title ? `<div class="toast-title">${escapeHtml(title)}</div>` : ""}
        ${body ? `<div class="toast-body">${escapeHtml(body)}</div>` : ""}
      </div>
      <button class="toast-close" aria-label="Dismiss">×</button>`;
    toastHost.appendChild(card);
    /* Cap the stack so a burst of events never floods the screen. */
    while (toastHost.children.length > 4) toastHost.firstElementChild.remove();
    requestAnimationFrame(() => card.classList.add("show"));
    const dismiss = () => {
      card.classList.remove("show");
      card.classList.add("hide");
      setTimeout(() => card.remove(), 260);
    };
    const timer = setTimeout(dismiss, timeout);
    card.querySelector(".toast-close").addEventListener("click", (e) => {
      e.stopPropagation();
      clearTimeout(timer);
      dismiss();
    });
    card.addEventListener("click", () => {
      clearTimeout(timer);
      dismiss();
    });
    return card;
  }
  window.shellToast = shellToast;

  /* ============================================================
     LOCK SCREEN + UNIFIED SYSTEM TRANSITIONS
     ============================================================ */
  const lockScreen = $("lock-screen");
  let powerActionTimer;
  let powerState = "idle";

  function tickLockClock() {
    const now = new Date();
    const time = $("lock-time");
    const date = $("lock-date");
    if (time) time.textContent = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (date) date.textContent = now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  }

  function lockSystem() {
    if (!lockScreen || powerState !== "idle") return;
    clearTimeout(bootTimer);
    powerState = "locking";
    closePopups();
    showSystemTransition("Locking...");
    powerActionTimer = setTimeout(() => {
      tickLockClock();
      lockScreen.classList.remove("hidden", "unlocking");
      requestAnimationFrame(() => lockScreen.classList.add("shown"));
      bootScreen.classList.add("away");
      powerState = "idle";
      powerActionTimer = setTimeout(() => {
        if (powerState === "idle") bootScreen.classList.add("gone");
      }, BOOT_FADE_MS);
    }, 950);
  }

  function unlockSystem() {
    if (!lockScreen || lockScreen.classList.contains("hidden")) return;
    lockScreen.classList.add("unlocking");
    lockScreen.classList.remove("shown");
    setTimeout(() => lockScreen.classList.add("hidden"), 420);
  }

  if (lockScreen) {
    const swipe = $("lock-swipe");
    if (swipe) swipe.addEventListener("click", unlockSystem);
    /* Swipe-up gesture (pointer + touch) anywhere on the sheet unlocks. */
    let swipeStartY = null;
    const beginSwipe = (y) => { swipeStartY = y; };
    const endSwipe = (y) => {
      if (swipeStartY == null) return;
      if (swipeStartY - y > 60) unlockSystem();
      swipeStartY = null;
    };
    lockScreen.addEventListener("pointerdown", (e) => beginSwipe(e.clientY));
    lockScreen.addEventListener("pointerup", (e) => endSwipe(e.clientY));
    lockScreen.addEventListener("touchstart", (e) => e.touches[0] && beginSwipe(e.touches[0].clientY), { passive: true });
    lockScreen.addEventListener("touchend", (e) => {
      const t = e.changedTouches && e.changedTouches[0];
      if (t) endSwipe(t.clientY);
    }, { passive: true });
    addEventListener("keydown", (e) => {
      if (!lockScreen.classList.contains("hidden") && (e.key === "Escape" || e.key === "Enter" || e.key === " ")) unlockSystem();
    });
    setInterval(() => {
      if (!lockScreen.classList.contains("hidden")) tickLockClock();
    }, 1000);
  }

  function powerOn() {
    if (powerState !== "off") return;
    powerState = "powering-on";
    clearTimeout(powerActionTimer);
    desktop.classList.remove("powering-down");
    showBootManager();
    bootScreen.classList.remove("powered-off", "transition-blackout", "away", "gone");
    powerState = "idle";
  }

  bootScreen.addEventListener("click", () => {
    if (powerState === "off") powerOn();
  });
  bootScreen.addEventListener("keydown", (event) => {
    if (powerState !== "off" || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    event.stopPropagation();
    powerOn();
  });

  function runPowerAction(kind) {
    if (!bootScreen) { location.reload(); return; }
    if (powerState !== "idle") return;
    powerState = kind;
    clearTimeout(bootTimer);
    clearTimeout(powerActionTimer);
    closePopups();

    if (kind === "shutdown") {
      desktop.classList.add("powering-down");
      powerActionTimer = setTimeout(() => {
        if (powerState !== "shutdown") return;
        showSystemTransition("Shutting down...");
        powerActionTimer = setTimeout(() => {
          if (powerState !== "shutdown") return;
          powerState = "off";
          bootScreen.classList.add("powered-off");
          bootScreen.setAttribute("aria-label", "Click anywhere to power on");
          bootScreen.tabIndex = 0;
          bootScreen.focus();
        }, 2500);
      }, 400);
    } else if (kind === "restart") {
      powerState = "restart";
      desktop.classList.remove("powering-down");
      showSystemTransition("Restarting...");
      powerActionTimer = setTimeout(() => {
        if (powerState !== "restart") return;
        bootScreen.classList.add("transition-blackout");
        powerActionTimer = setTimeout(() => {
          if (powerState !== "restart") return;
          powerState = "idle";
          startBootSequence("Please wait...");
        }, 250);
      }, 2500);
    } else if (kind === "sleep") {
      showSystemTransition("Going to sleep...");
      powerActionTimer = setTimeout(() => {
        if (powerState !== "sleep") return;
        powerState = "idle";
        bootScreen.classList.add("away");
        powerActionTimer = setTimeout(() => {
          if (powerState === "idle") bootScreen.classList.add("gone");
        }, BOOT_FADE_MS);
      }, 2500);
    } else {
      powerState = "idle";
      location.reload();
    }
  }
  window.shellLock = lockSystem;
  window.shellPower = runPowerAction;

  /* Clicking bare desktop deselects. */
  desktop.addEventListener("click", () => {
    document
      .querySelectorAll(".desk-icon")
      .forEach((i) => i.classList.remove("selected"));
  });

  function contentExplorer() {
    /* Each sidebar entry carries the real path it opens, so navigation is
       driven by the file system rather than by magic string ids. The user
       folders point straight into the real OsStorage directory. */
    const side = [
      ["Desktop", EXP_ICONS.monitor, fileSystem.DESKTOP_PATH],
      ["Downloads", EXP_ICONS.folder, fileSystem.DOWNLOADS_PATH],
      ["Documents", EXP_ICONS.folder, fileSystem.DOCUMENTS_PATH],
      ["Pictures", EXP_ICONS.folder, fileSystem.PICTURES_PATH],
      ["Music", EXP_ICONS.folder, fileSystem.MUSIC_PATH],
      ["OsStorage", EXP_ICONS.drive, [OS_STORE.name]],
      ["Local Disk (C:)", EXP_ICONS.drive, ["C:"]],
      ["This PC", EXP_ICONS.pc, []],
    ]
      .map(
        ([label, icon, path]) =>
          `<div class="exp-nav-item" data-path='${JSON.stringify(path)}' title="${label}">${icon}<span>${label}</span></div>`,
      )
      .join("");
    return `<div class="app-explorer">
      <div class="exp-cmdbar">
        <button class="exp-cmd" title="New Folder" data-exp-action="new-folder"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M8 3v10M3 8h10" stroke-linecap="round"/></svg><span>New Folder</span></button>
        <span class="exp-cmd-sep"></span>
        <button class="exp-cmd" title="Cut" data-exp-action="cut"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="4.5" cy="12" r="2"/><circle cx="11.5" cy="12" r="2"/><path d="M5.5 10.5 11 2M10.5 10.5 5 2"/></svg><span>Cut</span></button>
        <button class="exp-cmd" title="Copy" data-exp-action="copy"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="5" y="5" width="8" height="9" rx="1"/><path d="M11 5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v7"/></svg><span>Copy</span></button>
        <button class="exp-cmd" title="Paste" data-exp-action="paste"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="3" y="3" width="10" height="11" rx="1"/><path d="M6 3V1.8h4V3"/></svg><span>Paste</span></button>
        <button class="exp-cmd" title="Rename" data-exp-action="rename"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3 13h10M6 11l6-6 1.5 1.5-6 6H6V11z"/></svg><span>Rename</span></button>
        <button class="exp-cmd" title="Delete" data-exp-action="delete"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5 5 13h6l.5-8.5"/></svg><span>Delete</span></button>
        <span class="exp-cmd-sep"></span>
        <button class="exp-cmd" title="Sort" data-exp-action="sort"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 4h10M3 8h7M3 12h4" stroke-linecap="round"/></svg><span>Sort</span></button>
        <button class="exp-cmd" title="View" data-exp-action="view"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg><span>View</span></button>
        <span class="exp-cmd-sep"></span>
        <button class="exp-cmd accent" title="Upload files from your computer" data-exp-action="upload"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 11V2M5 5l3-3 3 3M3 13h10"/></svg><span>Upload File</span></button>
      </div>
      <div class="exp-addrbar">
        <button class="exp-nav-btn" id="exp-back" title="Back" disabled><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3 5 8l5 5" /></svg></button>
        <button class="exp-nav-btn" id="exp-fwd" title="Forward" disabled><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3l5 5-5 5" /></svg></button>
        <button class="exp-nav-btn" id="exp-up" title="Up"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13 8 3l5 10M5.5 13h5" /></svg></button>
        <button class="exp-nav-btn" id="exp-refresh" title="Refresh"><svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8a5 5 0 1 1-1.7-3.8M13 2.5V6h-3.5" /></svg></button>
        <div class="exp-crumbs" id="exp-crumbs"></div>
        <input type="text" class="exp-search" placeholder="Search" spellcheck="false" />
      </div>
      <div class="exp-cols">
        <div class="exp-cols-main">
          <div class="exp-side">
            <div class="exp-side-label">Quick Access</div>
            ${side}
          </div>
          <div class="exp-main">
            <div id="exp-content"></div>
          </div>
        </div>
      </div>
      <div class="exp-statusbar"><span id="exp-status">8 items</span></div>
    </div>`;
  }
  function contentRegistryEditor() {
    return `<div class="app-regedit">
      <div class="regedit-menu"><button type="button" data-reg-action="file">File</button><button type="button" data-reg-action="edit">Edit</button><button type="button" data-reg-action="view">View</button><button type="button" data-reg-action="help">Help</button></div>
      <div class="regedit-toolbar">
        <button type="button" class="regedit-nav-button" data-reg-action="back" title="Back" aria-label="Back">‹</button>
        <button type="button" class="regedit-nav-button" data-reg-action="up" title="Go up" aria-label="Go up">↑</button>
        <label for="regedit-address">Computer</label>
        <input id="regedit-address" class="regedit-address" type="text" spellcheck="false" aria-label="Registry path">
        <button type="button" data-reg-action="add-key">New Key</button>
        <button type="button" data-reg-action="add-value">New Value</button>
        <button type="button" data-reg-action="reset">Reset</button>
      </div>
      <div class="regedit-main">
        <div class="regedit-tree-pane" role="tree" aria-label="Registry keys"></div>
        <div class="regedit-splitter" role="separator" aria-orientation="vertical" aria-label="Resize registry panes" tabindex="0"></div>
        <div class="regedit-values-pane">
          <div class="regedit-values-path"></div>
          <div class="regedit-values-scroll">
            <table class="regedit-values-table">
              <thead><tr><th>Name</th><th>Type</th><th>Data</th></tr></thead>
              <tbody></tbody>
            </table>
            <div class="regedit-empty hidden">This key contains no values.</div>
          </div>
          <div class="regedit-status" role="status" aria-live="polite"></div>
        </div>
      </div>
      <div class="regedit-modal hidden" role="presentation">
        <form class="regedit-dialog" role="dialog" aria-modal="true" aria-labelledby="regedit-dialog-title">
          <h2 id="regedit-dialog-title">Edit Registry Value</h2>
          <label class="regedit-form-field">Value name<input name="name" autocomplete="off" required></label>
          <label class="regedit-form-field">Value type<select name="type"><option>REG_SZ</option><option>REG_DWORD</option></select></label>
          <label class="regedit-form-field">Value data<input name="data" autocomplete="off"></label>
          <div class="regedit-dialog-error" role="alert"></div>
          <div class="regedit-dialog-actions"><button type="button" data-reg-action="cancel-dialog">Cancel</button><button type="submit" class="primary">OK</button></div>
        </form>
      </div>
    </div>`;
  }

  function contentTerminal() {
    return `<div class="app-terminal"><pre>Microsoft Windows [Version 11.0.2026]
(c) Microsoft Corporation. All rights reserved.

Type 'help' for a list of commands.

C:\\Users\\Local User&gt; </pre></div>`;
  }
  function contentNotepad() {
    return `<div class="app-notepad-wrap">
      <div class="np-toolbar">
        <button class="np-btn" id="np-save" title="Save to Documents">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M2.5 2.5h9L14 5v8.5H2.5z"/><path d="M5 2.5V6h6V2.5"/><rect x="4.5" y="9" width="7" height="4.5"/></svg>
          <span>Save</span>
        </button>
        <button class="np-btn" id="np-download" title="Save a copy to Downloads">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v7M5 6.5 8 9.5l3-3M3 13h10"/></svg>
          <span>Download</span>
        </button>
        <span class="np-readonly hidden" id="np-readonly" role="status">
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="3.5" y="7" width="9" height="6.5" rx="1.4"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>
          <span>Read-Only Document</span>
        </span>
        <input class="np-name" id="np-name" type="text" value="Untitled.txt" spellcheck="false" title="File name" />
      </div>
      <textarea class="app-notepad" placeholder="Type here…" spellcheck="false"></textarea>
    </div>`;
  }
  function contentCalculator() {
    const buttons = [
      ["AC", "clear-all", "utility"],
      ["C", "clear-entry", "utility"],
      ["⌫", "backspace", "utility"],
      ["÷", "operator", "operator"],
      ["7", "digit", ""], ["8", "digit", ""], ["9", "digit", ""], ["×", "operator", "operator"],
      ["4", "digit", ""], ["5", "digit", ""], ["6", "digit", ""], ["−", "operator", "operator"],
      ["1", "digit", ""], ["2", "digit", ""], ["3", "digit", ""], ["+", "operator", "operator"],
      ["±", "sign", "utility"], ["0", "digit", ""], [".", "decimal", ""], ["=", "equals", "equals"],
    ];
    return `<div class="app-calculator" aria-label="Calculator">
      <div class="calculator-display" role="status" aria-live="polite">0</div>
      <div class="calculator-grid">
        ${buttons.map(([label, action, kind]) =>
          `<button type="button" class="calc-key ${kind}" data-calc-action="${action}" data-calc-value="${label}" aria-label="${label === "⌫" ? "Backspace" : label}">${label}</button>`,
        ).join("")}
      </div>
    </div>`;
  }
  function contentCamera() {
    return `<div class="app-camera">
      <div class="camera-preview">
        <video class="camera-video" autoplay playsinline muted aria-label="Live camera preview"></video>
        <canvas class="camera-capture" hidden></canvas>
        <div class="camera-status" role="status">Waiting for camera permission…</div>
      </div>
      <div class="camera-controls">
        <button type="button" class="camera-shutter" data-camera-capture disabled>Take Photo</button>
      </div>
    </div>`;
  }
  function contentPhotos() {
    return `<div class="app-photos">
      <div class="photos-heading"><strong>Pictures</strong><span class="photos-count"></span></div>
      <div class="photos-grid"></div>
      <div class="photo-viewer hidden" aria-modal="true" role="dialog">
        <button type="button" class="photo-viewer-close" aria-label="Close viewer">×</button>
        <button type="button" class="photo-viewer-nav previous" aria-label="Previous photo">‹</button>
        <img alt="" />
        <button type="button" class="photo-viewer-nav next" aria-label="Next photo">›</button>
        <div class="photo-viewer-caption"></div>
      </div>
    </div>`;
  }
  function contentMediaPlayer() {
    return `<div class="app-media-player">
      <div class="media-heading"><strong>Media Player</strong><span data-media-title>Select a sample track</span></div>
      <div class="media-playback">
        <div class="media-audio-view">
          <div class="media-album-art">♫</div>
          <audio controls preload="metadata" aria-label="Audio playback"></audio>
        </div>
        <div class="media-video-view hidden">
          <video class="media-video-el hidden" controls playsinline aria-label="Video playback"></video>
          <canvas class="media-video-canvas" width="640" height="360" aria-label="Generated sample video"></canvas>
          <div class="media-video-controls">
            <button type="button" data-video-toggle aria-label="Pause sample video">Ⅱ</button>
            <input type="range" data-video-seek min="0" max="12" step="0.1" value="0" aria-label="Seek sample video">
            <span data-video-time>00:00 / 00:12</span>
          </div>
        </div>
        <div class="media-status" role="status">Choose a track to begin.</div>
      </div>
      <div class="media-track-list" aria-label="Sample media tracks"></div>
    </div>`;
  }
  const GOOGLE_LOGO = `<span class="google-wordmark" role="img" aria-label="Google"><span>G</span><span>o</span><span>o</span><span>g</span><span>l</span><span>e</span></span>`;

  function contentChrome() {
    const navBtn = (id, disabled, path, label) =>
      `<button class="chrome-nav" id="${id}" title="${label}" ${disabled ? "disabled" : ""}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg></button>`;
    return `<div class="app-chrome">
      <div class="chrome-toolbar">
        ${navBtn("chrome-back", true, "M15 5l-7 7 7 7", "Back")}
        ${navBtn("chrome-fwd", true, "M9 5l7 7-7 7", "Forward")}
        ${navBtn("chrome-refresh", false, "M20 11a8 8 0 1 0-2.34 6.34M20 5v6h-6", "Reload")}
        ${navBtn("chrome-home", false, "M4 11.5 12 4l8 7.5M6.5 10v10h11V10", "Home")}
        <!-- A real address bar. It shows a friendly label, never a raw
             local file path or blob/http URL. -->
        <div class="chrome-urlbar" id="chrome-urlbar">
          <svg class="chrome-lock" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="#5f6368" stroke-width="2"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
          <input id="chrome-url" type="text" spellcheck="false" autocomplete="off" value="" />
        </div>
      </div>
      <div class="chrome-view" id="chrome-view"></div>
    </div>`;
  }

  function chromeHomeView() {
    return `<div class="chrome-page chrome-home">
      <div class="chrome-logo">${GOOGLE_LOGO}</div>
      <div class="chrome-searchwrap">
        <svg class="chrome-search-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#9aa0a6" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4.5-4.5" stroke-linecap="round"/></svg>
        <input id="chrome-search" type="text" placeholder="Search Google or type a URL" autocomplete="off" spellcheck="false" />
      </div>
      <div class="chrome-btnrow">
        <button id="chrome-search-btn">Google Search</button>
        <button id="chrome-lucky-btn">I'm Feeling Lucky</button>
      </div>
    </div>`;
  }

  /* ============================================================
     GOOGLE SERP — a self-contained, dependency-free search engine.
     No network calls, no third-party search APIs: results are composed
     deterministically from the query, and a live web iframe is offered
     as an opt-in fallback instead of being fetched behind the scenes.
     ============================================================ */

  /* Sites that get a prominent "direct match" destination card. */
  const SERP_SITES = [
    {
      key: "youtube",
      match: /youtube(?:\.com)?|\bwatch\b|\bvideos?\b|\bclips?\b|\bplaylist\b/i,
      name: "YouTube",
      host: "www.youtube.com",
      glyph: "▶",
      blurb: "Enjoy the videos and music you love, upload original content, and share it all with friends, family, and the world.",
      action: "Watch on YouTube",
      kind: "video",
    },
    {
      key: "minecraft",
      match: /minecraft|\bmojang\b|\bcraft\b|\bblocky\b/i,
      name: "Minecraft",
      host: "www.minecraft.net",
      glyph: "⛏",
      blurb: "Explore infinite worlds and build everything from the simplest of homes to the grandest of castles.",
      action: "Play Minecraft",
      kind: "site",
    },
    {
      key: "google",
      match: /\bgoogle\b|\bgmail\b|\bsearch engine\b|\bgemini\b/i,
      name: "Google",
      host: "www.google.com",
      glyph: "G",
      blurb: "Search the world's information, including webpages, images, videos and more.",
      action: "Open Google",
      kind: "site",
    },
    {
      key: "facebook",
      match: /facebook|\bmeta\b|\bfb\b|\binstagram\b/i,
      name: "Facebook",
      host: "www.facebook.com",
      glyph: "f",
      blurb: "Log into Facebook to start sharing and connecting with your friends, family, and people you know.",
      action: "Open Facebook",
      kind: "site",
    },
    {
      key: "wikipedia",
      match: /wiki(?:pedia)?|\bencyclopedia\b/i,
      name: "Wikipedia",
      host: "en.wikipedia.org",
      glyph: "W",
      blurb: "The free encyclopedia that anyone can edit, with millions of articles in over 300 languages.",
      action: "Read on Wikipedia",
      kind: "site",
    },
    {
      key: "github",
      match: /github|\brepositor(?:y|ies)\b|\bopen source\b|\bgit\b/i,
      name: "GitHub",
      host: "github.com",
      glyph: "</>",
      blurb: "GitHub is where over 100 million developers shape the future of software, together.",
      action: "Browse GitHub",
      kind: "site",
    },
    {
      key: "maps",
      match: /\bmaps?\b|\bdirections\b|\bnear me\b|\blocation\b/i,
      name: "Google Maps",
      host: "maps.google.com",
      glyph: "📍",
      blurb: "Find local businesses, view maps and get driving directions in Google Maps.",
      action: "Open in Maps",
      kind: "site",
    },
    {
      key: "amazon",
      match: /amazon|\bshopping\b|\bbuy\b|\bprice\b|\bdeals?\b/i,
      name: "Amazon",
      host: "www.amazon.com",
      glyph: "🛒",
      blurb: "Free delivery on millions of items with Prime. Low prices across earth's biggest selection.",
      action: "Shop on Amazon",
      kind: "site",
    },
  ];

  /* Domains used to synthesise organic results, per query topic. */
  const SERP_TOPIC_SOURCES = {
    tech: [
      ["developer.mozilla.org", "MDN Web Docs"],
      ["stackoverflow.com", "Stack Overflow"],
      ["github.com", "GitHub"],
      ["techcrunch.com", "TechCrunch"],
      ["theverge.com", "The Verge"],
      ["wired.com", "WIRED"],
    ],
    science: [
      ["en.wikipedia.org", "Wikipedia"],
      ["nature.com", "Nature"],
      ["sciencedirect.com", "ScienceDirect"],
      ["nasa.gov", "NASA"],
      ["nationalgeographic.com", "National Geographic"],
    ],
    news: [
      ["bbc.com", "BBC News"],
      ["reuters.com", "Reuters"],
      ["apnews.com", "Associated Press"],
      ["nytimes.com", "The New York Times"],
      ["theguardian.com", "The Guardian"],
    ],
    shopping: [
      ["amazon.com", "Amazon"],
      ["ebay.com", "eBay"],
      ["etsy.com", "Etsy"],
      ["walmart.com", "Walmart"],
      ["bestbuy.com", "Best Buy"],
    ],
    travel: [
      ["tripadvisor.com", "Tripadvisor"],
      ["booking.com", "Booking.com"],
      ["lonelyplanet.com", "Lonely Planet"],
      ["airbnb.com", "Airbnb"],
      ["expedia.com", "Expedia"],
    ],
    health: [
      ["mayoclinic.org", "Mayo Clinic"],
      ["webmd.com", "WebMD"],
      ["healthline.com", "Healthline"],
      ["nih.gov", "NIH"],
      ["who.int", "World Health Organization"],
    ],
    education: [
      ["khanacademy.org", "Khan Academy"],
      ["coursera.org", "Coursera"],
      ["edx.org", "edX"],
      ["mit.edu", "MIT"],
      ["harvard.edu", "Harvard University"],
    ],
    general: [
      ["en.wikipedia.org", "Wikipedia"],
      ["britannica.com", "Encyclopaedia Britannica"],
      ["reddit.com", "Reddit"],
      ["medium.com", "Medium"],
      ["quora.com", "Quora"],
      ["youtube.com", "YouTube"],
    ],
  };

  /* Stable per-string hash, so the same query always composes the same SERP. */
  function serpHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function serpTopic(query) {
    const q = query.toLowerCase();
    if (/\b(code|coding|javascript|python|css|html|api|react|node|web|developer|software|bug|programming)\b/.test(q)) return "tech";
    if (/\b(science|physics|chemistry|biology|space|quantum|atom|research|study|theory)\b/.test(q)) return "science";
    if (/\b(news|breaking|latest|today|report|election|politics|war|economy)\b/.test(q)) return "news";
    if (/\b(buy|price|cheap|best|review|shopping|deal|store|shop)\b/.test(q)) return "shopping";
    if (/\b(travel|hotel|flight|trip|city|vacation|beach|tourism|visit)\b/.test(q)) return "travel";
    if (/\b(health|symptom|disease|doctor|medicine|treatment|diet|fitness)\b/.test(q)) return "health";
    if (/\b(learn|course|tutorial|school|university|study|exam|degree|education)\b/.test(q)) return "education";
    return "general";
  }

  const SERP_TITLE_SHAPES = [
    (q) => `${q} — Complete Guide, Tips & Resources`,
    (q) => `${q}: Everything You Need to Know`,
    (q) => `What is ${q}? Definition, Examples & Best Practices`,
    (q) => `Top 10 ${q} — Updated for 2026`,
    (q) => `${q} — Official Site`,
    (q) => `How to get started with ${q} (step by step)`,
    (q) => `${q} explained: a beginner's introduction`,
    (q) => `Best ${q} in 2026 — Reviews & Comparison`,
  ];
  const SERP_SNIPPET_SHAPES = [
    (q, site) =>
      `${q} is covered in depth here, with practical examples and clear explanations. ${site} walks through the core concepts, common pitfalls, and the workflow most people use when working with ${q} for the first time.`,
    (q, site) =>
      `Find out everything about ${q} in this regularly updated hub from ${site}. Includes background, key facts, a timeline of developments and answers to the questions readers ask most often about ${q}.`,
    (q, site) =>
      `${site} explains ${q} in plain language. Learn what it is, why it matters, how it compares to the alternatives, and which approach is the best fit depending on what you are trying to achieve.`,
    (q, site) =>
      `A practical reference for ${q}, maintained by ${site}. Covers setup, configuration, troubleshooting and advanced usage, with links to further reading and community discussions.`,
    (q, site) =>
      `Compare the leading options for ${q} side by side. ${site} reviews features, pricing and real-world performance so you can decide quickly which one suits your needs.`,
  ];

  /* Build the organic result set for a query. */
  function serpOrganicResults(query) {
    const topic = serpTopic(query);
    const pool = SERP_TOPIC_SOURCES[topic] || SERP_TOPIC_SOURCES.general;
    const seed = serpHash(query + topic);
    const rows = [];
    /* 4–5 results, deterministic for a given query. */
    const count = 4 + (seed % 2);
    for (let i = 0; i < count; i++) {
      const [host, siteName] = pool[(seed + i * 3) % pool.length];
      const titleShape = SERP_TITLE_SHAPES[(seed + i * 5) % SERP_TITLE_SHAPES.length];
      const snippetShape = SERP_SNIPPET_SHAPES[(seed + i * 7) % SERP_SNIPPET_SHAPES.length];
      const slug = query
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .trim()
        .replace(/\s+/g, "-") || "search";
      rows.push({
        host,
        siteName,
        cite: `${host} › ${slug}`,
        title: titleShape(query),
        snippet: snippetShape(query, siteName),
        url: `https://${host}/${slug}`,
      });
    }
    return rows;
  }

  /* Video results for the media carousel + Videos tab. */
  function serpVideoResults(query) {
    const seed = serpHash("video:" + query);
    const channels = [
      "Explained in 5 Minutes",
      "The Official Channel",
      "Deep Dive Tutorials",
      "Beginner's Guide",
      "Quick Tips & Tricks",
    ];
    return Array.from({ length: 6 }, (_, i) => {
      const mins = 3 + ((seed + i * 11) % 18);
      const secs = (seed + i * 17) % 60;
      return {
        title: SERP_TITLE_SHAPES[(seed + i) % 4](query),
        channel: channels[(seed + i * 2) % channels.length],
        duration: `${mins}:${String(secs).padStart(2, "0")}`,
        views: `${((seed + i * 137) % 900) + 100}K views`,
        ago: `${((seed + i * 3) % 11) + 1} months ago`,
        thumb: `https://i.ytimg.com/vi/${(seed + i).toString(36)}/mqdefault.jpg`,
        query,
      };
    });
  }

  /* Image results (thumbnail placeholders generated locally, no requests). */
  function serpImageResults(query) {
    const seed = serpHash("img:" + query);
    const palettes = [
      ["#4285f4", "#0b57d0"],
      ["#ea4335", "#a50e0e"],
      ["#fbbc05", "#b06000"],
      ["#34a853", "#0d652d"],
      ["#8ab4f8", "#1a73e8"],
      ["#5f6368", "#202124"],
    ];
    return Array.from({ length: 8 }, (_, i) => {
      const [a, b] = palettes[(seed + i) % palettes.length];
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><text x="100" y="112" font-family="Arial" font-size="26" fill="rgba(255,255,255,.85)" text-anchor="middle">${escapeHtml(query).slice(0, 14)}</text></svg>`;
      return {
        label: `${query} — image ${i + 1}`,
        dataUri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      };
    });
  }

  function serpRelatedSearches(query) {
    const q = query.toLowerCase();
    return [
      `${q} tutorial`,
      `${q} examples`,
      `what is ${q}`,
      `${q} vs alternatives`,
      `best ${q} 2026`,
      `${q} for beginners`,
      `${q} documentation`,
      `${q} download`,
    ];
  }

  const SERP_TABS = ["All", "Videos", "Images", "News"];

  /* A bare-URL escape hatch for the "direct match" card. */
  function serpDirectUrl(site, query) {
    if (site.key === "youtube")
      return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    if (site.key === "wikipedia")
      return `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(query)}`;
    if (site.key === "maps")
      return `https://www.google.com/maps/search/${encodeURIComponent(query)}`;
    if (site.key === "github")
      return `https://github.com/search?q=${encodeURIComponent(query)}`;
    if (site.key === "amazon")
      return `https://www.amazon.com/s?k=${encodeURIComponent(query)}`;
    if (site.key === "facebook")
      return `https://www.facebook.com/search/top?q=${encodeURIComponent(query)}`;
    if (site.key === "minecraft")
      return `https://www.minecraft.net/en-us/search?q=${encodeURIComponent(query)}`;
    return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  }

  function serpFindSite(query) {
    return SERP_SITES.find((site) => site.match.test(query)) || null;
  }

  function serpVideoCards(videos) {
    return videos
      .map(
        (v, i) => `
      <div class="serp-video-card" data-serp-video="${i}" role="button" tabindex="0" title="Play \u201c${escapeHtml(v.title)}\"">
        <div class="serp-video-thumb">
          <img src="${v.thumb}" alt="" loading="lazy" onerror="this.style.display='none'">
          <span class="serp-video-play"><span>▶</span></span>
        </div>
        <div class="serp-video-meta"><strong>${escapeHtml(v.title)}</strong>${escapeHtml(v.channel)} · ${escapeHtml(v.views)} · ${escapeHtml(v.ago)}</div>
      </div>`,
      )
      .join("");
  }

  function serpImageCards(images) {
    return images
      .map(
        (img, i) => `
      <div class="serp-image-card" data-serp-image="${i}" role="button" tabindex="0">
        <img src="${img.dataUri}" alt="${escapeHtml(img.label)}">
        <span>${escapeHtml(img.label)}</span>
      </div>`,
      )
      .join("");
  }

  function serpResultCards(organic) {
    return organic
      .map((r) => {
        const site = SERP_SITES.find((s) => r.host.includes(s.key)) || null;
        const glyph = site ? site.glyph : "🌐";
        return `
      <article class="serp-result">
        <div class="serp-result-cite">
          <span class="serp-favicon" aria-hidden="true">${glyph}</span>
          <span class="serp-cite-lines">
            <span class="serp-cite-host">${escapeHtml(r.siteName)}</span>
            <span class="serp-cite-url">${escapeHtml(r.cite)}</span>
          </span>
        </div>
        <a class="serp-result-title" href="#" data-serp-open="${escapeHtml(r.url)}">${escapeHtml(r.title)}</a>
        <p class="serp-result-snippet">${escapeHtml(r.snippet)}</p>
        <div class="serp-sitelinks">
          <button class="serp-sitelink" type="button" data-serp-open="${escapeHtml(r.url)}">Overview</button>
          <button class="serp-sitelink" type="button" data-serp-open="${escapeHtml(r.url)}">Documentation</button>
          <button class="serp-sitelink" type="button" data-serp-open="${escapeHtml(r.url)}">Examples</button>
        </div>
      </article>`;
      })
      .join("");
  }

  function serpDirectCard(site, query) {
    if (!site) return "";
    const url = serpDirectUrl(site, query);
    const embed =
      site.kind === "video"
        ? `<div class="serp-video-embed"><iframe src="https://www.youtube-nocookie.com/embed?listType=search&list=${encodeURIComponent(query)}" title="YouTube search results for ${escapeHtml(query)}" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>`
        : "";
    return `<section class="serp-direct">
      <div class="serp-direct-head">
        <span class="serp-direct-favicon" aria-hidden="true">${site.glyph}</span>
        <div class="serp-direct-titles">
          <strong>${escapeHtml(site.name)}</strong>
          <span>https://${escapeHtml(site.host)}</span>
        </div>
      </div>
      <p class="serp-result-snippet">${escapeHtml(site.blurb)}</p>
      <div class="serp-direct-actions">
        <button class="serp-action primary" type="button" data-serp-open="${escapeHtml(url)}">${escapeHtml(site.action)}</button>
        <button class="serp-action" type="button" data-serp-open="${escapeHtml(url)}">Open official site</button>
        <button class="serp-action" type="button" data-serp-live="1">Live web results</button>
      </div>
      ${embed}
    </section>`;
  }

  function serpKnowledgePanel(query, site) {
    const topic = serpTopic(query);
    const seed = serpHash(query);
    const kinds = {
      tech: "technology topic",
      science: "scientific subject",
      news: "news topic",
      shopping: "product category",
      travel: "destination",
      health: "health topic",
      education: "educational topic",
      general: "encyclopaedic topic",
    };
    return `<section class="serp-panel">
      <h3>${escapeHtml(query)}</h3>
      <p>${escapeHtml(query)} is an ${escapeHtml(kinds[topic] || "encyclopaedic topic")} that people commonly search for on the web. The results below are composed dynamically to give an overview, background and practical starting points.</p>
      <dl class="serp-panel-facts">
        <dt>Topic</dt><dd>${escapeHtml(topic)}</dd>
        <dt>Related site</dt><dd>${escapeHtml(site ? site.name : "Web results")}</dd>
        <dt>Articles</dt><dd>${(seed % 900) + 120}</dd>
      </dl>
    </section>`;
  }

  function serpLiveSection(query) {
    return `<section class="serp-live" id="serp-live" hidden>
      <div class="serp-section-head">Live web results</div>
      <iframe class="serp-live-frame" data-serp-live-src="https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}" title="Live web results for ${escapeHtml(query)}" referrerpolicy="no-referrer" loading="lazy"></iframe>
      <p class="serp-live-note">Live results loaded from DuckDuckGo. Some pages may block embedding \u2014 use \u201cOpen in a new tab\u201d if the frame stays blank.</p>
    </section>`;
  }

  /* ------------------------------------------------------------
     CHROME PAGES
     Search result pages load in the in-app frame; ordinary URLs use the
     same preview frame.
     ------------------------------------------------------------ */
  function escapeHtml(value) {
      return String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char]);
  }

  /* A rendered result page for a plain URL typed into the address bar. */
  function chromeSiteView(url) {
      const safeUrl = escapeHtml(url);
      return `<div class="chrome-page chrome-site">
        <div class="chrome-site-bar">
          <span class="chrome-site-url">${safeUrl}</span>
          <div class="chrome-site-actions">
            <button class="chrome-save-link" type="button" data-save-url="${safeUrl}">Save link to Downloads</button>
            <a class="chrome-open" href="${safeUrl}" target="_blank" rel="noopener noreferrer">Open in a new tab \u2197</a>
          </div>
        </div>
        <div class="chrome-embed-note">If the preview is blank, this site may block embedding. Open it in a new tab to browse directly.</div>
        <iframe id="chrome-frame" class="chrome-frame" src="${safeUrl}" referrerpolicy="no-referrer"></iframe>
      </div>`;
  }

  /* The full search engine results page. `tab` is one of SERP_TABS. */
  function serpView(query, tab) {
    const activeTab = SERP_TABS.includes(tab) ? tab : "All";
    const site = serpFindSite(query);
    const organic = serpOrganicResults(query);
    const videos = serpVideoResults(query);
    const images = serpImageResults(query);
    const related = serpRelatedSearches(query);

    /* Headline count, the way Google reports it. */
    const total = (serpHash(query) % 90000000) + 1200000;
    const seconds = ((serpHash(query) % 60) + 12) / 100;
    const stats = `About ${total.toLocaleString("en-US")} results (${seconds.toFixed(2)} seconds)`;

    let body;
    if (activeTab === "Images") {
      body = `<div class="serp-images-grid">${serpImageCards(images)}</div>
        ${serpResultCards(organic.slice(0, 3))}`;
    } else if (activeTab === "Videos") {
      body = `<div class="serp-carousel">${serpVideoCards(videos)}</div>
        ${serpResultCards(organic.slice(0, 4))}`;
    } else if (activeTab === "News") {
      /* News reuses the organic composer but weights the news source pool. */
      const newsPool = SERP_TOPIC_SOURCES.news;
      const seed = serpHash("news:" + query);
      const newsRows = Array.from({ length: 5 }, (_, i) => {
        const [host, siteName] = newsPool[(seed + i * 2) % newsPool.length];
        const hours = ((seed + i * 7) % 20) + 1;
        return `
        <article class="serp-result">
          <div class="serp-result-cite">
            <span class="serp-favicon" aria-hidden="true">📰</span>
            <span class="serp-cite-lines">
              <span class="serp-cite-host">${escapeHtml(siteName)}</span>
              <span class="serp-cite-url">${escapeHtml(host)} › news › ${hours} hours ago</span>
            </span>
          </div>
          <a class="serp-result-title" href="#" data-serp-open="https://${escapeHtml(host)}/">${escapeHtml(SERP_TITLE_SHAPES[(seed + i) % SERP_TITLE_SHAPES.length](query))}</a>
          <p class="serp-result-snippet">${escapeHtml(SERP_SNIPPET_SHAPES[(seed + i * 3) % SERP_SNIPPET_SHAPES.length](query, siteName))}</p>
        </article>`;
      }).join("");
      body = newsRows;
    } else {
      const carousel =
        videos.length > 0
          ? `<div class="serp-section-head">Videos</div>
             <div class="serp-carousel">${serpVideoCards(videos.slice(0, 6))}</div>`
          : "";
      body = `
        ${serpDirectCard(site, query)}
        <div class="serp-stats">${escapeHtml(stats)}</div>
        ${serpResultCards(organic)}
        ${carousel}
        <section class="serp-related">
          <h3>Related searches</h3>
          <div class="serp-related-grid">
            ${related
              .map(
                (r) =>
                  `<button class="serp-related-chip" type="button" data-serp-query="${escapeHtml(r)}">${escapeHtml(r)}</button>`,
              )
              .join("")}
          </div>
        </section>
        <div class="serp-pagination">
          <span class="serp-page">‹</span>
          <span class="serp-page current">1</span>
          <span class="serp-page" data-serp-page="2">2</span>
          <span class="serp-page" data-serp-page="3">3</span>
          <span class="serp-page" data-serp-page="4">4</span>
          <span class="serp-page" data-serp-page="2">›</span>
        </div>`;
    }

    return `<div class="chrome-serp">
      <header class="serp-header">
        <div class="serp-toprow">
          <div class="serp-logo">${GOOGLE_LOGO}</div>
          <div class="serp-searchbox">
            <input id="serp-search" type="text" value="${escapeHtml(query)}" autocomplete="off" spellcheck="false" aria-label="Search" />
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#4285f4" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4.5-4.5" stroke-linecap="round"/></svg>
          </div>
          <div class="serp-user" aria-hidden="true">L</div>
        </div>
        <nav class="serp-tabs">${SERP_TABS.map(
          (t) =>
            `<button class="serp-tab${t === activeTab ? " active" : ""}" type="button" data-serp-tab="${t}">${t}</button>`,
        ).join("")}</nav>
      </header>
      <div class="serp-body">
        <main class="serp-results">${body}</main>
        <aside class="serp-side">
          ${serpKnowledgePanel(query, site)}
          ${serpLiveSection(query)}
        </aside>
      </div>
    </div>`;
  }

  function contentSettings() {
    return `<div class="app-settings" id="settings-app">
      <aside class="settings-sidebar">
        <div class="settings-profile">
          <div class="settings-avatar" aria-hidden="true">👤</div>
          <div><strong>Local User</strong><span>Local Account</span></div>
        </div>
        <label class="settings-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
          <input type="search" id="settings-search" placeholder="Find a setting" aria-label="Find a setting">
        </label>
        <nav class="settings-nav" aria-label="Settings categories">
          ${SETTINGS_SECTIONS.map((section) => `<button type="button" class="settings-nav-item${section.id === "system" ? " active" : ""}" data-settings-page="${section.id}">
            ${settingsIcon(section.icon)}<span>${section.name}</span>
          </button>`).join("")}
        </nav>
      </aside>
      <main class="settings-main" id="settings-main"></main>
    </div>`;
  }
  const SETTINGS_SECTIONS = [
    { id: "system", name: "System", icon: "system", description: "Display, sound, notifications, power" },
    { id: "bluetooth", name: "Bluetooth & devices", icon: "bluetooth", description: "Bluetooth, printers, mouse" },
    { id: "network", name: "Network & internet", icon: "network", description: "Wi-Fi, airplane mode, VPN" },
    { id: "personalization", name: "Personalization", icon: "personalization", description: "Background, colors, themes" },
    { id: "apps", name: "Apps", icon: "apps", description: "Installed apps, defaults, startup" },
    { id: "accounts", name: "Accounts", icon: "accounts", description: "Your accounts, email, sync" },
    { id: "time", name: "Time & language", icon: "time", description: "Date, time, region, language" },
    { id: "gaming", name: "Gaming", icon: "gaming", description: "Xbox Game Bar, captures, game mode" },
    { id: "accessibility", name: "Accessibility", icon: "accessibility", description: "Text size, visual effects, narration" },
    { id: "update", name: "Windows Update", icon: "update", description: "Check for updates, update history" },
  ];
  const SETTINGS_CARDS = {
    system: [
      ["Display", "Monitors, brightness, night light", "display"],
      ["Sound", "Volume levels, output devices", "sound"],
      ["Notifications", "Alerts from apps and system", "notifications"],
      ["Power & battery", "Battery saver, sleep settings", "power"],
      ["Storage", "Storage space, Local Disk C: usage", "storage"],
      ["Nearby sharing", "Share files and content with nearby devices", "sharing"],
      ["About", "Device specifications, Windows 11 WebV version info", "about"],
    ],
    bluetooth: [
      ["Bluetooth", "Pair devices and manage Bluetooth settings", "bluetooth"],
      ["Devices", "Keyboards, mouse, displays, and other devices", "devices"],
      ["Printers & scanners", "Manage printers and scanning devices", "printer"],
      ["Your devices", "View connected and recently used devices", "devices"],
    ],
    network: [
      ["Wi-Fi", "Manage known networks and connection settings", "wifi"],
      ["Ethernet", "Connection properties and network profile", "network"],
      ["VPN", "Add, connect, and manage virtual private networks", "vpn"],
      ["Airplane mode", "Turn wireless communication on or off", "airplane"],
      ["Advanced network settings", "Network adapters and data usage", "network"],
    ],
    personalization: [
      ["Background", "Choose a picture, color, or slideshow", "background"],
      ["Colors", "Choose your color mode and accent color", "colors"],
      ["Themes", "Install, create, and manage themes", "themes"],
      ["Lock screen", "Lock screen background and status", "lock"],
      ["Taskbar", "Taskbar behavior and system icons", "taskbar"],
    ],
    apps: [
      ["Installed apps", "Uninstall and manage apps", "apps"],
      ["Default apps", "Choose defaults for file types and links", "defaults"],
      ["Startup", "Choose which apps start when you sign in", "startup"],
      ["Optional features", "Manage additional Windows features", "features"],
    ],
    accounts: [
      ["Your info", "Account profile and sign-in options", "accounts"],
      ["Sign-in options", "Manage how you sign in to your device", "key"],
      ["Email & accounts", "Accounts used by apps", "mail"],
      ["Other users", "Add or manage users on this device", "users"],
    ],
    time: [
      ["Date & time", "Time zone, automatic time, and clock settings", "time"],
      ["Language & region", "Windows display language and regional format", "language"],
      ["Typing", "Touch keyboard and text suggestions", "keyboard"],
    ],
    gaming: [
      ["Xbox Game Bar", "Shortcuts and controls for game captures", "gaming"],
      ["Captures", "Location and quality for game recordings", "capture"],
      ["Game Mode", "Optimize your PC for play", "gaming"],
    ],
    accessibility: [
      ["Text size", "Make text larger across Windows", "text"],
      ["Visual effects", "Always show scrollbars and reduce animation", "display"],
      ["Narrator", "Screen reader and voice settings", "accessibility"],
      ["Contrast themes", "Choose a high-contrast theme", "colors"],
    ],
    update: [
      ["Windows Update", "You're up to date. Last checked just now.", "update"],
      ["Update history", "Quality, driver, and definition updates", "history"],
      ["Advanced options", "Additional update and restart settings", "settings"],
    ],
  };
  function settingsIcon(kind) {
    const shapes = {
      system: `<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>`,
      bluetooth: `<path d="m8 7 9 10-5 4V3l5 4L8 17"/>`,
      network: `<path d="M2 9a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0m-11 3a5 5 0 0 1 8 0m-4 4h.01"/>`,
      personalization: `<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/>`,
      apps: `<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/>`,
      accounts: `<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>`,
      time: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>`,
      gaming: `<path d="M6 9h12a4 4 0 0 1 4 4l-1 5a2 2 0 0 1-3 1l-3-3H9l-3 3a2 2 0 0 1-3-1l-1-5a4 4 0 0 1 4-4z"/><path d="M7 12v4m-2-2h4m7-1h.01m3 2h.01"/>`,
      accessibility: `<circle cx="12" cy="5" r="2"/><path d="M4 9h16m-8 0v12m0-7-5 7m5-7 5 7"/>`,
      update: `<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 12-2L20 12M4 12l2.4 5a7 7 0 0 0 12-2"/>`,
      sound: `<path d="M3 10v4h4l5 4V6l-5 4z"/><path d="M16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12"/>`,
      notifications: `<path d="M18 9a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M10 21h4"/>`,
      power: `<path d="M12 2v10m6.4-6.4a9 9 0 1 1-12.8 0"/>`,
      storage: `<path d="M4 5h16v14H4zM4 9h16m-4 7h.01"/>`,
      sharing: `<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 11 6-5m-6 8 6 4"/>`,
      about: `<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>`,
      devices: `<rect x="3" y="4" width="13" height="11" rx="1"/><path d="M7 19h5m-2-4v4m8-9h4v9h-4z"/>`,
      printer: `<path d="M6 8V3h12v5M6 17H4V9h16v8h-2"/><path d="M6 14h12v7H6zM17 11h.01"/>`,
      wifi: `<path d="M2 9a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0m-11 3a5 5 0 0 1 8 0m-4 4h.01"/>`,
      vpn: `<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>`,
      airplane: `<path d="m2 16 8-3 1-10a1 1 0 0 1 2 0l2 8 6-2 1 2-6 4 1 5-2 1-3-4-7 2z"/>`,
      background: `<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="2"/><path d="m4 18 5-5 3 3 3-4 5 6"/>`,
      colors: `<path d="M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 1-4c-1-1-1-2 0-3h2a4 4 0 0 0 4-4c0-4-4-7-9-7z"/><path d="M7 11h.01M10 7h.01M15 7h.01"/>`,
      themes: `<path d="M3 5h18v14H3zM3 9h18m-13 0v10"/>`,
      lock: `<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>`,
      taskbar: `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 16h18"/>`,
      defaults: `<path d="M4 4h16v16H4zM8 8h8m-8 4h8m-8 4h5"/>`,
      startup: `<path d="M5 3v18m0-18 14 9-14 9"/>`,
      features: `<path d="M12 3v18m-9-9h18"/>`,
      key: `<circle cx="8" cy="15" r="5"/><path d="m12 12 8-8 2 2-2 2 2 2-3 3-2-2-3 3"/>`,
      mail: `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>`,
      users: `<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2"/><path d="M3 20a6 6 0 0 1 12 0m1-5a5 5 0 0 1 5 5"/>`,
      language: `<path d="M3 6h12M9 3v3m5 0c-1 6-5 10-10 12m2-9c1 4 4 7 8 9m1 3 4-10 4 10m-6-3h4"/>`,
      keyboard: `<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M9 9h.01M12 9h.01M15 9h.01M18 9h.01M6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01M8 16h8"/>`,
      capture: `<rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="12" cy="13" r="4"/><path d="M7 6 9 3h6l2 3"/>`,
      text: `<path d="M4 6V4h16v2M12 4v16m-4 0h8"/>`,
      history: `<path d="M3 12a9 9 0 1 0 3-7m-3-2v5h5m4-1v5l4 2"/>`,
      settings: `<circle cx="12" cy="12" r="3"/><path d="m19 13 2 1-2 4-2-1-2 1v2h-5v-2l-2-1-2 1-2-4 2-1v-2l-2-1 2-4 2 1 2-1V4h5v2l2 1 2-1 2 4-2 1z"/>`,
    };
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${shapes[kind] || shapes.settings}</svg>`;
  }
  const CONTROL_PANEL_CATEGORIES = [
    {
      id: "system",
      name: "System and Security",
      icon: "shield",
      links: [
        "Review your computer's status",
        "Save backup copies of your files with File History",
        "Backup and Restore (Windows 7)",
      ],
    },
    { id: "accounts", name: "User Accounts", icon: "users", links: ["Change account type"] },
    { id: "network", name: "Network and Internet", icon: "network", links: ["View network status and tasks"] },
    { id: "appearance", name: "Appearance and Personalization", icon: "display", links: ["Change the theme", "Adjust screen resolution"] },
    { id: "hardware", name: "Hardware and Sound", icon: "hardware", links: ["View devices and printers", "Add a device", "Adjust commonly used mobility settings"] },
    { id: "clock", name: "Clock and Region", icon: "clock", links: ["Change date, time, or number formats"] },
    { id: "programs", name: "Programs", icon: "programs", links: ["Uninstall a program"] },
    { id: "access", name: "Ease of Access", icon: "access", links: ["Let Windows suggest settings", "Optimize visual display"] },
  ];
  const CONTROL_PANEL_APPLETS = [
    ["Device Manager", "hardware"], ["Sound", "sound"], ["Power Options", "power"],
    ["System", "system"], ["Administrative Tools", "tools"], ["Programs and Features", "programs"],
    ["Network and Sharing Center", "network"], ["Devices and Printers", "hardware"],
    ["Personalization", "display"], ["Display", "display"], ["User Accounts", "users"],
    ["Date and Time", "clock"], ["Region", "clock"], ["File History", "backup"],
    ["Backup and Restore (Windows 7)", "backup"], ["Security and Maintenance", "shield"],
    ["Troubleshooting", "tools"], ["Ease of Access Center", "access"], ["Internet Options", "network"],
    ["Keyboard", "hardware"], ["Mouse", "hardware"], ["Credential Manager", "users"],
  ];
  function controlPanelIcon(kind, size = 34) {
    const paths = {
      shield: `<path d="M18 3 30 7v9c0 8-5 13-12 17C11 29 6 24 6 16V7z" fill="#4b93d1"/><path d="m12 18 4 4 8-9" fill="none" stroke="#fff" stroke-width="2.5"/>`,
      users: `<circle cx="15" cy="12" r="5" fill="#4b93d1"/><circle cx="27" cy="14" r="4" fill="#83b6df"/><path d="M5 31c0-7 4-11 10-11s10 4 10 11M23 23c6-2 12 2 12 8" fill="none" stroke="#397eb5" stroke-width="3"/>`,
      network: `<circle cx="18" cy="18" r="4" fill="#4b93d1"/><circle cx="8" cy="8" r="3" fill="#83b6df"/><circle cx="30" cy="8" r="3" fill="#83b6df"/><circle cx="8" cy="30" r="3" fill="#83b6df"/><circle cx="30" cy="30" r="3" fill="#83b6df"/><path d="m15 15-5-5m11 5 7-5m-10 11-8 8m11-8 7 7" stroke="#397eb5" stroke-width="2"/>`,
      display: `<rect x="4" y="5" width="28" height="20" rx="2" fill="#4b93d1"/><path d="M11 31h14m-7-6v6" stroke="#397eb5" stroke-width="3"/>`,
      hardware: `<rect x="7" y="8" width="22" height="18" rx="3" fill="#4b93d1"/><path d="M12 13h12v8H12zM11 30h14M17 26v4M23 26v4" fill="none" stroke="#397eb5" stroke-width="2"/>`,
      clock: `<circle cx="18" cy="18" r="14" fill="#4b93d1"/><path d="M18 8v11l8 5" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`,
      programs: `<rect x="5" y="6" width="26" height="27" rx="3" fill="#4b93d1"/><path d="M11 13h14M11 19h14M11 25h9" stroke="#fff" stroke-width="2"/>`,
      access: `<circle cx="18" cy="7" r="4" fill="#4b93d1"/><path d="M7 15h22M18 15v18m0-10L9 33m9-10 9 10" fill="none" stroke="#397eb5" stroke-width="3" stroke-linecap="round"/>`,
      sound: `<path d="M5 14h7l9-7v22l-9-7H5z" fill="#4b93d1"/><path d="M25 13c5 3 5 9 0 12m4-17c8 6 8 16 0 22" fill="none" stroke="#397eb5" stroke-width="2"/>`,
      power: `<path d="M18 4v15" stroke="#397eb5" stroke-width="3"/><path d="M11 8a13 13 0 1 0 14 0" fill="none" stroke="#4b93d1" stroke-width="3"/>`,
      tools: `<path d="m7 7 8 8m-5-11a7 7 0 0 0 8 9l11 11a3 3 0 0 1-4 4L14 17a7 7 0 0 1-9-9l5 5 4-4z" fill="#4b93d1"/>`,
      backup: `<path d="M8 12a12 12 0 1 1-1 11" fill="none" stroke="#4b93d1" stroke-width="3"/><path d="M4 7v8h8" fill="none" stroke="#397eb5" stroke-width="3"/>`,
    };
    return `<svg viewBox="0 0 36 36" width="${size}" height="${size}" aria-hidden="true">${paths[kind] || paths.tools}</svg>`;
  }
  function contentControlPanel() {
    return `<div class="control-panel" id="control-panel">
      <div class="cp-toolbar">
        <div class="cp-nav">
          <button type="button" data-cp-nav="back" title="Back" aria-label="Back">‹</button>
          <button type="button" data-cp-nav="forward" title="Forward" aria-label="Forward">›</button>
          <button type="button" data-cp-nav="up" title="Up" aria-label="Up">↑</button>
        </div>
        <div class="cp-breadcrumb" id="cp-breadcrumb"></div>
        <label class="cp-search-wrap">
          <input id="cp-search" type="search" placeholder="Search Control Panel" aria-label="Search Control Panel">
          <span aria-hidden="true">⌕</span>
        </label>
      </div>
      <div class="cp-options">
        <label for="cp-viewby">View by:</label>
        <select id="cp-viewby">
          <option>Category</option>
          <option>Large icons</option>
          <option>Small icons</option>
        </select>
      </div>
      <main class="cp-content" id="cp-content"></main>
    </div>`;
  }
  function contentMinecraft() {
    return `<div class="app-minecraft">
    <iframe
      class="mc-frame"
      src="./minecraft.html"
      style="width: 100%; height: 100%; border: none;"
      allow="autoplay; fullscreen; pointer-lock"
    ></iframe>
    <div id="mc-loader" class="mc-loader">
      <div class="mc-loader-content">
        <div class="mc-loader-logo">
          <span class="mc-logo-text">MINECRAFT</span>
        </div>
        <div class="win11-spinner" aria-label="Loading">
          <div class="win11-spinner-dot"></div>
          <div class="win11-spinner-dot"></div>
          <div class="win11-spinner-dot"></div>
          <div class="win11-spinner-dot"></div>
          <div class="win11-spinner-dot"></div>
          <div class="win11-spinner-dot"></div>
        </div>
      </div>
    </div>
  </div>`;
  }
  /* ============================================================
   PAINT — full HTML5 canvas editor
   Tools: brush, eraser, colour swatches + picker, thickness slider
   and Clear. Exports to the VFS Pictures folder or straight to the
   desktop wallpaper.
   ============================================================ */
  const PAINT_SWATCHES = [
    "#000000", "#ffffff", "#e53935", "#fb8c00", "#fdd835",
    "#43a047", "#1e88e5", "#8e24aa", "#6d4c41", "#00acc1",
  ];

  /* ============================================================
   GEMINI AI — native chat assistant
   A Copilot/Gemini-style surface rendered entirely with our own
   markup: acrylic header, scrolling message stream and a composer.
   Deliberately NO iframe, no address bar and no browser chrome, so
   it reads as a first-class system app rather than an embedded page.
   ============================================================ */
  function contentGemini() {
    return `<div class="gemini-app" id="gemini-app">
      <header class="gemini-head">
        <span class="gemini-mark">${GEMINI_LOGO(22)}</span>
        <div class="gemini-head-text">
          <strong>Gemini</strong>
          <span id="gemini-subtitle">Your AI assistant</span>
        </div>
        <button type="button" class="gemini-clear" id="gemini-clear" title="New chat">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>
          New chat
        </button>
        <button type="button" class="gemini-gear" id="gemini-settings" title="Gemini API settings" aria-label="Gemini API settings" aria-haspopup="dialog" aria-expanded="false">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="3.1" />
            <path d="M19.4 13a7.9 7.9 0 0 0 0-2l2-1.5-2-3.5-2.4 1a8 8 0 0 0-1.7-1L15 3.5h-6L8.7 6a8 8 0 0 0-1.7 1l-2.4-1-2 3.5L4.6 11a7.9 7.9 0 0 0 0 2l-2 1.5 2 3.5 2.4-1c.5.4 1.1.7 1.7 1l.3 2.5h6l.3-2.5c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.5-2-1.5z" />
          </svg>
        </button>
      </header>
      <div class="gemini-stream" id="gemini-stream" role="log" aria-live="polite"></div>
      <div class="gemini-suggest" id="gemini-suggest">
        <button type="button" data-gemini-prompt="Write a short poem about Windows 11">Write a poem</button>
        <button type="button" data-gemini-prompt="Open Notepad and the Task Manager for me">Open some apps</button>
        <button type="button" data-gemini-prompt="Create a file on my Desktop called ideas.txt with three startup ideas">Create a file</button>
        <button type="button" data-gemini-prompt="Switch the system theme to dark and show a notification">Toggle theme</button>
      </div>
      <form class="gemini-composer" id="gemini-form" autocomplete="off">
        <textarea id="gemini-input" class="gemini-input" rows="1" placeholder="Ask Gemini anything…" aria-label="Message Gemini"></textarea>
        <button type="submit" class="gemini-send" id="gemini-send" title="Send" aria-label="Send">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h14M12 5l7 7-7 7"/></svg>
        </button>
      </form>

      <!-- Inline API-key setup card. Shown until a key is saved, and again
           whenever the user opens the gear to update or remove it. -->
      <div class="gemini-setup hidden" id="gemini-setup" role="dialog" aria-modal="true" aria-labelledby="gemini-setup-title">
        <div class="gemini-setup-card">
          <span class="gemini-setup-mark">${GEMINI_LOGO(30)}</span>
          <h2 class="gemini-setup-title" id="gemini-setup-title">Connect Google Gemini</h2>
          <p class="gemini-setup-lead">
            Paste a Google AI Studio API key to enable real replies. The key is
            stored only in this browser’s <code>localStorage</code> and is never
            written into the page source.
          </p>
          <label class="gemini-setup-label" for="gemini-key-input">Gemini API key</label>
          <div class="gemini-setup-row">
            <input type="password" id="gemini-key-input" class="gemini-key-input" placeholder="AIza…" autocomplete="off" spellcheck="false" aria-describedby="gemini-setup-hint" />
            <button type="button" class="gemini-key-toggle" id="gemini-key-toggle" title="Show key" aria-label="Show key">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>
            </button>
          </div>
          <p class="gemini-setup-hint" id="gemini-setup-hint">
            Don’t have a key?
            <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer">Create one at Google AI Studio ↗</a>
          </p>
          <div class="gemini-setup-error hidden" id="gemini-setup-error" role="alert"></div>
          <div class="gemini-setup-actions">
            <button type="button" class="gemini-btn danger hidden" id="gemini-key-remove">Remove key</button>
            <button type="button" class="gemini-btn" id="gemini-key-cancel">Cancel</button>
            <button type="button" class="gemini-btn primary" id="gemini-key-save">Save Key</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  /* ============================================================
   SNIPPING TOOL — native region capture
   "New" dims the whole OS, overlays a crosshair selector, and on
   mouse release rasterises the chosen desktop region onto a canvas.
   The shot lands in the in-app preview; "Save" writes the PNG into
   the VFS /Pictures folder and raises a system toast.
   ============================================================ */
  function contentSnipping() {
    return `<div class="snip-app" id="snip-app">
      <div class="snip-toolbar">
        <button type="button" class="snip-btn primary" id="snip-new">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>
          New
        </button>
        <button type="button" class="snip-btn" id="snip-save" disabled>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 11V2M5 5l3-3 3 3M3 13h10"/></svg>
          Save
        </button>
        <span class="snip-mode-label">Rectangular snip</span>
        <span class="snip-status" id="snip-status">Click New to capture a region.</span>
      </div>
      <div class="snip-stage" id="snip-stage">
        <div class="snip-placeholder" id="snip-placeholder">
          <svg viewBox="0 0 48 48" width="54" height="54" aria-hidden="true">
            <rect x="6" y="9" width="36" height="28" rx="3" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="5 3.5" />
            <circle cx="19" cy="31" r="4.4" fill="none" stroke="currentColor" stroke-width="2.2" />
            <circle cx="30" cy="31" r="4.4" fill="none" stroke="currentColor" stroke-width="2.2" />
            <path d="M22 28 31 12M27 28 18 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
          </svg>
          <p>No snip yet</p>
          <span>Press <strong>New</strong>, then drag to select an area of the screen.</span>
        </div>
        <img class="snip-preview hidden" id="snip-preview" alt="Captured snip" />
      </div>
      <div class="snip-foot" id="snip-foot">
        <span id="snip-meta">Ready</span>
      </div>
    </div>`;
  }

  function contentPaint() {
    return `<div class="paint-app" id="paint-app">
      <div class="paint-toolbar">
        <button type="button" class="paint-tool active" data-paint-tool="brush" title="Brush">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20c3 0 5-2 5-5 0-1.5 1-3 3-3l6-6 3 3-6 6c0 2-1.5 3-3 3-3 0-5 2-5 2z"/></svg>Brush
        </button>
        <button type="button" class="paint-tool" data-paint-tool="eraser" title="Eraser">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 19 4 15a2 2 0 0 1 0-3l8-8a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-6 6"/><path d="M9 10l5 5M9 19h10"/></svg>Eraser
        </button>
        <span class="paint-swatches" data-paint-swatches></span>
        <label class="paint-field" title="Custom colour">
          <input type="color" class="paint-color" value="#1e88e5" aria-label="Custom colour">
        </label>
        <label class="paint-field">Size
          <input type="range" class="paint-size" min="1" max="60" value="6" aria-label="Line thickness">
          <span class="paint-size-val">6</span>
        </label>
        <span class="paint-spacer"></span>
        <button type="button" class="paint-tool" data-paint-action="clear">Clear canvas</button>
        <button type="button" class="paint-tool" data-paint-action="save">Save to Pictures</button>
        <button type="button" class="paint-tool" data-paint-action="wallpaper">Set as Wallpaper</button>
      </div>
      <div class="paint-canvas-wrap">
        <canvas class="paint-canvas" width="800" height="480" aria-label="Drawing canvas"></canvas>
      </div>
    </div>`;
  }

  /* ============================================================
   MINESWEEPER
   A real game: click to reveal, right-click (or long-press) to flag,
   live timer + mine counter, and win / lose end states.
   ============================================================ */
  function contentMinesweeper() {
    return `<div class="minesweeper" id="minesweeper-app">
      <div class="ms-topbar">
        <div class="ms-stat"><span class="ms-ico">💣</span><span id="ms-mines">10</span></div>
        <button type="button" class="ms-face" id="ms-face" title="New game">🙂</button>
        <div class="ms-stat"><span class="ms-ico">⏱️</span><span id="ms-time">000</span></div>
        <span class="ms-spacer"></span>
        <div class="ms-levels">
          <button type="button" class="ms-level active" data-ms-level="easy">Easy</button>
          <button type="button" class="ms-level" data-ms-level="medium">Medium</button>
          <button type="button" class="ms-level" data-ms-level="hard">Hard</button>
        </div>
      </div>
      <div class="ms-banner" id="ms-banner" hidden></div>
      <div class="ms-board-wrap"><div class="ms-board" id="ms-board" role="grid" aria-label="Minesweeper board"></div></div>
    </div>`;
  }

  function contentChess() {
    return `<div class="chess-app">
      <header class="chess-toolbar">
        <div class="chess-brand">${CHESS_LOGO(30)}<div><strong>Chess</strong><span>Windows Web Version</span></div></div>
        <label class="chess-mode-label">Game mode
          <select class="chess-mode" aria-label="Game mode">
            <option value="ai">Play against computer</option>
            <option value="local">Two-player local</option>
          </select>
        </label>
        <button type="button" class="chess-new-game">New game</button>
      </header>
      <div class="chess-layout">
        <section class="chess-board-area" aria-label="Chess game">
          <div class="chess-player chess-player-top"><span class="chess-player-piece" data-player-piece="top"></span><span data-player-name="top">Computer</span><span class="chess-player-note" data-player-note="top">Black</span></div>
          <div class="chess-board-frame">
            <div class="chess-rank-labels" aria-hidden="true"><span>8</span><span>7</span><span>6</span><span>5</span><span>4</span><span>3</span><span>2</span><span>1</span></div>
            <div class="chess-board" role="grid" aria-label="Chessboard"></div>
            <div class="chess-file-labels" aria-hidden="true"><span>a</span><span>b</span><span>c</span><span>d</span><span>e</span><span>f</span><span>g</span><span>h</span></div>
          </div>
          <div class="chess-player chess-player-bottom"><span class="chess-player-piece" data-player-piece="bottom"></span><span data-player-name="bottom">You</span><span class="chess-player-note" data-player-note="bottom">White</span></div>
        </section>
        <aside class="chess-sidebar">
          <div class="chess-turn-card"><span class="chess-live-dot"></span><div><small>TURN</small><strong class="chess-turn-status" aria-live="polite">White to move</strong></div></div>
          <section class="chess-captured"><h2>Captured pieces</h2><div class="chess-captured-row"><span>White</span><div class="chess-captured-list" data-captured="w" aria-label="Captured by White"></div></div><div class="chess-captured-row"><span>Black</span><div class="chess-captured-list" data-captured="b" aria-label="Captured by Black"></div></div></section>
          <section class="chess-moves"><div class="chess-section-heading"><h2>Move history</h2><span class="chess-move-count">0 moves</span></div><div class="chess-move-list" aria-live="polite"><p class="chess-history-empty">Your moves will appear here.</p></div></section>
          <div class="chess-sidebar-footer"><span class="chess-mode-caption">Play against computer</span><span>Click a piece, then choose a highlighted square.</span></div>
        </aside>
      </div>
      <div class="chess-result hidden" role="presentation">
        <section class="chess-result-card" role="dialog" aria-modal="true" aria-labelledby="chess-result-title">
          <div class="chess-result-icon">♔</div><p class="chess-result-eyebrow">GAME OVER</p><h2 id="chess-result-title"></h2><p class="chess-result-detail"></p>
          <button type="button" class="chess-play-again">Play again</button>
        </section>
      </div>
    </div>`;
  }

  function contentCodeEditor() {
    const samples = {
      "main.cpp": `#include <iostream>\n\nint main() {\n    std::cout << "Hello from C++!" << std::endl;\n\n    int total = 0;\n    for (int i = 1; i <= 4; ++i) {\n        total += i;\n    }\n\n    std::cout << "Sum from 1 to 4: " << total << std::endl;\n    return 0;\n}`,
      "Program.cs": `using System;\n\nclass Program\n{\n    static void Main()\n    {\n        string greeting = "Hello from C#!";\n        Console.WriteLine(greeting);\n        Console.WriteLine($"2 + 3 = {2 + 3}");\n    }\n}`,
      "index.html": `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>My live preview</title>\n</head>\n<body>\n  <main class="card">\n    <span class="eyebrow">VS CODE WEB</span>\n    <h1>Hello, web!</h1>\n    <p>Edit the HTML, CSS, or JavaScript, then click Run.</p>\n    <button id="hello-button">Click me</button>\n    <p id="message" aria-live="polite"></p>\n  </main>\n</body>\n</html>`,
      "style.css": `:root {\n  color-scheme: dark;\n  font-family: Inter, "Segoe UI", sans-serif;\n}\nbody {\n  min-height: 100vh;\n  margin: 0;\n  display: grid;\n  place-items: center;\n  color: #edf5ff;\n  background: radial-gradient(circle at top, #21486a, #101723 65%);\n}\n.card {\n  width: min(440px, calc(100% - 48px));\n  padding: 36px;\n  border: 1px solid #ffffff24;\n  border-radius: 20px;\n  background: #ffffff12;\n  box-shadow: 0 24px 80px #0006;\n}\n.eyebrow { color: #80c7ff; letter-spacing: .16em; font-size: 12px; }\nbutton { padding: 10px 18px; border: 0; border-radius: 8px; color: white; background: #0877c9; cursor: pointer; }`,
      "script.js": `const button = document.querySelector("#hello-button");\nconst message = document.querySelector("#message");\n\nbutton?.addEventListener("click", () => {\n  message.textContent = "JavaScript is running!";\n  console.log("Preview button clicked");\n});`,
    };
    return `<div class="code-app">
      <div class="code-titlebar">
        <div class="code-app-mark">${CODE_LOGO(21)}<span>VS Code Web</span></div>
        <div class="code-title-actions">
          <button type="button" data-code-action="open" title="Open saved file">Open saved</button>
          <select class="code-saved-files" aria-label="Saved files"><option value="">Saved files…</option></select>
          <select class="code-language" aria-label="Language">
            <option value="javascript">JavaScript</option><option value="html">HTML</option><option value="css">CSS</option><option value="cpp">C++</option><option value="csharp">C#</option>
          </select>
          <button type="button" data-code-action="save" title="Save file to Documents or Projects">Save</button>
          <button type="button" class="code-run" data-code-action="run" title="Run (F5)">▶ Run</button>
        </div>
      </div>
      <div class="code-main">
        <nav class="code-activity" aria-label="Activity bar">
          <button type="button" class="active" data-code-view="explorer" title="Explorer" aria-label="Explorer"><svg viewBox="0 0 24 24"><path d="M3.5 5.5h7l2 2h8v11h-17z"/><path d="M3.5 8h17"/></svg></button>
          <button type="button" data-code-view="run" title="Run and Debug" aria-label="Run and Debug"><svg viewBox="0 0 24 24"><path d="M6 4.5v15l13-7.5z"/><path d="m4 4 16 16"/></svg></button>
          <span></span><button type="button" data-code-view="settings" title="Settings" aria-label="Settings"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.3 1-1.4 2.4-1.6-.6a7 7 0 0 1-1.6.9l-.3 1.7h-2.8l-.3-1.7a7 7 0 0 1-1.6-.9l-1.6.6-1.4-2.4 1.3-1a7 7 0 0 1 0-1.9l-1.3-1 1.4-2.4 1.6.6a7 7 0 0 1 1.6-.9l.3-1.7h2.8l.3 1.7a7 7 0 0 1 1.6.9l1.6-.6 1.4 2.4-1.3 1a7 7 0 0 1 0 1.9z"/></svg></button>
        </nav>
        <aside class="code-explorer">
          <div class="code-explorer-heading"><span>EXPLORER</span><button type="button" data-code-action="refresh" title="Refresh files">↻</button></div>
          <div class="code-workspace-name">⌄ &nbsp;3INDOWS4US</div>
          <div class="code-file-list" role="listbox" aria-label="Sample files"></div>
          <div class="code-explorer-footer">SAMPLE PROJECT</div>
          <div class="code-explorer-hint">Use Save to store files in the virtual Documents or Projects folder.</div>
        </aside>
        <section class="code-workbench">
          <div class="code-tabs" role="tablist" aria-label="Open files"></div>
          <div class="code-editor-row">
            <div class="code-gutter" aria-hidden="true"></div>
            <div class="code-editor-surface"><pre class="code-highlight" aria-hidden="true"><code></code></pre><textarea class="code-textarea" spellcheck="false" wrap="off" aria-label="Code editor" autocapitalize="off" autocomplete="off"></textarea></div>
          </div>
          <div class="code-bottom">
            <div class="code-panel-tabs"><button type="button" class="active" data-code-panel="output">OUTPUT</button><button type="button" data-code-panel="terminal">TERMINAL</button><button type="button" data-code-panel="preview">PREVIEW</button><span class="code-output-status" role="status" aria-live="polite">Ready</span></div>
            <pre class="code-output" aria-live="polite">Ready. Select a file and press Run or F5.</pre>
            <div class="code-terminal hidden"></div>
          </div>
        </section>
        <section class="code-preview hidden" aria-label="Live preview">
          <div class="code-preview-header"><span>LIVE PREVIEW</span><button type="button" data-code-action="refresh-preview" title="Refresh preview">↻</button></div>
          <iframe class="code-preview-frame" title="Web code preview" sandbox="allow-scripts"></iframe>
        </section>
      </div>
      <footer class="code-statusbar"><span>●</span><span class="code-status-file">index.html</span><span class="code-status-language">HTML</span><span class="code-status-message">Ready</span></footer>
      <div class="code-save-dialog hidden" role="presentation">
        <form class="code-save-card" role="dialog" aria-modal="true" aria-labelledby="code-save-title">
          <h2 id="code-save-title">Save to Virtual Files</h2>
          <label>File name<input name="name" required spellcheck="false"></label>
          <label>Save location<select name="location"><option value="Documents">Documents</option><option value="Projects">Documents\\Projects</option></select></label>
          <p class="code-save-error" role="alert"></p>
          <div><button type="button" data-code-action="cancel-save">Cancel</button><button type="submit" class="primary">Save</button></div>
        </form>
      </div>
    </div>`;
  }

  /* ============================================================
   STICKY NOTES — desktop note cards
   The app window manages the collection (add / colour / delete);
   the cards themselves live on the desktop in #sticky-layer.
   ============================================================ */
  function contentStickyNotes() {
    return `<div class="sticky-app" id="sticky-notes-app">
      <div class="sticky-app-bar">
        <strong>Sticky Notes</strong>
        <span class="sticky-app-spacer"></span>
        <div class="sticky-colors" data-sticky-colors></div>
        <button type="button" class="sticky-add" data-sticky-add>+ New note</button>
      </div>
      <div class="sticky-hint">Notes appear on your desktop. Drag the coloured bar to move them; text saves automatically.</div>
      <div class="sticky-list" id="sticky-list"></div>
    </div>`;
  }

  /* ============================================================
     RECYCLE BIN — window UI
     Lists soft-deleted items with Restore Selected / Empty Bin.
     ============================================================ */
  function contentRecycleBin() {
    return `<div class="recycle-app" id="recycle-app">
      <div class="rb-toolbar">
        <button type="button" class="rb-btn" data-rb-action="restore" disabled>Restore selected</button>
        <button type="button" class="rb-btn" data-rb-action="restore-all" disabled>Restore all</button>
        <span class="rb-spacer"></span>
        <button type="button" class="rb-btn danger" data-rb-action="empty" disabled>Empty Recycle Bin</button>
      </div>
      <div class="rb-note" id="rb-note"></div>
      <div class="rb-list" id="rb-list" role="list"></div>
    </div>`;
  }

  function initRecycleBin(win) {
    const listEl = win.querySelector("#rb-list");
    const noteEl = win.querySelector("#rb-note");
    const restoreBtn = win.querySelector('[data-rb-action="restore"]');
    const restoreAllBtn = win.querySelector('[data-rb-action="restore-all"]');
    const emptyBtn = win.querySelector('[data-rb-action="empty"]');
    let selectedId = null;

    const fmtDate = (iso) => {
      const d = new Date(iso);
      return isNaN(d) ? "" : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    };

    const draw = () => {
      const items = fileSystem.recycleItems();
      const has = items.length > 0;
      restoreAllBtn.disabled = !has;
      emptyBtn.disabled = !has;
      restoreBtn.disabled = !selectedId;
      noteEl.textContent = has
        ? `${items.length} item${items.length === 1 ? "" : "s"} — items here are still on disk until the bin is emptied.`
        : "";
      listEl.innerHTML = has
        ? items
            .map((e) => {
              const glyph = e.kind === "folder" ? "📁" : iconForFile(e.name).glyph;
              return `<div class="rb-row${selectedId === e.id ? " selected" : ""}" data-rb-id="${e.id}" role="listitem">
                <span class="rb-row-ico">${glyph}</span>
                <span class="rb-row-main">
                  <span class="rb-row-name">${escapeHtml(e.name)}</span>
                  <span class="rb-row-origin">Original: ${escapeHtml("C:\\" + e.origin.join("\\"))}</span>
                </span>
                <span class="rb-row-date">${fmtDate(e.deletedAt)}</span>
              </div>`;
            })
            .join("")
        : `<div class="rb-empty">Recycle Bin is empty.</div>`;
    };

    win._refreshRecycle = draw;

    listEl.addEventListener("click", (e) => {
      const row = e.target.closest("[data-rb-id]");
      if (!row) return;
      selectedId = selectedId === row.dataset.rbId ? null : row.dataset.rbId;
      draw();
    });

    win.querySelector(".rb-toolbar").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-rb-action]");
      if (!btn || btn.disabled) return;
      const action = btn.dataset.rbAction;
      if (action === "restore" && selectedId) {
        const item = fileSystem.recycleItems().find((x) => x.id === selectedId);
        const res = fileSystem.restoreRecycleItem(selectedId);
        if (res) {
          shellToast({ title: "Restored", body: `“${res.name}” returned to its original folder`, icon: "♻️" });
          pushNotification("Recycle Bin", `“${item ? item.name : res.name}” was restored.`);
        }
        selectedId = null;
      } else if (action === "restore-all") {
        const ids = fileSystem.recycleItems().map((x) => x.id);
        ids.forEach((id) => fileSystem.restoreRecycleItem(id));
        selectedId = null;
        shellToast({ title: "Restored", body: `${ids.length} item(s) restored`, icon: "♻️" });
      } else if (action === "empty") {
        const n = fileSystem.emptyRecycleBin();
        selectedId = null;
        shellToast({ title: "Recycle Bin emptied", body: `${n} item(s) permanently deleted`, icon: "🗑️" });
        pushNotification("Recycle Bin", `Recycle Bin emptied (${n} item${n === 1 ? "" : "s"}).`);
      }
      draw();
      renderDesktop();
    });

    draw();
  }

  /* ============================================================
   TASK MANAGER
   Lists every open shell window with live mock CPU / Memory / Disk
   metrics and a working “End Task” that force-closes the selected
   window. The list refreshes on the shell's window events so it
   always reflects what is really open.
   ============================================================ */
  function contentTaskManager() {
    return `<div class="app-taskmanager" id="task-manager-app">
      <div class="tm-toolbar">
        <strong>Processes</strong>
        <span class="tm-spacer"></span>
        <button type="button" class="tm-endtask" id="tm-endtask" disabled>End task</button>
      </div>
      <div class="tm-metrics">
        <div class="tm-metric">
          <div class="tm-metric-head"><span class="tm-metric-title">CPU</span><span class="tm-metric-value" id="tm-cpu">0%</span></div>
          <div class="tm-meter cpu"><span id="tm-cpu-bar"></span></div>
          <div class="tm-sub" id="tm-cpu-sub">WebV Virtual CPU @ 3.20 GHz</div>
        </div>
        <div class="tm-metric">
          <div class="tm-metric-head"><span class="tm-metric-title">Memory</span><span class="tm-metric-value" id="tm-mem">0%</span></div>
          <div class="tm-meter mem"><span id="tm-mem-bar"></span></div>
          <div class="tm-sub" id="tm-mem-sub">0.0 / 8.0 GB</div>
        </div>
        <div class="tm-metric">
          <div class="tm-metric-head"><span class="tm-metric-title">Disk</span><span class="tm-metric-value" id="tm-disk">0%</span></div>
          <div class="tm-meter disk"><span id="tm-disk-bar"></span></div>
          <div class="tm-sub" id="tm-disk-sub">Local Disk (C:) • 0 MB/s</div>
        </div>
      </div>
      <div class="tm-list-head"><span>Name</span><span>Status</span><span>CPU</span><span>Memory</span><span>Disk</span></div>
      <div class="tm-list" id="tm-list"></div>
    </div>`;
  }

  /* ------------------------------------------------------------
     System processes that keep Windows alive. Ending one of these is
     not a normal close — it is a bugcheck, so the shell plays a short
     glitch and then drops into the BSOD.
     ------------------------------------------------------------ */
  const TM_CRITICAL = [
    { id: "sys:explorer",  name: "explorer.exe",        base: 0.8, mem: 96,  powerful: true,  failed: "Explorer.EXE",                code: "CRITICAL_PROCESS_DIED" },
    { id: "sys:dwm",       name: "dwm.exe",             base: 1.4, mem: 142, powerful: true,  failed: "dwm.exe",                      code: "SYSTEM_THREAD_EXCEPTION_NOT_HANDLED" },
    { id: "sys:svchost",   name: "svchost.exe",         base: 0.3, mem: 61,  powerful: false, failed: "svchost.exe",                  code: "CRITICAL_PROCESS_DIED" },
    { id: "sys:lsass",     name: "lsass.exe",           base: 0.2, mem: 34,  powerful: false, failed: "lsass.exe",                    code: "CRITICAL_PROCESS_DIED" },
    { id: "sys:csrss",     name: "csrss.exe",           base: 0.2, mem: 28,  powerful: true,  failed: "csrss.exe",                    code: "CRITICAL_PROCESS_DIED" },
    { id: "sys:kernel",    name: "codeshift-kernel.sys", base: 0.6, mem: 212, powerful: true,  failed: "codeshift-kernel.sys",         code: "SYSTEM_THREAD_EXCEPTION_NOT_HANDLED" },
  ];

  /* Per-process jitter cache so the numbers walk smoothly instead of
     jumping to a brand-new random value on every repaint. */
  const tmProcState = new Map();
  function tmSample(key, base, max, step) {
    const prev = tmProcState.has(key) ? tmProcState.get(key) : base;
    const next = Math.max(base * 0.3, Math.min(max, prev + (Math.random() * 2 - 1) * step));
    tmProcState.set(key, next);
    return next;
  }

  /* Every window the shell currently has open, as Task Manager rows. */
  function openTaskEntries() {
    return [...document.querySelectorAll("#window-layer .window")].map((w) => {
      const appId = w.dataset.app;
      const app = APPS[appId] || {};
      const isTaskManager = appId === "taskmanager";
      /* The Task Manager's own row is always present and never killable. */
      return {
        id: appId,
        win: w,
        title: app.title || appId,
        icon: app.icon || "🪟",
        minimized: w.classList.contains("minimized"),
        focused: w.style.zIndex === String(zTop),
        system: isTaskManager,
        critical: false,
      };
    });
  }

  /* Everyone: open windows first, then the non-closable kernel processes. */
  function taskManagerRows() {
    const apps = openTaskEntries();
    const procs = TM_CRITICAL.map((p) => ({
      id: p.id,
      title: p.name,
      icon: p.powerful ? "⚙" : "⚡",
      minimized: false,
      focused: false,
      system: false,
      critical: true,
      meta: p,
    }));
    return [...procs, ...apps];
  }

  function initTaskManager(win) {
    const listEl = win.querySelector("#tm-list");
    const endBtn = win.querySelector("#tm-endtask");
    let selectedId = null;
    let metrics = { cpu: 8, mem: 22, disk: 3 };

    const randomWalk = (value, min, max, step) => {
      const next = value + (Math.random() * 2 - 1) * step;
      return Math.max(min, Math.min(max, next));
    };

    const renderList = () => {
      const entries = taskManagerRows();
      listEl.innerHTML = entries.length
        ? entries
            .map((e) => {
              const isProc = !!e.critical;
              const base = isProc ? e.meta.base : 4;
              const max = isProc ? 3.2 : 26;
              const cpu = e.system ? 1.2 : Math.round(tmSample(e.id + ":cpu", base, max, isProc ? 0.4 : 6) * 10) / 10;
              const mem = e.system
                ? 42
                : isProc
                  ? Math.round(tmSample(e.id + ":mem", e.meta.mem * 0.9, e.meta.mem * 1.3, 9))
                  : Math.round(randomWalk(60, 12, 340, 40));
              const disk = isProc ? Math.round(tmSample(e.id + ":disk", 0.2, 1.4, 0.5) * 10) / 10 : Math.round(tmSample(e.id + ":disk", 0.4, 2.4, 0.9) * 10) / 10;
              const status = e.system ? "System" : isProc ? "Background" : e.minimized ? "Suspended" : "Running";
              return `<div class="tm-row${selectedId === e.id ? " selected" : ""}${isProc ? " is-proc" : ""}" data-tm-app="${e.id}" title="${isProc ? "Critical system process — ending it will crash Windows" : ""}">
                <span class="tm-name"><span class="tm-name-icon">${e.icon}</span><span class="tm-name-text">${escapeHtml(e.title)}${isProc ? '<span class="tm-critical-tag">SYSTEM</span>' : ""}</span></span>
                <span class="tm-num">${status}</span>
                <span class="tm-num">${cpu.toFixed(1)}%</span>
                <span class="tm-num">${mem} MB</span>
                <span class="tm-num">${disk.toFixed(1)} MB/s</span>
              </div>`;
            })
            .join("")
        : `<div class="tm-empty">No apps are currently running.</div>`;
      /* Task Manager can never end itself. */
      endBtn.disabled = !selectedId || selectedId === "taskmanager";
    };

    const tickMetrics = () => {
      metrics.cpu = randomWalk(metrics.cpu, 4, 78, 9);
      metrics.mem = randomWalk(metrics.mem, 18, 74, 4);
      metrics.disk = randomWalk(metrics.disk, 1, 62, 8);
      const cpu = Math.round(metrics.cpu);
      const mem = Math.round(metrics.mem);
      const disk = Math.round(metrics.disk);
      const memGB = ((mem / 100) * 8).toFixed(1);
      win.querySelector("#tm-cpu").textContent = cpu + "%";
      win.querySelector("#tm-cpu-bar").style.width = cpu + "%";
      win.querySelector("#tm-mem").textContent = mem + "%";
      win.querySelector("#tm-mem-bar").style.width = mem + "%";
      win.querySelector("#tm-mem-sub").textContent = `${memGB} / 8.0 GB`;
      win.querySelector("#tm-disk").textContent = disk + "%";
      win.querySelector("#tm-disk-bar").style.width = disk + "%";
      win.querySelector("#tm-disk-sub").textContent = `Local Disk (C:) • ${(disk / 4).toFixed(1)} MB/s`;
    };

    listEl.addEventListener("click", (event) => {
      const row = event.target.closest("[data-tm-app]");
      if (!row) return;
      selectedId = row.dataset.tmApp;
      renderList();
    });
    listEl.addEventListener("dblclick", (event) => {
      const row = event.target.closest("[data-tm-app]");
      if (!row) return;
      selectedId = row.dataset.tmApp;
      const target = document.querySelector(`.window[data-app="${CSS.escape(selectedId)}"]`);
      if (target) focusWin(target);
    });

    endBtn.addEventListener("click", () => {
      if (!selectedId || selectedId === "taskmanager") return;
      const proc = TM_CRITICAL.find((p) => p.id === selectedId);
      if (proc) {
        /* Ending a critical process is a bugcheck, not a clean close. */
        runSystemCrash(proc);
        return;
      }
      const closedId = selectedId;
      if (!closeApp(closedId)) return;
      selectedId = null;
      notify(`Ended task: ${appTitle(closedId)}`);
      renderList();
    });

    tickMetrics();
    renderList();
    /* Keep the process list honest while the window is on screen. */
    const refresh = setInterval(() => {
      if (!document.body.contains(win)) {
        clearInterval(refresh);
        return;
      }
      tickMetrics();
      renderList();
    }, 1000);
    win._cleanup = () => clearInterval(refresh);
  }

  /* ============================================================
     SYSTEM CRASH → BLUE SCREEN OF DEATH
     ------------------------------------------------------------
     Ending a critical process (explorer.exe, codeshift-kernel.sys,
     …) from Task Manager is fatal by design: the shell freezes for a
     beat, glitches, then drops into a realistic BSOD with the stop
     code that process would really raise. “Restart now” tears the
     crashed session down and recovers to a clean desktop.
     ============================================================ */
  let systemCrashed = false;
  let bsodTimers = [];

  function clearBsodTimers() {
    bsodTimers.forEach((t) => clearTimeout(t));
    bsodTimers = [];
  }

  const bsodWait = (ms) => new Promise((res) => bsodTimers.push(setTimeout(res, ms)));

  function freezeShell() {
    const freezable = [$("desktop"), $("boot-screen"), $("oobe"), $("lock-screen")].filter(Boolean);
    freezable.forEach((el) => el.classList.add("sys-frozen"));
    document.documentElement.classList.add("sys-glitch");
  }

  function thawShell() {
    document
      .querySelectorAll(".sys-frozen")
      .forEach((el) => el.classList.remove("sys-frozen"));
    document.documentElement.classList.remove("sys-glitch", "sys-crashed");
  }

  async function runSystemCrash(proc) {
    if (systemCrashed) return;
    systemCrashed = true;
    const failedName = proc.failed || proc.name;
    const stopCode = proc.code || "CRITICAL_PROCESS_DIED";
    clearBsodTimers();

    /* 1 — freeze: a short, believable hang with two flicker bursts. */
    playUISound("window");
    freezeShell();
    await bsodWait(700);

    /* 2 — mid-glitch toast, exactly like a dying process tracing. */
    shellToast({
      title: `${failedName} has stopped working`,
      body: "Windows is collecting error information…",
      icon: "⚠️",
      timeout: 3000,
    });
    await bsodWait(650);

    /* 3 — hand over to the blue screen. */
    const bsod = $("bsod");
    if (!bsod) {
      thawShell();
      systemCrashed = false;
      return;
    }
    const percentEl = bsod.querySelector("#bsod-percent");
    const failedEl = bsod.querySelector("#bsod-failed");
    const messageEl = bsod.querySelector("#bsod-message");
    if (failedEl) failedEl.textContent = failedName;
    if (messageEl) messageEl.textContent = `Stop code: ${stopCode}`;
    if (percentEl) percentEl.textContent = "0";

    document.documentElement.classList.add("sys-crashed");
    bsod.classList.remove("hidden", "leaving");
    requestAnimationFrame(() => bsod.classList.add("show"));

    /* 4 — the progress counter that everyone remembers. */
    let pct = 0;
    while (pct < 100) {
      await bsodWait(90 + Math.random() * 140);
      if (!systemCrashed) return;
      pct = Math.min(100, pct + Math.ceil(Math.random() * 7));
      if (percentEl) percentEl.textContent = String(pct);
    }
  }

  function restartFromBsod() {
    const bsod = $("bsod");
    if (!bsod) return;
    clearBsodTimers();
    bsod.classList.add("leaving");
    bsod.classList.remove("show");
    setTimeout(() => {
      bsod.classList.add("hidden");
      bsod.classList.remove("leaving");
      /* Tear down every window, including the crashed Task Manager, so the
         recovered desktop starts clean exactly like a real reboot. */
      document.querySelectorAll("#window-layer .window").forEach((w) => {
        if (typeof w._cleanup === "function") {
          try { w._cleanup(); } catch (err) { console.warn(err); }
        }
        w.remove();
      });
      running.clear();
      if (typeof updateTaskRunState === "function") updateTaskRunState();
      if (typeof closeCtxMenu === "function") closeCtxMenu();
      thawShell();
      systemCrashed = false;
      shellToast({ title: "Windows 12 Web", body: "Your PC restarted normally.", icon: "✅" });
    }, 420);
  }

  (function wireBsod() {
    const bsod = $("bsod");
    if (!bsod) return;
    const restart = bsod.querySelector("#bsod-restart");
    if (restart) restart.addEventListener("click", restartFromBsod);
    /* Any key restarts too, as on a real machine. */
    addEventListener("keydown", (e) => {
      if (!e.isTrusted || bsod.classList.contains("hidden")) return;
      e.preventDefault();
      restartFromBsod();
    });
  })();

  window.shellCrashSystem = (failedName = "codeshift-kernel.sys", code = "CRITICAL_PROCESS_DIED") => {
    runSystemCrash({ failed: failedName, name: failedName, code });
  };

  /* ============================================================
     HARDWARE & DEVICE MANAGER
     ------------------------------------------------------------
     A native Fluent app that surfaces the browser's real hardware:
     the Battery Status API (live level, charging, charge times) and
     Web Bluetooth (scan, pair, GATT battery), plus storage quota and
     the User-Agent platform. Everything is driven by the shared
     hardware bridge defined near the top of this file.
     ============================================================ */
  function contentDeviceManager() {
    return `<div class="app-devmgr" id="device-manager-app">
      <header class="devmgr-head">
        <div class="devmgr-title">
          <span class="devmgr-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
              <rect x="2" y="5" width="13" height="10" rx="1.6"/><path d="M6 19h5m-2.5-4v4"/>
              <path d="m17 9 4-2.4M21 6.6v9.8L17 14"/>
            </svg>
          </span>
          <div><strong>Hardware &amp; Device Manager</strong><small id="devmgr-status">Enumerating devices…</small></div>
        </div>
        <div class="devmgr-head-actions">
          <button type="button" class="devmgr-btn" data-devmgr-action="refresh" title="Refresh hardware state">Refresh</button>
        </div>
      </header>

      <nav class="devmgr-tabs" role="tablist" aria-label="Device Manager sections">
        <button type="button" class="devmgr-tab active" role="tab" aria-selected="true" data-devmgr-tab="overview">Overview</button>
        <button type="button" class="devmgr-tab" role="tab" aria-selected="false" data-devmgr-tab="bluetooth">Bluetooth</button>
        <button type="button" class="devmgr-tab" role="tab" aria-selected="false" data-devmgr-tab="logs">Logs</button>
      </nav>

      <div class="devmgr-body">
        <section class="devmgr-panel" data-devmgr-panel="overview">
          <div class="devmgr-hero">
            <div class="devmgr-battery-art" id="devmgr-battery-art" aria-hidden="true">
              <span class="devmgr-battery-shell"><span class="devmgr-battery-fill" id="devmgr-battery-fill"></span></span>
              <span class="devmgr-battery-nub"></span>
            </div>
            <div class="devmgr-hero-copy">
              <span class="devmgr-eyebrow">PHYSICAL BATTERY</span>
              <h2 id="devmgr-battery-level">—</h2>
              <p id="devmgr-battery-state">Reading the Web Battery API…</p>
              <div class="devmgr-charge-bar"><span id="devmgr-charge-bar"></span></div>
            </div>
          </div>

          <div class="devmgr-grid">
            <article class="devmgr-card">
              <h3>Battery status <span class="devmgr-chip" id="devmgr-battery-chip">Battery API</span></h3>
              <dl class="devmgr-facts" id="devmgr-battery-facts"></dl>
              <p class="devmgr-note">Live values stream from <code>navigator.getBattery()</code>. This is the real level of the device running the browser.</p>
            </article>
            <article class="devmgr-card">
              <h3>Bluetooth radio <span class="devmgr-chip" id="devmgr-bt-chip">Web Bluetooth</span></h3>
              <dl class="devmgr-facts" id="devmgr-bt-facts"></dl>
              <p class="devmgr-note">Pairing uses the GATT link and reads the Battery Level characteristic when the device exposes it.</p>
            </article>
            <article class="devmgr-card">
              <h3>Storage &amp; platform</h3>
              <dl class="devmgr-facts" id="devmgr-sys-facts"></dl>
            </article>
          </div>
        </section>

        <section class="devmgr-panel hidden" data-devmgr-panel="bluetooth">
          <div class="devmgr-bt-bar">
            <button type="button" class="devmgr-btn primary" data-devmgr-action="scan" id="devmgr-scan-btn">Scan for devices</button>
            <button type="button" class="devmgr-btn" data-devmgr-action="scan-live" id="devmgr-scan-live-btn">Use real Bluetooth…</button>
            <button type="button" class="devmgr-btn danger hidden" data-devmgr-action="disconnect" id="devmgr-disconnect-btn">Disconnect</button>
            <span class="devmgr-scan-status" id="devmgr-scan-status" role="status" aria-live="polite">Ready to scan.</span>
          </div>
          <div class="devmgr-connected hidden" id="devmgr-connected">
            <span class="devmgr-connected-dot"></span>
            <div><strong id="devmgr-connected-name">—</strong><small id="devmgr-connected-meta">Connected</small></div>
          </div>
          <div class="devmgr-device-list" id="devmgr-device-list" role="list"></div>
        </section>

        <section class="devmgr-panel hidden" data-devmgr-panel="logs">
          <div class="devmgr-log" id="devmgr-log" role="log" aria-live="polite"></div>
        </section>
      </div>
    </div>`;
  }

  /* Device-category glyphs for the Bluetooth list. */
  const DEVMGR_BT_ICONS = {
    headphones: "🎧",
    speaker: "🔊",
    keyboard: "⌨️",
    mouse: "🖱️",
    watch: "⌚",
    phone: "📱",
    other: "📶",
  };

  function initDeviceManager(win) {
    const app = win.querySelector("#device-manager-app");
    if (!app) return;

    const statusLine = app.querySelector("#devmgr-status");
    const batteryFill = app.querySelector("#devmgr-battery-fill");
    const batteryArt = app.querySelector("#devmgr-battery-art");
    const batteryLevel = app.querySelector("#devmgr-battery-level");
    const batteryState = app.querySelector("#devmgr-battery-state");
    const batteryFacts = app.querySelector("#devmgr-battery-facts");
    const batteryChip = app.querySelector("#devmgr-battery-chip");
    const btFacts = app.querySelector("#devmgr-bt-facts");
    const btChip = app.querySelector("#devmgr-bt-chip");
    const sysFacts = app.querySelector("#devmgr-sys-facts");
    const deviceList = app.querySelector("#devmgr-device-list");
    const scanBtn = app.querySelector("#devmgr-scan-btn");
    const scanLiveBtn = app.querySelector("#devmgr-scan-live-btn");
    const disconnectBtn = app.querySelector("#devmgr-disconnect-btn");
    const scanStatus = app.querySelector("#devmgr-scan-status");
    const connectedCard = app.querySelector("#devmgr-connected");
    const connectedName = app.querySelector("#devmgr-connected-name");
    const connectedMeta = app.querySelector("#devmgr-connected-meta");
    const logHost = app.querySelector("#devmgr-log");

    const fact = (label, value) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`;

    /* ---------- battery card ---------- */
    function paintBattery(info) {
      const pct = info.supported ? info.level : 0;
      if (batteryLevel) batteryLevel.textContent = info.supported ? `${pct}%` : "N/A";
      if (batteryFill) {
        batteryFill.style.width = `${Math.max(4, pct)}%`;
        batteryFill.classList.toggle("charging", info.charging);
        batteryFill.classList.toggle("low", info.supported && !info.charging && pct <= 20);
      }
      if (batteryArt) batteryArt.classList.toggle("charging", info.charging);
      if (batteryState) {
        batteryState.textContent = !info.supported
          ? "This browser does not expose the Battery Status API."
          : info.charging
            ? info.level >= 100
              ? "Fully charged"
              : "Charging now"
            : pct <= 20
              ? "Running low — connect a charger"
              : "On battery power";
      }
      if (batteryChip) {
        batteryChip.textContent = info.supported ? "Live · Battery API" : "Unsupported";
        batteryChip.classList.toggle("off", !info.supported);
      }
      if (batteryFacts) {
        batteryFacts.innerHTML = info.supported
          ? [
              fact("Charge level", `${info.level}%`),
              fact("Status", info.charging ? "Charging" : "Discharging"),
              fact("Time to full", info.charging ? hwFormatSeconds(info.chargingTime) : "—"),
              fact("Remaining time", !info.charging ? hwFormatSeconds(info.dischargingTime) : "—"),
            ].join("")
          : fact("Availability", "Battery API not available in this browser");
      }
      if (batteryLevel) batteryLevel.classList.toggle("unsupported", !info.supported);
    }

    /* ---------- bluetooth summary card ---------- */
    function paintBluetooth(state) {
      if (btChip) {
        btChip.textContent = state.supported ? "Web Bluetooth ready" : "Simulated adapter";
        btChip.classList.toggle("off", !state.supported);
      }
      if (btFacts) {
        btFacts.innerHTML = [
          fact("Adapter", state.supported ? "Web Bluetooth available" : "Browser-managed (simulated)"),
          fact("Status", state.connected ? `Connected to ${state.connected.name}` : state.scanning ? "Scanning…" : "Idle"),
          fact("Devices found", String(state.seen.length)),
          fact("Last scan", state.lastScan ? new Date(state.lastScan).toLocaleTimeString() : "Not scanned yet"),
        ].join("");
      }

      if (scanBtn) {
        scanBtn.disabled = state.scanning;
        scanBtn.textContent = state.scanning ? "Scanning…" : "Scan for devices";
      }
      if (scanLiveBtn) {
        scanLiveBtn.disabled = state.scanning || !state.supported;
        scanLiveBtn.title = state.supported
          ? "Open the browser's Bluetooth chooser"
          : "This browser does not support Web Bluetooth";
      }
      if (disconnectBtn) disconnectBtn.classList.toggle("hidden", !state.connected);
      if (scanStatus) {
        scanStatus.textContent = state.scanning
          ? "Scanning nearby Bluetooth devices…"
          : state.connected
            ? `Paired with ${state.connected.name}.`
            : state.lastScan
              ? `${state.seen.length} device(s) found.`
              : "Ready to scan.";
      }

      if (connectedCard && connectedName && connectedMeta) {
        connectedCard.classList.toggle("hidden", !state.connected);
        if (state.connected) {
          connectedName.textContent = state.connected.name;
          const battery = Number.isFinite(state.connected.battery) ? ` · Battery ${state.connected.battery}%` : "";
          connectedMeta.textContent = `${state.connected.services.join(" · ") || "Bluetooth device"}${battery}`;
        }
      }

      if (deviceList) {
        const rows = state.seen;
        deviceList.innerHTML = rows.length
          ? rows
              .map((d) => {
                const icon = DEVMGR_BT_ICONS[d.type] || DEVMGR_BT_ICONS.other;
                const isConnected = state.connectedId === d.id;
                const strength = Math.max(0, Math.min(100, 100 - Math.abs(Number(d.rssi) || 70) * 1.1));
                return `<div class="devmgr-device${isConnected ? " connected" : ""}" role="listitem" data-devmgr-device="${escapeHtml(d.id)}">
                  <span class="devmgr-device-icon">${icon}</span>
                  <span class="devmgr-device-main">
                    <strong>${escapeHtml(d.name)}</strong>
                    <small>${escapeHtml((d.services || []).join(" · ") || "Bluetooth device")}${d.remote ? " · shared by a peer" : ""}</small>
                  </span>
                  <span class="devmgr-signal" title="${Number(d.rssi) || -70} dBm"><span style="width:${strength}%"></span></span>
                  <button type="button" class="devmgr-btn small${isConnected ? " danger" : " primary"}" data-devmgr-connect="${escapeHtml(d.id)}">${isConnected ? "Disconnect" : "Pair"}</button>
                </div>`;
              })
              .join("")
          : `<div class="devmgr-empty">No devices yet — press <strong>Scan for devices</strong> to look for nearby Bluetooth hardware.</div>`;
      }

      if (logHost) {
        const log = window.shellBluetooth.log();
        logHost.innerHTML = log.length
          ? log
              .map(
                (entry) => `<div class="devmgr-log-row ${escapeHtml(entry.kind || "info")}">
                  <span class="devmgr-log-time">${new Date(entry.at).toLocaleTimeString()}</span>
                  <span>${escapeHtml(entry.text || "")}</span>
                </div>`,
              )
              .join("")
          : `<div class="devmgr-empty">No Bluetooth activity yet.</div>`;
      }
    }

    /* ---------- storage + platform ---------- */
    function paintSystem() {
      if (!sysFacts) return;
      const rows = [fact("Platform", navigator.userAgentData?.platform || navigator.platform || "Unknown")];
      sysFacts.innerHTML = rows.join("");
      if (navigator.storage && navigator.storage.estimate) {
        navigator.storage.estimate().then((estimate) => {
          if (!estimate || !sysFacts.isConnected) return;
          const used = (estimate.usage || 0) / 1048576;
          const quota = (estimate.quota || 0) / 1048576;
          sysFacts.innerHTML = [
            fact("Platform", navigator.userAgentData?.platform || navigator.platform || "Unknown"),
            fact("Logical cores", String(navigator.hardwareConcurrency || "—")),
            fact("Storage used", `${used.toFixed(1)} MB`),
            fact("Storage quota", `${quota.toFixed(0)} MB`),
          ].join("");
        }).catch(() => {});
      }
    }

    /* ---------- header summary ---------- */
    function paintStatus(info, btState) {
      if (!statusLine) return;
      const batteryText = info.supported ? `Battery ${info.level}%${info.charging ? " (charging)" : ""}` : "Battery info unavailable";
      const btText = btState.connected ? btState.connected.name : btState.supported ? `${btState.seen.length} Bluetooth device(s)` : "Bluetooth simulated";
      statusLine.textContent = `${batteryText} · ${btText}`;
    }

    let latestBattery = batteryInfo();
    const offBattery = onBatteryChange((info) => {
      latestBattery = info;
      paintBattery(info);
      paintStatus(info, window.shellBluetooth.state());
    });
    const offBluetooth = onBluetoothChange((state) => {
      paintBluetooth(state);
      paintStatus(latestBattery, state);
    });

    /* ---------- interactions ---------- */
    app.querySelectorAll("[data-devmgr-tab]").forEach((tab) => {
      tab.addEventListener("click", () => {
        app.querySelectorAll("[data-devmgr-tab]").forEach((b) => {
          const on = b === tab;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", String(on));
        });
        app.querySelectorAll("[data-devmgr-panel]").forEach((panel) => {
          panel.classList.toggle("hidden", panel.dataset.devmgrPanel !== tab.dataset.devmgrTab);
        });
      });
    });

    app.addEventListener("click", async (event) => {
      const action = event.target.closest("[data-devmgr-action]");
      if (action) {
        const kind = action.dataset.devmgrAction;
        if (kind === "refresh") {
          emitBattery();
          emitBluetooth();
          paintSystem();
        } else if (kind === "scan") {
          playUISound("launch");
          await btStartScan({ mock: true, live: false });
          if (typeof shellToast === "function") shellToast({ title: "Bluetooth", body: `${window.shellBluetooth.state().seen.length} nearby device(s) found.`, icon: "📶" });
        } else if (kind === "scan-live") {
          await btStartScan({ mock: false, live: true });
        } else if (kind === "disconnect") {
          const previous = await btDisconnect();
          if (previous) notify(`${previous.name} disconnected.`);
        }
        return;
      }
      const connect = event.target.closest("[data-devmgr-connect]");
      if (connect) {
        const id = connect.dataset.devmgrConnect;
        if (id === window.shellBluetooth.state().connectedId) {
          const previous = await btDisconnect();
          if (previous) notify(`${previous.name} disconnected.`);
          return;
        }
        const row = window.shellBluetooth.state().seen.find((d) => d.id === id);
        if (row) await btConnect(row);
      }
    });

    paintBattery(latestBattery);
    paintBluetooth(window.shellBluetooth.state());
    paintSystem();
    paintStatus(latestBattery, window.shellBluetooth.state());

    win._cleanup = () => {
      offBattery();
      offBluetooth();
    };
  }

  /* ---------- Microsoft Store: grid + install flow ---------- */
  function initStore(win) {
    const grid = win.querySelector("#store-grid");
    const render = () => {
      grid.innerHTML = STORE_APPS.map((app) => {
        const isInstalled = installedApps.includes(app.id);
        return `<div class="store-card" data-store-app="${app.id}">
          <div class="store-card-icon">${app.icon}</div>
          <div class="store-card-title">${escapeHtml(app.name)}</div>
          <div class="store-card-desc">${escapeHtml(app.desc)}</div>
          <div class="store-progress"><span></span></div>
          <button type="button" class="store-btn${isInstalled ? " installed" : ""}" data-store-action="${app.id}"${isInstalled ? " disabled" : ""}>${isInstalled ? "Installed" : "Install"}</button>
        </div>`;
      }).join("");
    };
    render();

    grid.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-store-action]");
      if (!btn || btn.disabled) return;
      const id = btn.dataset.storeAction;
      installStoreApp(id, btn.closest(".store-card"), render);
    });
  }

  /* Animate a fake download, then register the app + create shortcuts. */
  function installStoreApp(id, card, onDone) {
    const def = STORE_APPS.find((a) => a.id === id);
    if (!def || installedApps.includes(id)) return;
    const btn = card && card.querySelector("[data-store-action]");
    const bar = card && card.querySelector(".store-progress > span");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Installing…";
    }
    playUISound("launch");
    let pct = 0;
    const tick = setInterval(() => {
      pct = Math.min(100, pct + 8 + Math.random() * 16);
      if (bar) bar.style.width = pct + "%";
      if (pct >= 100) {
        clearInterval(tick);
        installedApps = [...new Set([...installedApps, id])];
        saveInstalledApps(installedApps);
        registerStoreApp(id);
        addInstalledShortcut(id);
        renderPinnedApps();
        if (btn) {
          btn.textContent = "Installed";
          btn.classList.add("installed");
        }
        notify(`“${def.name}” was installed. A shortcut is on your Desktop and Start menu.`);
        shellToast({ title: "App installed", body: `${def.name} is ready on your Desktop`, icon: "📦" });
        pushNotification("Microsoft Store", `${def.name} installed successfully.`);
        if (typeof onDone === "function") onDone();
        setTimeout(() => launchApp(id), 350);
      }
    }, 180);
  }

  /* Drop a real shortcut file into the Desktop folder so it renders on the
     desktop, in Explorer, and (via pinned grid) in Start. */
  function addInstalledShortcut(id) {
    const def = STORE_APPS.find((a) => a.id === id);
    if (!def) return;
    const desk = fileSystem.getNode(fileSystem.DESKTOP_PATH);
    if (!desk) return;
    if (desk.children.some((n) => n.shortcutApp === id)) return;
    desk.children.push({
      kind: "file",
      name: def.name,
      type: "shortcut",
      shortcutApp: id,
      size: 1024,
      modified: nowStamp(),
      content: "",
    });
    fileSystem.emit({ type: "create", path: [...fileSystem.DESKTOP_PATH, def.name] });
  }

  /* The Start › Pinned grid must show installed apps too. */
  function renderPinnedApps() {
    const host = $("sm-pinned");
    if (!host) return;
    installedApps.forEach((id) => {
      if (host.querySelector(`.sm-app[data-app="${id}"]`)) return;
      const app = APPS[id];
      if (!app) return;
      const el = document.createElement("div");
      el.className = "sm-app";
      el.dataset.app = id;
      el.innerHTML = `<div class="sm-app-icon">${app.icon}</div><span>${escapeHtml(app.title)}</span>`;
      el.addEventListener("click", () => {
        closePopups();
        launchApp(id);
      });
      host.appendChild(el);
    });
  }

  /* ---------- Store mini-app initializers ---------- */
  function initStoreApp(win, id) {
    if (id === "weather") return;
    if (id === "todo") {
      const input = win.querySelector(".todo-input");
      const addBtn = win.querySelector(".todo-add");
      const list = win.querySelector(".todo-list");
      const KEY = "win11web.todo";
      let items = [];
      try {
        items = JSON.parse(localStorage.getItem(KEY) || "[]") || [];
      } catch { items = []; }
      const persist = () => {
        try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {}
      };
      const draw = () => {
        list.innerHTML = items.length
          ? items.map((t, i) => `<div class="wg-todo-item${t.done ? " done" : ""}" data-i="${i}"><input type="checkbox" ${t.done ? "checked" : ""}><span>${escapeHtml(t.text)}</span><button class="wg-todo-del" title="Remove">×</button></div>`).join("")
          : `<div class="wg-empty">No tasks yet. Add one above.</div>`;
      };
      const add = () => {
        const text = (input.value || "").trim();
        if (!text) return;
        items.push({ text, done: false });
        input.value = "";
        persist();
        draw();
      };
      addBtn.addEventListener("click", add);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
      list.addEventListener("click", (e) => {
        const row = e.target.closest("[data-i]");
        if (!row) return;
        const i = Number(row.dataset.i);
        if (e.target.classList.contains("wg-todo-del")) {
          items.splice(i, 1);
        } else {
          items[i].done = !items[i].done;
        }
        persist();
        draw();
      });
      draw();
      return;
    }
    if (id === "clock") {
      const host = win.querySelector(".world-clock-list");
      const zones = [
        ["Redmond", "America/Los_Angeles"],
        ["New York", "America/New_York"],
        ["London", "Europe/London"],
        ["Berlin", "Europe/Berlin"],
        ["Dubai", "Asia/Dubai"],
        ["Tokyo", "Asia/Tokyo"],
        ["Sydney", "Australia/Sydney"],
      ];
      const draw = () => {
        host.innerHTML = zones.map(([city, tz]) => {
          let time = "--:--";
          try {
            time = new Date().toLocaleTimeString([], { timeZone: tz, hour: "2-digit", minute: "2-digit" });
          } catch {}
          return `<div class="weather-row"><span>${city}</span><strong>${time}</strong></div>`;
        }).join("");
      };
      draw();
      const t = setInterval(() => {
        if (!document.body.contains(win)) { clearInterval(t); return; }
        draw();
      }, 1000);
      win._cleanup = () => clearInterval(t);
      return;
    }
    if (id === "paint") {
      const canvas = win.querySelector(".paint-canvas");
      const ctx = canvas.getContext("2d");
      const color = win.querySelector(".paint-color");
      const size = win.querySelector(".paint-size");
      let drawing = false;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.lineCap = "round";
      const pos = (e) => {
        const r = canvas.getBoundingClientRect();
        return {
          x: (e.clientX - r.left) * (canvas.width / r.width),
          y: (e.clientY - r.top) * (canvas.height / r.height),
        };
      };
      canvas.addEventListener("mousedown", (e) => { drawing = true; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); });
      canvas.addEventListener("mousemove", (e) => {
        if (!drawing) return;
        const p = pos(e);
        ctx.strokeStyle = color.value;
        ctx.lineWidth = Number(size.value);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      });
      addEventListener("mouseup", () => (drawing = false));
      win.querySelector(".paint-clear").addEventListener("click", () => {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      });
      win.querySelector(".paint-save").addEventListener("click", () => {
        const data = canvas.toDataURL("image/png");
        const name = fileSystem.uniqueName(fileSystem.PICTURES_PATH, "painting", ".png");
        fileSystem.addFile(fileSystem.PICTURES_PATH, { name, content: data, type: "png", size: data.length });
        notify(`Saved “${name}” to Pictures.`);
      });
      win._cleanup = () => (drawing = false);
      return;
    }
    if (id === "flappy" || id === "snake") {
      initCanvasGame(win, id);
      return;
    }
  }

  /* Tiny canvas arcade games installed from the Store. */
  function initCanvasGame(win, id) {
    const canvas = win.querySelector(id === "flappy" ? ".flappy-canvas" : ".snake-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let raf = 0;
    let alive = true;

    if (id === "flappy") {
      const W = canvas.width, H = canvas.height;
      let bird = { y: H / 2, vy: 0 };
      let pipes = [];
      let score = 0;
      let over = false;
      let frame = 0;
      const reset = () => { bird = { y: H / 2, vy: 0 }; pipes = []; score = 0; over = false; frame = 0; };
      const flap = () => { if (over) { reset(); return; } bird.vy = -4.6; };
      canvas.addEventListener("mousedown", flap);
      win.addEventListener("keydown", (e) => { if (e.code === "Space") { e.preventDefault(); flap(); } });
      const loop = () => {
        if (!alive) return;
        frame++;
        if (!over) {
          bird.vy += 0.28;
          bird.y += bird.vy;
          if (frame % 90 === 0) {
            const gap = 120, top = 40 + Math.random() * (H - gap - 120);
            pipes.push({ x: W, top });
          }
          pipes.forEach((p) => (p.x -= 2.2));
          pipes = pipes.filter((p) => p.x > -60);
          for (const p of pipes) {
            if (p.x < 90 && p.x + 52 > 50 && (bird.y - 14 < p.top || bird.y + 14 > p.top + 120)) over = true;
            if (!p.scored && p.x + 52 < 50) { p.scored = true; score++; }
          }
          if (bird.y > H - 14 || bird.y < 0) over = true;
        }
        ctx.fillStyle = "#70c5ce";
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#4ec04e";
        pipes.forEach((p) => {
          ctx.fillRect(p.x, 0, 52, p.top);
          ctx.fillRect(p.x, p.top + 120, 52, H - p.top - 120);
        });
        ctx.fillStyle = "#ffd23f";
        ctx.beginPath();
        ctx.arc(50, bird.y, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = "24px Segoe UI, sans-serif";
        ctx.fillText(String(score), W / 2 - 8, 40);
        if (over) {
          ctx.fillStyle = "rgba(0,0,0,.55)";
          ctx.fillRect(0, H / 2 - 50, W, 100);
          ctx.fillStyle = "#fff";
          ctx.font = "22px Segoe UI, sans-serif";
          ctx.fillText("Game Over", W / 2 - 60, H / 2 - 8);
          ctx.font = "15px Segoe UI, sans-serif";
          ctx.fillText("Click to play again", W / 2 - 68, H / 2 + 22);
        }
        raf = requestAnimationFrame(loop);
      };
      loop();
    } else {
      const N = 15, CELL = canvas.width / N;
      let snake = [{ x: 7, y: 7 }];
      let dir = { x: 1, y: 0 };
      let food = { x: 10, y: 7 };
      let score = 0;
      let over = false;
      const placeFood = () => {
        do { food = { x: Math.floor(Math.random() * N), y: Math.floor(Math.random() * N) }; }
        while (snake.some((s) => s.x === food.x && s.y === food.y));
      };
      const reset = () => { snake = [{ x: 7, y: 7 }]; dir = { x: 1, y: 0 }; score = 0; over = false; placeFood(); };
      win.addEventListener("keydown", (e) => {
        const k = e.key;
        if (k === "ArrowUp" && dir.y === 0) dir = { x: 0, y: -1 };
        else if (k === "ArrowDown" && dir.y === 0) dir = { x: 0, y: 1 };
        else if (k === "ArrowLeft" && dir.x === 0) dir = { x: -1, y: 0 };
        else if (k === "ArrowRight" && dir.x === 0) dir = { x: 1, y: 0 };
        else if (k === " " && over) { e.preventDefault(); reset(); }
        if (k.startsWith("Arrow")) e.preventDefault();
      });
      canvas.tabIndex = 0;
      canvas.addEventListener("mousedown", () => canvas.focus());
      let tick = 0;
      const loop = () => {
        if (!alive) return;
        tick++;
        if (!over && tick % 7 === 0) {
          const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };
          if (head.x < 0 || head.y < 0 || head.x >= N || head.y >= N || snake.some((s) => s.x === head.x && s.y === head.y)) {
            over = true;
          } else {
            snake.unshift(head);
            if (head.x === food.x && head.y === food.y) { score++; placeFood(); }
            else snake.pop();
          }
        }
        ctx.fillStyle = "#0b1020";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#ff4d6d";
        ctx.fillRect(food.x * CELL + 2, food.y * CELL + 2, CELL - 4, CELL - 4);
        ctx.fillStyle = "#3ddc84";
        snake.forEach((s) => ctx.fillRect(s.x * CELL + 1, s.y * CELL + 1, CELL - 2, CELL - 2));
        ctx.fillStyle = "#fff";
        ctx.font = "16px Segoe UI, sans-serif";
        ctx.fillText(`Score: ${score}`, 10, 20);
        if (over) {
          ctx.fillStyle = "rgba(0,0,0,.55)";
          ctx.fillRect(0, canvas.height / 2 - 40, canvas.width, 80);
          ctx.fillStyle = "#fff";
          ctx.font = "20px Segoe UI, sans-serif";
          ctx.fillText("Game Over — press Space", 60, canvas.height / 2 + 8);
        }
        raf = requestAnimationFrame(loop);
      };
      placeFood();
      loop();
    }
    win._cleanup = () => {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
    };
  }

  /* ============================================================
   GEMINI API CLIENT
   The key is read from localStorage at call time and sent only to
   Google’s endpoint. It is never embedded in the source, logged, or
   attached to any other request.
   ============================================================ */
  const GEMINI_KEY_STORAGE = "gemini_api_key";
  const GEMINI_MODEL_STORAGE = "gemini_model";
  /* Older, retired models are no longer served on v1beta generateContent —
     Gemini 3.8 Flash is the current default. */
  const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";

  /* A previously stored model may point at a retired model id; migrate it. */
  function getGeminiModel() {
    try {
      const stored = (localStorage.getItem(GEMINI_MODEL_STORAGE) || "").trim();
      if (!stored) return GEMINI_DEFAULT_MODEL;
      if (
        /^gemini-(1\.(0|5)|2\.[05])-/.test(stored) ||
        stored === "gemini-pro"
      ) {
        localStorage.setItem(GEMINI_MODEL_STORAGE, GEMINI_DEFAULT_MODEL);
        return GEMINI_DEFAULT_MODEL;
      }
      return stored;
    } catch {
      return GEMINI_DEFAULT_MODEL;
    }
  }
  const GEMINI_ENDPOINT = (model) =>
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model || getGeminiModel(),
    )}:generateContent`;

  /* System instruction that teaches the model the OS-action protocol.
     Kept small on purpose: the action vocabulary must stay exact.
     The fence is built from String.fromCharCode(96) because backticks
     inside a template literal would terminate this string. */
  const GEMINI_FENCE = String.fromCharCode(96, 96, 96);
  const GEMINI_OS_INSTRUCTION = [
    "You are Gemini inside the Windows 12 Web desktop, a browser operating system.",
    "You can control the computer for the user by emitting system actions.",
    "When (and only when) the user asks you to do something on the machine,",
    "append exactly ONE fenced code block tagged gemini-actions containing JSON.",
    "Never put anything else inside that block. Keep your normal answer outside it.",
    `Format: ${GEMINI_FENCE}gemini-actions\\n{"actions":[{"type":"open_app","app":"notepad"}]}\\n${GEMINI_FENCE}`,
    "Allowed actions (type + fields):",
    "open_app (app) · close_app (app) · minimize_app (app)",
    'set_theme (theme: "dark" | "light" | "toggle")',
    "create_folder (path)",
    "create_file (path, content optional)",
    "notify (title, body)",
    "Valid app names: gemini, notepad, chrome, edge, minecraft, taskmanager, settings,",
    "explorer, terminal, calc, paint, store, photos, camera, music, snipping, code, chess.",
    "Paths are relative to the user profile: Desktop/, Documents/, Downloads/,",
    "Pictures/ (e.g. \"Desktop/budget.txt\").",
    "If no system change is needed, emit no action block at all.",
  ].join(" ");

  function getGeminiKey() {
    try {
      const key = localStorage.getItem(GEMINI_KEY_STORAGE);
      return key && key.trim() ? key.trim() : "";
    } catch {
      /* Storage can be blocked (private mode / file://) — degrade to no key. */
      return "";
    }
  }
  function setGeminiKey(key) {
    try {
      if (key) localStorage.setItem(GEMINI_KEY_STORAGE, key);
      else localStorage.removeItem(GEMINI_KEY_STORAGE);
      return true;
    } catch (err) {
      console.warn("Could not persist the Gemini API key:", err);
      return false;
    }
  }

  /* Minimal, safe markdown → HTML for the assistant’s replies.
     Everything is escaped FIRST, so model output can never inject
     markup; only the whitelisted patterns below are then re-introduced. */
  function renderGeminiMarkdown(src) {
    const escaped = escapeHtml(String(src == null ? "" : src));
    return escaped
      /* fenced code blocks ```lang\n…\n``` */
      .replace(
        /```([\w+-]*)\n?([\s\S]*?)```/g,
        (_, lang, code) => `<pre class="gemini-code"><code>${code.replace(/\n$/, "")}</code></pre>`,
      )
      /* inline code */
      .replace(/`([^`\n]+)`/g, '<code class="gemini-inline-code">$1</code>')
      /* bold then italic */
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      /* headings */
      .replace(/^#{1,6}\s+(.+)$/gm, '<div class="gemini-md-h">$1</div>')
      /* bullet lists — group consecutive "- "/"* " lines */
      .replace(/(?:^|\n)[-*]\s+(.+)(?=\n|$)/g, (m, item) => `\n<li>${item}</li>`)
      .replace(/(<li>[\s\S]*?<\/li>)(?=\n?(?!<li>))/g, '<ul class="gemini-list">$1</ul>')
      /* numbered lists */
      .replace(/(?:^|\n)\d+[.)]\s+(.+)(?=\n|$)/g, (m, item) => `\n<li>${item}</li>`)
      /* links [text](url) — http(s) only */
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
      )
      /* remaining newlines become breaks */
      .replace(/\n/g, "<br>");
  }

  /* ============================================================
   GEMINI OS ACTIONS — function-calling bridge
   ------------------------------------------------------------
   Gemini replies in prose plus one fenced ```gemini-actions```
   JSON block. That block is parsed here and every action is run
   against the real shell: windows open/close, the theme flips, the
   VFS gets folders/files, toasts pop. Anything malformed is
   ignored action-by-action, so a bad payload can never take the
   chat reply down with it.

   Payload shape (either form is accepted):
     { "actions": [ { "type": "open_app", "app": "notepad" } ] }
     [ { "action": "create_file", "path": "Desktop/notes.txt", "content": "…" } ]
   ============================================================ */
  const GEMINI_ACTIONS_BLOCK = /```(?:json|gemini-actions|actions)?\s*\n?([\s\S]*?)```/g;

  /* Friendly aliases → APPS ids, so “Minecraft Web”, “browser”, “files” work. */
  const OS_APP_ALIASES = {
    notepad: "notepad",
    "text editor": "notepad",
    gemini: "gemini",
    "gemini ai": "gemini",
    assistant: "gemini",
    browser: "chrome",
    chrome: "chrome",
    "google chrome": "chrome",
    edge: "edge",
    "microsoft edge": "edge",
    minecraft: "minecraft",
    "minecraft web": "minecraft",
    "minecraft web edition": "minecraft",
    "task manager": "taskmanager",
    taskmanager: "taskmanager",
    settings: "settings",
    explorer: "explorer",
    "file explorer": "explorer",
    files: "explorer",
    terminal: "terminal",
    "command prompt": "terminal",
    cmd: "terminal",
    calculator: "calc",
    calc: "calc",
    paint: "paint",
    store: "store",
    "microsoft store": "store",
    photos: "photos",
    camera: "camera",
    "media player": "music",
    music: "music",
    "snipping tool": "snipping",
    snipping: "snipping",
    "vs code": "code",
    code: "code",
    "control panel": "controlpanel",
    controlpanel: "controlpanel",
    "registry editor": "regedit",
    regedit: "regedit",
    "sticky notes": "stickynotes",
    "minesweeper": "minesweeper",
    chess: "chess",
  };

  function resolveOsApp(value) {
    const raw = String(value == null ? "" : value).trim().toLowerCase();
    if (!raw) return null;
    const fromAlias = OS_APP_ALIASES[raw];
    if (fromAlias && APPS[fromAlias]) return fromAlias;
    if (APPS[raw]) return raw;
    return null;
  }

  function appTitle(appId) {
    return APPS[appId] ? APPS[appId].title : appId;
  }

  /* Resolve “Desktop/notes.txt”, “Documents/x.md” or a bare name into a
     VFS folder path. Unknown folders fall back to the Desktop. */
  function resolveOsFolder(rawPath) {
    const base = fileSystem.DESKTOP_PATH;
    const text = String(rawPath == null ? "" : rawPath)
      .replace(/\\/g, "/")
      .replace(/^[A-Za-z]:\/?/, "")
      .trim();
    const parts = text.split("/").map((p) => p.trim()).filter(Boolean);
    /* Drop the “Users/Local User” prefix when the model spells it out. */
    if (parts[0] && /^users?$/i.test(parts[0])) parts.shift();
    if (parts[0] && /^local user$/i.test(parts[0])) parts.shift();
    if (!parts.length) return { folder: base, name: "" };
    const name = parts.pop();
    if (!parts.length) return { folder: base, name };
    if (/^desktop$/i.test(parts[0])) return { folder: base, name, rest: parts.slice(1) };
    const known = [
      ["documents", fileSystem.DOCUMENTS_PATH],
      ["downloads", fileSystem.DOWNLOADS_PATH],
      ["pictures", fileSystem.PICTURES_PATH],
      ["music", fileSystem.MUSIC_PATH],
      ["desktop", fileSystem.DESKTOP_PATH],
    ].find(([key]) => key === parts[0].toLowerCase());
    if (known) return { folder: known[1], name, rest: parts.slice(1) };
    return { folder: base, name, rest: parts };
  }

  /* Create any missing intermediate folders; returns their path. */
  function ensureOsFolders(parentPath, segments) {
    let current = parentPath.slice();
    for (const seg of segments || []) {
      const safe = String(seg).replace(/[<>:"/\\|?*]/g, "").trim();
      if (!safe) throw new Error("Invalid folder name");
      const existing = fileSystem.getNode([...current, safe]);
      if (existing && existing.children) {
        current = [...current, safe];
        continue;
      }
      if (existing) throw new Error(`“${safe}” already exists and is a file`);
      const made = fileSystem.addFolder(current, safe);
      if (!made || made.error) throw new Error(`Could not create folder “${safe}”`);
      current = [...current, safe];
    }
    return current;
  }

  function safeFileName(name) {
    const clean = String(name == null ? "" : name)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
      .trim()
      .slice(0, 120);
    return clean || "New file.txt";
  }

  /* ---------- individual action handlers ---------- */
  const OS_ACTION_HANDLERS = {
    open_app(a) {
      const id = resolveOsApp(a.app || a.name || a.id || a.target);
      if (!id) throw new Error(`Unknown app “${a.app || a.name || "?"}”`);
      launchApp(id);
      return `Opened ${appTitle(id)}`;
    },
    close_app(a) {
      const id = resolveOsApp(a.app || a.name || a.id || a.target);
      if (!id) throw new Error(`Unknown app “${a.app || a.name || "?"}”`);
      if (!document.querySelector(`.window[data-app="${CSS.escape(id)}"]`)) {
        return `${appTitle(id)} wasn’t running`;
      }
      closeApp(id);
      return `Closed ${appTitle(id)}`;
    },
    minimize_app(a) {
      const id = resolveOsApp(a.app || a.name || a.id || a.target);
      if (!id) throw new Error(`Unknown app “${a.app || a.name || "?"}”`);
      if (!minimizeApp(id)) throw new Error(`${appTitle(id)} isn’t running`);
      return `Minimized ${appTitle(id)}`;
    },
    set_theme(a) {
      const want = String(a.theme || a.mode || a.value || "toggle").toLowerCase();
      let mode;
      if (want === "dark" || want === "light") mode = applyTheme(want === "dark" ? THEMES.DARK : THEMES.LIGHT);
      else mode = toggleTheme();
      return `Theme set to Windows ${mode === THEMES.DARK ? "Dark" : "Light"}`;
    },
    create_folder(a) {
      const raw = a.path || a.name || a.folder || "New folder";
      const { folder, name, rest } = resolveOsFolder(raw);
      const target = ensureOsFolders(folder, rest);
      const safe = String(name || "New folder").replace(/[<>:"/\\|?*]/g, "").trim() || "New folder";
      const existing = fileSystem.getNode([...target, safe]);
      if (existing) {
        if (existing.children) return `Folder “${safe}” already exists`;
        throw new Error(`A file named “${safe}” already exists`);
      }
      const made = fileSystem.addFolder(target, safe);
      if (!made || made.error) throw new Error(`Could not create folder “${safe}”`);
      return `Created folder “${safe}” in ${target[target.length - 1]}`;
    },
    create_file(a) {
      const raw = a.path || a.name || `New file${a.ext || ".txt"}`;
      const { folder, name, rest } = resolveOsFolder(raw);
      const target = ensureOsFolders(folder, rest);
      let fileName = safeFileName(name);
      if (!/\.[^.]+$/.test(fileName)) fileName += ".txt";
      const content = typeof a.content === "string" ? a.content : "";
      const existing = fileSystem.getNode([...target, fileName]);
      if (existing) {
        if (existing.children) throw new Error(`A folder named “${fileName}” already exists`);
        if (existing.readOnly) throw new Error(`“${fileName}” is read-only`);
        existing.content = content;
        existing.size = Math.max(content.length, 0);
        existing.modified = nowStamp();
        fileSystem.emit({ type: "write", path: [...target, fileName] });
        return `Updated “${fileName}”`;
      }
      fileSystem.addFile(target, { name: fileName, content, size: content.length });
      return `Created “${fileName}” in ${target[target.length - 1]}`;
    },
    notify(a) {
      const title = String(a.title || a.app || "Gemini").slice(0, 80);
      const body = String(a.body || a.message || a.text || "").slice(0, 300);
      shellToast({ title, body, icon: a.icon || "🔔" });
      return `Notification: ${title}`;
    },
  };

  const OS_ACTION_TYPES = {
    open_app: "open_app", open: "open_app", launch_app: "open_app", launch: "open_app",
    close_app: "close_app", close: "close_app", quit_app: "close_app",
    minimize_app: "minimize_app", minimize: "minimize_app",
    set_theme: "set_theme", toggle_theme: "set_theme", theme: "set_theme",
    create_folder: "create_folder", make_folder: "create_folder", mkdir: "create_folder", folder: "create_folder",
    create_file: "create_file", write_file: "create_file", make_file: "create_file", file: "create_file",
    notify: "notify", notification: "notify", toast: "notify", show_notification: "notify",
  };

  /* Is this parsed JSON an action list, or an ordinary code sample? */
  function looksLikeOsActions(value) {
    if (!value || typeof value !== "object") return false;
    const list = Array.isArray(value) ? value : Array.isArray(value.actions) ? value.actions : [value];
    return list.some(
      (item) => item && typeof item === "object" && OS_ACTION_TYPES[String(item.type || item.action || item.op || "").toLowerCase()],
    );
  }

  /* Execute one action object. Returns { ok, label } — never throws. */
  function runOsAction(item) {
    try {
      if (!item || typeof item !== "object") return null;
      const rawType = String(item.type || item.action || item.op || "").toLowerCase().trim();
      const handler = OS_ACTION_HANDLERS[OS_ACTION_TYPES[rawType]];
      if (!handler) return { ok: false, label: `Ignored unknown action “${rawType || "?"}”` };
      return { ok: true, label: handler(item) };
    } catch (err) {
      return { ok: false, label: err && err.message ? err.message : "Action failed" };
    }
  }

  /* Strip every action block out of the reply and return the clean text. */
  function extractOsActions(text) {
    const actions = [];
    let clean = String(text == null ? "" : text);
    clean = clean.replace(GEMINI_ACTIONS_BLOCK, (whole, body) => {
      let parsed = null;
      try {
        parsed = JSON.parse(String(body).trim());
      } catch {
        /* Not JSON — leave it as regular assistant text. */
        return whole;
      }
      if (!looksLikeOsActions(parsed)) return whole;
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.actions) ? parsed.actions : [parsed];
      actions.push(...list);
      return "";
    });
    return { actions, clean: clean.replace(/\n{3,}/g, "\n\n").trim() };
  }

  /* Build the confirmation badge appended inside the AI bubble. */
  function renderOsActionLog(results) {
    if (!results.length) return null;
    const wrap = document.createElement("div");
    wrap.className = "gemini-actions";
    const done = results.filter((r) => r.ok).length;
    wrap.innerHTML = `<div class="gemini-actions-head">
      <span class="gemini-actions-badge">⚡ ${done}/${results.length} system action${results.length === 1 ? "" : "s"} executed</span>
    </div><ul class="gemini-actions-list"></ul>`;
    const list = wrap.querySelector(".gemini-actions-list");
    results.forEach((r) => {
      const li = document.createElement("li");
      li.className = r.ok ? "ok" : "fail";
      li.innerHTML = `<span class="gemini-actions-dot" aria-hidden="true"></span><span class="gemini-actions-text"></span>`;
      li.querySelector(".gemini-actions-text").textContent = r.label;
      list.appendChild(li);
    });
    return wrap;
  }

  /* Exposed for debugging from the console. */
  window.shellRunOsActions = (list) =>
    (Array.isArray(list) ? list : []).map(runOsAction).filter(Boolean);

  /* ============================================================
   GEMINI INITIALIZER
   Wires the API-key setup card and the real generateContent call.
   ============================================================ */
  function initGemini(win) {
    const stream = win.querySelector("#gemini-stream");
    const form = win.querySelector("#gemini-form");
    const input = win.querySelector("#gemini-input");
    const suggest = win.querySelector("#gemini-suggest");
    const clearBtn = win.querySelector("#gemini-clear");
    const gearBtn = win.querySelector("#gemini-settings");
    const subtitle = win.querySelector("#gemini-subtitle");

    const setup = win.querySelector("#gemini-setup");
    const keyInput = win.querySelector("#gemini-key-input");
    const keySave = win.querySelector("#gemini-key-save");
    const keyCancel = win.querySelector("#gemini-key-cancel");
    const keyRemove = win.querySelector("#gemini-key-remove");
    const keyToggle = win.querySelector("#gemini-key-toggle");
    const setupError = win.querySelector("#gemini-setup-error");
    if (!stream || !form || !input) return;

    let busy = false;

    const showError = (msg) => {
      if (!setupError) return;
      setupError.textContent = msg;
      setupError.classList.toggle("hidden", !msg);
    };

    /* ---------- setup card visibility ---------- */
    const openSetup = () => {
      if (!setup) return;
      const existing = getGeminiKey();
      if (keyInput) keyInput.value = "";
      if (keyRemove) keyRemove.classList.toggle("hidden", !existing);
      showError("");
      setup.classList.remove("hidden");
      if (gearBtn) gearBtn.setAttribute("aria-expanded", "true");
      setTimeout(() => keyInput && keyInput.focus(), 60);
    };
    const closeSetup = () => {
      if (!setup) return;
      setup.classList.add("hidden");
      if (gearBtn) gearBtn.setAttribute("aria-expanded", "false");
      showError("");
    };
    const refreshKeyUi = () => {
      const has = !!getGeminiKey();
      if (subtitle) {
        subtitle.textContent = has ? `Connected · ${getGeminiModel()}` : "Your AI assistant";
      }
      return has;
    };

    /* ---------- message helpers ---------- */
    const bubble = (role, text, asHtml = false) => {
      const el = document.createElement("div");
      el.className = `gemini-msg ${role}`;
      const avatar =
        role === "user"
          ? `<span class="gemini-avatar">You</span>`
          : `<span class="gemini-avatar">${GEMINI_LOGO(18)}</span>`;
      el.innerHTML = `${avatar}<div class="gemini-bubble"></div>`;
      const target = el.querySelector(".gemini-bubble");
      if (asHtml) target.innerHTML = text;
      else target.textContent = text;
      stream.appendChild(el);
      stream.scrollTop = stream.scrollHeight;
      return el;
    };

    const greet = () => {
      stream.innerHTML = "";
      if (getGeminiKey()) {
        bubble(
          "ai",
          "Hi! I’m connected to Gemini — and I can control this PC for you. Ask a question, or tell me to open an app, switch the theme, or create a file on your Desktop.",
        );
        if (suggest) suggest.classList.remove("hidden");
      } else {
        bubble(
          "ai",
          "Welcome! Add your Google Gemini API key to start chatting — I’ll keep it safely in this browser.",
        );
      }
    };

    /* “Gemini is typing…” indicator, returned so the caller can remove it. */
    const showTyping = () => {
      const el = document.createElement("div");
      el.className = "gemini-msg ai";
      el.innerHTML =
        `<span class="gemini-avatar">${GEMINI_LOGO(18)}</span>` +
        `<div class="gemini-bubble"><span class="gemini-typing">Gemini is typing<span class="gemini-dots"><i></i><i></i><i></i></span></span></div>`;
      stream.appendChild(el);
      stream.scrollTop = stream.scrollHeight;
      return el;
    };

    /* ---------- the real API call ---------- */
    async function askGemini(prompt) {
      const key = getGeminiKey();
      if (!key) {
        openSetup();
        return;
      }
      const typing = showTyping();
      try {
        const model = getGeminiModel();
        const res = await fetch(`${GEMINI_ENDPOINT(model)}?key=${encodeURIComponent(key)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            systemInstruction: { role: "system", parts: [{ text: GEMINI_OS_INSTRUCTION }] },
          }),
        });

        if (!res.ok) {
          let detail = `HTTP ${res.status}`;
          try {
            const err = await res.json();
            detail = (err && err.error && err.error.message) || detail;
          } catch {
            /* non-JSON error body — keep the status text */
          }
          if (res.status === 400 && /api key not valid/i.test(detail)) {
            throw new Error(
              "That API key was rejected by Google. Check it and try again.",
            );
          }
          if (res.status === 403) {
            throw new Error("This API key isn’t authorised for Gemini. Check its permissions.");
          }
          if (/not found|not supported/i.test(detail)) {
            throw new Error(`Model ${getGeminiModel()} isn’t available for this key — try again later.`);
          }
          if (res.status === 429) {
            throw new Error("Rate limit reached for this key. Wait a moment and retry.");
          }
          throw new Error(detail);
        }

        const data = await res.json();
        const text =
          data &&
          data.candidates &&
          data.candidates[0] &&
          data.candidates[0].content &&
          data.candidates[0].content.parts &&
          data.candidates[0].content.parts[0] &&
          data.candidates[0].content.parts[0].text;

        typing.remove();
        if (text) {
          /* Split prose from any ```gemini-actions``` block, run the actions
             FIRST (so the badge can never desync from the text), then paint
             the bubble with the clean answer plus the execution log. */
          let reply = String(text);
          let results = [];
          try {
            const parsed = extractOsActions(text);
            reply = parsed.clean;
            results = parsed.actions.map(runOsAction).filter(Boolean);
          } catch (err) {
            console.warn("Gemini action parsing failed:", err);
          }
          const msg = bubble("ai", renderGeminiMarkdown(reply || "Done."), true);
          const log = renderOsActionLog(results);
          if (log) {
            const b = msg.querySelector(".gemini-bubble");
            if (b) b.appendChild(log);
            stream.scrollTop = stream.scrollHeight;
          }
        } else {
          /* Covers safety blocks and empty candidate lists. */
          const reason =
            data && data.promptFeedback && data.promptFeedback.blockReason;
          bubble(
            "ai",
            reason
              ? `That request was blocked (${reason}). Try rephrasing it.`
              : "Gemini returned an empty response. Try rephrasing your question.",
          );
        }
      } catch (err) {
        typing.remove();
        const msg = err && err.message ? err.message : String(err);
        bubble(
          "ai",
          `⚠️ Couldn’t reach Gemini. ${/failed to fetch|networkerror|load failed/i.test(msg)
              ? "Check your internet connection."
              : msg}`,
        );
      } finally {
        busy = false;
      }
    }

    const send = (text) => {
      const q = String(text || "").trim();
      if (!q || busy) return;
      if (!getGeminiKey()) {
        openSetup();
        return;
      }
      busy = true;
      if (suggest) suggest.classList.add("hidden");
      bubble("user", q);
      input.value = "";
      input.style.height = "auto";
      askGemini(q);
    };

    /* ---------- wiring ---------- */
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      send(input.value);
    });
    input.addEventListener("keydown", (e) => {
      /* Enter sends, Shift+Enter inserts a newline — the usual chat idiom. */
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        send(input.value);
      }
    });
    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = Math.min(input.scrollHeight, 120) + "px";
    });
    if (suggest) {
      suggest.addEventListener("click", (e) => {
        const b = e.target.closest("[data-gemini-prompt]");
        if (b) send(b.dataset.geminiPrompt);
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        greet();
        if (!getGeminiKey()) openSetup();
      });
    }
    if (gearBtn) gearBtn.addEventListener("click", openSetup);
    if (keyCancel) keyCancel.addEventListener("click", closeSetup);

    if (keyToggle && keyInput) {
      keyToggle.addEventListener("click", () => {
        const shown = keyInput.type === "text";
        keyInput.type = shown ? "password" : "text";
        keyToggle.title = shown ? "Show key" : "Hide key";
        keyToggle.setAttribute("aria-label", keyToggle.title);
      });
    }

    if (keySave) {
      keySave.addEventListener("click", () => {
        const raw = keyInput ? keyInput.value.trim() : "";
        if (!raw) {
          showError("Paste a key first, or press Cancel.");
          return;
        }
        /* Sanity check — accept any non-empty printable key (Google keys
           normally start with “AIza”, but don’t hard-block other formats). */
        if (/[\s\u0000-\u001f\u007f]/.test(raw) || raw.length < 10) {
          showError("That doesn’t look like a valid API key — check it for stray spaces or missing characters and paste it again.");
          return;
        }
        if (!setGeminiKey(raw)) {
          showError("This browser blocked local storage, so the key couldn’t be saved.");
          return;
        }
        if (keyInput) keyInput.value = "";
        closeSetup();
        refreshKeyUi();
        greet();
        if (typeof window.shellToast === "function") {
          window.shellToast({
            title: "Gemini",
            body: "API key saved in this browser.",
            icon: "🔐",
          });
        }
      });
    }

    if (keyRemove) {
      keyRemove.addEventListener("click", () => {
        setGeminiKey("");
        closeSetup();
        refreshKeyUi();
        greet();
        if (typeof window.shellToast === "function") {
          window.shellToast({
            title: "Gemini",
            body: "API key removed from this browser.",
            icon: "🗑️",
          });
        }
      });
    }

    /* Enter inside the key field saves, matching the usual form idiom. */
    if (keyInput) {
      keyInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (keySave) keySave.click();
        } else if (e.key === "Escape") {
          closeSetup();
        }
      });
    }

    /* ---------- first paint ---------- */
    refreshKeyUi();
    greet();
    if (!getGeminiKey()) openSetup();
    setTimeout(() => input.focus(), 60);
  }

  /* ============================================================
   SNIPPING TOOL INITIALIZER
   Captures a live region of the page into an offscreen canvas via
   html2canvas-style DOM rasterisation is not available, so we draw
   the visible viewport onto a canvas using the browser’s own
   screenshot-free path: an SVG foreignObject snapshot of the
   document, which works fully offline and needs no permissions.
   ============================================================ */
  function initSnippingTool(win) {
    const newBtn = win.querySelector("#snip-new");
    const saveBtn = win.querySelector("#snip-save");
    const preview = win.querySelector("#snip-preview");
    const placeholder = win.querySelector("#snip-placeholder");
    const status = win.querySelector("#snip-status");
    const meta = win.querySelector("#snip-meta");
    if (!newBtn) return;

    /* The last captured PNG data-URL, ready for the Save button. */
    let shotDataUrl = null;

    /* --- The full-screen capture overlay (created once, reused) --- */
    const overlay = document.createElement("div");
    overlay.className = "snip-overlay hidden";
    overlay.innerHTML = `
      <div class="snip-dim"></div>
      <div class="snip-select" hidden></div>
      <div class="snip-hint">Drag to select an area — Esc to cancel</div>`;
    document.body.appendChild(overlay);
    const selBox = overlay.querySelector(".snip-select");

    let startX = 0, startY = 0, selecting = false;
    let currentRect = null;

    function teardownOverlay() {
      overlay.classList.add("hidden");
      selBox.hidden = true;
      selecting = false;
      currentRect = null;
      document.removeEventListener("keydown", onOverlayKey, true);
    }
    function onOverlayKey(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        teardownOverlay();
        if (status) status.textContent = "Capture cancelled.";
      }
    }

    function beginCapture() {
      if (status) status.textContent = "Drag to select an area…";
      overlay.classList.remove("hidden");
      selBox.hidden = true;
      selecting = false;
      document.addEventListener("keydown", onOverlayKey, true);
    }

    function updateSelection(x, y) {
      const left = Math.min(startX, x);
      const top = Math.min(startY, y);
      const width = Math.abs(x - startX);
      const height = Math.abs(y - startY);
      currentRect = { left, top, width, height };
      selBox.hidden = false;
      selBox.style.left = left + "px";
      selBox.style.top = top + "px";
      selBox.style.width = width + "px";
      selBox.style.height = height + "px";
      if (meta) meta.textContent = `${Math.round(width)} × ${Math.round(height)}`;
    }

    overlay.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      selecting = true;
      startX = e.clientX;
      startY = e.clientY;
      updateSelection(startX, startY);
      overlay.setPointerCapture(e.pointerId);
    });
    overlay.addEventListener("pointermove", (e) => {
      if (!selecting) return;
      updateSelection(e.clientX, e.clientY);
    });
    overlay.addEventListener("pointerup", (e) => {
      if (!selecting) return;
      selecting = false;
      updateSelection(e.clientX, e.clientY);
      const rect = currentRect;
      teardownOverlay();
      if (!rect || rect.width < 4 || rect.height < 4) {
        if (status) status.textContent = "Selection too small — try again.";
        return;
      }
      captureRegion(rect);
    });

    /* Rasterise the chosen region. We snapshot the DOM into an SVG
       foreignObject, draw that onto a canvas and crop to the rect. This
       stays entirely client-side and needs no screen-capture permission. */
    function captureRegion(rect) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext("2d");
      ctx.scale(dpr, dpr);

      /* Fallback: if rasterising the live DOM fails, paint a themed
         placeholder so the flow still completes and Save still works. */
      const finish = (dataUrl) => {
        shotDataUrl = dataUrl;
        if (preview) {
          preview.src = dataUrl;
          preview.classList.remove("hidden");
        }
        if (placeholder) placeholder.classList.add("hidden");
        if (saveBtn) saveBtn.disabled = false;
        if (status) status.textContent = "Snip captured — press Save to keep it.";
        if (meta) meta.textContent = `${w} × ${h} px`;
      };

      try {
        /* Hide our own overlay/window chrome so it isn’t in the shot. */
        const host = win;
        const prevVisibility = host.style.visibility;
        host.style.visibility = "hidden";

        const doc = document.documentElement;
        const clone = doc.cloneNode(true);
        /* Strip scripts and the snip window from the clone. */
        clone.querySelectorAll("script").forEach((n) => n.remove());
        clone.querySelectorAll(".window[data-app='snipping']").forEach((n) => n.remove());

        const cssText = [...document.styleSheets]
          .map((sheet) => {
            try {
              return [...sheet.cssRules].map((r) => r.cssText).join("\n");
            } catch {
              return "";
            }
          })
          .join("\n");

        const html = new XMLSerializer().serializeToString(clone);
        const svg =
          `<svg xmlns="http://www.w3.org/2000/svg" width="${innerWidth}" height="${innerHeight}">` +
          `<foreignObject width="100%" height="100%">` +
          `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${innerWidth}px;height:${innerHeight}px">` +
          `<style>${cssText}</style>${html}</div>` +
          `</foreignObject></svg>`;

        const img = new Image();
        const svgUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        img.onload = () => {
          try {
            ctx.drawImage(
              img,
              rect.left, rect.top, w, h,
              0, 0, w, h,
            );
            finish(canvas.toDataURL("image/png"));
          } catch (err) {
            console.warn("Snip rasterisation failed, using placeholder:", err);
            finish(placeholderShot(w, h));
          } finally {
            host.style.visibility = prevVisibility;
          }
        };
        img.onerror = () => {
          host.style.visibility = prevVisibility;
          finish(placeholderShot(w, h));
        };
        img.src = svgUrl;
      } catch (err) {
        console.warn("Snip capture failed, using placeholder:", err);
        finish(placeholderShot(w, h));
      }
    }

    /* A deterministic themed image used when DOM rasterisation is blocked
       (e.g. a foreignObject taint). Keeps the capture→preview→save flow
       intact rather than dead-ending. */
    function placeholderShot(w, h) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, "#1b3a6b");
      grad.addColorStop(1, "#4a2a7a");
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,.92)";
      g.font = "600 18px 'Segoe UI', sans-serif";
      g.fillText("Snip captured", 18, 34);
      g.font = "13px 'Segoe UI', sans-serif";
      g.fillStyle = "rgba(255,255,255,.75)";
      g.fillText(`${w} × ${h} px`, 18, 56);
      return c.toDataURL("image/png");
    }

    newBtn.addEventListener("click", () => {
      playUISound("window");
      beginCapture();
    });

    saveBtn.addEventListener("click", () => {
      if (!shotDataUrl) return;
      try {
        const stamp = new Date()
          .toLocaleString()
          .replace(/[/:, ]/g, "-");
        const name = fileSystem.uniqueName(fileSystem.PICTURES_PATH, `Snip ${stamp}`, ".png");
        const size = Math.max(
          0,
          Math.floor((shotDataUrl.length - shotDataUrl.indexOf(",") - 1) * 0.75),
        );
        const saved = fileSystem.addFile(fileSystem.PICTURES_PATH, {
          name,
          type: "png",
          content: shotDataUrl,
          size,
        });
        if (!saved) {
          if (status) status.textContent = "Could not save the snip to Pictures.";
          return;
        }
        playUISound("notify");
        if (typeof pushNotification === "function") {
          pushNotification("Snipping Tool", `Saved ${saved.name} to Pictures`);
        }
        if (typeof window.shellToast === "function") {
          window.shellToast({
            title: "Snipping Tool",
            body: `Saved ${saved.name} to Pictures`,
            icon: "✂️",
          });
        }
        if (status) status.textContent = `Saved ${saved.name} to Pictures.`;
        saveBtn.disabled = true;
      } catch (err) {
        console.error("Could not save the snip:", err);
        if (status) status.textContent = "Could not save the snip.";
      }
    });

    /* Make sure a closed window never leaves the overlay behind. */
    win._cleanup = teardownOverlay;
  }

  /* ============================================================
   PAINT INITIALIZER
   ============================================================ */
  function initPaint(win) {
    const canvas = win.querySelector(".paint-canvas");
    const ctx = canvas.getContext("2d");
    const sizeInput = win.querySelector(".paint-size");
    const sizeLabel = win.querySelector(".paint-size-val");
    const colorInput = win.querySelector(".paint-color");
    const swatchHost = win.querySelector("[data-paint-swatches]");

    let tool = "brush";
    let currentColor = colorInput.value;
    let drawing = false;
    let last = null;

    const paintBackground = () => {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };
    paintBackground();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    /* Colour swatches. */
    swatchHost.innerHTML = PAINT_SWATCHES.map(
      (c) =>
        `<button type="button" class="paint-swatch${c === currentColor ? " active" : ""}" data-paint-swatch="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`,
    ).join("");

    const setActiveSwatch = () => {
      swatchHost.querySelectorAll(".paint-swatch").forEach((el) => {
        el.classList.toggle("active", el.dataset.paintSwatch.toLowerCase() === currentColor.toLowerCase());
      });
    };

    const setTool = (next) => {
      tool = next;
      win.querySelectorAll("[data-paint-tool]").forEach((b) => {
        b.classList.toggle("active", b.dataset.paintTool === next);
      });
    };

    /* Map a pointer event to canvas pixel coordinates. */
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) * (canvas.width / r.width),
        y: (e.clientY - r.top) * (canvas.height / r.height),
      };
    };

    const strokeTo = (p) => {
      if (!last) return;
      ctx.strokeStyle = tool === "eraser" ? "#ffffff" : currentColor;
      ctx.lineWidth = Number(sizeInput.value);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last = p;
    };

    const beginStroke = (e) => {
      drawing = true;
      last = pos(e);
      /* A tap should still leave a dot. */
      ctx.fillStyle = tool === "eraser" ? "#ffffff" : currentColor;
      ctx.beginPath();
      ctx.arc(last.x, last.y, Number(sizeInput.value) / 2, 0, Math.PI * 2);
      ctx.fill();
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    };
    const moveStroke = (e) => {
      if (!drawing) return;
      strokeTo(pos(e));
    };
    const endStroke = () => {
      drawing = false;
      last = null;
    };

    /* Pointer Events cover mouse, touch and stylus in one path. */
    canvas.addEventListener("pointerdown", beginStroke);
    canvas.addEventListener("pointermove", moveStroke);
    canvas.addEventListener("pointerup", endStroke);
    canvas.addEventListener("pointerleave", endStroke);
    canvas.addEventListener("pointercancel", endStroke);

    win.addEventListener("click", (event) => {
      const toolBtn = event.target.closest("[data-paint-tool]");
      if (toolBtn) {
        setTool(toolBtn.dataset.paintTool);
        return;
      }
      const swatch = event.target.closest("[data-paint-swatch]");
      if (swatch) {
        currentColor = swatch.dataset.paintSwatch;
        colorInput.value = currentColor;
        setActiveSwatch();
        return;
      }
      const action = event.target.closest("[data-paint-action]");
      if (!action) return;
      if (action.dataset.paintAction === "clear") {
        paintBackground();
        notify("Canvas cleared.");
      } else if (action.dataset.paintAction === "save") {
        const data = canvas.toDataURL("image/png");
        const name = fileSystem.uniqueName(fileSystem.PICTURES_PATH, "painting", ".png");
        fileSystem.addFile(fileSystem.PICTURES_PATH, {
          name,
          content: data,
          type: "png",
          size: data.length,
          modified: nowStamp(),
        });
          notify(`Saved “${name}” to Pictures.`);
          shellToast({ title: "Screenshot saved", body: `“${name}” was saved to Pictures`, icon: "🖼️" });
          pushNotification("Paint", `“${name}” was saved to Pictures.`);
        } else if (action.dataset.paintAction === "wallpaper") {
        const data = canvas.toDataURL("image/png");
        if (typeof window.shellSetWallpaperFromFile === "function") {
          window.shellSetWallpaperFromFile(data, "Paint artwork");
          notify("Desktop background updated from Paint.");
          shellToast({ title: "Wallpaper updated", body: "Your Paint artwork is now the desktop background", icon: "🎨" });
          pushNotification("Personalization", "Desktop wallpaper updated from Paint.");
        }
      }
    });

    colorInput.addEventListener("input", () => {
      currentColor = colorInput.value;
      setActiveSwatch();
    });
    sizeInput.addEventListener("input", () => {
      sizeLabel.textContent = sizeInput.value;
    });

    win._cleanup = () => {
      drawing = false;
      last = null;
    };
  }

  function initChess(win) {
    const app = win.querySelector(".chess-app");
    const boardEl = app.querySelector(".chess-board");
    const modeEl = app.querySelector(".chess-mode");
    const statusEl = app.querySelector(".chess-turn-status");
    const historyEl = app.querySelector(".chess-move-list");
    const resultEl = app.querySelector(".chess-result");
    const resultTitle = app.querySelector("#chess-result-title");
    const resultDetail = app.querySelector(".chess-result-detail");
    const glyph = { w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" }, b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" } };
    const pieceNames = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
    const files = "abcdefgh";
    const pieceValue = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
    let board, turn, selected, choices, enPassant, rights, captured, history, finished;
    let aiTimer = 0;
    let version = 0;
    const inBounds = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
    const squareName = (r, c) => `${files[c]}${8 - r}`;
    const cloneBoard = (state) => state.map((row) => row.map((piece) => piece && { ...piece }));
    const initialPosition = () => {
      const state = Array.from({ length: 8 }, () => Array(8).fill(null));
      const back = ["r", "n", "b", "q", "k", "b", "n", "r"];
      for (let c = 0; c < 8; c++) {
        state[0][c] = { color: "b", type: back[c] };
        state[1][c] = { color: "b", type: "p" };
        state[6][c] = { color: "w", type: "p" };
        state[7][c] = { color: "w", type: back[c] };
      }
      return state;
    };
    const attacked = (state, tr, tc, by) => {
      const pawnRow = tr + (by === "w" ? 1 : -1);
      for (const dc of [-1, 1]) if (inBounds(pawnRow, tc + dc) && state[pawnRow][tc + dc]?.color === by && state[pawnRow][tc + dc].type === "p") return true;
      for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
        const r = tr + dr, c = tc + dc;
        if (inBounds(r, c) && state[r][c]?.color === by && state[r][c].type === "n") return true;
      }
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if ((dr || dc) && inBounds(tr + dr, tc + dc) && state[tr + dr][tc + dc]?.color === by && state[tr + dr][tc + dc].type === "k") return true;
      }
      const rays = [
        { dirs: [[1,0],[-1,0],[0,1],[0,-1]], pieces: ["r", "q"] },
        { dirs: [[1,1],[1,-1],[-1,1],[-1,-1]], pieces: ["b", "q"] },
      ];
      for (const ray of rays) for (const [dr, dc] of ray.dirs) {
        let r = tr + dr, c = tc + dc, distance = 1;
        while (inBounds(r, c)) {
          const piece = state[r][c];
          if (piece) {
            if (piece.color === by && (ray.pieces.includes(piece.type) || (piece.type === "k" && distance === 1))) return true;
            break;
          }
          r += dr; c += dc; distance++;
        }
      }
      return false;
    };
    const inCheck = (state, color) => {
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        if (state[r][c]?.color === color && state[r][c].type === "k") return attacked(state, r, c, color === "w" ? "b" : "w");
      }
      return true;
    };
    const pseudo = (state, r, c, allowCastle = true) => {
      const piece = state[r][c];
      if (!piece) return [];
      const moves = [];
      const add = (tr, tc, extra = {}) => {
        if (!inBounds(tr, tc)) return false;
        const target = state[tr][tc];
        if (target?.color === piece.color || target?.type === "k") return false;
        moves.push({ fromR: r, fromC: c, toR: tr, toC: tc, ...extra });
        return !target;
      };
      if (piece.type === "p") {
        const dir = piece.color === "w" ? -1 : 1;
        const start = piece.color === "w" ? 6 : 1;
        const end = piece.color === "w" ? 0 : 7;
        const next = r + dir;
        if (inBounds(next, c) && !state[next][c]) {
          add(next, c, next === end ? { promotion: "q" } : {});
          if (r === start && !state[r + 2 * dir][c]) add(r + 2 * dir, c, { doublePawn: true });
        }
        for (const dc of [-1, 1]) {
          const tr = r + dir, tc = c + dc;
          if (!inBounds(tr, tc)) continue;
          if (state[tr][tc]?.color === (piece.color === "w" ? "b" : "w") && state[tr][tc].type !== "k") add(tr, tc, tr === end ? { promotion: "q" } : {});
          else if (enPassant?.r === tr && enPassant.c === tc) moves.push({ fromR: r, fromC: c, toR: tr, toC: tc, enPassant: true });
        }
      } else if (piece.type === "n") {
        for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) add(r + dr, c + dc);
      } else if (piece.type === "k") {
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dr || dc) add(r + dr, c + dc);
        const home = piece.color === "w" ? 7 : 0;
        const enemy = piece.color === "w" ? "b" : "w";
        if (allowCastle && r === home && c === 4 && !inCheck(state, piece.color)) {
          if (rights[piece.color].king && !state[home][5] && !state[home][6] && state[home][7]?.type === "r" && state[home][7].color === piece.color &&
              !attacked(state, home, 5, enemy) && !attacked(state, home, 6, enemy)) moves.push({ fromR: r, fromC: c, toR: home, toC: 6, castle: "king" });
          if (rights[piece.color].queen && !state[home][1] && !state[home][2] && !state[home][3] && state[home][0]?.type === "r" && state[home][0].color === piece.color &&
              !attacked(state, home, 3, enemy) && !attacked(state, home, 2, enemy)) moves.push({ fromR: r, fromC: c, toR: home, toC: 2, castle: "queen" });
        }
      } else {
        const dirs = piece.type === "r" ? [[1,0],[-1,0],[0,1],[0,-1]]
          : piece.type === "b" ? [[1,1],[1,-1],[-1,1],[-1,-1]]
            : [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
        for (const [dr, dc] of dirs) {
          let tr = r + dr, tc = c + dc;
          while (add(tr, tc)) { tr += dr; tc += dc; }
        }
      }
      return moves;
    };
    const perform = (state, move, color) => {
      const piece = state[move.fromR][move.fromC];
      let taken = state[move.toR][move.toC];
      if (move.enPassant) {
        taken = state[move.fromR][move.toC];
        state[move.fromR][move.toC] = null;
      }
      state[move.fromR][move.fromC] = null;
      state[move.toR][move.toC] = move.promotion ? { color, type: move.promotion } : piece;
      if (move.castle) {
        const from = move.castle === "king" ? 7 : 0;
        const to = move.castle === "king" ? 5 : 3;
        state[move.toR][to] = state[move.toR][from];
        state[move.toR][from] = null;
      }
      return { piece, taken };
    };
    const legalFor = (color) => {
      const moves = [];
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (board[r][c]?.color === color) {
        for (const move of pseudo(board, r, c)) {
          const test = cloneBoard(board);
          perform(test, move, color);
          if (!inCheck(test, color)) moves.push(move);
        }
      }
      return moves;
    };
    const renderMoves = () => {
      app.querySelector(".chess-move-count").textContent = `${history.length} move${history.length === 1 ? "" : "s"}`;
      historyEl.innerHTML = history.length
        ? history.map((item, i) => `<div class="chess-history-row"><span>${i + 1}.</span><span>${escapeHtml(item.white || "")}</span><span>${escapeHtml(item.black || "")}</span></div>`).join("")
        : `<p class="chess-history-empty">Your moves will appear here.</p>`;
      historyEl.scrollTop = historyEl.scrollHeight;
    };
    const draw = () => {
      let checkSquare = "";
      if (inCheck(board, turn)) {
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (board[r][c]?.color === turn && board[r][c].type === "k") checkSquare = `${r},${c}`;
      }
      boardEl.innerHTML = board.map((row, r) => row.map((piece, c) => {
        const light = (r + c) % 2 === 0;
        const isSelected = selected?.r === r && selected.c === c;
        const target = choices.some((move) => move.toR === r && move.toC === c);
        const classes = ["chess-square", light ? "light" : "dark"];
        if (isSelected) classes.push("selected");
        if (target) classes.push(piece ? "capture-target" : "move-target");
        if (checkSquare === `${r},${c}`) classes.push("in-check");
        const label = piece ? `${piece.color === "w" ? "White" : "Black"} ${pieceNames[piece.type]}` : "empty";
        const svg = piece ? `<svg class="chess-piece ${piece.color === "w" ? "white-piece" : "black-piece"}" viewBox="0 0 64 64" aria-hidden="true"><text x="32" y="51" text-anchor="middle">${glyph[piece.color][piece.type]}</text></svg>` : "";
        return `<button type="button" role="gridcell" class="${classes.join(" ")}" data-row="${r}" data-col="${c}" aria-label="${label} ${squareName(r, c)}" aria-selected="${isSelected}">${svg}<span class="chess-square-coord">${squareName(r, c)}</span></button>`;
      }).join("")).join("");
      const local = modeEl.value === "local";
      if (!finished) {
        const playerTurn = turn === "w"
          ? (local ? "Player 1's turn" : "Your turn")
          : (local ? "Player 2's turn" : "Computer's turn");
        statusEl.textContent = `${playerTurn}${inCheck(board, turn) ? " · Check" : ""}${modeEl.value === "ai" && turn === "b" ? " · Thinking…" : ""}`;
      }
      app.querySelector('[data-player-name="top"]').textContent = local ? "Player 2" : "Computer";
      app.querySelector('[data-player-name="bottom"]').textContent = local ? "Player 1" : "You";
      app.querySelector('[data-player-note="top"]').textContent = local ? "Black pieces" : "Black · AI";
      app.querySelector('[data-player-note="bottom"]').textContent = local ? "White pieces" : "White · You";
      app.querySelector('[data-player-piece="top"]').textContent = glyph.b.k;
      app.querySelector('[data-player-piece="bottom"]').textContent = glyph.w.k;
      app.querySelector('[data-captured="w"]').innerHTML = captured.w.map((type) => `<span>${glyph.b[type]}</span>`).join("");
      app.querySelector('[data-captured="b"]').innerHTML = captured.b.map((type) => `<span>${glyph.w[type]}</span>`).join("");
      app.querySelector(".chess-mode-caption").textContent = local ? "Two-player local" : "Play against computer";
    };
    const finish = (moves) => {
      if (moves.length) return false;
      finished = true;
      if (inCheck(board, turn)) {
        resultTitle.textContent = turn === "w" ? (modeEl.value === "ai" ? "Computer wins" : "Black wins") : (modeEl.value === "ai" ? "You win!" : "White wins");
        resultDetail.textContent = `${turn === "w" ? "Black" : "White"} wins by checkmate.`;
        statusEl.textContent = "Checkmate";
      } else {
        resultTitle.textContent = "It's a draw";
        resultDetail.textContent = "The game ended in a stalemate.";
        statusEl.textContent = "Draw · Stalemate";
      }
      resultEl.classList.remove("hidden");
      return true;
    };
    function scheduleAI() {
      clearTimeout(aiTimer);
      const expectedVersion = version;
      aiTimer = setTimeout(() => {
        if (finished || modeEl.value !== "ai" || turn !== "b" || expectedVersion !== version) return;
        const moves = legalFor("b");
        if (!moves.length) return;
        const scored = moves.map((move) => {
          const victim = board[move.toR][move.toC] || (move.enPassant ? board[move.fromR][move.toC] : null);
          const next = cloneBoard(board);
          perform(next, move, "b");
          const score = (victim ? pieceValue[victim.type] * 10 - pieceValue[board[move.fromR][move.fromC].type] : 0) +
            (move.promotion ? 90 : 0) + (inCheck(next, "w") ? 4 : 0) + Math.random();
          return { move, score };
        }).sort((a, b) => b.score - a.score);
        commitMove(scored[0].move);
      }, 420);
    }
    function commitMove(move) {
      const mover = turn;
      const movingPiece = board[move.fromR][move.fromC];
      const result = perform(board, move, mover);
      if (result.taken) captured[mover].push(result.taken.type);
      if (movingPiece.type === "k") rights[mover] = { king: false, queen: false };
      if (movingPiece.type === "r") {
        if (move.fromR === 7 && move.fromC === 0) rights.w.queen = false;
        if (move.fromR === 7 && move.fromC === 7) rights.w.king = false;
        if (move.fromR === 0 && move.fromC === 0) rights.b.queen = false;
        if (move.fromR === 0 && move.fromC === 7) rights.b.king = false;
      }
      if (result.taken?.type === "r") {
        if (move.toR === 7 && move.toC === 0) rights.w.queen = false;
        if (move.toR === 7 && move.toC === 7) rights.w.king = false;
        if (move.toR === 0 && move.toC === 0) rights.b.queen = false;
        if (move.toR === 0 && move.toC === 7) rights.b.king = false;
      }
      enPassant = move.doublePawn ? { r: (move.fromR + move.toR) / 2, c: move.fromC } : null;
      turn = mover === "w" ? "b" : "w";
      selected = null;
      choices = [];
      const nextMoves = legalFor(turn);
      const check = inCheck(board, turn);
      const mate = !nextMoves.length && check;
      const san = move.castle
        ? `${move.castle === "king" ? "O-O" : "O-O-O"}${mate ? "#" : check ? "+" : ""}`
        : `${movingPiece.type === "p" ? (result.taken ? files[move.fromC] : "") : ({ k: "K", q: "Q", r: "R", b: "B", n: "N" })[movingPiece.type]}${result.taken ? "x" : ""}${squareName(move.toR, move.toC)}${move.promotion ? "=Q" : ""}${mate ? "#" : check ? "+" : ""}`;
      if (mover === "w") history.push({ white: san, black: "" });
      else if (history.length) history[history.length - 1].black = san;
      version++;
      draw();
      renderMoves();
      if (!finish(nextMoves) && modeEl.value === "ai" && turn === "b") scheduleAI();
    }
    const reset = () => {
      clearTimeout(aiTimer);
      version++;
      board = initialPosition();
      turn = "w";
      selected = null;
      choices = [];
      enPassant = null;
      rights = { w: { king: true, queen: true }, b: { king: true, queen: true } };
      captured = { w: [], b: [] };
      history = [];
      finished = false;
      resultEl.classList.add("hidden");
      statusEl.textContent = modeEl.value === "local" ? "Player 1's turn" : "Your turn";
      renderMoves();
      draw();
    };
    boardEl.addEventListener("click", (event) => {
      const square = event.target.closest(".chess-square");
      if (!square || finished || (modeEl.value === "ai" && turn === "b")) return;
      const r = Number(square.dataset.row), c = Number(square.dataset.col);
      const move = selected && choices.find((item) => item.toR === r && item.toC === c);
      if (move) return commitMove(move);
      if (board[r][c]?.color === turn) {
        selected = { r, c };
        choices = legalFor(turn).filter((item) => item.fromR === r && item.fromC === c);
      } else {
        selected = null;
        choices = [];
      }
      draw();
    });
    app.querySelector(".chess-new-game").addEventListener("click", reset);
    app.querySelector(".chess-play-again").addEventListener("click", reset);
    resultEl.addEventListener("click", (event) => { if (event.target === resultEl) reset(); });
    modeEl.addEventListener("change", reset);
    win._cleanup = () => clearTimeout(aiTimer);
    reset();
  }

  function initCodeEditor(win) {
    const app = win.querySelector(".code-app");
    const fileList = app.querySelector(".code-file-list");
    const tabs = app.querySelector(".code-tabs");
    const textArea = app.querySelector(".code-textarea");
    const gutter = app.querySelector(".code-gutter");
    const highlight = app.querySelector(".code-highlight code");
    const languageSelect = app.querySelector(".code-language");
    const output = app.querySelector(".code-output");
    const terminal = app.querySelector(".code-terminal");
    const preview = app.querySelector(".code-preview");
    const previewFrame = app.querySelector(".code-preview-frame");
    const status = app.querySelector(".code-output-status");
    const statusMessage = app.querySelector(".code-status-message");
    const saveDialog = app.querySelector(".code-save-dialog");
    const saveForm = app.querySelector(".code-save-card");
    const saveError = app.querySelector(".code-save-error");
    const sampleFiles = {
      "main.cpp": `#include <iostream>\n\nint main() {\n    std::cout << "Hello from C++!" << std::endl;\n\n    int total = 0;\n    for (int i = 1; i <= 4; ++i) {\n        total += i;\n    }\n\n    std::cout << "Sum from 1 to 4: " << total << std::endl;\n    return 0;\n}`,
      "Program.cs": `using System;\n\nclass Program\n{\n    static void Main()\n    {\n        string greeting = "Hello from C#!";\n        Console.WriteLine(greeting);\n        Console.WriteLine($"2 + 3 = {2 + 3}");\n    }\n}`,
      "index.html": `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>My live preview</title>\n</head>\n<body>\n  <main class="card">\n    <span class="eyebrow">VS CODE WEB</span>\n    <h1>Hello, web!</h1>\n    <p>Edit the HTML, CSS, or JavaScript, then click Run.</p>\n    <button id="hello-button">Click me</button>\n    <p id="message" aria-live="polite"></p>\n  </main>\n</body>\n</html>`,
      "style.css": `:root {\n  color-scheme: dark;\n  font-family: Inter, "Segoe UI", sans-serif;\n}\nbody {\n  min-height: 100vh;\n  margin: 0;\n  display: grid;\n  place-items: center;\n  color: #edf5ff;\n  background: radial-gradient(circle at top, #21486a, #101723 65%);\n}\n.card {\n  width: min(440px, calc(100% - 48px));\n  padding: 36px;\n  border: 1px solid #ffffff24;\n  border-radius: 20px;\n  background: #ffffff12;\n  box-shadow: 0 24px 80px #0006;\n}\n.eyebrow { color: #80c7ff; letter-spacing: .16em; font-size: 12px; }\nbutton { padding: 10px 18px; border: 0; border-radius: 8px; color: white; background: #0877c9; cursor: pointer; }`,
      "script.js": `const button = document.querySelector("#hello-button");\nconst message = document.querySelector("#message");\n\nbutton?.addEventListener("click", () => {\n  message.textContent = "JavaScript is running!";\n  console.log("Preview button clicked");\n});`,
    };
    const languageFor = (name) => ({
      cpp: "cpp",
      cs: "csharp",
      html: "html",
      css: "css",
      js: "javascript",
    })[(name.split(".").pop() || "").toLowerCase()] || "javascript";
    const languageName = (lang) => ({ javascript: "JavaScript", html: "HTML", css: "CSS", cpp: "C++", csharp: "C#" })[lang] || "Plain Text";
    const files = { ...sampleFiles };
    const fileLanguages = Object.fromEntries(Object.keys(sampleFiles).map((name) => [name, languageFor(name)]));
    let activeFile = null;
    let savedVirtualPath = null;
    let showPanel = "output";
    let previewListener;
    let previewTimer = 0;
    const currentValue = () => textArea.value;
    const setValue = (value) => {
      textArea.value = value;
      refreshFallback();
    };
    const setStatus = (message) => {
      status.textContent = message;
      statusMessage.textContent = message;
    };
    const escapeCode = (source) => source.replace(/[&<>]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]);
    const highlightFallback = (source, lang) => {
      let html = escapeCode(source);
      const tokens = [];
      const replace = (pattern, className) => {
        html = html.replace(pattern, (match) => {
          const token = `\u0000${tokens.length}\u0000`;
          tokens.push(`<span class="code-token-${className}">${match}</span>`);
          return token;
        });
      };
      replace(/(&quot;.*?&quot;|&#39;.*?&#39;|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g, "string");
      replace(/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|&lt;!--[\s\S]*?--&gt;)/g, "comment");
      if (lang === "html") {
        replace(/(&lt;\/?[\w-]+|\/?&gt;|&gt;)/g, "tag");
        replace(/(\b(?:class|id|href|src|style|type|name|value|lang|charset|rel|aria-[\w-]+)(?==))/g, "attribute");
      } else {
        replace(/\b(?:const|let|var|function|return|if|else|for|while|class|new|public|private|static|void|int|string|using|namespace|include|auto|true|false|null|nullptr|this|try|catch|throw|async|await|import|export|from|def|bool|double|float)\b/g, "keyword");
        replace(/\b\d+(?:\.\d+)?\b/g, "number");
        replace(/\b(?:console|std|System|document|window)\b/g, "builtin");
      }
      return html.replace(/\u0000(\d+)\u0000/g, (_, index) => tokens[Number(index)]);
    };
    function refreshFallback() {
      const source = textArea.value;
      const lines = source.split("\n").length;
      gutter.textContent = Array.from({ length: lines }, (_, index) => String(index + 1)).join("\n");
      highlight.innerHTML = `${highlightFallback(source, languageSelect.value)}\n`;
      highlight.parentElement.style.transform = `translate(${-textArea.scrollLeft}px, ${-textArea.scrollTop}px)`;
    }
    const syncActive = () => {
      if (activeFile) files[activeFile] = currentValue();
    };
    const setLanguage = (lang) => {
      languageSelect.value = lang;
      app.querySelector(".code-status-language").textContent = languageName(lang);
      refreshFallback();
    };
    const renderFiles = () => {
      const names = Object.keys(files);
      fileList.innerHTML = names.map((name) =>
        `<button type="button" class="code-file${name === activeFile ? " active" : ""}" role="option" aria-selected="${name === activeFile}" data-code-file="${encodeURIComponent(name)}"><span class="code-file-icon ${fileLanguages[name]}">${({ javascript: "JS", html: "<>", css: "#", cpp: "C+", csharp: "C#" })[fileLanguages[name]] || "◇"}</span>${escapeHtml(name)}</button>`,
      ).join("");
      tabs.innerHTML = names.map((name) =>
        `<button type="button" class="code-tab${name === activeFile ? " active" : ""}" role="tab" aria-selected="${name === activeFile}" data-code-file="${encodeURIComponent(name)}"><span class="code-file-icon ${fileLanguages[name]}">${({ javascript: "JS", html: "<>", css: "#", cpp: "C+", csharp: "C#" })[fileLanguages[name]] || "◇"}</span>${escapeHtml(name)}<span class="code-tab-dirty" aria-label="Unsaved changes">●</span></button>`,
      ).join("");
    };
    const openFile = (name) => {
      if (!(name in files)) return;
      syncActive();
      activeFile = name;
      setLanguage(fileLanguages[name] || languageFor(name));
      setValue(files[name]);
      app.querySelector(".code-status-file").textContent = name;
      savedVirtualPath = null;
      renderFiles();
    };
    const refreshSavedFiles = () => {
      const select = app.querySelector(".code-saved-files");
      const dirs = [
        fileSystem.DOCUMENTS_PATH,
        [...fileSystem.DOCUMENTS_PATH, "Projects"],
      ];
      const saved = dirs.flatMap((dir) => {
        const folder = fileSystem.getNode(dir);
        return folder?.children
          .filter((node) => node.kind === "file" && /\.(cpp|cs|html|css|js)$/i.test(node.name))
          .map((node) => ({ path: [...dir, node.name], name: node.name })) || [];
      });
      select.innerHTML = `<option value="">Saved files…</option>${saved.map((file) => `<option value="${encodeURIComponent(JSON.stringify(file.path))}">${escapeHtml(file.path.slice(-2).join(" / "))}</option>`).join("")}`;
    };
    const loadSavedFile = (path) => {
      const node = fileSystem.getNode(path);
      if (!node || node.kind !== "file" || typeof node.content !== "string") {
        setStatus("That saved file is no longer available.");
        return;
      }
      syncActive();
      const name = node.name;
      files[name] = node.content;
      fileLanguages[name] = languageFor(name);
      activeFile = name;
      savedVirtualPath = [...path];
      setLanguage(fileLanguages[name]);
      setValue(node.content);
      app.querySelector(".code-status-file").textContent = name;
      renderFiles();
      setStatus(`Opened ${name}`);
    };
    const showPanelTab = (panel) => {
      showPanel = panel;
      app.querySelectorAll("[data-code-panel]").forEach((button) => button.classList.toggle("active", button.dataset.codePanel === panel));
      output.classList.toggle("hidden", panel !== "output");
      terminal.classList.toggle("hidden", panel !== "terminal");
      if (panel === "preview") {
        preview.classList.remove("hidden");
        app.querySelector(".code-main").classList.add("code-preview-visible");
      } else if (!preview.classList.contains("code-preview-running")) {
        preview.classList.add("hidden");
        app.querySelector(".code-main").classList.remove("code-preview-visible");
      }
    };
    const reportPreview = (event) => {
      if (event.source !== previewFrame.contentWindow || !event.data || event.data.source !== "code-preview") return;
      const args = (event.data.args || []).map((value) => typeof value === "string" ? value : JSON.stringify(value)).join(" ");
      terminal.textContent += `${event.data.level === "error" ? "ERROR " : ""}${args}\n`;
      terminal.scrollTop = terminal.scrollHeight;
      showPanelTab("terminal");
    };
    previewListener = reportPreview;
    window.addEventListener("message", previewListener);
    const buildPreviewDocument = () => {
      const htmlSource = files["index.html"] || "<main><h1>Live preview</h1></main>";
      const parsed = new DOMParser().parseFromString(htmlSource, "text/html");
      const styleText = (files["style.css"] || "").replace(/<\/style/gi, "<\\/style");
      const scriptText = (files["script.js"] || "").replace(/<\/script/gi, "<\\/script");
      const bridge = `<script>(()=>{const send=(level,args)=>parent.postMessage({source:"code-preview",level,args:Array.from(args).map(v=>{try{return typeof v==="string"?v:JSON.stringify(v)}catch{return String(v)}})},"*");["log","warn","error"].forEach(k=>{const original=console[k].bind(console);console[k]=(...args)=>{original(...args);send(k,args)}});addEventListener("error",e=>send("error",[e.message+" ("+e.lineno+":"+e.colno+")"]));addEventListener("unhandledrejection",e=>send("error",[e.reason?.message||String(e.reason)]))})()</script>`;
      parsed.head.insertAdjacentHTML("beforeend", `<style>${styleText}</style>`);
      parsed.body.insertAdjacentHTML("beforeend", `${bridge}<script>${scriptText}</script>`);
      return `<!doctype html>\n${parsed.documentElement.outerHTML}`;
    };
    const runWeb = () => {
      syncActive();
      preview.classList.add("code-preview-running");
      preview.classList.remove("hidden");
      app.querySelector(".code-main").classList.add("code-preview-visible");
      terminal.textContent = "";
      terminal.classList.remove("code-terminal-error");
      previewFrame.srcdoc = buildPreviewDocument();
      showPanelTab("output");
      setStatus("Web preview updated");
      app.querySelector(".code-status-language").textContent = languageName(languageSelect.value);
    };
    const runNativeLanguage = (source, lang) => {
      const cleanSource = source.replace(/^\s*#.*$/gm, "");
      const tokenPattern = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?:\$?")(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(?:[A-Za-z_]\w*)|(?:::|<<|>>|\+\+|--|\+=|-=|\*=|\/=|<=|>=|==|!=|&&|\|\|)|[{}()[\];,.=+\-*/%<>!:?&|]/gy;
      const tokens = [];
      let offset = 0;
      while (offset < cleanSource.length) {
        tokenPattern.lastIndex = offset;
        const match = tokenPattern.exec(cleanSource);
        if (!match) throw new Error(`unexpected character '${cleanSource[offset]}'`);
        offset = tokenPattern.lastIndex;
        if (!/^\s+$/.test(match[0]) && !match[0].startsWith("//") && !match[0].startsWith("/*")) tokens.push(match[0]);
      }
      const mainName = lang === "cpp" ? "main" : "Main";
      const mainIndex = tokens.findIndex((token, index) =>
        token === mainName && tokens[index + 1] === "(",
      );
      if (mainIndex < 0) throw new Error(`missing ${mainName}() entry point`);
      let bodyStart = mainIndex + 2;
      let parenDepth = 1;
      while (bodyStart < tokens.length && parenDepth) {
        if (tokens[bodyStart] === "(") parenDepth++;
        if (tokens[bodyStart] === ")") parenDepth--;
        bodyStart++;
      }
      if (parenDepth || tokens[bodyStart] !== "{") throw new Error("expected a method body after the entry point");
      const variables = new Map();
      let stdout = "";
      let operations = 0;
      const maxOperations = 30000;
      const fail = (message) => { throw new Error(message); };
      const binaryPrecedence = { "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
      const unquote = (token) => {
        const start = token.startsWith('$"') ? 2 : 1;
        return token.slice(start, -1).replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\t/g, "\t").replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, "\\");
      };
      const evaluate = (expressionTokens) => {
        let cursor = 0;
        const primary = () => {
          const token = expressionTokens[cursor++];
          if (token === undefined) fail("expected an expression");
          if (token === "(") {
            const value = parseBinary(0);
            if (expressionTokens[cursor++] !== ")") fail("expected ')'");
            return value;
          }
          if (token === "!" || token === "-" || token === "+") {
            const value = primary();
            return token === "!" ? !value : token === "-" ? -Number(value) : Number(value);
          }
          if (token.startsWith('"') || token.startsWith("'")) return unquote(token);
          if (token.startsWith('$"')) {
            return unquote(token).replace(/\{([^{}]+)\}/g, (_, expression) => {
              const nested = expression.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z_]\w*|\d+(?:\.\d+)?|[()+\-*/%<>!=]+/g) || [];
              return String(evaluate(nested));
            });
          }
          if (/^\d/.test(token)) return Number(token);
          if (token === "true") return true;
          if (token === "false") return false;
          if (token === "null" || token === "nullptr") return null;
          if (variables.has(token)) return variables.get(token);
          fail(`use of undeclared identifier '${token}'`);
        };
        const parseBinary = (minimum) => {
          let left = primary();
          while (cursor < expressionTokens.length) {
            const operator = expressionTokens[cursor];
            const precedence = binaryPrecedence[operator] || 0;
            if (precedence < minimum) break;
            cursor++;
            const right = parseBinary(precedence + 1);
            switch (operator) {
              case "+": left = typeof left === "string" || typeof right === "string" ? String(left) + String(right) : Number(left) + Number(right); break;
              case "-": left = Number(left) - Number(right); break;
              case "*": left = Number(left) * Number(right); break;
              case "/": left = Number(left) / Number(right); break;
              case "%": left = Number(left) % Number(right); break;
              case "==": left = left == right; break;
              case "!=": left = left != right; break;
              case "<": left = left < right; break;
              case ">": left = left > right; break;
              case "<=": left = left <= right; break;
              case ">=": left = left >= right; break;
              case "&&": left = Boolean(left && right); break;
              case "||": left = Boolean(left || right); break;
            }
          }
          return left;
        };
        const result = parseBinary(1);
        if (cursor !== expressionTokens.length) fail(`unexpected token '${expressionTokens[cursor]}' in expression`);
        return result;
      };
      const splitTopLevel = (items, delimiter) => {
        const parts = [];
        let part = [], depth = 0;
        for (const token of items) {
          if (["(", "[", "{"].includes(token)) depth++;
          if ([")", "]", "}"].includes(token)) depth--;
          if (token === delimiter && depth === 0) {
            parts.push(part); part = [];
          } else part.push(token);
        }
        parts.push(part);
        return parts;
      };
      const executeSimple = (statement) => {
        if (!statement.length) return;
        operations++;
        if (operations > maxOperations) fail("execution stopped: maximum operation limit exceeded");
        if (statement[0] === "return") return { returned: true };
        if (lang === "cpp" && (statement[0] === "cout" || (statement[0] === "std" && statement[1] === "::" && statement[2] === "cout"))) {
          let start = statement[0] === "cout" ? 1 : 3;
          if (statement[start] !== "<<") fail("expected '<<' after cout");
          start++;
          const chunks = splitTopLevel(statement.slice(start), "<<");
          for (const part of chunks) {
            if (!part.length) fail("expected an expression after '<<'");
            if (part.join("") === "std::endl") stdout += "\n";
            else if (part.join("") === "std::flush") continue;
            else stdout += String(evaluate(part));
          }
          return;
        }
        if (lang === "csharp" && statement[0] === "Console" && statement[1] === ".") {
          const method = statement[2];
          if (method !== "WriteLine" && method !== "Write") fail(`'Console.${method}' is not supported`);
          if (statement[3] !== "(" || statement[statement.length - 1] !== ")") fail(`invalid Console.${method} call`);
          const args = splitTopLevel(statement.slice(4, -1), ",");
          if (!args[0]?.length) {
            if (method === "WriteLine") stdout += "\n";
            return;
          }
          let value;
          if (args[0].length === 1 && args[0][0].startsWith('$"')) value = evaluate(args[0]);
          else if (args.length > 1 && args[0][0].startsWith('"')) {
            value = unquote(args[0][0]).replace(/\{(\d+)\}/g, (_, index) =>
              String(evaluate(args[Number(index) + 1] || [])),
            );
          } else value = evaluate(args[0]);
          stdout += String(value) + (method === "WriteLine" ? "\n" : "");
          return;
        }
        let declaration = statement[0] === "const" ? 1 : 0;
        if (statement[declaration] === "std" && statement[declaration + 1] === "::" && statement[declaration + 2] === "string") declaration += 2;
        const types = new Set(["int", "long", "short", "double", "float", "string", "bool", "char", "auto", "var"]);
        if (types.has(statement[declaration])) {
          const name = statement[declaration + 1];
          if (!name || !/^[A-Za-z_]\w*$/.test(name)) fail("expected a variable name");
          const assignAt = statement.indexOf("=");
          variables.set(name, assignAt < 0 ? 0 : evaluate(statement.slice(assignAt + 1)));
          return;
        }
        if (statement.length === 2 && (statement[1] === "++" || statement[1] === "--")) {
          if (!variables.has(statement[0])) fail(`use of undeclared identifier '${statement[0]}'`);
          variables.set(statement[0], Number(variables.get(statement[0])) + (statement[1] === "++" ? 1 : -1));
          return;
        }
        if (statement.length === 2 && (statement[0] === "++" || statement[0] === "--")) {
          if (!variables.has(statement[1])) fail(`use of undeclared identifier '${statement[1]}'`);
          variables.set(statement[1], Number(variables.get(statement[1])) + (statement[0] === "++" ? 1 : -1));
          return;
        }
        const assignmentAt = statement.findIndex((token, index) =>
          ["=", "+=", "-=", "*=", "/="].includes(token) && index > 0,
        );
        if (assignmentAt > 0 && /^[A-Za-z_]\w*$/.test(statement[0])) {
          const name = statement[0];
          if (!variables.has(name)) fail(`use of undeclared identifier '${name}'`);
          const value = evaluate(statement.slice(assignmentAt + 1));
          const operator = statement[assignmentAt];
          const previous = variables.get(name);
          variables.set(name, operator === "=" ? value
            : operator === "+=" ? (typeof previous === "string" ? previous + value : Number(previous) + Number(value))
              : operator === "-=" ? Number(previous) - Number(value)
                : operator === "*=" ? Number(previous) * Number(value)
                  : Number(previous) / Number(value));
          return;
        }
        if (statement[0] === "using" || statement[0] === "namespace" || statement[0] === "public" || statement[0] === "private" || statement[0] === "static") return;
        fail(`unsupported statement near '${statement.slice(0, 3).join(" ")}'`);
      };
      let cursor = bodyStart;
      const parseBalanced = (open, close) => {
        if (tokens[cursor++] !== open) fail(`expected '${open}'`);
        const content = [];
        let depth = 1;
        while (cursor < tokens.length && depth) {
          const token = tokens[cursor++];
          if (token === open) depth++;
          else if (token === close) depth--;
          if (depth) content.push(token);
        }
        if (depth) fail(`expected '${close}'`);
        return content;
      };
      const skipStatement = () => {
        if (tokens[cursor] === "{") {
          cursor++;
          let depth = 1;
          while (cursor < tokens.length && depth) {
            if (tokens[cursor] === "{") depth++;
            else if (tokens[cursor] === "}") depth--;
            cursor++;
          }
          if (depth) fail("expected '}'");
          return;
        }
        if (tokens[cursor] === "for" || tokens[cursor] === "if") {
          const control = tokens[cursor++];
          let depth = 0;
          do {
            const token = tokens[cursor++];
            if (token === "(") depth++;
            else if (token === ")") depth--;
            if (token === undefined) fail("expected ')'");
          } while (depth > 0);
          skipStatement();
          if (control === "if" && tokens[cursor] === "else") {
            cursor++;
            skipStatement();
          }
          return;
        }
        let depth = 0;
        while (cursor < tokens.length) {
          const token = tokens[cursor++];
          if (token === "(" || token === "[") depth++;
          else if (token === ")" || token === "]") depth--;
          if (token === ";" && depth === 0) return;
        }
        fail("missing ';' at end of file");
      };
      const parseStatement = () => {
        operations++;
        if (operations > maxOperations) fail("execution stopped: maximum operation limit exceeded");
        const token = tokens[cursor];
        if (token === "{") {
          cursor++;
          while (cursor < tokens.length && tokens[cursor] !== "}") {
            const result = parseStatement();
            if (result?.returned) return result;
          }
          if (tokens[cursor++] !== "}") fail("expected '}'");
          return;
        }
        if (token === "for") {
          cursor++;
          const header = parseBalanced("(", ")");
          const sections = splitTopLevel(header, ";");
          if (sections.length !== 3) fail("invalid for-loop header");
          executeSimple(sections[0]);
          const bodyStartIndex = cursor;
          skipStatement();
          const bodyEndIndex = cursor;
          let iterations = 0;
          while (sections[1].length ? Boolean(evaluate(sections[1])) : true) {
            if (++iterations > 10000) fail("loop stopped: maximum iteration limit exceeded");
            cursor = bodyStartIndex;
            const body = parseStatement();
            cursor = bodyEndIndex;
            if (body?.returned) return body;
            executeSimple(sections[2]);
          }
          return;
        }
        if (token === "if") {
          cursor++;
          const condition = parseBalanced("(", ")");
          const branchStart = cursor;
          skipStatement();
          const branchEnd = cursor;
          let ifEnd = branchEnd;
          if (tokens[ifEnd] === "else") {
            cursor = ifEnd + 1;
            skipStatement();
            ifEnd = cursor;
          }
          if (evaluate(condition)) {
            cursor = branchStart;
            const branch = parseStatement();
            cursor = ifEnd;
            return branch;
          }
          if (ifEnd !== branchEnd) {
            const alternateStart = branchEnd + 1;
            cursor = alternateStart;
            const alternate = parseStatement();
            cursor = ifEnd;
            return alternate?.returned ? alternate : undefined;
          }
          cursor = branchEnd;
          return;
        }
        const statement = [];
        let depth = 0;
        while (cursor < tokens.length) {
          const next = tokens[cursor++];
          if (next === "(" || next === "[") depth++;
          if (next === ")" || next === "]") depth--;
          if (next === ";" && depth === 0) return executeSimple(statement);
          if (next === "}" && depth === 0) fail("missing ';' before '}'");
          if (next === "return" && depth === 0 && statement.length) fail("missing ';' before 'return'");
          statement.push(next);
        }
        if (statement.length) fail("missing ';' at end of file");
      };
      try {
        parseStatement();
        return { output: stdout, exitCode: 0 };
      } catch (error) {
        return { output: `${lang === "cpp" ? "error:" : "error CS:"} ${error.message}`, exitCode: 1, error: true };
      }
    };
    const run = () => {
      syncActive();
      const lang = languageSelect.value;
      if (lang === "html" || lang === "css" || lang === "javascript") return runWeb();
      preview.classList.remove("code-preview-running");
      preview.classList.add("hidden");
      app.querySelector(".code-main").classList.remove("code-preview-visible");
      let result;
      try {
        result = runNativeLanguage(currentValue(), lang);
      } catch (error) {
        result = {
          output: `${lang === "cpp" ? "error:" : "error CS:"} ${error.message}`,
          exitCode: 1,
          error: true,
        };
      }
      showPanelTab("terminal");
      terminal.textContent = "";
      terminal.textContent = `${result.output}${result.output ? (result.output.endsWith("\n") ? "\n" : "\n\n") : ""}[Process finished with exit code ${result.exitCode}]`;
      terminal.classList.toggle("code-terminal-error", !!result.error);
      setStatus(result.error ? "Build failed" : "Finished");
    };
    const save = () => {
      syncActive();
      saveError.textContent = "";
      saveForm.elements.name.value = savedVirtualPath?.at(-1) || activeFile;
      saveForm.elements.location.value = savedVirtualPath?.at(-2) === "Projects" ? "Projects" : "Documents";
      saveDialog.classList.remove("hidden");
      requestAnimationFrame(() => saveForm.elements.name.focus());
    };
    const openSave = () => {
      const rawName = saveForm.elements.name.value.trim();
      if (!rawName || /[\\/]/.test(rawName)) {
        saveError.textContent = "Enter a file name without a path.";
        return;
      }
      const extension = rawName.match(/\.[a-z0-9]+$/i)?.[0];
      const expected = { cpp: ".cpp", csharp: ".cs", html: ".html", css: ".css", javascript: ".js" }[languageSelect.value];
      const name = extension ? rawName : rawName + expected;
      if (extension && extension.toLowerCase() !== expected) {
        saveError.textContent = `The selected language expects a ${expected} file.`;
        return;
      }
      const base = fileSystem.DOCUMENTS_PATH;
      if (saveForm.elements.location.value === "Projects" && !fileSystem.getNode([...base, "Projects"])) {
        const created = fileSystem.addFolder(base, "Projects");
        if (!created || created.error) {
          saveError.textContent = "Could not create the Documents\\Projects folder.";
          return;
        }
      }
      const dir = saveForm.elements.location.value === "Projects" ? [...base, "Projects"] : base;
      const path = [...dir, name];
      let target = fileSystem.getNode(path);
      if (target && target.kind !== "file") {
        saveError.textContent = "A folder already uses this name.";
        return;
      }
      const source = currentValue();
      if (target) {
        target.content = source;
        target.size = new Blob([source]).size;
        target.type = name.split(".").pop().toLowerCase();
        target.modified = nowStamp();
        fileSystem.emit({ type: "write", path });
      } else {
        target = fileSystem.addFile(dir, { name, content: source, size: new Blob([source]).size, type: name.split(".").pop().toLowerCase() });
      }
      if (!target) {
        saveError.textContent = "Could not save the file to the virtual file system.";
        return;
      }
      savedVirtualPath = path;
      files[name] = source;
      fileLanguages[name] = languageSelect.value;
      activeFile = name;
      app.querySelector(".code-status-file").textContent = name;
      renderFiles();
      refreshSavedFiles();
      saveDialog.classList.add("hidden");
      saveError.textContent = "";
      recordRecentFile(path, "edited");
      setStatus(`Saved to ${path.slice(-2).join("\\")}`);
    };

    renderFiles();
    refreshSavedFiles();
    openFile("index.html");
    textArea.addEventListener("input", () => {
      refreshFallback();
      files[activeFile] = currentValue();
    });
    textArea.addEventListener("scroll", refreshFallback);
    languageSelect.addEventListener("change", () => {
      fileLanguages[activeFile] = languageSelect.value;
      app.querySelector(".code-status-language").textContent = languageName(languageSelect.value);
      refreshFallback();
    });
    fileList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-code-file]");
      if (button) openFile(decodeURIComponent(button.dataset.codeFile));
    });
    tabs.addEventListener("click", (event) => {
      const button = event.target.closest("[data-code-file]");
      if (button) openFile(decodeURIComponent(button.dataset.codeFile));
    });
    app.querySelectorAll("[data-code-action]").forEach((button) => button.addEventListener("click", () => {
      switch (button.dataset.codeAction) {
        case "run": run(); break;
        case "save": save(); break;
        case "refresh": refreshSavedFiles(); setStatus("File list refreshed"); break;
        case "open": refreshSavedFiles(); app.querySelector(".code-saved-files").focus(); break;
        case "refresh-preview": runWeb(); break;
        case "cancel-save": saveDialog.classList.add("hidden"); break;
      }
    }));
    app.querySelectorAll("[data-code-panel]").forEach((button) => button.addEventListener("click", () => showPanelTab(button.dataset.codePanel)));
    app.querySelectorAll("[data-code-view]").forEach((button) => button.addEventListener("click", () => {
      app.querySelectorAll("[data-code-view]").forEach((item) => item.classList.toggle("active", item === button));
      if (button.dataset.codeView === "run") run();
      else if (button.dataset.codeView === "settings") setStatus("Editor settings · native local editor");
    }));
    app.querySelector(".code-saved-files").addEventListener("change", (event) => {
      if (!event.target.value) return;
      try { loadSavedFile(JSON.parse(decodeURIComponent(event.target.value))); }
      catch (error) { console.error("Could not open saved IDE file.", error); setStatus("Could not open the saved file."); }
      event.target.value = "";
    });
    saveForm.addEventListener("submit", (event) => { event.preventDefault(); openSave(); });
    saveDialog.addEventListener("click", (event) => { if (event.target === saveDialog) saveDialog.classList.add("hidden"); });
    win.addEventListener("keydown", (event) => {
      if (event.key === "F5") { event.preventDefault(); run(); }
      if (event.key === "Escape" && !saveDialog.classList.contains("hidden")) saveDialog.classList.add("hidden");
    });
    win._cleanup = () => {
      clearTimeout(previewTimer);
      window.removeEventListener("message", previewListener);
    };
    refreshFallback();
  }

  /* ============================================================
   MINESWEEPER INITIALIZER
   ============================================================ */
  function initMinesweeper(win) {
    const LEVELS = {
      easy: { cols: 9, rows: 9, mines: 10 },
      medium: { cols: 14, rows: 12, mines: 28 },
      hard: { cols: 18, rows: 14, mines: 50 },
    };
    const boardEl = win.querySelector("#ms-board");
    const mineCountEl = win.querySelector("#ms-mines");
    const timeEl = win.querySelector("#ms-time");
    const faceEl = win.querySelector("#ms-face");
    const bannerEl = win.querySelector("#ms-banner");

    let level = "easy";
    let cols, rows, mineTotal;
    let cells = [];
    let started = false;
    let finished = false;
    let flags = 0;
    let revealedCount = 0;
    let timer = 0;
    let timerId = null;

    const idx = (x, y) => y * cols + x;

    const stopTimer = () => {
      if (timerId) clearInterval(timerId);
      timerId = null;
    };
    const startTimer = () => {
      if (timerId) return;
      timerId = setInterval(() => {
        if (!document.body.contains(win)) {
          stopTimer();
          return;
        }
        timer = Math.min(999, timer + 1);
        timeEl.textContent = String(timer).padStart(3, "0");
      }, 1000);
    };

    const neighbours = (x, y) => {
      const out = [];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) out.push(cells[idx(nx, ny)]);
        }
      }
      return out;
    };

    const placeMines = (safeX, safeY) => {
      let placed = 0;
      while (placed < mineTotal) {
        const x = Math.floor(Math.random() * cols);
        const y = Math.floor(Math.random() * rows);
        /* The first click and its neighbours are always safe. */
        if (Math.abs(x - safeX) <= 1 && Math.abs(y - safeY) <= 1) continue;
        const cell = cells[idx(x, y)];
        if (cell.mine) continue;
        cell.mine = true;
        placed++;
      }
      cells.forEach((c) => {
        c.count = c.mine ? 0 : neighbours(c.x, c.y).filter((n) => n.mine).length;
      });
    };

    const draw = () => {
      boardEl.style.gridTemplateColumns = `repeat(${cols}, 30px)`;
      boardEl.innerHTML = cells
        .map((c) => {
          let cls = "ms-cell";
          let label = "";
          if (c.revealed) {
            cls += " revealed";
            if (c.mine) {
              cls += " mine";
              label = "💣";
            } else if (c.count > 0) {
              cls += ` ms-n${c.count}`;
              label = String(c.count);
            }
          } else if (c.flagged) {
            cls += " flag";
            label = "🚩";
          }
          return `<button type="button" class="${cls}" data-x="${c.x}" data-y="${c.y}" aria-label="Cell ${c.x},${c.y}">${label}</button>`;
        })
        .join("");
    };

    const revealFlood = (cell) => {
      const stack = [cell];
      while (stack.length) {
        const c = stack.pop();
        if (c.revealed || c.flagged) continue;
        c.revealed = true;
        revealedCount++;
        if (!c.mine && c.count === 0) {
          neighbours(c.x, c.y).forEach((n) => {
            if (!n.revealed && !n.flagged && !n.mine) stack.push(n);
          });
        }
      }
    };

    const finish = (won) => {
      finished = true;
      stopTimer();
      if (won) {
        cells.forEach((c) => {
          if (c.mine) c.flagged = true;
        });
        flags = mineTotal;
        mineCountEl.textContent = "0";
        faceEl.textContent = "😎";
        bannerEl.textContent = `You cleared the board in ${timer}s!`;
        bannerEl.className = "ms-banner win";
        bannerEl.hidden = false;
        notify("Minesweeper: you win! 🎉");
      } else {
        cells.forEach((c) => {
          if (c.mine) c.revealed = true;
        });
        faceEl.textContent = "😵";
        bannerEl.textContent = "Boom! You hit a mine.";
        bannerEl.className = "ms-banner lose";
        bannerEl.hidden = false;
      }
      draw();
    };

    const reveal = (x, y) => {
      if (finished) return;
      const cell = cells[idx(x, y)];
      if (!cell || cell.revealed || cell.flagged) return;
      if (!started) {
        started = true;
        placeMines(x, y);
        startTimer();
      }
      if (cell.mine) {
        cell.revealed = true;
        finish(false);
        return;
      }
      revealFlood(cell);
      draw();
      if (revealedCount === cols * rows - mineTotal) finish(true);
    };

    const toggleFlag = (x, y) => {
      if (finished) return;
      const cell = cells[idx(x, y)];
      if (!cell || cell.revealed) return;
      if (!cell.flagged && flags >= mineTotal) return;
      cell.flagged = !cell.flagged;
      flags += cell.flagged ? 1 : -1;
      mineCountEl.textContent = String(mineTotal - flags);
      draw();
    };

    const newGame = (nextLevel) => {
      level = nextLevel || level;
      const cfg = LEVELS[level];
      cols = cfg.cols;
      rows = cfg.rows;
      mineTotal = cfg.mines;
      cells = [];
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          cells.push({ x, y, mine: false, count: 0, revealed: false, flagged: false });
        }
      }
      started = false;
      finished = false;
      flags = 0;
      revealedCount = 0;
      timer = 0;
      stopTimer();
      timeEl.textContent = "000";
      mineCountEl.textContent = String(mineTotal);
      faceEl.textContent = "🙂";
      bannerEl.hidden = true;
      bannerEl.className = "ms-banner";
      win.querySelectorAll("[data-ms-level]").forEach((b) => {
        b.classList.toggle("active", b.dataset.msLevel === level);
      });
      draw();
    };

    /* Mouse: left reveals, right flags. */
    boardEl.addEventListener("click", (e) => {
      const cell = e.target.closest("[data-x]");
      if (cell) reveal(Number(cell.dataset.x), Number(cell.dataset.y));
    });
    boardEl.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const cell = e.target.closest("[data-x]");
      if (cell) toggleFlag(Number(cell.dataset.x), Number(cell.dataset.y));
    });
    /* Touch: long-press to flag, short tap to reveal. */
    let pressTimer = null;
    let longPressed = false;
    boardEl.addEventListener(
      "touchstart",
      (e) => {
        const cell = e.target.closest("[data-x]");
        if (!cell) return;
        longPressed = false;
        pressTimer = setTimeout(() => {
          longPressed = true;
          toggleFlag(Number(cell.dataset.x), Number(cell.dataset.y));
          if (navigator.vibrate) navigator.vibrate(20);
        }, 450);
      },
      { passive: true },
    );
    boardEl.addEventListener("touchend", (e) => {
      clearTimeout(pressTimer);
      if (longPressed) {
        /* Suppress the synthetic click that follows a long-press. */
        e.preventDefault();
      }
    });
    boardEl.addEventListener("touchmove", () => clearTimeout(pressTimer), { passive: true });

    faceEl.addEventListener("click", () => newGame());
    win.querySelectorAll("[data-ms-level]").forEach((b) => {
      b.addEventListener("click", () => newGame(b.dataset.msLevel));
    });

    newGame("easy");
    win._cleanup = () => stopTimer();
  }

  /* ============================================================
   STICKY NOTES — collection store + desktop card rendering
   ============================================================ */
  const STICKY_KEY = "win11web.stickyNotes";
  const STICKY_COLORS = ["yellow", "blue", "green", "pink"];

  function readStickyNotes() {
    try {
      const raw = JSON.parse(localStorage.getItem(STICKY_KEY) || "[]");
      return Array.isArray(raw)
        ? raw.filter((n) => n && typeof n.id === "string")
        : [];
    } catch {
      return [];
    }
  }
  function saveStickyNotes(list) {
    try {
      localStorage.setItem(STICKY_KEY, JSON.stringify(list));
    } catch (error) {
      console.warn("Could not persist sticky notes.", error);
    }
  }

  /* Create / update the desktop card for one note. */
  function renderStickyCard(note) {
    const layer = $("sticky-layer");
    if (!layer) return;
    let card = layer.querySelector(`.sticky-note[data-note-id="${CSS.escape(note.id)}"]`);
    if (!card) {
      card = document.createElement("div");
      card.className = "sticky-note";
      card.dataset.noteId = note.id;
      card.innerHTML = `
        <div class="sticky-head">
          <span class="sticky-grip">⋮⋮</span>
          <span class="sticky-dots"></span>
          <button class="sticky-del" title="Delete note" aria-label="Delete note">×</button>
        </div>
        <textarea class="sticky-body" placeholder="Write something…" spellcheck="false"></textarea>`;
      layer.appendChild(card);
      makeStickyDraggable(card, note.id);
      const body = card.querySelector(".sticky-body");
      body.addEventListener("input", () => {
        const list = readStickyNotes();
        const item = list.find((n) => n.id === note.id);
        if (item) {
          item.text = body.value;
          saveStickyNotes(list);
        }
      });
      card.querySelector(".sticky-del").addEventListener("click", () => {
        saveStickyNotes(readStickyNotes().filter((n) => n.id !== note.id));
        card.remove();
        refreshStickyAppWindows();
        notify("Note deleted.");
      });
    }
    card.className = `sticky-note ${note.color || "yellow"}`;
    card.style.left = (note.x != null ? note.x : 120 + Math.random() * 200) + "px";
    card.style.top = (note.y != null ? note.y : 90 + Math.random() * 160) + "px";
    const body = card.querySelector(".sticky-body");
    if (body.value !== (note.text || "")) body.value = note.text || "";
    /* Colour dots in the card header. */
    const dots = card.querySelector(".sticky-dots");
    dots.innerHTML = STICKY_COLORS.map(
      (c) =>
        `<button type="button" class="sticky-dot ${c}" data-sticky-color="${c}" title="${c}" aria-label="Colour ${c}"></button>`,
    ).join("");
    dots.querySelectorAll("[data-sticky-color]").forEach((dot) => {
      dot.addEventListener("click", (e) => {
        e.stopPropagation();
        const list = readStickyNotes();
        const item = list.find((n) => n.id === note.id);
        if (item) {
          item.color = dot.dataset.stickyColor;
          saveStickyNotes(list);
          card.className = `sticky-note ${item.color}`;
          refreshStickyAppWindows();
        }
      });
    });
  }

  function renderAllStickyCards() {
    const layer = $("sticky-layer");
    if (!layer) return;
    const notes = readStickyNotes();
    const ids = new Set(notes.map((n) => n.id));
    /* Drop cards whose note no longer exists. */
    layer.querySelectorAll(".sticky-note").forEach((c) => {
      if (!ids.has(c.dataset.noteId)) c.remove();
    });
    notes.forEach(renderStickyCard);
  }

  /* Drag a sticky card by its header (mouse + touch via Pointer Events). */
  function makeStickyDraggable(card, id) {
    const head = card.querySelector(".sticky-head");
    let dragging = false;
    let offX = 0;
    let offY = 0;
    const onDown = (e) => {
      if (e.target.closest("button")) return;
      dragging = true;
      card.classList.add("dragging");
      const r = card.getBoundingClientRect();
      offX = e.clientX - r.left;
      offY = e.clientY - r.top;
      head.setPointerCapture && head.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    const onMove = (e) => {
      if (!dragging) return;
      const maxX = Math.max(0, innerWidth - card.offsetWidth);
      const maxY = Math.max(0, innerHeight - (typeof window.__taskbarHeight === "function" ? window.__taskbarHeight() : 48) - card.offsetHeight);
      card.style.left = Math.max(0, Math.min(maxX, e.clientX - offX)) + "px";
      card.style.top = Math.max(0, Math.min(maxY, e.clientY - offY)) + "px";
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      card.classList.remove("dragging");
      const list = readStickyNotes();
      const item = list.find((n) => n.id === id);
      if (item) {
        item.x = Number.parseFloat(card.style.left) || 0;
        item.y = Number.parseFloat(card.style.top) || 0;
        saveStickyNotes(list);
      }
    };
    head.addEventListener("pointerdown", onDown);
    head.addEventListener("pointermove", onMove);
    head.addEventListener("pointerup", onUp);
    head.addEventListener("pointercancel", onUp);
  }

  function addStickyNote(color) {
    const list = readStickyNotes();
    const note = {
      id: "note-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      text: "",
      color: color || STICKY_COLORS[list.length % STICKY_COLORS.length],
      x: 120 + (list.length % 5) * 26,
      y: 90 + (list.length % 5) * 30,
    };
    list.push(note);
    saveStickyNotes(list);
    renderStickyCard(note);
    refreshStickyAppWindows();
    return note;
  }

  /* Keep any open Sticky Notes window's list in sync. */
  function refreshStickyAppWindows() {
    document.querySelectorAll('.window[data-app="stickynotes"]').forEach((w) => {
      if (typeof w._refreshStickyList === "function") w._refreshStickyList();
    });
  }

  function initStickyNotesApp(win) {
    const listEl = win.querySelector("#sticky-list");
    const colorsHost = win.querySelector("[data-sticky-colors]");

    colorsHost.innerHTML = STICKY_COLORS.map(
      (c) =>
        `<button type="button" class="sticky-dot ${c}" data-sticky-new="${c}" title="New ${c} note" aria-label="New ${c} note"></button>`,
    ).join("");

    const drawList = () => {
      const notes = readStickyNotes();
      listEl.innerHTML = notes.length
        ? notes
            .map(
              (n) => `<div class="sticky-row" data-sticky-row="${n.id}">
                <span class="sticky-row-swatch" style="background:${
                  { yellow: "#fff275", blue: "#a5d8ff", green: "#b2f2bb", pink: "#ffc9de" }[n.color || "yellow"]
                }"></span>
                <span class="sticky-row-text">${escapeHtml((n.text || "(empty note)").slice(0, 60))}</span>
                <button type="button" data-sticky-focus="${n.id}">Show</button>
                <button type="button" data-sticky-remove="${n.id}">Delete</button>
              </div>`,
            )
            .join("")
        : `<div class="sticky-empty">No notes yet. Click “+ New note” to drop one on the desktop.</div>`;
    };
    win._refreshStickyList = drawList;

    win.querySelector("[data-sticky-add]").addEventListener("click", () => addStickyNote());
    colorsHost.querySelectorAll("[data-sticky-new]").forEach((dot) => {
      dot.addEventListener("click", () => addStickyNote(dot.dataset.stickyNew));
    });
    listEl.addEventListener("click", (e) => {
      const focusBtn = e.target.closest("[data-sticky-focus]");
      if (focusBtn) {
        const card = document.querySelector(`.sticky-note[data-note-id="${CSS.escape(focusBtn.dataset.stickyFocus)}"]`);
        if (card) card.querySelector(".sticky-body").focus();
        return;
      }
      const removeBtn = e.target.closest("[data-sticky-remove]");
      if (removeBtn) {
        const id = removeBtn.dataset.stickyRemove;
        saveStickyNotes(readStickyNotes().filter((n) => n.id !== id));
        const card = document.querySelector(`.sticky-note[data-note-id="${CSS.escape(id)}"]`);
        if (card) card.remove();
        drawList();
      }
    });
    drawList();
  }

  function initRegistryEditor(win) {
    const editor = win.querySelector(".app-regedit");
    const treePane = editor.querySelector(".regedit-tree-pane");
    const address = editor.querySelector(".regedit-address");
    const valuesPath = editor.querySelector(".regedit-values-path");
    const valuesBody = editor.querySelector(".regedit-values-table tbody");
    const emptyState = editor.querySelector(".regedit-empty");
    const status = editor.querySelector(".regedit-status");
    const splitter = editor.querySelector(".regedit-splitter");
    const modal = editor.querySelector(".regedit-modal");
    const form = editor.querySelector(".regedit-dialog");
    const title = editor.querySelector("#regedit-dialog-title");
    const errorBox = editor.querySelector(".regedit-dialog-error");
    const defaultPath = ["HKEY_CURRENT_USER", "Software", "3indows4us", "System"];
    const expandedPaths = new Set([
      "HKEY_CURRENT_USER",
      "HKEY_CURRENT_USER\\Software",
      "HKEY_CURRENT_USER\\Software\\3indows4us",
    ]);
    let currentPath = [...defaultPath];
    let selectedValue = null;
    let dialogMode = "edit";
    let editingValueName = null;
    const pathKey = (path) => path.join("\\");
    const parsePath = (value) => value.split(/[\\/]+/).map((part) => part.trim()).filter(Boolean);

    const setStatus = (message, error = false) => {
      status.textContent = message;
      status.classList.toggle("error", error);
    };
    const renderTreeNode = (key, path) => {
      const nodePath = pathKey(path);
      const expanded = expandedPaths.has(nodePath);
      const selected = nodePath === pathKey(currentPath);
      const children = key.children.map((child) => renderTreeNode(child, [...path, child.name])).join("");
      return `<div class="regedit-tree-node">
        <div class="regedit-tree-row${selected ? " selected" : ""}" role="treeitem" tabindex="${selected ? "0" : "-1"}" aria-expanded="${key.children.length ? expanded : "false"}" data-reg-path="${encodeURIComponent(JSON.stringify(path))}">
          <button type="button" class="regedit-tree-toggle${key.children.length ? "" : " leaf"}" data-reg-toggle="${encodeURIComponent(nodePath)}" aria-label="${expanded ? "Collapse" : "Expand"} ${escapeHtml(key.name)}">${key.children.length ? expanded ? "▾" : "▸" : ""}</button>
          <span class="regedit-key-icon" aria-hidden="true">▰</span><span class="regedit-tree-label">${escapeHtml(key.name)}</span>
        </div>
        ${key.children.length ? `<div class="regedit-tree-children${expanded ? "" : " collapsed"}" role="group">${children}</div>` : ""}
      </div>`;
    };
    const renderTree = () => {
      treePane.innerHTML = registryRoots.map((root) => renderTreeNode(root, [root.name])).join("");
    };

    function renderValues() {
      const key = getRegistryKey(currentPath);
      if (!key) {
        currentPath = ["HKEY_CURRENT_USER"];
        renderValues();
        return;
      }
      address.value = `Computer\\${pathKey(currentPath)}`;
      valuesPath.textContent = pathKey(currentPath);
      valuesBody.innerHTML = key.values.map((value) =>
        `<tr tabindex="0" data-reg-value="${encodeURIComponent(value.name)}"${selectedValue === value.name ? ' class="selected"' : ""}>
          <td><span class="regedit-value-icon" aria-hidden="true">${value.type === "REG_DWORD" ? "▦" : "▤"}</span>${escapeHtml(value.name || "(Default)")}</td>
          <td>${escapeHtml(value.type)}</td><td>${escapeHtml(value.data)}</td>
        </tr>`,
      ).join("");
      emptyState.classList.toggle("hidden", key.values.length > 0);
      renderTree();
      setStatus(`${key.values.length} value${key.values.length === 1 ? "" : "s"}`);
    }
    function navigate(path) {
      if (!getRegistryKey(path)) {
        setStatus("Registry key not found.", true);
        return false;
      }
      currentPath = [...path];
      path.forEach((_, index) => expandedPaths.add(pathKey(path.slice(0, index + 1))));
      selectedValue = null;
      renderValues();
      return true;
    }
    function prepareValueDialog(mode, value = null) {
      dialogMode = mode;
      editingValueName = value ? value.name : null;
      title.textContent = mode === "add" ? "New Registry Value" : "Edit Registry Value";
      form.elements.name.value = value ? value.name : "";
      form.elements.name.readOnly = false;
      form.elements.type.value = value ? value.type : "REG_SZ";
      form.elements.data.value = value ? value.data : "";
      form.elements.type.closest(".regedit-form-field").classList.toggle("hidden", mode === "key");
      form.elements.data.closest(".regedit-form-field").classList.toggle("hidden", mode === "key");
      errorBox.textContent = "";
      modal.classList.remove("hidden");
      requestAnimationFrame(() => form.elements.name.focus());
    }
    const closeDialog = () => {
      modal.classList.add("hidden");
      errorBox.textContent = "";
    };
    function editRow(row) {
      if (!row) return;
      const name = decodeURIComponent(row.dataset.regValue);
      const value = getRegistryKey(currentPath)?.values.find((item) => item.name === name);
      if (value) prepareValueDialog("edit", value);
    }

    treePane.addEventListener("click", (event) => {
      const toggle = event.target.closest("[data-reg-toggle]");
      if (toggle && !toggle.classList.contains("leaf")) {
        const path = decodeURIComponent(toggle.dataset.regToggle);
        if (expandedPaths.has(path)) expandedPaths.delete(path);
        else expandedPaths.add(path);
        renderTree();
        return;
      }
      const row = event.target.closest("[data-reg-path]");
      if (!row) return;
      try {
        navigate(JSON.parse(decodeURIComponent(row.dataset.regPath)));
      } catch (error) {
        console.error("Invalid Registry Editor tree path.", error);
      }
    });
    treePane.addEventListener("keydown", (event) => {
      const row = event.target.closest("[data-reg-path]");
      if (row && ["Enter", " "].includes(event.key)) {
        event.preventDefault();
        row.click();
      }
    });
    valuesBody.addEventListener("click", (event) => {
      const row = event.target.closest("[data-reg-value]");
      if (!row) return;
      selectedValue = decodeURIComponent(row.dataset.regValue);
      valuesBody.querySelectorAll("tr").forEach((item) => item.classList.toggle("selected", item === row));
    });
    valuesBody.addEventListener("dblclick", (event) => editRow(event.target.closest("[data-reg-value]")));
    valuesBody.addEventListener("contextmenu", (event) => {
      const row = event.target.closest("[data-reg-value]");
      if (!row) return;
      event.preventDefault();
      selectedValue = decodeURIComponent(row.dataset.regValue);
      editRow(row);
    });
    valuesBody.addEventListener("keydown", (event) => {
      const row = event.target.closest("[data-reg-value]");
      if (!row) return;
      if (event.key === "Enter") editRow(row);
      if (event.key === "Delete") {
        const name = decodeURIComponent(row.dataset.regValue);
        const key = getRegistryKey(currentPath);
        key.values = key.values.filter((value) => value.name !== name);
        selectedValue = null;
        if (saveRegistry()) renderValues();
        else setStatus("Could not save registry changes.", true);
      }
    });
    editor.querySelectorAll("[data-reg-action]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.regAction;
        if (action === "back" || action === "up") {
          if (currentPath.length > 1) navigate(currentPath.slice(0, -1));
        } else if (action === "add-key") {
          prepareValueDialog("key");
          title.textContent = "New Registry Key";
        } else if (action === "add-value") {
          prepareValueDialog("add");
        } else if (action === "edit") {
          const value = getRegistryKey(currentPath)?.values.find((item) => item.name === selectedValue);
          if (value) prepareValueDialog("edit", value);
          else setStatus("Select a registry value to edit.", true);
        } else if (action === "reset") {
          registryRoots = createDefaultRegistry();
          currentPath = [...defaultPath];
          selectedValue = null;
          if (saveRegistry()) {
            renderValues();
            setStatus("Registry restored to default system state.");
          } else setStatus("Could not save the reset registry.", true);
        } else if (action === "cancel-dialog") closeDialog();
        else if (action === "file") setStatus("Registry Editor · local virtual system registry");
        else if (action === "view") renderValues();
        else if (action === "help") setStatus("Supported system values are applied immediately.");
      });
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = form.elements.name.value.trim();
      const type = form.elements.type.value;
      const data = form.elements.data.value.trim();
      const key = getRegistryKey(currentPath);
      if (!key) return;
      errorBox.textContent = "";
      if (!name || /[\\/\0]/.test(name)) {
        errorBox.textContent = "Enter a valid name.";
        form.elements.name.focus();
        return;
      }
      if (dialogMode === "key") {
        if (key.children.some((child) => child.name.toLowerCase() === name.toLowerCase())) {
          errorBox.textContent = "A key with this name already exists.";
          return;
        }
        key.children.push({ name, values: [], children: [] });
        const newPath = [...currentPath, name];
        closeDialog();
        if (saveRegistry()) navigate(newPath);
        else setStatus("Could not save the new key.", true);
        return;
      }
      if (type === "REG_DWORD" && (!/^(?:0x[0-9a-f]{1,8}|\d{1,10})$/i.test(data) ||
          (data.toLowerCase().startsWith("0x") ? parseInt(data.slice(2), 16) : Number(data)) > 4294967295)) {
        errorBox.textContent = "REG_DWORD data must be a 32-bit unsigned number.";
        form.elements.data.focus();
        return;
      }
      const fullPath = pathKey(currentPath).toLowerCase();
      const lowerName = name.toLowerCase();
      if (fullPath === "hkey_current_user\\software\\3indows4us\\system" && lowerName === "accentcolor" &&
          (type !== "REG_SZ" || !/^#[0-9a-f]{6}$/i.test(data))) {
        errorBox.textContent = "AccentColor must be REG_SZ in #RRGGBB format.";
        form.elements.data.focus();
        return;
      }
      if (fullPath === "hkey_current_user\\software\\3indows4us\\system" && lowerName === "windowanimationspeed" &&
          (type !== "REG_DWORD" || Number(data) > 2000)) {
        errorBox.textContent = "WindowAnimationSpeed must be REG_DWORD from 0 to 2000.";
        form.elements.data.focus();
        return;
      }
      if (fullPath === "hkey_current_user\\software\\3indows4us\\desktop" && lowerName === "showdesktopicons" &&
          (type !== "REG_DWORD" || !["0", "1"].includes(data))) {
        errorBox.textContent = "ShowDesktopIcons must be REG_DWORD 0 or 1.";
        form.elements.data.focus();
        return;
      }
      const duplicate = key.values.find((value) =>
        value.name.toLowerCase() === lowerName &&
        (dialogMode !== "edit" || value.name !== editingValueName),
      );
      if (duplicate) {
        errorBox.textContent = "A value with this name already exists.";
        form.elements.name.focus();
        return;
      }
      if (dialogMode === "edit") {
        const value = key.values.find((item) => item.name === editingValueName);
        if (value) Object.assign(value, { name, type, data });
      } else key.values.push({ name, type, data });
      selectedValue = name;
      closeDialog();
      if (saveRegistry()) {
        renderValues();
        setStatus("Value updated; supported system settings applied.");
      } else setStatus("Could not save registry changes.", true);
    });
    address.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      if (!navigate(parsePath(address.value.replace(/^Computer[\\/]+/i, "")))) address.select();
    });
    modal.addEventListener("click", (event) => {
      if (event.target === modal) closeDialog();
    });
    win.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !modal.classList.contains("hidden")) {
        event.preventDefault();
        closeDialog();
      }
    });

    let dragX = 0;
    let dragWidth = 0;
    splitter.addEventListener("pointerdown", (event) => {
      dragX = event.clientX;
      dragWidth = treePane.getBoundingClientRect().width;
      splitter.setPointerCapture(event.pointerId);
    });
    splitter.addEventListener("pointermove", (event) => {
      if (!splitter.hasPointerCapture(event.pointerId)) return;
      const width = Math.max(190, Math.min(editor.clientWidth * .6, dragWidth + event.clientX - dragX));
      editor.style.setProperty("--regedit-tree-width", `${width}px`);
    });
    splitter.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 20 : -20;
      const width = Math.max(190, Math.min(editor.clientWidth * .6, treePane.getBoundingClientRect().width + delta));
      editor.style.setProperty("--regedit-tree-width", `${width}px`);
    });

    applyRegistrySystemSettings();
    navigate(defaultPath);
  }

  function initAppBody(win, id) {
    if (id === "code") {
      initCodeEditor(win);
      return;
    }
    if (id === "chess") {
      initChess(win);
      return;
    }
    if (id === "regedit") {
      initRegistryEditor(win);
      return;
    }
    if (id === "paint") {
      initPaint(win);
      return;
    }
    if (id === "gemini") {
      initGemini(win);
      return;
    }
    if (id === "snipping") {
      initSnippingTool(win);
      return;
    }
    if (id === "minesweeper") {
      initMinesweeper(win);
      return;
    }
    if (id === "stickynotes") {
      initStickyNotesApp(win);
      return;
    }
    if (id === "recyclebin") {
      initRecycleBin(win);
      return;
    }
    if (id === "store") {
      initStore(win);
      return;
    }
    if (STORE_APPS.some((a) => a.id === id)) {
      initStoreApp(win, id);
      return;
    }
    if (id === "taskmanager") {
      initTaskManager(win);
      return;
    }
    if (id === "devicemanager") {
      initDeviceManager(win);
      return;
    }
    if (id === "photos") {
      const grid = win.querySelector(".photos-grid");
      const viewer = win.querySelector(".photo-viewer");
      const image = viewer.querySelector("img");
      const caption = win.querySelector(".photo-viewer-caption");
      /* Gather images from the whole tree so imported files show up
         wherever they landed, with Pictures listed first. */
      const images = collectFilesByExt(/\.(png|jpe?g|gif|webp|bmp|svg)$/i, [
        fileSystem.PICTURES_PATH,
        fileSystem.DOWNLOADS_PATH,
        fileSystem.DESKTOP_PATH,
        fileSystem.DOCUMENTS_PATH,
      ]);
      let activeIndex = -1;
      const fallbackPhoto = (name) =>
        `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#2463eb"/><stop offset="1" stop-color="#9b4de0"/></linearGradient></defs><rect width="640" height="400" fill="url(#g)"/><circle cx="478" cy="102" r="48" fill="#fff" fill-opacity=".8"/><path d="M0 320 180 142l120 130 76-70 264 198H0z" fill="#132342" fill-opacity=".55"/><text x="28" y="366" fill="white" font-family="sans-serif" font-size="26">${escapeHtml(name)}</text></svg>`)}`;

      const showImage = (index) => {
        if (!images.length) return;
        activeIndex = (index + images.length) % images.length;
        const node = images[activeIndex];
        image.src = node.content || fallbackPhoto(node.name);
        image.alt = node.name;
        caption.textContent = node.name;
        viewer.classList.remove("hidden");
      };
      const closeViewer = () => {
        viewer.classList.add("hidden");
        image.removeAttribute("src");
      };

      win.querySelector(".photos-count").textContent = `${images.length} items`;
      grid.innerHTML = images.length
        ? images
            .map((node, index) => {
              const src = node.content || fallbackPhoto(node.name);
              return `<button type="button" class="photos-thumbnail" data-photo-index="${index}" aria-label="Open ${node.name}">
                <img src="${src}" alt="" loading="lazy">
                <span>${escapeHtml(node.name)}</span>
              </button>`;
            })
            .join("")
        : `<div class="photos-empty">No images found in Pictures.</div>`;
      grid.addEventListener("click", (event) => {
        const thumb = event.target.closest("[data-photo-index]");
        if (thumb) showImage(Number(thumb.dataset.photoIndex));
      });
      /* Entry point used by openFileNode to open a specific image. */
      win._openPhotoByName = (name) => {
        const idx = images.findIndex((n) => n.name === name);
        if (idx >= 0) showImage(idx);
      };
      viewer.querySelector(".photo-viewer-close").addEventListener("click", closeViewer);
      viewer.querySelector(".previous").addEventListener("click", () => showImage(activeIndex - 1));
      viewer.querySelector(".next").addEventListener("click", () => showImage(activeIndex + 1));
      viewer.addEventListener("click", (event) => {
        if (event.target === viewer) closeViewer();
      });
      win.addEventListener("keydown", (event) => {
        if (viewer.classList.contains("hidden")) return;
        if (event.key === "Escape") closeViewer();
        if (event.key === "ArrowLeft") showImage(activeIndex - 1);
        if (event.key === "ArrowRight") showImage(activeIndex + 1);
      });
      win._cleanup = closeViewer;
      return;
    }
    if (id === "music") {
      const audioView = win.querySelector(".media-audio-view");
      const videoView = win.querySelector(".media-video-view");
      const audio = win.querySelector("audio");
      const videoCanvas = win.querySelector(".media-video-canvas");
      const videoEl = win.querySelector(".media-video-el");
      const videoContext = videoCanvas.getContext("2d");
      const videoToggle = win.querySelector("[data-video-toggle]");
      const videoSeek = win.querySelector("[data-video-seek]");
      const videoTimeLabel = win.querySelector("[data-video-time]");
      const title = win.querySelector("[data-media-title]");
      const status = win.querySelector(".media-status");
      const playlist = win.querySelector(".media-track-list");
      /* Gather media across the whole tree so imported files are playable,
         with Music / Videos leading the list. */
      const audioNodes = collectFilesByExt(/\.(mp3|wav|m4a|ogg|aac|flac)$/i, [
        fileSystem.MUSIC_PATH,
        fileSystem.DOWNLOADS_PATH,
        fileSystem.DESKTOP_PATH,
      ]);
      const videoNodes = collectFilesByExt(/\.(mp4|webm|mov|avi|mkv)$/i, [
        ["C:", "Users", "Local User", "Videos"],
        fileSystem.DOWNLOADS_PATH,
        fileSystem.DESKTOP_PATH,
      ]);
      const tracks = [
        ...audioNodes.map((node) => ({ node, kind: "audio" })),
        ...videoNodes.map((node) => ({ node, kind: "video" })),
      ];
      let activeUrl = null;
      let animationFrame = 0;
      let videoCurrentTime = 0;
      let lastVideoTick = 0;
      let videoPlaying = false;
      const sampleVideoDuration = 12;

      const revokeActiveUrl = () => {
        if (activeUrl) URL.revokeObjectURL(activeUrl);
        activeUrl = null;
      };
      const stopSampleVideo = () => {
        videoPlaying = false;
        if (animationFrame) cancelAnimationFrame(animationFrame);
        animationFrame = 0;
      };
      const makeSampleWav = (frequency) => {
        const sampleRate = 22050;
        const duration = 4;
        const count = sampleRate * duration;
        const buffer = new ArrayBuffer(44 + count * 2);
        const view = new DataView(buffer);
        const writeText = (offset, value) => {
          for (let index = 0; index < value.length; index++) {
            view.setUint8(offset + index, value.charCodeAt(index));
          }
        };
        writeText(0, "RIFF");
        view.setUint32(4, 36 + count * 2, true);
        writeText(8, "WAVE");
        writeText(12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeText(36, "data");
        view.setUint32(40, count * 2, true);
        for (let sample = 0; sample < count; sample++) {
          const time = sample / sampleRate;
          const envelope = Math.min(1, time * 5, (duration - time) * 4);
          const wave = Math.sin(2 * Math.PI * frequency * time) * 0.13 * Math.max(0, envelope);
          view.setInt16(44 + sample * 2, wave * 32767, true);
        }
        return new Blob([buffer], { type: "audio/wav" });
      };
      const formatMediaTime = (time) => {
        const seconds = Math.floor(time);
        return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
      };
      const drawSampleVideo = () => {
        const gradient = videoContext.createLinearGradient(0, 0, videoCanvas.width, videoCanvas.height);
        gradient.addColorStop(0, "#2463eb");
        gradient.addColorStop(1, "#9b4de0");
        videoContext.fillStyle = gradient;
        videoContext.fillRect(0, 0, videoCanvas.width, videoCanvas.height);
        const progress = videoCurrentTime / sampleVideoDuration;
        videoContext.beginPath();
        videoContext.arc(72 + progress * 496, 190 + Math.sin(videoCurrentTime * 1.4) * 56, 55, 0, Math.PI * 2);
        videoContext.fillStyle = "rgba(255,255,255,.88)";
        videoContext.fill();
        videoContext.fillStyle = "white";
        videoContext.font = "28px Segoe UI, sans-serif";
        videoContext.fillText("Generated sample video", 28, 48);
        videoSeek.value = String(videoCurrentTime);
        videoTimeLabel.textContent =
          `${formatMediaTime(videoCurrentTime)} / ${formatMediaTime(sampleVideoDuration)}`;
      };
      const animateSampleVideo = (now) => {
        if (!videoPlaying) return;
        videoCurrentTime = Math.min(sampleVideoDuration, videoCurrentTime + Math.max(0, now - lastVideoTick) / 1000);
        lastVideoTick = now;
        drawSampleVideo();
        if (videoCurrentTime >= sampleVideoDuration) {
          videoPlaying = false;
          videoToggle.textContent = "▶";
          videoToggle.setAttribute("aria-label", "Replay sample video");
          status.textContent = "Sample video finished.";
          return;
        }
        animationFrame = requestAnimationFrame(animateSampleVideo);
      };
      const setVideoPlaying = (playing) => {
        if (videoCurrentTime >= sampleVideoDuration && playing) videoCurrentTime = 0;
        videoPlaying = playing;
        videoToggle.textContent = videoPlaying ? "Ⅱ" : "▶";
        videoToggle.setAttribute("aria-label", videoPlaying ? "Pause sample video" : "Play sample video");
        if (videoPlaying) {
          lastVideoTick = performance.now();
          animationFrame = requestAnimationFrame(animateSampleVideo);
          status.textContent = "Playing generated sample video.";
        } else {
          if (animationFrame) cancelAnimationFrame(animationFrame);
          animationFrame = 0;
          status.textContent = "Sample video paused.";
        }
        drawSampleVideo();
      };
      const playTrack = async (index) => {
        const track = tracks[index];
        if (!track) return;
        stopSampleVideo();
        audio.pause();
        audio.removeAttribute("src");
        revokeActiveUrl();
        title.textContent = track.node.name;
        playlist.querySelectorAll(".media-track").forEach((button) => {
          button.classList.toggle("active", Number(button.dataset.trackIndex) === index);
        });
        if (track.kind === "audio") {
          videoView.classList.add("hidden");
          audioView.classList.remove("hidden");
          if (videoEl) {
            videoEl.pause();
            videoEl.classList.add("hidden");
          }
          if (videoCanvas) videoCanvas.classList.remove("hidden");
          /* A real imported file (data-URL) plays directly; the sample
             tracks fall back to a synthesized tone. */
          if (track.node.content && /^data:/i.test(track.node.content)) {
            audio.src = track.node.content;
            status.textContent = `Playing “${track.node.name}”.`;
          } else {
            activeUrl = URL.createObjectURL(makeSampleWav(261.63 + index * 55));
            audio.src = activeUrl;
            status.textContent = "Playing a generated sample audio track.";
          }
          try {
            await audio.play();
          } catch (error) {
            status.textContent = `Press Play to start audio: ${error.message}`;
          }
          return;
        }
        audioView.classList.add("hidden");
        videoView.classList.remove("hidden");
        videoCurrentTime = 0;
        videoToggle.textContent = "Ⅱ";
        /* Real video plays in a native <video>; the canvas sample is only
           used for the generated placeholder clips. */
        if (track.node.content && /^data:/i.test(track.node.content)) {
          videoCanvas.classList.add("hidden");
          videoEl.classList.remove("hidden");
          videoEl.src = track.node.content;
          status.textContent = `Playing “${track.node.name}”.`;
          try {
            await videoEl.play();
          } catch (error) {
            status.textContent = `Press Play to start video: ${error.message}`;
          }
          return;
        }
        videoEl.classList.add("hidden");
        videoEl.removeAttribute("src");
        videoCanvas.classList.remove("hidden");
        status.textContent = "Playing generated sample video.";
        setVideoPlaying(true);
      };
      /* Entry point used by openFileNode to play a specific media file. */
      win._openTrackByName = (name) => {
        const idx = tracks.findIndex((t) => t.node.name === name);
        if (idx >= 0) playTrack(idx);
      };

      playlist.innerHTML = tracks.length
        ? tracks.map((track, index) => `<button type="button" class="media-track" data-track-index="${index}">
            <span class="media-track-icon">${track.kind === "audio" ? "♫" : "▶"}</span>
            <span>${escapeHtml(track.node.name)}</span>
            <small>${track.kind === "audio" ? "Audio" : "Video"}</small>
          </button>`).join("")
        : `<div class="media-empty">No sample media files were found.</div>`;
      playlist.addEventListener("click", (event) => {
        const button = event.target.closest("[data-track-index]");
        if (button) playTrack(Number(button.dataset.trackIndex));
      });
      videoToggle.addEventListener("click", () => setVideoPlaying(!videoPlaying));
      videoSeek.addEventListener("input", () => {
        videoCurrentTime = Number(videoSeek.value);
        drawSampleVideo();
      });
      drawSampleVideo();
      win._cleanup = () => {
        stopSampleVideo();
        audio.pause();
        if (videoEl) {
          videoEl.pause();
          videoEl.removeAttribute("src");
        }
        revokeActiveUrl();
      };
      return;
    }
    if (id === "calc") {
      const display = win.querySelector(".calculator-display");
      let current = "0";
      let storedValue = null;
      let pendingOperator = null;
      let awaitingOperand = false;
      let repeatOperator = null;
      let repeatOperand = null;
      let hasError = false;

      const show = () => {
        display.textContent = current;
        display.classList.toggle("calculator-error", hasError);
      };
      const format = (value) => {
        if (!Number.isFinite(value)) return "Error";
        return Number(value.toPrecision(12)).toString();
      };
      const calculate = (left, right, operator) => {
        if (operator === "+") return left + right;
        if (operator === "−") return left - right;
        if (operator === "×") return left * right;
        if (operator === "÷") return right === 0 ? NaN : left / right;
        return right;
      };
      const input = (action, value = "") => {
        if (action === "clear-all") {
          current = "0";
          storedValue = null;
          pendingOperator = null;
          awaitingOperand = false;
          repeatOperator = null;
          repeatOperand = null;
          hasError = false;
        } else if (action === "clear-entry") {
          current = "0";
          awaitingOperand = false;
          hasError = false;
        } else if (action === "digit") {
          if (hasError || awaitingOperand) current = value;
          else if (current.replace("-", "").replace(".", "").length < 15) {
            current = current === "0" ? value : current + value;
          }
          awaitingOperand = false;
          hasError = false;
        } else if (action === "decimal") {
          if (hasError || awaitingOperand) current = "0.";
          else if (!current.includes(".")) current += ".";
          awaitingOperand = false;
          hasError = false;
        } else if (action === "backspace") {
          if (hasError || awaitingOperand) {
            current = "0";
            hasError = false;
          } else {
            current = current.length > 1 ? current.slice(0, -1) : "0";
            if (current === "-") current = "0";
          }
        } else if (action === "sign") {
          if (!hasError && Number(current) !== 0) {
            current = current.startsWith("-") ? current.slice(1) : "-" + current;
          }
        } else if (action === "operator") {
          if (hasError) return;
          const valueNow = Number(current);
          if (pendingOperator && storedValue !== null && !awaitingOperand) {
            const result = calculate(storedValue, valueNow, pendingOperator);
            current = format(result);
            if (current === "Error") {
              hasError = true;
              storedValue = null;
              pendingOperator = null;
              awaitingOperand = true;
              show();
              return;
            }
            storedValue = Number(current);
          } else if (storedValue === null || !awaitingOperand) {
            storedValue = valueNow;
          }
          pendingOperator = value;
          repeatOperator = null;
          repeatOperand = null;
          awaitingOperand = true;
        } else if (action === "equals") {
          if (pendingOperator && storedValue !== null && !hasError) {
            const right = awaitingOperand ? storedValue : Number(current);
            const result = calculate(storedValue, right, pendingOperator);
            current = format(result);
            hasError = current === "Error";
            repeatOperator = pendingOperator;
            repeatOperand = right;
            storedValue = null;
            pendingOperator = null;
            awaitingOperand = true;
          } else if (repeatOperator && repeatOperand !== null && !hasError) {
            current = format(calculate(Number(current), repeatOperand, repeatOperator));
            hasError = current === "Error";
            awaitingOperand = true;
          }
        }
        show();
      };

      win.querySelector(".calculator-grid").addEventListener("click", (event) => {
        const key = event.target.closest("[data-calc-action]");
        if (key) input(key.dataset.calcAction, key.dataset.calcValue);
      });
      win.addEventListener("keydown", (event) => {
        if (/^\d$/.test(event.key)) input("digit", event.key);
        else if (event.key === ".") input("decimal");
        else if (["+", "-", "*", "/"].includes(event.key)) {
          input("operator", { "-": "−", "*": "×", "/": "÷" }[event.key] || event.key);
        } else if (event.key === "Enter" || event.key === "=") input("equals");
        else if (event.key === "Backspace") input("backspace");
        else if (event.key === "Escape") input("clear-all");
        else if (event.key.toLowerCase() === "c") input("clear-entry");
        else return;
        event.preventDefault();
      });
      return;
    }
    if (id === "camera") {
      const video = win.querySelector(".camera-video");
      const canvas = win.querySelector(".camera-capture");
      const status = win.querySelector(".camera-status");
      const shutter = win.querySelector("[data-camera-capture]");
      let stream = null;

      const stopCamera = () => {
        if (!stream) return;
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      };
      win._cleanup = stopCamera;

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        status.textContent = "Camera access is not supported by this browser.";
      } else {
        navigator.mediaDevices.getUserMedia({ video: true })
          .then((cameraStream) => {
            if (!win.isConnected) {
              cameraStream.getTracks().forEach((track) => track.stop());
              return;
            }
            stream = cameraStream;
            video.srcObject = stream;
            shutter.disabled = false;
            status.textContent = "Camera ready";
            video.play().catch((error) => {
              console.warn("Could not start the camera preview:", error);
              status.textContent = "Camera is ready, but the preview could not start.";
            });
          })
          .catch((error) => {
            console.warn("Could not access the camera:", error);
            status.textContent = "Camera access denied or no camera is available.";
          });
      }

      shutter.addEventListener("click", () => {
        if (!video.videoWidth || !video.videoHeight) {
          status.textContent = "Wait for the live preview before taking a photo.";
          return;
        }
        const maxDimension = 1280;
        const scale = Math.min(1, maxDimension / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const context = canvas.getContext("2d");
        if (!context) {
          status.textContent = "Could not prepare the photo.";
          console.error("Camera snapshot failed: 2D canvas context is unavailable.");
          return;
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        try {
          const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
          const timestamp = new Date().toLocaleString().replace(/[/:, ]/g, "-");
          const name = fileSystem.uniqueName(fileSystem.PICTURES_PATH, `Photo ${timestamp}`, ".jpg");
          const size = Math.max(0, Math.floor((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75));
          const saved = fileSystem.addFile(fileSystem.PICTURES_PATH, {
            name,
            type: "jpg",
            content: dataUrl,
            size,
          });
          if (!saved) {
            status.textContent = "Could not save the photo to Pictures.";
            console.error("Camera snapshot could not be added to the virtual Pictures folder.");
            return;
          }
          status.textContent = fileSystem.persistenceError
            ? `Saved ${saved.name} for this session; browser storage could not persist it.`
            : `Saved ${saved.name} to Pictures`;
        } catch (error) {
          console.error("Could not capture or save the camera photo:", error);
          status.textContent = "Could not capture the photo.";
        }
      });
      return;
    }
    if (id === "settings") {
      const app = win.querySelector("#settings-app");
      const main = app.querySelector("#settings-main");
      const search = app.querySelector("#settings-search");
      /* Honour a requested start page (e.g. Control Panel › Change the theme
         routes straight to Personalization) without ever landing on a page
         that does not exist in SETTINGS_SECTIONS. */
      const requestedPage = win.dataset.startPage;
      let activePage =
        requestedPage && SETTINGS_SECTIONS.some((s) => s.id === requestedPage)
          ? requestedPage
          : "system";
      let selectedCard = null;
      const settingState = { nightLight: false, wifi: true, bluetooth: false, notifications: true };

      const sectionFor = (sectionId) =>
        SETTINGS_SECTIONS.find((section) => section.id === sectionId);
      const renderCard = ([title, description, icon], sectionId) => `
        <button type="button" class="settings-card" data-settings-card="${escapeHtml(title)}" data-settings-section="${sectionId}">
          <span class="settings-card-icon">${settingsIcon(icon)}</span>
          <span class="settings-card-copy"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(description)}</span></span>
          <span class="settings-card-arrow" aria-hidden="true">›</span>
        </button>`;

      /* ---------- Personalization: Light / Dark theme picker ----------
         Two preview cards, exactly like Windows 11's "Choose your mode". */
      const themePickerMarkup = () => {
        const mode = currentTheme === THEMES.DARK ? THEMES.DARK : THEMES.LIGHT;
        const card = (value, label) => `
          <button type="button" class="theme-card${mode === value ? " selected" : ""}" data-theme-choice="${value}" aria-pressed="${mode === value}">
            <span class="theme-card-preview ${value}"></span>
            <span class="theme-card-label">${label}
              <span class="theme-card-check" aria-hidden="true">✓</span>
            </span>
          </button>`;
        return `<h2 class="settings-section-heading">Choose your mode</h2>
          <div class="theme-picker">
            ${card(THEMES.LIGHT, "Windows Light")}
            ${card(THEMES.DARK, "Windows Dark")}
          </div>`;
      };

      /* ---------- Personalization: Wallpaper picker ----------
         A grid of the built-in Windows 11 wallpapers plus any custom
         image the user promoted from Explorer. */
      const wallpaperPickerMarkup = () => {
        const active = window.shellGetWallpaper();
        const cards = window.shellWallpapers().map((w) => {
          const selected = active.type === "builtin" && active.id === w.id;
          return `<button type="button" class="wallpaper-card${selected ? " selected" : ""}" data-wallpaper-id="${w.id}" aria-pressed="${selected}">
            <span class="wallpaper-thumb" style="background-image:${w.css}"></span>
            <span class="wallpaper-card-label">${escapeHtml(w.name)}<span class="wallpaper-card-check" aria-hidden="true">✓</span></span>
          </button>`;
        });
        if (active.type === "file") {
          cards.unshift(`<button type="button" class="wallpaper-card selected" data-wallpaper-id="custom" aria-pressed="true">
            <span class="wallpaper-thumb" style="background-image:url(\"${active.value}\")"></span>
            <span class="wallpaper-card-label">${escapeHtml(active.name || "Custom image")}<span class="wallpaper-card-check" aria-hidden="true">✓</span></span>
          </button>`);
        }
        return `<h2 class="settings-section-heading">Choose your background</h2>
          <div class="wallpaper-picker">${cards.join("")}</div>`;
      };

      /* A sun/moon switch used inside the Themes and Colors detail pages. */
      const themeSwitchMarkup = () => `
        <label class="settings-toggle-row">
          <span><strong>Dark mode</strong><small>Switch between Windows Light and Windows Dark</small></span>
          <input type="checkbox" data-theme-switch ${currentTheme === THEMES.DARK ? "checked" : ""}>
        </label>`;
      /* The two preview cards, reused by the Themes detail page. */
      const themePickerCards = () => {
        const mode = currentTheme === THEMES.DARK ? THEMES.DARK : THEMES.LIGHT;
        return [THEMES.LIGHT, THEMES.DARK]
          .map((value) => `
          <button type="button" class="theme-card${mode === value ? " selected" : ""}" data-theme-choice="${value}" aria-pressed="${mode === value}">
            <span class="theme-card-preview ${value}"></span>
            <span class="theme-card-label">Windows ${value === THEMES.DARK ? "Dark" : "Light"}
              <span class="theme-card-check" aria-hidden="true">✓</span>
            </span>
          </button>`)
          .join("");
      };
      const themeSwitchMarkupPositionNote = () =>
        `<p class="settings-page-description">Accent color follows the Windows 11 active blue.</p>`;

      function render() {
        app.querySelectorAll(".settings-nav-item").forEach((item) => {
          const section = sectionFor(item.dataset.settingsPage);
          const visible = !search.value.trim() ||
            `${section.name} ${section.description}`.toLowerCase().includes(search.value.trim().toLowerCase()) ||
            (SETTINGS_CARDS[section.id] || []).some(([title, description]) =>
              `${title} ${description}`.toLowerCase().includes(search.value.trim().toLowerCase()),
            );
          item.hidden = !visible;
          item.classList.toggle("active", item.dataset.settingsPage === activePage);
        });

        const query = search.value.trim().toLowerCase();
        if (query) {
          const results = SETTINGS_SECTIONS.flatMap((section) =>
            (SETTINGS_CARDS[section.id] || [])
              .filter(([title, description]) =>
                `${section.name} ${title} ${description}`.toLowerCase().includes(query),
              )
              .map((card) => ({ section, card })),
          );
          main.innerHTML = `<div class="settings-page">
            <h1>Search results</h1>
            <p class="settings-page-description">Settings matching “${escapeHtml(search.value.trim())}”</p>
            <div class="settings-card-grid">${results.length
              ? results.map(({ section, card }) => renderCard(card, section.id)).join("")
              : `<p class="settings-empty">No settings found. Try another search.</p>`}</div>
          </div>`;
          return;
        }

        if (selectedCard) {
          const section = sectionFor(activePage);
          const card = (SETTINGS_CARDS[activePage] || []).find(([title]) => title === selectedCard);
          if (card) {
            const [title, description, icon] = card;
            main.innerHTML = `<div class="settings-page settings-detail-page">
              <button class="settings-back" type="button" data-settings-back>‹ <span>${section.name}</span></button>
              <div class="settings-detail-heading">${settingsIcon(icon)}<div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div></div>
              <section class="settings-detail-panel">${settingsDetailContent(title)}</section>
            </div>`;
            main.querySelectorAll("[data-setting-toggle]").forEach((toggle) => {
              toggle.checked = !!settingState[toggle.dataset.settingToggle];
            });
            return;
          }
        }

        const section = sectionFor(activePage);
        if (activePage === "system") {
          const display = `${screen.width} × ${screen.height}`;
          main.innerHTML = `<div class="settings-page">
            <section class="settings-hero">
              <div class="settings-device-mark">${settingsIcon("system")}</div>
              <div class="settings-device-copy"><h1>windows 11 WebV</h1><p>WebV Virtual PC &nbsp;•&nbsp; ${display}</p></div>
              <div class="settings-update-badge"><span></span> Up to date</div>
            </section>
            <h2 class="settings-section-heading">System</h2>
            <div class="settings-card-grid">${SETTINGS_CARDS.system.map((card) => renderCard(card, "system")).join("")}</div>
          </div>`;
        } else {
          const cards = SETTINGS_CARDS[activePage] || [];
          /* Personalization leads with the Windows 11 wallpaper grid and
             Light/Dark mode picker, the way Windows 11 does. */
          const picker = activePage === "personalization" ? themePickerMarkup() : "";
          const wallpapers = activePage === "personalization" ? wallpaperPickerMarkup() : "";
          main.innerHTML = `<div class="settings-page">
            <h1>${section.name}</h1>
            <p class="settings-page-description">${section.description}</p>
            ${wallpapers}
            ${picker}
            <div class="settings-card-grid">${cards.map((card) => renderCard(card, activePage)).join("")}</div>
          </div>`;
        }
      }

      function settingsDetailContent(title) {
        if (title === "Display") {
          return `<h2>Brightness & color</h2><label class="settings-control-row">Brightness <input type="range" min="0" max="100" value="80"></label>
            <label class="settings-toggle-row"><span><strong>Night light</strong><small>Use warmer colors to help block blue light</small></span><input type="checkbox" data-setting-toggle="nightLight"></label>`;
        }
        if (title === "Sound") {
          return `<h2>Output</h2><p>Choose where to play sound</p><select aria-label="Output device"><option>Default speakers</option><option>WebV Audio Device</option></select>
            <label class="settings-control-row">Volume <input type="range" min="0" max="100" value="60"></label>`;
        }
        if (title === "Notifications") {
          return `<h2>Notifications</h2><label class="settings-toggle-row"><span><strong>Notifications</strong><small>Get notifications from apps and system</small></span><input type="checkbox" checked data-setting-toggle="notifications"></label>`;
        }
        if (title === "Power & battery") {
          return `<h2>Power mode</h2><select aria-label="Power mode"><option>Balanced</option><option>Best power efficiency</option><option>Best performance</option></select>
            <label class="settings-control-row">Screen and sleep timeout <select><option>After 10 minutes</option><option>After 30 minutes</option><option>Never</option></select></label>`;
        }
        if (title === "Storage") {
          return `<h2>Local Disk (C:)</h2><p>Virtual drive usage</p><div class="settings-storage-meter"><span></span></div><p>42.6 GB used of 128 GB</p>`;
        }
        if (title === "About") {
          return `<h2>Device specifications</h2><p><strong>Device name:</strong> windows 11 WebV</p><p><strong>Processor:</strong> WebV Virtual CPU</p><p><strong>Installed RAM:</strong> 8 GB</p><p><strong>System type:</strong> 64-bit operating system</p><h2>Windows specifications</h2><p><strong>Edition:</strong> Windows 11 WebV</p><p><strong>Version:</strong> 24H2 Web Edition</p>`;
        }
        if (title === "Bluetooth") {
          return `<h2>Bluetooth</h2><label class="settings-toggle-row"><span><strong>Bluetooth</strong><small>Discoverable as windows 11 WebV</small></span><input type="checkbox" data-setting-toggle="bluetooth"></label>`;
        }
        if (title === "Wi-Fi") {
          return `<h2>Wi-Fi</h2><label class="settings-toggle-row"><span><strong>Wi-Fi</strong><small>Wireless network connection</small></span><input type="checkbox" checked data-setting-toggle="wifi"></label><p>Available networks will appear here.</p>`;
        }
        if (title === "Background") {
          return `${wallpaperPickerMarkup()}
            <p class="settings-page-description">Pick a built-in Windows 11 wallpaper, or right-click any image in File Explorer and choose “Set as Desktop Background”.</p>`;
        }
        if (title === "Themes") {
          return `<h2>Choose your mode</h2>${themeSwitchMarkup()}
            <div class="theme-picker">${themePickerCards()}</div>`;
        }
        if (title === "Colors") {
          return `<h2>Choose your mode</h2><p>Choose between a Light or Dark appearance for Windows and apps.</p>
            ${themeSwitchMarkup()}${themeSwitchMarkupPositionNote()}`;
        }
        if (title === "Windows Update") {
          return `<h2>You're up to date</h2><p>Last checked: just now</p><button class="settings-action" type="button" data-settings-check-update>Check for updates</button>`;
        }
        return `<h2>${escapeHtml(title)}</h2><p>${escapeHtml((SETTINGS_CARDS[activePage] || []).find(([name]) => name === title)?.[1] || "Manage this setting for your device.")}</p>`;
      }

      app.addEventListener("click", (event) => {
        /* Personalization › Choose your background. */
        const wallpaperChoice = event.target.closest("[data-wallpaper-id]");
        if (wallpaperChoice) {
          const id = wallpaperChoice.dataset.wallpaperId;
          if (id !== "custom") {
            window.shellSetWallpaperById(id);
            const chosen = (window.shellWallpapers() || []).find((w) => w.id === id);
            notify(`Background set to ${chosen ? chosen.name : id}.`);
          }
          render();
          return;
        }
        /* Personalization › Choose your mode. */
        const themeChoice = event.target.closest("[data-theme-choice]");
        if (themeChoice) {
          applyTheme(themeChoice.dataset.themeChoice);
          notify(`Theme set to Windows ${currentTheme === THEMES.DARK ? "Dark" : "Light"}.`);
          return;
        }
        const nav = event.target.closest("[data-settings-page]");
        if (nav) {
          activePage = nav.dataset.settingsPage;
          selectedCard = null;
          render();
          return;
        }
        const card = event.target.closest("[data-settings-card]");
        if (card) {
          activePage = card.dataset.settingsSection;
          selectedCard = card.dataset.settingsCard;
          render();
          return;
        }
        if (event.target.closest("[data-settings-back]")) {
          selectedCard = null;
          render();
          return;
        }
        if (event.target.closest("[data-settings-check-update]")) {
          notify("You're up to date.");
        }
      });
      app.addEventListener("change", (event) => {
        /* Themes / Colors detail pages: the Dark mode switch. */
        const themeSwitch = event.target.closest("[data-theme-switch]");
        if (themeSwitch) {
          applyTheme(themeSwitch.checked ? THEMES.DARK : THEMES.LIGHT);
          return;
        }
        const toggle = event.target.closest("[data-setting-toggle]");
        if (!toggle) return;
        settingState[toggle.dataset.settingToggle] = toggle.checked;
      });
      search.addEventListener("input", render);

      /* Re-render when the theme changes elsewhere (taskbar flyout, another
         tab), so the picker / switch always reflects the live state. */
      const unsubTheme = onThemeChange(() => {
        if (document.body.contains(app)) render();
        else unsubTheme();
      });

      render();
      return;
    }
    if (id === "controlpanel") {
      const panel = win.querySelector("#control-panel");
      const content = panel.querySelector("#cp-content");
      const breadcrumb = panel.querySelector("#cp-breadcrumb");
      const search = panel.querySelector("#cp-search");
      const viewSelect = panel.querySelector("#cp-viewby");
      const back = panel.querySelector('[data-cp-nav="back"]');
      const forward = panel.querySelector('[data-cp-nav="forward"]');
      const up = panel.querySelector('[data-cp-nav="up"]');
      const pages = [{ type: "home" }];
      let pageIndex = 0;
      let viewBy = "Category";

      const pushPage = (page) => {
        pages.splice(pageIndex + 1);
        pages.push(page);
        pageIndex++;
        render();
      };
      const filtered = (text) =>
        !search.value.trim() ||
        text.toLowerCase().includes(search.value.trim().toLowerCase());
      const categoryFor = (idOrName) =>
        CONTROL_PANEL_CATEGORIES.find(
          (category) => category.id === idOrName || category.name === idOrName,
        );

      function render() {
        const page = pages[pageIndex];
        const crumbs = ["Control Panel"];
        if (page.type === "home") crumbs.push("All Control Panel Items");
        if (page.type === "category") crumbs.push("All Control Panel Items", page.category.name);
        if (page.type === "item") {
          crumbs.push("All Control Panel Items");
          if (page.category) crumbs.push(page.category.name);
          crumbs.push(page.name);
        }
        if (page.type === "programs") crumbs.push("Programs and Features");
        breadcrumb.innerHTML = crumbs
          .map((part, index) =>
            `${index ? `<span class="cp-crumb-sep">›</span>` : ""}<span>${escapeHtml(part)}</span>`,
          )
          .join("");
        back.disabled = pageIndex === 0;
        forward.disabled = pageIndex >= pages.length - 1;
        up.disabled = page.type === "home";

        if (page.type === "programs") {
          const installed = [
            ["Google Chrome", "Google LLC", "150 MB"],
            ["Minecraft Web Edition", "WebV", "—"],
            ["Microsoft Edge", "Microsoft Corporation", "—"],
            ["Windows 11 WebV", "WebV", "—"],
          ];
          content.innerHTML = `<section class="cp-programs">
            <h1>Uninstall or change a program</h1>
            <p>To uninstall a program, select it from the list and choose Uninstall.</p>
            <div class="cp-program-toolbar"><button type="button" data-cp-action="uninstall" disabled>Uninstall</button><button type="button" data-cp-action="change" disabled>Change</button></div>
            <div class="cp-program-table" role="table" aria-label="Installed programs">
              <div class="cp-program-row cp-program-heading" role="row"><span>Name</span><span>Publisher</span><span>Size</span></div>
              ${installed.map(([name, publisher, size]) => `<button type="button" class="cp-program-row" role="row" data-cp-program="${escapeHtml(name)}"><span>${escapeHtml(name)}</span><span>${escapeHtml(publisher)}</span><span>${escapeHtml(size)}</span></button>`).join("")}
            </div>
          </section>`;
          return;
        }

        if (page.type === "item") {
          const category = page.category;
          content.innerHTML = `<section class="cp-detail">
            <div class="cp-detail-icon">${controlPanelIcon(category ? category.icon : page.icon || "tools", 58)}</div>
            <div><h1>${escapeHtml(page.name)}</h1><p>${escapeHtml(page.description || `Configure ${page.name.toLowerCase()} settings for this computer.`)}</p></div>
          </section>`;
          return;
        }

        if (page.type === "category") {
          const links = page.category.links.filter(filtered);
          content.innerHTML = `<section class="cp-category-page">
            <h1>${controlPanelIcon(page.category.icon, 42)}<span>${escapeHtml(page.category.name)}</span></h1>
            <div class="cp-category-links">${links.length
              ? links.map((name) => `<button type="button" class="cp-link" data-cp-item="${escapeHtml(name)}" data-cp-category="${page.category.id}">${controlPanelIcon(page.category.icon, 16)}<span>${escapeHtml(name)}</span></button>`).join("")
              : `<p class="cp-no-results">No matching settings.</p>`}</div>
          </section>`;
          return;
        }

        if (viewBy !== "Category") {
          const applets = CONTROL_PANEL_APPLETS.filter(([name]) => filtered(name));
          content.innerHTML = `<div class="cp-applets ${viewBy === "Small icons" ? "small" : "large"}">
            ${applets.length
              ? applets.map(([name, icon]) => `<button type="button" class="cp-applet" data-cp-applet="${escapeHtml(name)}" data-cp-icon="${icon}">${controlPanelIcon(icon, viewBy === "Small icons" ? 25 : 40)}<span>${escapeHtml(name)}</span></button>`).join("")
              : `<p class="cp-no-results">No Control Panel items match your search.</p>`}
          </div>`;
          return;
        }

        const categories = CONTROL_PANEL_CATEGORIES.filter((category) =>
          filtered(`${category.name} ${category.links.join(" ")}`),
        );
        content.innerHTML = `<div class="cp-categories">${categories.length
          ? categories.map((category) => {
              const links = category.links.filter(filtered);
              return `<section class="cp-category">
                <button type="button" class="cp-category-title" data-cp-category-open="${category.id}">${controlPanelIcon(category.icon, 38)}<span>${escapeHtml(category.name)}</span></button>
                <div class="cp-category-links">${links.map((name) => `<button type="button" class="cp-link" data-cp-item="${escapeHtml(name)}" data-cp-category="${category.id}">${controlPanelIcon(category.icon, 16)}<span>${escapeHtml(name)}</span></button>`).join("")}</div>
              </section>`;
            }).join("")
          : `<p class="cp-no-results">No Control Panel items match your search.</p>`}</div>`;
      }

      panel.addEventListener("click", (event) => {
        const target = event.target.closest("button");
        if (!target) return;
        if (target.dataset.cpNav === "back" && pageIndex > 0) {
          pageIndex--;
          render();
        } else if (target.dataset.cpNav === "forward" && pageIndex < pages.length - 1) {
          pageIndex++;
          render();
        } else if (target.dataset.cpNav === "up" && pageIndex > 0) {
          const page = pages[pageIndex];
          if (page.type === "item" && page.category) {
            pushPage({ type: "category", category: page.category });
          } else {
            pushPage({ type: "home" });
          }
        } else if (target.dataset.cpCategoryOpen) {
          const category = categoryFor(target.dataset.cpCategoryOpen);
          if (category) pushPage({ type: "category", category });
        } else if (target.dataset.cpItem) {
          if (target.dataset.cpItem === "Uninstall a program") {
            pushPage({ type: "programs" });
          } else if (target.dataset.cpItem === "Change the theme") {
            /* Windows 11 routes the Control Panel theme link into Settings ›
               Personalization — do the same, but open it at Personalization. */
            openSettingsPage("personalization");
          } else {
            const category = categoryFor(target.dataset.cpCategory);
            pushPage({ type: "item", name: target.dataset.cpItem, category });
          }
        } else if (target.dataset.cpApplet) {
          if (target.dataset.cpApplet === "Programs and Features") {
            pushPage({ type: "programs" });
          } else {
            pushPage({
              type: "item",
              name: target.dataset.cpApplet,
              icon: target.dataset.cpIcon,
              category: categoryFor(target.dataset.cpIcon),
            });
          }
        } else if (target.dataset.cpProgram) {
          panel.querySelectorAll(".cp-program-row[data-cp-program]").forEach((row) =>
            row.classList.toggle("selected", row === target),
          );
          panel.querySelectorAll('[data-cp-action="uninstall"], [data-cp-action="change"]').forEach((button) => {
            button.disabled = false;
          });
        } else if (target.dataset.cpAction) {
          const selected = panel.querySelector(".cp-program-row.selected");
          if (selected) notify(`${target.dataset.cpAction === "uninstall" ? "Uninstall" : "Change"} is not available in this demo for ${selected.dataset.cpProgram}.`);
        }
      });
      search.addEventListener("input", render);
      viewSelect.addEventListener("change", () => {
        viewBy = viewSelect.value;
        pages.splice(1);
        pageIndex = 0;
        render();
      });
      render();
      return;
    }
    if (id === "minecraft") {
      const frame = win.querySelector(".mc-frame");
      const loader = win.querySelector("#mc-loader");

      let hidden = false;
      const hideLoader = () => {
        if (hidden || !loader) return;
        hidden = true;
        loader.classList.add("fade-out");
        setTimeout(() => {
          loader.style.display = "none";
        }, 500);
      };

      // Keep overlay visible for exactly 8 seconds to hide bootloader/splash screens
      setTimeout(hideLoader, 8000);
      /* Pointer Lock handling: when the game locks the mouse, dim the
         shell cursor layer and keep the iframe focused; when it releases
         (Escape), refocus the frame so the player can re-lock by clicking. */
      const onLockChange = () => {
        try {
          const doc = frame.contentDocument;
          if (!doc) return;
          const locked = !!doc.pointerLockElement;
          win.classList.toggle("mc-locked", locked);
          if (!locked) frame.focus({ preventScroll: true });
        } catch {
          /* cross-origin edge case — game still handles its own lock */
        }
      };
      frame.addEventListener("load", () => {
        try {
          frame.contentDocument.addEventListener(
            "pointerlockchange",
            onLockChange,
          );
        } catch {
          /* ignore */
        }
        onLockChange();
      });
      document.addEventListener("pointerlockchange", onLockChange);
      /* clicking anywhere on the game body (outside the iframe) hands
         focus to the frame so a second click re-locks the pointer */
      win.querySelector(".app-minecraft").addEventListener("mousedown", (e) => {
        if (e.target === frame) return;
        try {
          frame.contentWindow.focus();
        } catch {
          /* ignore */
        }
      });
      return;
    }
    if (id === "chrome") {
      const view = win.querySelector("#chrome-view");
      const urlInput = win.querySelector("#chrome-url");
      const backBtn = win.querySelector("#chrome-back");
      const fwdBtn = win.querySelector("#chrome-fwd");
      const refreshBtn = win.querySelector("#chrome-refresh");
      const homeBtn = win.querySelector("#chrome-home");

      /* History holds resolved locations, never raw paths:
         { kind: "home" } | { kind: "search", q } | { kind: "url", url } */
      let history = [{ kind: "home" }];
      let idx = 0;

      const isUrlLike = (s) => {
        const t = s.trim();
        if (!t) return false;
        if (/^https?:\/\//i.test(t)) return true;
        /* domain-shaped: has a dot and no spaces */
        return /^[\w-]+(\.[\w-]+)+(\/.*)?$/i.test(t) && !/\s/.test(t);
      };
      const toUrl = (s) => (/^https?:\/\//i.test(s.trim()) ? s.trim() : "https://" + s.trim());

      const searchLocation = (query) => {
        const q = String(query || "").trim();
        const videoSearch =
          /youtube(?:\.com)?|\bvideos?\b|\bwatch\b|\bclips?\b/i.test(q);
        const directVideoEmbed = videoSearch && location.protocol !== "file:";
        const searchUrl = directVideoEmbed
          ? "https://www.youtube-nocookie.com/embed?listType=search&list=" +
            encodeURIComponent(q)
          : "https://www.google.com/search?igu=1&q=" +
            encodeURIComponent(videoSearch ? `${q} site:youtube.com` : q);
        return { kind: "search", q, searchUrl, videoSearch, directVideoEmbed };
      };

      /* Strip anything that looks like a local path from view. */
      const prettyUrl = (loc) => {
        if (loc.kind === "home") return "";
        if (loc.kind === "search")
          return "https://www.google.com/search?q=" + encodeURIComponent(loc.q);
        return loc.url;
      };

      function submitSearch(query) {
        const q = String(query || "").trim();
        if (!q) return;
        if (isUrlLike(q) && !/youtube(?:\.com)?|\bvideos?\b|\bwatch\b|\bclips?\b/i.test(q)) {
          navigate(q);
          return;
        }
        history = history.slice(0, idx + 1);
        history.push(searchLocation(q));
        idx++;
        render();
      }

      function wireSearchInput(root) {
        const input = root.querySelector("#chrome-search");
        if (!input) return;
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submitSearch(input.value);
          }
        });
        const sbtn = root.querySelector("#chrome-search-btn");
        if (sbtn)
          sbtn.addEventListener("click", () => submitSearch(input.value));
        const lbtn = root.querySelector("#chrome-lucky-btn");
        if (lbtn)
          lbtn.addEventListener("click", () => submitSearch(input.value));
      }

      const render = () => {
        const loc = history[idx];

        if (loc.kind === "home") {
          view.innerHTML = chromeHomeView();
          wireSearchInput(view);
          const input = view.querySelector("#chrome-search");
          setTimeout(() => input && input.focus(), 50);
        } else if (loc.kind === "url") {
          view.innerHTML = chromeSiteView(loc.url);
          view.querySelector(".chrome-save-link").addEventListener("click", (e) => {
            const savedUrl = e.currentTarget.dataset.saveUrl;
            const host = new URL(savedUrl).hostname.replace(/^www\./i, "");
            const name = fileSystem.uniqueName(
              fileSystem.DOWNLOADS_PATH,
              host || "Web page",
              ".url",
            );
            const content = `[InternetShortcut]\r\nURL=${savedUrl}\r\n`;
            const saved = fileSystem.download(name, {
              content,
              size: new Blob([content]).size,
              type: "url",
            });
            if (!saved) {
              notify("Could not save the link to Downloads.");
              return;
            }
            notify(`Saved “${saved.name}” to Downloads.`);
          });
        } else {
          const safeQuery = escapeHtml(loc.q);
          const safeSearchUrl = escapeHtml(loc.searchUrl);
          const isVideoSearch = loc.videoSearch;
          const directVideoEmbed = loc.directVideoEmbed;
          view.innerHTML = `<div class="chrome-search-results">
            <div class="chrome-search-results-head">
              <strong>${isVideoSearch ? "Video search" : "Web search"}</strong>
              <span>${safeQuery}</span>
            </div>
            <iframe
              class="chrome-search-frame${isVideoSearch ? " video-search-frame" : ""}"
              src="${safeSearchUrl}"
              title="${directVideoEmbed ? "YouTube video search results" : isVideoSearch ? "Google video search results" : "Google web search results"}"
              referrerpolicy="${directVideoEmbed ? "strict-origin-when-cross-origin" : "no-referrer"}"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowfullscreen
            ></iframe>
          </div>`;
        }

        urlInput.value = prettyUrl(loc);
        urlInput.classList.toggle("is-home", loc.kind === "home");
        backBtn.disabled = idx <= 0;
        fwdBtn.disabled = idx >= history.length - 1;
      };

      /* One entry point: decide search vs URL, then push history. */
      const navigate = (raw) => {
        const q = String(raw || "").trim();
        if (!q) return;
        let loc = { kind: "search", q };
        if (isUrlLike(q)) {
          const url = toUrl(q);
          try {
            const parsed = new URL(url);
            if (
              (parsed.hostname === "google.com" ||
                parsed.hostname === "www.google.com") &&
              parsed.pathname === "/search" &&
              parsed.searchParams.has("q")
            ) {
              loc = searchLocation(parsed.searchParams.get("q"));
            } else if (
              parsed.hostname === "google.com" ||
              parsed.hostname === "www.google.com"
            ) {
              loc = { kind: "url", url };
            } else {
              loc = { kind: "url", url };
            }
          } catch {
            loc = { kind: "search", q };
          }
        }
        history = history.slice(0, idx + 1);
        history.push(loc);
        idx++;
        render();
      };

      /* Typing a search phrase stays in the project; URL-like input previews
         the site in the browser window. */
      urlInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const value = urlInput.value.trim();
          if (!isUrlLike(value)) submitSearch(value);
          else navigate(value);
          urlInput.blur();
        } else if (e.key === "Escape") {
          urlInput.value = prettyUrl(history[idx]);
          urlInput.blur();
        }
      });
      /* Select-all on focus, like the real omnibox. */
      urlInput.addEventListener("focus", () => urlInput.select());

      backBtn.addEventListener("click", () => {
        if (idx > 0) {
          idx--;
          render();
        }
      });
      fwdBtn.addEventListener("click", () => {
        if (idx < history.length - 1) {
          idx++;
          render();
        }
      });
      homeBtn.addEventListener("click", () => {
        history = history.slice(0, idx + 1);
        history.push({ kind: "home" });
        idx++;
        render();
      });
      refreshBtn.addEventListener("click", () => {
        render();
      });

      render();
      return;
    }
    if (id === "explorer") {
      const winBody = win.querySelector(".app-explorer");
      const content = winBody.querySelector("#exp-content");
      const crumbs = winBody.querySelector("#exp-crumbs");
      const status = winBody.querySelector("#exp-status");
      const search = winBody.querySelector(".exp-search");
      const btnBack = winBody.querySelector("#exp-back");
      const btnFwd = winBody.querySelector("#exp-fwd");
      const btnUp = winBody.querySelector("#exp-up");
      const btnRefresh = winBody.querySelector("#exp-refresh");

      // history stack for Back / Forward
      const history = [];
      let histPos = -1;
      let currentPath = [];
      let selectedName = null;
      let iconSize = "medium";
      let sortBy = "name";

      /* Expose this window's state so the context menu acts on the folder
         the user is actually looking at. */
      winBody._fsPath = () => currentPath;
      winBody._fsRender = (p) => renderView(p || currentPath, false);
      winBody._fsSelection = () => selectedName;
      winBody._fsViewState = () => iconSize;
      winBody._fsSortState = () => sortBy;
      winBody._fsSetView = (v) => {
        iconSize = v;
        renderView(currentPath, false);
      };
      winBody._fsSetSort = (s) => {
        sortBy = s;
        renderView(currentPath, false);
      };

      const itemHtml = (node) => {
        const isFolder = node.kind === "folder" || node.kind === "drive";
        const px = iconSize === "small" ? 20 : iconSize === "large" ? 48 : 36;
        const shortcut = node.type === "shortcut"
          ? SHORTCUTS.find((item) => item.app === node.shortcutApp)
          : null;
        const icon = isFolder
          ? FOLDER_SVG(px)
          : shortcut
            ? shortcut.build(px)
            : `<span class="exp-file-glyph" style="font-size:${Math.round(
                px * 0.78,
              )}px">${iconForFile(node.name).glyph}</span>`;
        const safeName = escapeHtml(node.name);
        return `<div class="exp-item ${isFolder ? "folder" : "file"}" data-name="${safeName}" title="${safeName}${
          isFolder ? "" : "\n" + humanSize(node.size) + "\n" + (node.modified || "")
        }">${icon}<span>${safeName}</span></div>`;
      };

      /* Ordering honours the right-click "Sort by" choice. */
      const sortNodes = (list) => {
        const arr = [...list];
        arr.sort((a, b) => {
          const af = a.kind === "folder" || a.kind === "drive" ? 0 : 1;
          const bf = b.kind === "folder" || b.kind === "drive" ? 0 : 1;
          if (af !== bf) return af - bf;
          if (sortBy === "size") return (b.size || 0) - (a.size || 0);
          if (sortBy === "date")
            return String(b.modified || "").localeCompare(String(a.modified || ""));
          return a.name.localeCompare(b.name, undefined, { numeric: true });
        });
        return arr;
      };

      const entriesFor = (path) => {
        /* [] (This PC) is the virtual root: it shows the drives. */
        if (!path.length) {
          return fileSystem.root.children.filter((n) => n.kind === "drive");
        }
        const node = fileSystem.getNode(path);
        return node && node.children ? sortNodes(node.children) : [];
      };
      const updateToolbarState = () => {
        const selectedNode = selectedName
          ? fileSystem.getNode([...currentPath, selectedName])
          : null;
        const hasOperableSelection = !!selectedNode && selectedNode.kind !== "drive";
        winBody.querySelectorAll("[data-exp-action]").forEach((button) => {
          const action = button.dataset.expAction;
          button.disabled =
            (["cut", "copy", "rename", "delete"].includes(action) && !hasOperableSelection) ||
            (action === "paste" && !explorerClipboard);
        });
      };

      const renderCrumbs = (path) => {
        const parts = ["This PC", ...path];
        crumbs.innerHTML = parts
          .map(
            (c, i) =>
              `<span class="exp-crumb${i === parts.length - 1 ? " current" : ""}" data-idx="${i - 1}">${c}</span>` +
              (i < parts.length - 1 ? '<span class="exp-crumb-sep">›</span>' : ""),
          )
          .join("");
        crumbs.querySelectorAll(".exp-crumb").forEach((el) => {
          el.addEventListener("click", () => {
            const idx = Number(el.dataset.idx);
            renderView(idx < 0 ? [] : path.slice(0, idx + 1));
          });
        });
      };

      const renderView = (path, pushHistory = true) => {
        if (path.join("\\") !== currentPath.join("\\")) selectedName = null;
        currentPath = path;
        if (pushHistory) {
          history.splice(histPos + 1);
          history.push([...path]);
          histPos = history.length - 1;
        }
        btnBack.disabled = histPos <= 0;
        btnFwd.disabled = histPos >= history.length - 1;
        btnUp.disabled = path.length === 0;

        renderCrumbs(path);

        /* Sidebar highlight: match the sidebar entry equal to this path. */
        winBody.querySelectorAll(".exp-nav-item").forEach((n) => {
          let same = false;
          try {
            const target = JSON.parse(n.dataset.path || "null");
            same = !!(
              target &&
              target.length === path.length &&
              target.every((s, i) => s === path[i])
            );
          } catch {
            same = false;
          }
          n.classList.toggle("active", same);
        });

        const entries = entriesFor(path);
        const title = path.length ? path[path.length - 1] : "This PC";

        content.innerHTML =
          `<div class="exp-section-title">${title}</div>` +
          (entries.length
            ? `<div class="exp-folder-grid size-${iconSize}">${entries
                .map(itemHtml)
                .join("")}</div>`
            : `<div class="exp-empty">This folder is empty</div>`);

        const selectedItem = content.querySelector(
          `.exp-item[data-name="${CSS.escape(selectedName || "")}"]`,
        );
        if (selectedItem) selectedItem.classList.add("selected");
        status.textContent = `${entries.length} item${entries.length === 1 ? "" : "s"}`;

        /* Double-click opens, matching Windows. Single click selects. */
        content.querySelectorAll(".exp-item").forEach((el) => {
          el.addEventListener("click", () => {
            content
              .querySelectorAll(".exp-item")
              .forEach((i) => i.classList.remove("selected"));
            selectedName = el.dataset.name;
            el.classList.add("selected");
            updateToolbarState();
          });
          el.addEventListener("dblclick", () => {
            const childPath = [...path, el.dataset.name];
            const node = fileSystem.getNode(childPath);
            if (!node) return;
            if (node.kind === "folder" || node.kind === "drive") {
              renderView(childPath);
            } else {
              recordRecentFile(childPath, "opened");
              openFileNode(childPath, node);
            }
          });
        });

        /* Live filter, re-applied on every repaint so it survives a
           fileSystem change. */
        const applyFilter = () => {
          const q = search.value.toLowerCase();
          content.querySelectorAll(".exp-item").forEach((it) => {
            it.style.display = (it.dataset.name || "")
              .toLowerCase()
              .includes(q)
              ? ""
              : "none";
          });
        };
        search.oninput = applyFilter;
        applyFilter();

        updateToolbarState();
      };

      winBody.querySelector(".exp-cmdbar").addEventListener("click", (event) => {
        const button = event.target.closest("[data-exp-action]");
        if (!button || button.disabled) return;
        const action = button.dataset.expAction;
        const itemPath = selectedName ? [...currentPath, selectedName] : null;
        const selectedNode = itemPath && fileSystem.getNode(itemPath);

        if (action === "new-folder") {
          const name = fileSystem.uniqueName(currentPath, "New folder");
          const result = fileSystem.addFolder(currentPath, name);
          if (!result || result.error) {
            notify("Could not create a folder here.");
            return;
          }
          selectedName = name;
          renderView(currentPath, false);
          return;
        }
        if (action === "upload") {
          /* Open the hidden picker; the import lands in the current folder.
             The persistent change handler (installed once at boot) reads
             the pending folder and imports into it. */
          const picker = $("fs-upload-input");
          if (!picker) return;
          picker.value = "";
          window.__uploadTargetDir = [...currentPath];
          picker.click();
          return;
        }
        if (action === "cut" || action === "copy") {
          if (!selectedNode || selectedNode.kind === "drive") return;
          explorerClipboard = {
            mode: action,
            node: JSON.parse(JSON.stringify(selectedNode)),
            sourcePath: [...itemPath],
          };
          renderView(currentPath, false);
          return;
        }
        if (action === "paste") {
          if (!explorerClipboard) return;
          const clipboard = explorerClipboard;
          if (
            clipboard.node.kind === "folder" &&
            currentPath.length >= clipboard.sourcePath.length &&
            clipboard.sourcePath.every((part, index) => currentPath[index] === part)
          ) {
            notify("A folder cannot be copied or moved into itself or one of its subfolders.");
            return;
          }
          const destination = fileSystem.getNode(currentPath);
          if (!destination || !destination.children) {
            notify("The current location cannot accept pasted items.");
            return;
          }
          if (clipboard.mode === "cut" && !fileSystem.remove(clipboard.sourcePath)) {
            notify("The cut item is no longer available.");
            explorerClipboard = null;
            return;
          }
          const clone = JSON.parse(JSON.stringify(clipboard.node));
          const originalName = clone.name;
          const extensionStart = originalName.lastIndexOf(".");
          const extension = extensionStart > 0 && clone.kind === "file"
            ? originalName.slice(extensionStart)
            : "";
          const base = extension ? originalName.slice(0, extensionStart) : originalName;
          clone.name = fileSystem.uniqueName(currentPath, base, extension);
          destination.children.push(clone);
          selectedName = clone.name;
          if (clipboard.mode === "cut") explorerClipboard = null;
          fileSystem.emit({ type: "create", path: [...currentPath, clone.name] });
          return;
        }
        if (action === "rename") {
          if (!selectedNode || selectedNode.kind === "drive") return;
          const item = content.querySelector(
            `.exp-item[data-name="${CSS.escape(selectedName)}"]`,
          );
          const label = item?.querySelector(":scope > span:last-child");
          if (!label) return;
          const editor = document.createElement("input");
          editor.className = "exp-rename-input";
          editor.setAttribute("aria-label", "Rename item");
          editor.value = selectedNode.name;
          label.replaceWith(editor);
          let finished = false;
          const finishRename = (save) => {
            if (finished) return;
            finished = true;
            const nextName = editor.value.trim();
            if (save && nextName && nextName !== selectedNode.name) {
              selectedName = nextName;
              if (fileSystem.rename(itemPath, nextName)) {
                renderView(currentPath, false);
                return;
              }
              selectedName = selectedNode.name;
              notify("That name is invalid or already in use.");
            }
            renderView(currentPath, false);
          };
          editor.addEventListener("keydown", (keyEvent) => {
            keyEvent.stopPropagation();
            if (keyEvent.key === "Enter") finishRename(true);
            if (keyEvent.key === "Escape") finishRename(false);
          });
          editor.addEventListener("blur", () => finishRename(true));
          editor.focus();
          editor.select();
          return;
        }
        if (action === "delete") {
          if (!selectedNode || selectedNode.kind === "drive") return;
          const name = selectedName;
          selectedName = null;
          if (!softDelete(itemPath, "File Explorer")) notify("Could not delete the selected item.");
          else notify(`“${name}” was moved to the Recycle Bin.`);
          renderView(currentPath, false);
          return;
        }
        if (action === "sort") {
          sortBy = sortBy === "name" ? "date" : sortBy === "date" ? "size" : "name";
          renderView(currentPath, false);
          return;
        }
        if (action === "view") {
          iconSize = iconSize === "medium" ? "large" : iconSize === "large" ? "small" : "medium";
          renderView(currentPath, false);
        }
      });

      /* Repaint whenever the file system changes underneath us. */
      const unsub = fileSystem.subscribe(() => {
        if (document.body.contains(winBody)) renderView(currentPath, false);
        else unsub();
      });

      btnBack.addEventListener("click", () => {
        if (histPos > 0) {
          histPos--;
          renderView(history[histPos], false);
        }
      });
      btnFwd.addEventListener("click", () => {
        if (histPos < history.length - 1) {
          histPos++;
          renderView(history[histPos], false);
        }
      });
      btnUp.addEventListener("click", () => {
        if (currentPath.length) renderView(currentPath.slice(0, -1));
      });
      btnRefresh.addEventListener("click", () => {
        renderView(currentPath, false);
        flashRefresh(winBody);
      });

      /* Sidebar navigation. */
      winBody.querySelectorAll(".exp-nav-item").forEach((n) => {
        n.addEventListener("click", () => {
          if (!n.dataset.path) return;
          try {
            renderView(JSON.parse(n.dataset.path));
          } catch {
            /* ignore malformed */
          }
        });
      });

      renderView(win.dataset.startPath ? JSON.parse(win.dataset.startPath) : []);
      return;
    }
    if (id === "notepad") {
      const ta = win.querySelector(".app-notepad");
      const nameInput = win.querySelector("#np-name");
      const roBadge = win.querySelector("#np-readonly");
      const saveBtn = win.querySelector("#np-save");
      const downloadBtn = win.querySelector("#np-download");
      /* Remember which FS file this window is editing, so Save overwrites
         rather than duplicating. */
      win._fsFilePath = null;
      win._readOnly = false;

      /* Real-time collaboration: a "Live" badge appears in the toolbar
         while a peer is editing this same document, and every keystroke is
         mirrored to the session (window.shellCollab is defined at the end
         of this file, after the boot sequence). */
      const liveBadge = document.createElement("span");
      liveBadge.textContent = "● Live";
      liveBadge.hidden = true;
      win.querySelector(".np-toolbar")?.appendChild(liveBadge);
      ta.addEventListener("input", () => {
        if (win._readOnly || !nameInput || typeof window.shellCollab !== "function") return;
        window.shellCollab.publishDoc(nameInput.value.trim() || "Untitled.txt", ta.value);
      });

      /* Toggle the document between editable and view-only. Read-only
         documents (e.g. About_Developer.txt) lock the textarea, hide the
         write actions and surface the “Read-Only Document” header badge. */
      win._setReadOnly = (on) => {
        win._readOnly = !!on;
        ta.readOnly = win._readOnly;
        ta.classList.toggle("np-readonly-text", win._readOnly);
        nameInput.readOnly = win._readOnly;
        if (roBadge) roBadge.classList.toggle("hidden", !win._readOnly);
        [saveBtn, downloadBtn].forEach((btn) => {
          if (btn) btn.classList.toggle("hidden", win._readOnly);
        });
        ta.placeholder = win._readOnly ? "Read-only document." : "Type here…";
      };

      const saveTo = (dirPath, label) => {
        if (win._readOnly) {
          notify("This document is read-only and cannot be modified.");
          return;
        }
        const raw = (nameInput.value || "Untitled.txt").trim();
        const name = /\.\w+$/.test(raw) ? raw : raw + ".txt";
        if (win._fsFilePath) {
          const existing = fileSystem.getNode(win._fsFilePath);
          if (existing) {
            if (existing.name !== name) {
              if (!fileSystem.rename(win._fsFilePath, name)) {
                notify(`Could not rename “${existing.name}” to “${name}”.`);
                return;
              }
              win._fsFilePath = [...win._fsFilePath.slice(0, -1), name];
            }
            existing.content = ta.value;
            existing.size = ta.value.length;
            existing.modified = nowStamp();
            fileSystem.emit({ type: "write", path: win._fsFilePath });
            recordRecentFile(win._fsFilePath, "edited");
            notify(`Saved “${name}”.`);
            return;
          }
        }
        const finalName = fileSystem.uniqueName(dirPath, name.replace(/\.\w+$/, ""), name.match(/\.\w+$/)[0]);
        fileSystem.addFile(dirPath, {
          name: finalName,
          content: ta.value,
          size: ta.value.length,
        });
        win._fsFilePath = [...dirPath, finalName];
        recordRecentFile(win._fsFilePath, "created");
        notify(`${label} “${finalName}”.`);
      };

      win.querySelector("#np-save").addEventListener("click", () =>
        saveTo(fileSystem.DOCUMENTS_PATH, "Saved to Documents:"),
      );
      /* Download specifically targets the Downloads folder. */
      win.querySelector("#np-download").addEventListener("click", () => {
        if (win._readOnly) {
          notify("This document is read-only and cannot be modified.");
          return;
        }
        const raw = (nameInput.value || "Untitled.txt").trim();
        const name = /\.\w+$/.test(raw) ? raw : raw + ".txt";
        const saved = fileSystem.download(name, {
          content: ta.value,
          size: ta.value.length,
        });
        if (saved) recordRecentFile([...fileSystem.DOWNLOADS_PATH, saved.name], "created");
        notify(`“${name}” was saved to Downloads.`);
      });
      /* Launching Notepad from the Start menu / taskbar with no file argument
         must give a blank, editable document rather than inheriting the
         read-only state of the file that window was last showing. */
      win._resetForFreshLaunch = () => {
        if (!win._readOnly && !win._fsFilePath) return;
        win._fsFilePath = null;
        nameInput.value = "Untitled.txt";
        ta.value = "";
        win._setReadOnly(false);
      };
      return;
    }
    const body = win.querySelector(".app-terminal");
    const pre = body.querySelector("pre");
    let buf = "";
    body.tabIndex = 0;
    body.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const out = runCmd(buf.trim());
        buf = "";
        pre.textContent += out + "\nC:\\Users\\Local User> ";
        body.scrollTop = body.scrollHeight;
      } else if (e.key === "Backspace") {
        if (buf) {
          buf = buf.slice(0, -1);
          pre.textContent = pre.textContent.slice(0, -1);
        }
      } else if (e.key.length === 1) {
        buf += e.key;
        pre.textContent += e.key;
      }
      e.preventDefault();
    });
    body.addEventListener("click", () => body.focus());

    /* "Open Command Prompt Here" from the desktop context menu: print a
       prompt + listing for the requested folder so the shell appears
       focused there. */
    win._cdTerminal = (path) => {
      const node = fileSystem.getNode(path);
      const label = "C:\\" + (path || []).join("\\");
      const listing = node && node.children
        ? node.children
            .map((n) => {
              const isDir = n.kind === "folder";
              return `  ${String(isDir ? "<DIR>" : humanSize(n.size)).padStart(10)}  ${n.modified || ""}  ${n.name}${isDir ? "\\" : ""}`;
            })
            .join("\n")
        : "Directory not found.";
      pre.textContent += `\n${label}> dir\n Directory of ${label}\n\n${listing}\n${label}> `;
      body.scrollTop = body.scrollHeight;
      body.focus();
    };

    setTimeout(() => body.focus(), 50);
  }
  function runCmd(cmd) {
    if (!cmd) return "";
    const parts = cmd.trim().split(/\s+/);
    const c = parts[0].toLowerCase();
    const arg = parts.slice(1).join(" ");
    const homePath = [OS_STORE.name];

    if (c === "help")
      return "Commands: help, dir, cd, type, md, del, download, echo, regedit, devices, collab, ver, date, cls, exit";
    if (c === "devices" || c === "device") {
      launchApp("devicemanager");
      return "Opening Hardware & Device Manager.";
    }
    if (c === "collab" || c === "share") {
      const coop = window.shellCoop;
      if (!coop) return "Co-op is unavailable.";
      if (arg.toLowerCase() === "stop") {
        coop.leave();
        return "Left the live session.";
      }
      if (arg) {
        coop.join(arg).catch(() => {});
        return `Joining live session '${arg}'…`;
      }
      coop.host()
        .then(() => {
          navigator.clipboard.writeText(coop.inviteLink()).catch(() => {});
          shellToast({ title: "Live session ready", body: "Invite link copied to your clipboard.", icon: "👥" });
        })
        .catch((error) => shellToast({ title: "Could not host", body: error.message || "Peer connection failed.", icon: "⚠️" }));
      return "Starting a live peer-to-peer session…\nThe invite link will be copied to your clipboard.";
    }
    if (c === "regedit" || c === "regedit.exe" ||
        (c === "start" && ["regedit", "regedit.exe"].includes((parts[1] || "").toLowerCase()))) {
      launchApp("regedit");
      return "Opening Registry Editor.";
    }
    if (c === "ver") return "windows 11 WebV [Version 11.0.2026]";
    if (c === "date") return nowStamp();
    if (c === "cls") {
      const p = document.querySelector(".app-terminal pre");
      if (p) p.textContent = "C:\\Users\\Local User> ";
      return "";
    }
    if (c === "exit") {
      const w = document.querySelector('.window[data-app="terminal"]');
      if (w) w.querySelector(".close").click();
      return "";
    }

    /* dir — real directory listing out of the file system. */
    if (c === "dir" || c === "ls") {
      const node = fileSystem.getNode(homePath);
      if (!node || !node.children) return "Directory not found.";
      const rows = node.children.map((n) => {
        const isDir = n.kind === "folder";
        const size = isDir ? "<DIR>" : humanSize(n.size);
        return `  ${String(size).padStart(10)}  ${n.modified || ""}  ${n.name}${isDir ? "\\" : ""}`;
      });
      return `Directory: OsStorage\
\n${rows.join("\n")}`;
    }

    /* cd — accepts a child folder name or ".." but keeps the shell rooted
       at the home directory, like a lightly sandboxed PowerShell. */
    if (c === "cd") {
      if (!arg || arg === "." || arg === homePath.join("\\")) return "";
      if (arg === "..") return "OsStorage is the shell root.";
      const child = fileSystem.getNode([...homePath, arg]);
      if (child && child.kind === "folder")
        return `Changed to OsStorage\\${child.name} (listing below)\n${runCmd("dir")}`;
      return `Cannot find path 'OsStorage\\${arg}' because it does not exist.`;
    }

    /* md / mkdir — creates a real folder the desktop and Explorer will show. */
    if (c === "md" || c === "mkdir") {
      if (!arg) return "Usage: md <name>";
      const made = fileSystem.addFolder(homePath, arg);
      return made && made.error
        ? `An item named '${arg}' already exists.`
        : `Created folder 'OsStorage\\${arg}'.`;
    }

    /* del — moves a real file from the home directory to the Recycle Bin. */
    if (c === "del" || c === "rm") {
      if (!arg) return "Usage: del <name>";
      if (arg === "*") {
        const node = fileSystem.getNode(homePath);
        const files = node.children.filter((x) => x.kind === "file");
        files.forEach((f) => softDelete([...homePath, f.name], "Terminal"));
        return `Moved ${files.length} file(s) to the Recycle Bin.`;
      }
      return softDelete([...homePath, arg], "Terminal")
        ? `Moved '${arg}' to the Recycle Bin.`
        : `Cannot find '${arg}'.`;
    }

    /* type — prints a file's real stored contents. */
    if (c === "type" || c === "cat") {
      if (!arg) return "Usage: type <file>";
      const node = fileSystem.getNode([...homePath, arg]);
      if (!node) return `Cannot find '${arg}'.`;
      if (node.kind === "folder") return `'${arg}' is a directory.`;
      return node.content && node.content.length ? node.content : "(empty file)";
    }

    if (c === "echo") return cmd.slice(5);

    /* download — create a dated, sized file in the shared Downloads folder. */
    if (c === "download") {
      const match = arg.match(/^("[^"]+"|'[^']+'|\S+)(?:\s+([\s\S]*))?$/);
      if (!match) return 'Usage: download <filename> [text content]';
      const name = match[1].replace(/^["']|["']$/g, "");
      if (!name || /[\\/]/.test(name)) return "Use a filename, not a path.";
      const content = match[2] || "";
      const saved = fileSystem.download(name, {
        content,
        size: new Blob([content]).size,
      });
      if (!saved) return "Could not save the file to Downloads.";
      notify(`Saved “${saved.name}” to Downloads.`);
      return `Saved '${saved.name}' (${humanSize(saved.size)}) to OsStorage\\Downloads.`;
    }

    return `'${parts[0]}' is not recognized as a command.`;
  }

  let runPrompt = null;
  function openRunPrompt() {
    if (!runPrompt) {
      runPrompt = document.createElement("div");
      runPrompt.id = "run-prompt";
      runPrompt.className = "run-prompt-scrim";
      runPrompt.innerHTML = `<form class="run-prompt-dialog" role="dialog" aria-modal="true" aria-labelledby="run-prompt-title">
        <h2 id="run-prompt-title">Run</h2>
        <p>Type the name of a program, folder, document, or Internet resource, and Windows will open it for you.</p>
        <label for="run-prompt-input">Open:</label>
        <input id="run-prompt-input" type="text" autocomplete="off" spellcheck="false">
        <div class="run-prompt-error" role="alert"></div>
        <div class="run-prompt-actions"><button type="button" data-run-cancel>Cancel</button><button type="submit" class="primary">OK</button></div>
      </form>`;
      desktop.appendChild(runPrompt);
      const form = runPrompt.querySelector("form");
      const input = runPrompt.querySelector("input");
      const error = runPrompt.querySelector(".run-prompt-error");
      const close = () => runPrompt.classList.add("hidden");
      runPrompt.querySelector("[data-run-cancel]").addEventListener("click", close);
      runPrompt.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      });
      runPrompt.addEventListener("click", (event) => {
        if (event.target === runPrompt) close();
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const command = input.value.trim().replace(/^["']|["']$/g, "");
        const executable = command.toLowerCase().replace(/\.exe$/i, "");
        if (executable === "regedit" || /^start\s+regedit$/i.test(executable)) {
          close();
          launchApp("regedit");
          return;
        }
        if (APPS[executable]) {
          close();
          launchApp(executable);
          return;
        }
        error.textContent = command
          ? `Windows cannot find "${command}". Check the spelling and try again.`
          : "Enter a program name.";
        input.focus();
        input.select();
      });
    }
    const input = runPrompt.querySelector("input");
    const error = runPrompt.querySelector(".run-prompt-error");
    error.textContent = "";
    runPrompt.classList.remove("hidden");
    input.value = "";
    requestAnimationFrame(() => input.focus());
  }

  document.addEventListener("keydown", (event) => {
    if (bootStage !== "desktop" || !event.metaKey || event.key.toLowerCase() !== "r") return;
    event.preventDefault();
    event.stopPropagation();
    openRunPrompt();
  }, true);

  /* ============================================================
   FILE IMPORT BRIDGE — persistent change handler.
   The hidden picker is shared by every Explorer window; the folder
   to import into is stashed on window.__uploadTargetDir when the
   Upload File button is pressed.
   ============================================================ */
  const uploadInput = $("fs-upload-input");
  if (uploadInput) {
    uploadInput.addEventListener("change", async () => {
      const files = uploadInput.files;
      if (!files || !files.length) return;
      const dir = window.__uploadTargetDir || fileSystem.DOWNLOADS_PATH;
      notify(`Importing ${files.length} file${files.length === 1 ? "" : "s"}…`);
      const result = await importLocalFiles(files, dir);
      uploadInput.value = "";
      if (result.imported) {
        notify(
          `Imported ${result.imported} file${result.imported === 1 ? "" : "s"}` +
            (result.skipped ? ` (${result.skipped} skipped)` : "") +
            ".",
        );
      } else {
        notify("No supported files were imported.");
      }
    });
  }

  /* ============================================================
   BOOT RESTORE: re-register store apps installed in a past session
   and make sure their Desktop shortcuts + Start pins exist.
   ============================================================ */
  installedApps.forEach((id) => {
    registerStoreApp(id);
    addInstalledShortcut(id);
  });
  if (installedApps.length) {
    renderPinnedApps();
    renderDesktop();
  }

  /* Restore any sticky notes left on the desktop from a past session. */
  renderAllStickyCards();

  /* ============================================================
   LIVE WIDGETS BOARD
   The taskbar Widgets button slides in a translucent acrylic panel
   holding a functional To-Do list, a live clock with time zones,
   and a sticky-notes pad — both persisted to localStorage.
   ============================================================ */
  const widgetsPanel = $("widgets-panel");
  const widgetsScrim = $("widgets-scrim");
  const widgetsBody = $("wg-body");
  const WIDGETS_TODO_KEY = "win11web.widgetsTodo";
  const WIDGETS_NOTES_KEY = "win11web.widgetsNotes";
  const WIDGET_TZ_KEY = "win11web.widgetsTz";

  function readJSON(key, fallback) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "null");
      return raw == null ? fallback : raw;
    } catch {
      return fallback;
    }
  }
  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      console.warn("Could not persist", key, error);
    }
  }

  const widgetTzOptions = [
    ["Local time", Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"],
    ["Redmond", "America/Los_Angeles"],
    ["New York", "America/New_York"],
    ["London", "Europe/London"],
    ["Berlin", "Europe/Berlin"],
    ["Dubai", "Asia/Dubai"],
    ["Tokyo", "Asia/Tokyo"],
    ["Sydney", "Australia/Sydney"],
  ];

  function renderWidgets() {
    if (!widgetsBody) return;
    const todos = readJSON(WIDGETS_TODO_KEY, []);
    const notes = readJSON(WIDGETS_NOTES_KEY, "");
    const tz = readJSON(WIDGET_TZ_KEY, widgetTzOptions[0][1]);
    widgetsBody.innerHTML = `
      <div class="wg-card">
        <div class="wg-card-title">🕒 Clock</div>
        <div class="wg-clock" id="wg-clock-time">--:--</div>
        <div class="wg-clock-date" id="wg-clock-date">—</div>
        <label class="wg-clock-tz">Time zone
          <select id="wg-tz">${widgetTzOptions.map(([label, zone]) => `<option value="${zone}"${zone === tz ? " selected" : ""}>${label}</option>`).join("")}</select>
        </label>
      </div>
      <div class="wg-card">
        <div class="wg-card-title">✅ To-Do</div>
        <div class="wg-todo-add"><input id="wg-todo-input" placeholder="Add a task…" aria-label="New task"><button id="wg-todo-add">Add</button></div>
        <div class="wg-todo-list" id="wg-todo-list">${todos.length
          ? todos.map((t, i) => `<div class="wg-todo-item${t.done ? " done" : ""}" data-i="${i}"><input type="checkbox" ${t.done ? "checked" : ""}><span>${escapeHtml(t.text)}</span><button class="wg-todo-del" title="Remove">×</button></div>`).join("")
          : `<div class="wg-empty">No tasks yet.</div>`}</div>
      </div>
      <div class="wg-card">
        <div class="wg-card-title">📝 Sticky notes</div>
        <textarea class="wg-notes" id="wg-notes" placeholder="Jot something down…">${escapeHtml(notes)}</textarea>
      </div>`;
    wireWidgets();
    updateWidgetClock();
  }

  function updateWidgetClock() {
    const timeEl = $("wg-clock-time");
    const dateEl = $("wg-clock-date");
    if (!timeEl) return;
    const tz = readJSON(WIDGET_TZ_KEY, widgetTzOptions[0][1]);
    const now = new Date();
    try {
      timeEl.textContent = now.toLocaleTimeString([], { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" });
      dateEl.textContent = now.toLocaleDateString([], { timeZone: tz, weekday: "long", month: "long", day: "numeric" });
    } catch {
      timeEl.textContent = now.toLocaleTimeString();
      dateEl.textContent = now.toLocaleDateString();
    }
  }

  function wireWidgets() {
    const input = $("wg-todo-input");
    const addBtn = $("wg-todo-add");
    const list = $("wg-todo-list");
    const notes = $("wg-notes");
    const tzSelect = $("wg-tz");

    const saveTodos = (todos) => writeJSON(WIDGETS_TODO_KEY, todos);
    const redrawTodos = () => {
      const todos = readJSON(WIDGETS_TODO_KEY, []);
      list.innerHTML = todos.length
        ? todos.map((t, i) => `<div class="wg-todo-item${t.done ? " done" : ""}" data-i="${i}"><input type="checkbox" ${t.done ? "checked" : ""}><span>${escapeHtml(t.text)}</span><button class="wg-todo-del" title="Remove">×</button></div>`).join("")
        : `<div class="wg-empty">No tasks yet.</div>`;
    };
    const addTodo = () => {
      const text = (input.value || "").trim();
      if (!text) return;
      const todos = readJSON(WIDGETS_TODO_KEY, []);
      todos.push({ text, done: false });
      saveTodos(todos);
      input.value = "";
      redrawTodos();
    };
    if (addBtn) addBtn.addEventListener("click", addTodo);
    if (input) input.addEventListener("keydown", (e) => { if (e.key === "Enter") addTodo(); });
    if (list) list.addEventListener("click", (e) => {
      const row = e.target.closest("[data-i]");
      if (!row) return;
      const i = Number(row.dataset.i);
      const todos = readJSON(WIDGETS_TODO_KEY, []);
      if (!todos[i]) return;
      if (e.target.classList.contains("wg-todo-del")) todos.splice(i, 1);
      else todos[i].done = !todos[i].done;
      saveTodos(todos);
      redrawTodos();
    });
    if (notes) {
      notes.addEventListener("input", () => writeJSON(WIDGETS_NOTES_KEY, notes.value));
    }
    if (tzSelect) {
      tzSelect.addEventListener("change", () => {
        writeJSON(WIDGET_TZ_KEY, tzSelect.value);
        updateWidgetClock();
      });
    }
  }

  function openWidgets() {
    if (!widgetsPanel) return;
    renderWidgets();
    widgetsPanel.classList.remove("hidden");
    if (widgetsScrim) widgetsScrim.classList.remove("hidden");
    requestAnimationFrame(() => {
      widgetsPanel.classList.add("open");
      widgetsPanel.setAttribute("aria-hidden", "false");
      if (widgetsScrim) widgetsScrim.classList.add("show");
    });
  }
  function closeWidgets() {
    if (!widgetsPanel) return;
    widgetsPanel.classList.remove("open");
    widgetsPanel.setAttribute("aria-hidden", "true");
    if (widgetsScrim) widgetsScrim.classList.remove("show");
    setTimeout(() => {
      if (!widgetsPanel.classList.contains("open")) {
        widgetsPanel.classList.add("hidden");
        if (widgetsScrim) widgetsScrim.classList.add("hidden");
      }
    }, 300);
  }
  function toggleWidgets() {
    if (widgetsPanel && widgetsPanel.classList.contains("open")) closeWidgets();
    else openWidgets();
  }

  const widgetsBtn = $("tb-widgets");
  if (widgetsBtn) widgetsBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleWidgets(); });
  const widgetsClose = $("wg-close");
  if (widgetsClose) widgetsClose.addEventListener("click", closeWidgets);
  if (widgetsScrim) widgetsScrim.addEventListener("click", closeWidgets);
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && widgetsPanel && widgetsPanel.classList.contains("open")) closeWidgets();
  });
  /* Keep the widget clock ticking while the panel is open. */
  setInterval(() => {
    if (widgetsPanel && widgetsPanel.classList.contains("open")) updateWidgetClock();
  }, 1000);

  /* ============================================================
     LIVE CO-OP DESKTOP — real peer-to-peer via PeerJS / WebRTC
     ------------------------------------------------------------
     The host opens a Peer with a random room id; guests open the invite
     link (?room=<id>) and dial the host directly. No application server is
     involved: PeerJS's public broker only performs the initial handshake,
     after which data flows host <-> guest over WebRTC DataChannels.

     Topology: star. Guests talk to the host, and the host relays so every
     guest sees every other guest's cursor and actions.

     Every inbound message is applied inside withRemoteUpdate(), which raises
     a re-entrant echo guard. While that guard is up, observers, pointer
     handlers and the window manager refuse to publish, so an applied remote
     change can never be rebroadcast (the source of the old drag feedback
     loop).
     ============================================================ */
  const COOP = {
    peer: null,
    /** "idle" | "host" | "guest" | "connecting" | "error" */
    role: "idle",
    room: (() => {
      const params = new URLSearchParams(location.search);
      const invite = params.get("room") || params.get("collab") || "";
      return invite.trim() || null;
    })(),
    /** guest id -> DataConnection (host) */
    conns: new Map(),
    /** the host connection (guest) */
    hostConn: null,
    /** id -> { name, color, cursor } */
    peers: new Map(),
    id: null,
    name: localStorage.getItem("win12web.displayName") || "Guest",
    color: localStorage.getItem("win12web.userColor") || "#4cc2ff",
    remote: false,
    lastCursorSent: 0,
    cursorRaf: 0,
    pendingCursor: null,
    visiblePeers: new Set(),
    ready: false,
  };

  const COOP_PREFIX = "win12web-coop-";

  /* Re-entrancy guard. While any inbound state is being applied, this flag is
     true so observers, pointer handlers and the window manager never echo the
     change back out. It is a counter rather than a boolean because applying
     one remote message can synchronously nest another (e.g. launchApp →
     focusWin → observer). Every entry point below must read it through
     isRemoteUpdate() so nesting is handled correctly. */
  let remoteDepth = 0;

  function isRemoteUpdate() {
    return remoteDepth > 0;
  }

  /** Run `fn` with the echo guard raised, restoring the previous depth after. */
  function withRemoteUpdate(fn) {
    remoteDepth += 1;
    COOP.remote = true;
    try {
      return fn();
    } finally {
      remoteDepth -= 1;
      COOP.remote = remoteDepth > 0;
    }
  }
  const COOP_ICE = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:global.stun.twilio.com:3478" },
  ];

  const coopId = () => (COOP.id = COOP.id || Math.random().toString(36).slice(2, 10));

  const coopAvailable = () =>
    !window.__peerjsFailed && typeof window.Peer === "function";

  /* PeerJS is fetched only when someone starts or joins a session, so an
     offline or unreachable CDN can never stall the desktop boot. The local
     copy is tried first (works over http/https); the CDN is the fallback. */
  const PEERJS_SOURCES = [
    "peerjs.min.js",
    "https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js",
  ];
  let peerjsLoader = null;

  /* A script tag can stall forever on a flaky network, so each source gets a
     deadline and we fall through to the next one instead of hanging. */
  const PEERJS_TIMEOUT_MS = 9000;

  function loadPeerJS() {
    if (typeof window.Peer === "function") return Promise.resolve(window.Peer);
    if (peerjsLoader) return peerjsLoader;

    peerjsLoader = new Promise((resolve, reject) => {
      const sources = PEERJS_SOURCES.slice();

      const tryNext = () => {
        const src = sources.shift();
        if (!src) {
          peerjsLoader = null;
          window.__peerjsFailed = true;
          reject(new Error("PeerJS could not be loaded. Check your connection."));
          return;
        }
        const script = document.createElement("script");
        let settled = false;
        const next = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (typeof window.Peer === "function") resolve(window.Peer);
          else tryNext();
        };
        const timer = setTimeout(next, PEERJS_TIMEOUT_MS);
        script.src = src;
        script.async = true;
        script.onload = next;
        script.onerror = next;
        document.head.appendChild(script);
      };

      tryNext();
    });
    return peerjsLoader;
  }

  function coopInviteLink() {
    const url = new URL(location.href);
    url.searchParams.set("room", COOP.room || "");
    url.searchParams.delete("collab");
    return url.toString();
  }

  function coopRandomRoom() {
    return Math.random().toString(36).slice(2, 8).toLowerCase();
  }

  function coopEmit() {
    window.dispatchEvent(new CustomEvent("shellcollabchange"));
    renderCoopPill();
  }

  /* ------------------------------------------------------------
     Transport
     ------------------------------------------------------------ */

  /** Send to every connected host peer (host) or to the host (guest). */
  function coopSend(message) {
    if (isRemoteUpdate()) return;
    if (COOP.role === "host") {
      COOP.conns.forEach((conn) => {
        if (conn && conn.open) {
          try {
            conn.send(message);
          } catch (error) {
            /* a dead channel should never break the local desktop */
          }
        }
      });
      return;
    }
    if (COOP.role === "guest" && COOP.hostConn && COOP.hostConn.open) {
      try {
        COOP.hostConn.send(message);
      } catch (error) {
        /* ignore */
      }
    }
  }

  /** Host relays guest -> guest so everyone is in the same room. */
  function coopRelay(fromPeerId, message) {
    if (COOP.role !== "host") return;
    COOP.conns.forEach((conn, id) => {
      if (id === fromPeerId || !conn || !conn.open) return;
      try {
        conn.send(message);
      } catch (error) {
        /* ignore */
      }
    });
  }

  function coopBroadcastAll(message) {
    coopSend(message);
    if (COOP.role === "host") coopRelay(null, message);
  }

  function coopDestroyPeer() {
    if (COOP.peer) {
      try {
        COOP.peer.destroy();
      } catch (error) {
        /* already gone */
      }
      COOP.peer = null;
    }
    COOP.conns.clear();
    COOP.hostConn = null;
  }

  function coopResolveLocalName() {
    const stored = localStorage.getItem("win12web.displayName");
    COOP.name = (stored && stored.trim()) || COOP.name || "Guest";
    const storedColor = localStorage.getItem("win12web.userColor");
    if (storedColor) COOP.color = storedColor;
  }

  /* Every begin/leave bumps this counter. Callbacks that belong to an older
     attempt compare against it and bail out, so a slow or failed connection
     can never resurrect itself after the user left or started again. */
  let coopGeneration = 0;

  const COOP_SIGNAL_TIMEOUT_MS = 15000;
  const COOP_CONNECT_TIMEOUT_MS = 20000;

  /** Leave the "connecting" state cleanly and explain why. */
  function coopConnectFailed(title, body) {
    if (COOP.role === "error") return;
    COOP.role = "error";
    COOP.peers.clear();
    COOP.visiblePeers.clear();
    coopDestroyPeer();
    toastCoop(title, body);
    coopEmit();
  }

  /** Create the local Peer. `role` decides which events matter. */
  function coopCreatePeer(role) {
    return new Promise((resolve, reject) => {
      if (!coopAvailable()) {
        reject(new Error("Co-op needs an internet connection (PeerJS could not load)."));
        return;
      }
      coopResolveLocalName();
      const generation = coopGeneration;
      const stale = () => generation !== coopGeneration;
      let settled = false;
      let current = null;
      let retried = false;

      /* Signalling is the step that used to stall forever: if the broker is
         unreachable the socket never opens and no event ever fires. */
      const signalTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          if (current) current.destroy();
        } catch (e) { /* ignore */ }
        reject(new Error("The PeerJS broker did not respond."));
      }, COOP_SIGNAL_TIMEOUT_MS);

      const fail = (error) => {
        if (settled || stale()) return;
        settled = true;
        clearTimeout(signalTimer);
        try {
          if (current) current.destroy();
        } catch (e) { /* ignore */ }
        reject(error instanceof Error ? error : new Error(String(error)));
      };

      const adopt = (peer, asHost) => {
        current = peer;
        COOP.peer = peer;

        peer.on("open", (peerId) => {
          if (settled || stale()) return;
          settled = true;
          clearTimeout(signalTimer);
          if (asHost) {
            COOP.room = peerId.slice(COOP_PREFIX.length);
            attachHostHandlers(peer);
          } else {
            attachGuestHandlers(peer);
          }
          resolve(peer);
        });

        peer.on("error", (error) => {
          if (stale()) return;
          /* A random id can collide with a live host: retry once. */
          if (error && error.type === "unavailable-id" && asHost && !retried) {
            retried = true;
            try {
              peer.destroy();
            } catch (e) { /* ignore */ }
            adopt(new Peer(COOP_PREFIX + Math.random().toString(36).slice(2, 10), {
              config: { iceServers: COOP_ICE },
            }), true);
            return;
          }
          const lost = error && error.type === "peer-unavailable";
          fail(Object.assign(
            lost ? new Error("The host is no longer online.") : new Error((error && error.message) || "Connection failed."),
            { code: lost ? "peer-unavailable" : (error && error.type) },
          ));
        });

        /* A dropped broker socket after signalling means this peer is dead. */
        peer.on("disconnected", () => {
          if (stale() || COOP.role === "idle" || COOP.role === "error") return;
          try {
            peer.reconnect();
          } catch (e) {
            coopConnectFailed("Connection lost", "The session could not be restored.");
          }
        });
      };

        const id = role === "host" ? COOP_PREFIX + coopRandomRoom() : null;
      const first = id
        ? new Peer(id, { config: { iceServers: COOP_ICE } })
        : new Peer({ config: { iceServers: COOP_ICE } });
      adopt(first, role === "host");
    });
  }

  function attachHostHandlers(peer) {
    const generation = coopGeneration;
    peer.on("connection", (conn) => {
      if (generation !== coopGeneration) return;
      COOP.conns.set(conn.peer, conn);
      /* Everyone in the room is told about the newcomer. */
      COOP.peers.set(conn.peer, { id: conn.peer, name: COOP.name, color: COOP.color, cursor: null });

      conn.on("open", () => {
        if (generation !== coopGeneration) return;
        /* Introduce the newcomer, then hand them the current state. */
        conn.send({ t: "welcome", self: { name: COOP.name, color: COOP.color }, peers: peerRoster() });
        coopBroadcastAll({ t: "presence", id: "host", name: COOP.name, color: COOP.color });
        coopEmit();
        sendStateSnapshot(conn);
      });

      conn.on("data", (data) => {
        if (generation !== coopGeneration) return;
        handleIncoming(data, conn.peer);
        coopRelay(conn.peer, data && data.t === "cursor"
          ? { ...data, id: conn.peer }
          : data);
      });

      conn.on("close", () => removePeer(conn.peer));
      conn.on("error", () => removePeer(conn.peer));
    });
  }

  function attachGuestHandlers(peer) {
    const generation = coopGeneration;
    /* Snapshot the room now: COOP.room is reset by leave(), so a late callback
       must never dial an id built from a re-read value. */
    const roomId = COOP.room;
    /* Guest connects to the host once its own id is assigned. */
    let conn;
    try {
      conn = peer.connect(COOP_PREFIX + roomId, { reliable: true });
    } catch (error) {
      coopConnectFailed("Could not join", "The invite link could not be used.");
      return;
    }
    if (!conn) {
      coopConnectFailed("Could not join", "The invite link could not be used.");
      return;
    }
    COOP.hostConn = conn;

    /* The broker rejects an unknown host id ("peer-unavailable") or the data
       channel never opens (host offline, blocked WebRTC). Either way the
       panel must stop saying "Connecting…" — PeerJS does not re-emit that
       error on the connection, so watch the peer for it too. */
    const joinPeer = COOP.peer;
    let connectTimer = 0;
    const stopWatchingPeer = () => {
      if (joinPeer) joinPeer.off("error", onPeerError);
      clearTimeout(connectTimer);
    };
    const onPeerError = (error) => {
      if (!error || error.type !== "peer-unavailable" || generation !== coopGeneration) return;
      if (conn.open || COOP.role === "guest") return;
      stopWatchingPeer();
      coopConnectFailed("That session has ended", "The host is no longer online.");
    };
    if (joinPeer) joinPeer.on("error", onPeerError);

    /* Last-resort deadline: a host that is reachable but never completes the
       WebRTC handshake. Normal failures surface well before this. */
    connectTimer = setTimeout(() => {
      if (generation !== coopGeneration || conn.open) return;
      stopWatchingPeer();
      coopConnectFailed("Could not join", "The host did not answer. Ask them to re-share the invite link.");
    }, COOP_CONNECT_TIMEOUT_MS);

    /* PeerJS reports an unknown room on the PEER, not on the connection, so
       gate on both rather than waiting out the timeout. */
    conn.on("error", (error) => {
      stopWatchingPeer();
      if (generation !== coopGeneration) return;
      /* Once joined, any channel error is a drop — return to "not in a
         session" rather than leaving a dead room on screen. */
      if (COOP.role === "guest") {
        coopLeave(true);
        return;
      }
      if (conn.open) {
        coopLeave(true);
        return;
      }
      const gone = error && error.type === "peer-unavailable";
      coopConnectFailed(
        gone ? "That session has ended" : "Could not join",
        gone ? "The host is no longer online." : "The connection could not be opened.",
      );
    });

    conn.on("open", () => {
      stopWatchingPeer();
      if (generation !== coopGeneration) return;
      COOP.role = "guest";
      COOP.peers.set("host", { id: "host", name: "Host", color: "#0a84ff", cursor: COOP.peers.get("host")?.cursor || null });
      coopSend({ t: "hello", name: COOP.name, color: COOP.color });
      coopEmit();
    });

    conn.on("data", (data) => handleIncoming(data, "host"));
    conn.on("close", () => {
      stopWatchingPeer();
      if (generation !== coopGeneration) return;
      if (COOP.role === "guest") {
        toastCoop("Disconnected", "The host ended the session.");
        coopLeave(true);
      }
    });
  }

  function peerRoster() {
    return [...COOP.peers.values()].map((peer) => ({
      id: peer.id,
      name: peer.name,
      color: peer.color,
    }));
  }

  function diffPeers() {
    COOP.peers.forEach((peer) => {
      if (COOP.visiblePeers.has(peer.id)) return;
      COOP.visiblePeers.add(peer.id);
      toastCoop(`${peer.name} joined`, "They can now see your desktop.");
    });
    [...COOP.visiblePeers].forEach((id) => {
      if (COOP.peers.has(id)) return;
      COOP.visiblePeers.delete(id);
      removePeerCursor(id);
    });
  }

  function removePeer(peerId) {
    COOP.conns.delete(peerId);
    COOP.peers.delete(peerId);
    removePeerCursor(peerId);
    diffPeers();
    coopEmit();
  }

  /* ------------------------------------------------------------
     Inbound message router
     ------------------------------------------------------------ */
  function handleIncoming(data, fromPeersId) {
    if (!data || typeof data.t !== "string") return;

    if (data.t === "hello") {
      COOP.peers.set(fromPeersId, {
        id: fromPeersId,
        name: String(data.name || "Guest").slice(0, 32),
        color: /^#[0-9a-f]{6}$/i.test(data.color || "") ? data.color : "#ff6b9d",
        cursor: COOP.peers.get(fromPeersId)?.cursor || null,
      });
      COOP.ready = true;
      diffPeers();
      coopEmit();
      return;
    }

    if (data.t === "welcome") {
      /* Host tells the guest who else is here. */
      (data.peers || []).forEach((peer) => {
        if (!peer || !peer.id) return;
        COOP.peers.set(peer.id, {
          id: peer.id,
          name: String(peer.name || "Guest"),
          color: peer.color || "#ff6b9d",
          cursor: null,
        });
      });
      if (data.self) {
        COOP.peers.set("host", {
          id: "host",
          name: String(data.self.name || "Host"),
          color: data.self.color || "#0a84ff",
          cursor: null,
        });
      }
      COOP.ready = true;
      diffPeers();
      coopEmit();
      return;
    }

    if (data.t === "presence") {
      const existing = COOP.peers.get(data.id) || { id: data.id, cursor: null };
      COOP.peers.set(data.id, {
        ...existing,
        name: String(data.name || existing.name || "Guest"),
        color: data.color || existing.color || "#ff6b9d",
      });
      diffPeers();
      coopEmit();
      return;
    }

    if (data.t === "leave") {
      removePeer(data.id || fromPeersId);
      return;
    }

    if (data.t === "cursor") {
      /* Accept the normalized ratios. Older peers that still send pixels are
         converted on the fly so mixed-version sessions keep working. */
      const nx = Number.isFinite(data.nx) ? data.nx : data.x / (data.sx || 1);
      const ny = Number.isFinite(data.ny) ? data.ny : data.y / (data.sy || 1);
      applyPeerCursor(data.id || fromPeersId, nx, ny, data.name, data.color);
      return;
    }

    if (data.t === "cursor-hide") {
      removePeerCursor(data.id || fromPeersId);
      return;
    }

    /* Everything below mutates the desktop: raise the echo guard for the whole
       application. withRemoteUpdate() is re-entrant, so nested applies (an app
       launch that focuses a window, a snapshot that opens several windows)
       keep the guard raised until the outermost call returns. */
    withRemoteUpdate(() => {
      if (data.t === "state") applyStateSnapshot(data.state);
      else if (data.t === "win") applyRemoteWindow(data);
      else if (data.t === "focus") applyRemoteFocus(data.app);
      else if (data.t === "drag") applyRemoteGeometry(data);
      else if (data.t === "doc") applyRemoteDoc(data);
      else if (data.t === "nav") applyRemoteNavigation(data);
      else if (data.t === "paint") applyRemoteStroke(data);
      else if (data.t === "paint-clear") clearRemotePaint();
      else if (data.t === "theme") applyRemoteTheme(data.theme, true);
      else if (data.t === "wallpaper") applyRemoteWallpaper(data.wallpaper, true);
      else if (data.t === "chat") {
        const peer = COOP.peers.get(data.id || fromPeersId);
        shellToast({ title: peer ? peer.name : "Collaborator", body: data.text, icon: "💬" });
      }
    });
  }

  /* ------------------------------------------------------------
     Host / guest lifecycle
     ------------------------------------------------------------ */
  async function coopHost() {
    /* A second Start while already hosting must not tear down the live room. */
    if (COOP.role === "host" && COOP.peer && !COOP.peer.destroyed) return COOP.room;
    const generation = ++coopGeneration;
    coopDestroyPeer();
    COOP.role = "connecting";
    COOP.room = null;
    COOP.peers.clear();
    COOP.visiblePeers.clear();
    coopEmit();
    try {
      await loadPeerJS();
      if (generation !== coopGeneration) return COOP.room;
      await coopCreatePeer("host");
    } catch (error) {
      if (generation !== coopGeneration) throw error;
      coopConnectFailed("Could not start session", error.message || "Peer connection failed.");
      throw error;
    }
    COOP.role = "host";
    COOP.peers.clear();
    COOP.visiblePeers.clear();
    coopEmit();
    shellToast({ title: "Live session started", body: "Copy the invite link to let others join.", icon: "👥" });
    return COOP.room;
  }

  async function coopJoinGuest(roomId) {
    if (!roomId) return false;
    const generation = ++coopGeneration;
    coopDestroyPeer();
    /* Keep the requested room so a failed invite can be retried from the UI. */
    COOP.room = String(roomId).trim();
    COOP.role = "connecting";
    COOP.peers.clear();
    COOP.visiblePeers.clear();
    coopEmit();
    try {
      await loadPeerJS();
      if (generation !== coopGeneration) return false;
      await coopCreatePeer("guest");
    } catch (error) {
      if (generation !== coopGeneration) return false;
      coopConnectFailed(
        error && error.code === "peer-unavailable" ? "That session has ended" : "Could not join",
        error.message || "The host is no longer online.",
      );
      return false;
    }
    return true;
  }

  function coopLeave(silent = false) {
    /* Invalidates every in-flight callback from the session being closed. */
    coopGeneration += 1;
    if (COOP.role !== "idle" && !isRemoteUpdate()) coopSend({ t: "leave", id: coopId() });
    coopDestroyPeer();
    COOP.role = "idle";
    COOP.ready = false;
    COOP.room = null;
    COOP.peers.clear();
    COOP.visiblePeers.clear();
    const layer = $("collab-layer");
    if (layer) layer.innerHTML = "";
    const url = new URL(location.href);
    url.searchParams.delete("room");
    history.replaceState(null, "", url.toString());
    if (!silent) notify("Left the live session.");
    coopEmit();
  }

  /* ------------------------------------------------------------
     Window lifecycle sync
     Remote opens/closes are applied through the real window manager,
     with a re-entrancy guard so the local observer stays quiet.
     ------------------------------------------------------------ */
  function windowStateOf(win) {
    const style = win.style;
    return {
      app: win.dataset.app,
      left: parseInt(style.left, 10) || 0,
      top: parseInt(style.top, 10) || 0,
      width: parseInt(style.width, 10) || 0,
      height: parseInt(style.height, 10) || 0,
      minimized: win.classList.contains("minimized"),
      maximized: win.classList.contains("maximized"),
      z: parseInt(style.zIndex, 10) || 10,
    };
  }

  function publishWindow(appId, reason = "state") {
    if (isRemoteUpdate() || COOP.role === "idle") return;
    const win = document.querySelector(`.window[data-app="${CSS.escape(appId)}"]`);
    if (!win) {
      coopSend({ t: "win", app: appId, closed: true });
      return;
    }
    coopSend({ t: "win", app: appId, reason, ...windowStateOf(win) });
  }

  /* ------------------------------------------------------------
     Drag / resize sync
     A drag is a short, bounded stream of geometry packets plus exactly one
     terminal "dragEnd" packet. The receiver marks the window as remotely
     driven while it is being dragged so no local observer can echo it back.
     ------------------------------------------------------------ */
  const DRAG_HZ_MS = 40; // ~25 updates per second while dragging

  let dragPublishTimer = 0;
  let dragPublishApp = null;

  /** True while this peer is actively dragging/resizing a window. */
  let localDragActive = false;

  function beginLocalDrag(win) {
    if (!win || !win.dataset.app) return;
    if (isRemoteUpdate() || COOP.role === "idle") return;
    localDragActive = true;
    dragPublishApp = win.dataset.app;
    const state = windowStateOf(win);
    coopSend({ t: "drag", phase: "start", app: win.dataset.app, ...state });
  }

  function publishDrag(win) {
    if (!win || isRemoteUpdate() || COOP.role === "idle") return;
    dragPublishApp = win.dataset.app;
    /* Coalesce to one packet per frame-ish interval instead of per mousemove. */
    if (dragPublishTimer) return;
    dragPublishTimer = setTimeout(() => {
      dragPublishTimer = 0;
      const app = dragPublishApp;
      if (!app || !localDragActive) return;
      const live = document.querySelector(`.window[data-app="${CSS.escape(app)}"]`);
      if (!live) return;
      coopSend({ t: "drag", phase: "move", app, ...windowStateOf(live) });
    }, DRAG_HZ_MS);
  }

  function endLocalDrag() {
    if (!localDragActive) return;
    localDragActive = false;
    clearTimeout(dragPublishTimer);
    dragPublishTimer = 0;
    const app = dragPublishApp;
    dragPublishApp = null;
    if (!app || COOP.role === "idle" || isRemoteUpdate()) return;
    const win = document.querySelector(`.window[data-app="${CSS.escape(app)}"]`);
    if (!win) return;
    /* The final packet is authoritative: it snaps every peer to the drop
       position and, crucially, releases the remote-driven lock on them. */
    coopSend({ t: "drag", phase: "end", app, ...windowStateOf(win) });
  }

  function applyRemoteWindow(data) {
    const appId = data.app;
    if (!appId) return;
    const existing = document.querySelector(`.window[data-app="${CSS.escape(appId)}"]`);

    if (data.closed) {
      if (existing) {
        existing.classList.add("closing");
        setTimeout(() => {
          existing.remove();
          running.delete(appId);
          updateTaskRunState();
        }, 180);
      }
      return;
    }

    if (!existing) {
      /* Remote open: create it exactly as the local user would. */
      if (!APPS[appId]) return;
      withRemoteUpdate(() => launchApp(appId));
    }

    const win = document.querySelector(`.window[data-app="${CSS.escape(appId)}"]`);
    if (!win) return;

    /* A drag stream owns geometry while it runs; ignore a stray win packet so
       the drop position is not reverted by an older state snapshot. */
    if (win._coopDragLocked && typeof data.reason === "string" && data.reason === "class") {
      return;
    }

    withRemoteUpdate(() => {
      if (data.width && data.height) {
        win.style.width = `${data.width}px`;
        win.style.height = `${data.height}px`;
        win.style.left = `${data.left}px`;
        win.style.top = `${data.top}px`;
      }
      if (typeof data.maximized === "boolean") {
        if (data.maximized && !win.classList.contains("maximized")) maximize(win);
        else if (!data.maximized && win.classList.contains("maximized")) unmaximize(win);
      }
      if (typeof data.minimized === "boolean") {
        win.classList.toggle("minimized", data.minimized);
        if (!data.minimized && data.reason === "focus") focusWin(win);
      }
      updateTaskRunState();
    });
  }

  function applyRemoteGeometry(data) {
    const win = document.querySelector(`.window[data-app="${CSS.escape(data.app)}"]`);
    if (!win || win.classList.contains("maximized")) return;
    if (!data.width || !data.height) return;

    /* Guarded write: the window manager's MutationObserver watches `style`,
       so without raising the guard here every applied position would be
       published straight back and the windows would drift forever. */
    withRemoteUpdate(() => {
      win.classList.add("coop-animating");
      win.style.width = `${data.width}px`;
      win.style.height = `${data.height}px`;
      win.style.left = `${data.left}px`;
      win.style.top = `${data.top}px`;
    });

    /* `move` keeps the smooth interpolation; the terminal `end` packet snaps
       to the exact drop box, releases the animation and clears the lock. */
    clearTimeout(win._coopAnimTimer);
    if (data.phase === "end") {
      win.classList.remove("coop-animating");
      win._coopDragLocked = false;
      return;
    }
    win._coopDragLocked = true;
    win._coopAnimTimer = setTimeout(() => {
      win.classList.remove("coop-animating");
      win._coopDragLocked = false;
    }, 220);
  }

  function applyRemoteFocus(appId) {
    const win = document.querySelector(`.window[data-app="${CSS.escape(appId)}"]`);
    if (!win) return;
    if (win.classList.contains("minimized")) win.classList.remove("minimized");
    focusWin(win);
  }

  /* ------------------------------------------------------------
     Full state snapshot — sent to a guest when it connects
     ------------------------------------------------------------ */
  function captureState() {
    const windows = [...document.querySelectorAll(".window:not(.closing)")].map(windowStateOf);
    return {
      windows,
      theme: document.documentElement.getAttribute("data-theme") || "dark",
      wallpaper: window.shellGetWallpaper ? window.shellGetWallpaper() : null,
    };
  }

  function sendStateSnapshot(conn) {
    if (!conn || !conn.open) return;
    try {
      conn.send({ t: "state", state: captureState() });
    } catch (error) {
      /* the guest will simply start with an empty desktop */
    }
  }

  function applyStateSnapshot(state) {
    if (!state || !Array.isArray(state.windows)) return;
    state.windows.forEach((entry) => applyRemoteWindow({ ...entry }));
    if (state.theme) applyRemoteTheme(state.theme, true);
    if (state.wallpaper) applyRemoteWallpaper(state.wallpaper, true);
  }

  /* ------------------------------------------------------------
     App content sync
     ------------------------------------------------------------ */

  /* Notepad: ignore local echo, then mirror the text into the peer's window. */
  function publishDoc(name, text) {
    if (isRemoteUpdate() || COOP.role === "idle") return;
    coopSend({ t: "doc", name, text });
  }

  function applyRemoteDoc(data) {
    if (typeof data.text !== "string") return;
    const win = document.querySelector('.window[data-app="notepad"]');
    if (!win) return;
    const nameInput = win.querySelector("#np-name");
    const area = win.querySelector(".app-notepad");
    if (!area || win._readOnly) return;
    if (nameInput && data.name && nameInput.value.trim() !== data.name) return;
    if (area.value === data.text) return;
    const pos = area.selectionStart;
    area.value = data.text;
    area.setSelectionRange(Math.min(pos, data.text.length), Math.min(pos, data.text.length));
    flashCoopBadge(win, "Live edit from a collaborator");
  }

  let navPublishTimer = 0;
  function publishNavigation(win, view) {
    if (isRemoteUpdate() || COOP.role === "idle" || !win) return;
    clearTimeout(navPublishTimer);
    navPublishTimer = setTimeout(() => {
      coopSend({ t: "nav", view });
    }, 120);
  }

  function applyRemoteNavigation(data) {
    const win = document.querySelector('.window[data-app="chrome"]');
    if (!win || !data.view) return;
    if (typeof win._coopNavigate === "function") win._coopNavigate(data.view);
  }

  /* Paint: strokes are sent as point batches and replayed on the peer canvas. */
  function applyRemoteStroke(data) {
    const win = document.querySelector('.window[data-app="paint"]');
    if (!win || typeof win._coopStroke !== "function") return;
    win._coopStroke(data);
  }

  function clearRemotePaint() {
    const win = document.querySelector('.window[data-app="paint"]');
    if (win && typeof win._coopClear === "function") win._coopClear();
  }

  function applyRemoteTheme(theme, quiet = false) {
    if (!theme) return;
    withRemoteUpdate(() => applyTheme(theme, false));
    if (!quiet) flashCoopBadge(null, "Theme changed by a collaborator");
  }

  function applyRemoteWallpaper(wallpaper, quiet = false) {
    if (!wallpaper || !window.shellSetWallpaper) return;
    withRemoteUpdate(() => window.shellSetWallpaper(wallpaper, false));
    if (!quiet) flashCoopBadge(null, "Wallpaper changed by a collaborator");
  }

  function flashCoopBadge(win, text) {
    const host = win || document.querySelector(".window:not(.closing)") || document.body;
    if (!host) return;
    let badge = document.querySelector(".coop-flash");
    if (!badge) {
      badge = document.createElement("div");
      badge.className = "coop-flash";
      badge.setAttribute("role", "status");
      document.body.appendChild(badge);
    }
    badge.textContent = text;
    badge.classList.add("show");
    clearTimeout(badge._timer);
    badge._timer = setTimeout(() => badge.classList.remove("show"), 1800);
  }

  /* ------------------------------------------------------------
     Remote cursors — one rAF-driven node per peer
     Coordinates travel as viewport ratios (0..1) so a peer on a 4K monitor
     and one on a small laptop see the cursor at the same relative spot.
     ------------------------------------------------------------ */
  function applyPeerCursor(peerId, nx, ny, name, color) {
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    const layer = $("collab-layer");
    if (!layer) return;

    /* The sender normalised against ITS viewport; scale to ours. Clamp so a
       slightly stale ratio can never place a cursor outside the screen. */
    const x = Math.min(1, Math.max(0, nx)) * window.innerWidth;
    const y = Math.min(1, Math.max(0, ny)) * window.innerHeight;

    const peer = COOP.peers.get(peerId);
    let node = layer.querySelector(`.collab-cursor[data-peer-id="${CSS.escape(peerId)}"]`);

    if (!node) {
      node = document.createElement("div");
      node.className = "collab-cursor";
      node.dataset.peerId = peerId;
      node.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 2.5 20 11l-7.2 1.9L9.5 20z" fill="currentColor" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg><span class="collab-cursor-label"></span>`;
      layer.appendChild(node);
    }
    const colour = color || (peer && peer.color) || "#ff6b9d";
    node.style.color = colour;
    node.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    const label = node.querySelector(".collab-cursor-label");
    if (label) {
      label.textContent = name || (peer && peer.name) || "Guest";
      label.style.background = colour;
    }
    node.classList.add("show");
    const stored = COOP.peers.get(peerId);
    if (stored) stored.cursor = { nx, ny };
  }

  function removePeerCursor(peerId) {
    const node = document.querySelector(`.collab-cursor[data-peer-id="${CSS.escape(peerId)}"]`);
    if (node) node.remove();
  }

  /* Outbound cursor: rAF-coalesced and capped at ~45 Hz. Sent normalised
     against the viewport so differing screen sizes map correctly. */
  function onCoopPointerMove(event) {
    if (COOP.role === "idle" || isRemoteUpdate()) return;
    COOP.pendingCursor = {
      nx: event.clientX / (window.innerWidth || 1),
      ny: event.clientY / (window.innerHeight || 1),
    };
    if (COOP.cursorRaf) return;
    COOP.cursorRaf = requestAnimationFrame(() => {
      COOP.cursorRaf = 0;
      const point = COOP.pendingCursor;
      COOP.pendingCursor = null;
      const now = performance.now();
      if (!point || now - COOP.lastCursorSent < 22) return;
      COOP.lastCursorSent = now;
      coopSend({
        t: "cursor",
        id: coopId(),
        name: COOP.name,
        color: COOP.color,
        nx: Number(point.nx.toFixed(4)),
        ny: Number(point.ny.toFixed(4)),
      });
    });
  }

  /* ------------------------------------------------------------
     Live Session pill UI
     ------------------------------------------------------------ */
  function renderCoopPill() {
    const bar = $("collab-bar");
    if (!bar) return;
    const active = COOP.role === "host" || COOP.role === "guest";
    /* The guest roster carries a "host" entry, so the live connection is the
       only accurate count: connected data channels + you. */
    const remoteCount = active
      ? (COOP.role === "host"
        ? [...COOP.conns.values()].filter((conn) => conn && conn.open).length
        : (COOP.hostConn && COOP.hostConn.open ? 1 : 0))
      : 0;
    const count = active ? remoteCount + 1 : 0;
    const countEl = $("collab-count");
    const stateEl = $("collab-state");
    const label = $("collab-toggle-label");
    const startBtn = $("collab-start");
    const copyBtn = $("collab-copy");
    const stopBtn = $("collab-stop");
    const linkRow = $("collab-linkrow");
    const linkInput = $("collab-link");
    const avatars = $("collab-avatars");
    const hint = $("collab-hint");

    bar.classList.toggle("in-session", active);
    bar.classList.toggle("is-host", COOP.role === "host");
    if (label) label.textContent = active ? "Live Session" : "Live Session";
    if (countEl) {
      countEl.hidden = !active;
      countEl.textContent = String(count);
    }
    if (stateEl) {
      if (COOP.role === "host") stateEl.textContent = remoteCount ? `Hosting · ${count} connected` : "Hosting · waiting for others";
      else if (COOP.role === "guest") stateEl.textContent = "Joined · synced with host";
      else if (COOP.role === "connecting") stateEl.textContent = "Connecting…";
      else if (COOP.role === "error") stateEl.textContent = "Session unavailable";
      else stateEl.textContent = "Not in a session";
    }

    if (avatars) {
      const chips = [];
      if (active) {
        chips.push(`<span class="collab-avatar me" style="--c:${COOP.color}" title="${escapeHtml(COOP.name)} (you)">${escapeHtml((COOP.name || "Y").charAt(0).toUpperCase())}</span>`);
        COOP.peers.forEach((peer) => {
          chips.push(`<span class="collab-avatar" style="--c:${peer.color}" title="${escapeHtml(peer.name)}">${escapeHtml((peer.name || "?").charAt(0).toUpperCase())}</span>`);
        });
      }
      avatars.innerHTML = chips.join("") || `<span class="collab-empty">No one else here yet</span>`;
    }

    /* "error" must offer a way out: show Start again (and, for an invite
       link, retry the same room) instead of a dead panel. */
    if (startBtn) {
      startBtn.classList.toggle("hidden", active || COOP.role === "connecting");
      startBtn.textContent = COOP.role === "error" && COOP.room ? "Retry Join" : "Start Live Session";
    }
    if (stopBtn) stopBtn.classList.toggle("hidden", !active);
    if (copyBtn) copyBtn.disabled = !active;
    if (linkRow) linkRow.hidden = !active;
    if (linkInput && active) linkInput.value = coopInviteLink();
    if (hint) {
      hint.textContent = !coopAvailable()
        ? "Co-op needs PeerJS. Check that peerjs.min.js is present or you are online, then try again."
        : active
          ? COOP.role === "host"
            ? remoteCount
              ? "Everyone sees your windows, cursors and edits live."
              : "Invite link ready — send it to a friend to join."
            : "You are seeing the host's desktop live."
          : COOP.role === "error"
            ? "The session could not be reached. Check the invite link, or start a new session."
            : COOP.role === "connecting"
              ? "Reaching the session…"
              : "Everyone who opens the invite link joins a direct peer-to-peer desktop — no server required.";
    }
  }

  function wireCoopPill() {
    const bar = $("collab-bar");
    const toggle = $("collab-toggle");
    if (!bar || !toggle) return;

    const nameInput = $("collab-name");
    if (nameInput && !nameInput.value) nameInput.value = COOP.name;

    const openPanel = (open) => {
      bar.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", String(open));
    };

    toggle.addEventListener("click", () => openPanel(!bar.classList.contains("open")));
    $("collab-close").addEventListener("click", () => openPanel(false));

    if (nameInput) {
      nameInput.addEventListener("change", () => {
        const name = nameInput.value.trim() || "Guest";
        COOP.name = name.slice(0, 32);
        localStorage.setItem("win12web.displayName", COOP.name);
        if (COOP.role === "host") coopBroadcastAll({ t: "presence", id: coopId(), name: COOP.name, color: COOP.color });
        else if (COOP.role === "guest") coopSend({ t: "hello", name: COOP.name, color: COOP.color });
        renderCoopPill();
      });
    }

    $("collab-start").addEventListener("click", async () => {
      playUISound("launch");
      /* After a failed invite link, Start means "try that room again". */
      const retryRoom = COOP.role === "error" && COOP.room;
      try {
        if (retryRoom) await coopJoinGuest(retryRoom);
        else await coopHost();
      } catch (error) {
        /* coopHost/coopJoinGuest already set the error state and toast. */
      }
      openPanel(true);
    });

    $("collab-copy").addEventListener("click", async () => {
      if (!COOP.room) return;
      const link = coopInviteLink();
      const button = $("collab-copy");
      try {
        await navigator.clipboard.writeText(link);
        button.textContent = "Copied!";
      } catch (error) {
        window.prompt("Copy this invite link:", link);
        button.textContent = "Copied!";
      }
      setTimeout(() => (button.textContent = "Copy Invite Link"), 1600);
    });

    $("collab-stop").addEventListener("click", () => {
      coopLeave();
      openPanel(false);
    });

    window.addEventListener("shellcollabchange", renderCoopPill);
    renderCoopPill();
  }

  function toastCoop(title, body) {
    shellToast({ title, body, icon: "👥" });
  }

  /* ------------------------------------------------------------
     Local change capture — the single place that publishes actions
     ------------------------------------------------------------ */
  function initCoopSync() {
    /* Remote cursors. */
    document.addEventListener("pointermove", onCoopPointerMove, { passive: true });
    document.addEventListener("pointerleave", () => {
      if (COOP.role !== "idle") coopSend({ t: "cursor-hide", id: coopId() });
    }, { passive: true });

    /* Open windows: wrap launchApp once so every open path publishes. */
    const baseLaunch = window.shellLaunchApp || launchApp;
    const coopLaunch = (id) => {
      baseLaunch(id);
      if (isRemoteUpdate() || COOP.role === "idle") return;
      const win = document.querySelector(`.window[data-app="${CSS.escape(id)}"]`);
      if (win) publishWindow(id, "open");
    };
    window.shellLaunchApp = coopLaunch;
    window.launchApp = coopLaunch;

    /* Window class changes (minimize/maximize/close) + geometry changes.
       While a local drag is running the drag stream owns geometry, so the
       observer must not also emit full-window packets for those same writes. */
    const observer = new MutationObserver((mutations) => {
      if (isRemoteUpdate() || COOP.role === "idle" || localDragActive) return;
      const touched = new Set();
      mutations.forEach((mutation) => {
        const target = mutation.target;
        if (!target || !target.classList || !target.classList.contains("window")) return;
        if (!target.dataset.app) return;
        touched.add(target.dataset.app);
      });
      touched.forEach((appId) => publishWindow(appId, "class"));
    });
    observer.observe(windowsLayer, {
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });

    /* Drag/resize: a pointerdown on a titlebar or resize grip begins a drag;
       movement publishes throttled geometry and pointerup sends the terminal
       dragEnd packet that releases the window on every peer. */
    windowsLayer.addEventListener("pointerdown", (event) => {
      if (COOP.role === "idle" || isRemoteUpdate()) return;
      const win = event.target.closest ? event.target.closest(".window") : null;
      if (!win || !win.dataset.app) return;
      const onHandle =
        (event.target.closest && event.target.closest(".win-titlebar, .win-resize"));
      if (!onHandle) return;
      beginLocalDrag(win);
    }, true);

    windowsLayer.addEventListener("pointermove", (event) => {
      if (COOP.role === "idle" || isRemoteUpdate()) return;
      if (!localDragActive) return;
      const win = event.target.closest ? event.target.closest(".window") : null;
      if (win && win.dataset.app) publishDrag(win);
    }, { passive: true });

    /* pointerup / pointercancel always ends the drag, even outside the layer. */
    window.addEventListener("pointerup", endLocalDrag, { passive: true });
    window.addEventListener("pointercancel", endLocalDrag, { passive: true });
    window.addEventListener("blur", endLocalDrag, { passive: true });

    /* The titlebar handlers call preventDefault on mousedown; a text-selection
       drag can still swallow the pointerup, so also close on mouseup/leave. */
    window.addEventListener("mouseup", endLocalDrag, { passive: true });

    /* Focus changes propagate as an explicit, cheap message. */
    windowsLayer.addEventListener("mousedown", (event) => {
      if (COOP.role === "idle") return;
      const win = event.target.closest ? event.target.closest(".window") : null;
      if (win && win.dataset.app) coopSend({ t: "focus", app: win.dataset.app });
    }, true);

    /* Notepad typing. */
    document.addEventListener("input", (event) => {
      if (isRemoteUpdate() || COOP.role === "idle") return;
      const area = event.target;
      if (!area || !area.classList || !area.classList.contains("app-notepad")) return;
      const win = area.closest(".window");
      const nameInput = win && win.querySelector("#np-name");
      publishDoc(nameInput ? nameInput.value.trim() : "Untitled.txt", area.value);
    });

    /* Theme + wallpaper. */
    window.addEventListener("shellthemechange", () => {
      if (COOP.role === "idle" || isRemoteUpdate()) return;
      coopSend({ t: "theme", theme: document.documentElement.getAttribute("data-theme") || "dark" });
    });
    window.addEventListener("shellwallpaperchange", () => {
      if (COOP.role === "idle" || isRemoteUpdate()) return;
      const wall = window.shellGetWallpaper && window.shellGetWallpaper();
      if (wall) coopSend({ t: "wallpaper", wallpaper: wall });
    });

    /* Per-app live hooks, attached after initAppBody has built the DOM. */
    windowsLayer.addEventListener("coop:appready", (event) => {
      attachCoopAppHooks(event.detail && event.detail.win, event.detail && event.detail.id);
    });
  }

  /* Called from each app's init via a dispatched event; falls back to
     polling once if an app does not dispatch. */
  function attachCoopAppHooks(win, id) {
    if (!win) return;

    if (id === "chrome" && !win._coopWired) {
      win._coopWired = true;
      const url = win.querySelector("#chrome-url");
      if (url) {
        url.addEventListener("change", () => {
          if (!url.value.trim()) return;
          publishNavigation(win, { input: url.value.trim() });
        });
      }
      win.querySelectorAll("#chrome-search, #chrome-search-btn, #chrome-lucky-btn").forEach((node) => {
        node.addEventListener("click", () => {
          const field = win.querySelector("#chrome-search");
          if (field && field.value.trim()) publishNavigation(win, { search: field.value.trim() });
        });
      });
      /* Expose a remote-navigation entry point for the sync layer. */
      win._coopNavigate = (view) => {
        const field = win.querySelector("#chrome-search");
        if (view.input) {
          if (url) url.value = view.input;
          const submit = win.querySelector("#chrome-url");
          submit && submit.dispatchEvent(new Event("change", { bubbles: true }));
        } else if (view.search && field) {
          field.value = view.search;
          const button = win.querySelector("#chrome-search-btn");
          if (button) button.click();
        }
      };
    }

    if (id === "paint" && !win._coopWired) {
      win._coopWired = true;
      const canvas = win.querySelector(".paint-canvas");
      if (!canvas || !canvas.getContext) return;
      const ctx = canvas.getContext("2d");
      let drawing = false;
      let last = null;

      const point = (event) => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: Math.round(((event.clientX - rect.left) / rect.width) * canvas.width),
          y: Math.round(((event.clientY - rect.top) / rect.height) * canvas.height),
        };
      };

      canvas.addEventListener("pointerdown", (event) => {
        drawing = true;
        last = point(event);
        coopSend({ t: "paint", stroke: "down", x: last.x, y: last.y, color: canvas.dataset.strokeColor || "#000", size: Number(canvas.dataset.strokeSize) || 4 });
      });
      canvas.addEventListener("pointermove", (event) => {
        if (!drawing || COOP.role === "idle") return;
        const p = point(event);
        coopSend({ t: "paint", stroke: "line", x1: last.x, y1: last.y, x2: p.x, y2: p.y, color: canvas.dataset.strokeColor || "#000", size: Number(canvas.dataset.strokeSize) || 4 });
        last = p;
      });
      window.addEventListener("pointerup", () => { drawing = false; });

      win._coopStroke = (data) => {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = data.color || "#000";
        ctx.fillStyle = data.color || "#000";
        ctx.lineWidth = data.size || 4;
        if (data.stroke === "down") {
          ctx.beginPath();
          ctx.arc(data.x, data.y, (data.size || 4) / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(data.x1, data.y1);
          ctx.lineTo(data.x2, data.y2);
          ctx.stroke();
        }
        ctx.restore();
      };
      win._coopClear = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      };
    }
  }

  window.shellCoop = {
    host: coopHost,
    join: coopJoinGuest,
    leave: coopLeave,
    state: () => ({
      role: COOP.role,
      room: COOP.room,
      name: COOP.name,
      color: COOP.color,
      peers: [...COOP.peers.values()],
      connected: COOP.conns.size + (COOP.hostConn && COOP.hostConn.open ? 1 : 0),
    }),
    inviteLink: coopInviteLink,
    setName: (name) => {
      COOP.name = String(name || "Guest").slice(0, 32);
      localStorage.setItem("win12web.displayName", COOP.name);
    },
  };

  /* Keep the old API surface alive so existing callers (terminal, OOBE)
     keep working — they now drive the PeerJS transport. */
  window.shellCollab = {
    join: (roomId) => coopJoinGuest(roomId),
    leave: () => coopLeave(),
    state: () => window.shellCoop.state(),
    publishDoc: (name, text) => publishDoc(name, text),
    publishWindow: (appId) => publishWindow(appId),
    setName: (name) => window.shellCoop.setName(name),
  };

  wireCoopPill();
  initCoopSync();

  /* Invite link: join automatically once the shell is actually up. The room
     id may arrive as ?room=<id> (current links) or ?collab=<id> (older
     links); both are accepted and the shell URL is canonicalised to `room`. */
  function joinInviteRoom() {
    if (!COOP.room || !coopAvailable()) return;
    coopJoinGuest(COOP.room).catch(() => {});
  }

  if (COOP.room) {
    if (document.readyState === "complete") {
      joinInviteRoom();
    } else {
      window.addEventListener("load", joinInviteRoom, { once: true });
    }
  }


  /* ============================================================
     HARDWARE BOOT — battery tray + Bluetooth tray button
     ============================================================ */
  initBattery();
  if (hwState.batterySupported === false) {
    /* Paint the unsupported state immediately; no permission prompt. */
    paintTrayBattery(batteryInfo());
  }
  const trayBtBtn = $("tray-bluetooth");
  if (trayBtBtn) {
    trayBtBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      launchApp("devicemanager");
      const dmWin = document.querySelector('.window[data-app="devicemanager"]');
      const tab = dmWin && dmWin.querySelector('[data-devmgr-tab="bluetooth"]');
      if (tab) tab.click();
    });
  }
  const trayBatteryBtn = $("tray-battery");
  if (trayBatteryBtn) {
    trayBatteryBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      launchApp("devicemanager");
    });
  }
  onBatteryChange((info) => {
    /* Low-battery toast, at most once per crossing. */
    const key = "win12web.lowBatteryWarned";
    if (info.supported && !info.charging && info.level <= 15 && !sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      shellToast({ title: "Battery low", body: `Only ${info.level}% remaining — connect a charger.`, icon: "🔋" });
    }
    if (info.charging || info.level > 25) {
      try {
        sessionStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    }
    refreshBatteryFooter();
  });
  emitBluetooth();
})();
