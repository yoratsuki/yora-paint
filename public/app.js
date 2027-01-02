/* Yora Paint v1.13 — Fast Zero-Dependency Local Image & Thumbnail Editor */
(() => {
  const mainCanvas = document.getElementById("mainCanvas");
  const mainCtx = mainCanvas.getContext("2d");
  const overlayCanvas = document.getElementById("overlayCanvas");
  const ovCtx = overlayCanvas.getContext("2d");
  const canvasStack = document.getElementById("canvasStack");
  const stageWrap = document.getElementById("stageWrap");
  const stageScrollH = document.getElementById("stageScrollH");
  const stageScrollHThumb = document.getElementById("stageScrollHThumb");
  const stageScrollV = document.getElementById("stageScrollV");
  const stageScrollVThumb = document.getElementById("stageScrollVThumb");
  const PAN_MARGIN = 120;
  const canvasSizeTag = document.getElementById("canvasSizeTag");
  const zoomVal = document.getElementById("zoomVal");
  const tfTooltip = document.getElementById("transformTooltip");
  const layerListEl = document.getElementById("layerList");
  const toastEl = document.getElementById("toast");
  const inlineTextEditor = document.getElementById("inlineTextEditor");
  const tfBox = document.getElementById("tfBox");
  const APP_VERSION = "1.13";
  let renderRafId = 0;
  function scheduleRender() {
    if (renderRafId) return;
    markProjectDirty();
    renderRafId = requestAnimationFrame(() => { renderRafId = 0; renderAll(); });
  }

  const fgColorInput = document.getElementById("fgColorInput");
  const bgColorInput = document.getElementById("bgColorInput");
  const fgSwatchLabel = document.getElementById("fgSwatchLabel");
  const bgSwatchLabel = document.getElementById("bgSwatchLabel");
  const fgHexInput = document.getElementById("fgHexInput");
  const bgHexInput = document.getElementById("bgHexInput");

  // --- State ---
  let docW = 1280;
  let docH = 720;
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let activeTool = "move"; // move | transform | select | bucket | gradient | eraser | text
  let eraserMode = "eraser"; // eraser | magic
  const eraserFlyout = document.getElementById("eraserFlyout");
  let eraserLongPressTimer = null;
  let eraserLongPressOpened = false;
  let layers = [];
  let selectedId = null;
  let selectedIds = new Set();
  let selection = null; // { x, y, w, h } in document coords
  let nextLayerNum = 1;
  let customFonts = [];
  let undoStack = [];
  let redoStack = [];
  let spaceDown = false;
  let antsOffset = 0;
  let hoverPt = null;
  let gradDrag = null;
  let activeGuides = []; // [{ axis: 'x'|'y', pos: number, kind: 'edge'|'center'|'layer' }]
  let clipboardItem = null; // internal copy/cut buffer
  let clipboardPasteCount = 0;
  let internalCopyPreferred = false;
  let fontVersion = 0;
  let editingTextId = null; // layer ID currently edited in inlineTextEditor

  const DEFAULT_STYLE = () => ({
    strokeOn: false,
    strokeSize: 8,
    strokeColor: "#000000",
    strokeOpacity: 100,
    shadowOn: false,
    shadowColor: "#000000",
    shadowOpacity: 75,
    shadowAngle: 135,
    shadowDist: 10,
    shadowBlur: 16,
    bgOn: false,
    bgColor: "#FFF000",
    bgOpacity: 100,
    bgPadX: 24,
    bgPadY: 10,
    bgRadius: 10
  });

  function uid() {
    return "L" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  let toastTimer = null;
  function showToast(msg, ms = 1400) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
  }

  function hexToRgba(hex, alpha01) {
    const h = (hex || "#000000").replace("#", "");
    const r = parseInt(h.slice(0, 2), 16) || 0;
    const g = parseInt(h.slice(2, 4), 16) || 0;
    const b = parseInt(h.slice(4, 6), 16) || 0;
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha01))})`;
  }

  function hexToRgbArr(hex) {
    const h = (hex || "#000000").replace("#", "");
    return [
      parseInt(h.slice(0, 2), 16) || 0,
      parseInt(h.slice(2, 4), 16) || 0,
      parseInt(h.slice(4, 6), 16) || 0
    ];
  }

  function setSingleSelected(id) {
    selectedId = id;
    selectedIds = id ? new Set([id]) : new Set();
  }

  function getSelectedLayer() {
    return layers.find(l => l.id === selectedId) || null;
  }

  function getSelectedLayers() {
    const list = layers.filter(l => selectedIds.has(l.id));
    if (!list.length && selectedId) {
      const s = layers.find(l => l.id === selectedId);
      if (s) {
        selectedIds.add(s.id);
        return [s];
      }
    }
    return list;
  }

  function getCombinedBounds(list) {
    if (!list.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const l of list) {
      minX = Math.min(minX, l.x);
      minY = Math.min(minY, l.y);
      maxX = Math.max(maxX, l.x + l.w);
      maxY = Math.max(maxY, l.y + l.h);
    }
    return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }

  // --- Left Rail Color Swatches ---
  function getFgColor() { return fgColorInput.value || "#ffffff"; }
  function getBgColor() { return bgColorInput.value || "#0b0d12"; }

  function normalizeHex(raw) {
    let s = (raw || "").trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
      s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    }
    if (/^[0-9a-fA-F]{6}$/.test(s)) return "#" + s.toLowerCase();
    return null;
  }

  function updateColorSwatchesUI() {
    const fg = getFgColor();
    const bg = getBgColor();
    fgSwatchLabel.style.background = fg;
    bgSwatchLabel.style.background = bg;
    if (document.activeElement !== fgHexInput) fgHexInput.value = fg.toUpperCase();
    if (document.activeElement !== bgHexInput) bgHexInput.value = bg.toUpperCase();
  }

  function setFgColor(hex, applyToSelectedText = true) {
    fgColorInput.value = hex;
    updateColorSwatchesUI();

    if (applyToSelectedText) {
      const l = getSelectedLayer();
      if (l && l.type === "text") {
        l.color = hex;
        if (editingTextId === l.id) inlineTextEditor.style.color = hex;
        scheduleRender();
      }
    }
  }

  function swapColors() {
    const tmp = getFgColor();
    fgColorInput.value = getBgColor();
    bgColorInput.value = tmp;
    updateColorSwatchesUI();
    const l = getSelectedLayer();
    if (l && l.type === "text") {
      l.color = getFgColor();
      if (editingTextId === l.id) inlineTextEditor.style.color = l.color;
      renderAll();
    }
  }


  fgHexInput.addEventListener("input", () => {
    const hex = normalizeHex(fgHexInput.value);
    if (hex) setFgColor(hex, true);
  });
  fgHexInput.addEventListener("blur", updateColorSwatchesUI);
  bgHexInput.addEventListener("input", () => {
    const hex = normalizeHex(bgHexInput.value);
    if (hex) { bgColorInput.value = hex; updateColorSwatchesUI(); }
  });
  bgHexInput.addEventListener("blur", updateColorSwatchesUI);
  document.getElementById("swapColorBtn").addEventListener("click", swapColors);
  document.getElementById("resetColorBtn").addEventListener("click", () => {
    bgColorInput.value = "#0b0d12";
    setFgColor("#ffffff", true);
  });
  updateColorSwatchesUI();

  // --- Custom HEX Color Picker (Default selalu HEX, 60 FPS, + Eyedropper) ---
  const hexPickerPopover = document.getElementById("hexPickerPopover");
  const cpSvBox = document.getElementById("cpSvBox");
  const cpSvCursor = document.getElementById("cpSvCursor");
  const cpHueBar = document.getElementById("cpHueBar");
  const cpHueThumb = document.getElementById("cpHueThumb");
  const cpPreviewDot = document.getElementById("cpPreviewDot");
  const cpHexInput = document.getElementById("cpHexInput");
  const cpEyeDropBtn = document.getElementById("cpEyeDropBtn");
  const cpCloseBtn = document.getElementById("cpCloseBtn");
  const cpQuickSwatches = document.getElementById("cpQuickSwatches");

  let cpState = { h: 0, s: 0, v: 1, onChange: null };

  function hsvToHex(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const toHex = n => Math.round((n + m) * 255).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function hexToHsv(hex) {
    const norm = normalizeHex(hex) || "#ffffff";
    const r = parseInt(norm.slice(1, 3), 16) / 255;
    const g = parseInt(norm.slice(3, 5), 16) / 255;
    const b = parseInt(norm.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * (((b - r) / d) + 2);
      else h = 60 * (((r - g) / d) + 4);
    }
    if (h < 0) h += 360;
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
  }

  function renderHexPickerUI(updateInput = true) {
    const hex = hsvToHex(cpState.h, cpState.s, cpState.v);
    cpSvBox.style.background = `hsl(${cpState.h}, 100%, 50%)`;
    cpSvCursor.style.left = `${cpState.s * 100}%`;
    cpSvCursor.style.top = `${(1 - cpState.v) * 100}%`;
    cpHueThumb.style.left = `${(cpState.h / 360) * 100}%`;
    cpPreviewDot.style.background = hex;
    if (updateInput && document.activeElement !== cpHexInput) {
      cpHexInput.value = hex.toUpperCase();
    }
    return hex;
  }

  function openHexPicker(anchorEl, initialHex, onChange) {
    const hsv = hexToHsv(initialHex);
    cpState = { h: hsv.h, s: hsv.s, v: hsv.v, onChange };
    hexPickerPopover.hidden = false;
    renderHexPickerUI(true);

    const r = anchorEl.getBoundingClientRect();
    const pw = 244, ph = 274;
    let left = r.right + 10;
    if (left + pw > window.innerWidth - 10) left = Math.max(10, r.left - pw - 10);
    let top = r.top;
    if (top + ph > window.innerHeight - 10) top = Math.max(10, window.innerHeight - ph - 10);
    hexPickerPopover.style.left = `${left}px`;
    hexPickerPopover.style.top = `${top}px`;
  }

  function closeHexPicker() {
    hexPickerPopover.hidden = true;
  }

  function emitPickerChange(updateInput = true) {
    const hex = renderHexPickerUI(updateInput);
    if (cpState.onChange) cpState.onChange(hex);
  }

  cpSvBox.addEventListener("mousedown", e => {
    e.preventDefault();
    const pick = ev => {
      const r = cpSvBox.getBoundingClientRect();
      cpState.s = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      cpState.v = Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / r.height));
      emitPickerChange(true);
    };
    pick(e);
    const onMv = mv => pick(mv);
    const onUp = () => { window.removeEventListener("mousemove", onMv); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMv);
    window.addEventListener("mouseup", onUp);
  });

  cpHueBar.addEventListener("mousedown", e => {
    e.preventDefault();
    const pick = ev => {
      const r = cpHueBar.getBoundingClientRect();
      cpState.h = Math.max(0, Math.min(359.9, ((ev.clientX - r.left) / r.width) * 360));
      emitPickerChange(true);
    };
    pick(e);
    const onMv = mv => pick(mv);
    const onUp = () => { window.removeEventListener("mousemove", onMv); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMv);
    window.addEventListener("mouseup", onUp);
  });

  cpHexInput.addEventListener("input", () => {
    const hex = normalizeHex(cpHexInput.value);
    if (!hex) return;
    const hsv = hexToHsv(hex);
    cpState.h = hsv.h; cpState.s = hsv.s; cpState.v = hsv.v;
    emitPickerChange(false);
  });
  cpHexInput.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); closeHexPicker(); }
  });

  cpQuickSwatches.querySelectorAll("button").forEach(btn => {
    btn.addEventListener("click", () => {
      const hsv = hexToHsv(btn.dataset.hex);
      cpState.h = hsv.h; cpState.s = hsv.s; cpState.v = hsv.v;
      emitPickerChange(true);
    });
  });

  cpEyeDropBtn.addEventListener("click", async () => {
    if (!window.EyeDropper) return showToast("Browser tidak mendukung Eyedropper", 1200);
    try {
      const res = await new window.EyeDropper().open();
      if (res && res.sRGBHex) {
        const hsv = hexToHsv(res.sRGBHex);
        cpState.h = hsv.h; cpState.s = hsv.s; cpState.v = hsv.v;
        emitPickerChange(true);
      }
    } catch (_) {}
  });

  cpCloseBtn.addEventListener("click", closeHexPicker);
  document.addEventListener("mousedown", e => {
    if (hexPickerPopover.hidden) return;
    if (hexPickerPopover.contains(e.target)) return;
    if (e.target.closest(".swatch-box, .mini-swatch")) return;
    closeHexPicker();
  });

  // Hubungkan tombol kotak warna kiri ke Custom HEX Picker
  fgSwatchLabel.addEventListener("click", () => {
    openHexPicker(fgSwatchLabel, getFgColor(), hex => setFgColor(hex, true));
  });
  bgSwatchLabel.addEventListener("click", () => {
    openHexPicker(bgSwatchLabel, getBgColor(), hex => { bgColorInput.value = hex; updateColorSwatchesUI(); });
  });

  // --- Undo / Redo (Copy-on-Write: hemat RAM & instan!) ---
  function detachRasterCanvas(l) {
    if (!l || l.type !== "raster" || !l.canvas) return;
    const copy = document.createElement("canvas");
    copy.width = l.canvas.width;
    copy.height = l.canvas.height;
    copy.getContext("2d").drawImage(l.canvas, 0, 0);
    l.canvas = copy;
    l.pixelRev = (l.pixelRev || 0) + 1;
    l._fxCache = null;
  }

  function cloneLayersSnapshot() {
    return {
      docW, docH, selectedId, selectedIds: Array.from(selectedIds),
      layers: layers.map(l => {
        const base = {
          id: l.id, type: l.type, name: l.name, visible: l.visible,
          opacity: l.opacity, blur: l.blur || 0, blend: l.blend, x: l.x, y: l.y, w: l.w, h: l.h,
          rotation: l.rotation || 0,
          style: { ...l.style }
        };
        if (l.type === "text") {
          base.text = l.text;
          base.fontFamily = l.fontFamily;
          base.fontSize = l.fontSize;
          base.color = l.color;
          base.bold = l.bold;
          base.italic = l.italic;
        } else {
          // Shared immutable canvas ref; pixel edits always call detachRasterCanvas() first
          base.canvas = l.canvas;
          base.pixelRev = l.pixelRev || 0;
        }
        return base;
      })
    };
  }

  function pushUndo() {
    undoStack.push(cloneLayersSnapshot());
    if (undoStack.length > 30) undoStack.shift();
    redoStack = [];
  }

  function bindUndoOnInteract(el) {
    if (!el) return;
    let armed = true;
    const arm = () => { armed = true; };
    el.addEventListener("pointerdown", arm);
    el.addEventListener("focus", arm);
    el.addEventListener("input", () => {
      if (armed) { pushUndo(); armed = false; }
    }, true);
    el.addEventListener("change", arm);
  }

  function applySnapshot(snap) {
    closeInlineTextEditor(false);
    docW = snap.docW;
    docH = snap.docH;
    mainCanvas.width = docW;
    mainCanvas.height = docH;
    overlayCanvas.width = docW;
    overlayCanvas.height = docH;
    canvasSizeTag.textContent = `${docW} × ${docH}`;
    layers = snap.layers.map(l => ({ ...l, style: { ...l.style }, _fxCache: null }));
    selectedId = snap.selectedId;
    selectedIds = new Set(snap.selectedIds && snap.selectedIds.length ? snap.selectedIds : (selectedId ? [selectedId] : []));
    renderAll();
    renderLayerList();
    syncToolUI();
  }

  function doUndo() {
    if (!undoStack.length) return showToast("Tidak ada riwayat Undo", 800);
    redoStack.push(cloneLayersSnapshot());
    applySnapshot(undoStack.pop());
    showToast("↩ Undo", 700);
  }

  function doRedo() {
    if (!redoStack.length) return showToast("Tidak ada riwayat Redo", 800);
    undoStack.push(cloneLayersSnapshot());
    applySnapshot(redoStack.pop());
    showToast("↪ Redo", 700);
  }

  // --- Custom Fonts Loader ---
  async function loadCustomFonts() {
    const sel = document.getElementById("textFontSelect");
    const prevVal = sel.value;
    try {
      const res = await fetch("/api/fonts");
      const data = await res.json();
      customFonts = data.fonts || [];
      for (const f of customFonts) {
        try {
          const ff = new FontFace(f.family, `url("${f.url}")`);
          const loaded = await ff.load();
          document.fonts.add(loaded);
        } catch (_) {}
      }
    } catch (_) {
      customFonts = [];
    }

    const builtIns = ["Impact", "Arial Black", "Segoe UI", "Montserrat", "Roboto", "Comic Sans MS", "Georgia"];
    sel.innerHTML = "";
    if (customFonts.length) {
      const og = document.createElement("optgroup");
      og.label = "Font Custom (folder fonts/)";
      for (const f of customFonts) {
        const o = document.createElement("option");
        o.value = f.family;
        o.textContent = f.family;
        og.appendChild(o);
      }
      sel.appendChild(og);
    }
    const ogSys = document.createElement("optgroup");
    ogSys.label = "Font Sistem";
    for (const name of builtIns) {
      const o = document.createElement("option");
      o.value = name;
      o.textContent = name;
      ogSys.appendChild(o);
    }
    sel.appendChild(ogSys);

    if (prevVal && Array.from(sel.options).some(o => o.value === prevVal)) {
      sel.value = prevVal;
    } else if (customFonts.length) {
      sel.value = customFonts[0].family;
    }
    fontVersion++;
    renderAll();
  }

  // --- Layer Creation & Deletion ---
  function cloneCanvas(sourceCanvas) {
    const copy = document.createElement("canvas");
    copy.width = sourceCanvas.width;
    copy.height = sourceCanvas.height;
    copy.getContext("2d").drawImage(sourceCanvas, 0, 0);
    return copy;
  }

  function makeRasterLayer(canvas, options = {}) {
    return {
      id: options.id || uid(),
      type: "raster",
      name: options.name || `Layer ${nextLayerNum++}`,
      visible: options.visible !== false,
      opacity: clampNumber(options.opacity, 0, 100, 100),
      blur: clampNumber(options.blur, 0, 100, 0),
      blend: BLEND_MODES.has(options.blend) ? options.blend : "source-over",
      x: options.x ?? 0,
      y: options.y ?? 0,
      w: options.w ?? canvas.width,
      h: options.h ?? canvas.height,
      rotation: options.rotation || 0,
      canvas,
      pixelRev: options.pixelRev || 0,
      style: options.style ? sanitizeStyle(options.style) : DEFAULT_STYLE(),
      _fxCache: null
    };
  }

  // Jalur bersama untuk gambar impor, paste, dan hasil AI (mis. cut-out ISNet).
  // Secara default canvas disalin supaya pemanggil bebas memakai ulang canvas asalnya.
  function addRasterLayerFromCanvas(sourceCanvas, options = {}) {
    if (!sourceCanvas || !sourceCanvas.width || !sourceCanvas.height) {
      throw new Error("Canvas layer raster tidak valid.");
    }
    if (options.pushUndoHistory) pushUndo();
    const canvas = options.cloneCanvas === false ? sourceCanvas : cloneCanvas(sourceCanvas);
    const layer = makeRasterLayer(canvas, options);
    const insertIndex = Number.isInteger(options.insertIndex)
      ? Math.max(0, Math.min(layers.length, options.insertIndex))
      : layers.length;
    layers.splice(insertIndex, 0, layer);
    if (options.select !== false) setSingleSelected(layer.id);
    renderAll();
    renderLayerList();
    syncToolUI();
    return layer;
  }

  function createRasterLayer(name, fillBg = null) {
    const cv = document.createElement("canvas");
    cv.width = docW;
    cv.height = docH;
    if (fillBg && fillBg !== "transparent") {
      const c = cv.getContext("2d");
      c.fillStyle = fillBg;
      c.fillRect(0, 0, docW, docH);
    }
    return makeRasterLayer(cv, { name: name || undefined, x: 0, y: 0, w: docW, h: docH });
  }

  function addImageAsLayer(img, fileName) {
    closeInlineTextEditor(true);
    const cv = document.createElement("canvas");
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    cv.getContext("2d").drawImage(img, 0, 0);

    const fit = Math.min((docW * 0.85) / img.naturalWidth, (docH * 0.85) / img.naturalHeight, 1);
    const w = Math.round(img.naturalWidth * fit);
    const h = Math.round(img.naturalHeight * fit);
    const layer = addRasterLayerFromCanvas(cv, {
      name: (fileName || "Gambar").replace(/\.[^.]+$/, ""),
      x: Math.round((docW - w) / 2),
      y: Math.round((docH - h) / 2),
      w,
      h,
      cloneCanvas: false,
      pushUndoHistory: true
    });
    showToast(`🖼️ Layer "${layer.name}" ditambahkan`);
  }

  function measureTextLayer(l) {
    const mCtx = mainCtx;
    mCtx.save();
    mCtx.font = `${l.italic ? "italic " : ""}${l.bold ? "700 " : "400 "}${l.fontSize}px "${l.fontFamily}", sans-serif`;
    const lines = (l.text || "T").split("\n");
    let maxW = 40;
    for (const ln of lines) maxW = Math.max(maxW, mCtx.measureText(ln || " ").width);
    mCtx.restore();
    const lineH = l.fontSize * 1.18;
    return { w: Math.max(60, Math.ceil(maxW + 24)), h: Math.max(36, Math.ceil(lines.length * lineH + 14)) };
  }

  function addTextLayer(cx = docW / 2, cy = docH / 2, initialText = "") {
    pushUndo();
    const fontSel = document.getElementById("textFontSelect");
    const fontFamily = fontSel.value || "Impact";
    const fontSize = Math.max(12, parseInt(document.getElementById("textSizeInput").value, 10) || 96);
    const color = getFgColor();
    const layer = {
      id: uid(),
      type: "text",
      name: (initialText || "Teks Baru").slice(0, 22),
      visible: true,
      opacity: 100,
      blend: "source-over",
      text: initialText,
      fontFamily,
      fontSize,
      color,
      bold: document.getElementById("textBoldBtn").classList.contains("active-btn"),
      italic: document.getElementById("textItalicBtn").classList.contains("active-btn"),
      x: 0,
      y: 0,
      w: 220,
      h: 110,
      rotation: 0,
      style: DEFAULT_STYLE()
    };
    const dims = measureTextLayer(layer);
    layer.w = dims.w;
    layer.h = dims.h;
    layer.x = Math.round(cx - dims.w / 2);
    layer.y = Math.round(cy - dims.h / 2);

    layers.push(layer);
    setSingleSelected( layer.id);
    renderAll();
    renderLayerList();
    syncToolUI();
    return layer;
  }

  function deleteLayerById(id) {
    const idx = layers.findIndex(l => l.id === id);
    if (idx < 0) return;
    if (editingTextId === id) closeInlineTextEditor(false);
    pushUndo();
    if (layers.length <= 1) {
      const fresh = createRasterLayer("Layer 1", "transparent");
      layers = [fresh];
      setSingleSelected(fresh.id);
    } else {
      layers.splice(idx, 1);
      selectedIds.delete(id);
      if (selectedId === id || !selectedIds.size) {
        setSingleSelected(layers[Math.max(0, idx - 1)].id);
      }
    }
    renderAll();
    renderLayerList();
    syncToolUI();
    showToast("🗑️ Layer dihapus", 900);
  }

  function deleteSelectedLayer() {
    const selList = getSelectedLayers();
    if (!selList.length) return;
    if (selList.length === 1) {
      deleteLayerById(selList[0].id);
      return;
    }
    if (editingTextId && selectedIds.has(editingTextId)) closeInlineTextEditor(false);
    pushUndo();
    const toRemove = new Set(selList.map(l => l.id));
    layers = layers.filter(l => !toRemove.has(l.id));
    if (!layers.length) {
      const fresh = createRasterLayer("Layer 1", "transparent");
      layers = [fresh];
      setSingleSelected(fresh.id);
    } else {
      setSingleSelected(layers[layers.length - 1].id);
    }
    renderAll();
    renderLayerList();
    syncToolUI();
    showToast(`🗑️ ${selList.length} layer dihapus`, 1000);
  }

  // --- Project Save/Load (.yorapaint) + Autosave IndexedDB ---
  const PROJECT_SCHEMA_VERSION = 1;
  const AUTOSAVE_DB = "yora-paint";
  const AUTOSAVE_STORE = "autosave";
  const AUTOSAVE_KEY = "latest";
  const BLEND_MODES = new Set([
    "source-over", "multiply", "screen", "overlay", "darken", "lighten",
    "soft-light", "hard-light", "difference", "color"
  ]);
  const autosaveStatusEl = document.getElementById("autosaveStatus");
  let projectName = "proyek-yora-paint";
  let docBackground = "#ffffff";
  let autosaveReady = false;
  let autosaveTimer = null;
  let autosaveFirstDirtyAt = 0;
  let autosaveRevision = 0;
  let autosaveSavedRevision = 0;
  let autosaveWriting = false;
  let autosaveWriteQueued = false;

  function setAutosaveStatus(text) {
    if (autosaveStatusEl) autosaveStatusEl.textContent = text;
  }

  function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function sanitizeStyle(rawStyle) {
    const defaults = DEFAULT_STYLE();
    const raw = rawStyle && typeof rawStyle === "object" ? rawStyle : {};
    const color = (value, fallback) => normalizeHex(String(value || "")) || fallback;
    return {
      strokeOn: Boolean(raw.strokeOn),
      strokeSize: clampNumber(raw.strokeSize, 0, 200, defaults.strokeSize),
      strokeColor: color(raw.strokeColor, defaults.strokeColor),
      strokeOpacity: clampNumber(raw.strokeOpacity, 0, 100, defaults.strokeOpacity),
      shadowOn: Boolean(raw.shadowOn),
      shadowColor: color(raw.shadowColor, defaults.shadowColor),
      shadowOpacity: clampNumber(raw.shadowOpacity, 0, 100, defaults.shadowOpacity),
      shadowAngle: clampNumber(raw.shadowAngle, -360, 720, defaults.shadowAngle),
      shadowDist: clampNumber(raw.shadowDist, 0, 500, defaults.shadowDist),
      shadowBlur: clampNumber(raw.shadowBlur, 0, 500, defaults.shadowBlur),
      bgOn: Boolean(raw.bgOn),
      bgColor: color(raw.bgColor, defaults.bgColor),
      bgOpacity: clampNumber(raw.bgOpacity, 0, 100, defaults.bgOpacity),
      bgPadX: clampNumber(raw.bgPadX, 0, 500, defaults.bgPadX),
      bgPadY: clampNumber(raw.bgPadY, 0, 500, defaults.bgPadY),
      bgRadius: clampNumber(raw.bgRadius, 0, 500, defaults.bgRadius)
    };
  }

  function canvasToPngBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal mengenkode layer raster ke PNG."));
      }, "image/png");
    });
  }

  async function serializeProject({ forAutosave = false } = {}) {
    const serializedLayers = [];
    for (const l of layers) {
      const base = {
        id: l.id,
        type: l.type,
        name: l.name,
        visible: l.visible !== false,
        opacity: clampNumber(l.opacity, 0, 100, 100),
        blur: clampNumber(l.blur, 0, 100, 0),
        blend: BLEND_MODES.has(l.blend) ? l.blend : "source-over",
        x: l.x,
        y: l.y,
        w: l.w,
        h: l.h,
        rotation: l.rotation || 0,
        style: sanitizeStyle(l.style)
      };
      if (l.type === "text") {
        base.text = l.text || "";
        base.fontFamily = l.fontFamily || "Impact";
        base.fontSize = l.fontSize || 96;
        base.color = normalizeHex(l.color || "") || "#ffffff";
        base.bold = Boolean(l.bold);
        base.italic = Boolean(l.italic);
      } else {
        base.canvasWidth = l.canvas.width;
        base.canvasHeight = l.canvas.height;
        if (forAutosave) base.pngBlob = await canvasToPngBlob(l.canvas);
        else base.pngDataUrl = l.canvas.toDataURL("image/png");
      }
      serializedLayers.push(base);
    }

    return {
      app: "Yora Paint",
      schemaVersion: PROJECT_SCHEMA_VERSION,
      appVersion: APP_VERSION,
      savedAt: new Date().toISOString(),
      name: projectName,
      canvas: {
        width: docW,
        height: docH,
        background: docBackground
      },
      selectedId,
      selectedIds: Array.from(selectedIds),
      nextLayerNum,
      layers: serializedLayers
    };
  }

  function projectError(message) {
    return new Error(message);
  }

  function validateProjectData(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw projectError("File proyek tidak valid: struktur JSON tidak dikenali.");
    }
    if (data.app && data.app !== "Yora Paint") {
      throw projectError("File ini bukan proyek Yora Paint.");
    }
    if (data.schemaVersion !== PROJECT_SCHEMA_VERSION) {
      throw projectError(
        Number(data.schemaVersion) > PROJECT_SCHEMA_VERSION
          ? "File proyek dibuat versi Yora Paint yang lebih baru."
          : "Versi format proyek tidak didukung."
      );
    }
    const canvas = data.canvas;
    if (!canvas || typeof canvas !== "object") {
      throw projectError("File proyek tidak valid: ukuran kanvas tidak ada.");
    }
    const width = Math.round(clampNumber(canvas.width, 0, 8192, 0));
    const height = Math.round(clampNumber(canvas.height, 0, 8192, 0));
    if (width < 16 || height < 16 || width * height > 80000000) {
      throw projectError("File proyek tidak valid: ukuran kanvas di luar batas aman.");
    }
    if (!Array.isArray(data.layers) || data.layers.length < 1 || data.layers.length > 250) {
      throw projectError("File proyek tidak valid: daftar layer kosong atau terlalu banyak.");
    }

    const usedIds = new Set();
    const normalizedLayers = data.layers.map((raw, index) => {
      if (!raw || typeof raw !== "object" || !["raster", "text"].includes(raw.type)) {
        throw projectError(`File proyek tidak valid: layer ke-${index + 1} tidak dikenali.`);
      }
      let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.slice(0, 80) : uid();
      if (usedIds.has(id)) id = uid();
      usedIds.add(id);

      const layer = {
        id,
        type: raw.type,
        name: String(raw.name || `Layer ${index + 1}`).slice(0, 200),
        visible: raw.visible !== false,
        opacity: clampNumber(raw.opacity, 0, 100, 100),
        blur: clampNumber(raw.blur, 0, 100, 0),
        blend: BLEND_MODES.has(raw.blend) ? raw.blend : "source-over",
        x: clampNumber(raw.x, -20000, 20000, 0),
        y: clampNumber(raw.y, -20000, 20000, 0),
        w: clampNumber(raw.w, 1, 20000, width),
        h: clampNumber(raw.h, 1, 20000, height),
        rotation: clampNumber(raw.rotation, -3600, 3600, 0),
        style: sanitizeStyle(raw.style)
      };

      if (raw.type === "text") {
        layer.text = String(raw.text || "").slice(0, 100000);
        layer.fontFamily = String(raw.fontFamily || "Impact").slice(0, 100);
        layer.fontSize = clampNumber(raw.fontSize, 8, 1000, 96);
        layer.color = normalizeHex(String(raw.color || "")) || "#ffffff";
        layer.bold = Boolean(raw.bold);
        layer.italic = Boolean(raw.italic);
      } else {
        const canvasWidth = Math.round(clampNumber(raw.canvasWidth, 0, 8192, 0));
        const canvasHeight = Math.round(clampNumber(raw.canvasHeight, 0, 8192, 0));
        if (canvasWidth < 1 || canvasHeight < 1 || canvasWidth * canvasHeight > 80000000) {
          throw projectError(`File proyek tidak valid: ukuran gambar layer "${layer.name}" tidak aman.`);
        }
        const hasDataUrl = typeof raw.pngDataUrl === "string" &&
          /^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(raw.pngDataUrl);
        const hasBlob = typeof Blob !== "undefined" && raw.pngBlob instanceof Blob &&
          raw.pngBlob.type === "image/png";
        if (!hasDataUrl && !hasBlob) {
          throw projectError(`File proyek tidak valid: data PNG layer "${layer.name}" tidak ada.`);
        }
        layer.canvasWidth = canvasWidth;
        layer.canvasHeight = canvasHeight;
        layer.pngDataUrl = hasDataUrl ? raw.pngDataUrl : null;
        layer.pngBlob = hasBlob ? raw.pngBlob : null;
      }
      return layer;
    });

    const background = canvas.background === "transparent"
      ? "transparent"
      : (normalizeHex(String(canvas.background || "")) || "transparent");
    const selected = normalizedLayers.some(l => l.id === data.selectedId)
      ? data.selectedId
      : normalizedLayers[normalizedLayers.length - 1].id;
    const selectedList = Array.isArray(data.selectedIds)
      ? data.selectedIds.filter(id => usedIds.has(id))
      : [];

    return {
      name: String(data.name || "proyek-yora-paint").slice(0, 120),
      canvas: { width, height, background },
      selectedId: selected,
      selectedIds: selectedList.length ? selectedList : [selected],
      nextLayerNum: Math.max(1, Math.round(clampNumber(data.nextLayerNum, 1, 100000, 1))),
      layers: normalizedLayers
    };
  }

  function loadImageSource(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(projectError("Data PNG salah satu layer rusak."));
      img.src = src;
    });
  }

  async function decodeRasterCanvas(layer) {
    let bitmap = null;
    let objectUrl = null;
    try {
      if (layer.pngBlob && window.createImageBitmap) {
        bitmap = await createImageBitmap(layer.pngBlob);
      } else {
        const src = layer.pngDataUrl || (objectUrl = URL.createObjectURL(layer.pngBlob));
        bitmap = await loadImageSource(src);
      }
      const sourceWidth = bitmap.naturalWidth || bitmap.width;
      const sourceHeight = bitmap.naturalHeight || bitmap.height;
      if (sourceWidth !== layer.canvasWidth || sourceHeight !== layer.canvasHeight) {
        throw projectError(`Data PNG layer "${layer.name}" tidak cocok dengan ukuran yang tercatat.`);
      }
      const canvas = document.createElement("canvas");
      canvas.width = sourceWidth;
      canvas.height = sourceHeight;
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      return canvas;
    } finally {
      if (bitmap && typeof bitmap.close === "function") bitmap.close();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }

  async function applyProjectData(data, { sourceLabel = "Proyek" } = {}) {
    const project = validateProjectData(data);
    const decodedLayers = [];
    for (const layer of project.layers) {
      if (layer.type === "raster") {
        const canvas = await decodeRasterCanvas(layer);
        const { canvasWidth, canvasHeight, pngDataUrl, pngBlob, ...rest } = layer;
        decodedLayers.push({ ...rest, canvas, pixelRev: 0, _fxCache: null });
      } else {
        decodedLayers.push({ ...layer, _fxCache: null });
      }
    }

    closeInlineTextEditor(false);
    docW = project.canvas.width;
    docH = project.canvas.height;
    docBackground = project.canvas.background;
    projectName = project.name || "proyek-yora-paint";
    mainCanvas.width = docW;
    mainCanvas.height = docH;
    overlayCanvas.width = docW;
    overlayCanvas.height = docH;
    canvasSizeTag.textContent = `${docW} × ${docH}`;
    layers = decodedLayers;
    selectedId = project.selectedId;
    selectedIds = new Set(project.selectedIds);
    nextLayerNum = project.nextLayerNum;
    selection = null;
    activeGuides = [];
    undoStack = [];
    redoStack = [];
    fitZoom();
    renderAll();
    renderLayerList();
    syncToolUI();
    // Restore autosave / buka file tidak boleh tertutup modal pilihan preset startup.
    document.getElementById("newProjModal").hidden = true;
    autosaveReady = true;
    markProjectDirty();
    showToast(`${sourceLabel} dibuka: ${layers.length} layer (${docW}×${docH})`, 1800);
  }

  function safeProjectFileName(name) {
    const base = String(name || "proyek-yora-paint")
      .replace(/\.yorapaint$/i, "")
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
      .trim()
      .slice(0, 80) || "proyek-yora-paint";
    return `${base}.yorapaint`;
  }

  async function saveProjectFile() {
    closeInlineTextEditor(true);
    try {
      setAutosaveStatus("Menyiapkan file proyek...");
      const project = await serializeProject();
      const blob = new Blob([JSON.stringify(project)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = safeProjectFileName(projectName);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Proyek disimpan: ${a.download}`, 1800);
      markProjectDirty();
    } catch (err) {
      console.error(err);
      showToast("Gagal menyimpan proyek. Coba lagi ya.", 2600);
      setAutosaveStatus("Autosave aktif");
    }
  }

  async function openProjectFile(file) {
    if (!file) return;
    if (file.size > 300 * 1024 * 1024) {
      showToast("File proyek terlalu besar (maksimal 300 MB).", 2800);
      return;
    }
    try {
      setAutosaveStatus("Membuka proyek...");
      const text = await file.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (_) {
        throw projectError("File proyek rusak: isinya bukan JSON .yorapaint yang valid.");
      }
      if (!data.name) data.name = file.name.replace(/\.yorapaint$/i, "");
      await applyProjectData(data, { sourceLabel: "Proyek" });
    } catch (err) {
      console.error(err);
      showToast(err?.message || "Gagal membuka file proyek.", 3600);
      setAutosaveStatus(autosaveReady ? "Autosave aktif" : "Autosave menunggu");
    }
  }

  function openAutosaveDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB tidak tersedia di browser ini."));
        return;
      }
      const request = indexedDB.open(AUTOSAVE_DB, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(AUTOSAVE_STORE)) {
          db.createObjectStore(AUTOSAVE_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Gagal membuka IndexedDB."));
    });
  }

  async function autosaveDbRequest(mode, action) {
    const db = await openAutosaveDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(AUTOSAVE_STORE, mode);
        const store = tx.objectStore(AUTOSAVE_STORE);
        const request = action(store);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Transaksi IndexedDB gagal."));
        tx.onerror = () => reject(tx.error || new Error("Transaksi IndexedDB gagal."));
      });
    } finally {
      db.close();
    }
  }

  function markProjectDirty() {
    if (!autosaveReady) return;
    autosaveRevision++;
    const now = Date.now();
    if (!autosaveFirstDirtyAt) autosaveFirstDirtyAt = now;
    const elapsed = now - autosaveFirstDirtyAt;
    const delay = Math.max(0, Math.min(1200, 6000 - elapsed));
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => { flushAutosave(); }, delay);
    setAutosaveStatus("Autosave menunggu...");
  }

  async function flushAutosave() {
    if (!autosaveReady) return;
    if (autosaveWriting) {
      autosaveWriteQueued = true;
      return;
    }
    if (autosaveSavedRevision === autosaveRevision) return;

    autosaveWriting = true;
    const revisionAtStart = autosaveRevision;
    try {
      setAutosaveStatus("Autosave menyimpan...");
      const project = await serializeProject({ forAutosave: true });
      await autosaveDbRequest("readwrite", store => store.put({
        savedAt: project.savedAt,
        project
      }, AUTOSAVE_KEY));
      autosaveSavedRevision = revisionAtStart;
      if (autosaveRevision === revisionAtStart) autosaveFirstDirtyAt = 0;
      const time = new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
      setAutosaveStatus(`Autosave ${time}`);
    } catch (err) {
      console.error("Autosave gagal:", err);
      setAutosaveStatus("Autosave gagal");
    } finally {
      autosaveWriting = false;
      if (autosaveWriteQueued || autosaveSavedRevision !== autosaveRevision) {
        autosaveWriteQueued = false;
        clearTimeout(autosaveTimer);
        autosaveTimer = setTimeout(() => { flushAutosave(); }, 500);
      }
    }
  }

  async function restoreAutosaveOnBoot() {
    try {
      const record = await autosaveDbRequest("readonly", store => store.get(AUTOSAVE_KEY));
      if (record?.project) {
        await applyProjectData(record.project, { sourceLabel: "Autosave terakhir" });
        setAutosaveStatus("Autosave dipulihkan");
        return;
      }
    } catch (err) {
      console.error("Gagal memulihkan autosave:", err);
      showToast("Autosave terakhir tidak bisa dipulihkan, mulai dari kanvas baru.", 3200);
    }
    autosaveReady = true;
    markProjectDirty();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushAutosave();
  });
  window.addEventListener("pagehide", () => { flushAutosave(); });

  // --- AI Cut-Out ISNet-anime (Web Worker, lazy-load, non-destruktif) ---
  const cutoutAiBtn = document.getElementById("cutoutAiBtn");
  const cutoutStatusEl = document.getElementById("cutoutStatus");
  let aiWorker = null;
  let cutoutRunning = false;
  let cutoutRequestSeq = 0;
  const cutoutPending = new Map();

  function setCutoutStatus(message) {
    if (!cutoutStatusEl) return;
    cutoutStatusEl.textContent = message || "";
    cutoutStatusEl.hidden = !message;
  }

  function syncCutoutButton(layer = getSelectedLayer()) {
    if (!cutoutAiBtn) return;
    const canRun = Boolean(layer && layer.type === "raster" && layer.canvas);
    cutoutAiBtn.disabled = cutoutRunning || !canRun;
    cutoutAiBtn.title = canRun
      ? "Cut-out karakter anime/manga dari layer raster terpilih (ISNet lokal)"
      : "Pilih layer raster/gambar dulu untuk Cut-Out AI";
  }

  async function headOk(url) {
    try {
      const res = await fetch(url, { method: "HEAD", cache: "no-store" });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async function precheckCutoutFiles() {
    if (!(await headOk("/models/isnetis.onnx"))) {
      throw new Error("Model ISNet belum ada. Taruh file isnetis.onnx di folder models/ lalu coba lagi.");
    }
    const hasWebGpuBundle = await headOk("/vendor/onnxruntime-web/ort.webgpu.min.js");
    const hasWasmBundle = hasWebGpuBundle || await headOk("/vendor/onnxruntime-web/ort.wasm.min.js");
    if (!hasWasmBundle) {
      throw new Error("ONNX Runtime Web belum ada di public/vendor/onnxruntime-web/.");
    }
  }

  function ensureAiWorker() {
    if (aiWorker) return aiWorker;
    aiWorker = new Worker(`ai-worker.js?v=${APP_VERSION}`);
    aiWorker.onmessage = event => {
      const message = event.data || {};
      const pending = cutoutPending.get(message.id);
      if (!pending) return;
      if (message.type === "status") {
        setCutoutStatus(message.message);
      } else if (message.type === "result") {
        cutoutPending.delete(message.id);
        pending.resolve(message);
      } else if (message.type === "error") {
        cutoutPending.delete(message.id);
        pending.reject(new Error(message.message || "Cut-Out AI gagal diproses."));
      }
    };
    aiWorker.onerror = event => {
      const error = new Error(event.message || "AI Worker gagal dijalankan.");
      for (const pending of cutoutPending.values()) pending.reject(error);
      cutoutPending.clear();
      aiWorker.terminate();
      aiWorker = null;
    };
    return aiWorker;
  }

  function makeIsnetLetterbox(sourceCanvas) {
    const size = 1024;
    const scale = Math.min(size / sourceCanvas.width, size / sourceCanvas.height);
    const width = Math.max(1, Math.round(sourceCanvas.width * scale));
    const height = Math.max(1, Math.round(sourceCanvas.height * scale));
    const x = Math.floor((size - width) / 2);
    const y = Math.floor((size - height) / 2);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(sourceCanvas, x, y, width, height);
    return {
      pixels: ctx.getImageData(0, 0, size, size).data,
      letterbox: { x, y, width, height }
    };
  }

  async function runCutoutAi() {
    const sourceLayer = getSelectedLayer();
    if (cutoutRunning) return;
    if (!sourceLayer || sourceLayer.type !== "raster" || !sourceLayer.canvas) {
      showToast("Pilih layer raster/gambar dulu untuk Cut-Out AI.", 1800);
      syncCutoutButton(sourceLayer);
      return;
    }

    closeInlineTextEditor(true);
    cutoutRunning = true;
    syncCutoutButton(sourceLayer);
    setCutoutStatus("Memuat model ISNet...");

    try {
      await precheckCutoutFiles();
      const sourceId = sourceLayer.id;
      const sourceWidth = sourceLayer.canvas.width;
      const sourceHeight = sourceLayer.canvas.height;
      const { pixels, letterbox } = makeIsnetLetterbox(sourceLayer.canvas);
      const worker = ensureAiWorker();
      const id = ++cutoutRequestSeq;
      const result = await new Promise((resolve, reject) => {
        cutoutPending.set(id, { resolve, reject });
        worker.postMessage({
          type: "cutout",
          id,
          width: sourceWidth,
          height: sourceHeight,
          letterbox,
          pixels: pixels.buffer
        }, [pixels.buffer]);
      });

      const currentSource = layers.find(l => l.id === sourceId);
      if (!currentSource || currentSource.type !== "raster") {
        throw new Error("Layer asal sudah tidak ada, hasil cut-out dibatalkan.");
      }
      const alpha = new Uint8ClampedArray(result.alpha);
      if (result.width !== sourceWidth || result.height !== sourceHeight ||
          alpha.length !== sourceWidth * sourceHeight) {
        throw new Error("Hasil mask Cut-Out AI tidak cocok dengan ukuran layer.");
      }

      const resultCanvas = cloneCanvas(currentSource.canvas);
      const resultCtx = resultCanvas.getContext("2d", { willReadFrequently: true });
      const imageData = resultCtx.getImageData(0, 0, sourceWidth, sourceHeight);
      for (let i = 0; i < alpha.length; i++) {
        const p = i * 4 + 3;
        imageData.data[p] = Math.round(imageData.data[p] * (alpha[i] / 255));
      }
      resultCtx.putImageData(imageData, 0, 0);

      const sourceIndex = layers.findIndex(l => l.id === sourceId);
      pushUndo();
      currentSource.visible = false;
      const cutoutLayer = addRasterLayerFromCanvas(resultCanvas, {
        name: `${currentSource.name} (Cut-Out)`,
        visible: true,
        opacity: currentSource.opacity,
        blur: currentSource.blur || 0,
        blend: currentSource.blend,
        x: currentSource.x,
        y: currentSource.y,
        w: currentSource.w,
        h: currentSource.h,
        rotation: currentSource.rotation || 0,
        insertIndex: sourceIndex + 1,
        cloneCanvas: false
      });
      markProjectDirty();
      setCutoutStatus("");
      showToast(`Cut-Out AI selesai (${result.provider || "wasm"}): ${cutoutLayer.name}`, 2200);
    } catch (err) {
      console.error("Cut-Out AI gagal:", err);
      setCutoutStatus(err?.message || "Cut-Out AI gagal diproses.");
      showToast(err?.message || "Cut-Out AI gagal diproses.", 3600);
    } finally {
      cutoutRunning = false;
      syncCutoutButton();
    }
  }

  if (cutoutAiBtn) cutoutAiBtn.addEventListener("click", runCutoutAi);

  // --- Upscale 2× upscayl-bin (server lokal, non-destruktif) ---
  const upscaleAiBtn = document.getElementById("upscaleAiBtn");
  const upscaleStatusEl = document.getElementById("upscaleStatus");
  let upscaleRunning = false;

  function setUpscaleStatus(message) {
    if (!upscaleStatusEl) return;
    upscaleStatusEl.textContent = message || "";
    upscaleStatusEl.hidden = !message;
  }

  function syncUpscaleButton(layer = getSelectedLayer()) {
    if (!upscaleAiBtn) return;
    const canRun = Boolean(layer && layer.type === "raster" && layer.canvas);
    upscaleAiBtn.disabled = upscaleRunning || !canRun;
    upscaleAiBtn.title = canRun
      ? "Upscale 2× layer raster terpilih (upscayl-bin lokal)"
      : "Pilih layer raster/gambar dulu untuk Upscale 2×";
  }

  function canvasToPngBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal membuat PNG dari layer."));
      }, "image/png");
    });
  }

  async function blobToCanvas(blob) {
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      return canvas;
    } finally {
      bitmap.close();
    }
  }

  async function runUpscale2x() {
    const sourceLayer = getSelectedLayer();
    if (upscaleRunning) return;
    if (!sourceLayer || sourceLayer.type !== "raster" || !sourceLayer.canvas) {
      showToast("Pilih layer raster/gambar dulu untuk Upscale 2×.", 1800);
      syncUpscaleButton(sourceLayer);
      return;
    }

    closeInlineTextEditor(true);
    upscaleRunning = true;
    syncUpscaleButton(sourceLayer);
    setUpscaleStatus("Meng-upscale 2×...");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 100_000);
    try {
      const sourceId = sourceLayer.id;
      const pngBlob = await canvasToPngBlob(sourceLayer.canvas);
      const res = await fetch("/api/upscale-layer", {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: pngBlob,
        signal: controller.signal
      });
      if (!res.ok) {
        let message = "Upscale 2× gagal.";
        try {
          const data = await res.json();
          if (data?.error) message = data.error;
        } catch (_) {}
        throw new Error(message);
      }

      const resultCanvas = await blobToCanvas(await res.blob());
      const currentSource = layers.find(l => l.id === sourceId);
      if (!currentSource || currentSource.type !== "raster") {
        throw new Error("Layer asal sudah tidak ada, hasil upscale dibatalkan.");
      }

      const sourceIndex = layers.findIndex(l => l.id === sourceId);
      pushUndo();
      currentSource.visible = false;
      // Piksel hasil naik 2×, tetapi w/h visual dipertahankan persis sama.
      // Ini setara membagi scale tampilannya dengan 2.
      const upscaledLayer = addRasterLayerFromCanvas(resultCanvas, {
        name: `${currentSource.name} (2×)`,
        visible: true,
        opacity: currentSource.opacity,
        blur: currentSource.blur || 0,
        blend: currentSource.blend,
        x: currentSource.x,
        y: currentSource.y,
        w: currentSource.w,
        h: currentSource.h,
        rotation: currentSource.rotation || 0,
        insertIndex: sourceIndex + 1,
        cloneCanvas: false
      });
      markProjectDirty();
      setUpscaleStatus("");
      showToast(`Upscale 2× selesai: ${upscaledLayer.name}`, 2200);
    } catch (err) {
      const message = err?.name === "AbortError"
        ? "Upscale melewati batas waktu. Coba lagi dengan layer yang lebih kecil."
        : (err?.message || "Upscale 2× gagal.");
      console.error("Upscale 2× gagal:", err);
      setUpscaleStatus(message);
      showToast(message, 3600);
    } finally {
      clearTimeout(timeoutId);
      upscaleRunning = false;
      syncUpscaleButton();
    }
  }

  if (upscaleAiBtn) upscaleAiBtn.addEventListener("click", runUpscale2x);



  // --- Inline Live Text Editor (Langsung Ketik di Atas Kanvas!) ---
  function syncInlineEditorGeometry(l) {
    if (!l || editingTextId !== l.id) return;
    const dims = measureTextLayer(l);
    const cx = l.x + l.w / 2;
    const cy = l.y + l.h / 2;
    l.w = dims.w;
    l.h = dims.h;
    l.x = Math.round(cx - l.w / 2);
    l.y = Math.round(cy - l.h / 2);

    inlineTextEditor.style.fontFamily = `"${l.fontFamily}", sans-serif`;
    inlineTextEditor.style.fontSize = `${l.fontSize}px`;
    inlineTextEditor.style.fontWeight = l.bold ? "700" : "400";
    inlineTextEditor.style.fontStyle = l.italic ? "italic" : "normal";
    inlineTextEditor.style.color = l.color || "#ffffff";
    inlineTextEditor.style.left = `${l.x - 10}px`;
    inlineTextEditor.style.top = `${l.y - 6}px`;
    inlineTextEditor.style.width = `${Math.max(180, l.w + 32)}px`;
    inlineTextEditor.style.height = `${Math.max(l.fontSize * 1.4, l.h + 16)}px`;
  }

  function openInlineTextEditor(l, selectAll = false) {
    if (!l || l.type !== "text") return;
    editingTextId = l.id;
    setSingleSelected(l.id);
    inlineTextEditor.value = l.text || "";
    inlineTextEditor.placeholder = "Ketik teks...";
    inlineTextEditor.hidden = false;
    syncInlineEditorGeometry(l);
    renderAll();
    renderLayerList();
    syncToolUI();
    requestAnimationFrame(() => {
      inlineTextEditor.focus();
      if (selectAll && inlineTextEditor.value) {
        inlineTextEditor.select();
      } else {
        const len = inlineTextEditor.value.length;
        inlineTextEditor.setSelectionRange(len, len);
      }
    });
  }

  function closeInlineTextEditor(removeIfEmpty = true) {
    if (!editingTextId) return;
    const l = layers.find(x => x.id === editingTextId);
    editingTextId = null;
    inlineTextEditor.hidden = true;
    if (l) {
      const txt = inlineTextEditor.value;
      if (removeIfEmpty && !txt.trim()) {
        // Hapus layer teks kosong kalau user nggak jadi ngetik apa-apa
        const idx = layers.findIndex(x => x.id === l.id);
        if (idx >= 0 && layers.length > 1) {
          layers.splice(idx, 1);
          setSingleSelected(layers[Math.max(0, idx - 1)].id);
        } else if (idx >= 0) {
          l.text = "TEKS";
          l.name = "TEKS";
        }
      } else {
        l.text = txt;
        l.name = (txt.trim().split("\n")[0] || "Teks").slice(0, 22);
        const cx = l.x + l.w / 2;
        const cy = l.y + l.h / 2;
        const dims = measureTextLayer(l);
        l.w = dims.w;
        l.h = dims.h;
        l.x = Math.round(cx - l.w / 2);
        l.y = Math.round(cy - l.h / 2);
      }
    }
    renderAll();
    renderLayerList();
    syncToolUI();
  }

  inlineTextEditor.addEventListener("input", () => {
    const l = layers.find(x => x.id === editingTextId);
    if (!l) return;
    l.text = inlineTextEditor.value;
    l.name = (l.text.trim().split("\n")[0] || "Teks").slice(0, 22);
    document.getElementById("textContentInput").value = l.text;
    syncInlineEditorGeometry(l);
    markProjectDirty();
    const rowName = layerListEl.querySelector(`.layer-item[data-layer-id="${l.id}"] .layer-name`);
    if (rowName) rowName.textContent = l.name;
  });

  inlineTextEditor.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape" || ((e.ctrlKey || e.metaKey) && e.key === "Enter")) {
      e.preventDefault();
      closeInlineTextEditor(true);
    }
  });

  inlineTextEditor.addEventListener("mousedown", e => e.stopPropagation());

  // --- Copy / Cut / Paste Selection & Layer ---
  function copySelectionOrLayer(isCut = false) {
    const l = getSelectedLayer();
    if (!l) return showToast("Pilih layer dulu!", 900);

    if (selection && selection.w > 1 && selection.h > 1) {
      if (l.type !== "raster") {
        return showToast("Copy seleksi hanya untuk layer gambar/raster!", 1400);
      }
      const bounds = getSelectionInLayer(l);
      if (!bounds || bounds.w < 1 || bounds.h < 1) {
        return showToast("Area seleksi berada di luar layer aktif!", 1200);
      }
      const cutCv = document.createElement("canvas");
      cutCv.width = bounds.w;
      cutCv.height = bounds.h;
      cutCv.getContext("2d").drawImage(
        l.canvas,
        bounds.x1, bounds.y1, bounds.w, bounds.h,
        0, 0, bounds.w, bounds.h
      );

      const scaleX = l.w / l.canvas.width;
      const scaleY = l.h / l.canvas.height;
      clipboardItem = {
        type: "raster",
        canvas: cutCv,
        x: Math.round(l.x + bounds.x1 * scaleX),
        y: Math.round(l.y + bounds.y1 * scaleY),
        w: Math.max(1, Math.round(bounds.w * scaleX)),
        h: Math.max(1, Math.round(bounds.h * scaleY)),
        name: `${l.name} (Potongan)`
      };
      clipboardPasteCount = 0;
      internalCopyPreferred = true;

      if (isCut) {
        pushUndo();
        detachRasterCanvas(l);
        l.canvas.getContext("2d").clearRect(bounds.x1, bounds.y1, bounds.w, bounds.h);
        renderAll();
        renderLayerList();
        showToast("✂️ Area seleksi di-Cut! Tekan Ctrl+V untuk Paste", 1300);
      } else {
        showToast("📋 Area seleksi di-Copy! Tekan Ctrl+V untuk Paste", 1300);
      }
      return;
    }

    // Tidak ada seleksi -> Copy seluruh layer aktif
    if (l.type === "text") {
      clipboardItem = {
        type: "text",
        text: l.text,
        fontFamily: l.fontFamily,
        fontSize: l.fontSize,
        color: l.color,
        bold: l.bold,
        italic: l.italic,
        x: l.x,
        y: l.y,
        w: l.w,
        h: l.h,
        rotation: l.rotation || 0,
        style: { ...l.style },
        name: `${l.name} (Copy)`
      };
    } else {
      const cv = document.createElement("canvas");
      cv.width = l.canvas.width;
      cv.height = l.canvas.height;
      cv.getContext("2d").drawImage(l.canvas, 0, 0);
      clipboardItem = {
        type: "raster",
        canvas: cv,
        x: l.x,
        y: l.y,
        w: l.w,
        h: l.h,
        rotation: l.rotation || 0,
        style: { ...l.style },
        name: `${l.name} (Copy)`
      };
    }
    clipboardPasteCount = 1; // geser dikit biar kelihatan bedanya saat paste seluruh layer
    internalCopyPreferred = true;
    if (isCut) {
      deleteSelectedLayer();
      showToast("✂️ Layer di-Cut!", 1000);
    } else {
      showToast("📋 Layer di-Copy!", 1000);
    }
  }

  function pasteFromClipboard() {
    if (!clipboardItem) return false;
    closeInlineTextEditor(true);
    pushUndo();
    const offset = clipboardPasteCount * 16;
    clipboardPasteCount++;

    let newLayer;
    if (clipboardItem.type === "text") {
      newLayer = {
        id: uid(),
        type: "text",
        name: clipboardItem.name,
        visible: true,
        opacity: 100,
        blend: "source-over",
        text: clipboardItem.text,
        fontFamily: clipboardItem.fontFamily,
        fontSize: clipboardItem.fontSize,
        color: clipboardItem.color,
        bold: clipboardItem.bold,
        italic: clipboardItem.italic,
        x: clipboardItem.x + offset,
        y: clipboardItem.y + offset,
        w: clipboardItem.w,
        h: clipboardItem.h,
        rotation: clipboardItem.rotation || 0,
        style: { ...(clipboardItem.style || DEFAULT_STYLE()) }
      };
    } else {
      newLayer = addRasterLayerFromCanvas(clipboardItem.canvas, {
        name: clipboardItem.name,
        x: clipboardItem.x + offset,
        y: clipboardItem.y + offset,
        w: clipboardItem.w,
        h: clipboardItem.h,
        rotation: clipboardItem.rotation || 0,
        style: clipboardItem.style || DEFAULT_STYLE()
      });
      selection = null;
      setTool("move");
      showToast("📥 Paste jadi layer baru! Langsung geser aja", 1300);
      return true;
    }
    layers.push(newLayer);
    setSingleSelected( newLayer.id);
    selection = null;
    setTool("move");
    renderAll();
    renderLayerList();
    syncToolUI();
    showToast("📥 Paste jadi layer baru! Langsung geser aja", 1300);
    return true;
  }

  // --- Smart Guides & Snapping (seperti Yora Studio: tau di mana garis berakhir!) ---
  function getSnapTargets(ignoreIds) {
    const ignoreSet = ignoreIds instanceof Set ? ignoreIds : new Set([ignoreIds]);
    const xs = [
      { pos: 0, kind: "edge" },
      { pos: docW / 2, kind: "center" },
      { pos: docW, kind: "edge" }
    ];
    const ys = [
      { pos: 0, kind: "edge" },
      { pos: docH / 2, kind: "center" },
      { pos: docH, kind: "edge" }
    ];
    for (const o of layers) {
      if (!o.visible || ignoreSet.has(o.id)) continue;
      // Lewati background full-kanvas supaya tidak redundant dengan tepi kanvas
      if (o.x === 0 && o.y === 0 && Math.abs(o.w - docW) < 2 && Math.abs(o.h - docH) < 2) continue;
      xs.push({ pos: o.x, kind: "layer" }, { pos: o.x + o.w / 2, kind: "layer" }, { pos: o.x + o.w, kind: "layer" });
      ys.push({ pos: o.y, kind: "layer" }, { pos: o.y + o.h / 2, kind: "layer" }, { pos: o.y + o.h, kind: "layer" });
    }
    return { xs, ys };
  }

  function snapMoveRect(x, y, w, h, ignoreId, disableSnap = false) {
    activeGuides = [];
    if (disableSnap) return { x: Math.round(x), y: Math.round(y) };

    const tol = Math.max(12, 20 / Math.max(0.15, zoom));
    const { xs, ys } = getSnapTargets(ignoreId);

    // X snap: kiri, tengah, kanan
    const xEdges = [
      { val: x, offset: 0 },
      { val: x + w / 2, offset: w / 2 },
      { val: x + w, offset: w }
    ];
    let bestX = null;
    for (const edge of xEdges) {
      for (const t of xs) {
        const d = Math.abs(edge.val - t.pos);
        if (d <= tol && (!bestX || d < bestX.d)) {
          bestX = { d, newX: t.pos - edge.offset, guide: { axis: "x", pos: t.pos, kind: t.kind } };
        }
      }
    }
    let rx = x;
    if (bestX) {
      rx = bestX.newX;
      activeGuides.push(bestX.guide);
    }

    // Y snap: atas, tengah, bawah
    const yEdges = [
      { val: y, offset: 0 },
      { val: y + h / 2, offset: h / 2 },
      { val: y + h, offset: h }
    ];
    let bestY = null;
    for (const edge of yEdges) {
      for (const t of ys) {
        const d = Math.abs(edge.val - t.pos);
        if (d <= tol && (!bestY || d < bestY.d)) {
          bestY = { d, newY: t.pos - edge.offset, guide: { axis: "y", pos: t.pos, kind: t.kind } };
        }
      }
    }
    let ry = y;
    if (bestY) {
      ry = bestY.newY;
      activeGuides.push(bestY.guide);
    }

    return { x: Math.round(rx), y: Math.round(ry) };
  }

  function findClosestTarget(val, targets, tol) {
    let best = null;
    for (const t of targets) {
      const d = Math.abs(val - t.pos);
      if (d <= tol && (!best || d < best.d)) best = { d, target: t };
    }
    return best;
  }

  function snapTransformResize(nx, ny, nw, nh, handleId, orig, ratio, lockRatio, ignoreId, disableSnap = false) {
    activeGuides = [];
    if (disableSnap) return { x: nx, y: ny, w: nw, h: nh };

    const tol = Math.max(12, 20 / Math.max(0.15, zoom));
    const { xs, ys } = getSnapTargets(ignoreId);
    const minS = 12;

    if (lockRatio) {
      if (handleId === "e") {
        const hit = findClosestTarget(nx + nw, xs, tol);
        if (hit && hit.target.pos - nx >= minS) {
          nw = hit.target.pos - nx;
          nh = nw / ratio;
          ny = orig.y + (orig.h - nh) / 2;
          activeGuides.push({ axis: "x", pos: hit.target.pos, kind: hit.target.kind });
        }
      } else if (handleId === "w") {
        const hit = findClosestTarget(nx, xs, tol);
        const right = orig.x + orig.w;
        if (hit && right - hit.target.pos >= minS) {
          nx = hit.target.pos;
          nw = right - nx;
          nh = nw / ratio;
          ny = orig.y + (orig.h - nh) / 2;
          activeGuides.push({ axis: "x", pos: hit.target.pos, kind: hit.target.kind });
        }
      } else if (handleId === "s") {
        const hit = findClosestTarget(ny + nh, ys, tol);
        if (hit && hit.target.pos - ny >= minS) {
          nh = hit.target.pos - ny;
          nw = nh * ratio;
          nx = orig.x + (orig.w - nw) / 2;
          activeGuides.push({ axis: "y", pos: hit.target.pos, kind: hit.target.kind });
        }
      } else if (handleId === "n") {
        const hit = findClosestTarget(ny, ys, tol);
        const bottom = orig.y + orig.h;
        if (hit && bottom - hit.target.pos >= minS) {
          ny = hit.target.pos;
          nh = bottom - ny;
          nw = nh * ratio;
          nx = orig.x + (orig.w - nw) / 2;
          activeGuides.push({ axis: "y", pos: hit.target.pos, kind: hit.target.kind });
        }
      } else {
        // Sudut (nw, ne, sw, se): cek jarak ke target X maupun Y, ambil yang paling dekat
        const xVal = handleId.includes("e") ? nx + nw : nx;
        const yVal = handleId.includes("s") ? ny + nh : ny;
        const hitX = findClosestTarget(xVal, xs, tol);
        const hitY = findClosestTarget(yVal, ys, tol);
        if (hitX && (!hitY || hitX.d <= hitY.d)) {
          const newW = handleId.includes("e") ? hitX.target.pos - orig.x : (orig.x + orig.w) - hitX.target.pos;
          if (newW >= minS) {
            nw = newW;
            nh = nw / ratio;
            nx = handleId.includes("w") ? hitX.target.pos : orig.x;
            ny = handleId.includes("n") ? (orig.y + orig.h) - nh : orig.y;
            activeGuides.push({ axis: "x", pos: hitX.target.pos, kind: hitX.target.kind });
          }
        } else if (hitY) {
          const newH = handleId.includes("s") ? hitY.target.pos - orig.y : (orig.y + orig.h) - hitY.target.pos;
          if (newH >= minS) {
            nh = newH;
            nw = nh * ratio;
            ny = handleId.includes("n") ? hitY.target.pos : orig.y;
            nx = handleId.includes("w") ? (orig.x + orig.w) - nw : orig.x;
            activeGuides.push({ axis: "y", pos: hitY.target.pos, kind: hitY.target.kind });
          }
        }
      }
      // Bonus: tampilkan juga guide pas tepi lainnya ikut menyentuh pinggir/tengah kanvas
      const edgeEps = 1.5;
      for (const t of xs) {
        if ((Math.abs(nx - t.pos) <= edgeEps || Math.abs(nx + nw - t.pos) <= edgeEps) && !activeGuides.some(g => g.axis === "x" && g.pos === t.pos)) {
          activeGuides.push({ axis: "x", pos: t.pos, kind: t.kind });
        }
      }
      for (const t of ys) {
        if ((Math.abs(ny - t.pos) <= edgeEps || Math.abs(ny + nh - t.pos) <= edgeEps) && !activeGuides.some(g => g.axis === "y" && g.pos === t.pos)) {
          activeGuides.push({ axis: "y", pos: t.pos, kind: t.kind });
        }
      }
      return { x: nx, y: ny, w: nw, h: nh };
    }

    // Bebas (tanpa lock rasio)
    if (handleId.includes("e")) {
      const hit = findClosestTarget(nx + nw, xs, tol);
      if (hit && hit.target.pos - nx >= minS) {
        nw = hit.target.pos - nx;
        activeGuides.push({ axis: "x", pos: hit.target.pos, kind: hit.target.kind });
      }
    }
    if (handleId.includes("w")) {
      const hit = findClosestTarget(nx, xs, tol);
      const right = orig.x + orig.w;
      if (hit && right - hit.target.pos >= minS) {
        nx = hit.target.pos;
        nw = right - nx;
        activeGuides.push({ axis: "x", pos: hit.target.pos, kind: hit.target.kind });
      }
    }
    if (handleId.includes("s")) {
      const hit = findClosestTarget(ny + nh, ys, tol);
      if (hit && hit.target.pos - ny >= minS) {
        nh = hit.target.pos - ny;
        activeGuides.push({ axis: "y", pos: hit.target.pos, kind: hit.target.kind });
      }
    }
    if (handleId.includes("n")) {
      const hit = findClosestTarget(ny, ys, tol);
      const bottom = orig.y + orig.h;
      if (hit && bottom - hit.target.pos >= minS) {
        ny = hit.target.pos;
        nh = bottom - ny;
        activeGuides.push({ axis: "y", pos: hit.target.pos, kind: hit.target.kind });
      }
    }
    return { x: nx, y: ny, w: nw, h: nh };
  }

  // --- Project Init & Viewport Fit ---
  function initProject(w, h, bg = "transparent", options = {}) {
    closeInlineTextEditor(false);
    docW = w;
    docH = h;
    mainCanvas.width = docW;
    mainCanvas.height = docH;
    overlayCanvas.width = docW;
    overlayCanvas.height = docH;
    canvasSizeTag.textContent = `${docW} × ${docH}`;
    selection = null;
    activeGuides = [];
    nextLayerNum = 1;
    projectName = options.name || "proyek-yora-paint";
    docBackground = bg;
    undoStack = [];
    redoStack = [];

    const bgLayer = createRasterLayer("Background", bg);
    layers = [bgLayer];
    setSingleSelected( bgLayer.id);

    fitZoom();
    renderAll();
    renderLayerList();
    syncToolUI();
    if (options.autosave !== false) {
      autosaveReady = true;
      markProjectDirty();
    }
  }

  function getPanBounds() {
    const viewW = stageWrap.clientWidth || 0;
    const viewH = stageWrap.clientHeight || 0;
    const scaledW = docW * zoom;
    const scaledH = docH * zoom;
    const overflowX = scaledW > viewW - 12 ? Math.max(0, (scaledW + PAN_MARGIN * 2 - viewW) / 2) : 0;
    const overflowY = scaledH > viewH - 12 ? Math.max(0, (scaledH + PAN_MARGIN * 2 - viewH) / 2) : 0;
    return { viewW, viewH, overflowX, overflowY };
  }

  function clampPan(allowFreeWhenFit = false) {
    const { overflowX, overflowY } = getPanBounds();
    const maxX = allowFreeWhenFit ? Math.max(overflowX, Math.abs(panX)) : overflowX;
    const maxY = allowFreeWhenFit ? Math.max(overflowY, Math.abs(panY)) : overflowY;
    panX = overflowX > 0 ? Math.max(-overflowX, Math.min(overflowX, panX)) : (allowFreeWhenFit ? Math.max(-maxX, Math.min(maxX, panX)) : 0);
    panY = overflowY > 0 ? Math.max(-overflowY, Math.min(overflowY, panY)) : (allowFreeWhenFit ? Math.max(-maxY, Math.min(maxY, panY)) : 0);
  }

  function syncStageScrollbars() {
    if (!stageScrollH || !stageScrollV) return;
    const { viewW, viewH, overflowX, overflowY } = getPanBounds();
    const showH = overflowX > 1;
    const showV = overflowY > 1;

    stageScrollH.hidden = !showH;
    stageScrollV.hidden = !showV;
    stageScrollH.classList.toggle("solo", showH && !showV);
    stageScrollV.classList.toggle("solo", showV && !showH);

    if (showH) {
      const contentW = viewW + overflowX * 2;
      const trackW = stageScrollH.clientWidth || 1;
      const thumbW = Math.min(trackW, Math.max(36, (viewW / contentW) * trackW));
      const maxThumbX = Math.max(0, trackW - thumbW);
      const t = Math.max(0, Math.min(1, (overflowX - panX) / (overflowX * 2)));
      stageScrollHThumb.style.width = `${thumbW}px`;
      stageScrollHThumb.style.transform = `translateX(${t * maxThumbX}px)`;
    }
    if (showV) {
      const contentH = viewH + overflowY * 2;
      const trackH = stageScrollV.clientHeight || 1;
      const thumbH = Math.min(trackH, Math.max(36, (viewH / contentH) * trackH));
      const maxThumbY = Math.max(0, trackH - thumbH);
      const t = Math.max(0, Math.min(1, (overflowY - panY) / (overflowY * 2)));
      stageScrollVThumb.style.height = `${thumbH}px`;
      stageScrollVThumb.style.transform = `translateY(${t * maxThumbY}px)`;
    }
  }

  function applyViewportTransform(clamp = false) {
    if (clamp) clampPan(false);
    canvasStack.style.width = `${docW}px`;
    canvasStack.style.height = `${docH}px`;
    canvasStack.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    zoomVal.textContent = `${Math.round(zoom * 100)}%`;
    syncStageScrollbars();
    syncTransformBoxDOM();
  }

  function syncTransformBoxDOM() {
    const selList = getSelectedLayers();
    const box = getCombinedBounds(selList);
    if (!box || activeTool !== "transform") {
      tfBox.hidden = true;
      return;
    }
    const cRect = mainCanvas.getBoundingClientRect();
    const sRect = stageWrap.getBoundingClientRect();
    if (cRect.width <= 0 || cRect.height <= 0) {
      tfBox.hidden = true;
      return;
    }
    const scaleX = cRect.width / docW;
    const scaleY = cRect.height / docH;
    tfBox.hidden = false;
    tfBox.style.left = `${(cRect.left - sRect.left) + box.x * scaleX}px`;
    tfBox.style.top = `${(cRect.top - sRect.top) + box.y * scaleY}px`;
    tfBox.style.width = `${Math.max(4, box.w * scaleX)}px`;
    tfBox.style.height = `${Math.max(4, box.h * scaleY)}px`;
  }

  function fitZoom() {
    const r = stageWrap.getBoundingClientRect();
    const pad = 48;
    const z = Math.min((r.width - pad) / docW, (r.height - pad) / docH, 1);
    zoom = Math.max(0.1, Number(z.toFixed(3)));
    panX = 0;
    panY = 0;
    applyViewportTransform();
  }

  function clientToDoc(e) {
    const r = mainCanvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * docW,
      y: ((e.clientY - r.top) / r.height) * docH
    };
  }

  // --- Rendering Engine (Layers + Stroke + Drop Shadow dengan FX Cache per-Layer) ---
  function renderLayerToCanvas(l) {
    const st = l.style || DEFAULT_STYLE();
    const bw = Math.max(1, Math.round(l.w));
    const bh = Math.max(1, Math.round(l.h));
    const fxKey = l.type === "text"
      ? `T|${bw}x${bh}|${fontVersion}|${l.text}|${l.fontFamily}|${l.fontSize}|${l.color}|${l.bold?1:0}|${l.italic?1:0}|` +
        `${st.bgOn?1:0},${st.bgColor},${st.bgOpacity},${st.bgPadX},${st.bgPadY},${st.bgRadius}|` +
        `${st.strokeOn?1:0},${st.strokeSize},${st.strokeColor},${st.strokeOpacity}|` +
        `${st.shadowOn?1:0},${st.shadowColor},${st.shadowOpacity},${st.shadowAngle},${st.shadowDist},${st.shadowBlur}`
      : `R|${bw}x${bh}|${l.pixelRev || 0}|` +
        `${st.strokeOn?1:0},${st.strokeSize},${st.strokeColor},${st.strokeOpacity}|` +
        `${st.shadowOn?1:0},${st.shadowColor},${st.shadowOpacity},${st.shadowAngle},${st.shadowDist},${st.shadowBlur}`;

    if (l._fxCache && l._fxCache.key === fxKey) {
      return l._fxCache;
    }

    const bgPadExtra = (l.type === "text" && st.bgOn) ? Math.max(st.bgPadX ?? 24, st.bgPadY ?? 10) + 4 : 0;
    const pad = Math.ceil((st.strokeOn ? st.strokeSize : 0) + (st.shadowOn ? st.shadowBlur + st.shadowDist : 0) + bgPadExtra + 12);
    const fullW = bw + pad * 2;
    const fullH = bh + pad * 2;

    const buf = document.createElement("canvas");
    buf.width = fullW;
    buf.height = fullH;
    const bctx = buf.getContext("2d");

    if (l.type === "text") {
      const fontStr = `${l.italic ? "italic " : ""}${l.bold ? "700 " : "400 "}${l.fontSize}px "${l.fontFamily}", sans-serif`;
      const lines = (l.text || "").split("\n");
      const lineH = l.fontSize * 1.18;
      bctx.font = fontStr;
      bctx.textAlign = "center";
      bctx.textBaseline = "middle";
      bctx.lineJoin = "round";
      bctx.lineCap = "round";

      const startY = pad + bh / 2 - ((lines.length - 1) * lineH) / 2;
      if (st.bgOn) {
        let maxW = 0;
        for (const ln of lines) maxW = Math.max(maxW, bctx.measureText(ln || " ").width);
        const padX = st.bgPadX ?? 24;
        const padY = st.bgPadY ?? 10;
        const boxW = Math.max(20, maxW + padX * 2);
        const boxH = Math.max(20, (lines.length - 1) * lineH + l.fontSize * 0.92 + padY * 2);
        const boxX = pad + bw / 2 - boxW / 2;
        const boxY = pad + bh / 2 - boxH / 2;
        const rad = Math.min(st.bgRadius ?? 10, boxW / 2, boxH / 2);
        bctx.save();
        bctx.fillStyle = hexToRgba(st.bgColor || "#FFF000", (st.bgOpacity ?? 100) / 100);
        bctx.beginPath();
        bctx.roundRect(boxX, boxY, boxW, boxH, rad);
        bctx.fill();
        bctx.restore();
      }
      if (st.strokeOn && st.strokeSize > 0) {
        bctx.save();
        bctx.strokeStyle = hexToRgba(st.strokeColor, (st.strokeOpacity ?? 100) / 100);
        bctx.lineWidth = st.strokeSize * 2;
        lines.forEach((ln, idx) => bctx.strokeText(ln, pad + bw / 2, startY + idx * lineH));
        bctx.restore();
      }
      bctx.fillStyle = l.color || "#ffffff";
      lines.forEach((ln, idx) => bctx.fillText(ln, pad + bw / 2, startY + idx * lineH));
    } else {
      if (st.strokeOn && st.strokeSize > 0) {
        const sil = document.createElement("canvas");
        sil.width = bw;
        sil.height = bh;
        const sctx = sil.getContext("2d");
        sctx.drawImage(l.canvas, 0, 0, bw, bh);
        sctx.globalCompositeOperation = "source-in";
        sctx.fillStyle = st.strokeColor || "#000000";
        sctx.fillRect(0, 0, bw, bh);

        const r = st.strokeSize;
        const steps = Math.max(12, Math.min(20, Math.round(r * 1.4)));
        bctx.save();
        bctx.globalAlpha = (st.strokeOpacity ?? 100) / 100;
        for (let i = 0; i < steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          bctx.drawImage(sil, pad + Math.cos(a) * r, pad + Math.sin(a) * r);
        }
        bctx.restore();
      }
      bctx.drawImage(l.canvas, pad, pad, bw, bh);
    }

    let finalCanvas = buf;
    if (st.shadowOn) {
      const out = document.createElement("canvas");
      out.width = fullW;
      out.height = fullH;
      const octx = out.getContext("2d");
      const rad = ((st.shadowAngle ?? 135) * Math.PI) / 180;
      octx.shadowColor = hexToRgba(st.shadowColor, (st.shadowOpacity ?? 75) / 100);
      octx.shadowBlur = st.shadowBlur ?? 16;
      octx.shadowOffsetX = Math.cos(rad) * (st.shadowDist ?? 10);
      octx.shadowOffsetY = Math.sin(rad) * (st.shadowDist ?? 10);
      octx.drawImage(buf, 0, 0);
      finalCanvas = out;
    }

    l._fxCache = { key: fxKey, canvas: finalCanvas, pad };
    return l._fxCache;
  }

  function renderMainCanvas(targetCtx = mainCtx, includeWhiteBg = false) {
    targetCtx.clearRect(0, 0, docW, docH);
    if (includeWhiteBg) {
      targetCtx.fillStyle = "#ffffff";
      targetCtx.fillRect(0, 0, docW, docH);
    }
    for (const l of layers) {
      if (!l.visible) continue;
      if (targetCtx === mainCtx && editingTextId && l.id === editingTextId) continue;

      targetCtx.save();
      targetCtx.globalAlpha = Math.max(0, Math.min(1, (l.opacity ?? 100) / 100));
      targetCtx.globalCompositeOperation = l.blend || "source-over";
      if (l.blur && l.blur > 0) targetCtx.filter = `blur(${l.blur}px)`;

      const cx = l.x + l.w / 2;
      const cy = l.y + l.h / 2;
      targetCtx.translate(cx, cy);
      if (l.rotation) targetCtx.rotate((l.rotation * Math.PI) / 180);

      const st = l.style || DEFAULT_STYLE();
      if (l.type === "raster" && !st.strokeOn && !st.shadowOn) {
        targetCtx.drawImage(l.canvas, -l.w / 2, -l.h / 2, l.w, l.h);
      } else {
        const rendered = renderLayerToCanvas(l);
        targetCtx.drawImage(rendered.canvas, -l.w / 2 - rendered.pad, -l.h / 2 - rendered.pad);
      }
      targetCtx.restore();
    }
  }

  function renderOverlay() {
    ovCtx.clearRect(0, 0, docW, docH);
    const invZ = 1 / Math.max(0.15, zoom);

    // 1. Smart Snap Guides (tepi kanvas cyan tegas, tengah kanvas magenta, sejajar layer putus-putus)
    if (activeGuides.length) {
      ovCtx.save();
      for (const g of activeGuides) {
        const isEdge = g.kind === "edge";
        const isCenter = g.kind === "center";
        ovCtx.strokeStyle = isCenter ? "#f472b6" : (isEdge ? "#22d3ee" : "#facc15");
        ovCtx.lineWidth = (isEdge ? 3.2 : 1.8) * invZ;
        ovCtx.setLineDash(g.kind === "layer" ? [6 * invZ, 5 * invZ] : []);
        ovCtx.beginPath();
        if (g.axis === "x") {
          const px = Math.max(1 * invZ, Math.min(docW - 1 * invZ, g.pos));
          ovCtx.moveTo(px, 0);
          ovCtx.lineTo(px, docH);
        } else {
          const py = Math.max(1 * invZ, Math.min(docH - 1 * invZ, g.pos));
          ovCtx.moveTo(0, py);
          ovCtx.lineTo(docW, py);
        }
        ovCtx.stroke();
      }
      ovCtx.restore();
    }

    // 2. Marching ants Rectangle Select
    if (selection && selection.w > 1 && selection.h > 1) {
      ovCtx.save();
      ovCtx.lineWidth = 1.5 * invZ;
      ovCtx.strokeStyle = "#ffffff";
      ovCtx.strokeRect(selection.x, selection.y, selection.w, selection.h);
      ovCtx.strokeStyle = "#000000";
      ovCtx.setLineDash([6 * invZ, 6 * invZ]);
      ovCtx.lineDashOffset = -antsOffset * invZ;
      ovCtx.strokeRect(selection.x, selection.y, selection.w, selection.h);
      ovCtx.restore();
    }

    // 3. Pure-DOM Free Transform Box (selalu tampil di luar tepi kanvas!)
    syncTransformBoxDOM();

    // 4. Gradient drag guide line
    if (gradDrag) {
      ovCtx.save();
      ovCtx.strokeStyle = "#22d3ee";
      ovCtx.lineWidth = 2 * invZ;
      ovCtx.beginPath();
      ovCtx.moveTo(gradDrag.x1, gradDrag.y1);
      ovCtx.lineTo(gradDrag.x2, gradDrag.y2);
      ovCtx.stroke();
      for (const [px, py] of [[gradDrag.x1, gradDrag.y1], [gradDrag.x2, gradDrag.y2]]) {
        ovCtx.fillStyle = "#fff";
        ovCtx.beginPath();
        ovCtx.arc(px, py, 5 * invZ, 0, Math.PI * 2);
        ovCtx.fill();
        ovCtx.stroke();
      }
      ovCtx.restore();
    }

    // 5. Brush & Eraser preview ring (hanya kuas biasa, bukan Magic Eraser)
    if ((activeTool === "brush" || (activeTool === "eraser" && eraserMode === "eraser")) && hoverPt) {
      const isBrush = activeTool === "brush";
      const sz = parseFloat(document.getElementById(isBrush ? "brushSize" : "eraserSize").value) || (isBrush ? 24 : 44);
      ovCtx.save();
      ovCtx.strokeStyle = "rgba(11,19,43,0.75)";
      ovCtx.lineWidth = 2.6 * invZ;
      ovCtx.beginPath();
      ovCtx.arc(hoverPt.x, hoverPt.y, sz / 2, 0, Math.PI * 2);
      ovCtx.stroke();
      ovCtx.strokeStyle = isBrush ? "#38BDF8" : "rgba(255,255,255,0.9)";
      ovCtx.lineWidth = 1.3 * invZ;
      ovCtx.beginPath();
      ovCtx.arc(hoverPt.x, hoverPt.y, sz / 2, 0, Math.PI * 2);
      ovCtx.stroke();
      if (isBrush) {
        ovCtx.fillStyle = getFgColor();
        ovCtx.beginPath();
        ovCtx.arc(hoverPt.x, hoverPt.y, Math.max(1.2 * invZ, 1.5), 0, Math.PI * 2);
        ovCtx.fill();
      }
      ovCtx.restore();
    }
  }

  function renderAll() {
    renderMainCanvas();
    renderOverlay();
    markProjectDirty();
  }

  setInterval(() => {
    if (selection) {
      antsOffset = (antsOffset + 1.5) % 24;
      renderOverlay();
    }
  }, 90);

  // --- Layer List UI ---
  function renderLayerList() {
    layerListEl.innerHTML = "";
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      const item = document.createElement("div");
      item.className = "layer-item" + (selectedIds.has(l.id) ? " active" : "");
      item.dataset.layerId = l.id;

      const eye = document.createElement("button");
      eye.className = "layer-eye" + (l.visible ? "" : " off");
      eye.textContent = "👁";
      eye.title = "Tampilkan / Sembunyikan";
      eye.addEventListener("click", e => {
        e.stopPropagation();
        l.visible = !l.visible;
        renderAll();
        renderLayerList();
      });

      const thumb = document.createElement("div");
      thumb.className = "layer-thumb";
      if (l.type === "text") {
        thumb.textContent = "T";
      } else {
        const tc = document.createElement("canvas");
        tc.width = 48;
        tc.height = 36;
        const tctx = tc.getContext("2d");
        const sc = Math.min(48 / l.canvas.width, 36 / l.canvas.height);
        const dw = l.canvas.width * sc;
        const dh = l.canvas.height * sc;
        tctx.drawImage(l.canvas, (48 - dw) / 2, (36 - dh) / 2, dw, dh);
        thumb.appendChild(tc);
      }

      const meta = document.createElement("div");
      meta.className = "layer-meta";
      const nm = document.createElement("div");
      nm.className = "layer-name";
      nm.textContent = l.name;
      meta.appendChild(nm);

      item.append(eye, thumb, meta);

      if (l.style?.strokeOn || l.style?.shadowOn || (l.type === "text" && l.style?.bgOn)) {
        const fx = document.createElement("span");
        fx.className = "layer-fx-badge";
        fx.textContent = "fx";
        fx.title = "Klik untuk edit Layer Style";
        fx.addEventListener("click", e => {
          e.stopPropagation();
          setSingleSelected(l.id);
          renderLayerList();
          syncToolUI();
          openStyleModal();
        });
        item.appendChild(fx);
      }

      const delBtn = document.createElement("button");
      delBtn.className = "layer-row-del";
      delBtn.textContent = "✕";
      delBtn.title = "Hapus layer ini";
      delBtn.addEventListener("click", e => {
        e.stopPropagation();
        deleteLayerById(l.id);
      });
      item.appendChild(delBtn);

      item.addEventListener("click", e => {
        if (editingTextId && editingTextId !== l.id) closeInlineTextEditor(true);
        if (document.activeElement && document.activeElement !== document.body) {
          document.activeElement.blur();
        }
        if (e.shiftKey && selectedId) {
          const idxA = layers.findIndex(x => x.id === selectedId);
          const idxB = layers.findIndex(x => x.id === l.id);
          if (idxA >= 0 && idxB >= 0) {
            const lo = Math.min(idxA, idxB);
            const hi = Math.max(idxA, idxB);
            if (!e.ctrlKey && !e.metaKey) selectedIds.clear();
            for (let k = lo; k <= hi; k++) selectedIds.add(layers[k].id);
            selectedId = l.id;
          } else {
            setSingleSelected(l.id);
          }
        } else if (e.ctrlKey || e.metaKey) {
          if (selectedIds.has(l.id)) {
            if (selectedIds.size > 1) {
              selectedIds.delete(l.id);
              if (selectedId === l.id) selectedId = Array.from(selectedIds)[0];
            }
          } else {
            selectedIds.add(l.id);
            selectedId = l.id;
          }
        } else {
          setSingleSelected(l.id);
        }
        renderLayerList();
        syncToolUI();
        renderOverlay();
      });
      item.addEventListener("dblclick", () => {
        setSingleSelected(l.id);
        renderLayerList();
        syncToolUI();
        openStyleModal();
      });

      // Pure-mouse Drag & Drop Reorder Layer (klik kiri tahan -> seret ke atas/bawah)
      item.addEventListener("mousedown", e => {
        if (e.button !== 0 || e.target.closest("button")) return;
        const startY = e.clientY;
        let dragging = false;
        let dropTargetId = null;
        let insertAbove = true;

        const clearIndicators = () => {
          layerListEl.querySelectorAll(".layer-item").forEach(el => {
            el.classList.remove("drop-above", "drop-below");
          });
        };

        const onMv = mv => {
          if (!dragging && Math.abs(mv.clientY - startY) < 5) return;
          if (!dragging) {
            dragging = true;
            item.classList.add("dragging");
            document.body.style.cursor = "grabbing";
          }
          clearIndicators();
          dropTargetId = null;
          const items = Array.from(layerListEl.querySelectorAll(".layer-item"));
          for (const cand of items) {
            const r = cand.getBoundingClientRect();
            if (mv.clientY >= r.top && mv.clientY <= r.bottom) {
              if (cand.dataset.layerId !== l.id) {
                dropTargetId = cand.dataset.layerId;
                insertAbove = mv.clientY < (r.top + r.bottom) / 2;
                cand.classList.add(insertAbove ? "drop-above" : "drop-below");
              }
              break;
            }
          }
          // Jika diseret melewati item paling atas atau paling bawah list
          if (!dropTargetId && items.length > 1) {
            const first = items[0];
            const last = items[items.length - 1];
            if (mv.clientY < first.getBoundingClientRect().top && first.dataset.layerId !== l.id) {
              dropTargetId = first.dataset.layerId;
              insertAbove = true;
              first.classList.add("drop-above");
            } else if (mv.clientY > last.getBoundingClientRect().bottom && last.dataset.layerId !== l.id) {
              dropTargetId = last.dataset.layerId;
              insertAbove = false;
              last.classList.add("drop-below");
            }
          }
        };

        const onUp = () => {
          window.removeEventListener("mousemove", onMv);
          window.removeEventListener("mouseup", onUp);
          document.body.style.cursor = "";
          item.classList.remove("dragging");
          clearIndicators();

          if (dragging && dropTargetId && dropTargetId !== l.id) {
            const moveSet = selectedIds.has(l.id) && selectedIds.size > 1 ? new Set(selectedIds) : new Set([l.id]);
            if (!moveSet.has(dropTargetId)) {
              pushUndo();
              const movedGroup = layers.filter(x => moveSet.has(x.id));
              layers = layers.filter(x => !moveSet.has(x.id));
              const targetIdx = layers.findIndex(x => x.id === dropTargetId);
              if (targetIdx >= 0) {
                layers.splice(insertAbove ? targetIdx + 1 : targetIdx, 0, ...movedGroup);
              } else {
                layers.push(...movedGroup);
              }
              selectedId = l.id;
              selectedIds = moveSet;
              renderAll();
              renderLayerList();
              syncToolUI();
            }
          }
        };

        window.addEventListener("mousemove", onMv);
        window.addEventListener("mouseup", onUp);
      });

      layerListEl.appendChild(item);
    }
  }

  // --- Tool Switching & Options Sync ---
  function closeEraserFlyout() {
    if (eraserFlyout) eraserFlyout.hidden = true;
  }

  function openEraserFlyout() {
    const btn = document.getElementById("eraserToolBtn");
    if (!btn || !eraserFlyout) return;
    const rect = btn.getBoundingClientRect();
    eraserFlyout.hidden = false;
    const flyW = eraserFlyout.offsetWidth || 182;
    const flyH = eraserFlyout.offsetHeight || 100;
    const left = Math.min(window.innerWidth - flyW - 8, rect.right + 6);
    const top = Math.max(8, Math.min(window.innerHeight - flyH - 8, rect.top));
    eraserFlyout.style.left = `${left}px`;
    eraserFlyout.style.top = `${top}px`;
  }

  function syncEraserModeUI() {
    const isMagic = eraserMode === "magic";
    const iconEl = document.getElementById("eraserToolIcon");
    const labelEl = document.getElementById("eraserToolLabel");
    const optLabel = document.getElementById("eraserOptLabel");
    const brushBtn = document.getElementById("eraserModeBrushBtn");
    const magicBtn = document.getElementById("eraserModeMagicBtn");
    const brushCtrl = document.getElementById("eraserBrushControls");
    const magicCtrl = document.getElementById("eraserMagicControls");
    if (iconEl) iconEl.textContent = isMagic ? "🪄" : "🧽";
    if (labelEl) labelEl.textContent = isMagic ? "Magic" : "Erase";
    if (optLabel) optLabel.textContent = isMagic ? "Magic Eraser (E)" : "Eraser (E)";
    if (brushBtn) brushBtn.classList.toggle("active", !isMagic);
    if (magicBtn) magicBtn.classList.toggle("active", isMagic);
    if (brushCtrl) brushCtrl.hidden = isMagic;
    if (magicCtrl) magicCtrl.hidden = !isMagic;
    document.querySelectorAll(".tool-flyout-item").forEach(item => {
      item.classList.toggle("active", item.dataset.eraserMode === eraserMode);
    });
    if (activeTool === "eraser" && !spaceDown) {
      overlayCanvas.style.cursor = isMagic ? "crosshair" : "none";
    }
  }

  function setEraserMode(mode, activate = true) {
    eraserMode = mode === "magic" ? "magic" : "eraser";
    closeEraserFlyout();
    syncEraserModeUI();
    if (activate) {
      setTool("eraser");
      showToast(eraserMode === "magic" ? "Magic Eraser aktif — klik area warna!" : "Eraser Tool aktif!", 1100);
    } else {
      renderOverlay();
    }
  }

  function setTool(tool) {
    if (tool !== "text" && editingTextId) closeInlineTextEditor(true);
    if (tool !== "eraser") closeEraserFlyout();
    activeTool = tool;
    document.querySelectorAll(".tool-btn").forEach(b => b.classList.toggle("active", b.dataset.tool === tool));
    document.querySelectorAll(".opt-group").forEach(g => { g.hidden = g.dataset.for !== tool; });

    const cursors = {
      move: "move",
      transform: "default",
      select: "crosshair",
      bucket: "crosshair",
      gradient: "crosshair",
      brush: "none",
      eraser: eraserMode === "magic" ? "crosshair" : "none",
      text: "text"
    };
    overlayCanvas.style.cursor = cursors[tool] || "default";
    tfTooltip.hidden = true;
    activeGuides = [];
    syncEraserModeUI();
    syncToolUI();
    renderOverlay();
  }

  function syncToolUI() {
    const l = getSelectedLayer();
    syncCutoutButton(l);
    syncUpscaleButton(l);
    document.getElementById("layerBlendSelect").value = l ? (l.blend || "source-over") : "source-over";
    document.getElementById("layerOpacitySlider").value = l ? (l.opacity ?? 100) : 100;
    document.getElementById("layerOpacityVal").textContent = `${l ? (l.opacity ?? 100) : 100}%`;
    document.getElementById("layerBlurSlider").value = l ? (l.blur ?? 0) : 0;
    document.getElementById("layerBlurVal").textContent = `${l ? (l.blur ?? 0) : 0}px`;

    if (l) {
      document.getElementById("tfWidthInput").value = Math.round(l.w);
      document.getElementById("tfHeightInput").value = Math.round(l.h);
      document.getElementById("tfRotInput").value = Math.round(l.rotation || 0);
    }

    if (l && l.type === "text") {
      document.getElementById("textContentInput").value = l.text;
      document.getElementById("textSizeInput").value = l.fontSize;
      setFgColor(l.color || "#ffffff", false);
      const sel = document.getElementById("textFontSelect");
      if (Array.from(sel.options).some(o => o.value === l.fontFamily)) sel.value = l.fontFamily;
      document.getElementById("textBoldBtn").classList.toggle("active-btn", Boolean(l.bold));
      document.getElementById("textItalicBtn").classList.toggle("active-btn", Boolean(l.italic));
    }
  }

  document.querySelectorAll(".tool-btn").forEach(b => {
    b.addEventListener("click", () => {
      if (b.id === "eraserToolBtn" && eraserLongPressOpened) {
        eraserLongPressOpened = false;
        return;
      }
      setTool(b.dataset.tool);
    });
  });

  // Sub-tool flyout untuk Eraser / Magic Eraser (klik panah kecil, klik kanan, atau tahan)
  const eraserToolBtn = document.getElementById("eraserToolBtn");
  const eraserFlyoutTrigger = document.getElementById("eraserFlyoutTrigger");
  if (eraserFlyoutTrigger) {
    eraserFlyoutTrigger.addEventListener("click", e => {
      e.stopPropagation();
      if (eraserFlyout.hidden) openEraserFlyout();
      else closeEraserFlyout();
    });
  }
  if (eraserToolBtn) {
    eraserToolBtn.addEventListener("contextmenu", e => {
      e.preventDefault();
      openEraserFlyout();
    });
    eraserToolBtn.addEventListener("pointerdown", e => {
      if (e.button !== 0 || e.target === eraserFlyoutTrigger) return;
      clearTimeout(eraserLongPressTimer);
      eraserLongPressOpened = false;
      eraserLongPressTimer = setTimeout(() => {
        eraserLongPressOpened = true;
        openEraserFlyout();
      }, 320);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(ev => {
      eraserToolBtn.addEventListener(ev, () => clearTimeout(eraserLongPressTimer));
    });
  }
  document.querySelectorAll(".tool-flyout-item").forEach(item => {
    item.addEventListener("click", () => setEraserMode(item.dataset.eraserMode, true));
  });
  document.getElementById("eraserModeBrushBtn").addEventListener("click", () => setEraserMode("eraser", true));
  document.getElementById("eraserModeMagicBtn").addEventListener("click", () => setEraserMode("magic", true));
  document.addEventListener("mousedown", e => {
    if (!eraserFlyout.hidden && !eraserFlyout.contains(e.target) && !eraserToolBtn.contains(e.target)) {
      closeEraserFlyout();
    }
  });

  // --- Raster Helpers (Bucket, Gradient, Eraser, Selection Delete) ---
  function ensureEditableRasterLayer() {
    const l = getSelectedLayer();
    if (!l || l.type !== "raster") {
      showToast("Pilih layer gambar/raster dulu (bukan layer Teks)!", 1400);
      return null;
    }
    return l;
  }

  function docToLayerPx(l, dx, dy) {
    return {
      lx: ((dx - l.x) / l.w) * l.canvas.width,
      ly: ((dy - l.y) / l.h) * l.canvas.height
    };
  }

  function getSelectionInLayer(l) {
    if (!selection) return null;
    const p1 = docToLayerPx(l, selection.x, selection.y);
    const p2 = docToLayerPx(l, selection.x + selection.w, selection.y + selection.h);
    const x1 = Math.max(0, Math.floor(Math.min(p1.lx, p2.lx)));
    const y1 = Math.max(0, Math.floor(Math.min(p1.ly, p2.ly)));
    const x2 = Math.min(l.canvas.width, Math.ceil(Math.max(p1.lx, p2.lx)));
    const y2 = Math.min(l.canvas.height, Math.ceil(Math.max(p1.ly, p2.ly)));
    return { x1, y1, x2, y2, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1) };
  }

  function floodFillLayer(l, docX, docY, hexColor, tolerance) {
    const p = docToLayerPx(l, docX, docY);
    const sx = Math.floor(p.lx);
    const sy = Math.floor(p.ly);
    const W = l.canvas.width;
    const H = l.canvas.height;
    const bounds = getSelectionInLayer(l) || { x1: 0, y1: 0, x2: W, y2: H };
    if (sx < bounds.x1 || sx >= bounds.x2 || sy < bounds.y1 || sy >= bounds.y2) return;

    const checkCtx = l.canvas.getContext("2d");
    const startPx = checkCtx.getImageData(sx, sy, 1, 1).data;
    const [fr, fg, fb] = hexToRgbArr(hexColor);
    const fa = 255;
    if (Math.abs(startPx[0] - fr) <= 2 && Math.abs(startPx[1] - fg) <= 2 && Math.abs(startPx[2] - fb) <= 2 && Math.abs(startPx[3] - fa) <= 2) return;

    pushUndo();
    detachRasterCanvas(l);
    const ctx = l.canvas.getContext("2d");
    const imgData = ctx.getImageData(0, 0, W, H);
    const d = imgData.data;
    const startIdx = (sy * W + sx) * 4;
    const sr = d[startIdx], sg = d[startIdx + 1], sb = d[startIdx + 2], sa = d[startIdx + 3];

    const visited = new Uint8Array(W * H);
    const stack = [sx, sy];
    const tol = tolerance;

    function match(idx) {
      return (
        Math.abs(d[idx] - sr) <= tol &&
        Math.abs(d[idx + 1] - sg) <= tol &&
        Math.abs(d[idx + 2] - sb) <= tol &&
        Math.abs(d[idx + 3] - sa) <= tol
      );
    }

    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      const pIdx = y * W + x;
      if (visited[pIdx]) continue;

      let lx = x;
      while (lx > bounds.x1 && !visited[y * W + (lx - 1)] && match((y * W + (lx - 1)) * 4)) lx--;
      let rx = x;
      while (rx < bounds.x2 - 1 && !visited[y * W + (rx + 1)] && match((y * W + (rx + 1)) * 4)) rx++;

      for (let cx = lx; cx <= rx; cx++) {
        const ci = y * W + cx;
        visited[ci] = 1;
        const off = ci * 4;
        d[off] = fr; d[off + 1] = fg; d[off + 2] = fb; d[off + 3] = fa;

        if (y > bounds.y1 && !visited[(y - 1) * W + cx] && match(((y - 1) * W + cx) * 4)) {
          stack.push(cx, y - 1);
        }
        if (y < bounds.y2 - 1 && !visited[(y + 1) * W + cx] && match(((y + 1) * W + cx) * 4)) {
          stack.push(cx, y + 1);
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    renderAll();
    renderLayerList();
  }

  function applyGradientToLayer(l, x1, y1, x2, y2) {
    pushUndo();
    detachRasterCanvas(l);
    const p1 = docToLayerPx(l, x1, y1);
    const p2 = docToLayerPx(l, x2, y2);
    const ctx = l.canvas.getContext("2d");
    const c1 = getFgColor();
    const c2 = getBgColor();
    const transEnd = document.getElementById("gradTransEnd").checked;
    const type = document.getElementById("gradType").value;

    let grad;
    if (type === "radial") {
      const dist = Math.max(2, Math.hypot(p2.lx - p1.lx, p2.ly - p1.ly));
      grad = ctx.createRadialGradient(p1.lx, p1.ly, 0, p1.lx, p1.ly, dist);
    } else {
      grad = ctx.createLinearGradient(p1.lx, p1.ly, p2.lx, p2.ly);
    }
    grad.addColorStop(0, c1);
    grad.addColorStop(1, transEnd ? hexToRgba(c2, 0) : c2);

    ctx.save();
    const bounds = getSelectionInLayer(l);
    if (bounds) {
      ctx.beginPath();
      ctx.rect(bounds.x1, bounds.y1, bounds.w, bounds.h);
      ctx.clip();
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, l.canvas.width, l.canvas.height);
    ctx.restore();
    renderAll();
    renderLayerList();
  }

  function docToLayerPxRotated(l, dx, dy) {
    let tx = dx;
    let ty = dy;
    const rot = l.rotation || 0;
    if (rot) {
      const cx = l.x + l.w / 2;
      const cy = l.y + l.h / 2;
      const rad = (-rot * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rx = dx - cx;
      const ry = dy - cy;
      tx = cx + rx * cos - ry * sin;
      ty = cy + rx * sin + ry * cos;
    }
    return {
      lx: ((tx - l.x) / l.w) * l.canvas.width,
      ly: ((ty - l.y) / l.h) * l.canvas.height
    };
  }

  function magicEraseLayer(l, docX, docY) {
    const W = l.canvas.width;
    const H = l.canvas.height;
    if (!W || !H) return;

    const p = docToLayerPxRotated(l, docX, docY);
    const sx = Math.floor(p.lx);
    const sy = Math.floor(p.ly);
    if (sx < 0 || sx >= W || sy < 0 || sy >= H) return;

    const rot = l.rotation || 0;
    const cx = l.x + l.w / 2;
    const cy = l.y + l.h / 2;
    const cosR = rot ? Math.cos((rot * Math.PI) / 180) : 1;
    const sinR = rot ? Math.sin((rot * Math.PI) / 180) : 0;
    const scaleX = l.w / W;
    const scaleY = l.h / H;
    const bounds = (!selection || rot) ? { x1: 0, y1: 0, x2: W, y2: H } : getSelectionInLayer(l);

    function inSelectionPx(px, py) {
      if (!selection) return true;
      if (!rot) return px >= bounds.x1 && px < bounds.x2 && py >= bounds.y1 && py < bounds.y2;
      const ux = l.x + (px + 0.5) * scaleX - cx;
      const uy = l.y + (py + 0.5) * scaleY - cy;
      const dx = cx + ux * cosR - uy * sinR;
      const dy = cy + ux * sinR + uy * cosR;
      return dx >= selection.x && dx <= selection.x + selection.w && dy >= selection.y && dy <= selection.y + selection.h;
    }

    if (!inSelectionPx(sx, sy)) {
      showToast("Klik di dalam area seleksi dulu ya!", 1300);
      return;
    }

    const checkCtx = l.canvas.getContext("2d");
    const startPx = checkCtx.getImageData(sx, sy, 1, 1).data;
    if (startPx[3] === 0) {
      showToast("Area ini sudah transparan!", 1100);
      return;
    }

    const tol = parseInt(document.getElementById("magicTol").value, 10) || 0;
    const contiguous = document.getElementById("magicContiguous").checked;
    const antiAlias = document.getElementById("magicAntiAlias").checked;

    const maxDist = tol * 2.2;
    const maxDistSq = maxDist * maxDist;
    const featherOuter = antiAlias && tol > 0 ? maxDist * 1.38 : maxDist;
    const featherOuterSq = featherOuter * featherOuter;
    const sr = startPx[0], sg = startPx[1], sb = startPx[2], sa = startPx[3];

    pushUndo();
    detachRasterCanvas(l);
    const ctx = l.canvas.getContext("2d");
    const imgData = ctx.getImageData(0, 0, W, H);
    const d = imgData.data;
    const mask = new Uint8Array(W * H);

    function colorDistSq(off) {
      const dr = d[off] - sr;
      const dg = d[off + 1] - sg;
      const db = d[off + 2] - sb;
      const da = d[off + 3] - sa;
      return dr * dr + dg * dg + db * db + da * da;
    }

    function canErase(px, py, off) {
      if (d[off + 3] === 0) return false;
      if (selection && rot && !inSelectionPx(px, py)) return false;
      return colorDistSq(off) <= maxDistSq;
    }

    if (contiguous) {
      const visited = new Uint8Array(W * H);
      const stack = [sx, sy];
      while (stack.length) {
        const y = stack.pop();
        const x = stack.pop();
        const pIdx = y * W + x;
        if (visited[pIdx]) continue;

        let lx = x;
        while (lx > bounds.x1) {
          const ni = y * W + (lx - 1);
          if (visited[ni] || !canErase(lx - 1, y, ni * 4)) break;
          lx--;
        }
        let rx = x;
        while (rx < bounds.x2 - 1) {
          const ni = y * W + (rx + 1);
          if (visited[ni] || !canErase(rx + 1, y, ni * 4)) break;
          rx++;
        }

        for (let cxPx = lx; cxPx <= rx; cxPx++) {
          const ci = y * W + cxPx;
          visited[ci] = 1;
          mask[ci] = 1;
          d[ci * 4 + 3] = 0;

          if (y > bounds.y1) {
            const up = (y - 1) * W + cxPx;
            if (!visited[up] && canErase(cxPx, y - 1, up * 4)) stack.push(cxPx, y - 1);
          }
          if (y < bounds.y2 - 1) {
            const dn = (y + 1) * W + cxPx;
            if (!visited[dn] && canErase(cxPx, y + 1, dn * 4)) stack.push(cxPx, y + 1);
          }
        }
      }
    } else {
      for (let y = bounds.y1; y < bounds.y2; y++) {
        for (let x = bounds.x1; x < bounds.x2; x++) {
          const ci = y * W + x;
          const off = ci * 4;
          if (canErase(x, y, off)) {
            mask[ci] = 1;
            d[off + 3] = 0;
          }
        }
      }
    }

    // Anti-alias edge feathering: haluskan 1px tepi luar area yang berbatasan langsung
    if (antiAlias && tol > 0) {
      const featherBand = featherOuter - maxDist;
      for (let y = bounds.y1; y < bounds.y2; y++) {
        for (let x = bounds.x1; x < bounds.x2; x++) {
          const ci = y * W + x;
          if (mask[ci]) continue;
          const off = ci * 4;
          if (d[off + 3] === 0) continue;
          const adj =
            (x > bounds.x1 && mask[ci - 1]) ||
            (x < bounds.x2 - 1 && mask[ci + 1]) ||
            (y > bounds.y1 && mask[ci - W]) ||
            (y < bounds.y2 - 1 && mask[ci + W]);
          if (!adj) continue;
          if (selection && rot && !inSelectionPx(x, y)) continue;
          const distSq = colorDistSq(off);
          if (distSq <= featherOuterSq) {
            const ratio = Math.max(0, Math.min(1, (Math.sqrt(distSq) - maxDist) / featherBand));
            d[off + 3] = Math.round(d[off + 3] * ratio);
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    renderAll();
    renderLayerList();
    showToast(contiguous ? "Area warna dihapus!" : "Semua warna mirip dihapus!", 1100);
  }

  function stampBrushDot(ctx, l, docX, docY, sizeDoc, soft, r, g, b) {
    const p = docToLayerPxRotated(l, docX, docY);
    const rx = Math.max(0.5, (sizeDoc / 2) * (l.canvas.width / l.w));
    if (soft <= 0.02) {
      ctx.fillStyle = `rgba(${r},${g},${b},1)`;
      ctx.beginPath();
      ctx.arc(p.lx, p.ly, rx, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const inner = rx * (1 - soft);
      const grd = ctx.createRadialGradient(p.lx, p.ly, inner, p.lx, p.ly, rx);
      grd.addColorStop(0, `rgba(${r},${g},${b},1)`);
      grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(p.lx, p.ly, rx, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function eraseDot(l, docX, docY) {
    const ctx = l.canvas.getContext("2d");
    const p = docToLayerPx(l, docX, docY);
    const sizeDoc = parseFloat(document.getElementById("eraserSize").value) || 44;
    const soft = (parseFloat(document.getElementById("eraserSoft").value) || 0) / 100;
    const rx = (sizeDoc / 2) * (l.canvas.width / l.w);

    ctx.save();
    const bounds = getSelectionInLayer(l);
    if (bounds) {
      ctx.beginPath();
      ctx.rect(bounds.x1, bounds.y1, bounds.w, bounds.h);
      ctx.clip();
    }
    ctx.globalCompositeOperation = "destination-out";
    if (soft <= 0.02) {
      ctx.fillStyle = "rgba(0,0,0,1)";
      ctx.beginPath();
      ctx.arc(p.lx, p.ly, rx, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const inner = rx * (1 - soft);
      const g = ctx.createRadialGradient(p.lx, p.ly, inner, p.lx, p.ly, rx);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.lx, p.ly, rx, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // --- Canvas Pointer Interaction ---
  overlayCanvas.addEventListener("mousemove", e => {
    hoverPt = clientToDoc(e);
    if (activeTool === "brush" || (activeTool === "eraser" && eraserMode === "eraser")) renderOverlay();
  });
  overlayCanvas.addEventListener("mouseleave", () => {
    hoverPt = null;
    if (activeTool === "brush" || (activeTool === "eraser" && eraserMode === "eraser")) renderOverlay();
  });

  overlayCanvas.addEventListener("mousedown", e => {
    // Jika sedang mengetik teks inline dan klik di luar textarea, simpan & tutup dulu
    if (editingTextId) {
      e.preventDefault();
      closeInlineTextEditor(true);
      return;
    }

    // Space + Drag atau Middle Click = Pan viewport
    if (spaceDown || e.button === 1) {
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY, spx = panX, spy = panY;
      const onMv = mv => {
        panX = spx + (mv.clientX - sx);
        panY = spy + (mv.clientY - sy);
        applyViewportTransform();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMv);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMv);
      window.addEventListener("mouseup", onUp);
      return;
    }

    if (e.button !== 0) return;
    const pt = clientToDoc(e);

    // 1) TEXT TOOL — langsung buka ketikan inline di atas kanvas!
    if (activeTool === "text") {
      e.preventDefault(); // penting: jangan biarkan browser mencuri focus!
      // Cek kalau klik tepat di layer teks yang sudah ada -> langsung edit layer itu
      let hitText = null;
      for (let i = layers.length - 1; i >= 0; i--) {
        const cand = layers[i];
        if (cand.visible && cand.type === "text" && pt.x >= cand.x && pt.x <= cand.x + cand.w && pt.y >= cand.y && pt.y <= cand.y + cand.h) {
          hitText = cand;
          break;
        }
      }
      if (hitText) {
        openInlineTextEditor(hitText, false);
      } else {
        const l = addTextLayer(pt.x, pt.y, "");
        openInlineTextEditor(l, false);
      }
      return;
    }

    // 2) PAINT BUCKET
    if (activeTool === "bucket") {
      const l = ensureEditableRasterLayer();
      if (!l) return;
      const col = getFgColor();
      const tol = parseInt(document.getElementById("bucketTol").value, 10) || 32;
      floodFillLayer(l, pt.x, pt.y, col, tol);
      return;
    }

    // 3) GRADIENT TOOL
    if (activeTool === "gradient") {
      const l = ensureEditableRasterLayer();
      if (!l) return;
      gradDrag = { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
      const onMv = mv => {
        const cur = clientToDoc(mv);
        gradDrag.x2 = cur.x;
        gradDrag.y2 = cur.y;
        renderOverlay();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMv);
        window.removeEventListener("mouseup", onUp);
        const g = gradDrag;
        gradDrag = null;
        if (g && Math.hypot(g.x2 - g.x1, g.y2 - g.y1) >= 4) {
          applyGradientToLayer(l, g.x1, g.y1, g.x2, g.y2);
        } else {
          renderOverlay();
        }
      };
      window.addEventListener("mousemove", onMv);
      window.addEventListener("mouseup", onUp);
      return;
    }

    // 4) RECTANGLE SELECT
    if (activeTool === "select") {
      const sx = Math.max(0, Math.min(docW, pt.x));
      const sy = Math.max(0, Math.min(docH, pt.y));
      selection = { x: sx, y: sy, w: 0, h: 0 };
      const onMv = mv => {
        const cur = clientToDoc(mv);
        const cx = Math.max(0, Math.min(docW, cur.x));
        const cy = Math.max(0, Math.min(docH, cur.y));
        selection = {
          x: Math.round(Math.min(sx, cx)),
          y: Math.round(Math.min(sy, cy)),
          w: Math.round(Math.abs(cx - sx)),
          h: Math.round(Math.abs(cy - sy))
        };
        renderOverlay();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMv);
        window.removeEventListener("mouseup", onUp);
        if (selection && (selection.w < 3 || selection.h < 3)) selection = null;
        renderOverlay();
      };
      window.addEventListener("mousemove", onMv);
      window.addEventListener("mouseup", onUp);
      return;
    }

    // 4.5) BRUSH TOOL (anti-stacking stroke buffer untuk opacity < 100%)
    if (activeTool === "brush") {
      const l = ensureEditableRasterLayer();
      if (!l) return;
      pushUndo();
      detachRasterCanvas(l);

      const sizeDoc = parseFloat(document.getElementById("brushSize").value) || 24;
      const soft = (parseFloat(document.getElementById("brushSoft").value) || 0) / 100;
      const opacity = Math.max(0.01, Math.min(1, (parseFloat(document.getElementById("brushOpacity").value) || 100) / 100));
      const [br, bg, bb] = hexToRgbArr(getFgColor());
      const W = l.canvas.width;
      const H = l.canvas.height;
      const lCtx = l.canvas.getContext("2d");
      const bounds = !l.rotation ? getSelectionInLayer(l) : null;

      let baseCv = null;
      let strokeCv = null;
      let targetCtx = lCtx;
      if (opacity < 0.995) {
        baseCv = document.createElement("canvas");
        baseCv.width = W;
        baseCv.height = H;
        baseCv.getContext("2d").drawImage(l.canvas, 0, 0);
        strokeCv = document.createElement("canvas");
        strokeCv.width = W;
        strokeCv.height = H;
        targetCtx = strokeCv.getContext("2d");
      }

      function applyClip(c) {
        if (!bounds) return;
        c.beginPath();
        c.rect(bounds.x1, bounds.y1, bounds.w, bounds.h);
        c.clip();
      }

      function flushStroke() {
        if (!strokeCv) return;
        lCtx.clearRect(0, 0, W, H);
        lCtx.drawImage(baseCv, 0, 0);
        lCtx.save();
        lCtx.globalAlpha = opacity;
        lCtx.drawImage(strokeCv, 0, 0);
        lCtx.restore();
      }

      targetCtx.save();
      applyClip(targetCtx);
      stampBrushDot(targetCtx, l, pt.x, pt.y, sizeDoc, soft, br, bg, bb);
      targetCtx.restore();
      flushStroke();
      l.pixelRev = (l.pixelRev || 0) + 1;
      scheduleRender();

      const startPt = pt;
      let prev = pt;
      let axisLock = null;
      const step = Math.max(1, sizeDoc * (soft > 0.1 ? 0.14 : 0.18));

      const onMv = mv => {
        let cur = clientToDoc(mv);
        if (mv.shiftKey) {
          if (!axisLock && Math.hypot(cur.x - startPt.x, cur.y - startPt.y) >= 4) {
            axisLock = Math.abs(cur.x - startPt.x) >= Math.abs(cur.y - startPt.y) ? "x" : "y";
          }
          if (axisLock === "x") cur = { x: cur.x, y: startPt.y };
          else if (axisLock === "y") cur = { x: startPt.x, y: cur.y };
        } else {
          axisLock = null;
        }
        hoverPt = cur;
        const dist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
        const n = Math.max(1, Math.ceil(dist / step));
        targetCtx.save();
        applyClip(targetCtx);
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          stampBrushDot(targetCtx, l, prev.x + (cur.x - prev.x) * t, prev.y + (cur.y - prev.y) * t, sizeDoc, soft, br, bg, bb);
        }
        targetCtx.restore();
        flushStroke();
        l.pixelRev = (l.pixelRev || 0) + 1;
        prev = cur;
        scheduleRender();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMv);
        window.removeEventListener("mouseup", onUp);
        renderLayerList();
      };
      window.addEventListener("mousemove", onMv);
      window.addEventListener("mouseup", onUp);
      return;
    }

    // 5) ERASER TOOL & MAGIC ERASER
    if (activeTool === "eraser") {
      const l = ensureEditableRasterLayer();
      if (!l) return;
      if (eraserMode === "magic") {
        magicEraseLayer(l, pt.x, pt.y);
        return;
      }
      pushUndo();
      detachRasterCanvas(l);
      let prev = pt;
      eraseDot(l, pt.x, pt.y);
      l.pixelRev = (l.pixelRev || 0) + 1;
      scheduleRender();

      const onMv = mv => {
        const cur = clientToDoc(mv);
        hoverPt = cur;
        const dist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
        const step = Math.max(2, (parseFloat(document.getElementById("eraserSize").value) || 44) * 0.18);
        const n = Math.max(1, Math.ceil(dist / step));
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          eraseDot(l, prev.x + (cur.x - prev.x) * t, prev.y + (cur.y - prev.y) * t);
        }
        l.pixelRev = (l.pixelRev || 0) + 1;
        prev = cur;
        scheduleRender();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMv);
        window.removeEventListener("mouseup", onUp);
        renderLayerList();
      };
      window.addEventListener("mousemove", onMv);
      window.addEventListener("mouseup", onUp);
      return;
    }

    // 6) FREE TRANSFORM handled directly by #tfBox DOM overlay (works outside canvas too!)
    if (activeTool === "transform") {
      return;
    }

    // 7) MOVE TOOL (mendukung multi-select layer sekaligus + Smart Snap Guides!)
    if (activeTool === "move") {
      let selList = getSelectedLayers();
      const hitSelected = selList.some(cand => cand.visible && pt.x >= cand.x && pt.x <= cand.x + cand.w && pt.y >= cand.y && pt.y <= cand.y + cand.h);
      if (!hitSelected) {
        let found = null;
        for (let i = layers.length - 1; i >= 0; i--) {
          const cand = layers[i];
          if (cand.visible && pt.x >= cand.x && pt.x <= cand.x + cand.w && pt.y >= cand.y && pt.y <= cand.y + cand.h) {
            found = cand;
            break;
          }
        }
        if (found) {
          setSingleSelected(found.id);
          selList = [found];
          renderLayerList();
          syncToolUI();
        }
      }
      if (!selList.length) return;
      pushUndo();
      const origBox = getCombinedBounds(selList);
      const origPos = selList.map(l => ({ l, x: l.x, y: l.y }));
      const ignoreSet = new Set(selList.map(l => l.id));
      const onMv = mv => {
        const cur = clientToDoc(mv);
        const snapped = snapMoveRect(origBox.x + (cur.x - pt.x), origBox.y + (cur.y - pt.y), origBox.w, origBox.h, ignoreSet, mv.altKey);
        const ddx = snapped.x - origBox.x;
        const ddy = snapped.y - origBox.y;
        for (const item of origPos) {
          item.l.x = Math.round(item.x + ddx);
          item.l.y = Math.round(item.y + ddy);
        }
        scheduleRender();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMv);
        window.removeEventListener("mouseup", onUp);
        activeGuides = [];
        renderAll();
      };
      window.addEventListener("mousemove", onMv);
      window.addEventListener("mouseup", onUp);
    }
  });

  // Double-click: selesai Free Transform (Ctrl+T), atau edit teks inline di kanvas!
  overlayCanvas.addEventListener("dblclick", e => {
    if (activeTool === "transform") {
      e.preventDefault();
      setTool("move");
      showToast("✓ Transform selesai", 800);
      return;
    }
    const l = getSelectedLayer();
    if (l && l.type === "text") {
      e.preventDefault();
      setTool("text");
      openInlineTextEditor(l, true);
    }
  });

  // Pure-DOM #tfBox Interaction (bekerja penuh walaupun titik putih ada di luar kanvas!)
  tfBox.addEventListener("mousedown", e => {
    if (spaceDown || e.button === 1) {
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY, spx = panX, spy = panY;
      const onMv = mv => { panX = spx + (mv.clientX - sx); panY = spy + (mv.clientY - sy); applyViewportTransform(); };
      const onUp = () => { window.removeEventListener("mousemove", onMv); window.removeEventListener("mouseup", onUp); };
      window.addEventListener("mousemove", onMv);
      window.addEventListener("mouseup", onUp);
      return;
    }
    if (e.button !== 0 || activeTool !== "transform") return;
    const selList = getSelectedLayers();
    if (!selList.length) return;
    e.preventDefault();
    e.stopPropagation();

    const handleId = e.target?.dataset?.handle || null;
    const startPt = clientToDoc(e);
    pushUndo();
    const orig = getCombinedBounds(selList);
    const origItems = selList.map(l => ({ l, x: l.x, y: l.y, w: l.w, h: l.h, fontSize: l.fontSize || 96 }));
    const ignoreSet = new Set(selList.map(l => l.id));
    const ratio = orig.w / Math.max(1, orig.h);

    const onMv = mv => {
      const cur = clientToDoc(mv);
      const dx = cur.x - startPt.x;
      const dy = cur.y - startPt.y;
      const lockRatio = document.getElementById("lockRatioChk").checked ? !mv.shiftKey : mv.shiftKey;
      const disableSnap = mv.altKey;

      if (!handleId) {
        const snapped = snapMoveRect(orig.x + dx, orig.y + dy, orig.w, orig.h, ignoreSet, disableSnap);
        const ddx = snapped.x - orig.x;
        const ddy = snapped.y - orig.y;
        for (const item of origItems) {
          item.l.x = Math.round(item.x + ddx);
          item.l.y = Math.round(item.y + ddy);
        }
      } else {
        let nx = orig.x, ny = orig.y, nw = orig.w, nh = orig.h;
        const minS = 12;

        if (lockRatio) {
          if (handleId === "e") {
            nw = Math.max(minS, orig.w + dx);
            nh = nw / ratio;
            ny = orig.y + (orig.h - nh) / 2;
          } else if (handleId === "w") {
            nw = Math.max(minS, orig.w - dx);
            nh = nw / ratio;
            nx = orig.x + (orig.w - nw);
            ny = orig.y + (orig.h - nh) / 2;
          } else if (handleId === "s") {
            nh = Math.max(minS, orig.h + dy);
            nw = nh * ratio;
            nx = orig.x + (orig.w - nw) / 2;
          } else if (handleId === "n") {
            nh = Math.max(minS, orig.h - dy);
            nw = nh * ratio;
            ny = orig.y + (orig.h - nh);
            nx = orig.x + (orig.w - nw) / 2;
          } else {
            const rawW = handleId.includes("e") ? orig.w + dx : orig.w - dx;
            const rawH = handleId.includes("s") ? orig.h + dy : orig.h - dy;
            if (Math.abs(rawW / orig.w - 1) >= Math.abs(rawH / orig.h - 1)) {
              nw = Math.max(minS, rawW);
              nh = nw / ratio;
            } else {
              nh = Math.max(minS, rawH);
              nw = nh * ratio;
            }
            if (handleId.includes("w")) nx = orig.x + (orig.w - nw);
            if (handleId.includes("n")) ny = orig.y + (orig.h - nh);
          }
        } else {
          if (handleId.includes("e")) nw = Math.max(minS, orig.w + dx);
          if (handleId.includes("s")) nh = Math.max(minS, orig.h + dy);
          if (handleId.includes("w")) { nw = Math.max(minS, orig.w - dx); nx = orig.x + (orig.w - nw); }
          if (handleId.includes("n")) { nh = Math.max(minS, orig.h - dy); ny = orig.y + (orig.h - nh); }
        }

        const snapped = snapTransformResize(nx, ny, nw, nh, handleId, orig, ratio, lockRatio, ignoreSet, disableSnap);
        const sx = snapped.w / Math.max(1, orig.w);
        const sy = snapped.h / Math.max(1, orig.h);
        for (const item of origItems) {
          item.l.x = snapped.x + (item.x - orig.x) * sx;
          item.l.y = snapped.y + (item.y - orig.y) * sy;
          item.l.w = Math.max(4, item.w * sx);
          item.l.h = Math.max(4, item.h * sy);
          if (item.l.type === "text") {
            item.l.fontSize = Math.max(10, Math.round(item.fontSize * sy));
          }
        }

        tfTooltip.hidden = false;
        tfTooltip.innerHTML = `W: ${snapped.w.toFixed(2)} px<br />H: ${snapped.h.toFixed(2)} px`;
        tfTooltip.style.left = `${mv.clientX + 16}px`;
        tfTooltip.style.top = `${mv.clientY - 46}px`;
      }

      syncToolUI();
      scheduleRender();
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMv);
      window.removeEventListener("mouseup", onUp);
      tfTooltip.hidden = true;
      activeGuides = [];
      renderAll();
      renderLayerList();
    };
    window.addEventListener("mousemove", onMv);
    window.addEventListener("mouseup", onUp);
  });

  tfBox.addEventListener("dblclick", e => {
    e.preventDefault();
    e.stopPropagation();
    setTool("move");
    showToast("✓ Transform selesai", 800);
  });

  // --- Options Bar Controls ---
  document.getElementById("enterTransformBtn").addEventListener("click", () => setTool("transform"));
  document.getElementById("tfDoneBtn").addEventListener("click", () => setTool("move"));

  document.getElementById("tfWidthInput").addEventListener("change", e => {
    const l = getSelectedLayer();
    if (!l) return;
    pushUndo();
    const nw = Math.max(1, parseFloat(e.target.value) || l.w);
    if (document.getElementById("lockRatioChk").checked) {
      const ratio = l.w / Math.max(1, l.h);
      l.h = nw / ratio;
      if (l.type === "text") l.fontSize = Math.max(10, Math.round(l.fontSize * (nw / l.w)));
    }
    l.w = nw;
    syncToolUI();
    renderAll();
  });

  document.getElementById("tfHeightInput").addEventListener("change", e => {
    const l = getSelectedLayer();
    if (!l) return;
    pushUndo();
    const nh = Math.max(1, parseFloat(e.target.value) || l.h);
    if (document.getElementById("lockRatioChk").checked) {
      const ratio = l.w / Math.max(1, l.h);
      l.w = nh * ratio;
      if (l.type === "text") l.fontSize = Math.max(10, Math.round(l.fontSize * (nh / l.h)));
    }
    l.h = nh;
    syncToolUI();
    renderAll();
  });

  bindUndoOnInteract(document.getElementById("tfRotInput"));
  document.getElementById("tfRotInput").addEventListener("input", e => {
    const l = getSelectedLayer();
    if (!l) return;
    l.rotation = parseFloat(e.target.value) || 0;
    scheduleRender();
  });

  document.getElementById("selCopyBtn").addEventListener("click", () => copySelectionOrLayer(false));
  document.getElementById("selCutBtn").addEventListener("click", () => copySelectionOrLayer(true));
  document.getElementById("selPasteBtn").addEventListener("click", () => {
    if (!pasteFromClipboard()) showToast("Belum ada area yang di-Copy!", 1000);
  });
  document.getElementById("selNoneBtn").addEventListener("click", () => { selection = null; renderOverlay(); });
  document.getElementById("selClearBtn").addEventListener("click", () => clearSelectionPixels());
  document.getElementById("selFillBtn").addEventListener("click", () => {
    const l = ensureEditableRasterLayer();
    if (!l || !selection) return showToast("Buat kotak seleksi dulu!", 1000);
    const bounds = getSelectionInLayer(l);
    if (!bounds) return;
    pushUndo();
    detachRasterCanvas(l);
    const c = l.canvas.getContext("2d");
    c.fillStyle = getFgColor();
    c.fillRect(bounds.x1, bounds.y1, bounds.w, bounds.h);
    renderAll();
    renderLayerList();
  });

  function clearSelectionPixels() {
    if (!selection) return;
    const l = ensureEditableRasterLayer();
    if (!l) return;
    const bounds = getSelectionInLayer(l);
    if (!bounds) return;
    pushUndo();
    detachRasterCanvas(l);
    l.canvas.getContext("2d").clearRect(bounds.x1, bounds.y1, bounds.w, bounds.h);
    renderAll();
    renderLayerList();
    showToast("Area seleksi dihapus", 800);
  }

  document.getElementById("bucketTol").addEventListener("input", e => {
    document.getElementById("bucketTolVal").textContent = e.target.value;
  });
  document.getElementById("eraserSize").addEventListener("input", e => {
    document.getElementById("eraserSizeVal").textContent = `${e.target.value}px`;
  });
  document.getElementById("eraserSoft").addEventListener("input", e => {
    document.getElementById("eraserSoftVal").textContent = `${e.target.value}%`;
  });
  document.getElementById("brushSize").addEventListener("input", e => {
    document.getElementById("brushSizeVal").textContent = `${e.target.value}px`;
  });
  document.getElementById("brushSoft").addEventListener("input", e => {
    document.getElementById("brushSoftVal").textContent = `${e.target.value}%`;
  });
  document.getElementById("brushOpacity").addEventListener("input", e => {
    document.getElementById("brushOpacityVal").textContent = `${e.target.value}%`;
  });
  document.getElementById("magicTol").addEventListener("input", e => {
    document.getElementById("magicTolVal").textContent = e.target.value;
  });

  // Text Options (sinkron dengan inline editor juga!)
  function updateSelectedText(fn) {
    const l = getSelectedLayer();
    if (!l || l.type !== "text") return;
    const cx = l.x + l.w / 2;
    const cy = l.y + l.h / 2;
    fn(l);
    const dims = measureTextLayer(l);
    l.w = dims.w;
    l.h = dims.h;
    l.x = Math.round(cx - l.w / 2);
    l.y = Math.round(cy - l.h / 2);
    l.name = (l.text.trim().split("\n")[0] || "Teks").slice(0, 22);
    if (editingTextId === l.id) {
      inlineTextEditor.value = l.text;
      syncInlineEditorGeometry(l);
    }
    renderAll();
    renderLayerList();
  }

  bindUndoOnInteract(document.getElementById("textContentInput"));
  bindUndoOnInteract(document.getElementById("textSizeInput"));
  document.getElementById("textContentInput").addEventListener("input", e => updateSelectedText(l => { l.text = e.target.value; }));
  document.getElementById("textFontSelect").addEventListener("change", e => { pushUndo(); updateSelectedText(l => { l.fontFamily = e.target.value; }); });
  document.getElementById("textSizeInput").addEventListener("input", e => updateSelectedText(l => { l.fontSize = Math.max(10, parseInt(e.target.value, 10) || 48); }));
  document.getElementById("textBoldBtn").addEventListener("click", e => {
    pushUndo();
    e.currentTarget.classList.toggle("active-btn");
    updateSelectedText(l => { l.bold = e.currentTarget.classList.contains("active-btn"); });
  });
  document.getElementById("textItalicBtn").addEventListener("click", e => {
    pushUndo();
    e.currentTarget.classList.toggle("active-btn");
    updateSelectedText(l => { l.italic = e.currentTarget.classList.contains("active-btn"); });
  });

  // --- Layer Panel Controls ---
  bindUndoOnInteract(document.getElementById("layerOpacitySlider"));
  bindUndoOnInteract(document.getElementById("layerBlurSlider"));
  document.getElementById("layerBlendSelect").addEventListener("change", e => {
    const selList = getSelectedLayers();
    if (!selList.length) return;
    pushUndo();
    for (const l of selList) l.blend = e.target.value;
    renderAll();
  });
  document.getElementById("layerOpacitySlider").addEventListener("input", e => {
    const selList = getSelectedLayers();
    if (!selList.length) return;
    const v = parseInt(e.target.value, 10);
    for (const l of selList) l.opacity = v;
    document.getElementById("layerOpacityVal").textContent = `${v}%`;
    scheduleRender();
  });
  document.getElementById("layerBlurSlider").addEventListener("input", e => {
    const selList = getSelectedLayers();
    if (!selList.length) return;
    const v = parseFloat(e.target.value) || 0;
    for (const l of selList) l.blur = v;
    document.getElementById("layerBlurVal").textContent = `${v}px`;
    scheduleRender();
  });

  document.getElementById("addRasterLayerBtn").addEventListener("click", () => {
    closeInlineTextEditor(true);
    const blank = document.createElement("canvas");
    blank.width = docW;
    blank.height = docH;
    addRasterLayerFromCanvas(blank, {
      x: 0,
      y: 0,
      w: docW,
      h: docH,
      cloneCanvas: false,
      pushUndoHistory: true
    });
  });

  document.getElementById("addTextLayerBtn").addEventListener("click", () => {
    setTool("text");
    const l = addTextLayer(docW / 2, docH / 2, "");
    openInlineTextEditor(l, false);
  });

  document.getElementById("layerUpBtn").addEventListener("click", () => {
    const idx = layers.findIndex(l => l.id === selectedId);
    if (idx < 0 || idx >= layers.length - 1) return;
    pushUndo();
    [layers[idx], layers[idx + 1]] = [layers[idx + 1], layers[idx]];
    renderAll();
    renderLayerList();
  });

  document.getElementById("layerDownBtn").addEventListener("click", () => {
    const idx = layers.findIndex(l => l.id === selectedId);
    if (idx <= 0) return;
    pushUndo();
    [layers[idx], layers[idx - 1]] = [layers[idx - 1], layers[idx]];
    renderAll();
    renderLayerList();
  });

  document.getElementById("layerDupBtn").addEventListener("click", () => {
    const l = getSelectedLayer();
    if (!l) return;
    closeInlineTextEditor(true);
    if (l.type !== "text") {
      addRasterLayerFromCanvas(l.canvas, {
        name: `${l.name} copy`,
        visible: l.visible,
        opacity: l.opacity,
        blur: l.blur || 0,
        blend: l.blend,
        x: l.x + 18,
        y: l.y + 18,
        w: l.w,
        h: l.h,
        rotation: l.rotation || 0,
        style: l.style,
        pushUndoHistory: true
      });
      return;
    }
    pushUndo();
    const copy = { ...l, id: uid(), name: l.name + " copy", x: l.x + 18, y: l.y + 18, style: { ...l.style } };
    layers.push(copy);
    setSingleSelected(copy.id);
    renderAll();
    renderLayerList();
    syncToolUI();
  });
  document.getElementById("layerDelBtn").addEventListener("click", deleteSelectedLayer);

  // --- Layer Style Modal (Stroke & Drop Shadow) ---
  const styleModal = document.getElementById("styleModal");
  function syncStyleModalUI(l) {
    const st = l.style || (l.style = DEFAULT_STYLE());
    document.getElementById("styleLayerName").textContent = l.name;
    document.getElementById("stStrokeOn").checked = Boolean(st.strokeOn);
    document.getElementById("stStrokeSize").value = st.strokeSize ?? 8;
    document.getElementById("stStrokeSizeVal").textContent = `${st.strokeSize ?? 8}px`;
    document.getElementById("stStrokeColor").value = st.strokeColor || "#000000";
    document.getElementById("stStrokeHex").value = (st.strokeColor || "#000000").toUpperCase();
    document.getElementById("stStrokeSwatch").style.background = st.strokeColor || "#000000";
    document.getElementById("stStrokeOpacity").value = st.strokeOpacity ?? 100;
    document.getElementById("stStrokeOpacityVal").textContent = `${st.strokeOpacity ?? 100}%`;

    document.getElementById("stShadowOn").checked = Boolean(st.shadowOn);
    document.getElementById("stShadowColor").value = st.shadowColor || "#000000";
    document.getElementById("stShadowHex").value = (st.shadowColor || "#000000").toUpperCase();
    document.getElementById("stShadowSwatch").style.background = st.shadowColor || "#000000";
    document.getElementById("stShadowOpacity").value = st.shadowOpacity ?? 75;
    document.getElementById("stShadowOpacityVal").textContent = `${st.shadowOpacity ?? 75}%`;
    document.getElementById("stShadowAngle").value = st.shadowAngle ?? 135;
    document.getElementById("stShadowAngleVal").textContent = `${st.shadowAngle ?? 135}°`;
    document.getElementById("stShadowDist").value = st.shadowDist ?? 10;
    document.getElementById("stShadowDistVal").textContent = `${st.shadowDist ?? 10}px`;
    document.getElementById("stShadowBlur").value = st.shadowBlur ?? 16;
    document.getElementById("stShadowBlurVal").textContent = `${st.shadowBlur ?? 16}px`;

    const bgSec = document.getElementById("stBgSection");
    if (bgSec) bgSec.hidden = l.type !== "text";
    document.getElementById("stBgOn").checked = Boolean(st.bgOn);
    document.getElementById("stBgColor").value = st.bgColor || "#FFF000";
    document.getElementById("stBgHex").value = (st.bgColor || "#FFF000").toUpperCase();
    document.getElementById("stBgSwatch").style.background = st.bgColor || "#FFF000";
    document.getElementById("stBgOpacity").value = st.bgOpacity ?? 100;
    document.getElementById("stBgOpacityVal").textContent = `${st.bgOpacity ?? 100}%`;
    document.getElementById("stBgPadX").value = st.bgPadX ?? 24;
    document.getElementById("stBgPadXVal").textContent = `${st.bgPadX ?? 24}px`;
    document.getElementById("stBgPadY").value = st.bgPadY ?? 10;
    document.getElementById("stBgPadYVal").textContent = `${st.bgPadY ?? 10}px`;
    document.getElementById("stBgRadius").value = st.bgRadius ?? 10;
    document.getElementById("stBgRadiusVal").textContent = `${st.bgRadius ?? 10}px`;
  }

  function openStyleModal() {
    closeInlineTextEditor(true);
    const l = getSelectedLayer();
    if (!l) return showToast("Pilih layer dulu!", 900);
    syncStyleModalUI(l);
    styleModal.hidden = false;
  }

  document.getElementById("openStyleBtn").addEventListener("click", openStyleModal);
  document.getElementById("closeStyleBtn").addEventListener("click", () => { styleModal.hidden = true; });

  // Draggable Layer Style window (geser bebas biar kanvas kelihatan jelas)
  const styleModalBox = document.getElementById("styleModalBox");
  const styleModalHead = document.getElementById("styleModalHead");
  if (styleModalBox && styleModalHead) {
    styleModalHead.addEventListener("mousedown", e => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      const rect = styleModalBox.getBoundingClientRect();
      styleModalBox.style.left = `${rect.left}px`;
      styleModalBox.style.top = `${rect.top}px`;
      styleModalBox.style.right = "auto";
      const offX = e.clientX - rect.left;
      const offY = e.clientY - rect.top;
      const onMove = mv => {
        const nx = Math.max(8, Math.min(window.innerWidth - rect.width - 8, mv.clientX - offX));
        const ny = Math.max(8, Math.min(window.innerHeight - 60, mv.clientY - offY));
        styleModalBox.style.left = `${nx}px`;
        styleModalBox.style.top = `${ny}px`;
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }
  document.getElementById("styleOkBtn").addEventListener("click", () => { styleModal.hidden = true; renderLayerList(); });
  document.getElementById("styleResetBtn").addEventListener("click", () => {
    const l = getSelectedLayer();
    if (!l) return;
    pushUndo();
    l.style = DEFAULT_STYLE();
    syncStyleModalUI(l);
    renderAll();
    renderLayerList();
  });

  function bindStyleInput(id, key, valId = null, suffix = "", isBool = false, isNum = false) {
    const el = document.getElementById(id);
    if (!isBool) bindUndoOnInteract(el);
    el.addEventListener(isBool ? "change" : "input", () => {
      const l = getSelectedLayer();
      if (!l) return;
      if (isBool) pushUndo();
      const v = isBool ? el.checked : (isNum ? parseFloat(el.value) : el.value);
      l.style[key] = v;
      if (valId) document.getElementById(valId).textContent = `${v}${suffix}`;
      scheduleRender();
      if (isBool) renderLayerList();
    });
  }

  bindStyleInput("stBgOn", "bgOn", null, "", true);
  document.getElementById("stBgHex").addEventListener("input", e => {
    const hex = normalizeHex(e.target.value);
    const l = getSelectedLayer();
    if (!hex || !l) return;
    document.getElementById("stBgColor").value = hex;
    document.getElementById("stBgSwatch").style.background = hex;
    l.style.bgColor = hex;
    scheduleRender();
  });
  document.getElementById("stBgSwatch").addEventListener("click", e => {
    const l = getSelectedLayer();
    if (!l) return;
    openHexPicker(e.currentTarget, l.style.bgColor || "#FFF000", hex => {
      document.getElementById("stBgColor").value = hex;
      document.getElementById("stBgHex").value = hex.toUpperCase();
      document.getElementById("stBgSwatch").style.background = hex;
      l.style.bgColor = hex;
      scheduleRender();
    });
  });
  bindStyleInput("stBgOpacity", "bgOpacity", "stBgOpacityVal", "%", false, true);
  bindStyleInput("stBgPadX", "bgPadX", "stBgPadXVal", "px", false, true);
  bindStyleInput("stBgPadY", "bgPadY", "stBgPadYVal", "px", false, true);
  bindStyleInput("stBgRadius", "bgRadius", "stBgRadiusVal", "px", false, true);

  bindStyleInput("stStrokeOn", "strokeOn", null, "", true);
  bindStyleInput("stStrokeSize", "strokeSize", "stStrokeSizeVal", "px", false, true);

  document.getElementById("stStrokeHex").addEventListener("input", e => {
    const hex = normalizeHex(e.target.value);
    const l = getSelectedLayer();
    if (!hex || !l) return;
    document.getElementById("stStrokeColor").value = hex;
    document.getElementById("stStrokeSwatch").style.background = hex;
    l.style.strokeColor = hex;
    scheduleRender();
  });
  document.getElementById("stStrokeSwatch").addEventListener("click", e => {
    const l = getSelectedLayer();
    if (!l) return;
    openHexPicker(e.currentTarget, l.style.strokeColor || "#000000", hex => {
      document.getElementById("stStrokeColor").value = hex;
      document.getElementById("stStrokeHex").value = hex.toUpperCase();
      document.getElementById("stStrokeSwatch").style.background = hex;
      l.style.strokeColor = hex;
      scheduleRender();
    });
  });
  bindStyleInput("stStrokeOpacity", "strokeOpacity", "stStrokeOpacityVal", "%", false, true);
  bindStyleInput("stShadowOn", "shadowOn", null, "", true);

  document.getElementById("stShadowHex").addEventListener("input", e => {
    const hex = normalizeHex(e.target.value);
    const l = getSelectedLayer();
    if (!hex || !l) return;
    document.getElementById("stShadowColor").value = hex;
    document.getElementById("stShadowSwatch").style.background = hex;
    l.style.shadowColor = hex;
    scheduleRender();
  });
  document.getElementById("stShadowSwatch").addEventListener("click", e => {
    const l = getSelectedLayer();
    if (!l) return;
    openHexPicker(e.currentTarget, l.style.shadowColor || "#000000", hex => {
      document.getElementById("stShadowColor").value = hex;
      document.getElementById("stShadowHex").value = hex.toUpperCase();
      document.getElementById("stShadowSwatch").style.background = hex;
      l.style.shadowColor = hex;
      scheduleRender();
    });
  });
  bindStyleInput("stShadowOpacity", "shadowOpacity", "stShadowOpacityVal", "%", false, true);
  bindStyleInput("stShadowAngle", "shadowAngle", "stShadowAngleVal", "°", false, true);
  bindStyleInput("stShadowDist", "shadowDist", "stShadowDistVal", "px", false, true);
  bindStyleInput("stShadowBlur", "shadowBlur", "stShadowBlurVal", "px", false, true);

  // --- New Project Modal (3 Presets) ---
  const newProjModal = document.getElementById("newProjModal");
  document.getElementById("newProjBtn").addEventListener("click", () => { newProjModal.hidden = false; });
  document.getElementById("closeNewProjBtn").addEventListener("click", () => { newProjModal.hidden = true; });
  document.querySelectorAll(".preset-card").forEach(card => {
    card.addEventListener("click", () => {
      const w = parseInt(card.dataset.w, 10);
      const h = parseInt(card.dataset.h, 10);
      const bg = document.getElementById("newProjBg").value;
      initProject(w, h, bg);
      newProjModal.hidden = true;
      showToast(`📄 ${card.dataset.name} (${w}×${h}) siap!`);
    });
  });

  // --- Project Save/Load Buttons ---
  const projectFileInput = document.getElementById("projectFileInput");
  document.getElementById("saveProjectBtn").addEventListener("click", saveProjectFile);
  document.getElementById("openProjectBtn").addEventListener("click", () => projectFileInput.click());
  projectFileInput.addEventListener("change", e => {
    openProjectFile(e.target.files?.[0]);
    e.target.value = "";
  });

  // --- Import Image (Button + Global Drag & Drop + OS Clipboard Paste) ---
  const imgFileInput = document.getElementById("imgFileInput");
  document.getElementById("addImgBtn").addEventListener("click", () => imgFileInput.click());

  function loadImageFiles(fileList) {
    for (const file of fileList) {
      if (!file.type.startsWith("image/") && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) continue;
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        addImageAsLayer(img, file.name || "Clipboard");
        URL.revokeObjectURL(url);
      };
      img.src = url;
    }
  }

  imgFileInput.addEventListener("change", e => {
    loadImageFiles(e.target.files);
    e.target.value = "";
  });

  // Reset prioritas clipboard internal saat balik dari aplikasi luar (screenshot / copy gambar baru)
  window.addEventListener("focus", () => { internalCopyPreferred = false; });

  // OS Clipboard Paste (Screenshot / Copy Image dari browser) + Internal Layer Paste
  window.addEventListener("paste", e => {
    if (["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
    if (internalCopyPreferred && clipboardItem) {
      e.preventDefault();
      pasteFromClipboard();
      return;
    }
    const items = e.clipboardData?.items;
    if (items) {
      const imgFiles = [];
      for (const it of items) {
        if (it.type && it.type.startsWith("image/")) {
          const f = it.getAsFile();
          if (f) imgFiles.push(f);
        }
      }
      if (imgFiles.length) {
        e.preventDefault();
        loadImageFiles(imgFiles);
        return;
      }
    }
    if (clipboardItem) {
      e.preventDefault();
      pasteFromClipboard();
    }
  });

  // Global Drag & Drop (anti buka tab baru)
  const dropOverlay = document.getElementById("dropOverlay");
  let dragDepth = 0;
  document.addEventListener("dragenter", e => {
    e.preventDefault(); e.stopPropagation();
    dragDepth++;
    dropOverlay.hidden = false;
  }, true);
  document.addEventListener("dragover", e => {
    e.preventDefault(); e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  }, true);
  document.addEventListener("dragleave", e => {
    e.preventDefault(); e.stopPropagation();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  }, true);
  document.addEventListener("drop", e => {
    e.preventDefault(); e.stopPropagation();
    dragDepth = 0;
    dropOverlay.hidden = true;
    const droppedFiles = Array.from(e.dataTransfer?.files || []);
    const projectFile = droppedFiles.find(f => /\.yorapaint$/i.test(f.name));
    if (projectFile) openProjectFile(projectFile);
    else if (droppedFiles.length) loadImageFiles(droppedFiles);
  }, true);

  // --- Topbar Actions (Fonts, Zoom, Undo/Redo, Export, Shutdown) ---
  document.getElementById("openFontsBtn").addEventListener("click", async () => {
    await fetch("/api/open-fonts", { method: "POST" });
    showToast("Taruh file .ttf / .otf di folder fonts/, lalu klik ↻", 2400);
  });
  document.getElementById("reloadFontsBtn").addEventListener("click", async () => {
    await loadCustomFonts();
    showToast(`🔤 ${customFonts.length} font custom dimuat!`);
  });
  document.getElementById("undoBtn").addEventListener("click", doUndo);
  document.getElementById("redoBtn").addEventListener("click", doRedo);

  document.getElementById("zoomInBtn").addEventListener("click", () => { zoom = Math.min(4, zoom * 1.2); applyViewportTransform(true); renderOverlay(); });
  document.getElementById("zoomOutBtn").addEventListener("click", () => { zoom = Math.max(0.1, zoom / 1.2); applyViewportTransform(true); renderOverlay(); });
  document.getElementById("zoomFitBtn").addEventListener("click", fitZoom);

  // Scrollbar drag & track click (horizontal & vertical)
  function bindStageScrollbar(barEl, thumbEl, axis) {
    if (!barEl || !thumbEl) return;
    thumbEl.addEventListener("mousedown", e => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const { overflowX, overflowY } = getPanBounds();
      const overflow = axis === "x" ? overflowX : overflowY;
      if (overflow <= 1) return;
      const trackSize = (axis === "x" ? barEl.clientWidth : barEl.clientHeight) || 1;
      const thumbSize = (axis === "x" ? thumbEl.offsetWidth : thumbEl.offsetHeight) || 36;
      const maxThumb = Math.max(1, trackSize - thumbSize);
      const startPos = axis === "x" ? e.clientX : e.clientY;
      const startPan = axis === "x" ? panX : panY;
      thumbEl.classList.add("dragging");

      const onMv = mv => {
        const delta = (axis === "x" ? mv.clientX : mv.clientY) - startPos;
        const nextPan = startPan - (delta / maxThumb) * (overflow * 2);
        if (axis === "x") panX = Math.max(-overflow, Math.min(overflow, nextPan));
        else panY = Math.max(-overflow, Math.min(overflow, nextPan));
        applyViewportTransform(false);
        renderOverlay();
      };
      const onUp = () => {
        thumbEl.classList.remove("dragging");
        window.removeEventListener("mousemove", onMv);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMv);
      window.addEventListener("mouseup", onUp);
    });

    barEl.addEventListener("mousedown", e => {
      if (e.button !== 0 || e.target === thumbEl) return;
      e.preventDefault();
      e.stopPropagation();
      const { overflowX, overflowY } = getPanBounds();
      const overflow = axis === "x" ? overflowX : overflowY;
      if (overflow <= 1) return;
      const rect = barEl.getBoundingClientRect();
      const clickPos = axis === "x" ? (e.clientX - rect.left) : (e.clientY - rect.top);
      const trackSize = (axis === "x" ? rect.width : rect.height) || 1;
      const thumbSize = (axis === "x" ? thumbEl.offsetWidth : thumbEl.offsetHeight) || 36;
      const maxThumb = Math.max(1, trackSize - thumbSize);
      const t = Math.max(0, Math.min(1, (clickPos - thumbSize / 2) / maxThumb));
      const nextPan = overflow - t * (overflow * 2);
      if (axis === "x") panX = nextPan;
      else panY = nextPan;
      applyViewportTransform(false);
      renderOverlay();
    });
  }
  bindStageScrollbar(stageScrollH, stageScrollHThumb, "x");
  bindStageScrollbar(stageScrollV, stageScrollVThumb, "y");

  stageWrap.addEventListener("wheel", e => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      // Zoom-to-cursor biar fokus pas nge-zoom detail!
      const rect = stageWrap.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const oldZoom = zoom;
      const nextZoom = Math.max(0.1, Math.min(4, oldZoom * (e.deltaY < 0 ? 1.12 : 0.89)));
      const ratio = nextZoom / oldZoom;
      panX = mx - cx - (mx - cx - panX) * ratio;
      panY = my - cy - (my - cy - panY) * ratio;
      zoom = nextZoom;
      applyViewportTransform(true);
      hoverPt = clientToDoc(e);
      renderOverlay();
      return;
    }

    // Scroll biasa: atas/bawah, Shift+Scroll: kiri/kanan, trackpad 2D: deltaX + deltaY
    const { viewH, overflowX, overflowY } = getPanBounds();
    if (overflowX <= 1 && overflowY <= 1) return;
    const mult = e.deltaMode === 1 ? 24 : (e.deltaMode === 2 ? Math.max(200, viewH * 0.8) : 1);
    let dx = e.deltaX * mult;
    let dy = e.deltaY * mult;
    if (e.shiftKey && Math.abs(dx) < Math.abs(dy)) {
      dx = dy;
      dy = 0;
    }
    if (overflowX > 1) panX = Math.max(-overflowX, Math.min(overflowX, panX - dx));
    if (overflowY > 1) panY = Math.max(-overflowY, Math.min(overflowY, panY - dy));
    applyViewportTransform(false);
    hoverPt = clientToDoc(e);
    renderOverlay();
  }, { passive: false });

  function formatFileSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  }

  function thumbnailSizeNote(bytes) {
    return bytes > 2 * 1024 * 1024
      ? " Catatan: ukurannya di atas batas thumbnail YouTube 2 MB."
      : "";
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.download = fileName;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportImage(format) {
    closeInlineTextEditor(true);
    const out = document.createElement("canvas");
    out.width = docW;
    out.height = docH;
    renderMainCanvas(out.getContext("2d"), format === "jpeg");
    const mime = format === "jpeg" ? "image/jpeg" : "image/png";
    const ext = format === "jpeg" ? "jpg" : "png";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `yora_paint_${stamp}.${ext}`;

    const originalBlob = await new Promise((resolve, reject) => {
      out.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal membuat file ekspor."));
      }, mime, 0.95);
    }).catch(err => {
      showToast(err.message, 2600);
      return null;
    });
    if (!originalBlob) return;

    if (format !== "png") {
      downloadBlob(originalBlob, fileName);
      showToast(`Exported ${fileName} (${formatFileSize(originalBlob.size)}).${thumbnailSizeNote(originalBlob.size)}`, 3200);
      return;
    }

    showToast("Mengoptimasi PNG...", 1600);
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 100_000);
      let res;
      try {
        res = await fetch("/api/optimize-png", {
          method: "POST",
          headers: { "Content-Type": "image/png" },
          body: originalBlob,
          signal: controller.signal
        });
      } finally {
        clearTimeout(timeoutId);
      }
      if (!res.ok) throw new Error("oxipng tidak tersedia atau gagal.");
      const optimizedBlob = await res.blob();
      if (!optimizedBlob.size || optimizedBlob.type !== "image/png") {
        throw new Error("Hasil optimasi PNG tidak valid.");
      }
      downloadBlob(optimizedBlob, fileName);
      showToast(
        `PNG dioptimasi: ${formatFileSize(originalBlob.size)} -> ${formatFileSize(optimizedBlob.size)}.${thumbnailSizeNote(optimizedBlob.size)}`,
        3600
      );
    } catch (_) {
      downloadBlob(originalBlob, fileName);
      showToast(
        `Exported ${fileName} (${formatFileSize(originalBlob.size)}).${thumbnailSizeNote(originalBlob.size)}`,
        3200
      );
    }
  }
  document.getElementById("exportPngBtn").addEventListener("click", () => exportImage("png"));
  document.getElementById("exportJpgBtn").addEventListener("click", () => exportImage("jpeg"));

  document.getElementById("shutdownBtn").addEventListener("click", async () => {
    try { await fetch("/api/shutdown", { method: "POST" }); } catch (_) {}
    document.body.innerHTML = `<div style="height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:#0b0d12;color:#eef0f4;font-family:sans-serif;text-align:center;padding:24px"><div style="font-size:32px">⏻</div><h2 style="font-size:18px;font-weight:700">Yora Paint dimatikan dengan aman</h2><p style="font-size:13px;color:#8b93a6">Kamu boleh menutup jendela ini.</p></div>`;
    setTimeout(() => { try { window.close(); } catch (_) {} }, 350);
  });

  // --- Keyboard Shortcuts ---
  window.addEventListener("keydown", e => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) {
      if (e.key === "Escape") document.activeElement.blur();
      return;
    }

    if (e.code === "Space") {
      spaceDown = true;
      overlayCanvas.style.cursor = "grab";
    }

    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "s") { e.preventDefault(); saveProjectFile(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "o") { e.preventDefault(); document.getElementById("projectFileInput").click(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); doRedo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "c") { e.preventDefault(); copySelectionOrLayer(false); return; }
    if ((e.ctrlKey || e.metaKey) && k === "x") { e.preventDefault(); copySelectionOrLayer(true); return; }
    if ((e.ctrlKey || e.metaKey) && k === "d") { e.preventDefault(); selection = null; renderOverlay(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "0") { e.preventDefault(); fitZoom(); return; }
    // Free Transform: Ctrl+T, Ctrl+Alt+T, atau Alt+T!
    if ((e.ctrlKey || e.metaKey || e.altKey) && k === "t") {
      e.preventDefault();
      setTool(activeTool === "transform" ? "move" : "transform");
      return;
    }
    if (e.key === "Enter" && activeTool === "transform") { setTool("move"); return; }
    if (e.key === "Escape") {
      if (!eraserFlyout.hidden) { closeEraserFlyout(); return; }
      if (!hexPickerPopover.hidden) { closeHexPicker(); return; }
      if (!styleModal.hidden) { styleModal.hidden = true; return; }
      if (!newProjModal.hidden) { newProjModal.hidden = true; return; }
      if (activeTool === "transform") { setTool("move"); return; }
      if (selection) { selection = null; renderOverlay(); return; }
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (selection) {
        clearSelectionPixels();
      } else {
        deleteSelectedLayer();
      }
      return;
    }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      const selList = getSelectedLayers();
      if (selList.length) {
        e.preventDefault();
        if (!e.repeat) pushUndo();
        const step = e.shiftKey ? 10 : 1;
        for (const l of selList) {
          if (e.key === "ArrowLeft") l.x -= step;
          else if (e.key === "ArrowRight") l.x += step;
          else if (e.key === "ArrowUp") l.y -= step;
          else if (e.key === "ArrowDown") l.y += step;
        }
        syncToolUI();
        scheduleRender();
      }
      return;
    }

    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (k === "v") setTool("move");
      else if (k === "m") setTool("select");
      else if (k === "g") setTool("bucket");
      else if (k === "d") setTool("gradient");
      else if (k === "b") setTool("brush");
      else if (k === "e") {
        if (e.shiftKey) setEraserMode(eraserMode === "magic" ? "eraser" : "magic", true);
        else setTool("eraser");
      }
      else if (k === "[" || k === "]") {
        const isBrush = activeTool === "brush";
        const isEraserBrush = activeTool === "eraser" && eraserMode === "eraser";
        if (isBrush || isEraserBrush) {
          const inp = document.getElementById(isBrush ? "brushSize" : "eraserSize");
          const out = document.getElementById(isBrush ? "brushSizeVal" : "eraserSizeVal");
          const cur = parseInt(inp.value, 10) || (isBrush ? 24 : 44);
          const delta = (cur >= 80 ? 12 : cur >= 20 ? 6 : 2) * (k === "]" ? 1 : -1);
          const minV = parseInt(inp.min, 10) || 1;
          const maxV = parseInt(inp.max, 10) || 240;
          const next = Math.max(minV, Math.min(maxV, cur + delta));
          inp.value = String(next);
          out.textContent = `${next}px`;
          renderOverlay();
        }
      }
      else if (k === "t") setTool("text");
      else if (k === "x") swapColors();
    }
  });

  window.addEventListener("keyup", e => {
    if (e.code === "Space") {
      spaceDown = false;
      setTool(activeTool);
    }
  });

  window.addEventListener("resize", fitZoom);

  // Boot!
  initProject(1280, 720, "#ffffff", { autosave: false });
  restoreAutosaveOnBoot().finally(() => loadCustomFonts());
})();
