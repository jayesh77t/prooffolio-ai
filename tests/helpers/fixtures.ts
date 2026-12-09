import type { CompanyRecord, ForecastRecord, PortfolioConfig, PortfolioMetrics } from '../../src/shared/types.ts';

export const defaultConfig: PortfolioConfig = {
  max_position_pct: 10,
  max_sector_pct: 25,
  max_drawdown_pct: 10,
  min_cash_reserve_pct: 15,
  max_positions: 12,
};

export const sampleCompany: CompanyRecord = {
  id: 'COMP-RELIANCE.NS',
  code: 'RELIANCE.NS',
  name: 'Reliance Industries Limited',
  sector: 'Energy & Conglomerates',
  market_cap_bucket: 'Large Cap',
  dataset_version: 'live-market-feed',
  cutoff_label: 'Live Sync 10:00 UTC',
  last_synced_at: '2026-12-09T10:00:00Z',
  is_demo: false,
  metrics: {
    revenue_growth_yoy_pct: 11.2,
    ebitda_margin_pct: 18.4,
    debt_to_equity: 0.38,
    roe_pct: 9.8,
    pe_ratio_scaled: 26.4,
    free_cash_flow_cr: 42000,
    current_price_scaled: 1295,
    price_change_20d_pct: -2.1,
    avg_daily_volume: 6500000,
  },
  price_series: [],
  created_at: '2026-12-09T10:00:00Z',
};

export const sampleForecast: ForecastRecord = {
  id: 'FCST-TEST-1',
  research_run_id: 'RES-TEST-1',
  company_code: 'RELIANCE.NS',
  dataset_version: 'live-market-feed',
  horizon: '4 weeks',
  event_definition: 'Outperform NIFTY 50',
  benchmark_definition: 'NIFTY 50 (^NSEI)',
  direction: 'OUTPERFORM',
  probability: 0.62,
  supporting_claims: ['Revenue +11.2%'],
  counterarguments: ['Multiple 26.4x'],
  assumptions: ['Macro stable'],
  risks: ['Commodity swings'],
  provider: 'groq',
  model: 'llama-3.3-70b-versatile',
  actual_outcome: null,
  brier_score: null,
  created_at: '2026-12-09T10:00:00Z',
};

export const emptyPortfolioMetrics: PortfolioMetrics = {
  total_value: 1000000,
  cash_balance: 1000000,
  invested_value: 0,
  total_return_pct: 0,
  annualized_volatility_pct: 0,
  sharpe_ratio: 0,
  max_drawdown_pct: 0,
  current_drawdown_pct: 0,
  cash_reserve_pct: 100,
  positions_count: 0,
  sector_exposures: [],
  equity_curve: [],
};

export const providerProbe = {
  groq: { configured: true, ok: true, model: 'llama', latency_ms: 10, error: null },
  gemini: { configured: true, ok: true, model: 'gemini', latency_ms: 10, error: null },
};
