import compression from 'compression';
import express, { type NextFunction, type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { getDatabase } from './db/database.ts';
import { seedLiveWatchlistBaseline } from './data/liveSeed.ts';
import { apiCorsGuard, createRateLimiter, securityHeaders } from './security.ts';
import { syncAllTrackedTickers } from './services/liveMarketService.ts';
import { createApiRouter } from './routes/api.ts';

export interface AppOptions {
  enableRateLimitInTest?: boolean;
  rateLimitMax?: number;
}

const RATE_WINDOW_MS = 60_000;
const DEFAULT_HEAVY_LIMIT = 30;
const DEFAULT_WRITE_LIMIT = 120;
const JSON_BODY_LIMIT = '2mb';

/** Endpoints that call LLMs, upstream market feeds or parse uploads. */
const HEAVY_ENDPOINTS = [
  '/api/research/run',
  '/api/datasets/upload',
  '/api/market',
  '/api/events',
  '/api/demo/reset',
  '/api/health/providers/test',
];

export function createApp(customDb?: Database.Database, options?: AppOptions): express.Express {
  const db = customDb ?? getDatabase();
  seedLiveWatchlistBaseline(db, false);

  if (process.env.NODE_ENV !== 'test' && process.env.PROOFFOLIO_SKIP_BOOT_SYNC !== 'true') {
    setImmediate(() => {
      void syncAllTrackedTickers(db).catch(() => {
        // Non-fatal startup background sync
      });
    });
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeaders);
  app.use(compression());
  app.use('/api', apiCorsGuard);
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  const activeInTest = Boolean(options?.enableRateLimitInTest);
  const heavyLimiter = createRateLimiter(options?.rateLimitMax ?? DEFAULT_HEAVY_LIMIT, RATE_WINDOW_MS, activeInTest);
  for (const route of HEAVY_ENDPOINTS) {
    app.use(route, heavyLimiter);
  }
  // Every other state-changing call (trades, config, snapshots) gets a looser shared cap.
  app.use(
    '/api',
    createRateLimiter(DEFAULT_WRITE_LIMIT, RATE_WINDOW_MS, activeInTest, ['POST', 'PATCH', 'PUT', 'DELETE'])
  );

  app.use('/api', createApiRouter(db));

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Global safe error handler: never exposes raw internal stack traces or paths.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    const status = (err as { status?: number; statusCode?: number } | null)?.status;
    if (status === 413) {
      res.status(413).json({ error: 'Request body too large.' });
      return;
    }
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
