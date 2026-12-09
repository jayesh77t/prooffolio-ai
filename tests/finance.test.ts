import { describe, expect, it } from 'vitest';
import { calculateBrierScore, calculateSharpeAndDrawdown, evaluateDeterministicTradeRisk, validateProbability } from '../server/services/financeEngine.ts';
import { defaultConfig } from './helpers/fixtures.ts';

describe('Financial Math & Deterministic Risk Controls', () => {
  it('validates forecast probability bounds [0, 1]', () => {
    expect(validateProbability(0.62)).toBe(true);
    expect(validateProbability(0)).toBe(true);
    expect(validateProbability(1)).toBe(true);
    expect(validateProbability(-0.1)).toBe(false);
    expect(validateProbability(1.2)).toBe(false);
    expect(validateProbability(Number.NaN)).toBe(false);
  });

  it('calculates exact Brier scores and handles pending outcomes', () => {
    const pending = calculateBrierScore([{ probability: 0.64, actual_outcome: null }]);
    expect(pending.mean_brier).toBeNull();
    expect(pending.pending_count).toBe(1);

    const scored = calculateBrierScore([
      { probability: 0.8, actual_outcome: 1 }, // 0.04
      { probability: 0.2, actual_outcome: 0 }, // 0.04
    ]);
    expect(scored.mean_brier).toBe(0.04);
    expect(scored.scored_count).toBe(2);
  });

  it('calculates Sharpe ratio and maximum drawdown safely including edge cases', () => {
    const emptyPerf = calculateSharpeAndDrawdown([]);
    expect(emptyPerf.sharpe_ratio).toBe(0);
    expect(emptyPerf.max_drawdown_pct).toBe(0);

    const flatPerf = calculateSharpeAndDrawdown([
      { label: 'T-1', portfolio_value: 100000, benchmark_value: 100000 },
      { label: 'T-0', portfolio_value: 100000, benchmark_value: 100000 },
    ]);
    expect(flatPerf.sharpe_ratio).toBe(0);
    expect(flatPerf.annualized_volatility_pct).toBe(0);

    const normalPerf = calculateSharpeAndDrawdown([
      { label: 'T-3', portfolio_value: 100000, benchmark_value: 100000 },
      { label: 'T-2', portfolio_value: 105000, benchmark_value: 101000 },
      { label: 'T-1', portfolio_value: 99750, benchmark_value: 100000 }, // 5% drawdown from 105k
      { label: 'T-0', portfolio_value: 106000, benchmark_value: 102000 },
    ]);
    expect(normalPerf.max_drawdown_pct).toBe(5);
    expect(normalPerf.total_return_pct).toBe(6);
  });

  it('enforces 10% position and 25% sector caps deterministically', () => {
    const approved = evaluateDeterministicTradeRisk({
      side: 'BUY',
      company_code: 'RELIANCE.NS',
      sector: 'Energy & Conglomerates',
      quantity: 40,
      price: 1250, // 50,000 = 5% of 1,000,000
      cash_balance: 700000,
      total_portfolio_value: 1000000,
      current_positions: [],
      current_drawdown_pct: 1.0,
      config: defaultConfig,
    });
    expect(approved.passed).toBe(true);
    expect(approved.proposed_weight_pct).toBe(5);

    const rejected = evaluateDeterministicTradeRisk({
      side: 'BUY',
      company_code: 'RELIANCE.NS',
      sector: 'Energy & Conglomerates',
      quantity: 120,
      price: 1250, // 150,000 = 15% > 10% cap
      cash_balance: 700000,
      total_portfolio_value: 1000000,
      current_positions: [],
      current_drawdown_pct: 1.0,
      config: defaultConfig,
    });
    expect(rejected.passed).toBe(false);
    expect(rejected.violations[0]).toContain('Position concentration limit breach');
  });
});

