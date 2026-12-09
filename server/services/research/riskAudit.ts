import type Database from 'better-sqlite3';
import type { CompanyMetrics } from '../../../src/shared/types.ts';
import { newId } from '../../ids.ts';
import { evaluateDeterministicTradeRisk } from '../financeEngine.ts';
import { loadFullPortfolio } from '../portfolioService.ts';
import type { AgentRecorder } from './agentRecorder.ts';

/** Fraction of portfolio value used for the hypothetical position in the audit. */
const AUDIT_ALLOCATION_FRACTION = 0.05;

/**
 * Evaluates a hypothetical 5% BUY of the researched company against the
 * deterministic risk rules and stores the outcome. Does nothing when no
 * paper portfolio exists.
 */
export function runPortfolioRiskAudit(
  db: Database.Database,
  runId: string,
  company: { code: string; sector: string },
  metrics: CompanyMetrics,
  recorder: AgentRecorder
): void {
  const hasPortfolio = db.prepare('SELECT 1 FROM portfolios LIMIT 1').get();
  if (!hasPortfolio) return;

  const state = loadFullPortfolio(db);
  const price = metrics.current_price_scaled;
  const quantity = Math.max(1, Math.floor((state.metrics.total_value * AUDIT_ALLOCATION_FRACTION) / Math.max(price, 1)));

  const riskEval = evaluateDeterministicTradeRisk({
    side: 'BUY',
    company_code: company.code,
    sector: company.sector,
    quantity,
    price,
    cash_balance: state.portfolio.cash_balance,
    total_portfolio_value: state.metrics.total_value,
    current_positions: state.positions,
    current_drawdown_pct: state.metrics.current_drawdown_pct,
    config: state.portfolio.config,
  });

  db.prepare(`
    INSERT INTO risk_checks (
      id, portfolio_id, research_run_id, company_code, check_type, passed,
      proposed_weight_pct, resulting_sector_pct, projected_drawdown_pct,
      violations_json, summary, created_at
    ) VALUES (?, ?, ?, ?, 'PORTFOLIO_AUDIT', ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newId('RCK'),
    state.portfolio.id,
    runId,
    company.code,
    riskEval.passed ? 1 : 0,
    riskEval.proposed_weight_pct,
    riskEval.resulting_sector_pct,
    state.metrics.current_drawdown_pct,
    JSON.stringify(riskEval.violations),
    riskEval.summary,
    new Date().toISOString()
  );

  recorder.recordDeterministic('RISK_MANAGER', 'deterministic-risk-engine', 'numpy-ts-constraints-v1', 4, riskEval);
}
