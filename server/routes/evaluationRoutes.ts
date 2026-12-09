import express, { type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { computeEvaluationOverview, persistEvaluationSnapshot } from '../services/evaluationService.ts';
import { parsePagination } from './shared.ts';

export function createEvaluationRouter(db: Database.Database): express.Router {
  const router = express.Router();

  // Evaluation Center
  router.get('/evaluation/overview', (_req: Request, res: Response) => {
    const overview = computeEvaluationOverview(db);
    res.json(overview);
  });

  router.post('/evaluation/snapshot', (_req: Request, res: Response) => {
    const overview = persistEvaluationSnapshot(db);
    res.status(201).json(overview);
  });

  router.get('/evaluation/history', (req: Request, res: Response) => {
    const { limit, offset } = parsePagination(req, 60, 200);
    const rows = db
      .prepare('SELECT * FROM evaluation_results ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        ...r,
        details: JSON.parse(String(r.details_json || '{}')),
      }))
    );
  });

  router.get('/evaluation/forecasts', (_req: Request, res: Response) => {
    const rows = db.prepare('SELECT * FROM forecasts ORDER BY created_at DESC LIMIT 200').all() as Array<
      Record<string, unknown>
    >;
    res.json(rows);
  });

  router.get('/evaluation/citations', (_req: Request, res: Response) => {
    const stats = db
      .prepare('SELECT verification_status, COUNT(*) as count FROM claims GROUP BY verification_status')
      .all();
    res.json({ breakdown: stats });
  });

  router.get('/evaluation/manipulation', (_req: Request, res: Response) => {
    const stats = db
      .prepare(
        'SELECT threat_category, verification_status, COUNT(*) as count FROM manipulation_alerts GROUP BY threat_category, verification_status'
      )
      .all();
    res.json({ breakdown: stats });
  });

  // Audit Logs (SQL-filtered & paginated)
  router.get('/audit', (req: Request, res: Response) => {
    const category = String(req.query.category || '').trim().toUpperCase();
    const q = String(req.query.q || '').trim().toLowerCase();
    const { limit, offset } = parsePagination(req, 150, 500);

    const clauses: string[] = [];
    const params: unknown[] = [];
    if (category && category !== 'ALL') {
      clauses.push('category = ?');
      params.push(category);
    }
    if (q) {
      clauses.push('(LOWER(action) LIKE ? OR LOWER(details_json) LIKE ?)');
      const pat = `%${q}%`;
      params.push(pat, pat);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const total = (db.prepare(`SELECT COUNT(*) as c FROM audit_logs ${whereSql}`).get(...params) as { c: number }).c;
    const rows = db
      .prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    res.setHeader('X-Total-Count', String(total));
    res.json(
      rows.map((r) => ({
        ...r,
        details: JSON.parse(String(r.details_json || '{}')),
      }))
    );
  });

  return router;
}

