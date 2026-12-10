import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Eraser,
  Eye,
  Film,
  Hand,
  Layers,
  MousePointer2,
  Paintbrush,
  Redo2,
  RotateCcw,
  SquareDashedMousePointer,
  Undo2,
  Upload,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import type { NanoBananaEditorController } from '../hooks/useNanoBananaEditor';
import type { NanoBananaImageSize } from '../sdk/nanoBananaTypes';

interface TopMenuBarProps {
  editor: NanoBananaEditorController;
  showDemoBanner: boolean;
  onToggleDemoBanner: () => void;
  onTriggerUpload: () => void;
  onOpenMobileInspector: () => void;
}

type OpenMenu = 'file' | 'edit' | 'layer' | 'mask' | 'view' | null;

export function TopMenuBar({
  editor,
  showDemoBanner,
  onToggleDemoBanner,
  onTriggerUpload,
  onOpenMobileInspector,
}: TopMenuBarProps) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [openMenu]);

  const runAndClose = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  const activeLayer = editor.activeLayer;

  return (
    <header className="shrink-0 select-none border-b border-[#2E2B26] bg-[#1C1A17]">
      {/* Row 1: Classic Photoshop Menu Bar */}
      <div className="flex h-9 items-center justify-between gap-6 border-b border-[#2A2722] px-3">
        {/* Left: Brand Mark + Classic Menu Dropdowns */}
        <div className="flex items-center gap-4" ref={menuContainerRef}>
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <span
              className="flex h-5 w-5 items-center justify-center rounded-[4px] bg-[#E5A93C] text-[11px] font-bold text-[#17140F]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Cl
            </span>
            <span
              className="text-[13px] font-semibold tracking-tight text-[#F2EDE4]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              ChromaLayer
            </span>
          </div>

          <nav aria-label="Application menu" className="relative flex items-center gap-0.5 text-xs">
            {(
              [
                ['file', 'File', false],
                ['edit', 'Edit', true],
                ['layer', 'Layer', true],
                ['mask', 'Mask', true],
                ['view', 'View', true],
              ] as const
            ).map(([key, label, desktopOnly]) => (
              <div key={key} className={`relative ${desktopOnly ? 'hidden sm:block' : ''}`}>
                <button
                  type="button"
                  aria-expanded={openMenu === key}
                  onClick={() => setOpenMenu((cur) => (cur === key ? null : key))}
                  className={`rounded px-2.5 py-1 text-xs transition-colors whitespace-nowrap shrink-0 ${
                    openMenu === key
                      ? 'bg-[#2E2A24] text-[#F5EFE6]'
                      : 'text-[#BDB5A8] hover:bg-[#26231E] hover:text-[#F2EDE4]'
                  }`}
                >
                  {label}
                </button>

                {openMenu === key && (
                  <div
                    role="menu"
                    className="absolute left-0 top-full z-50 mt-1 w-56 rounded-md border border-[#3A352E] bg-[#211F1B] py-1 shadow-xl"
                  >
                    {key === 'file' && (
                      <>
                        <MenuItem
                          label="Open Image…"
                          shortcut="O"
                          onClick={() => runAndClose(onTriggerUpload)}
                        />
                        <MenuDivider />
                        <MenuItem
                          label="Sample: Studio Desk (5 Layers)"
                          onClick={() =>
                            runAndClose(() => void editor.loadPresetScene('studio-desk', false))
                          }
                        />
                        <MenuItem
                          label="Sample: Studio Desk (Flat Source)"
                          onClick={() =>
                            runAndClose(() => void editor.loadPresetScene('studio-desk', true))
                          }
                        />
                        <MenuItem
                          label="Sample: Tokyo Café (Flat)"
                          onClick={() =>
                            runAndClose(() => void editor.loadPresetScene('tokyo-cafe', true))
                          }
                        />
                        <MenuDivider />
                        <MenuItem
                          label="Export Editable .PSD"
                          shortcut="⌘E"
                          onClick={() => runAndClose(() => void editor.exportPsd())}
                        />
                        <MenuItem
                          label="Export Flattened .PNG"
                          onClick={() => runAndClose(() => void editor.exportPng())}
                        />
                      </>
                    )}

                    {key === 'edit' && (
                      <>
                        <MenuItem
                          label="Undo"
                          shortcut="⌘Z"
                          disabled={!editor.canUndo}
                          onClick={() => runAndClose(editor.undo)}
                        />
                        <MenuItem
                          label="Redo"
                          shortcut="⇧⌘Z"
                          disabled={!editor.canRedo}
                          onClick={() => runAndClose(editor.redo)}
                        />
                        <MenuDivider />
                        <MenuItem
                          label="Reset Active Layer Offset"
                          disabled={!activeLayer}
                          onClick={() =>
                            runAndClose(() => {
                              if (activeLayer) {
                                editor.updateLayer(
                                  activeLayer.id,
                                  { x: 0, y: 0, scale: 1 },
                                  `Reset ${activeLayer.name}`
                                );
                              }
                            })
                          }
                        />
                      </>
                    )}

                    {key === 'layer' && (
                      <>
                        <MenuItem
                          label="Split 5 Layers (Nano Banana 3)"
                          onClick={() => runAndClose(() => void editor.decomposeWithNanoBanana())}
                        />
                        <MenuItem
                          label="Unpack Studio Desk 5-Layer Demo"
                          onClick={() => runAndClose(() => void editor.runPresetDeskSplitDemo())}
                        />
                        <MenuDivider />
                        <MenuItem
                          label="New Empty Layer"
                          onClick={() => runAndClose(editor.addEmptyLayer)}
                        />
                        <MenuItem
                          label="Duplicate Active Layer"
                          disabled={!activeLayer}
                          onClick={() =>
                            runAndClose(() => activeLayer && editor.duplicateLayer(activeLayer.id))
                          }
                        />
                        <MenuItem
                          label="Flatten Visible Layers"
                          disabled={editor.layers.length <= 1}
                          onClick={() => runAndClose(() => void editor.flattenLayers())}
                        />
                      </>
                    )}

                    {key === 'mask' && (
                      <>
                        <MenuItem
                          label="Binary Mask Brush"
                          shortcut="B"
                          onClick={() => runAndClose(() => editor.setActiveTool('mask-brush'))}
                        />
                        <MenuItem
                          label="Toggle B/W Binary Mask View"
                          shortcut="Q"
                          onClick={() =>
                            runAndClose(() => editor.setShowBinaryMaskView((v) => !v))
                          }
                        />
                        <MenuDivider />
                        <MenuItem
                          label="Invert Binary Mask"
                          onClick={() => runAndClose(editor.invertMask)}
                        />
                        <MenuItem
                          label="Clear Binary Mask"
                          onClick={() => runAndClose(editor.clearMask)}
                        />
                      </>
                    )}

                    {key === 'view' && (
                      <>
                        <MenuItem
                          label="Zoom In"
                          shortcut="+"
                          onClick={() =>
                            runAndClose(() => editor.setZoom((z) => Math.min(2.5, z + 0.15)))
                          }
                        />
                        <MenuItem
                          label="Zoom Out"
                          shortcut="-"
                          onClick={() =>
                            runAndClose(() => editor.setZoom((z) => Math.max(0.25, z - 0.15)))
                          }
                        />
                        <MenuItem
                          label="Fit Canvas to Viewport"
                          shortcut="0"
                          onClick={() =>
                            runAndClose(() => {
                              editor.setZoom(0.68);
                              editor.setPan({ x: 0, y: 0 });
                            })
                          }
                        />
                        <MenuDivider />
                        <MenuItem
                          label={editor.showRulers ? 'Hide Rulers' : 'Show Rulers'}
                          onClick={() => runAndClose(() => editor.setShowRulers((v) => !v))}
                        />
                        <MenuItem
                          label={
                            editor.showTransformHandles
                              ? 'Hide Transform Controls'
                              : 'Show Transform Controls'
                          }
                          onClick={() =>
                            runAndClose(() => editor.setShowTransformHandles((v) => !v))
                          }
                        />
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </nav>
        </div>

        {/* Right: Demo Reel Toggle + Upload + Mobile Layers + Primary Export PSD */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleDemoBanner}
            className={`hidden h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors sm:flex whitespace-nowrap shrink-0 ${
              showDemoBanner
                ? 'bg-[#2C271E] text-[#E5A93C]'
                : 'text-[#B3ABA0] hover:bg-[#26231E] hover:text-[#F2EDE4]'
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            <span>15s Demo</span>
          </button>

          <button
            type="button"
            onClick={onTriggerUpload}
            className="hidden h-7 items-center gap-1.5 rounded border border-[#34302A] bg-[#24211D] px-2.5 text-xs font-medium text-[#E5DFD5] transition-colors hover:border-[#49433B] hover:bg-[#2C2924] md:flex whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Image</span>
          </button>

          <button
            type="button"
            onClick={onOpenMobileInspector}
            aria-label="Open layers and inspector panel"
            className="flex h-7 items-center gap-1.5 rounded border border-[#34302A] bg-[#24211D] px-2.5 text-xs font-medium text-[#E5DFD5] lg:hidden whitespace-nowrap shrink-0"
          >
            <Layers className="h-3.5 w-3.5 text-[#E5A93C]" />
            <span>Layers ({editor.layers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => void editor.exportPsd()}
            className="flex h-7 items-center gap-1.5 rounded bg-[#E5A93C] px-2.5 sm:px-3 text-xs font-semibold text-[#17140F] transition-colors hover:bg-[#EEB854] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export .PSD</span>
          </button>
        </div>
      </div>

      {/* Row 2: Classic Photoshop Contextual Tool Options Bar */}
      <div className="flex h-10 items-center justify-between gap-4 bg-[#201E1A] px-3 text-xs">
        <div className="flex min-w-0 items-center gap-3 overflow-x-auto">
          {/* Active Tool Indicator */}
          <div className="flex items-center gap-1.5 border-r border-[#332F29] pr-3 text-[#E5A93C] whitespace-nowrap shrink-0">
            {editor.activeTool === 'move' && <MousePointer2 className="h-3.5 w-3.5" />}
            {editor.activeTool === 'marquee' && <SquareDashedMousePointer className="h-3.5 w-3.5" />}
            {editor.activeTool === 'mask-brush' && <Paintbrush className="h-3.5 w-3.5" />}
            {editor.activeTool === 'mask-eraser' && <Eraser className="h-3.5 w-3.5" />}
            {editor.activeTool === 'magic-pick' && <Wand2 className="h-3.5 w-3.5" />}
            {editor.activeTool === 'hand' && <Hand className="h-3.5 w-3.5" />}
            {editor.activeTool === 'zoom' && <ZoomIn className="h-3.5 w-3.5" />}
            <span className="font-medium capitalize text-[#EAE5DC]">
              {editor.activeTool.replace('-', ' ')}
            </span>
          </div>

          {/* Undo / Redo quick cluster */}
          <div className="flex items-center gap-0.5 border-r border-[#332F29] pr-3 shrink-0">
            <button
              type="button"
              onClick={editor.undo}
              disabled={!editor.canUndo}
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              className="flex h-7 w-7 items-center justify-center rounded text-[#CFC8BC] hover:bg-[#2B2823] disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={editor.redo}
              disabled={!editor.canRedo}
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              className="flex h-7 w-7 items-center justify-center rounded text-[#CFC8BC] hover:bg-[#2B2823] disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Contextual Controls per Active Tool */}
          {(editor.activeTool === 'move' || editor.activeTool === 'magic-pick') && (
            <div className="flex items-center gap-3 shrink-0">
              <label className="flex cursor-pointer items-center gap-1.5 text-[#C5BEB2] whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={editor.autoSelectLayer}
                  onChange={(e) => editor.setAutoSelectLayer(e.target.checked)}
                  className="accent-[#E5A93C]"
                />
                <span>Auto-Select</span>
              </label>

              <label className="flex cursor-pointer items-center gap-1.5 text-[#C5BEB2] whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={editor.showTransformHandles}
                  onChange={(e) => editor.setShowTransformHandles(e.target.checked)}
                  className="accent-[#E5A93C]"
                />
                <span>Transform Controls</span>
              </label>

              {activeLayer && (
                <div className="hidden items-center gap-2 border-l border-[#332F29] pl-3 font-mono text-[11px] tabular-nums text-[#BDB5A8] xl:flex">
                  <span>X {Math.round(activeLayer.x)}</span>
                  <span>Y {Math.round(activeLayer.y)}</span>
                  <span>{Math.round(activeLayer.scale * 100)}%</span>
                </div>
              )}
            </div>
          )}

          {(editor.activeTool === 'mask-brush' ||
            editor.activeTool === 'mask-eraser' ||
            editor.activeTool === 'marquee') && (
            <div className="flex items-center gap-3 shrink-0">
              {editor.activeTool !== 'marquee' && (
                <label className="flex items-center gap-2 text-[#C5BEB2] whitespace-nowrap">
                  <span>Size</span>
                  <input
                    type="range"
                    min={8}
                    max={160}
                    value={editor.brushSize}
                    onChange={(e) => editor.setBrushSize(Number(e.target.value))}
                    aria-label="Mask brush size"
                    className="studio-slider w-24"
                  />
                  <span className="w-10 font-mono text-[11px] tabular-nums text-[#EAE5DC]">
                    {editor.brushSize}px
                  </span>
                </label>
              )}

              <button
                type="button"
                onClick={() => editor.setShowBinaryMaskView((v) => !v)}
                className={`flex h-6 items-center gap-1.5 rounded border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  editor.showBinaryMaskView
                    ? 'border-[#E5A93C] bg-[#2D281D] text-[#E5A93C]'
                    : 'border-[#35312B] bg-[#26231F] text-[#C8C0B4] hover:text-white'
                }`}
              >
                <Eye className="h-3 w-3" />
                <span>B/W Mask</span>
              </button>

              <button
                type="button"
                onClick={editor.invertMask}
                className="h-6 rounded border border-[#35312B] bg-[#26231F] px-2 text-[11px] text-[#C8C0B4] hover:border-[#4B453C] hover:text-white whitespace-nowrap"
              >
                Invert
              </button>

              <button
                type="button"
                onClick={editor.clearMask}
                disabled={editor.maskCoverage === 0}
                className="h-6 rounded border border-[#35312B] bg-[#26231F] px-2 text-[11px] text-[#C8C0B4] hover:border-[#4B453C] hover:text-white disabled:opacity-40 whitespace-nowrap"
              >
                Clear ({editor.maskCoverage}%)
              </button>
            </div>
          )}

          {(editor.activeTool === 'hand' || editor.activeTool === 'zoom') && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  editor.setZoom(0.68);
                  editor.setPan({ x: 0, y: 0 });
                }}
                className="h-6 rounded border border-[#35312B] bg-[#26231F] px-2.5 text-[11px] text-[#D7D0C5] hover:bg-[#2F2B25]"
              >
                Fit Screen
              </button>
              <button
                type="button"
                onClick={() => {
                  editor.setZoom(1);
                  editor.setPan({ x: 0, y: 0 });
                }}
                className="h-6 rounded border border-[#35312B] bg-[#26231F] px-2.5 text-[11px] text-[#D7D0C5] hover:bg-[#2F2B25]"
              >
                100%
              </button>
              <button
                type="button"
                onClick={() => editor.setPan({ x: 0, y: 0 })}
                className="flex h-6 items-center gap-1 rounded border border-[#35312B] bg-[#26231F] px-2 text-[11px] text-[#D7D0C5] hover:bg-[#2F2B25]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Center</span>
              </button>
            </div>
          )}
        </div>

        {/* Right: Nano Banana 3 Output Size + Primary Split Action */}
        <div className="flex items-center gap-2 shrink-0">
          <label className="hidden items-center gap-1.5 text-[11px] text-[#9C9488] sm:flex whitespace-nowrap">
            <span>Size</span>
            <select
              aria-label="Nano Banana 3 output resolution"
              value={editor.imageSize}
              onChange={(e) => editor.setImageSize(e.target.value as NanoBananaImageSize)}
              className="h-7 rounded border border-[#35312B] bg-[#181613] px-1.5 font-mono text-[11px] text-[#EAE5DC] focus:border-[#E5A93C] focus:outline-none"
            >
              <option value="1K">1K</option>
              <option value="2K">2K</option>
              <option value="4K">4K</option>
            </select>
          </label>

          <button
            type="button"
            disabled={editor.isProcessing}
            onClick={() => void editor.decomposeWithNanoBanana()}
            className="flex h-7 items-center gap-1.5 rounded border border-[#E5A93C]/50 bg-[#2C2519] px-3 text-xs font-medium text-[#F5D28A] transition-colors hover:bg-[#382F1F] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Layers className="h-3.5 w-3.5 text-[#E5A93C]" />
            <span>{editor.isProcessing ? 'Splitting…' : 'Split 5 Layers'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

function MenuItem({
  label,
  shortcut,
  disabled,
  onClick,
}: {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-[#E5DFD5] transition-colors hover:bg-[#2F2B24] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span>{label}</span>
      {shortcut && <span className="font-mono text-[10px] text-[#8E867B]">{shortcut}</span>}
    </button>
  );
}

function MenuDivider() {
  return <div className="my-1 border-t border-[#322E28]" />;
}
