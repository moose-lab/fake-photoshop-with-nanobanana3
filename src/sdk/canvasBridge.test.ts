import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDecomposePrompt,
  clampLayerScale,
  computeClosestAspectRatio,
  extractBinaryMaskPixels,
  hitTestLayers,
  invertMaskStrokeRgba,
  pushHistorySnapshot,
  removeStudioWhiteBackground,
  reorderLayers,
  stripBase64Prefix,
} from './canvasBridge';
import type { StudioLayer } from './nanoBananaTypes';

test('computeClosestAspectRatio maps common photo dimensions accurately', () => {
  assert.equal(computeClosestAspectRatio(1200, 900), '4:3');
  assert.equal(computeClosestAspectRatio(1920, 1080), '16:9');
  assert.equal(computeClosestAspectRatio(1024, 1024), '1:1');
  assert.equal(computeClosestAspectRatio(800, 1200), '2:3');
  assert.equal(computeClosestAspectRatio(0, -10), '4:3');
});

test('extractBinaryMaskPixels outputs strict 1-bit white/black mask and accurate coverage', () => {
  // 2x2 canvas: top-left painted (alpha 200), others transparent
  const stroke = new Uint8ClampedArray([
    224, 82, 82, 200,   0, 0, 0, 0,
    0, 0, 0, 10,        224, 82, 82, 255,
  ]);
  const result = extractBinaryMaskPixels(stroke, 2, 2, 24);
  assert.equal(result.editedPixelCount, 2);
  assert.equal(result.totalPixels, 4);
  assert.equal(result.coveragePercent, 50);
  assert.deepEqual(result.bounds, { minX: 0, minY: 0, maxX: 1, maxY: 1 });

  // Pixel (0,0) -> #FFFFFF
  assert.deepEqual(Array.from(result.binaryRgba.slice(0, 4)), [255, 255, 255, 255]);
  // Pixel (1,0) -> #000000
  assert.deepEqual(Array.from(result.binaryRgba.slice(4, 8)), [0, 0, 0, 255]);
  // Pixel (0,1) alpha 10 < 24 -> #000000
  assert.deepEqual(Array.from(result.binaryRgba.slice(8, 12)), [0, 0, 0, 255]);
  // Pixel (1,1) -> #FFFFFF
  assert.deepEqual(Array.from(result.binaryRgba.slice(12, 16)), [255, 255, 255, 255]);
});

test('invertMaskStrokeRgba flips painted and unpainted pixels cleanly', () => {
  const stroke = new Uint8ClampedArray([224, 82, 82, 255, 0, 0, 0, 0]);
  const inverted = invertMaskStrokeRgba(stroke);
  assert.equal(inverted[3], 0);
  assert.equal(inverted[7], 255);
});

test('removeStudioWhiteBackground clears outer white border while protecting interior white details', () => {
  // 5x5 image: outer ring pure white, middle ring dark terracotta, center pixel pure white (like latte heart)
  const w = 5;
  const h = 5;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const isOuter = x === 0 || y === 0 || x === 4 || y === 4;
      const isCenter = x === 2 && y === 2;
      if (isOuter || isCenter) {
        rgba[i] = 255;
        rgba[i + 1] = 255;
        rgba[i + 2] = 255;
        rgba[i + 3] = 255;
      } else {
        rgba[i] = 175;
        rgba[i + 1] = 92;
        rgba[i + 2] = 60;
        rgba[i + 3] = 255;
      }
    }
  }
  const matted = removeStudioWhiteBackground(rgba, w, h, { removeInteriorPureWhite: false });
  // Outer corner must be transparent
  assert.equal(matted[3], 0);
  // Center white pixel enclosed by terracotta mug must remain 100% opaque
  const centerIdx = (2 * w + 2) * 4;
  assert.equal(matted[centerIdx + 3], 255);
});

test('reorderLayers and hitTestLayers respect z-order and lock/visibility state', () => {
  const layers: StudioLayer[] = [
    {
      id: 'bg',
      name: 'Background',
      kind: 'background',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 0,
      y: 0,
      scale: 1,
      imageUrl: 'bg.png',
      width: 800,
      height: 600,
    },
    {
      id: 'cam',
      name: 'Camera',
      kind: 'foreground',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 100,
      y: 100,
      scale: 1,
      imageUrl: 'cam.png',
      width: 200,
      height: 200,
    },
  ];

  const hit = hitTestLayers(layers, 150, 150);
  assert.equal(hit?.id, 'cam');

  const movedDown = reorderLayers(layers, 'cam', 'down');
  assert.deepEqual(
    movedDown.map((l) => l.id),
    ['cam', 'bg']
  );

  // If alpha sampler says top layer is transparent at (150, 150), falls through to bg
  const fallthrough = hitTestLayers(layers, 150, 150, (layer) =>
    layer.id === 'cam' ? 0 : 255
  );
  assert.equal(fallthrough?.id, 'bg');
});

test('buildDecomposePrompt, clampLayerScale, stripBase64Prefix, and history branching', () => {
  const prompt = buildDecomposePrompt([
    { name: 'Background', description: 'Sunlit oak desk', kind: 'background' },
    { name: 'Camera', description: 'Vintage camera', kind: 'foreground' },
  ]);
  assert.match(prompt, /Layer 0 \(Background\)/);
  assert.match(prompt, /inpainted full-canvas opaque background/);
  assert.match(prompt, /Layer 1 \(Camera\)/);

  assert.equal(clampLayerScale(5), 3);
  assert.equal(clampLayerScale(0.01), 0.15);
  assert.equal(stripBase64Prefix('data:image/png;base64,abc 123'), 'abc123');

  const initial = [
    { id: '1', label: 'Open', timestamp: 1, layers: [], activeLayerId: null },
    { id: '2', label: 'Move', timestamp: 2, layers: [], activeLayerId: null },
  ];
  const branched = pushHistorySnapshot(initial, 0, {
    id: '3',
    label: 'Mask Edit',
    timestamp: 3,
    layers: [],
    activeLayerId: null,
  });
  assert.deepEqual(
    branched.history.map((e) => e.id),
    ['1', '3']
  );
  assert.equal(branched.index, 1);
});
