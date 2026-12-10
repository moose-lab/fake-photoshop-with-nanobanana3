import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Eye,
  Info,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { PRESET_SCENES } from '../data/presetScenes';
import type { NanoBananaEditorController } from '../hooks/useNanoBananaEditor';
import { clampLayerScale, hitTestLayers } from '../sdk/canvasBridge';
import type { StudioLayer } from '../sdk/nanoBananaTypes';

interface CanvasWorkspaceProps {
  editor: NanoBananaEditorController;
  onTriggerUpload: () => void;
}

type HandleCorner = 'nw' | 'ne' | 'sw' | 'se';

interface DragState {
  mode: 'move' | 'scale' | 'pan' | 'mask-paint' | 'mask-erase' | 'marquee';
  layerId?: string;
  corner?: HandleCorner;
  startClientX: number;
  startClientY: number;
  startDocX: number;
  startDocY: number;
  origLayerX: number;
  origLayerY: number;
  origLayerScale: number;
  origPanX: number;
  origPanY: number;
  lastDocX: number;
  lastDocY: number;
  moved: boolean;
}

export function CanvasWorkspace({ editor, onTriggerUpload }: CanvasWorkspaceProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const alphaCanvasMapRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const dragRef = useRef<DragState | null>(null);

  const [renderTick, setRenderTick] = useState(0);
  const [cursorDocPos, setCursorDocPos] = useState<{ x: number; y: number } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [maskPrompt, setMaskPrompt] = useState('');

  // Auto-fit document zoom cleanly to available pasteboard viewport (handles desktop banner toggle + mobile 390px)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const fitToViewport = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      const padX = rect.width < 520 ? 36 : 84;
      const padY = rect.width < 520 ? 116 : 112;
      const availW = Math.max(160, rect.width - padX);
      const availH = Math.max(140, rect.height - padY);
      const fitZoom = Math.min(availW / editor.docWidth, availH / editor.docHeight, 0.82);
      const clamped = Number(Math.max(0.22, fitZoom).toFixed(2));
      editor.setZoom(clamped);
    };

    fitToViewport();
    const observer = new ResizeObserver(() => fitToViewport());
    observer.observe(el);
    return () => observer.disconnect();
  }, [editor.docHeight, editor.docWidth, editor.setZoom]);

  // Keep local image cache populated for instant 60fps canvas compositing
  useEffect(() => {
    let cancelled = false;
    for (const layer of editor.layers) {
      const url = layer.imageUrl;
      if (!url || imageCacheRef.current.has(url)) continue;

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        imageCacheRef.current.set(url, img);

        // Cache small alpha hit-test map for accurate Photoshop Auto-Select on transparent layers
        const hitCanvas = document.createElement('canvas');
        const hitW = Math.min(256, img.naturalWidth || 256);
        const hitH = Math.max(
          1,
          Math.round(((img.naturalHeight || 256) / (img.naturalWidth || 256)) * hitW)
        );
        hitCanvas.width = hitW;
        hitCanvas.height = hitH;
        const hCtx = hitCanvas.getContext('2d', { willReadFrequently: true });
        if (hCtx) {
          hCtx.drawImage(img, 0, 0, hitW, hitH);
          alphaCanvasMapRef.current.set(url, hitCanvas);
        }
        setRenderTick((t) => t + 1);
      };
      img.src = url;
    }
    return () => {
      cancelled = true;
    };
  }, [editor.layers]);

  const sampleLayerAlpha = useCallback((layer: StudioLayer, localX: number, localY: number) => {
    if (!layer.imageUrl) return 0;
    const hitCanvas = alphaCanvasMapRef.current.get(layer.imageUrl);
    if (!hitCanvas) return 255;
    const hCtx = hitCanvas.getContext('2d', { willReadFrequently: true });
    if (!hCtx) return 255;

    const px = Math.floor((localX / layer.width) * hitCanvas.width);
    const py = Math.floor((localY / layer.height) * hitCanvas.height);
    if (px < 0 || py < 0 || px >= hitCanvas.width || py >= hitCanvas.height) return 0;
    return hCtx.getImageData(px, py, 1, 1).data[3];
  }, []);

  // Main 2D Canvas Compositor Render Pass
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = editor.docWidth;
    canvas.height = editor.docHeight;

    ctx.clearRect(0, 0, editor.docWidth, editor.docHeight);

    // 1. Draw all visible layers in bottom-to-top z-order
    for (const layer of editor.layers) {
      if (!layer.visible || !layer.imageUrl) continue;
      const img = imageCacheRef.current.get(layer.imageUrl);
      if (!img) continue;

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

    // 2. Draw Binary Mask Overlay (either translucent Rubylith OR strict 1-bit B/W view)
    const maskCanvas = editor.maskCanvasRef.current;
    if (maskCanvas && editor.maskCoverage >= 0) {
      if (editor.showBinaryMaskView) {
        ctx.save();
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, editor.docWidth, editor.docHeight);
        // Tint painted mask strokes to crisp solid #FFFFFF
        const tmp = document.createElement('canvas');
        tmp.width = editor.docWidth;
        tmp.height = editor.docHeight;
        const tCtx = tmp.getContext('2d');
        if (tCtx) {
          tCtx.drawImage(maskCanvas, 0, 0);
          tCtx.globalCompositeOperation = 'source-in';
          tCtx.fillStyle = '#FFFFFF';
          tCtx.fillRect(0, 0, editor.docWidth, editor.docHeight);
          ctx.drawImage(tmp, 0, 0);
        }
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = editor.maskOverlayOpacity / 100;
        ctx.drawImage(maskCanvas, 0, 0);
        ctx.restore();
      }
    }

    // 3. Draw Active Layer Transform Bounding Box & Corner Handles
    const active = editor.activeLayer;
    if (
      active &&
      active.visible &&
      editor.showTransformHandles &&
      (editor.activeTool === 'move' || editor.activeTool === 'magic-pick') &&
      !editor.showBinaryMaskView
    ) {
      const bx = active.x;
      const by = active.y;
      const bw = active.width * active.scale;
      const bh = active.height * active.scale;

      ctx.save();
      ctx.strokeStyle = '#E5A93C';
      ctx.lineWidth = Math.max(1.5, 1.8 / editor.zoom);
      ctx.strokeRect(bx, by, bw, bh);

      // Center anchor crosshair
      const cx = bx + bw / 2;
      const cy = by + bh / 2;
      const arm = Math.max(6, 7 / editor.zoom);
      ctx.beginPath();
      ctx.moveTo(cx - arm, cy);
      ctx.lineTo(cx + arm, cy);
      ctx.moveTo(cx, cy - arm);
      ctx.lineTo(cx, cy + arm);
      ctx.stroke();

      // 4 crisp corner scale handles
      const hSize = Math.max(8, 9 / editor.zoom);
      const corners = [
        [bx, by],
        [bx + bw, by],
        [bx, by + bh],
        [bx + bw, by + bh],
      ];
      ctx.fillStyle = '#FAF6EE';
      for (const [hx, hy] of corners) {
        ctx.fillRect(hx - hSize / 2, hy - hSize / 2, hSize, hSize);
        ctx.strokeRect(hx - hSize / 2, hy - hSize / 2, hSize, hSize);
      }
      ctx.restore();
    }

    // 4. Draw Live Rectangular Marquee Selection Drag
    if (marqueeRect) {
      ctx.save();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(1.5, 1.5 / editor.zoom);
      ctx.setLineDash([6 / editor.zoom, 4 / editor.zoom]);
      ctx.strokeRect(marqueeRect.x, marqueeRect.y, marqueeRect.w, marqueeRect.h);
      ctx.fillStyle = 'rgba(224, 82, 82, 0.24)';
      ctx.fillRect(marqueeRect.x, marqueeRect.y, marqueeRect.w, marqueeRect.h);
      ctx.restore();
    }
  }, [
    editor.activeLayer,
    editor.activeTool,
    editor.docHeight,
    editor.docWidth,
    editor.layers,
    editor.maskCanvasRef,
    editor.maskCoverage,
    editor.maskOverlayOpacity,
    editor.maskVersion,
    editor.showBinaryMaskView,
    editor.showTransformHandles,
    editor.zoom,
    marqueeRect,
    renderTick,
  ]);

  const clientToDoc = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * editor.docWidth;
    const y = ((clientY - rect.top) / rect.height) * editor.docHeight;
    return { x, y };
  };

  const detectCornerHandle = (
    layer: StudioLayer,
    docX: number,
    docY: number
  ): HandleCorner | null => {
    const tol = Math.max(16, 18 / editor.zoom);
    const bx = layer.x;
    const by = layer.y;
    const bw = layer.width * layer.scale;
    const bh = layer.height * layer.scale;

    const checks: Array<[HandleCorner, number, number]> = [
      ['nw', bx, by],
      ['ne', bx + bw, by],
      ['sw', bx, by + bh],
      ['se', bx + bw, by + bh],
    ];
    for (const [corner, hx, hy] of checks) {
      if (Math.abs(docX - hx) <= tol && Math.abs(docY - hy) <= tol) {
        return corner;
      }
    }
    return null;
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = clientToDoc(e.clientX, e.clientY);
    setCursorDocPos({ x: Math.round(pt.x), y: Math.round(pt.y) });

    if (editor.activeTool === 'zoom') {
      const delta = e.altKey ? -0.15 : 0.15;
      editor.setZoom((z) => Math.max(0.25, Math.min(2.5, Number((z + delta).toFixed(2)))));
      return;
    }

    if (editor.activeTool === 'hand') {
      dragRef.current = {
        mode: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startDocX: pt.x,
        startDocY: pt.y,
        origLayerX: 0,
        origLayerY: 0,
        origLayerScale: 1,
        origPanX: editor.pan.x,
        origPanY: editor.pan.y,
        lastDocX: pt.x,
        lastDocY: pt.y,
        moved: false,
      };
      return;
    }

    if (editor.activeTool === 'mask-brush' || editor.activeTool === 'mask-eraser') {
      const mode = editor.activeTool === 'mask-brush' ? 'paint' : 'erase';
      editor.paintMaskSegment(pt.x, pt.y, pt.x + 0.1, pt.y + 0.1, mode);
      dragRef.current = {
        mode: mode === 'paint' ? 'mask-paint' : 'mask-erase',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startDocX: pt.x,
        startDocY: pt.y,
        origLayerX: 0,
        origLayerY: 0,
        origLayerScale: 1,
        origPanX: 0,
        origPanY: 0,
        lastDocX: pt.x,
        lastDocY: pt.y,
        moved: true,
      };
      return;
    }

    if (editor.activeTool === 'marquee') {
      setMarqueeRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      dragRef.current = {
        mode: 'marquee',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startDocX: pt.x,
        startDocY: pt.y,
        origLayerX: 0,
        origLayerY: 0,
        origLayerScale: 1,
        origPanX: 0,
        origPanY: 0,
        lastDocX: pt.x,
        lastDocY: pt.y,
        moved: false,
      };
      return;
    }

    // Move or Quick Layer Pick
    let targetLayer = editor.activeLayer;

    // First check corner resize handle on active layer
    if (
      targetLayer &&
      !targetLayer.locked &&
      targetLayer.visible &&
      editor.showTransformHandles &&
      editor.activeTool === 'move'
    ) {
      const corner = detectCornerHandle(targetLayer, pt.x, pt.y);
      if (corner) {
        dragRef.current = {
          mode: 'scale',
          layerId: targetLayer.id,
          corner,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startDocX: pt.x,
          startDocY: pt.y,
          origLayerX: targetLayer.x,
          origLayerY: targetLayer.y,
          origLayerScale: targetLayer.scale,
          origPanX: 0,
          origPanY: 0,
          lastDocX: pt.x,
          lastDocY: pt.y,
          moved: false,
        };
        return;
      }
    }

    if (editor.autoSelectLayer || editor.activeTool === 'magic-pick') {
      const hit = hitTestLayers(editor.layers, pt.x, pt.y, sampleLayerAlpha);
      if (hit) {
        targetLayer = hit;
        editor.setActiveLayerId(hit.id);
      }
    }

    if (editor.activeTool === 'magic-pick') return;
    if (!targetLayer || targetLayer.locked) return;

    dragRef.current = {
      mode: 'move',
      layerId: targetLayer.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startDocX: pt.x,
      startDocY: pt.y,
      origLayerX: targetLayer.x,
      origLayerY: targetLayer.y,
      origLayerScale: targetLayer.scale,
      origPanX: 0,
      origPanY: 0,
      lastDocX: pt.x,
      lastDocY: pt.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = clientToDoc(e.clientX, e.clientY);
    setCursorDocPos({ x: Math.round(pt.x), y: Math.round(pt.y) });

    const drag = dragRef.current;
    if (!drag) return;

    if (drag.mode === 'pan') {
      editor.setPan({
        x: Math.round(drag.origPanX + (e.clientX - drag.startClientX)),
        y: Math.round(drag.origPanY + (e.clientY - drag.startClientY)),
      });
      drag.moved = true;
      return;
    }

    if (drag.mode === 'mask-paint' || drag.mode === 'mask-erase') {
      editor.paintMaskSegment(
        drag.lastDocX,
        drag.lastDocY,
        pt.x,
        pt.y,
        drag.mode === 'mask-paint' ? 'paint' : 'erase'
      );
      drag.lastDocX = pt.x;
      drag.lastDocY = pt.y;
      drag.moved = true;
      return;
    }

    if (drag.mode === 'marquee') {
      const x = Math.min(drag.startDocX, pt.x);
      const y = Math.min(drag.startDocY, pt.y);
      const w = Math.abs(pt.x - drag.startDocX);
      const h = Math.abs(pt.y - drag.startDocY);
      setMarqueeRect({ x, y, w, h });
      drag.moved = w > 4 && h > 4;
      return;
    }

    if (drag.mode === 'move' && drag.layerId) {
      const dx = Math.round(pt.x - drag.startDocX);
      const dy = Math.round(pt.y - drag.startDocY);
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        drag.moved = true;
        editor.updateLayer(drag.layerId, {
          x: Math.round(drag.origLayerX + dx),
          y: Math.round(drag.origLayerY + dy),
        });
      }
      return;
    }

    if (drag.mode === 'scale' && drag.layerId) {
      const layer = editor.layers.find((l) => l.id === drag.layerId);
      if (!layer) return;
      const dx = pt.x - drag.startDocX;
      const sign = drag.corner === 'nw' || drag.corner === 'sw' ? -1 : 1;
      const nextScale = clampLayerScale(drag.origLayerScale + (sign * dx) / Math.max(120, layer.width));
      drag.moved = true;
      editor.updateLayer(drag.layerId, { scale: nextScale });
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }

    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;

    if (drag.mode === 'mask-paint' || drag.mode === 'mask-erase') {
      editor.syncMaskMetadata();
      return;
    }

    if (drag.mode === 'marquee') {
      if (marqueeRect && marqueeRect.w > 4 && marqueeRect.h > 4) {
        editor.stampRectMask(marqueeRect.x, marqueeRect.y, marqueeRect.w, marqueeRect.h);
      }
      setMarqueeRect(null);
      return;
    }

    if ((drag.mode === 'move' || drag.mode === 'scale') && drag.moved && drag.layerId) {
      const target = editor.layers.find((l) => l.id === drag.layerId);
      if (target) {
        const label =
          drag.mode === 'move'
            ? `Move ${target.name} (${Math.round(target.x)}, ${Math.round(target.y)})`
            : `Scale ${target.name} (${Math.round(target.scale * 100)}%)`;
        editor.commitHistory(label, editor.layers, target.id);
      }
    }
  };

  const canvasCursorClass =
    editor.activeTool === 'hand'
      ? 'cursor-grab active:cursor-grabbing'
      : editor.activeTool === 'zoom'
        ? 'cursor-zoom-in'
        : editor.activeTool === 'mask-brush' || editor.activeTool === 'mask-eraser'
          ? 'cursor-crosshair'
          : editor.activeTool === 'marquee'
            ? 'cursor-crosshair'
            : 'cursor-move';

  const scaledW = Math.round(editor.docWidth * editor.zoom);
  const scaledH = Math.round(editor.docHeight * editor.zoom);
  const showMaskTaskBar =
    editor.maskCoverage > 0 ||
    editor.activeTool === 'mask-brush' ||
    editor.activeTool === 'mask-eraser' ||
    editor.activeTool === 'marquee';

  return (
    <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[#141311]">
      {/* Document Tabs Strip (Classic Photoshop Open Documents Bar) */}
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#2B2823] bg-[#181613] px-1 select-none">
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
          {PRESET_SCENES.map((scene) => {
            const isActive = editor.activePresetId === scene.id;
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => void editor.loadPresetScene(scene.id, scene.id === 'tokyo-cafe')}
                className={`flex h-7 items-center gap-2 rounded-t border-x border-t px-3 text-[11.5px] transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'border-[#332F29] bg-[#221F1B] font-medium text-[#F2EDE4]'
                    : 'border-transparent bg-transparent text-[#8F877B] hover:bg-[#1D1B18] hover:text-[#D1C9BD]'
                }`}
              >
                <span>{scene.filename}</span>
                <span className="font-mono text-[10px] text-[#7E776C]">
                  @ {Math.round(editor.zoom * 100)}%
                </span>
              </button>
            );
          })}

          {editor.activePresetId === 'custom' && (
            <div className="flex h-7 items-center gap-2 rounded-t border-x border-t border-[#332F29] bg-[#221F1B] px-3 text-[11.5px] font-medium text-[#F2EDE4] whitespace-nowrap shrink-0">
              <span>{editor.docName}</span>
              <span className="font-mono text-[10px] text-[#7E776C]">
                @ {Math.round(editor.zoom * 100)}%
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onTriggerUpload}
            aria-label="Open local image file"
            title="Upload a flat image"
            className="ml-1 flex h-6 w-6 items-center justify-center rounded text-[#8E867B] hover:bg-[#26231E] hover:text-[#EAE5DC]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="hidden items-center gap-2 px-2 font-mono text-[10.5px] tabular-nums text-[#8F877B] lg:flex whitespace-nowrap shrink-0">
          <span>
            {editor.docWidth} × {editor.docHeight}px
          </span>
          <span aria-hidden="true">·</span>
          <span>{editor.layers.length} {editor.layers.length === 1 ? 'layer' : 'layers'}</span>
        </div>
      </div>

      {/* Inline Toast / API Notice Banner (Non-blocking, crisp high contrast) */}
      {editor.notice && (
        <div
          role={editor.notice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 border-b px-3.5 py-2 text-xs ${
            editor.notice.type === 'error'
              ? 'border-[#5C2929] bg-[#2B1717] text-[#F7C6C2]'
              : editor.notice.type === 'success'
                ? 'border-[#3C4A2B] bg-[#1E2617] text-[#D7E9C4]'
                : 'border-[#4A3D22] bg-[#262015] text-[#F1DCA9]'
          }`}
        >
          <div className="flex items-start gap-2">
            {editor.notice.type === 'error' ? (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F28B82]" />
            ) : editor.notice.type === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A7D37A]" />
            ) : (
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E5A93C]" />
            )}
            <div>
              <p className="font-medium">{editor.notice.title}</p>
              {editor.notice.detail && (
                <p className="mt-0.5 text-[11px] opacity-85">{editor.notice.detail}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={editor.clearNotice}
            className="rounded p-0.5 opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Pasteboard + Rulers + Interactive Document Canvas */}
      <div
        ref={viewportRef}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#141311]"
      >
        {/* Top Pixel Ruler */}
        {editor.showRulers && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-5 right-0 top-0 z-10 flex h-5 items-end justify-between border-b border-[#2C2924] bg-[#1A1815] px-4 font-mono text-[9px] tabular-nums text-[#7C756A]"
          >
            {[0, 200, 400, 600, 800, 1000, 1200].map((tick) => (
              <span key={tick} className="border-l border-[#3A352E] pl-1 leading-none pb-0.5">
                {tick}
              </span>
            ))}
          </div>
        )}

        {/* Left Pixel Ruler */}
        {editor.showRulers && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 top-5 z-10 flex w-5 flex-col justify-between border-r border-[#2C2924] bg-[#1A1815] py-4 font-mono text-[8.5px] tabular-nums text-[#7C756A]"
          >
            {[0, 300, 600, 900].map((tick) => (
              <span
                key={tick}
                className="block -rotate-90 origin-center whitespace-nowrap leading-none"
              >
                {tick}
              </span>
            ))}
          </div>
        )}

        {/* Corner Ruler Intersection */}
        {editor.showRulers && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 z-20 flex h-5 w-5 items-center justify-center border-b border-r border-[#2C2924] bg-[#1A1815] font-mono text-[8px] text-[#7C756A]"
          >
            px
          </div>
        )}

        {/* Interactive Canvas Frame */}
        <div
          className="relative shadow-[0_24px_64px_rgba(0,0,0,0.68)] ring-1 ring-[#3A352D]"
          style={{
            width: `${scaledW}px`,
            height: `${scaledH}px`,
            transform: `translate3d(${editor.pan.x}px, ${editor.pan.y}px, 0)`,
          }}
        >
          <canvas
            ref={canvasRef}
            data-testid="studio-canvas"
            data-active-tool={editor.activeTool}
            data-layer-count={editor.layers.length}
            data-active-layer={editor.activeLayer?.name ?? ''}
            data-active-layer-x={editor.activeLayer ? Math.round(editor.activeLayer.x) : 0}
            data-active-layer-y={editor.activeLayer ? Math.round(editor.activeLayer.y) : 0}
            data-mask-coverage={editor.maskCoverage}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => setCursorDocPos(null)}
            className={`studio-checkerboard block h-full w-full touch-none ${canvasCursorClass}`}
          />

          {/* Loading / Nano Banana 3 Processing Overlay */}
          {(editor.isLoadingScene || editor.isProcessing) && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2.5 bg-[#141311]/78 backdrop-blur-[2px]">
              <Loader2 className="h-6 w-6 animate-spin text-[#E5A93C]" />
              <p className="text-xs font-medium text-[#F2EDE4]">
                {editor.processingLabel || 'Preparing multi-layer studio canvas…'}
              </p>
            </div>
          )}
        </div>

        {/* Floating Photoshop Contextual Task Bar */}
        <div className="absolute bottom-3 left-1/2 z-20 w-[calc(100%-24px)] max-w-[600px] -translate-x-1/2 flex justify-center">
          {showMaskTaskBar ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void editor.applyBinaryMaskEdit(maskPrompt);
              }}
              className="flex w-full max-w-[580px] items-center gap-1.5 sm:gap-2 rounded-lg border border-[#3E3931] bg-[#1F1D19]/95 px-2 sm:px-2.5 py-1.5 sm:py-2 shadow-2xl backdrop-blur"
            >
              <span className="hidden shrink-0 font-mono text-[10.5px] tabular-nums text-[#F28B82] sm:inline">
                Mask {editor.maskCoverage}%
              </span>
              <input
                type="text"
                value={maskPrompt}
                onChange={(e) => setMaskPrompt(e.target.value)}
                placeholder="Edit prompt for mask (e.g. Swap mug for iced matcha)…"
                aria-label="Binary mask edit prompt"
                className="h-8 min-w-0 flex-1 rounded border border-[#38332B] bg-[#151411] px-2.5 text-xs text-[#F2EDE4] placeholder:text-[#7E766B] focus:border-[#E5A93C] focus:outline-none"
              />
              <button
                type="submit"
                disabled={editor.isProcessing}
                className="flex h-8 items-center gap-1.5 rounded bg-[#E5A93C] px-2.5 sm:px-3 text-xs font-semibold text-[#17140F] transition-colors hover:bg-[#EEB854] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Apply Mask Edit</span>
                <span className="sm:hidden">Apply</span>
              </button>
              <button
                type="button"
                onClick={() => editor.setShowBinaryMaskView((v) => !v)}
                aria-label="Preview binary B/W mask"
                title="Preview exact B/W binary mask sent to Nano Banana 3"
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded border transition-colors ${
                  editor.showBinaryMaskView
                    ? 'border-[#E5A93C] bg-[#2E281C] text-[#E5A93C]'
                    : 'border-[#35312B] bg-[#25221E] text-[#BEB6AA] hover:text-white'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={editor.clearMask}
                aria-label="Clear binary mask"
                title="Clear mask"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[#35312B] bg-[#25221E] text-[#BEB6AA] hover:text-[#F28B82]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-1.5 rounded-lg border border-[#3A352E] bg-[#1F1D19]/95 px-2.5 py-1.5 text-xs shadow-2xl backdrop-blur">
              {editor.layers.length === 1 && editor.activePresetId === 'studio-desk' ? (
                <button
                  type="button"
                  onClick={() => void editor.runPresetDeskSplitDemo()}
                  className="flex h-7 items-center gap-1.5 rounded bg-[#E5A93C] px-3 text-xs font-semibold text-[#17140F] hover:bg-[#EEB854] whitespace-nowrap"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Unpack 5 Demo Layers</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={editor.isProcessing}
                  onClick={() => void editor.decomposeWithNanoBanana()}
                  className="flex h-7 items-center gap-1.5 rounded bg-[#2D261A] px-2.5 text-xs font-medium text-[#F4D084] hover:bg-[#382F20] whitespace-nowrap"
                >
                  <Layers className="h-3.5 w-3.5 text-[#E5A93C]" />
                  <span>Split 5 Layers</span>
                </button>
              )}

              <div className="h-4 w-px bg-[#34302A]" />

              <button
                type="button"
                onClick={() => editor.setActiveTool('mask-brush')}
                className="h-7 rounded px-2.5 text-xs text-[#D5CEC3] hover:bg-[#2A2722] hover:text-white whitespace-nowrap"
              >
                Paint Binary Mask
              </button>

              {editor.activeLayer && (
                <>
                  <button
                    type="button"
                    onClick={() => editor.duplicateLayer(editor.activeLayer!.id)}
                    aria-label="Duplicate active layer"
                    title="Duplicate active layer"
                    className="hidden h-7 w-7 items-center justify-center rounded text-[#BDB5A8] hover:bg-[#2A2722] hover:text-white sm:flex"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      editor.updateLayer(
                        editor.activeLayer!.id,
                        { x: 0, y: 0, scale: 1 },
                        `Reset ${editor.activeLayer!.name}`
                      )
                    }
                    aria-label="Reset active layer position"
                    title="Reset position & scale"
                    className="hidden h-7 w-7 items-center justify-center rounded text-[#BDB5A8] hover:bg-[#2A2722] hover:text-white sm:flex"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Functional Document Status Strip */}
      <div className="flex h-6 shrink-0 items-center justify-between gap-2 overflow-hidden border-t border-[#2B2823] bg-[#1A1815] px-3 font-mono text-[10.5px] tabular-nums text-[#8F877B] select-none">
        <div className="flex items-center gap-2 whitespace-nowrap">
          <span>{Math.round(editor.zoom * 100)}%</span>
          <span aria-hidden="true">·</span>
          <span>
            {editor.docWidth} × {editor.docHeight}px
          </span>
        </div>

        <div className="hidden items-center gap-3 truncate sm:flex">
          {cursorDocPos && (
            <span>
              Cursor: {cursorDocPos.x}, {cursorDocPos.y}
            </span>
          )}
          {editor.activeLayer && (
            <span className="truncate">
              Active: {editor.activeLayer.name} ({Math.round(editor.activeLayer.x)},{' '}
              {Math.round(editor.activeLayer.y)})
            </span>
          )}
        </div>
      </div>
    </main>
  );
}
