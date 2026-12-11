# ChromaLayer Studio — Flat Image to Editable PSD with Nano Banana 3

Turn any flat raster photograph into an editable multi-layer `.psd` document directly in your browser. Built with a classic 3-column desktop workstation layout (**Warm Obsidian & Saffron Amber** theme), an HTML5 2D Canvas compositor, a 1-bit Binary Mask painting engine, genuine Adobe `.psd` export (`ag-psd`), and a cleanly encapsulated **`gemini-nano-banana-3` Interactions API (`v1beta`)** SDK designed for developers to fork and customize.

---

## Key Capabilities

- **Classic 3-Column Studio Workstation**: Left vertical tool dock (`V`, `M`, `B`, `E`, `W`, `H`, `Z`, `Q`), center pixel-ruler multi-layer canvas with floating Contextual Task Bar, and right docked Properties / Split Plan / History / Layers panels.
- **5-Layer Raster Decomposition (`gemini-nano-banana-3`)**: Sends a flat image plus an editable 3–6 layer plan to the `v1beta` Interactions API to receive Layer 0 (cleanly inpainted opaque background) and Layers 1..N (transparent RGBA cutouts at locked coordinates).
- **1-Bit Binary Mask Painting & Hard Mask Editing**: Paint with the Rubylith Mask Brush (`B`) or Marquee (`M`), preview the exact `#FFFFFF` (edit) / `#000000` (preserve) binary mask channel, and send paired `image_metadata` annotations (`base_image` + `mask`) to `gemini-nano-banana-3`.
- **Real Adobe `.PSD` Export**: Exports every layer's name, z-order, visibility, blend mode, opacity, scale, and `(x, y)` coordinates into a genuine Photoshop `.psd` file via `ag-psd`.
- **Zero-Friction Online Demo Presets**: Ships with a 5-layer pre-split Studio Desk scene (drag the Vintage Camera or Terracotta Mug immediately to expose the sunlit oak desk underneath) plus a flat Tokyo Café photo ready for live API decomposition.

---

## Live Smoke Test Screenshots (fal.ai `google/nano-banana-3/edit`)

End-to-end live verification in Chromium against `https://queue.fal.run/google/nano-banana-3/edit` (`0` console errors):

