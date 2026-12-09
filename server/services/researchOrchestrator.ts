import crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { z } from 'zod';
import {
  DebateAnalystOutputSchema,
  JudgeOutputSchema,
  ResearchAnalystOutputSchema,
  type AgentRole,
  type CompanyMetrics,
  type DocumentRecord,
  type PricePoint,
} from '../../src/shared/types.ts';
import { writeAuditLog } from '../db/database.ts';
import { ClientError } from '../errors.ts';
import { newId } from '../ids.ts';
import { type AICacheContext, executeCachedStructuredAI } from './aiRouter.ts';
import { persistEvaluationSnapshot } from './evaluationService.ts';
import { syncTickerLive } from './liveMarketService.ts';
import { AgentRecorder } from './research/agentRecorder.ts';
import {
  type CandidateClaim,
  failedClaimsFor,
  formatRejectionFeedback,
  persistClaims,
  summarizeRejected,
  summarizeVerified,
  tagClaims,
  verifyCandidates,
  type VerifiedClaim,
} from './research/claimGate.ts';
import { formatUntrustedCorpus, loadCompanyContext } from './research/corpus.ts';
import {
  buildBaseDataBlock,
  buildJudgePrompt,
  buildResearchPrompt,
  buildRevisionPrompt,
  buildThesisPrompt,
  SYSTEM_PROMPTS,
} from './research/prompts.ts';
import { DEBATE_SCHEMA_DESC, JUDGE_SCHEMA_DESC, RESEARCH_SCHEMA_DESC } from './research/schemas.ts';
import { runPortfolioRiskAudit } from './research/riskAudit.ts';

type ResearchOutput = z.infer<typeof ResearchAnalystOutputSchema>;
type DebateOutput = z.infer<typeof DebateAnalystOutputSchema>;
type JudgeOutput = z.infer<typeof JudgeOutputSchema>;

interface RunRow {
  id: string;
  company_code: string;
  dataset_version: string;
  status: string;
  triggered_by_event_id: string | null;
}

/** Everything the pipeline stages need, built once per run. */
interface RunContext {
  db: Database.Database;
  runId: string;
  recorder: AgentRecorder;
  company: { code: string; sector: string; dataset_version: string };
  metrics: CompanyMetrics;
  docs: DocumentRecord[];
  docsById: Map<string, DocumentRecord>;
  quarantinedSummary: string;
  baseDataBlock: string;
  cacheBase: Omit<AICacheContext, 'agentRole'>;
}

const MAX_ANALYST_TOKENS = 1200;
const MAX_REVISION_TOKENS = 1100;
const MAX_JUDGE_TOKENS = 1800;
const FINGERPRINT_DOC_LIMIT = 8;
const FINGERPRINT_LENGTH = 24;

function updateRunProgress(db: Database.Database, runId: string, stage: string, progress: number): boolean {
  const row = db.prepare('SELECT status FROM research_runs WHERE id = ?').get(runId) as
    | { status: string }
    | undefined;
  if (!row || row.status === 'CANCELLED') {
    return false;
  }
  db.prepare('UPDATE research_runs SET current_stage = ?, progress_pct = ? WHERE id = ?').run(stage, progress, runId);
  return true;
}

