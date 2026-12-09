import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { CompanyMetrics } from '../../src/shared/types.ts';
import { writeAuditLog } from '../db/database.ts';
import { ClientError } from '../errors.ts';
import { newId } from '../ids.ts';
import { evaluateDeterministicTradeRisk, runDeterministicStressTest, type TradeRiskEvaluation } from './financeEngine.ts';
import { loadFullPortfolio } from './portfolioService.ts';

export const TradeRequestSchema = z.object({
  company_code: z.string().min(1).max(20),
  side: z.enum(['BUY', 'SELL']),
  quantity: z.number().positive().max(1000000),
  rationale: z.string().min(3).max(500).optional(),
});

export const StressTestSchema = z.object({
  default_shock_pct: z.number().min(-90).max(90).default(-12),
  sector_shocks: z.record(z.string(), z.number().min(-90).max(90)).default({}),
});

export type TradeRequest = z.infer<typeof TradeRequestSchema>;
export type StressTestRequest = z.infer<typeof StressTestSchema>;
export type StressTestResult = ReturnType<typeof runDeterministicStressTest>;

export interface TradeOutcome {
  trade_id: string;
  status: 'ACCEPTED' | 'REJECTED';
  risk_check: TradeRiskEvaluation;
  portfolio: ReturnType<typeof loadFullPortfolio>;
}

interface CompanyRow {
  code: string;
  sector: string;
  metrics_json: string;
}

