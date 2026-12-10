import { useEffect, useRef, useState, type DragEvent } from 'react';
import { X } from 'lucide-react';
import { CanvasWorkspace } from './components/CanvasWorkspace';
import { DemoShowcaseBanner } from './components/DemoShowcaseBanner';
import { LeftToolDock } from './components/LeftToolDock';
import { RightInspectorPanels } from './components/RightInspectorPanels';
import { TopMenuBar } from './components/TopMenuBar';
import { useNanoBananaEditor } from './hooks/useNanoBananaEditor';

export default function App() {
  const editor = useNanoBananaEditor();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showDemoBanner, setShowDemoBanner] = useState(() => {
    if (typeof window === 'undefined') return true;
    return new URLSearchParams(window.location.search).get('autostart') !== '1';
  });
  const [isDragOver, setIsDragOver] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  // Authentic Photoshop single-key & modifier keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          editor.redo();
        } else {
          editor.undo();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        void editor.exportPsd();
        return;
      }

      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      switch (e.key.toLowerCase()) {
        case 'v':
          editor.setActiveTool('move');
          break;
        case 'm':
          editor.setActiveTool('marquee');
          break;
        case 'b':
          editor.setActiveTool('mask-brush');
          break;
        case 'e':
          editor.setActiveTool('mask-eraser');
          break;
        case 'w':
          editor.setActiveTool('magic-pick');
          break;
        case 'h':
          editor.setActiveTool('hand');
          break;
        case 'z':
          editor.setActiveTool('zoom');
          break;
        case 'q':
          editor.setShowBinaryMaskView((v) => !v);
          break;
        case '[':
          editor.setBrushSize((s) => Math.max(8, s - 8));
          break;
        case ']':
          editor.setBrushSize((s) => Math.min(160, s + 8));
          break;
        case '0':
          editor.setZoom(0.68);
          editor.setPan({ x: 0, y: 0 });
          break;
        case '=':
        case '+':
          editor.setZoom((z) => Math.min(2.5, Number((z + 0.12).toFixed(2))));
          break;
        case '-':
          editor.setZoom((z) => Math.max(0.25, Number((z - 0.12).toFixed(2))));
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editor]);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget === e.target) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void editor.uploadFlatImage(file);
    }
  };

  const triggerUpload = () => {
    fileInputRef.current?.click();
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#141311] text-[#EAE5DC]"
    >
      {/* Hidden native file input for image uploads */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Upload flat image"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void editor.uploadFlatImage(file);
          }
          e.target.value = '';
        }}
      />

      {/* Top 15-Second Silent HD Workflow Showcase (Collapsible) */}
      {showDemoBanner && (
        <DemoShowcaseBanner
          onTryLive={() => {
            setShowDemoBanner(false);
            editor.setActiveTool('move');
          }}
          onDismiss={() => setShowDemoBanner(false)}
        />
      )}

      {/* Classic Photoshop Menu Bar + Contextual Tool Options Bar */}
      <TopMenuBar
        editor={editor}
        showDemoBanner={showDemoBanner}
        onToggleDemoBanner={() => setShowDemoBanner((v) => !v)}
        onTriggerUpload={triggerUpload}
        onOpenMobileInspector={() => setMobileInspectorOpen(true)}
      />

      {/* Classic 3-Column Photoshop Workstation */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Column 1: Vertical Tool Dock */}
        <LeftToolDock editor={editor} />

        {/* Column 2: Multi-Layer Interactive Canvas Workspace */}
        <CanvasWorkspace editor={editor} onTriggerUpload={triggerUpload} />

        {/* Column 3: Docked Inspector & Layers Panel (Desktop) */}
        <div className="hidden lg:flex">
          <RightInspectorPanels editor={editor} />
        </div>

        {mobileInspectorOpen && (
          <div className="fixed inset-0 z-40 flex justify-end bg-black/60 lg:hidden">
            <div className="relative flex h-full max-w-[90vw]">
              <button
                type="button"
                aria-label="Close layers drawer"
                onClick={() => setMobileInspectorOpen(false)}
                className="absolute -left-10 top-3 flex h-8 w-8 items-center justify-center rounded bg-[#1F1D19] text-[#EAE5DC]"
              >
                <X className="h-4 w-4" />
              </button>
              <RightInspectorPanels editor={editor} />
            </div>
          </div>
        )}
      </div>

      {/* Full-window Dropzone Overlay when dragging an image file from disk */}
      {isDragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#141311]/85 backdrop-blur-xs">
          <div className="rounded-lg border-2 border-dashed border-[#E5A93C] bg-[#1E1C18] px-8 py-6 text-center">
            <p
              className="text-base font-semibold text-[#F5D28A]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Drop Flat Image to Open in ChromaLayer
            </p>
            <p className="mt-1 text-xs text-[#A8A095]">
              PNG, JPEG, or WebP · Ready for 5-Layer Decomposition &amp; Binary Mask Editing
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
