import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedLiveWatchlistBaseline } from '../server/data/liveSeed.ts';
import { newId } from '../server/ids.ts';
import { setMockAIExecutor } from '../server/services/aiRouter.ts';
import {
  failedClaimsFor,
  formatRejectionFeedback,
  summarizeRejected,
  summarizeVerified,
  tagClaims,
  verifyCandidates,
} from '../server/services/research/claimGate.ts';
import { buildJudgePrompt } from '../server/services/research/prompts.ts';
import { executeResearchWorkflow, startResearchRun } from '../server/services/researchOrchestrator.ts';
import type { DocumentRecord } from '../src/shared/types.ts';
import { BASE_DOC_ID, createPipelineMock, FABRICATED_PASSAGE, VALID_PASSAGE } from './helpers/aiMock.ts';
import { createTestDb } from './helpers/testDb.ts';

interface RunRow {
  status: string;
  error_message: string | null;
  executive_summary: string | null;
  total_tokens: number | null;
}

function getRun(db: Database.Database, runId: string): RunRow {
  return db.prepare('SELECT * FROM research_runs WHERE id = ?').get(runId) as RunRow;
}

describe('Research pipeline orchestration', () => {
  let db: Database.Database;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    db = createTestDb();
    seedLiveWatchlistBaseline(db, false);
  });

  afterEach(() => {
    setMockAIExecutor(null);
  });

  it('completes a run, stores a forecast, claims, risk check and agent telemetry', async () => {
    setMockAIExecutor(createPipelineMock());
    const runId = startResearchRun(db, 'RELIANCE.NS');
    await executeResearchWorkflow(db, runId);

    const run = getRun(db, runId);
    expect(run.status).toBe('COMPLETED');
    expect(run.executive_summary).toContain('58%');
    // 4 LLM calls x 100 tokens (research, bull, bear, judge)
    expect(run.total_tokens).toBe(400);

    const forecast = db.prepare('SELECT probability, direction FROM forecasts WHERE research_run_id = ?').get(runId) as {
      probability: number;
      direction: string;
    };
    expect(forecast).toEqual({ probability: 0.58, direction: 'OUTPERFORM' });

    const roles = (db.prepare('SELECT agent_role FROM agent_runs WHERE research_run_id = ?').all(runId) as Array<{ agent_role: string }>).map(
      (r) => r.agent_role
    );
    expect(roles).toEqual(
      expect.arrayContaining(['RESEARCH_ANALYST', 'BULL_ANALYST', 'BEAR_ANALYST', 'VERIFICATION_AGENT', 'JUDGE_AGENT', 'RISK_MANAGER'])
    );
    expect((db.prepare('SELECT COUNT(*) AS c FROM risk_checks WHERE research_run_id = ?').get(runId) as { c: number }).c).toBe(1);
  });

  it('triggers exactly one bounded revision when a Bull claim fails verification', async () => {
    const calls: string[] = [];
    setMockAIExecutor(createPipelineMock({ bullPassage: FABRICATED_PASSAGE, onCall: (role) => calls.push(role) }));

    const runId = startResearchRun(db, 'RELIANCE.NS');
    await executeResearchWorkflow(db, runId);

    expect(getRun(db, runId).status).toBe('COMPLETED');
    expect(calls.filter((c) => c === 'bull-revision')).toHaveLength(1);
    expect(calls.filter((c) => c === 'bear-revision')).toHaveLength(0);

    const revised = db
      .prepare("SELECT COUNT(*) AS c FROM agent_runs WHERE research_run_id = ? AND status = 'REVISED'")
      .get(runId) as { c: number };
    expect(revised.c).toBe(1);

    // After revision every persisted Bull claim is verified, and the fabricated passage is gone.
    const bullClaims = db
      .prepare("SELECT verification_status FROM claims WHERE research_run_id = ? AND agent_role = 'BULL_ANALYST'")
      .all(runId) as Array<{ verification_status: string }>;
    expect(bullClaims.length).toBeGreaterThan(0);
    expect(bullClaims.every((c) => c.verification_status === 'VERIFIED')).toBe(true);
    const fabricated = db.prepare('SELECT COUNT(*) AS c FROM citations WHERE exact_passage = ?').get(FABRICATED_PASSAGE) as { c: number };
    expect(fabricated.c).toBe(0);
  });

  it('does not revise when all claims verify on the first pass', async () => {
    const calls: string[] = [];
    setMockAIExecutor(createPipelineMock({ onCall: (role) => calls.push(role) }));
    const runId = startResearchRun(db, 'RELIANCE.NS');
    await executeResearchWorkflow(db, runId);
    expect(calls.some((c) => c.endsWith('-revision'))).toBe(false);
  });

  it('stores a safe message when a provider error contains sensitive details', async () => {
    setMockAIExecutor(async () => {
      throw new Error('401 Unauthorized for https://api.groq.com key=gsk_SECRET_TOKEN_123 at C:\\srv\\app\\aiRouter.ts');
    });
    const runId = startResearchRun(db, 'RELIANCE.NS');
    await executeResearchWorkflow(db, runId);

    const run = getRun(db, runId);
    expect(run.status).toBe('FAILED');
    expect(run.error_message).toContain('Check provider health');
    expect(run.error_message).not.toMatch(/gsk_|SECRET|aiRouter|C:\\/);
  });

  it('explains missing provider configuration without leaking internals', async () => {
    setMockAIExecutor(async () => {
      throw new Error('GROQ_API_KEY is not configured');
    });
    const runId = startResearchRun(db, 'RELIANCE.NS');
    await executeResearchWorkflow(db, runId);
    expect(getRun(db, runId).error_message).toContain('Set GROQ_API_KEY or GEMINI_API_KEY');
  });

  it('is idempotent: a second execution of a finished run does nothing', async () => {
    const calls: string[] = [];
    setMockAIExecutor(createPipelineMock({ onCall: (role) => calls.push(role) }));
    const runId = startResearchRun(db, 'RELIANCE.NS');
    await executeResearchWorkflow(db, runId);
    const callsAfterFirst = calls.length;
    await executeResearchWorkflow(db, runId);
    expect(calls.length).toBe(callsAfterFirst);
  });

  it('reuses the active run for the same company and rejects unknown companies', () => {
    const first = startResearchRun(db, 'RELIANCE.NS');
    expect(startResearchRun(db, 'RELIANCE.NS')).toBe(first);
    expect(() => startResearchRun(db, 'NOPE.NS')).toThrow(/not found/i);
  });

  it('stops without completing when the run is cancelled mid-pipeline', async () => {
    setMockAIExecutor(async (opts) => {
      db.prepare("UPDATE research_runs SET status = 'CANCELLED' WHERE status = 'RUNNING'").run();
      return createPipelineMock()(opts);
    });
    const runId = startResearchRun(db, 'RELIANCE.NS');
    await executeResearchWorkflow(db, runId);
    expect(getRun(db, runId).status).toBe('CANCELLED');
    expect((db.prepare('SELECT COUNT(*) AS c FROM forecasts WHERE research_run_id = ?').get(runId) as { c: number }).c).toBe(0);
  });
});

