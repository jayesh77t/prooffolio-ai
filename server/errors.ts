import type { Response } from 'express';
import { ZodError } from 'zod';

/**
 * An error whose message is safe to show to API clients.
 * Any other thrown error is treated as internal: it is logged on the server
 * and replaced by a generic message in the HTTP response.
 */
export class ClientError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'ClientError';
    this.status = status;
  }
}

export function describeZodError(err: ZodError): string {
  const detail = err.issues
    .slice(0, 5)
    .map((issue) => {
      const field = issue.path.join('.');
      return field ? `${field}: ${issue.message}` : issue.message;
    })
    .join('; ');
  return `Invalid request: ${detail}`;
}

export interface SendErrorOptions {
  /** Status used for internal (non-client) errors. */
  status?: number;
  /** Generic message returned for internal errors. */
  fallback: string;
}

/**
 * Maps a thrown value to a safe JSON error response without leaking
 * stack traces, SQL text, file paths or upstream provider details.
 */
export function sendError(res: Response, err: unknown, options: SendErrorOptions): void {
  if (err instanceof ClientError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: describeZodError(err) });
    return;
  }
  if (process.env.NODE_ENV !== 'test') {
    console.error(`[api] ${options.fallback}:`, err instanceof Error ? err.message : err);
  }
  res.status(options.status ?? 400).json({ error: options.fallback });
}
