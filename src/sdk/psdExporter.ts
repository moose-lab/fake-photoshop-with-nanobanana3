/**
 * Real Adobe Photoshop `.psd` & flattened `.png` browser exporter
 * powered by `ag-psd`.
 *
 * Preserves individual layer names, visibility, opacity, blend modes,
 * scale, and document-space (x, y) coordinates.
 */

import { writePsd, type BlendMode, type Layer, type Psd } from 'ag-psd';
import type { LayerBlendMode, StudioLayer } from './nanoBananaTypes';

function mapBlendModeToPsd(mode: LayerBlendMode): BlendMode {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    case 'darken':
      return 'darken';
    case 'lighten':
      return 'lighten';
    default:
      return 'normal';
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load layer image for export.'));
    img.src = src;
  });
}

async function renderLayerToCanvas(
  layer: StudioLayer,
  docWidth: number,
  docHeight: number
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = docWidth;
  canvas.height = docHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx || !layer.imageUrl) return canvas;

  const img = await loadImageElement(layer.imageUrl);
  const drawW = Math.round(layer.width * layer.scale);
  const drawH = Math.round(layer.height * layer.scale);

  ctx.save();
  if (layer.dropShadow) {
    ctx.shadowOffsetX = layer.dropShadow.offsetX;
    ctx.shadowOffsetY = layer.dropShadow.offsetY;
    ctx.shadowBlur = layer.dropShadow.blur;
    ctx.shadowColor = layer.dropShadow.color;
  }
  ctx.drawImage(img, Math.round(layer.x), Math.round(layer.y), drawW, drawH);
  ctx.restore();

  return canvas;
}

export async function renderCompositeCanvas(
  layers: StudioLayer[],
  docWidth: number,
  docHeight: number
): Promise<HTMLCanvasElement> {
  const composite = document.createElement('canvas');
  composite.width = docWidth;
  composite.height = docHeight;
  const ctx = composite.getContext('2d');
  if (!ctx) return composite;

  for (const layer of layers) {
    if (!layer.visible || !layer.imageUrl) continue;
    const img = await loadImageElement(layer.imageUrl);
    const drawW = layer.width * layer.scale;
    const drawH = layer.height * layer.scale;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity / 100));
    ctx.globalCompositeOperation = layer.blendMode;
    if (layer.dropShadow) {
      ctx.shadowOffsetX = layer.dropShadow.offsetX;
      ctx.shadowOffsetY = layer.dropShadow.offsetY;
      ctx.shadowBlur = layer.dropShadow.blur;
      ctx.shadowColor = layer.dropShadow.color;
    }
    ctx.drawImage(img, layer.x, layer.y, drawW, drawH);
    ctx.restore();
  }

  return composite;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportDocumentAsPsd(
  docName: string,
  docWidth: number,
  docHeight: number,
  layers: StudioLayer[]
): Promise<void> {
  const compositeCanvas = await renderCompositeCanvas(layers, docWidth, docHeight);
  const children: Layer[] = [];

  for (const layer of layers) {
    const layerCanvas = await renderLayerToCanvas(layer, docWidth, docHeight);
    children.push({
      name: layer.name,
      hidden: !layer.visible,
      opacity: Math.max(0, Math.min(1, layer.opacity / 100)),
      blendMode: mapBlendModeToPsd(layer.blendMode),
      left: 0,
      top: 0,
      canvas: layerCanvas,
    });
  }

  const psd: Psd = {
    width: docWidth,
    height: docHeight,
    canvas: compositeCanvas,
    children,
  };

  const buffer = writePsd(psd);
  const safeBase = docName.replace(/\.(psd|png|jpg|jpeg|webp)$/i, '');
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  triggerBlobDownload(blob, `${safeBase}.psd`);
}

export async function exportDocumentAsPng(
  docName: string,
  docWidth: number,
  docHeight: number,
  layers: StudioLayer[]
): Promise<void> {
  const compositeCanvas = await renderCompositeCanvas(layers, docWidth, docHeight);
  const safeBase = docName.replace(/\.(psd|png|jpg|jpeg|webp)$/i, '');
  const blob = await new Promise<Blob | null>((resolve) =>
    compositeCanvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (blob) {
    triggerBlobDownload(blob, `${safeBase}.png`);
  }
}