describe('Claim gate helpers', () => {
  const doc: DocumentRecord = {
    id: BASE_DOC_ID,
    dataset_file_id: 'FILE-TEST',
    company_code: 'RELIANCE.NS',
    title: 'Reliance base filing',
    source_type: 'FILING',
    shifted_timestamp: 'T-0',
    page_or_record_ref: 'NSE Ticker RELIANCE.NS',
    doc_hash: 'hash-1',
    dataset_version: 'live-market-feed',
    is_simulation: false,
    is_quarantined: false,
    threat_flags: [],
    content: `Reliance filing. ${VALID_PASSAGE}. More text.`,
    created_at: '2026-12-09T10:00:00Z',
  };
  const docsById = new Map([[BASE_DOC_ID, doc]]);
  const claim = (text: string, passage: string) => ({
    claim_text: text,
    stance: 'BULLISH',
    source_document_id: BASE_DOC_ID,
    exact_passage: passage,
    page_or_record_ref: 'ref',
  });

  it('separates verified from rejected claims and formats feedback', () => {
    const results = verifyCandidates(
      [
        ...tagClaims('BULL_ANALYST', [claim('Revenue grew 11.2%', VALID_PASSAGE)]),
        ...tagClaims('BEAR_ANALYST', [claim('Buyback announced', FABRICATED_PASSAGE)]),
      ],
      docsById
    );

    expect(failedClaimsFor(results, 'BULL_ANALYST')).toHaveLength(0);
    const failedBear = failedClaimsFor(results, 'BEAR_ANALYST');
    expect(failedBear).toHaveLength(1);
    expect(formatRejectionFeedback(failedBear)).toMatch(/^- Rejected: "Buyback announced"/);
    expect(summarizeVerified(results)).toContain('Revenue grew 11.2%');
    expect(summarizeVerified(results)).not.toContain('Buyback');
    expect(summarizeRejected(results)).toContain('[REJECTED:');
  });

  it('judge prompt falls back to a cautious NEUTRAL instruction when nothing verified', () => {
    const prompt = buildJudgePrompt({
      companyCode: 'RELIANCE.NS',
      researchSummary: 'n/a',
      verifiedCount: 0,
      verifiedSummary: '',
      rejectedCount: 0,
      rejectedSummary: '',
      quarantinedSummary: 'None.',
    });
    expect(prompt).toContain('assign cautious NEUTRAL probability near 0.50');
    expect(prompt).toContain('NEVER treat rejected/unverified rumours');
  });
});

describe('ID generation', () => {
  it('creates prefixed upper-case ids with the requested length and no collisions', () => {
    expect(newId('AUD')).toMatch(/^AUD-[0-9A-F]{8}$/);
    expect(newId('DOC-SIM', 6)).toMatch(/^DOC-SIM-[0-9A-F]{6}$/);
    expect(new Set(Array.from({ length: 500 }, () => newId('X'))).size).toBe(500);
  });
});
