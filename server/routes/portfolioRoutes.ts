import express, { type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { writeAuditLog } from '../db/database.ts';
import { sendError } from '../errors.ts';
import { newId } from '../ids.ts';
import { loadFullPortfolio } from '../services/portfolioService.ts';
import {
  runAndRecordStressTest,
  StressTestSchema,
  submitPaperTrade,
  TradeRequestSchema,
} from '../services/tradeService.ts';
import { PortfolioConfigSchema } from './shared.ts';

export function createPortfolioRouter(db: Database.Database): express.Router {
  const router = express.Router();

  router.get('/portfolio', (_req: Request, res: Response) => {
    res.json(loadFullPortfolio(db));
  });

  router.get('/portfolio/positions', (_req: Request, res: Response) => {
    res.json(loadFullPortfolio(db).positions);
  });

  router.get('/portfolio/performance', (_req: Request, res: Response) => {
    res.json(loadFullPortfolio(db).metrics);
  });

  router.patch('/portfolio/config', (req: Request, res: Response) => {
    try {
      const config = PortfolioConfigSchema.parse(req.body);
      const portfolio = db.prepare('SELECT id FROM portfolios LIMIT 1').get() as { id: string } | undefined;
      if (!portfolio) {
        res.status(404).json({ error: 'Portfolio not found' });
        return;
      }
      db.prepare('UPDATE portfolios SET config_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(config),
        new Date().toISOString(),
        portfolio.id
      );
      writeAuditLog(db, {
        id: newId('AUD'),
        category: 'PORTFOLIO',
        action: 'RISK_LIMITS_UPDATED',
        actor: 'operator',
        entity_type: 'portfolios',
        entity_id: portfolio.id,
        details: config,
      });
      res.json({ status: 'updated', config });
    } catch (err) {
      sendError(res, err, { status: 400, fallback: 'Invalid config' });
    }
  });

  router.post('/portfolio/trades', (req: Request, res: Response) => {
    try {
      const outcome = submitPaperTrade(db, TradeRequestSchema.parse(req.body));
      res.status(outcome.status === 'ACCEPTED' ? 201 : 422).json(outcome);
    } catch (err) {
      sendError(res, err, { status: 400, fallback: 'Trade submission failed' });
    }
  });

  router.get('/risk/overview', (_req: Request, res: Response) => {
    const state = loadFullPortfolio(db);
    const checks = db.prepare('SELECT * FROM risk_checks ORDER BY created_at DESC LIMIT 40').all() as Array<
      Record<string, unknown>
    >;
    res.json({
      config: state.portfolio.config,
      metrics: state.metrics,
      positions: state.positions,
      checks: checks.map((c) => ({
        ...c,
        passed: c.passed === 1,
        violations: JSON.parse(String(c.violations_json || '[]')),
      })),
    });
  });

  router.post('/risk/stress-test', (req: Request, res: Response) => {
    try {
      res.json(runAndRecordStressTest(db, StressTestSchema.parse(req.body || {})));
    } catch (err) {
      sendError(res, err, { status: 400, fallback: 'Stress test failed' });
    }
  });

  return router;
}
