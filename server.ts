import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NanoBananaApiError, NanoBananaServerClient } from './src/sdk/nanoBananaServer.ts';
import type {
  DecomposeRequest,
  LayerSpec,
  MaskEditRequest,
  NanoBananaAspectRatio,
  NanoBananaImageSize,
  SupportedImageMimeType,
} from './src/sdk/nanoBananaTypes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set<SupportedImageMimeType>([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const ALLOWED_ASPECT_RATIOS = new Set<NanoBananaAspectRatio>([
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
]);

const ALLOWED_IMAGE_SIZES = new Set<NanoBananaImageSize>(['1K', '2K', '4K']);

const MAX_BASE64_LENGTH = 20_000_000; // ~15MB decoded image limit

function isValidBase64Input(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 32 &&
    value.length <= MAX_BASE64_LENGTH
  );
}

function validateLayers(raw: unknown): LayerSpec[] | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 6) return null;
  const cleaned: LayerSpec[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const rec = item as Record<string, unknown>;
    if (typeof rec.name !== 'string' || typeof rec.description !== 'string') return null;
    const name = rec.name.trim().slice(0, 64);
    const description = rec.description.trim().slice(0, 320);
    if (!name || !description) return null;
    const kind =
      rec.kind === 'background' ||
      rec.kind === 'foreground' ||
      rec.kind === 'lighting' ||
      rec.kind === 'mask-edit'
        ? rec.kind
        : cleaned.length === 0
          ? 'background'
          : 'foreground';
    cleaned.push({ name, description, kind });
  }
  return cleaned;
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  const getClient = () =>
    new NanoBananaServerClient({
      falKey: process.env.FAL_KEY,
      geminiApiKey: process.env.GEMINI_API_KEY,
    });

  app.get('/api/nano-banana/status', (_req: Request, res: Response) => {
    const client = getClient();
    res.json({
      model:
        client.activeProvider === 'fal'
          ? 'google/nano-banana-3/edit'
          : 'gemini-nano-banana-3',
      provider: client.activeProvider,
      apiVersion: client.activeProvider === 'fal' ? 'fal-queue-v1' : 'v1beta',
      configured: client.isConfigured,
    });
  });

  app.post('/api/nano-banana/decompose', async (req: Request, res: Response) => {
    try {
      const body = req.body as Partial<DecomposeRequest>;
      if (!isValidBase64Input(body.imageBase64)) {
        res.status(400).json({
          error: 'A valid base64 image payload is required.',
          code: 'INVALID_ARGUMENT',
        });
        return;
      }

      const mimeType: SupportedImageMimeType = ALLOWED_MIME_TYPES.has(
        body.mimeType as SupportedImageMimeType
      )
        ? (body.mimeType as SupportedImageMimeType)
        : 'image/png';

      const aspectRatio: NanoBananaAspectRatio = ALLOWED_ASPECT_RATIOS.has(
        body.aspectRatio as NanoBananaAspectRatio
      )
        ? (body.aspectRatio as NanoBananaAspectRatio)
        : '4:3';

      const imageSize: NanoBananaImageSize = ALLOWED_IMAGE_SIZES.has(
        body.imageSize as NanoBananaImageSize
      )
        ? (body.imageSize as NanoBananaImageSize)
        : '1K';

      const layers = validateLayers(body.layers);
      if (!layers) {
        res.status(400).json({
          error: 'Provide between 2 and 6 layer specifications.',
          code: 'INVALID_ARGUMENT',
        });
        return;
      }

      const result = await getClient().decomposeLayers({
        imageBase64: body.imageBase64,
        mimeType,
        aspectRatio,
        imageSize,
        layers,
      });

      res.json(result);
    } catch (err) {
      if (err instanceof NanoBananaApiError) {
        res.status(err.statusCode).json(err.body);
        return;
      }
      res.status(500).json({
        error: 'Unexpected error while decomposing image layers.',
        code: 'UPSTREAM_ERROR',
      });
    }
  });

  app.post('/api/nano-banana/mask-edit', async (req: Request, res: Response) => {
    try {
      const body = req.body as Partial<MaskEditRequest>;
      if (!isValidBase64Input(body.baseImageBase64)) {
        res.status(400).json({
          error: 'A valid base image payload is required.',
          code: 'INVALID_ARGUMENT',
        });
        return;
      }
      if (!isValidBase64Input(body.maskImageBase64)) {
        res.status(400).json({
          error: 'A valid binary PNG mask payload is required.',
          code: 'INVALID_ARGUMENT',
        });
        return;
      }
      if (typeof body.prompt !== 'string' || body.prompt.trim().length < 2 || body.prompt.length > 600) {
        res.status(400).json({
          error: 'Enter an edit instruction between 2 and 600 characters.',
          code: 'INVALID_ARGUMENT',
        });
        return;
      }

      const baseMimeType: SupportedImageMimeType = ALLOWED_MIME_TYPES.has(
        body.baseMimeType as SupportedImageMimeType
      )
        ? (body.baseMimeType as SupportedImageMimeType)
        : 'image/png';

      const aspectRatio: NanoBananaAspectRatio = ALLOWED_ASPECT_RATIOS.has(
        body.aspectRatio as NanoBananaAspectRatio
      )
        ? (body.aspectRatio as NanoBananaAspectRatio)
        : '4:3';

      const imageSize: NanoBananaImageSize = ALLOWED_IMAGE_SIZES.has(
        body.imageSize as NanoBananaImageSize
      )
        ? (body.imageSize as NanoBananaImageSize)
        : '1K';

      const result = await getClient().editWithBinaryMask({
        baseImageBase64: body.baseImageBase64,
        baseMimeType,
        maskImageBase64: body.maskImageBase64,
        prompt: body.prompt.trim(),
        aspectRatio,
        imageSize,
        previousInteractionId:
          typeof body.previousInteractionId === 'string'
            ? body.previousInteractionId.slice(0, 128)
            : undefined,
      });

      res.json(result);
    } catch (err) {
      if (err instanceof NanoBananaApiError) {
        res.status(err.statusCode).json(err.body);
        return;
      }
      res.status(500).json({
        error: 'Unexpected error while applying binary mask edit.',
        code: 'UPSTREAM_ERROR',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`ChromaLayer Studio listening on http://0.0.0.0:${port}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start ChromaLayer Studio server:', err);
  process.exit(1);
});