| Step | Milestone | Live Capture |
| --- | --- | --- |
| **1** | **Flat Single-Layer Input** (`tokyo-cafe-ao.jpg`, `1200 × 900px`, 1 layer) | ![Flat Tokyo Cafe](docs/screenshots/01_flat_tokyo_cafe.jpg) |
| **2** | **Live 5-Layer RGBA Split** (`72.1s`, locked inpainted background + 4 transparent cutouts) | ![Live 5-Layer Split](docs/screenshots/02_live_fal_split_layers.jpg) |
| **3** | **Drag Foreground & Expose Inpainted Background** (`Sage Commuter Bicycle` dragged to `X: 312, Y: -90`) | ![Drag Foreground Reveal BG](docs/screenshots/03_live_drag_foreground_reveal_bg.jpg) |
| **4** | **Paint 1-Bit Binary Mask** (`4.4%` white edit region + real-time B/W mask channel preview) | ![Paint Binary Mask](docs/screenshots/04_live_fal_binary_mask_paint.jpg) |
| **5** | **Live `mask_url` Hard-Mask Edit** (`19.0s`, sunflower stand + fairy lights added as non-destructive layer #6) | ![Live Binary Mask Edit](docs/screenshots/05_live_fal_binary_mask_edit.jpg) |

---

## Project Architecture (Fork-Friendly)

```text
├── server.ts                      # Express API proxy (/api/nano-banana/*) + Vite middleware
├── src/
│   ├── sdk/
│   │   ├── nanoBananaTypes.ts     # Framework-agnostic request/response & StudioLayer contracts
│   │   ├── nanoBananaServer.ts    # Clean server-side gemini-nano-banana-3 Interactions API (v1beta) client
│   │   ├── nanoBananaClient.ts    # Browser-side typed fetch wrapper (zero SDK/key leakage)
│   │   ├── canvasBridge.ts        # Pure, unit-tested binary mask, hit-test & flood-fill matting math
│   │   ├── canvasBridge.test.ts   # Deterministic node:test unit suite
│   │   └── psdExporter.ts         # Browser-native Adobe .psd & flattened .png exporter
│   ├── hooks/
│   │   └── useNanoBananaEditor.ts # Complete reusable React hook for Canvas + Mask + History + API
│   ├── data/
│   │   └── presetScenes.ts        # Bundled studio presets + edge-connected cutout preprocessor
│   └── components/
│       ├── DemoShowcaseBanner.tsx # 15-second silent 60fps HD workflow preview banner
│       ├── TopMenuBar.tsx         # Menu bar + contextual Tool Options bar
│       ├── LeftToolDock.tsx       # Vertical Photoshop-style tool dock + B/W mask swatches
│       ├── CanvasWorkspace.tsx    # 2D Canvas compositor, rulers, transform handles & mask bar
│       └── RightInspectorPanels.tsx # Properties, Split Plan, History & Layers stack
```

---

## Quick Start & Self-Hosting (BYOK via Server `.env`)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure **either** a fal.ai Nano Banana 3 key (`FAL_KEY`, endpoint `google/nano-banana-3/edit`) **or** a billing-enabled Gemini API key (`GEMINI_API_KEY`) on the server (never expose API keys to client bundles):
   ```bash
   cp .env.example .env
   # Option A (fal.ai):   FAL_KEY="your-fal-ai-api-key"
   # Option B (Google):   GEMINI_API_KEY="your-paid-gemini-api-key"
   ```
   > **Note**: When `FAL_KEY` is set, `NanoBananaServerClient` routes decomposition (`limit_generations: false`) and binary mask edits (`mask_url`) to `https://queue.fal.run/google/nano-banana-3/edit` and converts returned media URLs server-side to avoid canvas CORS tainting. Otherwise it uses Google GenAI's `v1beta` Interactions API (`gemini-nano-banana-3`).
3. Run unit tests & start the dev server on port `3000`:
   ```bash
   npm test
   npm run dev
   ```

---

## SDK & Hook Usage Examples

### Server-Side Layer Decomposition (`src/sdk/nanoBananaServer.ts`)

```ts
import { NanoBananaServerClient } from './src/sdk/nanoBananaServer';

const nb3 = new NanoBananaServerClient({
  falKey: process.env.FAL_KEY,
  geminiApiKey: process.env.GEMINI_API_KEY,
});

const result = await nb3.decomposeLayers({
  imageBase64,
  mimeType: 'image/png',
  aspectRatio: '4:3',
  imageSize: '1K',
  layers: [
    { name: 'Inpainted BG', description: 'Clean empty wooden desk', kind: 'background' },
    { name: 'Vintage Camera', description: 'Matte black 35mm camera', kind: 'foreground' },
  ],
});
```

### Server-Side Hard Binary Mask Edit (`src/sdk/nanoBananaServer.ts`)

```ts
const edited = await nb3.editWithBinaryMask({
  baseImageBase64,
  baseMimeType: 'image/png',
  maskImageBase64, // Exact same dimensions: #FFFFFF = edit, #000000 = preserve
  prompt: 'Replace the terracotta mug with a frosted glass of iced matcha',
  aspectRatio: '4:3',
  imageSize: '1K',
});
```

---

## 技术复盘：前端 Canvas 如何优雅对接 Nano Banana 3 的拆图层与 Binary Mask 接口

在把 `gemini-nano-banana-3` 的 `v1beta` Interactions API 接入浏览器端 Photoshop 工作台时，我们重点解决了三个直接决定体验上限的工程问题：

### 1. 全画布坐标锁定与零偏移分层（Coordinate-Locked Full-Canvas Layers）
早期做图像拆层很容易陷入“先裁剪 bbox 再贴回 Canvas”的误区，结果模型输出比例稍有偏差就会导致前景与背景错位、边缘重影。
在 `NanoBananaServerClient.decomposeLayers` 中，我们采用三条约束：
- **统一宽高比映射**：通过 `computeClosestAspectRatio(width, height)` 将任意上传图映射到模型原生支持的 `aspect_ratio` 枚举；
- **省略 `response_format.background`**：这是 `v1beta` 接口的关键细节——显式传 `background: "transparent"` 会连同 Layer 0 一起抠空；省略它并配合 `thinking_level: "high"` 与有序 Layer 描述，模型会稳定输出 **Layer 0 = 完整补全的不透明背景**，**Layer 1..N = 与原画布同坐标的透明 RGBA PNG**；
- **像素级 Alpha 命中测试**：在前端 `CanvasWorkspace` 中为每个图层维护一张轻量 `256px` Alpha 采样画布（`hitTestLayers`），用户在 Canvas 上直接点击任意物体时，穿透透明区域自动选中最顶层不透明物体（Photoshop Auto-Select 体验），拖拽即刻露出下方完整补全的 Layer 0。

### 2. 平滑笔刷到严格 1-Bit Binary Mask 的无损桥接
用户在前端画遮罩需要柔和直观的 Photoshop Rubylith 红色半透明反馈，但 `gemini-nano-banana-3` 的 Hard Mask 接口（`annotations: [{ type: "image_metadata", reference_type: "mask" }]`）要求一张与底图**完全同分辨率的二值 PNG**（纯白 `#FFFFFF` = 修改区域，纯黑 `#000000` = 严格保留区域），抗锯齿灰边或半透明像素会引发边界伪影。
我们的解法是**双轨缓冲 + 纯函数阈值提取**：
- 前端维护一块与文档像素严格 `1:1` 对齐的离屏 `maskCanvasRef`，笔刷绘制/橡皮擦/矩形选区全部作用于该画布；
- `extractBinaryMaskPixels` 在导出发送前将所有 `alpha >= 24` 的像素强制二值化为 `(255, 255, 255, 255)`，其余归零为 `(0, 0, 0, 255)`，同时在右侧 Properties 面板实时渲染 B/W 缩略图与覆盖率百分比，让开发者和设计师“所见即所发”。

### 3. 解耦架构：纯函数内核 + Hook 桥接 + 服务端代理
为了让其他开发者可以轻松 Fork 二改，整个工程严格按三层切分：
1. **纯逻辑层 (`src/sdk/canvasBridge.ts`)**：不依赖任何 DOM/React API，包含宽高比映射、二值遮罩提取、反选、边缘洪泛抠图与图层命中计算，直接用 `node:test` 在毫秒级跑完回归测试；
2. **状态编排 Hook (`src/hooks/useNanoBananaEditor.ts`)**：统一管理图层树、Undo/Redo 历史栈、离屏 Mask 缓冲和 `.psd` 导出，UI 组件保持纯粹受控渲染；
3. **服务端安全代理 (`server.ts` + `src/sdk/nanoBananaServer.ts`)**：`@google/genai >= 3.8.0` 的 `v1beta` 客户端与 `GEMINI_API_KEY` 严格隔离在服务端，配合请求体尺寸、MIME 白名单校验和错误码透传，既满足生产安全规范，也方便 Fork 后一键通过 `.env` 接入自有 Key。
