import express, { type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { writeAuditLog } from '../db/database.ts';
import { persistEvaluationSnapshot } from '../services/evaluationService.ts';
import { parsePagination } from './shared.ts';
import { sendError } from '../errors.ts';
import { newId } from '../ids.ts';

export function createEvidenceRouter(db: Database.Database): express.Router {
  const router = express.Router();

  router.get('/claims', (req: Request, res: Response) => {
    const company = String(req.query.company || '').trim().toUpperCase();
    const agent = String(req.query.agent || '').trim().toUpperCase();
    const status = String(req.query.status || '').trim().toUpperCase();
    const q = String(req.query.q || '').trim().toLowerCase();
    const { limit, offset } = parsePagination(req, 150, 500);

    const clauses: string[] = [];
    const params: unknown[] = [];

    if (company && company !== 'ALL') {
      clauses.push('UPPER(c.company_code) = ?');
      params.push(company);
    }
    if (agent && agent !== 'ALL') {
      clauses.push('UPPER(c.agent_role) = ?');
      params.push(agent);
    }
    if (status && status !== 'ALL') {
      clauses.push('UPPER(c.verification_status) = ?');
      params.push(status);
    }
    if (q) {
      clauses.push('(LOWER(c.claim_text) LIKE ? OR LOWER(COALESCE(cit.exact_passage, \'\')) LIKE ?)');
      const pat = `%${q}%`;
      params.push(pat, pat);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const total = (
      db
        .prepare(
          `SELECT COUNT(*) as c
           FROM claims c
           LEFT JOIN citations cit ON cit.claim_id = c.id
           ${whereSql}`
        )
        .get(...params) as { c: number }
    ).c;

    const rows = db
      .prepare(
        `SELECT c.*, cit.id as citation_id, cit.source_document_id, cit.exact_passage,
                cit.page_or_record_ref, cit.document_hash, cit.verified_match,
                d.title as document_title, d.source_type as document_source_type
         FROM claims c
         LEFT JOIN citations cit ON cit.claim_id = c.id
         LEFT JOIN documents d ON d.id = cit.source_document_id
         ${whereSql}
         ORDER BY c.created_at DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    res.setHeader('X-Total-Count', String(total));
    res.json(rows);
  });

  router.get('/claims/:id', (req: Request, res: Response) => {
    const row = db
      .prepare(
        `SELECT c.*, cit.source_document_id, cit.exact_passage, cit.page_or_record_ref, cit.document_hash, cit.verified_match
         FROM claims c
         LEFT JOIN citations cit ON cit.claim_id = c.id
         WHERE c.id = ?`
      )
      .get(req.params.id);
    if (!row) {
      res.status(404).json({ error: 'Claim not found' });
      return;
    }
    res.json(row);
  });

  router.get('/citations/:id', (req: Request, res: Response) => {
    const row = db
      .prepare(
        `SELECT cit.*, d.title as document_title, d.content as document_content, d.source_type, d.shifted_timestamp
         FROM citations cit
         LEFT JOIN documents d ON d.id = cit.source_document_id
         WHERE cit.id = ? OR cit.claim_id = ?`
      )
      .get(req.params.id, req.params.id);
    if (!row) {
      res.status(404).json({ error: 'Citation not found' });
      return;
    }
    res.json(row);
  });

  router.get('/documents', (req: Request, res: Response) => {
    const company = String(req.query.company || '').trim().toUpperCase();
    const { limit, offset } = parsePagination(req, 150, 500);
    const hasFilter = Boolean(company && company !== 'ALL');
    const whereSql = hasFilter ? 'WHERE UPPER(COALESCE(company_code, \'\')) = ?' : '';
    const params = hasFilter ? [company] : [];

    const total = (db.prepare(`SELECT COUNT(*) as c FROM documents ${whereSql}`).get(...params) as { c: number }).c;
    const rows = db
      .prepare(`SELECT * FROM documents ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    res.setHeader('X-Total-Count', String(total));
    res.json(
      rows.map((d) => ({
        ...d,
        is_simulation: d.is_simulation === 1,
        is_quarantined: d.is_quarantined === 1,
        threat_flags: JSON.parse(String(d.threat_flags_json || '[]')),
      }))
    );
  });

  router.get('/manipulation/alerts', (req: Request, res: Response) => {
    const { limit, offset } = parsePagination(req, 100, 300);
    const total = (db.prepare('SELECT COUNT(*) as c FROM manipulation_alerts').get() as { c: number }).c;
    const rows = db
      .prepare('SELECT * FROM manipulation_alerts ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset);
    res.setHeader('X-Total-Count', String(total));
    res.json(rows);
  });

  router.get('/forecasts', (req: Request, res: Response) => {
    const { limit, offset } = parsePagination(req, 100, 300);
    const total = (db.prepare('SELECT COUNT(*) as c FROM forecasts').get() as { c: number }).c;
    const rows = db
      .prepare('SELECT * FROM forecasts ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as Array<Record<string, unknown>>;
    res.setHeader('X-Total-Count', String(total));
    res.json(
      rows.map((f) => ({
        ...f,
        supporting_claims: JSON.parse(String(f.supporting_claims_json || '[]')),
        counterarguments: JSON.parse(String(f.counterarguments_json || '[]')),
        assumptions: JSON.parse(String(f.assumptions_json || '[]')),
        risks: JSON.parse(String(f.risks_json || '[]')),
      }))
    );
  });

  router.get('/forecasts/:id', (req: Request, res: Response) => {
    const f = db.prepare('SELECT * FROM forecasts WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!f) {
      res.status(404).json({ error: 'Forecast not found' });
      return;
    }
    res.json({
      ...f,
      supporting_claims: JSON.parse(String(f.supporting_claims_json || '[]')),
      counterarguments: JSON.parse(String(f.counterarguments_json || '[]')),
      assumptions: JSON.parse(String(f.assumptions_json || '[]')),
      risks: JSON.parse(String(f.risks_json || '[]')),
    });
  });

  router.post('/forecasts/:id/resolve', (req: Request, res: Response) => {
    try {
      const { actual_outcome } = z.object({ actual_outcome: z.union([z.literal(0), z.literal(1)]) }).parse(req.body);
      const f = db.prepare('SELECT id, probability FROM forecasts WHERE id = ?').get(req.params.id) as
        | { id: string; probability: number }
        | undefined;
      if (!f) {
        res.status(404).json({ error: 'Forecast not found' });
        return;
      }
      const brier = Number(Math.pow(f.probability - actual_outcome, 2).toFixed(4));
      db.prepare('UPDATE forecasts SET actual_outcome = ?, brier_score = ? WHERE id = ?').run(
        actual_outcome,
        brier,
        f.id
      );
      writeAuditLog(db, {
        id: newId('AUD'),
        category: 'RESEARCH',
        action: 'FORECAST_OUTCOME_SCORED',
        actor: 'evaluator',
        entity_type: 'forecasts',
        entity_id: f.id,
        details: { actual_outcome, brier_score: brier },
      });
      persistEvaluationSnapshot(db);
      res.json({ id: f.id, actual_outcome, brier_score: brier });
    } catch (err) {
      sendError(res, err, { status: 400, fallback: 'Invalid outcome payload' });
    }
  });

  return router;
}