function applyAcceptedTrade(
  db: Database.Database,
  state: ReturnType<typeof loadFullPortfolio>,
  company: CompanyRow,
  request: TradeRequest,
  price: number,
  notional: number,
  now: string
): void {
  const existing = db
    .prepare('SELECT id, quantity, avg_cost FROM portfolio_positions WHERE portfolio_id = ? AND company_code = ?')
    .get(state.portfolio.id, company.code) as { id: string; quantity: number; avg_cost: number } | undefined;
  const isBuy = request.side === 'BUY';
  const newCash = Number((state.portfolio.cash_balance + (isBuy ? -notional : notional)).toFixed(2));
  db.prepare('UPDATE portfolios SET cash_balance = ?, updated_at = ? WHERE id = ?').run(newCash, now, state.portfolio.id);

  if (isBuy) {
    if (existing) {
      const totalQty = existing.quantity + request.quantity;
      const newAvg = (existing.quantity * existing.avg_cost + notional) / totalQty;
      db.prepare('UPDATE portfolio_positions SET quantity = ?, avg_cost = ?, updated_at = ? WHERE id = ?').run(
        totalQty,
        Number(newAvg.toFixed(2)),
        now,
        existing.id
      );
    } else {
      db.prepare(`
        INSERT INTO portfolio_positions (id, portfolio_id, company_code, sector, quantity, avg_cost, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(`POS-${company.code}`, state.portfolio.id, company.code, company.sector, request.quantity, price, now);
    }
    return;
  }

  if (!existing) return;
  const remaining = existing.quantity - request.quantity;
  if (remaining <= 0.0001) {
    db.prepare('DELETE FROM portfolio_positions WHERE id = ?').run(existing.id);
  } else {
    db.prepare('UPDATE portfolio_positions SET quantity = ?, updated_at = ? WHERE id = ?').run(remaining, now, existing.id);
  }
}

/**
 * Runs a paper order through the deterministic risk rules. The order, its risk
 * check and (when accepted) the position and cash changes are written atomically.
 * LLM output never reaches this path.
 */
export function submitPaperTrade(db: Database.Database, request: TradeRequest): TradeOutcome {
  const companyCode = request.company_code.toUpperCase();
  const company = db.prepare('SELECT code, sector, metrics_json FROM companies WHERE code = ?').get(companyCode) as
    | CompanyRow
    | undefined;
  if (!company) {
    throw new ClientError(`Company ${companyCode} not found`, 404);
  }

  const metrics = JSON.parse(company.metrics_json) as CompanyMetrics;
  const price = Math.max(metrics.current_price_scaled, 1);
  const state = loadFullPortfolio(db);

  const riskEval = evaluateDeterministicTradeRisk({
    side: request.side,
    company_code: company.code,
    sector: company.sector,
    quantity: request.quantity,
    price,
    cash_balance: state.portfolio.cash_balance,
    total_portfolio_value: state.metrics.total_value,
    current_positions: state.positions,
    current_drawdown_pct: state.metrics.current_drawdown_pct,
    config: state.portfolio.config,
  });

  const now = new Date().toISOString();
  const notional = Number((request.quantity * price).toFixed(2));
  const tradeId = newId('TRD');
  const rationale =
    request.rationale?.trim() || `Simulated ${request.side} order for ${request.quantity} units of ${company.code}`;

  db.transaction(() => {
    db.prepare(`
      INSERT INTO risk_checks (
        id, portfolio_id, research_run_id, company_code, check_type, passed,
        proposed_weight_pct, resulting_sector_pct, projected_drawdown_pct,
        violations_json, summary, created_at
      ) VALUES (?, ?, NULL, ?, 'ORDER_PRECHECK', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newId('RCK'),
      state.portfolio.id,
      company.code,
      riskEval.passed ? 1 : 0,
      riskEval.proposed_weight_pct,
      riskEval.resulting_sector_pct,
      state.metrics.current_drawdown_pct,
      JSON.stringify(riskEval.violations),
      riskEval.summary,
      now
    );

    db.prepare(`
      INSERT INTO paper_trades (
        id, portfolio_id, company_code, side, quantity, price, notional_value,
        status, rejection_reason, rationale, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      tradeId,
      state.portfolio.id,
      company.code,
      request.side,
      request.quantity,
      price,
      notional,
      riskEval.passed ? 'ACCEPTED' : 'REJECTED',
      riskEval.passed ? null : riskEval.violations.join(' '),
      rationale,
      now
    );

    if (riskEval.passed) {
      applyAcceptedTrade(db, state, company, request, price, notional, now);
    }

    writeAuditLog(db, {
      id: newId('AUD'),
      category: 'PORTFOLIO',
      action: riskEval.passed ? 'PAPER_TRADE_ACCEPTED' : 'PAPER_TRADE_REJECTED',
      actor: 'risk_manager',
      entity_type: 'paper_trades',
      entity_id: tradeId,
      details: {
        company_code: company.code,
        side: request.side,
        quantity: request.quantity,
        notional,
        violations: riskEval.violations,
      },
    });
  })();

  return {
    trade_id: tradeId,
    status: riskEval.passed ? 'ACCEPTED' : 'REJECTED',
    risk_check: riskEval,
    portfolio: loadFullPortfolio(db),
  };
}

/** Applies a stress scenario to the current portfolio and records it as a risk check. */
export function runAndRecordStressTest(db: Database.Database, request: StressTestRequest): StressTestResult {
  const state = loadFullPortfolio(db);
  const stress = runDeterministicStressTest(
    state.positions,
    state.portfolio.cash_balance,
    request.sector_shocks,
    request.default_shock_pct,
    state.portfolio.config
  );

  db.prepare(`
    INSERT INTO risk_checks (
      id, portfolio_id, research_run_id, company_code, check_type, passed,
      proposed_weight_pct, resulting_sector_pct, projected_drawdown_pct,
      violations_json, summary, created_at
    ) VALUES (?, ?, NULL, 'PORTFOLIO', 'STRESS_TEST', ?, NULL, NULL, ?, ?, ?, ?)
  `).run(
    newId('RCK'),
    state.portfolio.id,
    stress.breaches_drawdown_limit ? 0 : 1,
    Math.abs(Math.min(0, stress.portfolio_impact_pct)),
    JSON.stringify(
      stress.breaches_drawdown_limit
        ? [
            `Projected stress drawdown ${Math.abs(stress.portfolio_impact_pct)}% breaches ${state.portfolio.config.max_drawdown_pct}% cap.`,
          ]
        : []
    ),
    `Stress test (${request.default_shock_pct}% default shock): projected portfolio impact ${stress.portfolio_impact_pct}%.`,
    new Date().toISOString()
  );

  return stress;
}
