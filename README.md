<div align="center">

# 🎨 Yora Paint

**Zero-dependency local image & thumbnail editor built for YouTube Shorts and Long-Form covers.**

![Version](https://img.shields.io/badge/version-v1.13-38BDF8?style=for-the-badge&labelColor=0B132B)
![Dependencies](https://img.shields.io/badge/dependencies-zero-10b981?style=for-the-badge&labelColor=0B132B)
![Engine](https://img.shields.io/badge/Canvas-HTML5_2D_60FPS-f59e0b?style=for-the-badge&labelColor=0B132B)
![Runtime](https://img.shields.io/badge/Node.js-18+-10b981?style=for-the-badge&logo=node.js&logoColor=white&labelColor=0B132B)
![License](https://img.shields.io/badge/license-MIT-38BDF8?style=for-the-badge&labelColor=0B132B)

</div>

<p align="center">
  <img src="preview.png" alt="Yora Paint Preview" width="100%" />
  <br />
  <sub><em>UI preview snapshot (v1.8.1). Current release on this branch is <strong>v1.13</strong>.</em></sub>
</p>

---

## ✨ Features

- **Zero-Dependency Local Server**: Runs purely on Node.js built-in modules (`http`, `fs`, `path`, `child_process`) — no `npm install`, no build step, and works fully offline on `http://localhost:3458`.
- **One-Click Canvas Presets**: Start instantly with **9:16 Thumbnail Shorts (1080×1920)**, **16:9 Video Panjang (1280×720)**, or **1:1 Kotak (1080×1080)**, with White (`#FFFFFF`), Transparent, or Dark (`#111216`) initial backgrounds.
- **Drag & Drop + Clipboard Import**: Drop images straight onto the canvas or paste directly from OS clipboard (`Ctrl+V`) as new layers.
- **Pure-DOM Free Transform (`Ctrl+T`)**: Handles remain visible and draggable even outside canvas boundaries, with Lock Ratio (hold `Shift` to toggle temporarily), Smart Snap Guides (hold `Alt` to disable), rotation, and arrow-key nudging (`1px` / `Shift+10px`).
- **Draggable Floating Layer Styles (`fx Style`)**:
  - **Background Kotak (Label Teks)**: High-contrast pill/box behind text with customizable HEX color, opacity, X/Y padding, and corner radius.
  - **Stroke (Outline)**: Size, HEX color, and opacity.
  - **Drop Shadow**: HEX color, opacity, angle, distance, and blur.
- **Full Layer Workflow**: Multi-select layers (`Ctrl` / `Shift` + Click), drag-and-drop reordering, 10 blend modes (`Normal`, `Multiply`, `Screen`, `Overlay`, `Darken`, `Lighten`, `Soft Light`, `Hard Light`, `Difference`, `Color`), Opacity (`0–100%`), Blur (`0–40px`), duplicate, and delete.
- **Built-in Editing Tools**: Move, Free Transform, Rectangle Select (Copy/Cut/Paste/Fill/Clear), Paint Bucket (with tolerance), Gradient (Linear/Radial + transparent end), **Brush Tool** (size, softness, anti-stacking opacity buffer, `Shift` straight-line lock), Soft Eraser, **Magic Eraser** (flood-erase with tolerance, Contiguous/Global toggle & anti-aliased edge smoothing), Inline Text Editor, and custom HEX Color Picker with Eyedropper (`💉`).
- **Smooth Zoom & Canvas Scrollbars**: Custom `#0B132B` / `#38BDF8` horizontal & vertical scrollbars when zoomed in, wheel vertical scroll, `Shift+Scroll` / 2D trackpad horizontal scroll, `Space+Drag` panning, and `Ctrl+Scroll` zoom-to-cursor.
- **Local Custom Fonts**: Drop `.ttf`, `.otf`, `.woff`, or `.woff2` files into `fonts/`, hit refresh (`↻`), and use them right away (served with browser caching).
- **AI Cut-Out (ISNet-anime, local)**: Select a raster layer and click **Cut-Out AI** to create a non-destructive character cut-out layer directly above it while hiding the original. Inference runs lazily in a Web Worker with ONNX Runtime Web (WebGPU first, automatic WASM fallback; single-thread WASM when the local server is not cross-origin isolated). Requires local files that are intentionally not committed to Git: `models/isnetis.onnx` and `public/vendor/onnxruntime-web/`.
- **Project Save/Load + Autosave**: Save editable projects as `.yorapaint` JSON (`schemaVersion: 1`) with canvas size/background, raster PNG data, text properties, transforms, opacity, effects, visibility, and layer order. The latest project also autosaves to IndexedDB (debounced, raster layers stored as PNG blobs) and is restored automatically on refresh; choosing a new canvas preset replaces the autosave.
- **Upscale 2× (upscayl-bin, local)**: Select a raster layer and click **Upscale 2×** to create a non-destructive doubled-resolution layer directly above it while preserving its visual position, size, rotation, and opacity; the original is hidden. Requires local `tools/upscayl/upscayl-bin.exe` plus `tools/upscayl/models/realesr-animevideov3-x2.param/.bin` (not committed to Git). Only one upscale job runs at a time, with conservative 128px tiles and single-process threading for 4 GB Vulkan GPUs.
- **Quick Export**: Export directly to **PNG** or **JPG** from the topbar. PNG export is losslessly optimized with local `tools/oxipng/oxipng.exe` (`-o 2 --strip safe`) when available, with automatic fallback to the original PNG and a toast showing before/after size. Exports over YouTube's 2 MB thumbnail limit get a lightweight warning.

---

## 🚀 Quick Start

### Prerequisites
- **[Node.js 18+](https://nodejs.org/)** (no packages to install)

### Run on Windows (Recommended)
1. Clone or download this repository:
   ```bash
   git clone https://github.com/yoratsuki/yora-paint.git
   cd yora-paint
   ```
2. Launch using any of these options:
   - **Desktop App Window (Silent):** Double-click **`Yora Paint.vbs`** — starts the server silently and opens Chrome/Edge in standalone app mode with an isolated `chrome-profile/`.
   - **Batch Launcher:** Double-click **`start.bat`**.
   - **Desktop Shortcut:** Double-click **`Buat Shortcut Desktop.vbs`** once to create a Desktop shortcut using the official `yora-paint.ico`.
3. When done, click the **Power (`⏻`)** button in the topbar to shut down the local server cleanly.

### Run via Terminal (Any OS)
```bash
node server.js
```
Then open **`http://localhost:3458`** in your browser.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `V` | Move / Geser Layer |
| `Ctrl+T` / `Alt+T` | Free Transform (`Enter` to apply) |
| `M` | Rectangle Select |
| `G` | Paint Bucket |
| `D` | Gradient Tool |
| `B` | Brush Tool (hold `Shift` while dragging for straight line) |
| `E` / `Shift+E` | Eraser Tool / switch between Eraser & Magic Eraser (right-click icon for flyout menu) |
| `[` / `]` | Decrease / increase Brush or Eraser size |
| `T` | Text Tool (`Ctrl+Enter` or `Esc` to finish inline edit) |
| `X` | Swap foreground & background colors |
| `Ctrl+S` | Save project (`.yorapaint`) |
| `Ctrl+O` | Open project (`.yorapaint`) |
| `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | Undo / Redo |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy / Cut / Paste selection or layer |
| `Ctrl+D` | Deselect |
| `Ctrl+0` | Fit canvas to viewport |
| `Scroll` / `Shift+Scroll` | Scroll canvas vertically / horizontally when zoomed in |
| `Ctrl+Scroll` | Zoom to cursor |
| `Arrow Keys` / `Shift + Arrow` | Nudge selected layer (`1px` / `10px`) |
| `Alt` (hold while dragging) | Temporarily disable auto-snap |
| `Shift` (hold while resizing) | Temporarily toggle Lock Ratio |
| `Space` (hold) | Pan canvas |
| `Delete` / `Backspace` | Clear selected area or delete selected layer |
| `Esc` | Cancel / close active mode |

---

## 🔤 Custom Fonts

1. Click **`Font`** in the topbar (opens the local `fonts/` folder).
2. Copy any `.ttf`, `.otf`, `.woff`, or `.woff2` files into `fonts/`.
3. Click **`↻`** next to the `Font` button to reload the font list.

> Local font files inside `fonts/` are ignored by git so personal/licensed fonts won't be committed.

---

## 📁 Project Structure

```text
yora-paint/
├── server.js                  # Zero-dependency HTTP server (127.0.0.1:3458)
├── public/
│   ├── index.html             # App shell, toolbars, modals & HEX picker UI
│   ├── style.css              # Styling & layout
│   ├── app.js                 # Canvas engine, layers, tools & shortcuts
│   ├── ai-worker.js            # Lazy ISNet-anime inference worker (local model/vendor files)
│   └── favicon.ico            # Browser favicon
├── fonts/                     # Drop local custom fonts here (.gitkeep tracked)
├── Yora Paint.vbs             # Silent Windows launcher (Chrome/Edge app mode)
├── Buat Shortcut Desktop.vbs  # Creates Desktop shortcut with icon
├── start.bat                  # Simple Windows batch launcher
├── yora-paint.ico             # Official Windows app icon
└── preview.png                # README screenshot
```

### Local API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/ping` | Health check & app version (`1.13`) |
| `GET` | `/api/fonts` | List available fonts in `fonts/` |
| `POST` | `/api/open-fonts` | Open local `fonts/` folder in OS file manager |
| `POST` | `/api/optimize-png` | Optimize a PNG body with local oxipng (40 MB limit, 90s timeout) |
| `POST` | `/api/upscale-layer` | Upscale a PNG body 2× with local upscayl-bin (40 MB limit, 90s timeout, one job at a time) |
| `POST` | `/api/shutdown` | Gracefully stop the local server |

---

## 📄 License

Distributed under the [MIT License](LICENSE) © 2026 Yora.