export function startResearchRun(
  db: Database.Database,
  companyCode: string,
  triggeredByEventId: string | null = null
): string {
  const company = db
    .prepare('SELECT code, dataset_version FROM companies WHERE code = ?')
    .get(companyCode) as { code: string; dataset_version: string } | undefined;
  if (!company) {
    throw new ClientError(`Company ${companyCode} not found.`, 404);
  }

  // Prevent duplicate concurrent active runs for the same company unless triggered by an explicit shock event
  if (!triggeredByEventId) {
    const active = db
      .prepare(
        `SELECT id FROM research_runs WHERE company_code = ? AND status IN ('QUEUED', 'RUNNING') ORDER BY created_at DESC LIMIT 1`
      )
      .get(companyCode) as { id: string } | undefined;
    if (active) {
      return active.id;
    }
  }

  const runId = newId('RUN');
  db.prepare(`
    INSERT INTO research_runs (
      id, company_code, dataset_version, status, current_stage, progress_pct,
      triggered_by_event_id, created_at
    ) VALUES (?, ?, ?, 'QUEUED', 'INITIALIZING', 5, ?, ?)
  `).run(runId, company.code, company.dataset_version, triggeredByEventId, new Date().toISOString());

  writeAuditLog(db, {
    id: newId('AUD'),
    category: 'RESEARCH',
    action: 'RESEARCH_RUN_QUEUED',
    actor: 'orchestrator',
    entity_type: 'research_runs',
    entity_id: runId,
    details: { company_code: companyCode, triggered_by_event_id: triggeredByEventId },
  });

  return runId;
}

function buildRunContext(db: Database.Database, runRow: RunRow, recorder: AgentRecorder): RunContext {
  const { companyRow, metrics, priceSeries, docs } = loadCompanyContext(db, runRow.company_code);
  const { trustedContext, quarantinedSummary, docsById } = formatUntrustedCorpus(docs);

  const corpusFingerprint = crypto
    .createHash('sha256')
    .update(
      `${companyRow.dataset_version}|${runRow.triggered_by_event_id || 'NONE'}|${docs
        .slice(0, FINGERPRINT_DOC_LIMIT)
        .map((d) => `${d.id}:${d.doc_hash}`)
        .join(',')}|${companyRow.metrics_json}`
    )
    .digest('hex')
    .slice(0, FINGERPRINT_LENGTH);

  return {
    db,
    runId: runRow.id,
    recorder,
    company: { code: companyRow.code, sector: companyRow.sector, dataset_version: companyRow.dataset_version },
    metrics,
    docs,
    docsById,
    quarantinedSummary,
    baseDataBlock: buildBaseDataBlock(companyRow, metrics, priceSeries as PricePoint[], trustedContext, quarantinedSummary),
    cacheBase: {
      db,
      datasetVersion: companyRow.dataset_version,
      companyCode: companyRow.code,
      corpusFingerprint,
      bypassCache: Boolean(runRow.triggered_by_event_id),
    },
  };
}

interface AnalystOutputs {
  research: ResearchOutput;
  bull: DebateOutput;
  bear: DebateOutput;
}

/** Stages 2 and 3: research analyst, then bull and bear analysts (sequential to respect provider rate limits). */
async function runAnalystStages(ctx: RunContext): Promise<AnalystOutputs | null> {
  const { db, runId, recorder, company, baseDataBlock, cacheBase } = ctx;

  if (!updateRunProgress(db, runId, 'RESEARCH_ANALYST', 25)) return null;
  const research = await executeCachedStructuredAI(
    { ...cacheBase, agentRole: 'RESEARCH_ANALYST' },
    {
      systemPrompt: SYSTEM_PROMPTS.researchAnalyst,
      userPrompt: buildResearchPrompt(company.code, baseDataBlock),
      schema: ResearchAnalystOutputSchema,
      schemaDescription: RESEARCH_SCHEMA_DESC,
      maxTokens: MAX_ANALYST_TOKENS,
    }
  );
  recorder.recordAi('RESEARCH_ANALYST', 'COMPLETED', research);

  if (!updateRunProgress(db, runId, 'BULL_AND_BEAR_DEBATE', 45)) return null;
  const bull = await executeCachedStructuredAI(
    { ...cacheBase, agentRole: 'BULL_ANALYST' },
    {
      systemPrompt: SYSTEM_PROMPTS.bullAnalyst,
      userPrompt: buildThesisPrompt('Bullish', company.code, baseDataBlock),
      schema: DebateAnalystOutputSchema,
      schemaDescription: DEBATE_SCHEMA_DESC,
      maxTokens: MAX_ANALYST_TOKENS,
    }
  );

  if (!updateRunProgress(db, runId, 'BEAR_ANALYST_DEBATE', 55)) return null;
  const bear = await executeCachedStructuredAI(
    { ...cacheBase, agentRole: 'BEAR_ANALYST' },
    {
      systemPrompt: SYSTEM_PROMPTS.bearAnalyst,
      userPrompt: buildThesisPrompt('Bearish', company.code, baseDataBlock),
      schema: DebateAnalystOutputSchema,
      schemaDescription: DEBATE_SCHEMA_DESC,
      maxTokens: MAX_ANALYST_TOKENS,
    }
  );

  recorder.recordAi('BULL_ANALYST', 'COMPLETED', bull);
  recorder.recordAi('BEAR_ANALYST', 'COMPLETED', bear);
  return { research: research.data, bull: bull.data, bear: bear.data };
}

