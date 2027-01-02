/* Yora Paint AI Worker — ISNet-anime cut-out (lazy-load, offline) */
"use strict";

const MODEL_URL = "/models/isnetis.onnx";
const ORT_BASE = "/vendor/onnxruntime-web/";
const INPUT_SIZE = 1024;

let ortLoaded = false;
let session = null;
let sessionProvider = null;
let sessionPromise = null;

function postStatus(id, message) {
  self.postMessage({ type: "status", id, message });
}

function loadOrt() {
  if (ortLoaded) return;
  try {
    importScripts(`${ORT_BASE}ort.webgpu.min.js`);
  } catch (_) {
    importScripts(`${ORT_BASE}ort.wasm.min.js`);
  }
  if (!self.ort) {
    throw new Error("ONNX Runtime Web tidak ditemukan di public/vendor/onnxruntime-web/.");
  }
  self.ort.env.wasm.wasmPaths = ORT_BASE;
  if (!self.crossOriginIsolated) {
    // Server lokal tanpa COOP/COEP tidak menyediakan SharedArrayBuffer.
    self.ort.env.wasm.numThreads = 1;
  }
  ortLoaded = true;
}

async function createSession(provider) {
  loadOrt();
  const options = {
    executionProviders: [provider],
    graphOptimizationLevel: "all"
  };
  return self.ort.InferenceSession.create(MODEL_URL, options);
}

async function ensureSession(id) {
  if (session) return session;
  if (sessionPromise) return sessionPromise;

  sessionPromise = (async () => {
    postStatus(id, "Memuat model ISNet...");
    if (self.navigator?.gpu) {
      try {
        const adapter = await self.navigator.gpu.requestAdapter();
        if (adapter) {
          session = await createSession("webgpu");
          sessionProvider = "webgpu";
          return session;
        }
      } catch (err) {
        console.warn("WebGPU tidak bisa dipakai untuk ISNet, fallback ke WASM:", err);
        session = null;
        sessionProvider = null;
      }
    }

    session = await createSession("wasm");
    sessionProvider = "wasm";
    return session;
  })();

  try {
    return await sessionPromise;
  } finally {
    sessionPromise = null;
  }
}

async function runInference(id, tensor) {
  let activeSession = await ensureSession(id);
  const inputName = activeSession.inputNames?.[0] || "img";
  const feeds = { [inputName]: tensor };

  try {
    return await activeSession.run(feeds);
  } catch (err) {
    if (sessionProvider !== "webgpu") throw err;
    console.warn("Inferensi WebGPU gagal, mencoba ulang dengan WASM:", err);
    postStatus(id, "WebGPU gagal, beralih ke WASM...");
    session = null;
    sessionProvider = null;
    activeSession = await createSession("wasm");
    session = activeSession;
    sessionProvider = "wasm";
    const retryInputName = activeSession.inputNames?.[0] || "img";
    return activeSession.run({ [retryInputName]: tensor });
  }
}

function resizeMaskBilinear(mask, crop, targetWidth, targetHeight) {
  const alpha = new Uint8ClampedArray(targetWidth * targetHeight);
  const scaleX = crop.width / targetWidth;
  const scaleY = crop.height / targetHeight;

  for (let y = 0; y < targetHeight; y++) {
    const srcY = crop.y + (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(INPUT_SIZE - 1, Math.floor(srcY)));
    const y1 = Math.min(INPUT_SIZE - 1, y0 + 1);
    const fy = Math.max(0, Math.min(1, srcY - y0));

    for (let x = 0; x < targetWidth; x++) {
      const srcX = crop.x + (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(INPUT_SIZE - 1, Math.floor(srcX)));
      const x1 = Math.min(INPUT_SIZE - 1, x0 + 1);
      const fx = Math.max(0, Math.min(1, srcX - x0));

      const top = mask[y0 * INPUT_SIZE + x0] * (1 - fx) + mask[y0 * INPUT_SIZE + x1] * fx;
      const bottom = mask[y1 * INPUT_SIZE + x0] * (1 - fx) + mask[y1 * INPUT_SIZE + x1] * fx;
      const value = top * (1 - fy) + bottom * fy;
      alpha[y * targetWidth + x] = Math.max(0, Math.min(1, value)) * 255;
    }
  }
  return alpha;
}

async function processCutout(message) {
  const { id, width, height, letterbox, pixels } = message;
  if (!width || !height || !letterbox || !pixels) {
    throw new Error("Data gambar untuk Cut-Out AI tidak lengkap.");
  }

  const rgba = new Uint8ClampedArray(pixels);
  if (rgba.length !== INPUT_SIZE * INPUT_SIZE * 4) {
    throw new Error("Ukuran input Cut-Out AI tidak valid.");
  }

  await ensureSession(id);
  postStatus(id, "Memproses cut-out...");

  // SkyTNT inference.py: RGB / 255, letterbox zero-padding, tanpa mean/std.
  const plane = INPUT_SIZE * INPUT_SIZE;
  const input = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    input[i] = rgba[p] / 255;
    input[plane + i] = rgba[p + 1] / 255;
    input[plane * 2 + i] = rgba[p + 2] / 255;
  }

  const tensor = new self.ort.Tensor("float32", input, [1, 3, INPUT_SIZE, INPUT_SIZE]);
  const outputs = await runInference(id, tensor);
  const outputName = session.outputNames?.[0] || Object.keys(outputs)[0];
  const output = outputs[outputName];
  if (!output?.data || output.data.length < plane) {
    throw new Error("Output mask ISNet tidak valid.");
  }

  // Model SkyTNT sudah mengeluarkan sigmoid mask [0, 1].
  const alpha = resizeMaskBilinear(output.data, letterbox, width, height);
  self.postMessage(
    { type: "result", id, width, height, alpha: alpha.buffer, provider: sessionProvider },
    [alpha.buffer]
  );
}

self.onmessage = async event => {
  const message = event.data || {};
  if (message.type !== "cutout") return;
  try {
    await processCutout(message);
  } catch (err) {
    console.error("Cut-Out AI gagal:", err);
    self.postMessage({
      type: "error",
      id: message.id,
      message: err?.message || "Cut-Out AI gagal diproses."
    });
  }
};
