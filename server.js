const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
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


const MAX_TOOL_BODY_BYTES = 40 * 1024 * 1024;
const TOOL_TIMEOUT_MS = 90_000;
const OXIPNG_PATH = process.env.YORA_OXIPNG_PATH ||
  path.join(__dirname, "tools", "oxipng", "oxipng.exe");
const REALCUGAN_ROOT = path.join(__dirname, "tools", "realcugan");
const REALCUGAN_PATH = process.env.YORA_REALCUGAN_PATH || null;
const REALCUGAN_MODELS_DIR = process.env.YORA_REALCUGAN_MODELS_DIR || null;
let upscaleJobActive = false;

function findLocalTool(root, wantedName, wantDirectory = false, depth = 0) {
  if (depth > 4 || !fs.existsSync(root)) return null;
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (_) { return null; }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.name === wantedName && (wantDirectory ? entry.isDirectory() : entry.isFile())) return full;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findLocalTool(path.join(root, entry.name), wantedName, wantDirectory, depth + 1);
    if (found) return found;
  }
  return null;
}

function readRequestBody(req, limit = MAX_TOOL_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on("data", chunk => {
      if (settled) return;
      total += chunk.length;
      if (total > limit) {
        settled = true;
        const err = new Error("File terlalu besar (maksimal 40 MB).");
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!settled) resolve(Buffer.concat(chunks));
    });
    req.on("error", err => {
      if (!settled) reject(err);
    });
  });
}

function isPngBuffer(buffer) {
  return buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
}

function runTool(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, {
      timeout: TOOL_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      windowsHide: true
    }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

function sendPng(res, buffer, originalSize) {
  res.writeHead(200, {
    "Content-Type": "image/png",
    "Content-Length": buffer.length,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Original-Size": String(originalSize),
    "X-Result-Size": String(buffer.length)
  });
  res.end(buffer);
}

async function handleOptimizePng(req, res) {
  if (!fs.existsSync(OXIPNG_PATH)) {
    return sendJson(res, 404, {
      ok: false,
      code: "OXIPNG_NOT_FOUND",
      error: "oxipng.exe belum ada di tools/oxipng/."
    });
  }

  let tempDir = null;
  try {
    const input = await readRequestBody(req);
    if (!isPngBuffer(input)) {
      return sendJson(res, 400, { ok: false, error: "Body harus berupa file PNG." });
    }
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "yora-paint-oxipng-"));
    const inputPath = path.join(tempDir, "input.png");
    const outputPath = path.join(tempDir, "output.png");
    fs.writeFileSync(inputPath, input);
    await runTool(OXIPNG_PATH, ["-o", "2", "--strip", "safe", "--out", outputPath, inputPath]);
    const output = fs.readFileSync(outputPath);
    if (!isPngBuffer(output)) throw new Error("Output oxipng bukan PNG valid.");
    return sendPng(res, output, input.length);
  } catch (err) {
    const status = err.status || (err.killed ? 504 : 500);
    return sendJson(res, status, {
      ok: false,
      code: err.killed ? "OXIPNG_TIMEOUT" : "OXIPNG_FAILED",
      error: err.killed ? "Optimasi PNG melewati batas 90 detik." : (err.message || "Optimasi PNG gagal.")
    });
  } finally {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function handleUpscaleLayer(req, res) {
  const realcuganPath = REALCUGAN_PATH ||
    findLocalTool(REALCUGAN_ROOT, "realcugan-ncnn-vulkan.exe");
  const modelsDir = REALCUGAN_MODELS_DIR ||
    findLocalTool(REALCUGAN_ROOT, "models-pro", true);
  if (!realcuganPath || !fs.existsSync(realcuganPath)) {
    return sendJson(res, 404, {
      ok: false,
      code: "REALCUGAN_NOT_FOUND",
      error: "realcugan-ncnn-vulkan.exe belum ada di tools/realcugan/."
    });
  }
  if (!modelsDir || !fs.existsSync(modelsDir)) {
    return sendJson(res, 404, {
      ok: false,
      code: "REALCUGAN_MODEL_NOT_FOUND",
      error: "Folder model models-pro belum ada di tools/realcugan/."
    });
  }
  if (upscaleJobActive) {
    return sendJson(res, 409, {
      ok: false,
      code: "REALCUGAN_BUSY",
      error: "Upscale lain masih berjalan. Tunggu sampai selesai dulu."
    });
  }

  upscaleJobActive = true;
  let tempDir = null;
  try {
    const input = await readRequestBody(req);
    if (!isPngBuffer(input)) {
      return sendJson(res, 400, { ok: false, error: "Body harus berupa file PNG." });
    }
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "yora-paint-realcugan-"));
    const inputPath = path.join(tempDir, "input.png");
    const outputPath = path.join(tempDir, "output.png");
    fs.writeFileSync(inputPath, input);
    // RealCUGAN models-pro terbukti normal di RX 570; model
    // realesr-animevideov3-x2 menghasilkan tile hijau/kuning rusak.
    await runTool(realcuganPath, [
      "-i", inputPath,
      "-o", outputPath,
      "-s", "2",
      "-n", "-1",
      "-m", modelsDir,
      "-t", "128",
      "-j", "1:1:1",
      "-f", "png"
    ]);
    const output = fs.readFileSync(outputPath);
    if (!isPngBuffer(output)) throw new Error("Output RealCUGAN bukan PNG valid.");
    return sendPng(res, output, input.length);
  } catch (err) {
    const status = err.status || (err.killed ? 504 : 500);
    return sendJson(res, status, {
      ok: false,
      code: err.killed ? "REALCUGAN_TIMEOUT" : "REALCUGAN_FAILED",
      error: err.killed ? "Upscale melewati batas 90 detik." : (err.message || "Upscale gagal.")
    });
  } finally {
    upscaleJobActive = false;
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  }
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
    return sendJson(res, 200, { ok: true, app: "Yora Paint", version: "1.13" });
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

  if (pathname === "/api/optimize-png" && req.method === "POST") {
    handleOptimizePng(req, res);
    return;
  }

  if (pathname === "/api/upscale-layer" && req.method === "POST") {
    handleUpscaleLayer(req, res);
    return;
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
  console.log(`\n  Yora Paint v1.13 aktif di: http://localhost:${PORT}`);
  console.log(`  Folder Custom Fonts : ${FONTS_DIR}\n`);
});
