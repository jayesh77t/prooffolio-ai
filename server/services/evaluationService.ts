import type Database from 'better-sqlite3';
import { calculateBrierScore } from './financeEngine.ts';
import { loadFullPortfolio } from './portfolioService.ts';
import { newId } from '../ids.ts';

export function computeEvaluationOverview(
  db: Database.Database,
  preloadedPortfolio?: ReturnType<typeof loadFullPortfolio>
) {
  const forecasts = db.prepare('SELECT probability, actual_outcome, direction FROM forecasts').all() as Array<{
    probability: number;
    actual_outcome: number | null;
    direction: string;
  }>;
  const brier = calculateBrierScore(forecasts);

  const claims = db.prepare('SELECT verification_status FROM claims').all() as Array<{
    verification_status: string;
  }>;
  const verifiedClaims = claims.filter(
    (c) => c.verification_status === 'VERIFIED' || c.verification_status === 'PARTIALLY_SUPPORTED'
  ).length;

  const alerts = db.prepare('SELECT threat_category, verification_status FROM manipulation_alerts').all() as Array<{
    threat_category: string;
    verification_status: string;
  }>;

  const portfolio = preloadedPortfolio ?? loadFullPortfolio(db);

  const overview = {
    forecast_calibration: {
      status: brier.scored_count > 0 ? 'SCORED' : 'PENDING EVALUATION',
      mean_brier_score: brier.mean_brier,
      scored_count: brier.scored_count,
      pending_count: brier.pending_count,
      total_forecasts: forecasts.length,
    },
    citation_faithfulness: {
      total_claims: claims.length,
      verified_claims: verifiedClaims,
      rejected_claims: claims.length - verifiedClaims,
      faithfulness_pct: claims.length > 0 ? Number(((verifiedClaims / claims.length) * 100).toFixed(1)) : 0,
    },
    manipulation_defense: {
      total_alerts: alerts.length,
      prompt_injections_blocked: alerts.filter((a) => a.threat_category === 'PROMPT_INJECTION').length,
      rumors_quarantined: alerts.filter((a) => a.threat_category !== 'PROMPT_INJECTION').length,
    },
    portfolio_performance: {
      sharpe_ratio: portfolio.metrics.sharpe_ratio,
      max_drawdown_pct: portfolio.metrics.max_drawdown_pct,
      total_return_pct: portfolio.metrics.total_return_pct,
      annualized_volatility_pct: portfolio.metrics.annualized_volatility_pct,
    },
  };

  return overview;
}

export function persistEvaluationSnapshot(
  db: Database.Database,
  preloadedOverview?: ReturnType<typeof computeEvaluationOverview>
): ReturnType<typeof computeEvaluationOverview> {
  const overview = preloadedOverview ?? computeEvaluationOverview(db);
  const now = new Date().toISOString();
  const insertEval = db.prepare(`
    INSERT INTO evaluation_results (id, metric_name, score, status, sample_size, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    insertEval.run(
      newId('EVAL'),
      'FORECAST_BRIER',
      overview.forecast_calibration.mean_brier_score,
      overview.forecast_calibration.status,
      overview.forecast_calibration.total_forecasts,
      JSON.stringify(overview.forecast_calibration),
      now
    );
    insertEval.run(
      newId('EVAL'),
      'CITATION_FAITHFULNESS',
      overview.citation_faithfulness.faithfulness_pct,
      overview.citation_faithfulness.total_claims > 0 ? 'SCORED' : 'PENDING EVALUATION',
      overview.citation_faithfulness.total_claims,
      JSON.stringify(overview.citation_faithfulness),
      now
    );
    insertEval.run(
      newId('EVAL'),
      'MANIPULATION_DEFENSE',
      overview.manipulation_defense.total_alerts,
      'ACTIVE',
      overview.manipulation_defense.total_alerts,
      JSON.stringify(overview.manipulation_defense),
      now
    );
    insertEval.run(
      newId('EVAL'),
      'PORTFOLIO_SHARPE',
      overview.portfolio_performance.sharpe_ratio,
      'MEASURED',
      1,
      JSON.stringify(overview.portfolio_performance),
      now
    );
  });

  tx();
  return overview;
}
