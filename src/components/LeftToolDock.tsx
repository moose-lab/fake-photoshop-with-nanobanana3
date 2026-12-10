import {
  ArrowLeftRight,
  Eraser,
  Hand,
  MousePointer2,
  Paintbrush,
  SquareDashedMousePointer,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import type { NanoBananaEditorController } from '../hooks/useNanoBananaEditor';
import type { EditorTool } from '../sdk/nanoBananaTypes';

interface LeftToolDockProps {
  editor: NanoBananaEditorController;
}

const TOOL_ITEMS: ReadonlyArray<{
  id: EditorTool;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
}> = [
  { id: 'move', label: 'Move & Transform Layer', shortcut: 'V', icon: MousePointer2 },
  { id: 'marquee', label: 'Rectangular Mask Marquee', shortcut: 'M', icon: SquareDashedMousePointer },
  { id: 'mask-brush', label: 'Binary Mask Brush (Paint White Edit Zone)', shortcut: 'B', icon: Paintbrush },
  { id: 'mask-eraser', label: 'Mask Eraser (Restore Black Preserve Zone)', shortcut: 'E', icon: Eraser },
  { id: 'magic-pick', label: 'Quick Layer Picker', shortcut: 'W', icon: Wand2 },
  { id: 'hand', label: 'Hand Pan Viewport', shortcut: 'H', icon: Hand },
  { id: 'zoom', label: 'Zoom Viewport', shortcut: 'Z', icon: ZoomIn },
];

export function LeftToolDock({ editor }: LeftToolDockProps) {
  const isMaskTool =
    editor.activeTool === 'mask-brush' || editor.activeTool === 'mask-eraser';

  return (
    <aside
      aria-label="Photoshop tool dock"
      className="flex w-12 shrink-0 flex-col items-center justify-between border-r border-[#2E2B26] bg-[#1C1A17] py-2 select-none"
    >
      {/* Primary Vertical Tool Stack */}
      <div className="flex flex-col items-center gap-1">
        {TOOL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = editor.activeTool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => editor.setActiveTool(item.id)}
              aria-label={`${item.label} (${item.shortcut})`}
              aria-pressed={active}
              title={`${item.label} (${item.shortcut})`}
              className={`group relative flex h-9 w-9 items-center justify-center rounded transition-colors ${
                active
                  ? 'bg-[#2E291F] text-[#E5A93C] ring-1 ring-[#E5A93C]/50'
                  : 'text-[#A8A095] hover:bg-[#26231E] hover:text-[#F0EAE0]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="pointer-events-none absolute bottom-0.5 right-1 font-mono text-[8px] opacity-60">
                {item.shortcut}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bottom: Binary Mask Swatches (White = Edit / Black = Preserve) + Quick Mask Toggle */}
      <div className="flex flex-col items-center gap-3 border-t border-[#2E2B26] pt-3">
        <div className="relative h-9 w-9" title="Binary Mask Swatches: White = Edit, Black = Preserve">
          {/* Background Preserve Swatch (#000000) */}
          <button
            type="button"
            aria-label="Switch to Mask Eraser (Black Preserve)"
            onClick={() => editor.setActiveTool('mask-eraser')}
            className={`absolute bottom-0.5 right-0.5 h-5 w-5 rounded-[2px] border bg-[#0B0A09] ${
              editor.activeTool === 'mask-eraser'
                ? 'border-[#E5A93C] ring-1 ring-[#E5A93C]/60'
                : 'border-[#575148]'
            }`}
          />
          {/* Foreground Edit Swatch (#FFFFFF) */}
          <button
            type="button"
            aria-label="Switch to Mask Brush (White Edit)"
            onClick={() => editor.setActiveTool('mask-brush')}
            className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-[2px] border bg-[#F5F3EF] ${
              editor.activeTool === 'mask-brush'
                ? 'border-[#E5A93C] ring-1 ring-[#E5A93C]/60'
                : 'border-[#575148]'
            }`}
          />
          {/* Swap icon */}
          <button
            type="button"
            aria-label="Swap Mask Brush and Eraser"
            onClick={() =>
              editor.setActiveTool(
                editor.activeTool === 'mask-brush' ? 'mask-eraser' : 'mask-brush'
              )
            }
            className="absolute right-0 top-0 text-[#9B9387] hover:text-white"
          >
            <ArrowLeftRight className="h-2.5 w-2.5" />
          </button>
        </div>

        {/* Classic Photoshop Quick Mask Mode Button (Q) */}
        <button
          type="button"
          onClick={() => editor.setShowBinaryMaskView((v) => !v)}
          aria-label="Toggle Binary Mask B/W Overlay (Q)"
          aria-pressed={editor.showBinaryMaskView}
          title="Toggle B/W Binary Mask Preview (Q)"
          className={`flex h-8 w-8 items-center justify-center rounded border transition-colors ${
            editor.showBinaryMaskView || isMaskTool
              ? 'border-[#E05252]/70 bg-[#321D1C] text-[#F28B82]'
              : 'border-[#332F29] bg-[#23201C] text-[#9E968A] hover:text-[#EAE5DC]'
          }`}
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-[2px] border border-current">
            <span className="h-2 w-2 rounded-full bg-current" />
          </span>
        </button>
      </div>
    </aside>
  );
}
