import type Database from 'better-sqlite3';
import type { CompanyMetrics, PortfolioConfig } from '../../src/shared/types.ts';
import { computePortfolioSnapshot } from './financeEngine.ts';

export function loadFullPortfolio(db: Database.Database) {
  const portfolioRow = db.prepare('SELECT * FROM portfolios LIMIT 1').get() as
    | {
        id: string;
        name: string;
        initial_capital: number;
        cash_balance: number;
        config_json: string;
        equity_history_json: string;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!portfolioRow) {
    throw new Error('Paper portfolio not initialized');
  }

  const config = JSON.parse(portfolioRow.config_json) as PortfolioConfig;
  const equityHistory = JSON.parse(portfolioRow.equity_history_json);
  const posRows = db
    .prepare('SELECT * FROM portfolio_positions WHERE portfolio_id = ? ORDER BY company_code ASC')
    .all(portfolioRow.id) as Array<{
    id: string;
    portfolio_id: string;
    company_code: string;
    sector: string;
    quantity: number;
    avg_cost: number;
    updated_at: string;
  }>;

  const companyRows = db.prepare('SELECT code, metrics_json FROM companies').all() as Array<{
    code: string;
    metrics_json: string;
  }>;
  const priceMap = new Map(
    companyRows.map((c) => [c.code, (JSON.parse(c.metrics_json) as CompanyMetrics).current_price_scaled])
  );

  const snapshot = computePortfolioSnapshot(
    posRows.map((p) => ({
      ...p,
      current_price: priceMap.get(p.company_code) ?? p.avg_cost,
    })),
    portfolioRow.cash_balance,
    portfolioRow.initial_capital,
    equityHistory,
    config
  );

  const trades = db
    .prepare('SELECT * FROM paper_trades WHERE portfolio_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(portfolioRow.id);

  return {
    portfolio: {
      id: portfolioRow.id,
      name: portfolioRow.name,
      initial_capital: portfolioRow.initial_capital,
      cash_balance: portfolioRow.cash_balance,
      config,
      updated_at: portfolioRow.updated_at,
    },
    positions: snapshot.enrichedPositions,
    metrics: snapshot.metrics,
    trades,
  };
}

