import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { getMattedCutoutUrl, PRESET_ASSETS } from '../data/presetScenes';

interface DemoShowcaseBannerProps {
  onTryLive: () => void;
  onDismiss: () => void;
}

interface LoadedDemoImages {
  bg: HTMLImageElement;
  camera: HTMLImageElement;
  coffee: HTMLImageElement;
  plant: HTMLImageElement;
  notebook: HTMLImageElement;
}

const DEMO_DURATION_SEC = 15;

const DEMO_ACTS = [
  { id: 1, range: '0–3.5s', label: 'Drop flat photo' },
  { id: 2, range: '3.5–6.5s', label: '3s split · 5 layers' },
  { id: 3, range: '6.5–12s', label: 'Drag & reveal BG' },
  { id: 4, range: '12–15s', label: 'Binary mask edit' },
] as const;

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function DemoShowcaseBanner({ onTryLive, onDismiss }: DemoShowcaseBannerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imagesRef = useRef<LoadedDemoImages | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const elapsedRef = useRef(0);
  const isPlayingRef = useRef(true);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    let active = true;
    async function preload() {
      try {
        const [camUrl, cofUrl, pltUrl, nbUrl] = await Promise.all([
          getMattedCutoutUrl(PRESET_ASSETS.deskCamera, { maxDim: 360, threshold: 228 }),
          getMattedCutoutUrl(PRESET_ASSETS.deskCoffee, { maxDim: 320, threshold: 214, featherBand: 28 }),
          getMattedCutoutUrl(PRESET_ASSETS.deskPlant, {
            maxDim: 360,
            removeInteriorPureWhite: true,
          }),
          getMattedCutoutUrl(PRESET_ASSETS.deskNotebook, { maxDim: 360, threshold: 230 }),
        ]);
        const [bg, camera, coffee, plant, notebook] = await Promise.all([
          loadImg(PRESET_ASSETS.deskBg),
          loadImg(camUrl),
          loadImg(cofUrl),
          loadImg(pltUrl),
          loadImg(nbUrl),
        ]);
        if (active) {
          imagesRef.current = { bg, camera, coffee, plant, notebook };
        }
      } catch {
        // Handled silently if assets are still loading
      }
    }
    void preload();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const logicalW = 640;
    const logicalH = 148;
    canvas.width = logicalW * dpr;
    canvas.height = logicalH * dpr;

    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSync = 0;

    const drawFrame = (t: number) => {
      ctx.save();
      ctx.scale(dpr, dpr);

      // Background pasteboard
      ctx.fillStyle = '#151411';
      ctx.fillRect(0, 0, logicalW, logicalH);

      // Layout inside HD 640x148 demo canvas:
      // Left: Mini PS Canvas viewport (x: 12, y: 8, w: 400, h: 132)
      // Right: Mini Layers Stack (x: 424, y: 8, w: 204, h: 132)
      const vpX = 12;
      const vpY = 8;
      const vpW = 400;
      const vpH = 132;

      // Document frame inside viewport (4:3 aspect -> 168x126 centered or 176x132? Let's fit 176x132 or wide 260x132 crop!)
      // Use full 392x124 crisp crop so objects are big, crystal clear, and dramatic!
      const docX = vpX + 4;
      const docY = vpY + 4;
      const docW = vpW - 8;
      const docH = vpH - 8;

      ctx.fillStyle = '#1E1C18';
      ctx.fillRect(vpX, vpY, vpW, vpH);
      ctx.strokeStyle = '#33302A';
      ctx.lineWidth = 1;
      ctx.strokeRect(vpX + 0.5, vpY + 0.5, vpW - 1, vpH - 1);

      const imgs = imagesRef.current;

      // Drop-in progress (0..1.4s)
      const dropProgress = easeOutCubic(Math.min(1, t / 1.3));
      const dropOffsetY = (1 - dropProgress) * 18;

      // Split scanline progress (3.5s..6.5s)
      const isSplitting = t >= 3.5 && t < 6.5;
      const splitProgress = t < 3.5 ? 0 : Math.min(1, (t - 3.5) / 3.0);

      // Drag camera progress (6.5s..12.0s)
      // 6.5-7.4: cursor moves to camera
      // 7.4-10.2: drags camera right (+122px) and slightly up (-10px), revealing clean oak desk underneath!
      // 10.2-12.0: holds so viewer sees the exposed inpainted oak desk
      let camDragX = 0;
      let camDragY = 0;
      if (t >= 7.4 && t < 12.0) {
        const dragT = easeInOutCubic(Math.min(1, (t - 7.4) / 2.5));
        camDragX = dragT * 116;
        camDragY = -dragT * 12;
      } else if (t >= 12.0) {
        camDragX = 116;
        camDragY = -12;
      }

      // Binary mask paint progress (12.0s..15.0s)
      const maskProgress = t < 12.0 ? 0 : Math.min(1, (t - 12.0) / 1.8);

      ctx.save();
      ctx.beginPath();
      ctx.rect(docX, docY, docW, docH);
      ctx.clip();

      if (imgs) {
        ctx.globalAlpha = dropProgress;
        // Draw desk background covering doc rect (keeping top-middle desk grain super visible)
        const srcY = imgs.bg.naturalHeight * 0.24;
        const srcH = imgs.bg.naturalHeight * 0.72;
        ctx.drawImage(
          imgs.bg,
          0,
          srcY,
          imgs.bg.naturalWidth,
          srcH,
          docX,
          docY + dropOffsetY,
          docW,
          docH
        );

        // Draw Notebook (Layer 1)
        ctx.drawImage(imgs.notebook, docX + 16, docY + 42 + dropOffsetY, 96, 96);

        // Draw Monstera (Layer 2)
        ctx.drawImage(imgs.plant, docX + 278, docY - 6 + dropOffsetY, 108, 108);

        // Draw Latte Mug (Layer 3)
        ctx.drawImage(imgs.coffee, docX + 224, docY + 46 + dropOffsetY, 72, 72);

        // Draw Vintage Camera (Layer 4 - dragged during Act 3!)
        const camBaseX = docX + 94;
        const camBaseY = docY + 26 + dropOffsetY;
        const camW = 104;
        const camH = 104;

        // Subtle dashed ghost outline showing original footprint on the revealed oak desk
        if (camDragX > 8) {
          ctx.save();
          ctx.strokeStyle = 'rgba(229, 169, 60, 0.75)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(camBaseX + 14, camBaseY + 18, camW - 28, camH - 34);
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(20, 19, 17, 0.82)';
          ctx.fillRect(camBaseX + 12, camBaseY + 42, 82, 18);
          ctx.fillStyle = '#E5A93C';
          ctx.font = '600 9px "JetBrains Mono", monospace';
          ctx.fillText('INPAINTED BG', camBaseX + 17, camBaseY + 54);
          ctx.restore();
        }

        ctx.save();
        ctx.shadowColor = 'rgba(18, 12, 6, 0.45)';
        ctx.shadowBlur = camDragX > 2 ? 16 : 8;
        ctx.shadowOffsetX = camDragX > 2 ? 8 : 4;
        ctx.shadowOffsetY = camDragX > 2 ? 12 : 6;
        ctx.drawImage(imgs.camera, camBaseX + camDragX, camBaseY + camDragY, camW, camH);
        ctx.restore();

        // Active Photoshop transform box around camera during drag
        if (t >= 6.8 && t < 12.2) {
          const bx = camBaseX + camDragX + 10;
          const by = camBaseY + camDragY + 14;
          const bw = camW - 20;
          const bh = camH - 26;
          ctx.strokeStyle = '#E5A93C';
          ctx.lineWidth = 1.25;
          ctx.strokeRect(bx, by, bw, bh);
          const handles = [
            [bx, by],
            [bx + bw, by],
            [bx, by + bh],
            [bx + bw, by + bh],
          ];
          ctx.fillStyle = '#EAE5DC';
          for (const [hx, hy] of handles) {
            ctx.fillRect(hx - 2.5, hy - 2.5, 5, 5);
            ctx.strokeRect(hx - 2.5, hy - 2.5, 5, 5);
          }
          // Live coordinate HUD pill inside canvas
          if (camDragX > 2) {
            const label = `ΔX +${Math.round(camDragX * 2.2)}px  ΔY ${Math.round(camDragY * 2.2)}px`;
            ctx.fillStyle = 'rgba(20, 19, 17, 0.88)';
            ctx.fillRect(bx, by - 17, 118, 14);
            ctx.fillStyle = '#F5D28A';
            ctx.font = '500 9px "JetBrains Mono", monospace';
            ctx.fillText(label, bx + 5, by - 7);
          }
        }

        // Act 2: Scanline sweep during 3-second split
        if (isSplitting) {
          const scanX = docX + splitProgress * docW;
          const grad = ctx.createLinearGradient(scanX - 38, 0, scanX + 4, 0);
          grad.addColorStop(0, 'rgba(229, 169, 60, 0)');
          grad.addColorStop(1, 'rgba(229, 169, 60, 0.45)');
          ctx.fillStyle = grad;
          ctx.fillRect(scanX - 38, docY, 42, docH);
          ctx.strokeStyle = '#E5A93C';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(scanX, docY);
          ctx.lineTo(scanX, docY + docH);
          ctx.stroke();
        }

        // Act 4: Rubylith binary mask brushstroke over mug
        if (maskProgress > 0) {
          ctx.save();
          ctx.strokeStyle = 'rgba(224, 82, 82, 0.62)';
          ctx.lineWidth = 22;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(docX + 244, docY + 68);
          ctx.lineTo(docX + 244 + maskProgress * 34, docY + 68 + Math.sin(maskProgress * 4) * 10);
          ctx.stroke();
          ctx.fillStyle = 'rgba(20, 19, 17, 0.88)';
          ctx.fillRect(docX + 210, docY + 18, 114, 16);
          ctx.fillStyle = '#F28B82';
          ctx.font = '600 9px "JetBrains Mono", monospace';
          ctx.fillText('BINARY MASK · EDIT', docX + 216, docY + 29);
          ctx.restore();
        }

        // Animated studio pointer cursor
        let cursorX = docX + 200;
        let cursorY = docY + 70;
        let showCursor = false;
        if (t >= 6.4 && t < 12.2) {
          showCursor = true;
          if (t < 7.4) {
            const p = easeOutCubic((t - 6.4) / 1.0);
            cursorX = docX + 320 + p * (camBaseX + 52 - (docX + 320));
            cursorY = docY + 18 + p * (camBaseY + 54 - (docY + 18));
          } else {
            cursorX = camBaseX + camDragX + 52;
            cursorY = camBaseY + camDragY + 54;
          }
        } else if (t >= 12.0) {
          showCursor = true;
          cursorX = docX + 244 + maskProgress * 34;
          cursorY = docY + 68 + Math.sin(maskProgress * 4) * 10;
        }

        if (showCursor) {
          ctx.save();
          ctx.translate(cursorX, cursorY);
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#141311';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, 14);
          ctx.lineTo(4, 11);
          ctx.lineTo(7, 16);
          ctx.lineTo(9.5, 14.5);
          ctx.lineTo(6.5, 9.5);
          ctx.lineTo(11, 9.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      } else {
        ctx.fillStyle = '#25221D';
        ctx.fillRect(docX, docY, docW, docH);
      }
      ctx.restore();

      // Right mini Layers panel inside the demo strip
      const panelX = 424;
      const panelY = 8;
      const panelW = 204;
      const panelH = 132;
      ctx.fillStyle = '#1D1B18';
      ctx.fillRect(panelX, panelY, panelW, panelH);
      ctx.strokeStyle = '#33302A';
      ctx.strokeRect(panelX + 0.5, panelY + 0.5, panelW - 1, panelH - 1);

      ctx.fillStyle = '#9C9488';
      ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        t < 3.5 ? 'LAYERS (1 FLAT)' : 'LAYERS (5 EDITABLE)',
        panelX + 10,
        panelY + 16
      );

      const layerNames =
        t < 3.5
          ? [{ name: 'Flat Photo (Background)', tag: 'FLAT', active: true }]
          : [
              { name: 'Vintage Camera', tag: 'RGBA', active: t >= 6.5 && t < 12 },
              { name: 'Terracotta Mug', tag: 'MASK', active: t >= 12 },
              { name: 'Monstera Pot', tag: 'RGBA', active: false },
              { name: 'Linen Sketchbook', tag: 'RGBA', active: false },
              { name: 'Oak Desk (BG)', tag: 'BG', active: false },
            ];

      const visibleCount =
        t < 3.5 ? 1 : Math.min(5, Math.max(2, Math.ceil((t - 3.5) / 0.45) + 1));

      for (let i = 0; i < Math.min(layerNames.length, visibleCount); i++) {
        const row = layerNames[i];
        const rowY = panelY + 24 + i * 21;
        ctx.fillStyle = row.active ? '#2F2A20' : '#24211D';
        ctx.fillRect(panelX + 6, rowY, panelW - 12, 18);
        if (row.active) {
          ctx.strokeStyle = '#E5A93C';
          ctx.lineWidth = 1;
          ctx.strokeRect(panelX + 6.5, rowY + 0.5, panelW - 13, 17);
        }
        ctx.fillStyle = row.active ? '#F7E7C4' : '#D5CEC3';
        ctx.font = '500 10px "DM Sans", sans-serif';
        ctx.fillText(row.name, panelX + 14, rowY + 12.5);

        ctx.fillStyle = row.active ? '#E5A93C' : '#7E776C';
        ctx.font = '500 8.5px "JetBrains Mono", monospace';
        ctx.fillText(row.tag, panelX + panelW - 38, rowY + 12);
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      if (isPlayingRef.current) {
        elapsedRef.current = (elapsedRef.current + dt) % DEMO_DURATION_SEC;
      }
      drawFrame(elapsedRef.current);
      if (now - lastUiSync > 120) {
        setElapsedSec(elapsedRef.current);
        lastUiSync = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const currentAct =
    elapsedSec < 3.5 ? 1 : elapsedSec < 6.5 ? 2 : elapsedSec < 12.0 ? 3 : 4;

  const progressPct = (elapsedSec / DEMO_DURATION_SEC) * 100;

  return (
    <section
      aria-label="15-second workflow demo showcase"
      className="border-b border-[#2E2B26] bg-[#191714] px-4 py-2.5 shrink-0"
    >
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-5">
        {/* Left: Crisp 60fps 15s HD Canvas Showcase */}
        <div className="relative shrink-0 overflow-hidden rounded-md border border-[#35312B] bg-[#141311]">
          <canvas
            ref={canvasRef}
            data-testid="demo-reel-canvas"
            className="block h-[118px] w-[512px] lg:h-[132px] lg:w-[572px]"
          />
          <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#26231F]">
            <div
              className="h-full bg-[#E5A93C] transition-none"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Middle: Zero-fluff 4-step workflow readout */}
        <div className="hidden min-w-0 flex-1 flex-col gap-2 md:flex">
          <div className="flex items-baseline justify-between gap-4">
            <h2
              className="truncate text-sm font-semibold tracking-tight text-[#F2EDE4]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Flat Image to Editable PSD — 15s Workflow Preview
            </h2>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#9B9387]">
              {elapsedSec.toFixed(1)}s / 15.0s
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 xl:grid-cols-4">
            {DEMO_ACTS.map((act) => {
              const active = act.id === currentAct;
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => {
                    const seekTo =
                      act.id === 1 ? 0.2 : act.id === 2 ? 3.8 : act.id === 3 ? 7.6 : 12.2;
                    elapsedRef.current = seekTo;
                    setElapsedSec(seekTo);
                  }}
                  className={`flex flex-col rounded border px-2.5 py-1.5 text-left transition-colors ${
                    active
                      ? 'border-[#E5A93C]/70 bg-[#2A251C] text-[#F7E8C9]'
                      : 'border-[#2D2A25] bg-[#1F1D19] text-[#A29A8E] hover:border-[#413C34] hover:text-[#EAE5DC]'
                  }`}
                >
                  <span className="font-mono text-[10px] tabular-nums opacity-75">
                    0{act.id} · {act.range}
                  </span>
                  <span className="truncate text-[11.5px] font-medium">{act.label}</span>
                </button>
              );
            })}
          </div>

          <p className="text-xs text-[#9C9488]">
            Powered by <span className="font-mono text-[#D8C7A5]">Nano Banana 3</span>{' '}
            (<span className="font-mono text-[#D8C7A5]">fal.ai</span> &amp; Gemini Interactions API) ·
            Drag any foreground layer on the canvas below to test layer separation immediately.
          </p>
        </div>

        {/* Right: Playback controls & dismiss */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? 'Pause 15-second demo' : 'Play 15-second demo'}
            className="flex h-8 w-8 items-center justify-center rounded border border-[#34302A] bg-[#22201C] text-[#D8D1C6] hover:border-[#4A443B] hover:text-white"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              elapsedRef.current = 0;
              setElapsedSec(0);
              setIsPlaying(true);
            }}
            aria-label="Restart 15-second demo"
            className="flex h-8 w-8 items-center justify-center rounded border border-[#34302A] bg-[#22201C] text-[#D8D1C6] hover:border-[#4A443B] hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onTryLive}
            className="h-8 rounded bg-[#E5A93C] px-3 text-xs font-semibold text-[#181510] transition-colors hover:bg-[#EEB854] whitespace-nowrap shrink-0"
          >
            Edit Live Canvas
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Collapse 15-second demo banner"
            className="flex h-8 w-8 items-center justify-center rounded border border-transparent text-[#8F877B] hover:border-[#34302A] hover:bg-[#22201C] hover:text-[#EAE5DC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
