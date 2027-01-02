const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const PORT = 3458;
const PUBLIC_DIR = path.resolve(__dirname, "public");
const FONTS_DIR = path.resolve(__dirname, "fonts");
const MODELS_DIR = path.resolve(__dirname, "models");
fs.mkdirSync(FONTS_DIR, { recursive: true });

const ALLOWED_HOSTS = new Set([
  `127.0.0.1:${PORT}`,
  `localhost:${PORT}`,
  `[::1]:${PORT}`
]);
const ALLOWED_ORIGINS = new Set([
  `http://127.0.0.1:${PORT}`,
  `http://localhost:${PORT}`,
  `http://[::1]:${PORT}`
]);
const MODEL_EXTENSIONS = new Set([".onnx", ".json"]);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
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
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(data));
}

function sendText(res, status, text) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(text);
}

function isAllowedMutationRequest(req) {
  const host = String(req.headers.host || "").toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) return false;

  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(String(origin).toLowerCase())) return false;

  const fetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
  if (fetchSite === "cross-site") return false;

  return true;
}

function resolveInside(rootDir, relativePath) {
  const resolved = path.resolve(rootDir, relativePath);
  if (resolved !== rootDir && !resolved.startsWith(rootDir + path.sep)) return null;
  return resolved;
}

function serveFile(req, res, filePath, cacheControl) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (_) {
    return sendText(res, 404, "Not found");
  }
  if (!stat.isFile()) return sendText(res, 404, "Not found");

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff"
  });
  if (req.method === "HEAD") return res.end();
  return fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");

  let pathname;
  try {
    const urlObj = new URL(req.url, `http://127.0.0.1:${PORT}`);
    pathname = decodeURIComponent(urlObj.pathname);
  } catch (_) {
    return sendText(res, 400, "Bad request");
  }

  if (req.method === "POST" && pathname.startsWith("/api/") && !isAllowedMutationRequest(req)) {
    return sendJson(res, 403, { ok: false, error: "Forbidden" });
  }

  if (pathname === "/api/ping" && req.method === "GET") {
    return sendJson(res, 200, { ok: true, app: "Yora Paint", version: "1.12" });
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
    const opener = process.platform === "win32"
      ? "explorer"
      : process.platform === "darwin" ? "open" : "xdg-open";
    execFile(opener, [FONTS_DIR], () => {});
    return sendJson(res, 200, { ok: true });
  }

  if (pathname.startsWith("/api/")) {
    return sendJson(res, 404, { ok: false, error: "Not found" });
  }

  if (pathname.startsWith("/fonts/") && (req.method === "GET" || req.method === "HEAD")) {
    const safe = path.basename(pathname.slice("/fonts/".length));
    const fp = resolveInside(FONTS_DIR, safe);
    if (!fp) return sendText(res, 404, "Not found");
    return serveFile(req, res, fp, "public, max-age=86400");
  }

  if (pathname.startsWith("/models/") && (req.method === "GET" || req.method === "HEAD")) {
    const fileName = pathname.slice("/models/".length);
    const ext = path.extname(fileName).toLowerCase();
    if (
      !fileName ||
      fileName !== path.basename(fileName) ||
      fileName.startsWith(".") ||
      !MODEL_EXTENSIONS.has(ext)
    ) {
      return sendText(res, 404, "Not found");
    }
    const fp = resolveInside(MODELS_DIR, fileName);
    if (!fp) return sendText(res, 404, "Not found");
    return serveFile(req, res, fp, "private, max-age=86400");
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return sendText(res, 405, "Method not allowed");
  }

  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const fp = resolveInside(PUBLIC_DIR, rel);
  if (!fp || fp === PUBLIC_DIR) return sendText(res, 404, "Not found");
  return serveFile(req, res, fp, "no-store, no-cache, must-revalidate");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n  Yora Paint v1.12 aktif di: http://localhost:${PORT}`);
  console.log(`  Folder Custom Fonts : ${FONTS_DIR}\n`);
});
