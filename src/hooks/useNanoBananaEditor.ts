/**
 * `useNanoBananaEditor` — Clean, reusable React Hook bridging an HTML5 2D Canvas
 * multi-layer document + 1-bit Binary Mask buffer to the `gemini-nano-banana-3`
 * Interactions API (`v1beta`) backend.
 *
 * Developers forking this project can mount this hook onto any custom canvas
 * shell or extend `decomposeLayers` / `applyBinaryMaskEdit` directly.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildFlattenedDeskLayer,
  buildStudioDeskLayers,
  buildTokyoCafeFlatLayers,
  PRESET_SCENES,
  type PresetSceneDefinition,
} from '../data/presetScenes';
import {
  clampLayerScale,
  computeClosestAspectRatio,
  extractBinaryMaskPixels,
  invertMaskStrokeRgba,
  pushHistorySnapshot,
  reorderLayers,
} from '../sdk/canvasBridge';
import {
  fetchNanoBananaStatus,
  NanoBananaClientError,
  requestBinaryMaskEdit,
  requestLayerDecomposition,
} from '../sdk/nanoBananaClient';
import type {
  EditorHistoryEntry,
  EditorTool,
  LayerBlendMode,
  LayerSpec,
  MaskBounds,
  NanoBananaImageSize,
  StudioLayer,
} from '../sdk/nanoBananaTypes';
import {
  exportDocumentAsPng,
  exportDocumentAsPsd,
  renderCompositeCanvas,
} from '../sdk/psdExporter';

export interface EditorNotice {
  type: 'info' | 'success' | 'error';
  title: string;
  detail?: string;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function useNanoBananaEditor() {
  const [activePresetId, setActivePresetId] = useState<'studio-desk' | 'tokyo-cafe' | 'custom'>(
    'studio-desk'
  );
  const [docName, setDocName] = useState('studio-desk-scene.psd');
  const [docWidth, setDocWidth] = useState(1200);
  const [docHeight, setDocHeight] = useState(900);

  const [layers, setLayers] = useState<StudioLayer[]>([]);
  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);
  const [layerSpecs, setLayerSpecs] = useState<LayerSpec[]>(PRESET_SCENES[0].defaultLayerSpecs);

  // History stack
  const [history, setHistory] = useState<EditorHistoryEntry[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  // Tool & viewport state
  const [activeTool, setActiveTool] = useState<EditorTool>('move');
  const [zoom, setZoom] = useState(0.68);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showRulers, setShowRulers] = useState(true);
  const [showTransformHandles, setShowTransformHandles] = useState(true);
  const [autoSelectLayer, setAutoSelectLayer] = useState(true);

  // Binary Mask state (synchronized offscreen canvas)
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [maskVersion, setMaskVersion] = useState(0);
  const [maskCoverage, setMaskCoverage] = useState(0);
  const [maskBounds, setMaskBounds] = useState<MaskBounds | null>(null);
  const [binaryMaskPreviewUrl, setBinaryMaskPreviewUrl] = useState<string | null>(null);
  const [brushSize, setBrushSize] = useState(54);
  const [maskOverlayOpacity, setMaskOverlayOpacity] = useState(55);
  const [showBinaryMaskView, setShowBinaryMaskView] = useState(false);

  // Nano Banana 3 API state
  const [imageSize, setImageSize] = useState<NanoBananaImageSize>('1K');
  const [lastInteractionId, setLastInteractionId] = useState<string | null>(null);
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingLabel, setProcessingLabel] = useState('');
  const [notice, setNotice] = useState<EditorNotice | null>(null);
  const [isLoadingScene, setIsLoadingScene] = useState(true);

  const ensureMaskCanvas = useCallback(
    (width: number, height: number): HTMLCanvasElement => {
      if (!maskCanvasRef.current) {
        maskCanvasRef.current = document.createElement('canvas');
      }
      if (maskCanvasRef.current.width !== width || maskCanvasRef.current.height !== height) {
        maskCanvasRef.current.width = width;
        maskCanvasRef.current.height = height;
      }
      return maskCanvasRef.current;
    },
    []
  );

  const syncMaskMetadata = useCallback(() => {
    const maskCanvas = maskCanvasRef.current;
    if (!maskCanvas || maskCanvas.width === 0 || maskCanvas.height === 0) {
      setMaskCoverage(0);
      setMaskBounds(null);
      setBinaryMaskPreviewUrl(null);
      setMaskVersion((v) => v + 1);
      return;
    }

    const ctx = maskCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    // Sample at a fast preview resolution for crisp live coverage & B/W preview thumbnail
    const previewW = 240;
    const previewH = Math.max(1, Math.round((maskCanvas.height / maskCanvas.width) * previewW));
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = previewW;
    sampleCanvas.height = previewH;
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sampleCtx) return;

    sampleCtx.drawImage(maskCanvas, 0, 0, previewW, previewH);
    const sampleData = sampleCtx.getImageData(0, 0, previewW, previewH);
    const extracted = extractBinaryMaskPixels(sampleData.data, previewW, previewH, 24);

    setMaskCoverage(extracted.coveragePercent);
    if (extracted.bounds) {
      const sx = maskCanvas.width / previewW;
      const sy = maskCanvas.height / previewH;
      setMaskBounds({
        minX: Math.round(extracted.bounds.minX * sx),
        minY: Math.round(extracted.bounds.minY * sy),
        maxX: Math.round(extracted.bounds.maxX * sx),
        maxY: Math.round(extracted.bounds.maxY * sy),
      });
      sampleCtx.putImageData(
        new ImageData(new Uint8ClampedArray(extracted.binaryRgba), previewW, previewH),
        0,
        0
      );
      setBinaryMaskPreviewUrl(sampleCanvas.toDataURL('image/png'));
    } else {
      setMaskBounds(null);
      setBinaryMaskPreviewUrl(null);
    }
    setMaskVersion((v) => v + 1);
  }, []);

  const clearMask = useCallback(() => {
    const maskCanvas = ensureMaskCanvas(docWidth, docHeight);
    const ctx = maskCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    }
    syncMaskMetadata();
  }, [docHeight, docWidth, ensureMaskCanvas, syncMaskMetadata]);

  const commitHistory = useCallback(
    (label: string, nextLayers: StudioLayer[], nextActiveId: string | null) => {
      const entry: EditorHistoryEntry = {
        id: makeId('hist'),
        label,
        timestamp: Date.now(),
        layers: nextLayers.map((l) => ({ ...l })),
        activeLayerId: nextActiveId,
      };
      setHistory((prev) => {
        const res = pushHistorySnapshot(prev, historyIndex, entry, 30);
        setHistoryIndex(res.index);
        return res.history;
      });
    },
    [historyIndex]
  );

  // Check server configuration on mount
  useEffect(() => {
    fetchNanoBananaStatus()
      .then((s) => setServerConfigured(s.configured))
      .catch(() => setServerConfigured(false));
  }, []);

  const loadPresetScene = useCallback(
    async (presetId: 'studio-desk' | 'tokyo-cafe', startFlat = false) => {
      const preset: PresetSceneDefinition =
        PRESET_SCENES.find((p) => p.id === presetId) ?? PRESET_SCENES[0];
      setIsLoadingScene(true);
      setNotice(null);
      try {
        setActivePresetId(preset.id);
        setDocName(preset.filename);
        setDocWidth(preset.width);
        setDocHeight(preset.height);
        setLayerSpecs(preset.defaultLayerSpecs.map((s) => ({ ...s })));
        setLastInteractionId(null);
        setPan({ x: 0, y: 0 });
        setZoom(0.68);

        const maskCanvas = ensureMaskCanvas(preset.width, preset.height);
        maskCanvas.getContext('2d')?.clearRect(0, 0, preset.width, preset.height);
        setMaskCoverage(0);
        setMaskBounds(null);
        setBinaryMaskPreviewUrl(null);
        setMaskVersion((v) => v + 1);

        let loadedLayers: StudioLayer[];
        let initialActiveId: string;
        let historyLabel: string;

        if (preset.id === 'studio-desk') {
          if (startFlat) {
            loadedLayers = await buildFlattenedDeskLayer();
            initialActiveId = loadedLayers[0].id;
            historyLabel = 'Open Flat Studio Desk';
          } else {
            loadedLayers = await buildStudioDeskLayers();
            initialActiveId = loadedLayers[loadedLayers.length - 1].id; // Vintage Camera active
            historyLabel = 'Open 5-Layer Studio Desk';
          }
        } else {
          loadedLayers = buildTokyoCafeFlatLayers();
          initialActiveId = loadedLayers[0].id;
          historyLabel = 'Open Tokyo Café Flat Photo';
        }

        setLayers(loadedLayers);
        setActiveLayerId(initialActiveId);
        const firstEntry: EditorHistoryEntry = {
          id: makeId('hist'),
          label: historyLabel,
          timestamp: Date.now(),
          layers: loadedLayers.map((l) => ({ ...l })),
          activeLayerId: initialActiveId,
        };
        setHistory([firstEntry]);
        setHistoryIndex(0);
      } catch (err) {
        setNotice({
          type: 'error',
          title: 'Failed to load preset document',
          detail: err instanceof Error ? err.message : 'Unexpected error loading scene assets.',
        });
      } finally {
        setIsLoadingScene(false);
      }
    },
    [ensureMaskCanvas]
  );

  // Load default interactive 5-layer Studio Desk scene on initial boot
  useEffect(() => {
    void loadPresetScene('studio-desk', false);
  }, [loadPresetScene]);

  const uploadFlatImage = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        setNotice({
          type: 'error',
          title: 'Unsupported file format',
          detail: 'Upload a PNG, JPEG, or WebP photograph.',
        });
        return;
      }

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read uploaded file.'));
        reader.readAsDataURL(file);
      });

      const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1400;
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
          resolve({
            width: Math.max(1, Math.round(img.naturalWidth * scale)),
            height: Math.max(1, Math.round(img.naturalHeight * scale)),
          });
        };
        img.onerror = () => reject(new Error('Could not decode uploaded image.'));
        img.src = dataUrl;
      });

      const baseLayer: StudioLayer = {
        id: makeId('layer-upload'),
        name: file.name.replace(/\.[^.]+$/, '') || 'Uploaded Photo',
        kind: 'flat',
        visible: true,
        locked: false,
        opacity: 100,
        blendMode: 'source-over',
        x: 0,
        y: 0,
        scale: 1,
        imageUrl: dataUrl,
        width: dims.width,
        height: dims.height,
      };

      setActivePresetId('custom');
      setDocName(`${baseLayer.name}.psd`);
      setDocWidth(dims.width);
      setDocHeight(dims.height);
      setLayers([baseLayer]);
      setActiveLayerId(baseLayer.id);
      setLastInteractionId(null);
      setPan({ x: 0, y: 0 });
      setZoom(Math.min(0.75, 760 / Math.max(dims.width, dims.height)));

      const maskCanvas = ensureMaskCanvas(dims.width, dims.height);
      maskCanvas.getContext('2d')?.clearRect(0, 0, dims.width, dims.height);
      syncMaskMetadata();

      setLayerSpecs([
        {
          name: 'Inpainted Background',
          description: 'Complete clean background with all foreground subjects seamlessly removed',
          kind: 'background',
        },
        {
          name: 'Primary Foreground Subject',
          description: 'Main focal foreground subject isolated cleanly',
          kind: 'foreground',
        },
        {
          name: 'Secondary Object',
          description: 'Secondary foreground or midground object isolated cleanly',
          kind: 'foreground',
        },
        {
          name: 'Supporting Props',
          description: 'Surrounding props and smaller scene details',
          kind: 'foreground',
        },
        {
          name: 'Ambient Light & Shadows',
          description: 'Subtle cast shadows, reflections, or atmospheric lighting accents',
          kind: 'lighting',
        },
      ]);

      const entry: EditorHistoryEntry = {
        id: makeId('hist'),
        label: `Import ${file.name}`,
        timestamp: Date.now(),
        layers: [baseLayer],
        activeLayerId: baseLayer.id,
      };
      setHistory([entry]);
      setHistoryIndex(0);
      setNotice({
        type: 'info',
        title: `Loaded "${file.name}" (${dims.width} × ${dims.height}px)`,
        detail: 'Click "Split 5 Layers" to decompose via gemini-nano-banana-3, or paint a binary mask.',
      });
    },
    [ensureMaskCanvas, syncMaskMetadata]
  );

  // Layer mutations
  const updateLayer = useCallback(
    (
      layerId: string,
      patch: Partial<StudioLayer>,
      historyLabel?: string
    ) => {
      setLayers((prev) => {
        const next = prev.map((layer) =>
          layer.id === layerId
            ? {
                ...layer,
                ...patch,
                scale: patch.scale !== undefined ? clampLayerScale(patch.scale) : layer.scale,
              }
            : layer
        );
        if (historyLabel) {
          commitHistory(historyLabel, next, activeLayerId);
        }
        return next;
      });
    },
    [activeLayerId, commitHistory]
  );

  const toggleLayerVisibility = useCallback(
    (layerId: string) => {
      setLayers((prev) => {
        const target = prev.find((l) => l.id === layerId);
        if (!target) return prev;
        const next = prev.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l));
        commitHistory(
          `${target.visible ? 'Hide' : 'Show'} ${target.name}`,
          next,
          activeLayerId
        );
        return next;
      });
    },
    [activeLayerId, commitHistory]
  );

  const toggleLayerLock = useCallback((layerId: string) => {
    setLayers((prev) =>
      prev.map((l) => (l.id === layerId ? { ...l, locked: !l.locked } : l))
    );
  }, []);

  const reorderLayer = useCallback(
    (layerId: string, direction: 'up' | 'down') => {
      setLayers((prev) => {
        const next = reorderLayers(prev, layerId, direction);
        if (next === prev) return prev;
        const target = prev.find((l) => l.id === layerId);
        commitHistory(
          `Move ${target?.name ?? 'Layer'} ${direction === 'up' ? 'Forward' : 'Backward'}`,
          next,
          activeLayerId
        );
        return next;
      });
    },
    [activeLayerId, commitHistory]
  );

  const duplicateLayer = useCallback(
    (layerId: string) => {
      setLayers((prev) => {
        const idx = prev.findIndex((l) => l.id === layerId);
        if (idx === -1) return prev;
        const orig = prev[idx];
        const copy: StudioLayer = {
          ...orig,
          id: makeId('layer-copy'),
          name: `${orig.name} copy`,
          x: Math.round(orig.x + 28),
          y: Math.round(orig.y + 22),
          locked: false,
        };
        const next = [...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)];
        setActiveLayerId(copy.id);
        commitHistory(`Duplicate ${orig.name}`, next, copy.id);
        return next;
      });
    },
    [commitHistory]
  );

  const deleteLayer = useCallback(
    (layerId: string) => {
      setLayers((prev) => {
        if (prev.length <= 1) {
          setNotice({
            type: 'info',
            title: 'Cannot delete the last remaining layer',
          });
          return prev;
        }
        const target = prev.find((l) => l.id === layerId);
        const next = prev.filter((l) => l.id !== layerId);
        const nextActive = next[next.length - 1]?.id ?? null;
        setActiveLayerId(nextActive);
        commitHistory(`Delete ${target?.name ?? 'Layer'}`, next, nextActive);
        return next;
      });
    },
    [commitHistory]
  );

  const addEmptyLayer = useCallback(() => {
    const newLayer: StudioLayer = {
      id: makeId('layer-empty'),
      name: `Layer ${layers.length + 1}`,
      kind: 'empty',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 0,
      y: 0,
      scale: 1,
      imageUrl: null,
      width: docWidth,
      height: docHeight,
    };
    const next = [...layers, newLayer];
    setLayers(next);
    setActiveLayerId(newLayer.id);
    commitHistory(`New ${newLayer.name}`, next, newLayer.id);
  }, [commitHistory, docHeight, docWidth, layers]);

  const flattenLayers = useCallback(async () => {
    if (layers.length <= 1) return;
    const composite = await renderCompositeCanvas(layers, docWidth, docHeight);
    const flatLayer: StudioLayer = {
      id: makeId('layer-flat'),
      name: 'Flattened Image',
      kind: 'flat',
      visible: true,
      locked: false,
      opacity: 100,
      blendMode: 'source-over',
      x: 0,
      y: 0,
      scale: 1,
      imageUrl: composite.toDataURL('image/png'),
      width: docWidth,
      height: docHeight,
    };
    setLayers([flatLayer]);
    setActiveLayerId(flatLayer.id);
    commitHistory('Flatten Visible Layers', [flatLayer], flatLayer.id);
  }, [commitHistory, docHeight, docWidth, layers]);

  // History navigation
  const jumpToHistory = useCallback(
    (targetIndex: number) => {
      if (targetIndex < 0 || targetIndex >= history.length) return;
      const entry = history[targetIndex];
      setLayers(entry.layers.map((l) => ({ ...l })));
      setActiveLayerId(entry.activeLayerId);
      setHistoryIndex(targetIndex);
    },
    [history]
  );

  const undo = useCallback(() => {
    if (historyIndex > 0) {
      jumpToHistory(historyIndex - 1);
    }
  }, [historyIndex, jumpToHistory]);

  const redo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      jumpToHistory(historyIndex + 1);
    }
  }, [history.length, historyIndex, jumpToHistory]);

  // Mask brush operations
  const paintMaskSegment = useCallback(
    (
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      mode: 'paint' | 'erase'
    ) => {
      const maskCanvas = ensureMaskCanvas(docWidth, docHeight);
      const ctx = maskCanvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = brushSize;
      if (mode === 'erase') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = 'rgba(224, 82, 82, 1)';
      }
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(toX, toY);
      ctx.stroke();
      ctx.restore();
      setMaskVersion((v) => v + 1);
    },
    [brushSize, docHeight, docWidth, ensureMaskCanvas]
  );

  const stampRectMask = useCallback(
    (x: number, y: number, w: number, h: number) => {
      const maskCanvas = ensureMaskCanvas(docWidth, docHeight);
      const ctx = maskCanvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(224, 82, 82, 1)';
      ctx.fillRect(x, y, w, h);
      ctx.restore();
      syncMaskMetadata();
    },
    [docHeight, docWidth, ensureMaskCanvas, syncMaskMetadata]
  );

  const invertMask = useCallback(() => {
    const maskCanvas = ensureMaskCanvas(docWidth, docHeight);
    const ctx = maskCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const imgData = ctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
    const inverted = invertMaskStrokeRgba(imgData.data, 24);
    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(inverted), maskCanvas.width, maskCanvas.height),
      0,
      0
    );
    syncMaskMetadata();
  }, [docHeight, docWidth, ensureMaskCanvas, syncMaskMetadata]);

  /**
   * Produces a full-resolution strict 1-bit binary PNG data URL (#FFFFFF edit / #000000 preserve)
   * matching the document's exact pixel dimensions for Nano Banana 3's `reference_type: "mask"`.
   */
  const exportBinaryMaskPng = useCallback((): string | null => {
    const maskCanvas = maskCanvasRef.current;
    if (!maskCanvas) return null;
    const ctx = maskCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const strokeData = ctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
    const extracted = extractBinaryMaskPixels(
      strokeData.data,
      maskCanvas.width,
      maskCanvas.height,
      24
    );
    if (extracted.editedPixelCount === 0) return null;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = maskCanvas.width;
    outCanvas.height = maskCanvas.height;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return null;

    outCtx.putImageData(
      new ImageData(
        new Uint8ClampedArray(extracted.binaryRgba),
        maskCanvas.width,
        maskCanvas.height
      ),
      0,
      0
    );
    return outCanvas.toDataURL('image/png');
  }, []);

  /**
   * Calls the live `gemini-nano-banana-3` Interactions API (`v1beta`) to decompose
   * the current flattened canvas into N coordinate-locked RGBA layers.
   */
  const decomposeWithNanoBanana = useCallback(async () => {
    if (layers.length === 0 || isProcessing) return;
    setIsProcessing(true);
    setProcessingLabel('Calling Nano Banana 3 to split coordinate-locked layers…');
    setNotice(null);

    try {
      const composite = await renderCompositeCanvas(layers, docWidth, docHeight);
      const imageBase64 = composite.toDataURL('image/png');
      const aspectRatio = computeClosestAspectRatio(docWidth, docHeight);

      const response = await requestLayerDecomposition({
        imageBase64,
        mimeType: 'image/png',
        aspectRatio,
        imageSize,
        layers: layerSpecs,
      });

      const decomposedLayers: StudioLayer[] = response.layers.map((item) => ({
        id: makeId(`nb3-l${item.index}`),
        name: item.name,
        kind: item.kind,
        visible: true,
        locked: item.kind === 'background',
        opacity: 100,
        blendMode: 'source-over',
        x: 0,
        y: 0,
        scale: 1,
        imageUrl: item.dataUrl,
        width: docWidth,
        height: docHeight,
        interactionId: response.interactionId,
      }));

      const preferredForeground =
        [...decomposedLayers].reverse().find((l) => l.kind === 'foreground') ??
        decomposedLayers[decomposedLayers.length - 1];
      const topId = preferredForeground?.id ?? null;
      setLayers(decomposedLayers);
      setActiveLayerId(topId);
      setLastInteractionId(response.interactionId);
      setActiveTool('move');
      commitHistory(
        `Nano Banana 3 Split (${decomposedLayers.length} layers)`,
        decomposedLayers,
        topId
      );
      setNotice({
        type: 'success',
        title: `Split into ${decomposedLayers.length} editable layers in ${(response.elapsedMs / 1000).toFixed(1)}s`,
        detail: 'Drag any foreground layer with the Move tool (V) to expose the inpainted background.',
      });
    } catch (err) {
      if (err instanceof NanoBananaClientError) {
        setNotice({
          type: 'error',
          title: err.message,
          detail: err.hint,
        });
      } else {
        setNotice({
          type: 'error',
          title: 'Layer decomposition failed',
          detail: err instanceof Error ? err.message : 'Unexpected network error.',
        });
      }
    } finally {
      setIsProcessing(false);
      setProcessingLabel('');
    }
  }, [commitHistory, docHeight, docWidth, imageSize, isProcessing, layerSpecs, layers]);

  /**
   * Calls the live `gemini-nano-banana-3` Interactions API (`v1beta`) hard mask edit
   * endpoint with `reference_type: "base_image"` and `reference_type: "mask"`.
   */
  const applyBinaryMaskEdit = useCallback(
    async (prompt: string) => {
      const trimmed = prompt.trim();
      if (!trimmed) {
        setNotice({
          type: 'error',
          title: 'Enter a mask edit instruction first',
          detail: 'Describe what should replace the painted rubylith region.',
        });
        return;
      }

      const maskDataUrl = exportBinaryMaskPng();
      if (!maskDataUrl) {
        setNotice({
          type: 'error',
          title: 'Paint a mask region first',
          detail: 'Use the Mask Brush (B) or Marquee (M) to mark the white edit zone on the canvas.',
        });
        return;
      }

      setIsProcessing(true);
      setProcessingLabel('Applying 1-bit binary mask edit via Nano Banana 3…');
      setNotice(null);

      try {
        const composite = await renderCompositeCanvas(layers, docWidth, docHeight);
        const baseImageBase64 = composite.toDataURL('image/png');
        const aspectRatio = computeClosestAspectRatio(docWidth, docHeight);

        const response = await requestBinaryMaskEdit({
          baseImageBase64,
          baseMimeType: 'image/png',
          maskImageBase64: maskDataUrl,
          prompt: trimmed,
          aspectRatio,
          imageSize,
          previousInteractionId: lastInteractionId ?? undefined,
        });

        const editedLayer: StudioLayer = {
          id: makeId('nb3-mask'),
          name: `Mask Edit: ${trimmed.slice(0, 24)}`,
          kind: 'mask-edit',
          visible: true,
          locked: false,
          opacity: 100,
          blendMode: 'source-over',
          x: 0,
          y: 0,
          scale: 1,
          imageUrl: response.dataUrl,
          width: docWidth,
          height: docHeight,
          interactionId: response.interactionId,
          hasMaskBadge: true,
        };

        const next = [...layers, editedLayer];
        setLayers(next);
        setActiveLayerId(editedLayer.id);
        setLastInteractionId(response.interactionId);
        clearMask();
        commitHistory(`Mask Edit: ${trimmed.slice(0, 22)}`, next, editedLayer.id);
        setNotice({
          type: 'success',
          title: `Applied binary mask edit in ${(response.elapsedMs / 1000).toFixed(1)}s`,
          detail: 'Added non-destructively as a new top layer so you can toggle or blend it.',
        });
      } catch (err) {
        if (err instanceof NanoBananaClientError) {
          setNotice({
            type: 'error',
            title: err.message,
            detail: err.hint,
          });
        } else {
          setNotice({
            type: 'error',
            title: 'Binary mask edit failed',
            detail: err instanceof Error ? err.message : 'Unexpected network error.',
          });
        }
      } finally {
        setIsProcessing(false);
        setProcessingLabel('');
      }
    },
    [
      clearMask,
      commitHistory,
      docHeight,
      docWidth,
      exportBinaryMaskPng,
      imageSize,
      lastInteractionId,
      layers,
    ]
  );

  /**
   * Instant offline Demo Split for the bundled Studio Desk preset
   * (Flat -> 5 Real RGBA Studio Layers in ~1.2s without requiring an API key).
   */
  const runPresetDeskSplitDemo = useCallback(async () => {
    setIsProcessing(true);
    setProcessingLabel('Unpacking 5 pre-split studio RGBA layers…');
    setNotice(null);
    try {
      await new Promise((r) => setTimeout(r, 700));
      const split = await buildStudioDeskLayers();
      const topId = split[split.length - 1].id;
      setActivePresetId('studio-desk');
      setDocName('studio-desk-scene.psd');
      setDocWidth(1200);
      setDocHeight(900);
      setLayers(split);
      setActiveLayerId(topId);
      setActiveTool('move');
      commitHistory('Load 5 Pre-Split Studio Layers', split, topId);
      setNotice({
        type: 'success',
        title: '5 editable layers ready',
        detail: 'Grab the Vintage Camera or Latte Mug directly on the canvas to reveal the oak desk underneath.',
      });
    } finally {
      setIsProcessing(false);
      setProcessingLabel('');
    }
  }, [commitHistory]);

  const exportPsd = useCallback(async () => {
    try {
      await exportDocumentAsPsd(docName, docWidth, docHeight, layers);
      setNotice({
        type: 'success',
        title: `Exported ${docName.replace(/\.[^.]+$/, '')}.psd`,
        detail: `Saved all ${layers.length} layers with blend modes, opacity, and coordinates intact.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        title: 'PSD export failed',
        detail: err instanceof Error ? err.message : 'Could not assemble PSD file.',
      });
    }
  }, [docHeight, docName, docWidth, layers]);

  const exportPng = useCallback(async () => {
    await exportDocumentAsPng(docName, docWidth, docHeight, layers);
    setNotice({
      type: 'success',
      title: `Exported flattened PNG`,
    });
  }, [docHeight, docName, docWidth, layers]);

  const activeLayer = layers.find((l) => l.id === activeLayerId) ?? null;

  return {
    // Document
    activePresetId,
    docName,
    docWidth,
    docHeight,
    isLoadingScene,
    layers,
    activeLayer,
    activeLayerId,
    setActiveLayerId,
    layerSpecs,
    setLayerSpecs,

    // History
    history,
    historyIndex,
    canUndo: historyIndex > 0,
    canRedo: historyIndex < history.length - 1,
    undo,
    redo,
    jumpToHistory,
    commitHistory,

    // Viewport & Tool
    activeTool,
    setActiveTool,
    zoom,
    setZoom,
    pan,
    setPan,
    showRulers,
    setShowRulers,
    showTransformHandles,
    setShowTransformHandles,
    autoSelectLayer,
    setAutoSelectLayer,

    // Binary Mask
    maskCanvasRef,
    maskVersion,
    maskCoverage,
    maskBounds,
    binaryMaskPreviewUrl,
    brushSize,
    setBrushSize,
    maskOverlayOpacity,
    setMaskOverlayOpacity,
    showBinaryMaskView,
    setShowBinaryMaskView,
    paintMaskSegment,
    stampRectMask,
    syncMaskMetadata,
    invertMask,
    clearMask,

    // Layer operations
    updateLayer,
    toggleLayerVisibility,
    toggleLayerLock,
    reorderLayer,
    duplicateLayer,
    deleteLayer,
    addEmptyLayer,
    flattenLayers,

    // Nano Banana 3 & Presets
    imageSize,
    setImageSize,
    serverConfigured,
    isProcessing,
    processingLabel,
    notice,
    clearNotice: () => setNotice(null),
    loadPresetScene,
    uploadFlatImage,
    decomposeWithNanoBanana,
    applyBinaryMaskEdit,
    runPresetDeskSplitDemo,
    exportPsd,
    exportPng,
  };
}

export type NanoBananaEditorController = ReturnType<typeof useNanoBananaEditor>;
export type { LayerBlendMode };
