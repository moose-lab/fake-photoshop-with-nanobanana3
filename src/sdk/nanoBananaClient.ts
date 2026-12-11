/**
 * Clean browser-side client for the ChromaLayer `/api/nano-banana/*` proxy routes.
 *
 * Notice: Zero `@google/genai` imports or API keys ever touch the browser bundle.
 */

import type {
  DecomposeRequest,
  DecomposeResponse,
  MaskEditRequest,
  MaskEditResponse,
  NanoBananaApiErrorBody,
} from './nanoBananaTypes';

export class NanoBananaClientError extends Error {
  readonly code: NanoBananaApiErrorBody['code'];
  readonly hint?: string;
  readonly status: number;

  constructor(status: number, body: NanoBananaApiErrorBody) {
    super(body.error);
    this.name = 'NanoBananaClientError';
    this.status = status;
    this.code = body.code;
    this.hint = body.hint;
  }
}

export interface NanoBananaStatus {
  model: 'gemini-nano-banana-3' | 'google/nano-banana-3/edit';
  provider: 'fal' | 'gemini' | 'none';
  apiVersion: string;
  configured: boolean;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({
    error: `Server responded with status ${res.status}`,
    code: 'UPSTREAM_ERROR',
  }));
  if (!res.ok) {
    throw new NanoBananaClientError(res.status, {
      error: data.error || `Request failed (${res.status})`,
      code: data.code || 'UPSTREAM_ERROR',
      hint: data.hint,
    });
  }
  return data as T;
}

export async function fetchNanoBananaStatus(): Promise<NanoBananaStatus> {
  const res = await fetch('/api/nano-banana/status');
  return parseJsonResponse<NanoBananaStatus>(res);
}

export async function requestLayerDecomposition(
  payload: DecomposeRequest
): Promise<DecomposeResponse> {
  const res = await fetch('/api/nano-banana/decompose', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<DecomposeResponse>(res);
}

export async function requestBinaryMaskEdit(
  payload: MaskEditRequest
): Promise<MaskEditResponse> {
  const res = await fetch('/api/nano-banana/mask-edit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<MaskEditResponse>(res);
}
