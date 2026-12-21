/* ============================================================
   Windows 12 Web — local disk server
   ------------------------------------------------------------
   Zero-dependency Node server (built-in http / fs / path only) that
     1) serves the static site, and
     2) exposes /api/fs/* endpoints which read and write REAL files
        inside ./OsStorage.

   Start it with:  node server.js
   Then open:      http://127.0.0.1:8123

   Static hosting (windows12os.pages.dev) has no /api, so the shell
   silently falls back to its IndexedDB mirror of the same tree.
   ============================================================ */
const http = require("http");
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");

const ROOT = __dirname;
const STORE_DIR = path.join(ROOT, "OsStorage");
const STORE_DIRS = ["Desktop", "Documents", "Downloads", "Pictures", "Music"];
const PORT = Number(process.env.PORT) || 8123;
const MAX_BODY = 64 * 1024 * 1024; /* 64 MB per uploaded file */

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".ini": "text/plain; charset=utf-8",
  ".m3u": "audio/x-mpegurl",
  ".url": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
  ".zip": "application/zip",
};
const mimeFor = (file) => TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";

/* ---------- helpers ---------- */

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

/* Resolve an untrusted relative path against OsStorage and make sure the
   result can never escape it ("../../etc/passwd", absolute paths, NULs). */
function safeStorePath(relPath) {
  const rel = String(relPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (rel.split("/").some((seg) => seg === ".." || seg.includes("\0"))) return null;
  const full = path.resolve(STORE_DIR, rel);
  const rootWithSep = STORE_DIR.endsWith(path.sep) ? STORE_DIR : STORE_DIR + path.sep;
  if (full !== STORE_DIR && !full.startsWith(rootWithSep)) return null;
  return full;
}

function storeRelative(full) {
  return path.relative(STORE_DIR, full).split(path.sep).join("/");
}

/* Simple in-memory write queue so two concurrent saves to the same file
   cannot interleave and corrupt it. */
const writeQueues = new Map();
function serialize(key, job) {
  const prev = writeQueues.get(key) || Promise.resolve();
  const next = prev.then(job, job);
  writeQueues.set(key, next.catch(() => {}));
  return next;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/* Store the raw request body atomically: write a temp sibling, then rename
   over the destination so a reader never sees a half-written file. */
async function writeAtomic(full, buffer) {
  await fsp.mkdir(path.dirname(full), { recursive: true });
  const temp = `${full}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(temp, buffer);
  await fsp.rename(temp, full);
}

/* ---------- the disk tree ---------- */

async function listDir(full) {
  const dirents = await fsp.readdir(full, { withFileTypes: true });
  const children = [];
  for (const dirent of dirents) {
    if (dirent.name.startsWith(".") || /\.tmp$/i.test(dirent.name)) continue;
    const childFull = path.join(full, dirent.name);
    if (dirent.isDirectory()) {
      children.push({ name: dirent.name, kind: "folder", children: await listDir(childFull) });
    } else if (dirent.isFile()) {
      const stat = await fsp.stat(childFull);
      children.push({
        name: dirent.name,
        kind: "file",
        type: path.extname(dirent.name).slice(1).toLowerCase(),
        size: stat.size,
        modified: stat.mtime.toISOString(),
      });
    }
  }
  children.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.kind === "folder" ? -1 : 1,
  );
  return children;
}

async function readTree() {
  for (const dir of STORE_DIRS) await fsp.mkdir(path.join(STORE_DIR, dir), { recursive: true });
  return { name: "OsStorage", kind: "folder", children: await listDir(STORE_DIR) };
}

/* ---------- /api/fs endpoints ---------- */

async function handleApi(req, res, url) {
  const route = url.pathname.replace(/^\/api\/fs\/?/, "").replace(/\/+$/, "");
  const q = url.searchParams;
  const relPath = q.get("path") || "";

  /* GET /api/fs/health — lets the shell detect "server mode". */
  if (route === "health" && req.method === "GET") {
    sendJson(res, 200, { ok: true, mode: "disk", root: "OsStorage", folders: STORE_DIRS });
    return;
  }

  /* GET /api/fs/tree — the whole OsStorage tree. */
  if (route === "tree" && req.method === "GET") {
    sendJson(res, 200, { ok: true, tree: await readTree() });
    return;
  }

  const full = safeStorePath(relPath);
  if (!full) {
    sendJson(res, 400, { ok: false, error: "Invalid path" });
    return;
  }

  /* GET /api/fs/read?path=Documents/notes.txt — raw bytes. */
  if (route === "read" && req.method === "GET") {
    try {
      const data = await fsp.readFile(full);
      res.writeHead(200, {
        "Content-Type": mimeFor(full),
        "Content-Length": data.length,
        "Cache-Control": "no-store",
      });
      res.end(data);
    } catch {
      sendJson(res, 404, { ok: false, error: "Not found" });
    }
    return;
  }

  /* GET /api/fs/stat?path=Documents/notes.txt */
  if (route === "stat" && req.method === "GET") {
    try {
      const stat = await fsp.stat(full);
      sendJson(res, 200, {
        ok: true,
        name: path.basename(full),
        kind: stat.isDirectory() ? "folder" : "file",
        size: stat.size,
        modified: stat.mtime.toISOString(),
      });
    } catch {
      sendJson(res, 404, { ok: false, error: "Not found" });
    }
    return;
  }

  /* PUT /api/fs/write?path=Documents/notes.txt — raw body becomes the file. */
  if (route === "write" && (req.method === "PUT" || req.method === "POST")) {
    if (!relPath) {
      sendJson(res, 400, { ok: false, error: "Missing path" });
      return;
    }
    const body = await readBody(req);
    await serialize(full, () => writeAtomic(full, body));
    const stat = await fsp.stat(full);
    sendJson(res, 200, { ok: true, path: storeRelative(full), size: stat.size });
    return;
  }

  /* POST /api/fs/mkdir?path=Documents/Projects */
  if (route === "mkdir" && req.method === "POST") {
    try {
      await fsp.mkdir(full, { recursive: false });
      sendJson(res, 200, { ok: true, path: storeRelative(full) });
    } catch (error) {
      sendJson(res, error.code === "EEXIST" ? 409 : 500, { ok: false, error: error.code || "mkdir failed" });
    }
    return;
  }

  /* POST /api/fs/rename?path=Documents/a.txt&to=b.txt */
  if (route === "rename" && req.method === "POST") {
    const relTo = q.get("to") || "";
    if (!relTo || /[\\/]/.test(relTo) || relTo === "." || relTo === "..") {
      sendJson(res, 400, { ok: false, error: "Invalid name" });
      return;
    }
    try {
      const target = path.join(path.dirname(full), path.basename(relTo));
      await fsp.rename(full, target);
      sendJson(res, 200, { ok: true, path: storeRelative(target) });
    } catch {
      sendJson(res, 404, { ok: false, error: "Not found" });
    }
    return;
  }

  /* DELETE /api/fs/delete?path=Downloads/readme.md */
  if (route === "delete" && req.method === "DELETE") {
    if (!relPath) {
      sendJson(res, 400, { ok: false, error: "Refusing to delete the store root" });
      return;
    }
    try {
      await fsp.rm(full, { recursive: true, force: false });
      sendJson(res, 200, { ok: true });
    } catch {
      sendJson(res, 404, { ok: false, error: "Not found" });
    }
    return;
  }

  /* POST /api/fs/sync — push the browser's IndexedDB mirror down to disk.
     Body: { files: [{ path, data }], tree?: { Desktop: [...], ... } }
     Only file PATHS are removed/created; bytes follow as data entries. */
  if (route === "sync" && req.method === "POST") {
    const body = await readBody(req);
    let payload;
    try {
      payload = JSON.parse(body.toString("utf8") || "{}");
    } catch {
      sendJson(res, 400, { ok: false, error: "Invalid JSON" });
      return;
    }
    const wanted = new Set(
      (Array.isArray(payload.files) ? payload.files : [])
        .map((entry) => (entry && entry.path ? String(entry.path).replace(/\\/g, "/").replace(/^\/+/, "") : ""))
        .filter((rel) => rel && !rel.split("/").some((seg) => seg === ".." || seg === ".")),
    );
    /* Only prune INSIDE the managed folders so stray files are never lost. */
    for (const dir of STORE_DIRS) {
      const dirFull = path.join(STORE_DIR, dir);
      let dirents = [];
      try {
        dirents = await fsp.readdir(dirFull, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const dirent of dirents) {
        if (!dirent.isFile() || dirent.name.startsWith(".")) continue;
        const rel = `${dir}/${dirent.name}`;
        if (!wanted.has(rel)) await fsp.rm(path.join(dirFull, dirent.name), { force: true }).catch(() => {});
      }
    }
    for (const entry of Array.isArray(payload.files) ? payload.files : []) {
      if (!entry || !entry.path) continue;
      const target = safeStorePath(entry.path);
      if (!target) continue;
      const data = String(entry.data || "");
      const buffer = /^data:[^,]*;base64,/i.test(data)
        ? Buffer.from(data.replace(/^data:[^,]*;base64,/i, ""), "base64")
        : Buffer.from(data, "utf8");
      await serialize(target, () => writeAtomic(target, buffer));
    }
    sendJson(res, 200, { ok: true, synced: wanted.size });
    return;
  }

  sendJson(res, 404, { ok: false, error: "Unknown endpoint" });
}

/* ---------- static site ---------- */

function serveStatic(req, res, url) {
  const urlPath = decodeURIComponent(url.pathname || "/");
  const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const file = path.join(ROOT, rel);

  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("Forbidden");
    return;
  }
  /* OsStorage is browser-facing (uploads/downloads) but not meant to be
     browsed as a directory index. */
  if (rel.split("/")[0] === "OsStorage" && rel.endsWith("/")) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found: " + rel);
    return;
  }

  fs.readFile(file, (error, data) => {
    if (error) {
      console.log("404", urlPath, "from", req.headers.referer || "-");
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found: " + rel);
      return;
    }
    /* Never cache during development, so an edited app.js shows up on reload. */
    res.writeHead(200, {
      "Content-Type": mimeFor(file),
      "Cache-Control": "no-store",
    });
    res.end(data);
  });
}

/* ---------- router ---------- */

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);

  if (url.pathname === "/api/fs" || url.pathname.startsWith("/api/fs/")) {
    handleApi(req, res, url).catch((error) => {
      console.error("API error:", error);
      if (!res.headersSent) sendJson(res, error.status || 500, { ok: false, error: error.message || "Server error" });
      else res.end();
    });
    return;
  }
  serveStatic(req, res, url);
});

(async () => {
  await fsp.mkdir(STORE_DIR, { recursive: true });
  for (const dir of STORE_DIRS) await fsp.mkdir(path.join(STORE_DIR, dir), { recursive: true });
  server.listen(PORT, () => {
    console.log(`Windows 12 Web running at http://127.0.0.1:${PORT}`);
    console.log(`Real disk storage: ${STORE_DIR}`);
    console.log(`Storage API:       http://127.0.0.1:${PORT}/api/fs/health`);
  });
})();

module.exports = { server, STORE_DIR, STORE_DIRS };