/** Asks one analyst to replace rejected claims (bypassing the cache) and returns its new claims. */
async function reviseAnalystClaims(
  ctx: RunContext,
  side: 'Bull' | 'Bear',
  failed: VerifiedClaim[]
): Promise<CandidateClaim[]> {
  const isBull = side === 'Bull';
  const role: AgentRole = isBull ? 'BULL_ANALYST' : 'BEAR_ANALYST';
  const revised = await executeCachedStructuredAI(
    { ...ctx.cacheBase, agentRole: isBull ? 'BULL_ANALYST_REVISED' : 'BEAR_ANALYST_REVISED', bypassCache: true },
    {
      systemPrompt: isBull ? SYSTEM_PROMPTS.bullRevision : SYSTEM_PROMPTS.bearRevision,
      userPrompt: buildRevisionPrompt(side, ctx.company.code, formatRejectionFeedback(failed), ctx.baseDataBlock),
      schema: DebateAnalystOutputSchema,
      schemaDescription: DEBATE_SCHEMA_DESC,
      maxTokens: MAX_REVISION_TOKENS,
    }
  );
  ctx.recorder.recordAi(role, 'REVISED', revised);
  return tagClaims(role, revised.data.claims);
}

/** Stage 4: verify all claims, allow at most one bounded revision round, then persist the outcome. */
async function runVerificationStage(ctx: RunContext, outputs: AnalystOutputs): Promise<VerifiedClaim[] | null> {
  const { db, runId, recorder, company, docs, docsById } = ctx;
  if (!updateRunProgress(db, runId, 'VERIFICATION_GATE', 65)) return null;

  let candidates: CandidateClaim[] = [
    ...tagClaims('RESEARCH_ANALYST', outputs.research.claims),
    ...tagClaims('BULL_ANALYST', outputs.bull.claims),
    ...tagClaims('BEAR_ANALYST', outputs.bear.claims),
  ];
  let results = verifyCandidates(candidates, docsById);

  const failedBull = failedClaimsFor(results, 'BULL_ANALYST');
  const failedBear = failedClaimsFor(results, 'BEAR_ANALYST');
  const hasTrustedDocs = docs.some((d) => !d.is_quarantined && d.source_type !== 'SOCIAL_RUMOR');

  if (hasTrustedDocs && (failedBull.length > 0 || failedBear.length > 0)) {
    if (!updateRunProgress(db, runId, 'BOUNDED_REVISION', 72)) return null;

    for (const [side, role, failed] of [
      ['Bull', 'BULL_ANALYST', failedBull],
      ['Bear', 'BEAR_ANALYST', failedBear],
    ] as const) {
      if (failed.length === 0) continue;
      const revisedClaims = await reviseAnalystClaims(ctx, side, failed);
      candidates = [...candidates.filter((c) => c.agent_role !== role), ...revisedClaims];
    }
    results = verifyCandidates(candidates, docsById);
  }

  const verifiedCount = results.filter((r) => r.verdict.verified_match).length;
  recorder.recordDeterministic('VERIFICATION_AGENT', 'deterministic-verifier', 'passage-hash-v1', 12, {
    total_claims: results.length,
    verified_count: verifiedCount,
    rejected_count: results.length - verifiedCount,
    quarantined_docs_blocked: docs.filter((d) => d.is_quarantined).length,
  });
  persistClaims(db, runId, company.code, results, docsById);
  return results;
}

