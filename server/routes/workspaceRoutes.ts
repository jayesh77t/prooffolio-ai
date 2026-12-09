import express, { type Request, type Response } from 'express';
import multer from 'multer';
import type Database from 'better-sqlite3';
import { EDUCATIONAL_DISCLOSURE, type CompanyMetrics } from '../../src/shared/types.ts';
import { seedLiveWatchlistBaseline } from '../data/liveSeed.ts';
import { getProviderHealthStatus, probeConfiguredProviders } from '../services/aiRouter.ts';
import { ingestUploadedDataset } from '../services/ingestionEngine.ts';
import { syncAllTrackedTickers } from '../services/liveMarketService.ts';
import { computeEvaluationOverview } from '../services/evaluationService.ts';
import { loadFullPortfolio } from '../services/portfolioService.ts';
import { parsePagination } from './shared.ts';
import { sendError } from '../errors.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

export function createWorkspaceRouter(db: Database.Database): express.Router {
  const router = express.Router();

  router.get('/health', (_req: Request, res: Response) => {
    const counts = {
      companies: (db.prepare('SELECT COUNT(*) as c FROM companies').get() as { c: number }).c,
      documents: (db.prepare('SELECT COUNT(*) as c FROM documents').get() as { c: number }).c,
      research_runs: (db.prepare('SELECT COUNT(*) as c FROM research_runs').get() as { c: number }).c,
      forecasts: (db.prepare('SELECT COUNT(*) as c FROM forecasts').get() as { c: number }).c,
    };
    res.json({
      status: 'ok',
      service: 'Prooffolio AI Research Desk',
      disclaimer: EDUCATIONAL_DISCLOSURE,
      counts,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/health/providers', (_req: Request, res: Response) => {
    const status = getProviderHealthStatus();
    const recentStats = db
      .prepare(
        `SELECT provider, model, COUNT(*) as calls, AVG(latency_ms) as avg_latency_ms,
                SUM(token_usage) as total_tokens, SUM(fallback_used) as fallback_count
         FROM agent_runs
         GROUP BY provider, model`
      )
      .all();
    res.json({ ...status, telemetry: recentStats });
  });

  router.post('/health/providers/test', async (_req: Request, res: Response) => {
    try {
      const results = await probeConfiguredProviders();
      res.json(results);
    } catch (err) {
      sendError(res, err, { status: 500, fallback: 'Provider connectivity test failed' });
    }
  });

  // Batched bootstrap endpoint eliminating startup multi-request waterfall and redundant portfolio math
  router.get('/workspace/bootstrap', (_req: Request, res: Response) => {
    const companies = (
      db.prepare('SELECT * FROM companies ORDER BY code ASC').all() as Array<Record<string, unknown>>
    ).map((r) => ({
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
    }));

    const datasets = (
      db.prepare('SELECT * FROM dataset_files ORDER BY created_at DESC LIMIT 50').all() as Array<
        Record<string, unknown>
      >
    ).map((r) => ({
      ...r,
      discovered_schema: JSON.parse(String(r.discovered_schema_json || '{}')),
      warnings: JSON.parse(String(r.warnings_json || '[]')),
      errors: JSON.parse(String(r.errors_json || '[]')),
      is_demo: r.is_demo === 1,
    }));

    const documents = (
      db.prepare('SELECT * FROM documents ORDER BY created_at DESC LIMIT 120').all() as Array<
        Record<string, unknown>
      >
    ).map((d) => ({
      ...d,
      is_simulation: d.is_simulation === 1,
      is_quarantined: d.is_quarantined === 1,
      threat_flags: JSON.parse(String(d.threat_flags_json || '[]')),
    }));

    const researchRuns = (
      db.prepare('SELECT * FROM research_runs ORDER BY created_at DESC LIMIT 50').all() as Array<
        Record<string, unknown>
      >
    ).map((r) => ({
      ...r,
      fallback_triggered: r.fallback_triggered === 1,
      professional_report: r.professional_report_json
        ? JSON.parse(String(r.professional_report_json))
        : null,
      beginner_report: r.beginner_report_json ? JSON.parse(String(r.beginner_report_json)) : null,
    }));

    const forecasts = (
      db.prepare('SELECT * FROM forecasts ORDER BY created_at DESC LIMIT 100').all() as Array<
        Record<string, unknown>
      >
    ).map((f) => ({
      ...f,
      supporting_claims: JSON.parse(String(f.supporting_claims_json || '[]')),
      counterarguments: JSON.parse(String(f.counterarguments_json || '[]')),
      assumptions: JSON.parse(String(f.assumptions_json || '[]')),
      risks: JSON.parse(String(f.risks_json || '[]')),
    }));

    const claims = db
      .prepare(
        `SELECT c.*, cit.id as citation_id, cit.source_document_id, cit.exact_passage,
                cit.page_or_record_ref, cit.document_hash, cit.verified_match,
                d.title as document_title, d.source_type as document_source_type
         FROM claims c
         LEFT JOIN citations cit ON cit.claim_id = c.id
         LEFT JOIN documents d ON d.id = cit.source_document_id
         ORDER BY c.created_at DESC LIMIT 150`
      )
      .all();

    const alerts = db.prepare('SELECT * FROM manipulation_alerts ORDER BY created_at DESC LIMIT 100').all();

    const events = (
      db.prepare('SELECT * FROM market_events ORDER BY created_at DESC LIMIT 50').all() as Array<
        Record<string, unknown>
      >
    ).map((e) => ({
      ...e,
      is_simulation: e.is_simulation === 1,
      comparison_summary: e.comparison_summary_json
        ? JSON.parse(String(e.comparison_summary_json))
        : null,
    }));

    const portfolioState = loadFullPortfolio(db);
    const checks = (
      db.prepare('SELECT * FROM risk_checks ORDER BY created_at DESC LIMIT 40').all() as Array<
        Record<string, unknown>
      >
    ).map((c) => ({
      ...c,
      passed: c.passed === 1,
      violations: JSON.parse(String(c.violations_json || '[]')),
    }));

    const evaluation = computeEvaluationOverview(db, portfolioState);

    const auditLogs = (
      db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 120').all() as Array<
        Record<string, unknown>
      >
    ).map((r) => ({
      ...r,
      details: JSON.parse(String(r.details_json || '{}')),
    }));

    const providerStatus = getProviderHealthStatus();
    const recentStats = db
      .prepare(
        `SELECT provider, model, COUNT(*) as calls, AVG(latency_ms) as avg_latency_ms,
                SUM(token_usage) as total_tokens, SUM(fallback_used) as fallback_count
         FROM agent_runs
         GROUP BY provider, model`
      )
      .all();

    res.json({
      companies,
      datasets,
      documents,
      research_runs: researchRuns,
      forecasts,
      claims,
      alerts,
      events,
      portfolio: portfolioState,
      risk_checks: checks,
      evaluation,
      audit_logs: auditLogs,
      provider_health: { ...providerStatus, telemetry: recentStats },
    });
  });

  router.get('/datasets', (req: Request, res: Response) => {
    const { limit, offset } = parsePagination(req, 50, 200);
    const total = (db.prepare('SELECT COUNT(*) as c FROM dataset_files').get() as { c: number }).c;
    const rows = db
      .prepare('SELECT * FROM dataset_files ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as Array<Record<string, unknown>>;
    res.setHeader('X-Total-Count', String(total));
    res.json(
      rows.map((r) => ({
        ...r,
        discovered_schema: JSON.parse(String(r.discovered_schema_json || '{}')),
        warnings: JSON.parse(String(r.warnings_json || '[]')),
        errors: JSON.parse(String(r.errors_json || '[]')),
        is_demo: r.is_demo === 1,
      }))
    );
  });

  router.get('/datasets/:id/status', (req: Request, res: Response) => {
    const row = db.prepare('SELECT * FROM dataset_files WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Dataset file not found' });
      return;
    }
    res.json({
      ...row,
      discovered_schema: JSON.parse(String(row.discovered_schema_json || '{}')),
      warnings: JSON.parse(String(row.warnings_json || '[]')),
      errors: JSON.parse(String(row.errors_json || '[]')),
      is_demo: row.is_demo === 1,
    });
  });

  router.post('/datasets/upload', (req: Request, res: Response) => {
    upload.single('file')(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError) {
          const status = uploadErr.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
          res.status(status).json({ error: `Upload rejected: ${uploadErr.message}` });
          return;
        }
        sendError(res, uploadErr, { status: 400, fallback: 'Upload failed' });
        return;
      }
      try {
        if (!req.file) {
          res.status(400).json({ error: 'No dataset file provided in "file" field.' });
          return;
        }
        const version = typeof req.body?.dataset_version === 'string' ? req.body.dataset_version : undefined;
        const outcome = await ingestUploadedDataset(db, req.file.originalname, req.file.buffer, version);
        res.status(201).json(outcome);
      } catch (err) {
        sendError(res, err, { status: 400, fallback: 'Upload failed' });
      }
    });
  });

  router.post('/demo/reset', async (_req: Request, res: Response) => {
    seedLiveWatchlistBaseline(db, true);
    if (process.env.NODE_ENV !== 'test') {
      try {
        await syncAllTrackedTickers(db, { force: true });
      } catch {
        // Non-fatal if an upstream feed times out during reset
      }
    }
    res.json({ status: 'reset_complete', dataset_version: 'live-market-feed' });
  });

  return router;
}
