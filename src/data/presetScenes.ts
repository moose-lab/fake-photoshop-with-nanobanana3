/**
 * Bundled high-fidelity photographic presets for the Online Demo.
 *
 * Asset 1 (`studio-desk-scene.psd`) ships a real sunlit oak desk backdrop plus
 * 4 studio-shot objects that are edge-flood-matted on the client into crisp
 * RGBA transparent layers — enabling immediate interactive dragging to expose
 * the inpainted background underneath, binary mask painting, and `.psd` export.
 */

import { removeStudioWhiteBackground } from '../sdk/canvasBridge';
import type { LayerSpec, StudioLayer } from '../sdk/nanoBananaTypes';

export const PRESET_ASSETS = {
  deskBg: '/src/assets/images/sample_desk_bg_1796916158434.jpg',
  deskCamera: '/src/assets/images/sample_desk_camera_1796916171149.jpg',
  deskCoffee: '/src/assets/images/sample_desk_coffee_1796916161738.jpg',
  deskPlant: '/src/assets/images/sample_desk_plant_1796916159778.jpg',
  deskNotebook: '/src/assets/images/sample_desk_notebook_1796916164179.jpg',
  cafeFlat: '/src/assets/images/sample_cafe_flat_1796916165696.jpg',
} as const;

export interface PresetSceneDefinition {
  id: 'studio-desk' | 'tokyo-cafe';
  name: string;
  filename: string;
  subtitle: string;
  width: number;
  height: number;
  thumbnailUrl: string;
  hasPreSplitDemo: boolean;
  defaultLayerSpecs: LayerSpec[];
}

export const PRESET_SCENES: PresetSceneDefinition[] = [
  {
    id: 'studio-desk',
    name: 'Studio Desk Still Life',
    filename: 'studio-desk-scene.psd',
    subtitle: '5 Pre-Split RGBA Layers · Drag Camera or Coffee',
    width: 1200,
    height: 900,
    thumbnailUrl: PRESET_ASSETS.deskBg,
    hasPreSplitDemo: true,
    defaultLayerSpecs: [
      {
        name: 'Oak Desk (Inpainted BG)',
        description: 'Empty sunlit warm oak desk and plaster studio wall with window light',
        kind: 'background',
      },
      {
        name: 'Linen Sketchbook & Pen',
        description: 'Oatmeal linen hardcover sketchbook with brushed brass pen on the left',
        kind: 'foreground',
      },
      {
        name: 'Monstera Ceramic Pot',
        description: 'Sculptural green monstera plant in matte cream stoneware pot on the right',
        kind: 'foreground',
      },
      {
        name: 'Terracotta Latte Mug',
        description: 'Handmade terracotta ceramic mug filled with latte art in foreground right',
        kind: 'foreground',
      },
      {
        name: 'Vintage Rangefinder Camera',
        description: 'Matte black and brushed brass 35mm rangefinder camera in center foreground',
        kind: 'foreground',
      },
    ],
  },
  {
    id: 'tokyo-cafe',
    name: 'Tokyo Café Storefront',
    filename: 'tokyo-cafe-ao.jpg',
    subtitle: 'Flat Editorial Photo · Ready for Nano Banana 3 Split',
    width: 1200,
    height: 900,
    thumbnailUrl: PRESET_ASSETS.cafeFlat,
    hasPreSplitDemo: false,
    defaultLayerSpecs: [
      {
        name: 'Cedar Storefront (Inpainted BG)',
        description: 'Empty cedar wood coffee shop facade, window, and stone sidewalk',
        kind: 'background',
      },
      {
        name: 'Sage Commuter Bicycle',
        description: 'Sage-green bicycle parked in front of the cedar wood wall',
        kind: 'foreground',
      },
      {
        name: 'Chalkboard Menu Stand',
        description: 'Hand-lettered black chalkboard A-frame menu stand on the sidewalk',
        kind: 'foreground',
      },
      {
        name: 'Potted Fern & Planters',
        description: 'Dark glazed ceramic fern pot and small succulent pot next to doorway',
        kind: 'foreground',
      },
      {
        name: 'Overhanging Foliage & Shadows',
        description: 'Upper-left tree branch leaves and warm afternoon cast sunlight shadows',
        kind: 'lighting',
      },
    ],
  },
];

const cutoutCache = new Map<string, string>();

function loadRawImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Unable to load asset ${src}`));
    img.src = src;
  });
}

/**
 * Converts a studio white-backdrop JPEG object into a clean, cached
 * transparent PNG data URL using edge-connected flood-fill matting.
 */
export async function getMattedCutoutUrl(
  src: string,
  options: {
    removeInteriorPureWhite?: boolean;
    maxDim?: number;
    threshold?: number;
    featherBand?: number;
  } = {}
): Promise<string> {
  const threshold = options.threshold ?? 232;
  const featherBand = options.featherBand ?? 22;
  const cacheKey = `${src}::${options.removeInteriorPureWhite ? '1' : '0'}::${threshold}`;
  const cached = cutoutCache.get(cacheKey);
  if (cached) return cached;

  const img = await loadRawImage(src);
  const maxDim = options.maxDim ?? 560;
  const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * ratio));
  const h = Math.max(1, Math.round(img.naturalHeight * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;

  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const matted = removeStudioWhiteBackground(imageData.data, w, h, {
    threshold,
    featherBand,
    maxChroma: 20,
    removeInteriorPureWhite: options.removeInteriorPureWhite ?? false,
  });

  const outData = new ImageData(new Uint8ClampedArray(matted), w, h);
  ctx.putImageData(outData, 0, 0);
  const dataUrl = canvas.toDataURL('image/png');
  cutoutCache.set(cacheKey, dataUrl);
  return dataUrl;
}

/**
 * Loads the 5 pre-separated studio layers for the interactive Desk Scene.
 */
export async function buildStudioDeskLayers(): Promise<StudioLayer[]> {
  const [notebookUrl, plantUrl, coffeeUrl, cameraUrl] = await Promise.all([
    getMattedCutoutUrl(PRESET_ASSETS.deskNotebook, {
      removeInteriorPureWhite: false,
      threshold: 230,
    }),
    getMattedCutoutUrl(PRESET_ASSETS.deskPlant, {
      removeInteriorPureWhite: true,
      threshold: 234,
    }),
    getMattedCutoutUrl(PRESET_ASSETS.deskCoffee, {
      removeInteriorPureWhite: false,
      threshold: 214,
      featherBand: 28,
    }),
    getMattedCutoutUrl(PRESET_ASSETS.deskCamera, {
      removeInteriorPureWhite: false,
      threshold: 228,
    }),
  ]);

  return [
    {
      id: 'layer-bg',
      name: 'Oak Desk (Inpainted BG)',
      kind: 'background',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 0,
      y: 0,
      scale: 1,
      imageUrl: PRESET_ASSETS.deskBg,
      width: 1200,
      height: 900,
    },
    {
      id: 'layer-notebook',
      name: 'Linen Sketchbook & Pen',
      kind: 'foreground',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 68,
      y: 500,
      scale: 1,
      imageUrl: notebookUrl,
      width: 385,
      height: 385,
      dropShadow: {
        offsetX: 12,
        offsetY: 18,
        blur: 24,
        color: 'rgba(26, 17, 9, 0.34)',
      },
    },
    {
      id: 'layer-plant',
      name: 'Monstera Ceramic Pot',
      kind: 'foreground',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 752,
      y: 266,
      scale: 1,
      imageUrl: plantUrl,
      width: 405,
      height: 405,
      dropShadow: {
        offsetX: 16,
        offsetY: 24,
        blur: 28,
        color: 'rgba(24, 16, 8, 0.32)',
      },
    },
    {
      id: 'layer-coffee',
      name: 'Terracotta Latte Mug',
      kind: 'foreground',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 720,
      y: 560,
      scale: 1,
      imageUrl: coffeeUrl,
      width: 245,
      height: 245,
      dropShadow: {
        offsetX: 12,
        offsetY: 18,
        blur: 22,
        color: 'rgba(28, 18, 10, 0.38)',
      },
    },
    {
      id: 'layer-camera',
      name: 'Vintage Rangefinder Camera',
      kind: 'foreground',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 342,
      y: 440,
      scale: 1,
      imageUrl: cameraUrl,
      width: 380,
      height: 380,
      dropShadow: {
        offsetX: 14,
        offsetY: 22,
        blur: 28,
        color: 'rgba(22, 14, 7, 0.44)',
      },
    },
  ];
}

/**
 * Builds the flat composite JPEG data URL of the Desk Scene so users can also
 * experience starting from a single flat layer and splitting it cleanly.
 */
export async function buildFlattenedDeskLayer(): Promise<StudioLayer[]> {
  const splitLayers = await buildStudioDeskLayers();
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 900;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (const layer of splitLayers) {
      if (!layer.imageUrl) continue;
      const img = await loadRawImage(layer.imageUrl);
      ctx.save();
      if (layer.dropShadow) {
        ctx.shadowOffsetX = layer.dropShadow.offsetX;
        ctx.shadowOffsetY = layer.dropShadow.offsetY;
        ctx.shadowBlur = layer.dropShadow.blur;
        ctx.shadowColor = layer.dropShadow.color;
      }
      ctx.drawImage(img, layer.x, layer.y, layer.width, layer.height);
      ctx.restore();
    }
  }
  return [
    {
      id: 'layer-flat-desk',
      name: 'Flat Photo (Background)',
      kind: 'flat',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 0,
      y: 0,
      scale: 1,
      imageUrl: canvas.toDataURL('image/png'),
      width: 1200,
      height: 900,
    },
  ];
}

export function buildTokyoCafeFlatLayers(): StudioLayer[] {
  return [
    {
      id: 'layer-cafe-flat',
      name: 'Tokyo Café (Flat Source)',
      kind: 'flat',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 0,
      y: 0,
      scale: 1,
      imageUrl: PRESET_ASSETS.cafeFlat,
      width: 1200,
      height: 900,
    },
  ];
}
