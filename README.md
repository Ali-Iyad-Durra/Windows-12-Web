# Windows-12-Web
Windows 12 Web — A full desktop OS simulation inside the browser built with pure HTML, CSS &amp; Vanilla JS. Features Legacy CodeShift BIOS, OsStorage VFS, Gemini AI OS control, Task Manager with BSOD, and P2P collaboration.
<p align="center">
  <img src="assets/banner.jpeg" width="96" alt="Windows 12 Web Logo" />
</p>

<h1 align="center">Windows 12 Web</h1>

<p align="center">
  A modern, lightweight, browser-based desktop operating system simulation built with pure HTML, CSS, and Vanilla JS under CodeShift Studio.
</p>

<p align="center">
  <a href="https://win12os.pages.dev">Live Demo</a> ·
  <a href="#-key-features">Features</a> ·
  <a href="#-getting-started">Getting Started</a> ·
  <a href="#-project-structure">Structure</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/release-v1.0-111827?style=flat-square" alt="Release" />
  <img src="https://img.shields.io/badge/stack-HTML%20%7C%20CSS%20%7C%20JS-1f2937?style=flat-square" alt="Tech Stack" />
  <img src="https://img.shields.io/badge/AI-Gemini%20OS%20Control-0f172a?style=flat-square" alt="AI" />
  <br />
  <img src="https://img.shields.io/badge/storage-OsStorage%20VFS-1e293b?style=flat-square" alt="Storage" />
  <img src="https://img.shields.io/badge/studio-CodeShift%20Studio-0078D4?style=flat-square" alt="Studio" />
  <img src="https://img.shields.io/badge/hosting-Cloudflare%20Pages-F38020?style=flat-square" alt="Hosting" />
</p>

<p align="center">
  <img src="assets/banner.png" width="100%" alt="Windows 12 Web Preview" />
</p>

---

## ✨ Key Features

- 🖥️ **Multi-Window Desktop Manager:** Smooth dragging, resizing, minimizing, maximizing, window snapping, and z-index layering inside a clean, minimalist desktop.
- 🧠 **Gemini AI OS Control:** Chat directly inside the OS and execute real system actions (opening/closing apps, toggling dark/light themes, creating folders/files, and triggering notifications).
- 🔵 **Legacy CodeShift BIOS & Boot Manager:** Classic retro **Aptio Setup Utility** inspired BIOS aesthetic for boot selection, firmware info, and system reset options.
- 📂 **Dual-Mode Storage (`OsStorage`):** Structured like a real Windows user directory (`Desktop`, `Documents`, `Downloads`, `Pictures`, `Music`) with local disk persistence support and seamless `localStorage`/`IndexedDB` fallback for static hosting.
- 💥 **Task Manager & Realistic BSOD:** Monitor simulated system processes and CPU/RAM usage. Ending critical system processes (like `explorer.exe`) triggers a realistic crash sequence and **Blue Screen of Death (BSOD)** with a working restart recovery.
- 🤝 **Collaborate (Live Sessions):** Create or join real-time shared sessions via invite links to interact inside the desktop environment together.
- 🌓 **Dark & Light Themes:** Crisp modern UI with glassmorphic elements and instant theme switching.
- 🎮 **Built-in Apps & Games:** Includes File Explorer, Notepad, Paint, Sticky Notes, Snipping Tool, Command Prompt, VS Code Web, Browser, Settings, Control Panel, Minecraft Web, Minesweeper, Chess, and more.

---

## 🚀 Getting Started

### Option 1: Static / Live Server
Open `index.html` using VS Code **Live Server** or any static web server. The system automatically falls back to browser storage (`localStorage` / `IndexedDB`) for `OsStorage`.

### Option 2: Local Node.js Server (Real Disk Write)
If your copy includes `server.js` for direct disk access to the `./OsStorage` folder:

    git clone https://github.com/Ali-Iyad-Durra/windows-12-web.git
    cd windows-12-web
    node server.js

Then open `http://localhost:3000` (or the port printed in your terminal).

---

## 🛠️ Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript (zero heavy frameworks)
- **Storage:** `OsStorage` structured directory + `localStorage` / `IndexedDB` fallback
- **AI Integration:** Google Gemini API (`gemini-3.8-flash`) with structured action execution
- **Hosting:** Cloudflare Pages

---

## 📁 Project Structure

    windows-12-web/
    ├── index.html          # Main entry point & desktop shell
    ├── style.css           # OS themes, glassmorphism, animations & Legacy BIOS CSS
    ├── app.js              # Window manager, VFS, Gemini actions & Task Manager/BSOD
    ├── assets/             # Logo & preview banner images
    ├── OsStorage/          # Virtual/Local OS user directories
    │   ├── Desktop/
    │   ├── Documents/
    │   ├── Downloads/
    │   ├── Pictures/
    │   └── Music/
    └── README.md

---

## 👨‍💻 Author

Developed by **Ali Iyad Durra** — **CodeShift Studio**

- GitHub: [@Ali-Iyad-Durra](https://github.com/Ali-Iyad-Durra)
- LinkedIn: [ali-durra](https://www.linkedin.com/in/ali-durra)

---

> “When I first started this project, only God and I knew what was written here. A year later, only God knows what's going on in this code.” 😄
