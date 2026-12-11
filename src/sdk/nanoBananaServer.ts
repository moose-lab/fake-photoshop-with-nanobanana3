/**
 * Clean server-side SDK wrapper for Nano Banana 3 supporting BOTH:
 *   1. fal.ai (`google/nano-banana-3/edit` via Queue API) when `FAL_KEY` is configured
 *   2. Direct Google GenAI Interactions API (`gemini-nano-banana-3` on `v1beta`) when `GEMINI_API_KEY` is configured
 *
 * Exposes two high-level workflows:
 *   - `decomposeLayers` — Splits a flat image into N coordinate-locked RGBA layers
 *     (Layer 0 = cleanly inpainted background, Layers 1..N = transparent cutouts).
 *   - `editWithBinaryMask` — Performs precision localized hard-mask editing using
 *     a same-resolution 1-bit binary PNG mask (#FFFFFF = edit, #000000 = preserve).
 */

import { GoogleGenAI } from '@google/genai';
import { buildDecomposePrompt, stripBase64Prefix } from './canvasBridge.ts';
import type {
  DecomposeRequest,
  DecomposeResponse,
  DecomposedLayerPayload,
  MaskEditRequest,
  MaskEditResponse,
  NanoBananaApiErrorBody,
  NanoBananaProvider,
} from './nanoBananaTypes.ts';

const FAL_QUEUE_ENDPOINT = 'https://queue.fal.run/google/nano-banana-3/edit';
const FAL_POLL_INTERVAL_MS = 1200;
const FAL_MAX_WAIT_MS = 240_000;

export class NanoBananaApiError extends Error {
  readonly statusCode: number;
  readonly body: NanoBananaApiErrorBody;

  constructor(statusCode: number, body: NanoBananaApiErrorBody) {
    super(body.error);
    this.name = 'NanoBananaApiError';
    this.statusCode = statusCode;
    this.body = body;
  }
}

interface InteractionContentBlock {
  type?: string;
  data?: string;
  mime_type?: string;
  text?: string;
}

interface InteractionStep {
  type?: string;
  content?: InteractionContentBlock[];
}

interface InteractionResultShape {
  id?: string;
  steps?: InteractionStep[];
  output_image?: {
    data?: string;
    mime_type?: string;
  } | null;
}

interface FalQueueSubmitResponse {
  request_id?: string;
  status_url?: string;
  response_url?: string;
  detail?: unknown;
}

interface FalQueueStatusResponse {
  status?: 'IN_QUEUE' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
  error?: string;
}

interface FalImageFile {
  url?: string;
  content_type?: string;
}

interface FalEditOutput {
  images?: FalImageFile[];
  description?: string;
  detail?: unknown;
}

function isAllowedFalQueueUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname === 'queue.fal.run';
  } catch {
    return false;
  }
}

function isAllowedFalMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'fal.media' ||
      host.endsWith('.fal.media') ||
      host === 'storage.googleapis.com'
    );
  } catch {
    return false;
  }
}

function toDataUrl(base64OrDataUrl: string, mimeType: string): string {
  const trimmed = base64OrDataUrl.trim();
  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  return `data:${mimeType};base64,${stripBase64Prefix(trimmed)}`;
}

async function resolveFalImageToDataUrl(file: FalImageFile): Promise<{
  mimeType: string;
  dataUrl: string;
}> {
  const rawUrl = file.url?.trim() ?? '';
  const fallbackMime = file.content_type || 'image/png';

  if (rawUrl.startsWith('data:image/')) {
    const mimeMatch = rawUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    return {
      mimeType: mimeMatch?.[1] || fallbackMime,
      dataUrl: rawUrl,
    };
  }

  if (!isAllowedFalMediaUrl(rawUrl)) {
    throw new NanoBananaApiError(502, {
      error: 'Received an unexpected media host from fal.ai.',
      code: 'UPSTREAM_ERROR',
    });
  }

  const res = await fetch(rawUrl);
  if (!res.ok) {
    throw new NanoBananaApiError(502, {
      error: `Failed to download generated layer image (${res.status}).`,
      code: 'UPSTREAM_ERROR',
    });
  }

  const arrayBuf = await res.arrayBuffer();
  const mimeType = res.headers.get('content-type')?.split(';')[0] || fallbackMime;
  const base64 = Buffer.from(arrayBuf).toString('base64');
  return {
    mimeType,
    dataUrl: `data:${mimeType};base64,${base64}`,
  };
}

