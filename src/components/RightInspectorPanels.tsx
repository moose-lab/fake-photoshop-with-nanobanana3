import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  History,
  Layers,
  Lock,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { NanoBananaEditorController } from '../hooks/useNanoBananaEditor';
import type { LayerBlendMode } from '../sdk/nanoBananaTypes';

interface RightInspectorPanelsProps {
  editor: NanoBananaEditorController;
}

type TopPanelTab = 'properties' | 'decompose' | 'history';

const BLEND_MODES: ReadonlyArray<{ value: LayerBlendMode; label: string }> = [
  { value: 'source-over', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'darken', label: 'Darken' },
  { value: 'lighten', label: 'Lighten' },
];

export function RightInspectorPanels({ editor }: RightInspectorPanelsProps) {
  const [topTab, setTopTab] = useState<TopPanelTab>('properties');
  const activeLayer = editor.activeLayer;

  // Photoshop displays top layer first (reverse of bottom-to-top render order)
  const displayLayers = [...editor.layers].reverse();

  return (
    <aside
      aria-label="Inspector and Layers panel"
      className="flex w-[308px] shrink-0 flex-col border-l border-[#2E2B26] bg-[#1C1A17] select-none"
    >
      {/* Top Docked Panel: Properties | Nano Banana 3 | History */}
      <div className="flex h-[40%] min-h-[205px] flex-col border-b border-[#2E2B26]">
        <div
          role="tablist"
          aria-label="Inspector tabs"
          className="flex h-9 shrink-0 items-center border-b border-[#2A2722] bg-[#181613] px-1.5 gap-0.5"
        >
          {(
            [
              ['properties', 'Properties', SlidersHorizontal],
              ['decompose', 'Split Plan', Sparkles],
              ['history', 'History', History],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = topTab === id;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setTopTab(id)}
                className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#26231E] text-[#F2EDE4]'
                    : 'text-[#8F877B] hover:text-[#D5CEC3]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 text-xs">
          {topTab === 'properties' && (
            <div className="flex flex-col gap-3">
              {activeLayer ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#EFEAE1] truncate">
                      {activeLayer.name}
                    </span>
                    <span className="font-mono text-[10px] text-[#9A9286] shrink-0">
                      {activeLayer.kind}
                    </span>
                  </div>

                  {/* Transform Coordinate Inputs */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex items-center justify-between rounded border border-[#322E28] bg-[#151411] px-2 py-1.5">
                      <span className="text-[11px] text-[#8E867B]">X</span>
                      <input
                        type="number"
                        value={Math.round(activeLayer.x)}
                        disabled={activeLayer.locked}
                        onChange={(e) =>
                          editor.updateLayer(activeLayer.id, { x: Number(e.target.value) })
                        }
                        className="w-16 bg-transparent text-right font-mono text-[11px] tabular-nums text-[#F0EAE0] focus:outline-none"
                      />
                    </label>
                    <label className="flex items-center justify-between rounded border border-[#322E28] bg-[#151411] px-2 py-1.5">
                      <span className="text-[11px] text-[#8E867B]">Y</span>
                      <input
                        type="number"
                        value={Math.round(activeLayer.y)}
                        disabled={activeLayer.locked}
                        onChange={(e) =>
                          editor.updateLayer(activeLayer.id, { y: Number(e.target.value) })
                        }
                        className="w-16 bg-transparent text-right font-mono text-[11px] tabular-nums text-[#F0EAE0] focus:outline-none"
                      />
                    </label>
                  </div>

                  {/* Scale Slider */}
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9E968A]">Scale</span>
                      <span className="font-mono tabular-nums text-[#EAE5DC]">
                        {Math.round(activeLayer.scale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={220}
                      value={Math.round(activeLayer.scale * 100)}
                      disabled={activeLayer.locked}
                      onChange={(e) =>
                        editor.updateLayer(activeLayer.id, { scale: Number(e.target.value) / 100 })
                      }
                      aria-label="Layer scale percentage"
                      className="studio-slider w-full"
                    />
                  </div>
                </>
              ) : (
                <p className="text-[#8E867B]">Select a layer to inspect transforms.</p>
              )}

              {/* Binary Mask Live Preview Block */}
              <div className="border-t border-[#2C2924] pt-2.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[#D5CEC3]">
                    Binary Mask Channel
                  </span>
                  <span className="font-mono text-[10.5px] tabular-nums text-[#9B9387]">
                    {editor.maskCoverage}% white
                  </span>
                </div>

                {editor.binaryMaskPreviewUrl ? (
                  <div className="flex items-center gap-2.5">
                    <img
                      src={editor.binaryMaskPreviewUrl}
                      alt="1-bit binary mask preview"
                      referrerPolicy="no-referrer"
                      className="h-14 w-[74px] rounded border border-[#3B362E] bg-black object-cover"
                    />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <p className="text-[10.5px] leading-snug text-[#9C9488]">
                        White = edit region, Black = preserved. Ready for{' '}
                        <span className="font-mono text-[#D5C39E]">reference_type: mask</span>.
                      </p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={editor.invertMask}
                          className="rounded border border-[#36322B] bg-[#24211D] px-2 py-0.5 text-[10.5px] text-[#D8D1C6] hover:bg-[#2F2B25]"
                        >
                          Invert
                        </button>
                        <button
                          type="button"
                          onClick={editor.clearMask}
                          className="rounded border border-[#36322B] bg-[#24211D] px-2 py-0.5 text-[10.5px] text-[#D8D1C6] hover:text-[#F28B82]"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] leading-relaxed text-[#8A8277]">
                    No mask painted yet. Pick the{' '}
                    <button
                      type="button"
                      onClick={() => editor.setActiveTool('mask-brush')}
                      className="text-[#E5A93C] underline-offset-2 hover:underline"
                    >
                      Mask Brush (B)
                    </button>{' '}
                    to mark any region for localized editing.
                  </p>
                )}
              </div>
            </div>
          )}

          {topTab === 'decompose' && (
            <div className="flex flex-col gap-2.5">
              <p className="text-[11px] leading-relaxed text-[#9C9488]">
                Configure the 5 coordinate-locked layers requested from{' '}
                <span className="font-mono text-[#E0CEAA]">gemini-nano-banana-3</span> (Layer 0 is
                the inpainted opaque background).
              </p>

              <div className="flex flex-col gap-1.5">
                {editor.layerSpecs.map((spec, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col gap-1 rounded border border-[#2F2B25] bg-[#161512] p-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] tabular-nums text-[#E5A93C]">
                        L{idx}
                      </span>
                      <input
                        type="text"
                        value={spec.name}
                        aria-label={`Layer ${idx} name`}
                        onChange={(e) => {
                          const val = e.target.value;
                          editor.setLayerSpecs((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, name: val } : item))
                          );
                        }}
                        className="min-w-0 flex-1 bg-transparent text-[11.5px] font-medium text-[#EFEAE1] focus:outline-none"
                      />
                    </div>
                    <input
                      type="text"
                      value={spec.description}
                      aria-label={`Layer ${idx} description`}
                      onChange={(e) => {
                        const val = e.target.value;
                        editor.setLayerSpecs((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, description: val } : item
                          )
                        );
                      }}
                      className="w-full bg-transparent text-[10.5px] text-[#9A9286] focus:text-[#D5CEC3] focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={editor.isProcessing}
                  onClick={() => void editor.decomposeWithNanoBanana()}
                  className="flex h-8 w-full items-center justify-center gap-1.5 rounded bg-[#E5A93C] text-xs font-semibold text-[#17140F] hover:bg-[#EEB854] disabled:opacity-50"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Run Nano Banana 3 Split</span>
                </button>
                <button
                  type="button"
                  onClick={() => void editor.runPresetDeskSplitDemo()}
                  className="h-7 w-full rounded border border-[#35312B] bg-[#23201C] text-[11px] text-[#D5CEC3] hover:bg-[#2C2822]"
                >
                  Load 5 Pre-Split Studio Desk Layers
                </button>
              </div>
            </div>
          )}

          {topTab === 'history' && (
            <div className="flex flex-col gap-1">
              {editor.history.map((entry, idx) => {
                const isCurrent = idx === editor.historyIndex;
                const isFuture = idx > editor.historyIndex;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => editor.jumpToHistory(idx)}
                    className={`flex items-center justify-between rounded px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
                      isCurrent
                        ? 'bg-[#2E291F] font-medium text-[#F5D692]'
                        : isFuture
                          ? 'text-[#6A645B] hover:bg-[#23201C]'
                          : 'text-[#C8C0B4] hover:bg-[#24211D]'
                    }`}
                  >
                    <span className="truncate">{entry.label}</span>
                    <span className="ml-2 shrink-0 font-mono text-[10px] tabular-nums opacity-60">
                      #{idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Docked Panel: Classic Photoshop Layers Stack */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#2A2722] bg-[#181613] px-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#EFEAE1]">
            <Layers className="h-3.5 w-3.5 text-[#E5A93C]" />
            <span>Layers</span>
          </div>
          <span className="font-mono text-[10.5px] tabular-nums text-[#8F877B]">
            {editor.layers.length}
          </span>
        </div>

        {/* Blend Mode & Opacity Bar */}
        <div className="flex shrink-0 items-center gap-2 border-b border-[#2A2722] bg-[#1F1D19] px-3 py-2 text-xs">
          <select
            aria-label="Active layer blend mode"
            disabled={!activeLayer}
            value={activeLayer?.blendMode ?? 'source-over'}
            onChange={(e) =>
              activeLayer &&
              editor.updateLayer(
                activeLayer.id,
                { blendMode: e.target.value as LayerBlendMode },
                `Blend ${activeLayer.name} (${e.target.value})`
              )
            }
            className="h-7 flex-1 rounded border border-[#34302A] bg-[#151411] px-2 text-[11.5px] text-[#EAE5DC] focus:border-[#E5A93C] focus:outline-none disabled:opacity-40"
          >
            {BLEND_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 text-[11px] text-[#9E968A]">
            <span>Opacity</span>
            <input
              type="range"
              min={0}
              max={100}
              disabled={!activeLayer}
              value={activeLayer?.opacity ?? 100}
              onChange={(e) =>
                activeLayer &&
                editor.updateLayer(activeLayer.id, { opacity: Number(e.target.value) })
              }
              aria-label="Active layer opacity"
              className="studio-slider w-16"
            />
            <span className="w-8 text-right font-mono text-[10.5px] tabular-nums text-[#EAE5DC]">
              {activeLayer?.opacity ?? 100}%
            </span>
          </label>
        </div>

        {/* Layer Rows (Top Layer First, Classic PS Order) */}
        <div
          data-testid="layers-list"
          className="min-h-0 flex-1 divide-y divide-[#26231E] overflow-y-auto"
        >
          {displayLayers.map((layer, visualIndex) => {
            const isSelected = layer.id === editor.activeLayerId;
            const isTop = visualIndex === 0;
            const isBottom = visualIndex === displayLayers.length - 1;

            return (
              <div
                key={layer.id}
                className={`group flex items-center gap-2 px-2 py-2 transition-colors ${
                  isSelected ? 'bg-[#2C271E]' : 'bg-transparent hover:bg-[#23201C]'
                }`}
              >
                {/* Eye Visibility Toggle */}
                <button
                  type="button"
                  onClick={() => editor.toggleLayerVisibility(layer.id)}
                  aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded transition-colors ${
                    layer.visible
                      ? 'text-[#D8D1C6] hover:bg-[#353028]'
                      : 'text-[#625C53] hover:bg-[#2B2721]'
                  }`}
                >
                  {layer.visible ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5" />
                  )}
                </button>

                {/* Clickable Layer Body (Native button for accessibility) */}
                <button
                  type="button"
                  onClick={() => editor.setActiveLayerId(layer.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <div className="studio-checkerboard-sm relative h-9 w-11 shrink-0 overflow-hidden rounded-[3px] border border-[#3D3830]">
                    {layer.imageUrl ? (
                      <img
                        src={layer.imageUrl}
                        alt={layer.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center font-mono text-[9px] text-[#7D756A]">
                        EMPTY
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-xs ${
                        isSelected ? 'font-semibold text-[#F8E9C8]' : 'font-medium text-[#E4DED4]'
                      }`}
                    >
                      {layer.name}
                    </p>
                    <p className="truncate font-mono text-[10px] tabular-nums text-[#8F877B]">
                      {layer.kind === 'background'
                        ? 'Inpainted BG'
                        : layer.kind === 'mask-edit'
                          ? 'Binary Mask Edit'
                          : layer.kind === 'flat'
                            ? 'Flat Source'
                            : 'RGBA Cutout'}{' '}
                      · {layer.opacity}%
                    </p>
                  </div>
                </button>

                {/* Reorder & Lock Controls */}
                <div className="flex shrink-0 items-center gap-0.5 opacity-75 group-hover:opacity-100">
                  <button
                    type="button"
                    disabled={isTop}
                    onClick={() => editor.reorderLayer(layer.id, 'up')}
                    aria-label={`Move ${layer.name} up`}
                    className="flex h-6 w-6 items-center justify-center rounded text-[#A69E92] hover:bg-[#363128] hover:text-white disabled:opacity-25"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={isBottom}
                    onClick={() => editor.reorderLayer(layer.id, 'down')}
                    aria-label={`Move ${layer.name} down`}
                    className="flex h-6 w-6 items-center justify-center rounded text-[#A69E92] hover:bg-[#363128] hover:text-white disabled:opacity-25"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.toggleLayerLock(layer.id)}
                    aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`}
                    className={`flex h-6 w-6 items-center justify-center rounded hover:bg-[#363128] ${
                      layer.locked ? 'text-[#E5A93C]' : 'text-[#7F776B]'
                    }`}
                  >
                    {layer.locked ? (
                      <Lock className="h-3 w-3" />
                    ) : (
                      <Unlock className="h-3 w-3" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Classic Photoshop Layers Footer Bar */}
        <div className="flex h-9 shrink-0 items-center justify-between border-t border-[#2C2924] bg-[#181613] px-2.5">
          <button
            type="button"
            disabled={editor.layers.length <= 1}
            onClick={() => void editor.flattenLayers()}
            className="rounded px-2 py-1 text-[11px] text-[#A8A095] hover:bg-[#26231E] hover:text-[#F2EDE4] disabled:opacity-35"
          >
            Flatten
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={editor.addEmptyLayer}
              aria-label="New empty layer"
              title="New empty layer"
              className="flex h-7 w-7 items-center justify-center rounded text-[#BEB6AA] hover:bg-[#282520] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!activeLayer}
              onClick={() => activeLayer && editor.duplicateLayer(activeLayer.id)}
              aria-label="Duplicate selected layer"
              title="Duplicate selected layer"
              className="flex h-7 w-7 items-center justify-center rounded text-[#BEB6AA] hover:bg-[#282520] hover:text-white disabled:opacity-35"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!activeLayer || editor.layers.length <= 1}
              onClick={() => activeLayer && editor.deleteLayer(activeLayer.id)}
              aria-label="Delete selected layer"
              title="Delete selected layer"
              className="flex h-7 w-7 items-center justify-center rounded text-[#BEB6AA] hover:bg-[#321F1E] hover:text-[#F28B82] disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
