const http = require("http");
const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");

const PORT = 3458;
const PUBLIC_DIR = path.join(__dirname, "public");
const FONTS_DIR = path.join(__dirname, "fonts");
fs.mkdirSync(FONTS_DIR, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon"
};

function listFonts() {
  if (!fs.existsSync(FONTS_DIR)) return [];
  return fs.readdirSync(FONTS_DIR)
    .filter(f => /\.(ttf|otf|woff2?)$/i.test(f))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
    .map(f => ({
      file: f,
      family: path.basename(f, path.extname(f)).replace(/[_-]+/g, " "),
      url: `/fonts/${encodeURIComponent(f)}`
    }));
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const pathname = urlObj.pathname;

  if (pathname === "/api/ping" && req.method === "GET") {
    return sendJson(res, 200, { ok: true, app: "Yora Paint", version: "1.10" });
  }

  if (pathname === "/api/shutdown" && req.method === "POST") {
    sendJson(res, 200, { ok: true });
    setTimeout(() => {
      try { server.close(() => process.exit(0)); } catch (_) { process.exit(0); }
      setTimeout(() => process.exit(0), 600);
    }, 150);
    return;
  }

  if (pathname === "/api/fonts" && req.method === "GET") {
    return sendJson(res, 200, { fonts: listFonts(), dir: FONTS_DIR });
  }

  if (pathname === "/api/open-fonts" && req.method === "POST") {
    if (process.platform === "win32") {
      exec(`explorer "${FONTS_DIR}"`);
    } else if (process.platform === "darwin") {
      exec(`open "${FONTS_DIR}"`);
    } else {
      exec(`xdg-open "${FONTS_DIR}"`);
    }
    return sendJson(res, 200, { ok: true });
  }

  if (pathname.startsWith("/fonts/")) {
    const safe = path.basename(decodeURIComponent(pathname.slice("/fonts/".length)));
    const fp = path.join(FONTS_DIR, safe);
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      const ext = path.extname(fp).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "public, max-age=86400" });
      return fs.createReadStream(fp).pipe(res);
    }
    res.writeHead(404);
    return res.end("Not found");
  }

  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const safe = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
  const fp = path.join(PUBLIC_DIR, safe);
  if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
    const ext = path.extname(fp).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": "no-store, no-cache, must-revalidate"
    });
    return fs.createReadStream(fp).pipe(res);
  }

  res.writeHead(404);
  res.end("Not found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n  Yora Paint v1.10 aktif di: http://localhost:${PORT}`);
  console.log(`  Folder Custom Fonts : ${FONTS_DIR}\n`);
});
