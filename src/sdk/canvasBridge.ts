/**
 * Pure, decoupled Canvas & Binary Mask math engine.
 *
 * Zero DOM globals required for core calculations so every helper is
 * fast, deterministic, and unit-testable with `node:test`.
 */

import type {
  EditorHistoryEntry,
  LayerSpec,
  MaskBounds,
  NanoBananaAspectRatio,
  StudioLayer,
} from './nanoBananaTypes.ts';

const ASPECT_RATIO_CATALOG: ReadonlyArray<{
  label: NanoBananaAspectRatio;
  ratio: number;
}> = [
  { label: '1:1', ratio: 1 },
  { label: '5:4', ratio: 5 / 4 },
  { label: '4:5', ratio: 4 / 5 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '3:4', ratio: 3 / 4 },
  { label: '3:2', ratio: 3 / 2 },
  { label: '2:3', ratio: 2 / 3 },
  { label: '16:9', ratio: 16 / 9 },
  { label: '9:16', ratio: 9 / 16 },
  { label: '21:9', ratio: 21 / 9 },
];

/**
 * Maps arbitrary document dimensions to the closest supported
 * `gemini-nano-banana-3` aspect ratio string.
 */
export function computeClosestAspectRatio(
  width: number,
  height: number
): NanoBananaAspectRatio {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '4:3';
  }
  const target = width / height;
  let best = ASPECT_RATIO_CATALOG[0];
  let bestDelta = Math.abs(Math.log(target / best.ratio));
  for (let i = 1; i < ASPECT_RATIO_CATALOG.length; i++) {
    const candidate = ASPECT_RATIO_CATALOG[i];
    const delta = Math.abs(Math.log(target / candidate.ratio));
    if (delta < bestDelta) {
      best = candidate;
      bestDelta = delta;
    }
  }
  return best.label;
}

/**
 * Builds the coordinate-locked raster layer decomposition prompt
 * recommended for `gemini-nano-banana-3` on `v1beta`.
 */
export function buildDecomposePrompt(layers: LayerSpec[]): string {
  const safeLayers = layers.slice(0, 6);
  const numbered = safeLayers
    .map(
      (layer, idx) =>
        `Layer ${idx} (${layer.name}): ${layer.description}${
          idx === 0
            ? ' — render as a complete, cleanly inpainted full-canvas opaque background with all foreground objects removed.'
            : ' — render as a full-canvas transparent RGBA PNG cutout keeping exact original pixel coordinates, perspective, and scale.'
        }`
    )
    .join('\n');

  return [
    `Decompose this photograph into exactly ${safeLayers.length} full-canvas raster layers in strict back-to-front z-order.`,
    `Keep every layer aligned to the exact original pixel coordinates and scale of the input frame so stacking Layers 0..${safeLayers.length - 1} reconstructs the original scene cleanly.`,
    numbered,
  ].join('\n\n');
}

export interface BinaryMaskExtractionResult {
  /** Strict 1-bit RGBA output buffer (#FFFFFF = edit, #000000 = preserve) */
  binaryRgba: Uint8ClampedArray;
  editedPixelCount: number;
  totalPixels: number;
  coveragePercent: number;
  bounds: MaskBounds | null;
}

/**
 * Converts user-painted rubylith stroke pixels (any alpha >= alphaThreshold)
 * into a strict 1-bit binary mask RGBA buffer required by Nano Banana 3's
 * hard mask editing (`reference_type: "mask"`):
 *   - Painted pixels -> solid white (255, 255, 255, 255) = edit region
 *   - Unpainted pixels -> solid black (0, 0, 0, 255) = preserved region
 */
export function extractBinaryMaskPixels(
  strokeRgba: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 24
): BinaryMaskExtractionResult {
  const totalPixels = width * height;
  const binaryRgba = new Uint8ClampedArray(totalPixels * 4);
  let editedPixelCount = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const alpha = strokeRgba[idx + 3] ?? 0;
      const isEdit = alpha >= alphaThreshold;

      if (isEdit) {
        binaryRgba[idx] = 255;
        binaryRgba[idx + 1] = 255;
        binaryRgba[idx + 2] = 255;
        binaryRgba[idx + 3] = 255;
        editedPixelCount++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      } else {
        binaryRgba[idx] = 0;
        binaryRgba[idx + 1] = 0;
        binaryRgba[idx + 2] = 0;
        binaryRgba[idx + 3] = 255;
      }
    }
  }

  const coveragePercent =
    totalPixels > 0 ? Number(((editedPixelCount / totalPixels) * 100).toFixed(1)) : 0;

  return {
    binaryRgba,
    editedPixelCount,
    totalPixels,
    coveragePercent,
    bounds: editedPixelCount > 0 ? { minX, minY, maxX, maxY } : null,
  };
}

/**
 * Inverts a rubylith stroke RGBA buffer in-place style (returns new buffer)
 * so white/edited and black/preserved regions flip cleanly.
 */
