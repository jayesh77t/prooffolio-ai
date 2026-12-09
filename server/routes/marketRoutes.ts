import express, { type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { CompanyMetrics } from '../../src/shared/types.ts';
import { searchLiveTickers, syncAllTrackedTickers, syncTickerLive } from '../services/liveMarketService.ts';
import { parsePagination } from './shared.ts';
import { sendError } from '../errors.ts';

export function createMarketRouter(db: Database.Database): express.Router {
  const router = express.Router();

  router.get('/market/search', async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q || '').trim();
      if (!q) {
        res.json([]);
        return;
      }
      const results = await searchLiveTickers(q);
      res.json(results);
    } catch (err) {
      sendError(res, err, { status: 502, fallback: 'Live ticker search failed' });
    }
  });

  router.post('/market/track', async (req: Request, res: Response) => {
    try {
      const { symbol } = z.object({ symbol: z.string().min(1).max(20) }).parse(req.body);
      const outcome = await syncTickerLive(db, symbol, { force: true });
      res.status(201).json(outcome);
    } catch (err) {
      sendError(res, err, { status: 400, fallback: 'Unable to track ticker' });
    }
  });

  router.post('/market/refresh', async (req: Request, res: Response) => {
    try {
      const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim() : '';
      if (symbol) {
        const result = await syncTickerLive(db, symbol, { force: true });
        res.json({ mode: 'single', result });
        return;
      }
      const summary = await syncAllTrackedTickers(db, { force: true });
      res.json({ mode: 'all', ...summary });
    } catch (err) {
      sendError(res, err, { status: 502, fallback: 'Live market refresh failed' });
    }
  });

  router.get('/companies', (req: Request, res: Response) => {
    const search = String(req.query.search || '').trim().toLowerCase();
    const sector = String(req.query.sector || '').trim();
    const { limit, offset } = parsePagination(req, 100, 300);

    const clauses: string[] = [];
    const params: unknown[] = [];

    if (sector && sector !== 'ALL') {
      clauses.push('sector = ?');
      params.push(sector);
    }
    if (search) {
      clauses.push('(LOWER(code) LIKE ? OR LOWER(COALESCE(name, \'\')) LIKE ? OR LOWER(sector) LIKE ?)');
      const pat = `%${search}%`;
      params.push(pat, pat, pat);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const total = (
      db.prepare(`SELECT COUNT(*) as c FROM companies ${whereSql}`).get(...params) as { c: number }
    ).c;

    const rows = db
      .prepare(`SELECT * FROM companies ${whereSql} ORDER BY code ASC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    res.setHeader('X-Total-Count', String(total));
    res.json(
      rows.map((r) => ({
        id: r.id,
        code: String(r.code),
        name: r.name ? String(r.name) : String(r.code),
        sector: String(r.sector),
        market_cap_bucket: String(r.market_cap_bucket),
        dataset_version: String(r.dataset_version),
        cutoff_label: String(r.cutoff_label),
        last_synced_at: r.last_synced_at ? String(r.last_synced_at) : null,
        is_demo: r.is_demo === 1,
        metrics: JSON.parse(String(r.metrics_json)) as CompanyMetrics,
        price_series: JSON.parse(String(r.price_series_json)),
        created_at: r.created_at,
      }))
    );
  });

  router.get('/companies/:id', (req: Request, res: Response) => {
    const param = String(req.params.id).toUpperCase();
    const r = db
      .prepare('SELECT * FROM companies WHERE UPPER(code) = ? OR UPPER(id) = ?')
      .get(param, param) as Record<string, unknown> | undefined;
    if (!r) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    res.json({
      id: r.id,
      code: r.code,
      name: r.name ? String(r.name) : String(r.code),
      sector: r.sector,
      market_cap_bucket: r.market_cap_bucket,
      dataset_version: r.dataset_version,
      cutoff_label: r.cutoff_label,
      last_synced_at: r.last_synced_at ? String(r.last_synced_at) : null,
      is_demo: r.is_demo === 1,
      metrics: JSON.parse(String(r.metrics_json)),
      price_series: JSON.parse(String(r.price_series_json)),
      created_at: r.created_at,
    });
  });

  router.get('/companies/:id/documents', (req: Request, res: Response) => {
    const code = String(req.params.id).replace(/^COMP-/i, '').toUpperCase();
    const { limit, offset } = parsePagination(req, 100, 300);
    const rows = db
      .prepare(
        'SELECT * FROM documents WHERE UPPER(company_code) = ? OR company_code IS NULL ORDER BY created_at DESC LIMIT ? OFFSET ?'
      )
      .all(code, limit, offset) as Array<Record<string, unknown>>;
    res.json(
      rows.map((d) => ({
        ...d,
        is_simulation: d.is_simulation === 1,
        is_quarantined: d.is_quarantined === 1,
        threat_flags: JSON.parse(String(d.threat_flags_json || '[]')),
      }))
    );
  });

  return router;
}
