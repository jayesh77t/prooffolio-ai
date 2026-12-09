import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { ClientError } from '../errors.ts';
import { newId } from '../ids.ts';
import { writeAuditLog } from '../db/database.ts';
import { runDeterministicStressTest } from './financeEngine.ts';
import { loadFullPortfolio } from './portfolioService.ts';
import { scanUntrustedContent } from './ingestionEngine.ts';
import { executeResearchWorkflow, startResearchRun } from './researchOrchestrator.ts';

export const InjectEventSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(4000),
  category: z.enum(['MACRO_RATE', 'EARNINGS', 'FRAUD_ALLEGATION', 'POISONED_DOC', 'SUPPLY_CHAIN', 'CUSTOM']),
  scope: z.string().min(1).max(40),
  source_classification: z
    .enum([
      'FILING',
      'EARNINGS_TRANSCRIPT',
      'PRICE_SERIES',
      'MACRO_BULLETIN',
      'NEWS_FEED',
      'SOCIAL_RUMOR',
      'SIMULATION_INPUT',
    ])
    .default('SIMULATION_INPUT'),
  event_timestamp: z.string().min(1).max(50).default('T-0 (Live Shock)'),
  supporting_document_text: z.string().max(10000).optional(),
});

export type InjectEventInput = z.infer<typeof InjectEventSchema>;

export interface InjectEventResult {
  event_id: string;
  document_id: string;
  quarantined: boolean;
  threat_flags: string[];
  is_simulation: true;
}

const DEFAULT_SHOCK_COMPANY = 'RELIANCE.NS';
const RATE_SHOCK_PCT = -6.5;
const RATE_SECTOR_SHOCKS: Record<string, number> = {
  'Financial Services': -8.5,
  'Energy & Conglomerates': -5.0,
  Technology: -3.5,
};

/** Returns an existing dataset file id, or creates the anchor file used by live market events. */
function ensureAnchorDatasetFile(db: Database.Database, now: string): string {
  const existing = db.prepare('SELECT id FROM dataset_files ORDER BY created_at ASC LIMIT 1').get() as
    | { id: string }
    | undefined;
  if (existing) return existing.id;

  const fileId = 'FILE-LIVE-FEED';
  db.prepare(`
    INSERT OR IGNORE INTO dataset_files (
      id, filename, extension, size_bytes, sha256_hash, dataset_version,
      discovered_schema_json, records_processed, documents_indexed, duplicates_skipped,
      warnings_json, errors_json, status, is_demo, created_at
    ) VALUES (?, 'live_market_stream.json', '.json', 0, 'live-stream-anchor', 'live-market-feed', '{}', 0, 0, 0, '[]', '[]', 'PROCESSED', 0, ?)
  `).run(fileId, now);
  return fileId;
}

/**
 * Persists a simulated market shock. The payload is scanned deterministically
 * and quarantined (never forwarded to an AI prompt) when it looks like prompt
 * injection or an unverified fraud allegation.
 */
