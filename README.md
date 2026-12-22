<div align="center">

# 🎨 Yora Paint

**A snappy, lightweight local image & thumbnail editor crafted for YouTube Shorts and Long-Form covers.**

![Version](https://img.shields.io/badge/version-v1.8.1-06b6d4?style=for-the-badge)
![Engine](https://img.shields.io/badge/Canvas-HTML5_2D_60FPS-f59e0b?style=for-the-badge)
![Runtime](https://img.shields.io/badge/Node.js-18+-10b981?style=for-the-badge&logo=node.js&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-10b981?style=for-the-badge)

</div>

![Yora Paint Preview](preview.png)

## ✨ Features

- **One-Click Canvas Presets**: Ready-to-use **9:16 Shorts (1080×1920)**, **16:9 YouTube Thumbnail (1280×720)**, and **1:1 Square (1080×1080)** presets + direct OS clipboard paste (`Ctrl+V`).
- **Draggable Floating Layer Styles (`fx Style`)**:
  - **Text Background / Label Box**: High-contrast pill/box behind text with customizable HEX color, padding X/Y, corner radius, and opacity.
  - **Outline Stroke & Drop Shadow**: Edit live while keeping the canvas completely visible.
- **Pure-DOM Free Transform (`Ctrl+T`)**: Handles remain visible and draggable even outside canvas bounds, with Smart Snap Guides and arrow-key nudging (`1px` / `Shift+10px`).
- **Multi-Layer Tools**: Multi-select layers (`Ctrl`/`Shift+Click`), drag-and-drop layer reordering, Opacity & Blur sliders, Paint Bucket, Gradient, Rectangle Select, Soft Eraser, and custom HEX Color Picker with Eyedropper (`💉`).
- **Local Fonts**: Drop `.ttf`/`.otf` files into `fonts/` and use them immediately.

## 🚀 Quick Start (Windows)

1. Install **[Node.js 18+](https://nodejs.org/)**.
2. Download or clone this repository.
3. Double-click **`Yora Paint.vbs`** (silent desktop window) or run `node server.js` and open `http://localhost:3458`.

## 📄 License

MIT License © 2026 Yora