/** Stage 5: the judge synthesises a forecast and dual-audience reports from verified evidence only. */
async function runJudgeStage(
  ctx: RunContext,
  researchSummary: string,
  results: VerifiedClaim[]
): Promise<JudgeOutput | null> {
  if (!updateRunProgress(ctx.db, ctx.runId, 'JUDGE_SYNTHESIS', 82)) return null;

  const verifiedCount = results.filter((r) => r.verdict.verified_match).length;
  const judge = await executeCachedStructuredAI(
    { ...ctx.cacheBase, agentRole: 'JUDGE_AGENT' },
    {
      systemPrompt: SYSTEM_PROMPTS.judge,
      userPrompt: buildJudgePrompt({
        companyCode: ctx.company.code,
        researchSummary,
        verifiedCount,
        verifiedSummary: summarizeVerified(results),
        rejectedCount: results.length - verifiedCount,
        rejectedSummary: summarizeRejected(results),
        quarantinedSummary: ctx.quarantinedSummary,
      }),
      schema: JudgeOutputSchema,
      schemaDescription: JUDGE_SCHEMA_DESC,
      maxTokens: MAX_JUDGE_TOKENS,
    }
  );
  ctx.recorder.recordAi('JUDGE_AGENT', 'COMPLETED', judge);
  return judge.data;
}

function storeForecast(ctx: RunContext, judge: JudgeOutput, provider: string, model: string): string {
  const forecastId = newId('FCST');
  ctx.db
    .prepare(
      `INSERT INTO forecasts (
        id, research_run_id, company_code, dataset_version, horizon,
        event_definition, benchmark_definition, direction, probability,
        supporting_claims_json, counterarguments_json, assumptions_json, risks_json,
        provider, model, actual_outcome, brier_score, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
    )
    .run(
      forecastId,
      ctx.runId,
      ctx.company.code,
      ctx.company.dataset_version,
      judge.horizon,
      judge.event_definition,
      judge.benchmark_definition,
      judge.direction,
      Number(judge.probability.toFixed(4)),
      JSON.stringify(judge.supporting_claims),
      JSON.stringify(judge.counterarguments),
      JSON.stringify(judge.assumptions),
      JSON.stringify(judge.risks),
      provider,
      model,
      new Date().toISOString()
    );
  return forecastId;
}

function completeRun(ctx: RunContext, judge: JudgeOutput, results: VerifiedClaim[], startedAt: number): void {
  const { db, runId, recorder, company } = ctx;
  const forecastId = storeForecast(ctx, judge, recorder.lastProvider, recorder.lastModel);
  const verifiedCount = results.filter((r) => r.verdict.verified_match).length;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE research_runs
    SET status = 'COMPLETED',
        current_stage = 'COMPLETED',
        progress_pct = 100,
        provider_used = ?,
        model_used = ?,
        fallback_triggered = ?,
        total_tokens = ?,
        duration_ms = ?,
        executive_summary = ?,
        professional_report_json = ?,
        beginner_report_json = ?,
        completed_at = ?
    WHERE id = ?
  `).run(
    recorder.lastProvider,
    recorder.lastModel,
    recorder.fallbackTriggered ? 1 : 0,
    recorder.totalTokens,
    Date.now() - startedAt,
    judge.executive_summary,
    JSON.stringify(judge.professional_report),
    JSON.stringify(judge.beginner_report),
    now,
    runId
  );

  writeAuditLog(db, {
    id: newId('AUD'),
    category: 'RESEARCH',
    action: 'RESEARCH_RUN_COMPLETED',
    actor: 'orchestrator',
    entity_type: 'research_runs',
    entity_id: runId,
    details: {
      company_code: company.code,
      forecast_id: forecastId,
      probability: judge.probability,
      direction: judge.direction,
      verified_claims: verifiedCount,
      rejected_claims: results.length - verifiedCount,
      provider: recorder.lastProvider,
      model: recorder.lastModel,
      fallback_triggered: recorder.fallbackTriggered,
      total_tokens: recorder.totalTokens,
    },
  });
  persistEvaluationSnapshot(db);
}