export interface NanoBananaServerOptions {
  falKey?: string;
  geminiApiKey?: string;
}

export class NanoBananaServerClient {
  private readonly falKey: string;
  private readonly geminiApiKey: string;
  private readonly betaClient: GoogleGenAI | null;

  constructor(options?: NanoBananaServerOptions | string) {
    if (typeof options === 'string') {
      this.falKey = (process.env.FAL_KEY ?? '').trim();
      this.geminiApiKey = options.trim();
    } else {
      this.falKey = (options?.falKey ?? process.env.FAL_KEY ?? '').trim();
      this.geminiApiKey = (options?.geminiApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    }

    this.betaClient = this.geminiApiKey
      ? new GoogleGenAI({
          apiKey: this.geminiApiKey,
          httpOptions: {
            apiVersion: 'v1beta',
            timeout: 300_000,
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        })
      : null;
  }

  get activeProvider(): NanoBananaProvider | 'none' {
    if (this.falKey) return 'fal';
    if (this.betaClient) return 'gemini';
    return 'none';
  }

  get isConfigured(): boolean {
    return this.activeProvider !== 'none';
  }

  private async runFalQueue(
    inputPayload: Record<string, unknown>
  ): Promise<{ requestId: string | null; output: FalEditOutput }> {
    const authHeaders = {
      Authorization: `Key ${this.falKey}`,
      'Content-Type': 'application/json',
    };

    const submitRes = await fetch(FAL_QUEUE_ENDPOINT, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(inputPayload),
    });

    const submitJson = (await submitRes.json().catch(() => ({}))) as FalQueueSubmitResponse;
    if (!submitRes.ok) {
      throw mapFalHttpError(submitRes.status, submitJson);
    }

    const requestId = submitJson.request_id ?? null;
    const statusUrl = submitJson.status_url;
    const responseUrl = submitJson.response_url;

    if (
      !statusUrl ||
      !responseUrl ||
      !isAllowedFalQueueUrl(statusUrl) ||
      !isAllowedFalQueueUrl(responseUrl)
    ) {
      throw new NanoBananaApiError(502, {
        error: 'fal.ai queue did not return valid status and response URLs.',
        code: 'UPSTREAM_ERROR',
      });
    }

    const deadline = Date.now() + FAL_MAX_WAIT_MS;
    while (Date.now() < deadline) {
      const statusRes = await fetch(statusUrl, {
        headers: { Authorization: `Key ${this.falKey}` },
      });
      const statusJson = (await statusRes.json().catch(() => ({}))) as FalQueueStatusResponse;
      if (!statusRes.ok) {
        throw mapFalHttpError(statusRes.status, statusJson);
      }

      if (statusJson.status === 'COMPLETED') {
        const resultRes = await fetch(responseUrl, {
          headers: { Authorization: `Key ${this.falKey}` },
        });
        const output = (await resultRes.json().catch(() => ({}))) as FalEditOutput;
        if (!resultRes.ok) {
          throw mapFalHttpError(resultRes.status, output);
        }
        return { requestId, output };
      }

      if (statusJson.status === 'FAILED') {
        throw new NanoBananaApiError(502, {
          error: statusJson.error || 'fal.ai Nano Banana 3 job failed.',
          code: 'UPSTREAM_ERROR',
        });
      }

      await new Promise((resolve) => setTimeout(resolve, FAL_POLL_INTERVAL_MS));
    }

    throw new NanoBananaApiError(504, {
      error: 'fal.ai Nano Banana 3 request timed out while waiting in queue.',
      code: 'UPSTREAM_ERROR',
    });
  }

  private async runWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        const status = extractHttpStatus(err);
        if (status && status >= 400 && status < 500) {
          throw mapUpstreamError(err);
        }
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
        }
      }
    }
    throw mapUpstreamError(lastError);
  }

  /**
   * Splits a flat raster photograph into 3–6 aligned layers.
   * Routes to fal.ai `google/nano-banana-3/edit` (`limit_generations: false`)
   * when `FAL_KEY` is configured, or Google GenAI `v1beta` Interactions API otherwise.
   */
  async decomposeLayers(req: DecomposeRequest): Promise<DecomposeResponse> {
    if (this.falKey) {
      return this.decomposeWithFal(req);
    }
    if (this.betaClient) {
      return this.decomposeWithGemini(req);
    }
    throw new NanoBananaApiError(503, {
      error: 'Neither FAL_KEY nor GEMINI_API_KEY is configured on the server.',
      code: 'API_KEY_MISSING',
      hint: 'Set FAL_KEY (fal.ai) or GEMINI_API_KEY in server environment variables / .env to run live Nano Banana 3 decomposition.',
    });
  }

  private async decomposeWithFal(req: DecomposeRequest): Promise<DecomposeResponse> {
    const startedAt = Date.now();
    const sourceDataUrl = toDataUrl(req.imageBase64, req.mimeType);
    const prompt = buildDecomposePrompt(req.layers);

    const { requestId, output } = await this.runFalQueue({
      prompt,
      image_urls: [sourceDataUrl],
      aspect_ratio: req.aspectRatio,
      resolution: req.imageSize ?? '1K',
      output_format: 'png',
      background: 'auto',
      thinking_level: 'high',
      limit_generations: false,
      num_images: 1,
      sync_mode: false,
    });

    const rawImages = output.images ?? [];
    if (rawImages.length === 0) {
      throw new NanoBananaApiError(502, {
        error: 'fal.ai google/nano-banana-3/edit returned zero layer images.',
        code: 'UPSTREAM_ERROR',
      });
    }

    const resolved = await Promise.all(rawImages.map((img) => resolveFalImageToDataUrl(img)));

    const layers: DecomposedLayerPayload[] = resolved.map((item, index) => {
      const spec = req.layers[index];
      return {
        index,
        name: spec?.name ?? (index === 0 ? 'Inpainted Background' : `Layer ${index}`),
        kind: spec?.kind ?? (index === 0 ? 'background' : 'foreground'),
        mimeType: item.mimeType,
        dataUrl: item.dataUrl,
      };
    });

    return {
      interactionId: requestId,
      model: 'google/nano-banana-3/edit',
      provider: 'fal',
      elapsedMs: Date.now() - startedAt,
      layers,
    };
  }

  private async decomposeWithGemini(req: DecomposeRequest): Promise<DecomposeResponse> {
    const client = this.betaClient!;
    const startedAt = Date.now();
    const cleanBase64 = stripBase64Prefix(req.imageBase64);
    const prompt = buildDecomposePrompt(req.layers);

    const interaction = await this.runWithRetry(async () => {
      return (await client.interactions.create({
        model: 'gemini-nano-banana-3',
        input: [
          {
            type: 'image',
            data: cleanBase64,
            mime_type: req.mimeType,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        generation_config: {
          thinking_level: 'high',
        },
        response_format: {
          type: 'image',
          mime_type: 'image/png',
          aspect_ratio: req.aspectRatio,
          image_size: req.imageSize ?? '1K',
        },
      } as Parameters<typeof client.interactions.create>[0])) as unknown as InteractionResultShape;
    });

    const imageBlocks = collectOutputImages(interaction);
    if (imageBlocks.length === 0) {
      throw new NanoBananaApiError(502, {
        error: 'Nano Banana 3 did not return any image layer blocks.',
        code: 'UPSTREAM_ERROR',
      });
    }

    const layers: DecomposedLayerPayload[] = imageBlocks.map((block, index) => {
      const spec = req.layers[index];
      const mimeType = block.mimeType || 'image/png';
      return {
        index,
        name: spec?.name ?? (index === 0 ? 'Inpainted Background' : `Layer ${index}`),
        kind: spec?.kind ?? (index === 0 ? 'background' : 'foreground'),
        mimeType,
        dataUrl: `data:${mimeType};base64,${block.data}`,
      };
    });

    return {
      interactionId: interaction.id ?? null,
      model: 'gemini-nano-banana-3',
      provider: 'gemini',
      elapsedMs: Date.now() - startedAt,
      layers,
    };
  }

  /**
   * Performs localized hard-mask editing using a strict 1-bit binary PNG mask
   * (#FFFFFF = edit region, #000000 = preserved region).
   */
  async editWithBinaryMask(req: MaskEditRequest): Promise<MaskEditResponse> {
    if (this.falKey) {
      return this.editWithBinaryMaskFal(req);
    }
    if (this.betaClient) {
      return this.editWithBinaryMaskGemini(req);
    }
    throw new NanoBananaApiError(503, {
      error: 'Neither FAL_KEY nor GEMINI_API_KEY is configured on the server.',
      code: 'API_KEY_MISSING',
      hint: 'Set FAL_KEY (fal.ai) or GEMINI_API_KEY in server environment variables / .env to run live binary mask edits.',
    });
  }

  private async editWithBinaryMaskFal(req: MaskEditRequest): Promise<MaskEditResponse> {
    const startedAt = Date.now();
    const baseDataUrl = toDataUrl(req.baseImageBase64, req.baseMimeType);
    const maskDataUrl = toDataUrl(req.maskImageBase64, 'image/png');

    const { requestId, output } = await this.runFalQueue({
      prompt: req.prompt.trim(),
      image_urls: [baseDataUrl],
      mask_url: maskDataUrl,
      aspect_ratio: req.aspectRatio,
      resolution: req.imageSize ?? '1K',
      output_format: 'png',
      background: 'auto',
      thinking_level: 'medium',
      limit_generations: true,
      num_images: 1,
      sync_mode: false,
    });

    const rawImages = output.images ?? [];
    const lastImage = rawImages[rawImages.length - 1];
    if (!lastImage) {
      throw new NanoBananaApiError(502, {
        error: 'fal.ai google/nano-banana-3/edit did not return an edited image.',
        code: 'UPSTREAM_ERROR',
      });
    }

    const resolved = await resolveFalImageToDataUrl(lastImage);
    return {
      interactionId: requestId,
      model: 'google/nano-banana-3/edit',
      provider: 'fal',
      elapsedMs: Date.now() - startedAt,
      mimeType: resolved.mimeType,
      dataUrl: resolved.dataUrl,
    };
  }

  private async editWithBinaryMaskGemini(req: MaskEditRequest): Promise<MaskEditResponse> {
    const client = this.betaClient!;
    const startedAt = Date.now();
    const cleanBase = stripBase64Prefix(req.baseImageBase64);
    const cleanMask = stripBase64Prefix(req.maskImageBase64);

    const payload: Record<string, unknown> = {
      model: 'gemini-nano-banana-3',
      input: [
        {
          type: 'image',
          data: cleanBase,
          mime_type: req.baseMimeType,
          annotations: [
            {
              type: 'image_metadata',
              reference_type: 'base_image',
            },
          ],
        },
        {
          type: 'image',
          data: cleanMask,
          mime_type: 'image/png',
          annotations: [
            {
              type: 'image_metadata',
              reference_type: 'mask',
            },
          ],
        },
        {
          type: 'text',
          text: req.prompt.trim(),
        },
      ],
      generation_config: {
        thinking_level: 'medium',
      },
      response_format: {
        type: 'image',
        mime_type: 'image/png',
        aspect_ratio: req.aspectRatio,
        image_size: req.imageSize ?? '1K',
      },
    };

    if (req.previousInteractionId) {
      payload.previous_interaction_id = req.previousInteractionId;
    }

    const interaction = await this.runWithRetry(async () => {
      return (await client.interactions.create(
        payload as unknown as Parameters<typeof client.interactions.create>[0]
      )) as unknown as InteractionResultShape;
    });

    const images = collectOutputImages(interaction);
    const finalImage = images[images.length - 1];
    if (!finalImage) {
      throw new NanoBananaApiError(502, {
        error: 'Nano Banana 3 did not return an edited image for the mask request.',
        code: 'UPSTREAM_ERROR',
      });
    }

    return {
      interactionId: interaction.id ?? null,
      model: 'gemini-nano-banana-3',
      provider: 'gemini',
      elapsedMs: Date.now() - startedAt,
      mimeType: finalImage.mimeType,
      dataUrl: `data:${finalImage.mimeType};base64,${finalImage.data}`,
    };
  }
}

function mapFalHttpError(status: number, body: unknown): NanoBananaApiError {
  const detailText =
    typeof body === 'object' && body !== null && 'detail' in body
      ? typeof (body as { detail: unknown }).detail === 'string'
        ? (body as { detail: string }).detail
        : JSON.stringify((body as { detail: unknown }).detail)
      : '';

  if (status === 401 || status === 403) {
    return new NanoBananaApiError(status, {
      error: 'fal.ai rejected FAL_KEY authentication.',
      code: 'PERMISSION_DENIED',
      hint: detailText || 'Check that your server FAL_KEY is active and has credits.',
    });
  }
  if (status === 429) {
    return new NanoBananaApiError(429, {
      error: 'fal.ai rate limit or quota exceeded.',
      code: 'RESOURCE_EXHAUSTED',
      hint: detailText || 'Wait a moment and retry.',
    });
  }
  if (status === 400 || status === 422) {
    return new NanoBananaApiError(400, {
      error: 'fal.ai rejected the request payload.',
      code: 'INVALID_ARGUMENT',
      hint: detailText || 'Verify image dimensions and mask format.',
    });
  }
  return new NanoBananaApiError(502, {
    error: `fal.ai upstream error (HTTP ${status}).`,
    code: 'UPSTREAM_ERROR',
    hint: detailText || 'Try again in a moment.',
  });
}

function collectOutputImages(
  interaction: InteractionResultShape
): Array<{ data: string; mimeType: string }> {
  const results: Array<{ data: string; mimeType: string }> = [];
  for (const step of interaction.steps ?? []) {
    if (step.type !== 'model_output') continue;
    for (const block of step.content ?? []) {
      if (block.type === 'image' && block.data) {
        results.push({
          data: block.data,
          mimeType: block.mime_type || 'image/png',
        });
      }
    }
  }
  if (results.length === 0 && interaction.output_image?.data) {
    results.push({
      data: interaction.output_image.data,
      mimeType: interaction.output_image.mime_type || 'image/png',
    });
  }
  return results;
}

function extractHttpStatus(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null) {
    const maybe = err as { status?: number; statusCode?: number; code?: number };
    if (typeof maybe.status === 'number') return maybe.status;
    if (typeof maybe.statusCode === 'number') return maybe.statusCode;
    if (typeof maybe.code === 'number') return maybe.code;
  }
  return undefined;
}

