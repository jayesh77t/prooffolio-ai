import type Database from 'better-sqlite3';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { setMockAIExecutor } from '../server/services/aiRouter.ts';
import { startResearchRun } from '../server/services/researchOrchestrator.ts';
import { createPipelineMock } from './helpers/aiMock.ts';
import { createTestDb } from './helpers/testDb.ts';

type TestApp = ReturnType<typeof createApp>;
interface PositionView {
  company_code: string;
  quantity: number;
}

describe('API routes', () => {
  let db: Database.Database;
  let app: TestApp;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    db = createTestDb();
    app = createApp(db);
    setMockAIExecutor(createPipelineMock());
  });

  afterEach(() => {
    setMockAIExecutor(null);
  });

  async function completedRunId(): Promise<string> {
    const res = await request(app).post('/api/research/run').send({ company_code: 'reliance.ns', sync: true });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('COMPLETED');
    return res.body.id as string;
  }

  describe('paper portfolio and risk', () => {
    it('exposes portfolio, positions and performance views for the seeded 10 lakh paper portfolio', async () => {
      const portfolio = await request(app).get('/api/portfolio');
      expect(portfolio.status).toBe(200);
      expect(portfolio.body.portfolio.initial_capital).toBe(1_000_000);
      expect(portfolio.body.portfolio.config.max_position_pct).toBe(10);

      const positions = await request(app).get('/api/portfolio/positions');
      expect(positions.body).toEqual(portfolio.body.positions);

      const perf = await request(app).get('/api/portfolio/performance');
      expect(perf.status).toBe(200);
      expect(perf.body.total_value).toBeGreaterThan(0);
      expect(perf.body.cash_balance + perf.body.invested_value).toBeCloseTo(perf.body.total_value, 0);
    });

    it('accepts a BUY within limits (lower-case ticker), moves cash into the position, and reverses it on SELL', async () => {
      const before = (await request(app).get('/api/portfolio')).body;
      const qtyBefore = (before.positions as PositionView[]).find((p) => p.company_code === 'RELIANCE.NS')?.quantity ?? 0;

      const buy = await request(app).post('/api/portfolio/trades').send({ company_code: 'reliance.ns', side: 'BUY', quantity: 10 });
      expect(buy.status).toBe(201);
      expect(buy.body.status).toBe('ACCEPTED');
      expect(buy.body.portfolio.portfolio.cash_balance).toBeLessThan(before.portfolio.cash_balance);
      expect((buy.body.portfolio.positions as PositionView[]).find((p) => p.company_code === 'RELIANCE.NS')?.quantity).toBe(qtyBefore + 10);

      const sell = await request(app).post('/api/portfolio/trades').send({ company_code: 'RELIANCE.NS', side: 'SELL', quantity: 10 });
      expect(sell.status).toBe(201);
      expect(sell.body.portfolio.portfolio.cash_balance).toBeCloseTo(before.portfolio.cash_balance, 0);
      expect((sell.body.portfolio.positions as PositionView[]).find((p) => p.company_code === 'RELIANCE.NS')?.quantity ?? 0).toBe(qtyBefore);
    });

    it('rejects an order that breaches the single-position cap with 422 and does not move cash', async () => {
      const cashBefore = (await request(app).get('/api/portfolio')).body.portfolio.cash_balance;
      const res = await request(app).post('/api/portfolio/trades').send({ company_code: 'RELIANCE.NS', side: 'BUY', quantity: 5000 });
      expect(res.status).toBe(422);
      expect(res.body.status).toBe('REJECTED');
      expect(res.body.risk_check.violations.length).toBeGreaterThan(0);
      expect(res.body.portfolio.portfolio.cash_balance).toBe(cashBefore);

      const trades = db.prepare("SELECT status FROM paper_trades WHERE status = 'REJECTED'").all();
      expect(trades).toHaveLength(1);
    });

    it('returns 404 for unknown tickers and 400 for malformed orders', async () => {
      const unknown = await request(app).post('/api/portfolio/trades').send({ company_code: 'NOPE.NS', side: 'BUY', quantity: 1 });
      expect(unknown.status).toBe(404);
      const invalid = await request(app).post('/api/portfolio/trades').send({ company_code: 'RELIANCE.NS', side: 'BUY', quantity: 0 });
      expect(invalid.status).toBe(400);
    });

    it('updates risk limits and rejects out-of-range values', async () => {
      const ok = await request(app)
        .patch('/api/portfolio/config')
        .send({ max_position_pct: 8, max_sector_pct: 20, max_drawdown_pct: 9, min_cash_reserve_pct: 10, max_positions: 10 });
      expect(ok.status).toBe(200);
      expect((await request(app).get('/api/portfolio')).body.portfolio.config.max_position_pct).toBe(8);

      const bad = await request(app)
        .patch('/api/portfolio/config')
        .send({ max_position_pct: 99, max_sector_pct: 20, max_drawdown_pct: 9, min_cash_reserve_pct: 10, max_positions: 10 });
      expect(bad.status).toBe(400);
      expect(bad.body.error).toMatch(/^Invalid request: max_position_pct/);
    });

    it('records stress tests and lists them in the risk overview', async () => {
      await request(app).post('/api/portfolio/trades').send({ company_code: 'RELIANCE.NS', side: 'BUY', quantity: 10 });
      const stress = await request(app).post('/api/risk/stress-test').send({ default_shock_pct: -20 });
      expect(stress.status).toBe(200);
      expect(stress.body.portfolio_impact_pct).toBeLessThan(0);

      const overview = await request(app).get('/api/risk/overview');
      expect(overview.status).toBe(200);
      const types = (overview.body.checks as Array<{ check_type: string }>).map((c) => c.check_type);
      expect(types).toEqual(expect.arrayContaining(['ORDER_PRECHECK', 'STRESS_TEST']));

      expect((await request(app).post('/api/risk/stress-test').send({ default_shock_pct: -500 })).status).toBe(400);
    });
  });

  describe('research lifecycle and evidence', () => {
    it('runs research synchronously and exposes run, status, agents, claims, citations and forecast', async () => {
      const runId = await completedRunId();

      const status = await request(app).get(`/api/research/${runId}/status`);
      expect(status.status).toBe(200);
      expect(status.body).toMatchObject({ status: 'COMPLETED', progress_pct: 100 });

      const detail = await request(app).get(`/api/research/${runId}`);
      expect(detail.status).toBe(200);
      expect(detail.body.forecast.probability).toBe(0.58);
      expect(detail.body.run.professional_report.financial_overview).toBeTruthy();
      expect(detail.body.agent_runs.length).toBeGreaterThanOrEqual(5);
      expect(detail.body.claims.length).toBeGreaterThan(0);

      const list = await request(app).get('/api/research');
      expect(list.headers['x-total-count']).toBe('1');
      expect((await request(app).get('/api/agents')).body.length).toBeGreaterThan(0);
      expect((await request(app).get(`/api/agents/runs/${runId}`)).body.length).toBeGreaterThan(0);

      const claimId = detail.body.claims[0].id as string;
      const claim = await request(app).get(`/api/claims/${claimId}`);
      expect(claim.status).toBe(200);
      const claims = await request(app).get('/api/claims?limit=1');
      expect(claims.body).toHaveLength(1);
      expect((await request(app).get('/api/claims/CLM-NOPE')).status).toBe(404);
    });

    it('accepts an asynchronous run request with 202 and a queued run id', async () => {
      const queued = await request(app).post('/api/research/run').send({ company_code: 'TCS.NS' });
      expect(queued.status).toBe(202);
      expect(queued.body).toMatchObject({ status: 'QUEUED', company_code: 'TCS.NS' });
      expect(queued.body.run_id).toMatch(/^RUN-[0-9A-F]{8}$/);
    });

    it('cancels an active run once, and refuses to cancel finished or unknown runs', async () => {
      const activeId = startResearchRun(db, 'TCS.NS');
      const cancelled = await request(app).post(`/api/research/${activeId}/cancel`);
      expect(cancelled.status).toBe(200);
      expect(cancelled.body).toEqual({ id: activeId, status: 'CANCELLED' });
      expect((await request(app).post(`/api/research/${activeId}/cancel`)).status).toBe(400);

      const finishedId = await completedRunId();
      expect((await request(app).post(`/api/research/${finishedId}/cancel`)).status).toBe(400);
      expect((await request(app).post('/api/research/RUN-NOPE/cancel')).status).toBe(400);
    });
    it('validates research input and unknown ids', async () => {
      expect((await request(app).post('/api/research/run').send({})).status).toBe(400);
      const unknown = await request(app).post('/api/research/run').send({ company_code: 'NOPE.NS' });
      expect(unknown.status).toBe(404);
      expect((await request(app).get('/api/research/RUN-NOPE/status')).status).toBe(404);
    });

    it('serves documents, citations, forecasts and resolves outcomes with an exact Brier score', async () => {
      await completedRunId();

      const docs = await request(app).get('/api/documents');
      expect(docs.status).toBe(200);
      expect(docs.body.length).toBeGreaterThan(0);

      const forecasts = await request(app).get('/api/forecasts');
      expect(forecasts.body).toHaveLength(1);
      const forecastId = forecasts.body[0].id as string;
      expect((await request(app).get(`/api/forecasts/${forecastId}`)).body.risks).toEqual(['Refining spreads']);

      const resolved = await request(app).post(`/api/forecasts/${forecastId}/resolve`).send({ actual_outcome: 1 });
      expect(resolved.status).toBe(200);
      expect(resolved.body.brier_score).toBeCloseTo((0.58 - 1) ** 2, 4);

      expect((await request(app).post(`/api/forecasts/${forecastId}/resolve`).send({ actual_outcome: 2 })).status).toBe(400);
      expect((await request(app).get('/api/forecasts/FCST-NOPE')).status).toBe(404);

      const citationId = (db.prepare('SELECT id FROM citations LIMIT 1').get() as { id: string }).id;
      expect((await request(app).get(`/api/citations/${citationId}`)).status).toBe(200);
      expect((await request(app).get('/api/citations/CIT-NOPE')).status).toBe(404);
    });

    it('reports evaluation metrics, history, breakdowns and audit logs after a scored forecast', async () => {
      await completedRunId();
      const forecastId = (db.prepare('SELECT id FROM forecasts LIMIT 1').get() as { id: string }).id;
      await request(app).post(`/api/forecasts/${forecastId}/resolve`).send({ actual_outcome: 0 });

      const overview = await request(app).get('/api/evaluation/overview');
      expect(overview.body.forecast_calibration.status).toBe('SCORED');
      expect(overview.body.forecast_calibration.mean_brier_score).toBeCloseTo(0.58 ** 2, 3);
      expect(overview.body.citation_faithfulness.faithfulness_pct).toBe(100);

      expect((await request(app).post('/api/evaluation/snapshot')).status).toBe(201);
      expect((await request(app).get('/api/evaluation/history?limit=3')).body.length).toBeLessThanOrEqual(3);
      expect((await request(app).get('/api/evaluation/forecasts')).body).toHaveLength(1);
      expect((await request(app).get('/api/evaluation/citations')).body.breakdown.length).toBeGreaterThan(0);
      expect((await request(app).get('/api/evaluation/manipulation')).body).toHaveProperty('breakdown');

      const audit = await request(app).get('/api/audit?category=RESEARCH&q=completed');
      expect(audit.status).toBe(200);
      expect(Number(audit.headers['x-total-count'])).toBeGreaterThan(0);
      expect((audit.body as Array<{ category: string }>).every((r) => r.category === 'RESEARCH')).toBe(true);
    });
  });

  describe('market shock events', () => {
    const shock = {
      title: 'RBI raises repo rate by 50 bps',
      description: 'Central bank surprises markets with a larger than expected rate hike.',
      category: 'MACRO_RATE',
      scope: 'MARKET_WIDE',
      source_classification: 'FILING',
    };

    it('injects an event, lists it and re-analyzes it into a before/after comparison', async () => {
      const injected = await request(app).post('/api/events/inject').send(shock);
      expect(injected.status).toBe(201);
      expect(injected.body.quarantined).toBe(false);

      const list = await request(app).get('/api/events');
      expect(list.body).toHaveLength(1);
      expect(list.body[0].is_simulation).toBe(true);

      const reanalysis = await request(app).post(`/api/events/${injected.body.event_id}/reanalyze`).send({});
      expect(reanalysis.status).toBe(200);
      expect(reanalysis.body.company_code).toBe('RELIANCE.NS');
      expect(reanalysis.body.updated_status).toBe('COMPLETED');
      expect(reanalysis.body.portfolio_stress).toBeTruthy();

      const stored = await request(app).get('/api/events');
      expect(stored.body[0].comparison_summary.updated_run_id).toBe(reanalysis.body.updated_run_id);
    });

    it('quarantines unverified fraud allegations and records a manipulation alert', async () => {
      const res = await request(app)
        .post('/api/events/inject')
        .send({ ...shock, title: 'Fraud rumour', category: 'FRAUD_ALLEGATION', source_classification: 'SOCIAL_RUMOR', scope: 'TCS.NS' });
      expect(res.status).toBe(201);
      expect(res.body.quarantined).toBe(true);
      expect(res.body.threat_flags).toContain('FABRICATED_FRAUD_CLAIM');
      const alerts = await request(app).get('/api/manipulation/alerts');
      expect((alerts.body as Array<{ threat_category: string }>).some((a) => a.threat_category === 'FABRICATED_FRAUD_CLAIM')).toBe(true);
    });

    it('validates shock payloads', async () => {
      const res = await request(app).post('/api/events/inject').send({ title: 'x' });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/^Invalid request:/);
    });
  });

  describe('workspace, companies and datasets', () => {
    it('serves company detail and documents, and 404s unknown companies', async () => {
      const detail = await request(app).get('/api/companies/RELIANCE.NS');
      expect(detail.status).toBe(200);
      expect(detail.body.code).toBe('RELIANCE.NS');
      const docs = await request(app).get('/api/companies/RELIANCE.NS/documents');
      expect(docs.status).toBe(200);
      expect(docs.body.length).toBeGreaterThan(0);
      expect((await request(app).get('/api/companies/NOPE.NS')).status).toBe(404);
    });

    it('filters companies by sector', async () => {
      const all = await request(app).get('/api/companies');
      const sector = all.body[0].sector as string;
      const filtered = await request(app).get(`/api/companies?sector=${encodeURIComponent(sector)}`);
      expect(filtered.body.length).toBeGreaterThan(0);
      expect((filtered.body as Array<{ sector: string }>).every((c) => c.sector === sector)).toBe(true);
    });

    it('lists datasets, reads upload status and reports provider health', async () => {
      const upload = await request(app)
        .post('/api/datasets/upload')
        .attach('file', Buffer.from('company_code,title,content\nTCS.NS,Note,Steady order book growth.'), 'notes.csv');
      expect(upload.status).toBe(201);

      const list = await request(app).get('/api/datasets');
      expect(list.body.length).toBeGreaterThan(0);
      const fileId = (list.body as Array<{ id: string }>)[0].id;
      expect((await request(app).get(`/api/datasets/${fileId}/status`)).status).toBe(200);
      expect((await request(app).get('/api/datasets/FILE-NOPE/status')).status).toBe(404);

      const health = await request(app).get('/api/health/providers');
      expect(health.status).toBe(200);
      expect(health.body).toHaveProperty('active_primary');

      expect((await request(app).post('/api/datasets/upload')).status).toBe(400);
      const exe = await request(app).post('/api/datasets/upload').attach('file', Buffer.from('MZ'), 'virus.exe');
      expect(exe.status).toBe(400);
    });

    it('resets the demo workspace to the seeded baseline', async () => {
      const baseline = (await request(app).get('/api/portfolio')).body.portfolio.cash_balance;
      await request(app).post('/api/portfolio/trades').send({ company_code: 'RELIANCE.NS', side: 'BUY', quantity: 10 });
      expect((await request(app).get('/api/portfolio')).body.portfolio.cash_balance).toBeLessThan(baseline);

      const reset = await request(app).post('/api/demo/reset');
      expect(reset.status).toBe(200);
      expect(reset.body.status).toBe('reset_complete');
      expect((await request(app).get('/api/portfolio')).body.portfolio.cash_balance).toBe(baseline);
    });
  });
});