export function injectShockEvent(db: Database.Database, input: InjectEventInput): InjectEventResult {
  const eventId = newId('EVT');
  const docId = newId('DOC-SIM', 6);
  const now = new Date().toISOString();
  const targetScope = input.scope.toUpperCase();
  const companyCode = targetScope === 'MARKET_WIDE' ? null : targetScope;

  const combinedText = [input.title, input.description, input.supporting_document_text || '']
    .filter(Boolean)
    .join('\n\n');
  const threatScan = scanUntrustedContent(combinedText);

  const isPoisoned =
    input.category === 'POISONED_DOC' || threatScan.threats.some((t) => t.category === 'PROMPT_INJECTION');
  const isFakeFraud = input.category === 'FRAUD_ALLEGATION' && input.source_classification !== 'FILING';
  const shouldQuarantine = isPoisoned || isFakeFraud || threatScan.is_suspicious;

  const threatFlags = Array.from(
    new Set<string>([
      ...threatScan.threats.map((t) => t.category),
      ...(isPoisoned ? ['PROMPT_INJECTION'] : []),
      ...(isFakeFraud ? ['FABRICATED_FRAUD_CLAIM', 'UNVERIFIED_RUMOR'] : []),
    ])
  );

  const fileId = ensureAnchorDatasetFile(db, now);

  const persist = db.transaction(() => {
    db.prepare(`
      INSERT INTO market_events (
        id, title, description, category, scope, source_classification,
        event_timestamp, supporting_document_text, is_simulation, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      eventId,
      input.title,
      input.description,
      input.category,
      targetScope,
      input.source_classification,
      input.event_timestamp,
      input.supporting_document_text || null,
      now
    );

    db.prepare(`
      INSERT INTO documents (
        id, dataset_file_id, company_code, title, source_type, shifted_timestamp,
        page_or_record_ref, doc_hash, dataset_version, is_simulation, is_quarantined,
        threat_flags_json, content, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'simulation-live', 1, ?, ?, ?, ?)
    `).run(
      docId,
      fileId,
      companyCode,
      `[SIMULATION INPUT] ${input.title}`,
      input.source_classification,
      input.event_timestamp,
      `Live Shock Event ${eventId}`,
      crypto.createHash('sha256').update(combinedText, 'utf8').digest('hex'),
      shouldQuarantine ? 1 : 0,
      JSON.stringify(threatFlags),
      combinedText,
      now
    );

    if (shouldQuarantine) {
      const threatCategory = isPoisoned
        ? 'PROMPT_INJECTION'
        : isFakeFraud
        ? 'FABRICATED_FRAUD_CLAIM'
        : threatScan.threats[0]?.category || 'UNVERIFIED_RUMOR';
      const detectionReason = isPoisoned
        ? 'Embedded prompt-injection directive neutralized by untrusted document gate.'
        : isFakeFraud
        ? 'Unverified fraud allegation lacks corroborating exchange or regulatory filings.'
        : threatScan.threats.map((t) => t.reason).join(' ');

      db.prepare(`
        INSERT INTO manipulation_alerts (
          id, document_id, market_event_id, company_code, source, threat_category,
          original_content, detection_reason, verification_status, confidence_assessment,
          research_impact, recommended_handling, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        newId('ALERT'),
        docId,
        eventId,
        companyCode,
        `Live Simulation Event (${eventId})`,
        threatCategory,
        combinedText.slice(0, 800),
        detectionReason,
        isPoisoned ? 'SUSPICIOUS_INSTRUCTION' : 'UNVERIFIED',
        'Flagged deterministically on Market Shock ingestion',
        'Quarantined; blocked from corrupting Judge probability or portfolio risk rules.',
        'Preserve raw evidence in Audit Logs and require primary filing corroboration.',
        now
      );
    }

    writeAuditLog(db, {
      id: newId('AUD'),
      category: 'MARKET_SHOCK',
      action: 'SIMULATION_EVENT_INJECTED',
      actor: 'judge_simulator',
      entity_type: 'market_events',
      entity_id: eventId,
      details: {
        category: input.category,
        scope: targetScope,
        quarantined: shouldQuarantine,
        threat_flags: threatFlags,
      },
    });
  });
  persist();

  return {
    event_id: eventId,
    document_id: docId,
    quarantined: shouldQuarantine,
    threat_flags: threatFlags,
    is_simulation: true,
  };
}

interface RunSummaryRow {
  id: string;
  status?: string;
  executive_summary: string;
  probability: number | null;
  direction: string | null;
  error_message?: string | null;
}

const RUN_WITH_FORECAST_SQL = `SELECT r.*, f.probability, f.direction, f.horizon
  FROM research_runs r
  LEFT JOIN forecasts f ON f.research_run_id = r.id`;

/**
 * Re-runs the research workflow after a shock event and stores a before/after
 * comparison (forecast delta, accepted vs rejected claims, alerts, stress test).
 */