/** Converts any workflow error into a message that is safe to show in the UI. */
function describeWorkflowFailure(err: unknown): string {
  if (err instanceof ClientError) return err.message;
  const detail = err instanceof Error ? err.message : '';
  if (/credentials configured|API_KEY is not configured/i.test(detail)) {
    return 'No AI provider is available. Set GROQ_API_KEY or GEMINI_API_KEY on the server and retry.';
  }
  if (/no GEMINI_API_KEY fallback/i.test(detail)) {
    return 'The Groq provider failed and no Gemini fallback is configured. Check provider health in Settings, then retry.';
  }
  return 'The AI providers could not complete this research run. Check provider health in Settings, then retry.';
}

function failRun(db: Database.Database, runId: string, err: unknown, startedAt: number): void {
  const internalDetail = (err instanceof Error ? err.message : String(err)).slice(0, 500);
  db.prepare(`
    UPDATE research_runs
    SET status = 'FAILED',
        current_stage = 'FAILED',
        error_message = ?,
        duration_ms = ?,
        completed_at = ?
    WHERE id = ?
  `).run(describeWorkflowFailure(err), Date.now() - startedAt, new Date().toISOString(), runId);

  writeAuditLog(db, {
    id: newId('AUD'),
    category: 'RESEARCH',
    action: 'RESEARCH_RUN_FAILED',
    actor: 'orchestrator',
    entity_type: 'research_runs',
    entity_id: runId,
    details: { error: internalDetail },
  });
}

/**
 * Runs the six-stage research pipeline for a queued run:
 * research analyst, bull/bear debate, verification with one bounded revision,
 * judge synthesis, deterministic risk audit, and forecast persistence.
 * Stops quietly if the run is cancelled between stages.
 */
export async function executeResearchWorkflow(db: Database.Database, runId: string): Promise<void> {
  const startedAt = Date.now();
  const runRow = db.prepare('SELECT * FROM research_runs WHERE id = ?').get(runId) as RunRow | undefined;
  if (!runRow || runRow.status !== 'QUEUED') return;

  const claimed = db
    .prepare(
      "UPDATE research_runs SET status = 'RUNNING', current_stage = 'RETRIEVING_EVIDENCE', progress_pct = 12 WHERE id = ? AND status = 'QUEUED'"
    )
    .run(runId);
  if (claimed.changes === 0) return;

  try {
    if (process.env.NODE_ENV !== 'test') {
      try {
        await syncTickerLive(db, runRow.company_code);
      } catch {
        // Non-fatal: continue with the latest cached live market snapshot if the upstream feed throttles
      }
    }

    const ctx = buildRunContext(db, runRow, new AgentRecorder(db, runId));

    const analysts = await runAnalystStages(ctx);
    if (!analysts) return;

    const results = await runVerificationStage(ctx, analysts);
    if (!results) return;

    const judge = await runJudgeStage(ctx, analysts.research.company_summary, results);
    if (!judge) return;

    if (!updateRunProgress(db, runId, 'RISK_MANAGER_CHECK', 94)) return;
    runPortfolioRiskAudit(db, runId, ctx.company, ctx.metrics, ctx.recorder);

    completeRun(ctx, judge, results, startedAt);
  } catch (err) {
    failRun(db, runId, err, startedAt);
  }
}
