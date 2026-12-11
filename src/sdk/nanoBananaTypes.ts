/**
 * Shared TypeScript contracts for the Gemini Nano Banana 3
 * Interactions API (v1beta) layer decomposition & binary mask pipeline.
 *
 * Designed to be clean, framework-agnostic, and easy to fork.
 */

export type NanoBananaAspectRatio =
  | '1:1'
  | '2:3'
  | '3:2'
  | '3:4'
  | '4:3'
  | '4:5'
  | '5:4'
  | '9:16'
  | '16:9'
  | '21:9';

export type NanoBananaImageSize = '1K' | '2K' | '4K';

export type SupportedImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp';

export type LayerBlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten';

export type LayerKind =
  | 'background'
  | 'foreground'
  | 'lighting'
  | 'mask-edit'
  | 'flat'
  | 'empty';

export interface LayerSpec {
  /** Human-readable layer name shown in the Layers Panel & exported PSD */
  name: string;
  /** Semantic role hint sent to Nano Banana 3 during decomposition */
  description: string;
  kind: LayerKind;
}

export interface DecomposeRequest {
  /** Base64 image data (with or without data URL prefix) */
  imageBase64: string;
  mimeType: SupportedImageMimeType;
  aspectRatio: NanoBananaAspectRatio;
  imageSize?: NanoBananaImageSize;
  /** 3 to 6 ordered layer definitions (index 0 = inpainted background) */
  layers: LayerSpec[];
}

export interface DecomposedLayerPayload {
  index: number;
  name: string;
  kind: LayerKind;
  mimeType: string;
  /** Data URL ready to load into an HTMLImageElement / Canvas */
  dataUrl: string;
}

export type NanoBananaProvider = 'fal' | 'gemini';

export interface DecomposeResponse {
  interactionId: string | null;
  model: 'gemini-nano-banana-3' | 'google/nano-banana-3/edit';
  provider: NanoBananaProvider;
  elapsedMs: number;
  layers: DecomposedLayerPayload[];
}

export interface MaskEditRequest {
  /** Base flattened or layer image to edit (base64 or data URL) */
  baseImageBase64: string;
  baseMimeType: SupportedImageMimeType;
  /**
   * Strict binary PNG mask of identical pixel dimensions:
   * - #FFFFFF (white) = region to regenerate / edit
   * - #000000 (black) = region to preserve untouched
   */
  maskImageBase64: string;
  prompt: string;
  aspectRatio: NanoBananaAspectRatio;
  imageSize?: NanoBananaImageSize;
  /** Optional multi-turn chaining via Interactions API */
  previousInteractionId?: string;
}

export interface MaskEditResponse {
  interactionId: string | null;
  model: 'gemini-nano-banana-3' | 'google/nano-banana-3/edit';
  provider: NanoBananaProvider;
  elapsedMs: number;
  mimeType: string;
  dataUrl: string;
}

export interface NanoBananaApiErrorBody {
  error: string;
  code:
    | 'API_KEY_MISSING'
    | 'PERMISSION_DENIED'
    | 'RESOURCE_EXHAUSTED'
    | 'INVALID_ARGUMENT'
    | 'UPSTREAM_ERROR';
  hint?: string;
}

export interface StudioLayer {
  id: string;
  name: string;
  kind: LayerKind;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..100
  blendMode: LayerBlendMode;
  /** Translation offset in document pixel coordinates */
  x: number;
  y: number;
  /** Uniform scale multiplier (1 = 100%) */
  scale: number;
  /** Source data URL or bundled asset URL */
  imageUrl: string | null;
  /** Intrinsic placement rect inside document space (defaults to full document) */
  width: number;
  height: number;
  /** Optional subtle synthesized contact shadow for studio cutout presets */
  dropShadow?: {
    offsetX: number;
    offsetY: number;
    blur: number;
    color: string;
  };
  /** Optional metadata about the interaction that produced this layer */
  interactionId?: string | null;
  /** Whether a localized mask edit generated this layer */
  hasMaskBadge?: boolean;
}

export interface EditorHistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  layers: StudioLayer[];
  activeLayerId: string | null;
}

export type EditorTool =
  | 'move'
  | 'marquee'
  | 'mask-brush'
  | 'mask-eraser'
  | 'magic-pick'
  | 'hand'
  | 'zoom';

export interface MaskBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