export function invertMaskStrokeRgba(
  strokeRgba: Uint8ClampedArray,
  alphaThreshold = 24,
  overlayColor: [number, number, number, number] = [224, 82, 82, 255]
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(strokeRgba.length);
  for (let i = 0; i < strokeRgba.length; i += 4) {
    const isPainted = (strokeRgba[i + 3] ?? 0) >= alphaThreshold;
    if (!isPainted) {
      out[i] = overlayColor[0];
      out[i + 1] = overlayColor[1];
      out[i + 2] = overlayColor[2];
      out[i + 3] = overlayColor[3];
    } else {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
    }
  }
  return out;
}

/**
 * Edge-connected flood-fill studio white-backdrop remover.
 *
 * Removes pure/near-white studio background connected to the outer edges
 * without punching holes into bright interior details (e.g. latte art foam,
 * ceramic rims, or sketchbook paper pages). Optionally removes interior
 * ultra-bright pure-white fenestrations (for botanical leaves).
 */
export function removeStudioWhiteBackground(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: {
    threshold?: number;
    featherBand?: number;
    maxChroma?: number;
    removeInteriorPureWhite?: boolean;
  } = {}
): Uint8ClampedArray {
  const threshold = options.threshold ?? 232;
  const featherBand = options.featherBand ?? 24;
  const maxChroma = options.maxChroma ?? 20;
  const removeInteriorPureWhite = options.removeInteriorPureWhite ?? false;

  const out = new Uint8ClampedArray(rgba);
  const visited = new Uint8Array(width * height);
  const bgMask = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const isNearWhite = (pixelIndex: number, minVal: number, chromaLimit: number) => {
    const i = pixelIndex * 4;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    return minC >= minVal && maxC - minC <= chromaLimit;
  };

  const enqueue = (x: number, y: number) => {
    const p = y * width + x;
    if (visited[p]) return;
    if (isNearWhite(p, threshold - featherBand, maxChroma + 6)) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    bgMask[p] = 1;
    const x = p % width;
    const y = (p - x) / width;

    if (x > 0) enqueue(x - 1, y);
    if (x < width - 1) enqueue(x + 1, y);
    if (y > 0) enqueue(x, y - 1);
    if (y < height - 1) enqueue(x, y + 1);
  }

  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    const chroma = maxC - minC;

    if (bgMask[p]) {
      if (minC >= threshold && chroma <= maxChroma) {
        out[i + 3] = 0;
      } else {
        // Soft anti-aliased edge transition to eliminate white/gray haloing
        const t = Math.max(0, Math.min(1, (threshold - minC) / featherBand));
        out[i + 3] = Math.round(t * t * 255);
      }
    } else if (removeInteriorPureWhite && minC >= 246 && chroma <= 8) {
      out[i + 3] = 0;
    }
  }

  return out;
}

/**
 * Reorders a layer array cleanly without mutating the source array.
 * Layers are stored bottom-to-top (index 0 = background, length-1 = top).
 */
export function reorderLayers(
  layers: StudioLayer[],
  layerId: string,
  direction: 'up' | 'down'
): StudioLayer[] {
  const index = layers.findIndex((l) => l.id === layerId);
  if (index === -1) return layers;

  const targetIndex = direction === 'up' ? index + 1 : index - 1;
  if (targetIndex < 0 || targetIndex >= layers.length) return layers;

  const next = [...layers];
  const [moved] = next.splice(index, 1);
  next.splice(targetIndex, 0, moved);
  return next;
}

/**
 * Top-down hit testing for Photoshop Auto-Select Layer picking.
 * Checks visible, unlocked layers from top (layers.length - 1) down to bottom (0).
 */
export function hitTestLayers(
  layers: StudioLayer[],
  docX: number,
  docY: number,
  sampleAlpha?: (layer: StudioLayer, localX: number, localY: number) => number
): StudioLayer | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (!layer.visible || layer.locked || !layer.imageUrl) continue;

    const scaledW = layer.width * layer.scale;
    const scaledH = layer.height * layer.scale;
    if (
      docX >= layer.x &&
      docX <= layer.x + scaledW &&
      docY >= layer.y &&
      docY <= layer.y + scaledH
    ) {
      if (sampleAlpha) {
        const localX = (docX - layer.x) / layer.scale;
        const localY = (docY - layer.y) / layer.scale;
        if (sampleAlpha(layer, localX, localY) >= 24) {
          return layer;
        }
      } else {
        return layer;
      }
    }
  }
  return null;
}

export function clampLayerScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Number(Math.max(0.15, Math.min(3.0, scale)).toFixed(2));
}

export function pushHistorySnapshot(
  history: EditorHistoryEntry[],
  currentIndex: number,
  entry: EditorHistoryEntry,
  maxEntries = 30
): { history: EditorHistoryEntry[]; index: number } {
  const truncated = history.slice(0, currentIndex + 1);
  const next = [...truncated, entry];
  if (next.length > maxEntries) {
    next.shift();
  }
  return { history: next, index: next.length - 1 };
}

/**
 * Strips optional data URL prefix and validates clean base64 payload.
 */
export function stripBase64Prefix(input: string): string {
  const trimmed = input.trim();
  const markerIndex = trimmed.indexOf('base64,');
  if (markerIndex !== -1) {
    return trimmed.slice(markerIndex + 7).replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}
