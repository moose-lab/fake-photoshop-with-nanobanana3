/**
 * Clean server-side SDK wrapper for `gemini-nano-banana-3` via the
 * Google GenAI Interactions API (`v1beta`, `@google/genai >= 3.8.0`).
 *
 * Exposes two primary high-level workflows:
 *   1. `decomposeLayers` — Splits a flat image into N coordinate-locked RGBA layers
 *      (Layer 0 = cleanly inpainted background, Layers 1..N = transparent cutouts).
 *   2. `editWithBinaryMask` — Performs precision localized image editing using
 *      `image_metadata` annotations (`base_image` + binary white/black `mask`).
 */

import { GoogleGenAI } from '@google/genai';
import { buildDecomposePrompt, stripBase64Prefix } from './canvasBridge';
import type {
  DecomposeRequest,
  DecomposeResponse,
  DecomposedLayerPayload,
  MaskEditRequest,
  MaskEditResponse,
  NanoBananaApiErrorBody,
} from './nanoBananaTypes';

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

export class NanoBananaServerClient {
  private readonly apiKey: string;
  private readonly betaClient: GoogleGenAI | null;

  constructor(apiKey?: string) {
    this.apiKey = (apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    this.betaClient = this.apiKey
      ? new GoogleGenAI({
          apiKey: this.apiKey,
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

  get isConfigured(): boolean {
    return this.betaClient !== null;
  }

  private requireClient(): GoogleGenAI {
    if (!this.betaClient) {
      throw new NanoBananaApiError(503, {
        error: 'GEMINI_API_KEY is not configured on the server.',
        code: 'API_KEY_MISSING',
        hint: 'Add a billing-enabled GEMINI_API_KEY in AI Studio Settings > Secrets (or in your local .env file when self-hosting) to run live gemini-nano-banana-3 calls.',
      });
    }
    return this.betaClient;
  }

  private async runWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        const status = extractHttpStatus(err);
        // Retry only transient 5xx / network failures, never 4xx auth/quota errors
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
   * Splits a flat raster photograph into 3–6 aligned layers using
   * `gemini-nano-banana-3` Interactions API (`v1beta`).
   *
   * Important SDK detail:
   * Omit `response_format.background` so Layer 0 remains an opaque inpainted
   * background while Layers 1..N are emitted as transparent RGBA PNG cutouts.
   */
  async decomposeLayers(req: DecomposeRequest): Promise<DecomposeResponse> {
    const client = this.requireClient();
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
      elapsedMs: Date.now() - startedAt,
      layers,
    };
  }

  /**
   * Performs localized hard-mask image editing using `gemini-nano-banana-3`
   * Interactions API (`v1beta`) with explicit `image_metadata` reference types:
   *   - `reference_type: "base_image"` on the source frame
   *   - `reference_type: "mask"` on the same-resolution binary PNG mask
   *     (#FFFFFF = edit region, #000000 = preserve region)
   */
  async editWithBinaryMask(req: MaskEditRequest): Promise<MaskEditResponse> {
    const client = this.requireClient();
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
      elapsedMs: Date.now() - startedAt,
      mimeType: finalImage.mimeType,
      dataUrl: `data:${finalImage.mimeType};base64,${finalImage.data}`,
    };
  }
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
      error: 'Gemini API key lacks permission for gemini-nano-banana-3.',
      code: 'PERMISSION_DENIED',
      hint: 'Verify that a billing-enabled GEMINI_API_KEY is configured in Settings > Secrets.',
    });
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return new NanoBananaApiError(429, {
      error: 'Gemini API quota exceeded or paid tier required for gemini-nano-banana-3.',
      code: 'RESOURCE_EXHAUSTED',
      hint: 'Select a billing-enabled API key in Settings > Secrets to unlock Nano Banana 3.',
    });
  }
  if (status === 400 || rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('INVALID_ARGUMENT')) {
    return new NanoBananaApiError(400, {
      error: 'Invalid request or API key rejected by Gemini Interactions API.',
      code: 'INVALID_ARGUMENT',
      hint: 'Check your GEMINI_API_KEY in Settings > Secrets or try a smaller image size.',
    });
  }

  return new NanoBananaApiError(502, {
    error: 'Upstream gemini-nano-banana-3 request failed.',
    code: 'UPSTREAM_ERROR',
    hint: 'Ensure GEMINI_API_KEY is active and try again.',
  });
}