function mapUpstreamError(err: unknown): NanoBananaApiError {
  if (err instanceof NanoBananaApiError) return err;
  const status = extractHttpStatus(err);
  const rawMessage = err instanceof Error ? err.message : String(err);

  if (status === 403 || rawMessage.includes('PERMISSION_DENIED')) {
    return new NanoBananaApiError(403, {
      error: 'API key lacks permission for Nano Banana 3.',
      code: 'PERMISSION_DENIED',
      hint: 'Verify that your FAL_KEY or billing-enabled GEMINI_API_KEY is configured on the server.',
    });
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return new NanoBananaApiError(429, {
      error: 'API quota exceeded for Nano Banana 3.',
      code: 'RESOURCE_EXHAUSTED',
      hint: 'Check your fal.ai balance or billing-enabled Gemini API key.',
    });
  }
  if (status === 400 || rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('INVALID_ARGUMENT')) {
    return new NanoBananaApiError(400, {
      error: 'Invalid request or API key rejected by Nano Banana 3.',
      code: 'INVALID_ARGUMENT',
      hint: 'Check your server API key or try a smaller image size.',
    });
  }

  return new NanoBananaApiError(502, {
    error: 'Upstream Nano Banana 3 request failed.',
    code: 'UPSTREAM_ERROR',
    hint: 'Ensure your server API key is active and try again.',
  });
}