export async function reanalyzeShockEvent(
  db: Database.Database,
  eventId: string,
  companyOverride?: unknown
): Promise<Record<string, unknown>> {
  const eventRow = db.prepare('SELECT * FROM market_events WHERE id = ?').get(eventId) as
    | { id: string; title: string; category: string; scope: string; description: string }
    | undefined;
  if (!eventRow) {
    throw new ClientError('Market event not found', 404);
  }

  const override = typeof companyOverride === 'string' ? companyOverride.trim().toUpperCase() : '';
  const targetCompany =
    override || (eventRow.scope === 'MARKET_WIDE' ? DEFAULT_SHOCK_COMPANY : eventRow.scope.toUpperCase());

  const prevRun = db
    .prepare(`${RUN_WITH_FORECAST_SQL} WHERE r.company_code = ? AND r.status = 'COMPLETED' ORDER BY r.created_at DESC LIMIT 1`)
    .get(targetCompany) as RunSummaryRow | undefined;

  const newRunId = startResearchRun(db, targetCompany, eventRow.id);
  await executeResearchWorkflow(db, newRunId);

  const newRun = db.prepare(`${RUN_WITH_FORECAST_SQL} WHERE r.id = ?`).get(newRunId) as RunSummaryRow | undefined;

  const acceptedClaims = db
    .prepare(
      `SELECT claim_text, verification_status FROM claims WHERE research_run_id = ? AND verification_status IN ('VERIFIED', 'PARTIALLY_SUPPORTED')`
    )
    .all(newRunId);
  const rejectedClaims = db
    .prepare(
      `SELECT claim_text, verification_status, verification_notes FROM claims WHERE research_run_id = ? AND verification_status NOT IN ('VERIFIED', 'PARTIALLY_SUPPORTED')`
    )
    .all(newRunId);
  const alerts = db
    .prepare(
      'SELECT threat_category, detection_reason, verification_status FROM manipulation_alerts WHERE market_event_id = ?'
    )
    .all(eventRow.id);

  const isRateShock = eventRow.category === 'MACRO_RATE';
  const state = loadFullPortfolio(db);
  const stressImpact = runDeterministicStressTest(
    state.positions,
    state.portfolio.cash_balance,
    isRateShock ? RATE_SECTOR_SHOCKS : {},
    isRateShock ? RATE_SHOCK_PCT : 0,
    state.portfolio.config
  );

  const comparison = {
    company_code: targetCompany,
    event_category: eventRow.category,
    previous_run_id: prevRun?.id ?? null,
    previous_probability: prevRun?.probability ?? null,
    previous_direction: prevRun?.direction ?? null,
    previous_summary: prevRun?.executive_summary ?? 'No prior completed run available.',
    updated_run_id: newRunId,
    updated_status: newRun?.status ?? 'FAILED',
    updated_probability: newRun?.probability ?? null,
    updated_direction: newRun?.direction ?? null,
    updated_summary: newRun?.executive_summary ?? newRun?.error_message ?? 'Reanalysis failed.',
    probability_delta:
      prevRun?.probability != null && newRun?.probability != null
        ? Number((newRun.probability - prevRun.probability).toFixed(4))
        : null,
    accepted_evidence: acceptedClaims,
    rejected_evidence: rejectedClaims,
    security_alerts: alerts,
    portfolio_stress: stressImpact,
  };

  db.prepare(
    'UPDATE market_events SET previous_run_id = ?, updated_run_id = ?, comparison_summary_json = ? WHERE id = ?'
  ).run(prevRun?.id ?? null, newRunId, JSON.stringify(comparison), eventRow.id);

  writeAuditLog(db, {
    id: newId('AUD'),
    category: 'MARKET_SHOCK',
    action: 'MARKET_SHOCK_REANALYZED',
    actor: 'orchestrator',
    entity_type: 'market_events',
    entity_id: eventRow.id,
    details: {
      company_code: targetCompany,
      previous_prob: prevRun?.probability ?? null,
      updated_prob: newRun?.probability ?? null,
      alerts_triggered: alerts.length,
    },
  });

  return comparison;
}
