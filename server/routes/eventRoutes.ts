import express, { type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { sendError } from '../errors.ts';
import { InjectEventSchema, injectShockEvent, reanalyzeShockEvent } from '../services/marketShockService.ts';
import { parsePagination } from './shared.ts';

export function createEventRouter(db: Database.Database): express.Router {
  const router = express.Router();

  router.get('/events', (req: Request, res: Response) => {
    const { limit, offset } = parsePagination(req, 50, 200);
    const rows = db
      .prepare('SELECT * FROM market_events ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as Array<Record<string, unknown>>;
    res.json(
      rows.map((e) => ({
        ...e,
        is_simulation: e.is_simulation === 1,
        comparison_summary: e.comparison_summary_json
          ? JSON.parse(String(e.comparison_summary_json))
          : null,
      }))
    );
  });

  router.post('/events/inject', (req: Request, res: Response) => {
    try {
      const result = injectShockEvent(db, InjectEventSchema.parse(req.body));
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, { status: 400, fallback: 'Event injection failed' });
    }
  });

  router.post('/events/:id/reanalyze', async (req: Request, res: Response) => {
    try {
      const comparison = await reanalyzeShockEvent(db, String(req.params.id), req.body?.company_code);
      res.json(comparison);
    } catch (err) {
      sendError(res, err, { status: 400, fallback: 'Shock reanalysis failed' });
    }
  });

  return router;
}
