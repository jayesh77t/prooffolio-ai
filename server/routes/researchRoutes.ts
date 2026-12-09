import express, { type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { executeResearchWorkflow, startResearchRun } from '../services/researchOrchestrator.ts';
import { parsePagination } from './shared.ts';
import { sendError } from '../errors.ts';

export function createResearchRouter(db: Database.Database): express.Router {
  const router = express.Router();

  router.get('/research', (req: Request, res: Response) => {
    const { limit, offset } = parsePagination(req, 50, 200);
    const total = (db.prepare('SELECT COUNT(*) as c FROM research_runs').get() as { c: number }).c;
    const rows = db
      .prepare('SELECT * FROM research_runs ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as Array<Record<string, unknown>>;

    res.setHeader('X-Total-Count', String(total));
    res.json(
      rows.map((r) => ({
        ...r,
        fallback_triggered: r.fallback_triggered === 1,
        professional_report: r.professional_report_json
          ? JSON.parse(String(r.professional_report_json))
          : null,
        beginner_report: r.beginner_report_json
          ? JSON.parse(String(r.beginner_report_json))
          : null,
      }))
    );
  });

  router.post('/research/run', async (req: Request, res: Response) => {
    try {
      const schema = z.object({
        company_code: z.string().min(1).max(20),
        sync: z.boolean().optional(),
      });
      const parsed = schema.parse(req.body);
      const code = parsed.company_code.toUpperCase();
      const runId = startResearchRun(db, code, null);

      if (parsed.sync) {
        await executeResearchWorkflow(db, runId);
        const completed = db.prepare('SELECT * FROM research_runs WHERE id = ?').get(runId);
        res.status(201).json(completed);
        return;
      }

      setImmediate(() => {
        void executeResearchWorkflow(db, runId);
      });

      res.status(202).json({ run_id: runId, status: 'QUEUED', company_code: code });
    } catch (err) {
      sendError(res, err, { status: 400, fallback: 'Unable to start research run' });
    }
  });

  router.get('/research/:id/status', (req: Request, res: Response) => {
    const row = db
      .prepare(
        `SELECT id, company_code, status, current_stage, progress_pct, provider_used, model_used,
                fallback_triggered, total_tokens, duration_ms, error_message, completed_at
         FROM research_runs WHERE id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Research run not found' });
      return;
    }
    res.json({ ...row, fallback_triggered: row.fallback_triggered === 1 });
  });

  router.post('/research/:id/cancel', (req: Request, res: Response) => {
    const result = db
      .prepare(
        `UPDATE research_runs SET status = 'CANCELLED', current_stage = 'CANCELLED', completed_at = ?
         WHERE id = ? AND status IN ('QUEUED', 'RUNNING')`
      )
      .run(new Date().toISOString(), req.params.id);
    if (result.changes === 0) {
      res.status(400).json({ error: 'Research run cannot be cancelled (not active or not found).' });
      return;
    }
    res.json({ id: req.params.id, status: 'CANCELLED' });
  });

  router.get('/research/:id', (req: Request, res: Response) => {
    const r = db.prepare('SELECT * FROM research_runs WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!r) {
      res.status(404).json({ error: 'Research run not found' });
      return;
    }
    const agentRuns = (
      db.prepare('SELECT * FROM agent_runs WHERE research_run_id = ? ORDER BY created_at ASC').all(req.params.id) as Array<
        Record<string, unknown>
      >
    ).map((a) => ({
      ...a,
      fallback_used: a.fallback_used === 1,
      output_json: JSON.parse(String(a.output_json || '{}')),
    }));

    const claims = db
      .prepare(
        `SELECT c.*, cit.source_document_id, cit.exact_passage, cit.page_or_record_ref, cit.document_hash, cit.verified_match
         FROM claims c
         LEFT JOIN citations cit ON cit.claim_id = c.id
         WHERE c.research_run_id = ?
         ORDER BY c.created_at ASC`
      )
      .all(req.params.id);

    const forecastRow = db.prepare('SELECT * FROM forecasts WHERE research_run_id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;

    res.json({
      run: {
        ...r,
        fallback_triggered: r.fallback_triggered === 1,
        professional_report: r.professional_report_json
          ? JSON.parse(String(r.professional_report_json))
          : null,
        beginner_report: r.beginner_report_json
          ? JSON.parse(String(r.beginner_report_json))
          : null,
      },
      agent_runs: agentRuns,
      claims,
      forecast: forecastRow
        ? {
            ...forecastRow,
            supporting_claims: JSON.parse(String(forecastRow.supporting_claims_json || '[]')),
            counterarguments: JSON.parse(String(forecastRow.counterarguments_json || '[]')),
            assumptions: JSON.parse(String(forecastRow.assumptions_json || '[]')),
            risks: JSON.parse(String(forecastRow.risks_json || '[]')),
          }
        : null,
    });
  });

  router.get('/agents', (req: Request, res: Response) => {
    const { limit, offset } = parsePagination(req, 60, 200);
    const latestRuns = db
      .prepare('SELECT * FROM agent_runs ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as Array<Record<string, unknown>>;
    res.json(
      latestRuns.map((a) => ({
        ...a,
        fallback_used: a.fallback_used === 1,
        output_json: JSON.parse(String(a.output_json || '{}')),
      }))
    );
  });

  router.get('/agents/runs/:id', (req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM agent_runs WHERE research_run_id = ? OR id = ? ORDER BY created_at ASC')
      .all(req.params.id, req.params.id) as Array<Record<string, unknown>>;
    res.json(
      rows.map((a) => ({
        ...a,
        fallback_used: a.fallback_used === 1,
        output_json: JSON.parse(String(a.output_json || '{}')),
      }))
    );
  });

  return router;
}
