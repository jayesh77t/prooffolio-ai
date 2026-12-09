import type { NextFunction, Request, Response } from 'express';

/** Origins allowed in addition to localhost, same-host and APP_URL (comma separated env list). */
function configuredOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .flatMap((entry) => {
      try {
        return [new URL(entry).origin];
      } catch {
        return [];
      }
    });
}

/**
 * Decides whether a browser Origin may call the API.
 * Allowed: no Origin (same-origin / server-to-server), localhost, the request's own host,
 * APP_URL and any origin listed in ALLOWED_ORIGINS. Everything else is rejected.
 */
export function isOriginAllowed(origin: string | undefined, hostHeader?: string): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true;
    if (hostHeader && parsed.host === hostHeader) return true;
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && parsed.origin === new URL(appUrl).origin) return true;
    return configuredOrigins().includes(parsed.origin);
  } catch {
    return false;
  }
}

/** Builds the Content-Security-Policy for the served SPA (production builds only). */
export function buildContentSecurityPolicy(): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${process.env.FRAME_ANCESTORS?.trim() || "'self'"}`,
  ].join('; ');
}

/**
 * Baseline hardening headers. The strict CSP is only attached outside development
 * because the Vite dev server injects inline scripts for hot reloading.
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  if (req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  } else if (process.env.NODE_ENV === 'production') {
    res.setHeader('Content-Security-Policy', buildContentSecurityPolicy());
  }
  next();
}

/** CORS guard for /api: rejects unknown origins and answers preflight requests. */
export function apiCorsGuard(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }
  const forwardedHost = req.headers['x-forwarded-host'];
  const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ?? req.headers.host;
  if (!isOriginAllowed(origin, host)) {
    res.status(403).json({ error: 'Cross-origin request denied by security policy.' });
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

/** Fixed-window per-client, per-route request counter with periodic pruning of expired entries. */
export function createRateLimiter(
  maxRequests = 30,
  windowMs = 60_000,
  activeInTest = false,
  methods?: string[]
) {
  const requestCounts = new Map<string, { count: number; windowStart: number }>();
  const counted = methods?.map((m) => m.toUpperCase());

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test' && !activeInTest) {
      next();
      return;
    }
    if (counted && !counted.includes(req.method)) {
      next();
      return;
    }
    const now = Date.now();
    if (requestCounts.size > 500) {
      for (const [key, value] of requestCounts.entries()) {
        if (now - value.windowStart > windowMs) requestCounts.delete(key);
      }
    }
    const key = `${req.ip || 'local'}:${req.baseUrl || req.path}`;
    const entry = requestCounts.get(key);
    if (!entry || now - entry.windowStart > windowMs) {
      requestCounts.set(key, { count: 1, windowStart: now });
      next();
      return;
    }
    if (entry.count >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil((entry.windowStart + windowMs - now) / 1000)));
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait briefly before repeating compute or sync requests.',
      });
      return;
    }
    entry.count += 1;
    next();
  };
}
