import type {
  PortfolioConfig,
  PortfolioMetrics,
  PortfolioPosition,
} from '../../src/shared/types.ts';

export function validateProbability(p: number): boolean {
  return Number.isFinite(p) && p >= 0 && p <= 1;
}

export function calculateBrierScore(
  predictions: Array<{ probability: number; actual_outcome: number | null }>
): { mean_brier: number | null; scored_count: number; pending_count: number } {
  const scored = predictions.filter(
    (p): p is { probability: number; actual_outcome: number } =>
      p.actual_outcome !== null &&
      (p.actual_outcome === 0 || p.actual_outcome === 1) &&
      validateProbability(p.probability)
  );
  const pendingCount = predictions.length - scored.length;
  if (scored.length === 0) {
    return { mean_brier: null, scored_count: 0, pending_count: pendingCount };
  }
  const sum = scored.reduce((acc, item) => {
    const diff = item.probability - item.actual_outcome;
    return acc + diff * diff;
  }, 0);
  return {
    mean_brier: Number((sum / scored.length).toFixed(4)),
    scored_count: scored.length,
    pending_count: pendingCount,
  };
}

export function calculateSharpeAndDrawdown(
  equityCurve: Array<{ label: string; portfolio_value: number; benchmark_value: number }>,
  riskFreeRateAnnual = 0.065
): {
  total_return_pct: number;
  annualized_volatility_pct: number;
  sharpe_ratio: number;
  max_drawdown_pct: number;
  current_drawdown_pct: number;
} {
  if (!equityCurve || equityCurve.length < 2) {
    return {
      total_return_pct: 0,
      annualized_volatility_pct: 0,
      sharpe_ratio: 0,
      max_drawdown_pct: 0,
      current_drawdown_pct: 0,
    };
  }

  const values = equityCurve.map((pt) => pt.portfolio_value).filter((v) => Number.isFinite(v) && v > 0);
  if (values.length < 2) {
    return {
      total_return_pct: 0,
      annualized_volatility_pct: 0,
      sharpe_ratio: 0,
      max_drawdown_pct: 0,
      current_drawdown_pct: 0,
    };
  }

  const dailyReturns: number[] = [];
  for (let i = 1; i < values.length; i++) {
    dailyReturns.push((values[i] - values[i - 1]) / values[i - 1]);
  }

  const totalReturnPct = ((values[values.length - 1] - values[0]) / values[0]) * 100;
  const meanDaily = dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length;
  const variance =
    dailyReturns.length > 1
      ? dailyReturns.reduce((acc, r) => acc + Math.pow(r - meanDaily, 2), 0) / (dailyReturns.length - 1)
      : 0;
  const stdDaily = Math.sqrt(variance);
  const annualizedVol = stdDaily * Math.sqrt(252);
  const annualizedReturn = meanDaily * 252;

  const sharpe =
    annualizedVol > 1e-8 ? (annualizedReturn - riskFreeRateAnnual) / annualizedVol : 0;

  let peak = values[0];
  let maxDd = 0;
  for (const val of values) {
    if (val > peak) peak = val;
    const dd = peak > 0 ? ((peak - val) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }
  const latestPeak = Math.max(...values);
  const currentDd =
    latestPeak > 0 ? ((latestPeak - values[values.length - 1]) / latestPeak) * 100 : 0;

  return {
    total_return_pct: Number(totalReturnPct.toFixed(2)),
    annualized_volatility_pct: Number((annualizedVol * 100).toFixed(2)),
    sharpe_ratio: Number(sharpe.toFixed(2)),
    max_drawdown_pct: Number(maxDd.toFixed(2)),
    current_drawdown_pct: Number(currentDd.toFixed(2)),
  };
}

export interface TradeRiskInput {
  side: 'BUY' | 'SELL';
  company_code: string;
  sector: string;
  quantity: number;
  price: number;
  cash_balance: number;
  total_portfolio_value: number;
  current_positions: Array<{
    company_code: string;
    sector: string;
    market_value: number;
  }>;
  current_drawdown_pct: number;
  config: PortfolioConfig;
}

export interface TradeRiskEvaluation {
  passed: boolean;
  proposed_weight_pct: number;
  resulting_sector_pct: number;
  projected_cash_pct: number;
  violations: string[];
  summary: string;
}

export function evaluateDeterministicTradeRisk(input: TradeRiskInput): TradeRiskEvaluation {
  const violations: string[] = [];
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    violations.push('Order quantity must be a positive number.');
  }
  if (!Number.isFinite(input.price) || input.price <= 0) {
    violations.push('Execution price must be positive.');
  }

  const notional = input.quantity * input.price;
  const totalValue = Math.max(input.total_portfolio_value, 1);

  const existingPos = input.current_positions.find((p) => p.company_code === input.company_code);
  const existingValue = existingPos?.market_value ?? 0;

  if (input.side === 'SELL') {
    if (!existingPos || notional > existingValue + 0.01) {
      violations.push(
        `Insufficient holdings in ${input.company_code} to sell ${input.quantity} units.`
      );
    }
    const postValue = Math.max(0, existingValue - notional);
    const weightPct = Number(((postValue / totalValue) * 100).toFixed(2));
    const sectorValue = input.current_positions
      .filter((p) => p.sector === input.sector)
      .reduce((acc, p) => acc + p.market_value, 0);
    const postSectorPct = Number((((Math.max(0, sectorValue - notional)) / totalValue) * 100).toFixed(2));
    const postCashPct = Number((((input.cash_balance + notional) / totalValue) * 100).toFixed(2));

    return {
      passed: violations.length === 0,
      proposed_weight_pct: weightPct,
      resulting_sector_pct: postSectorPct,
      projected_cash_pct: postCashPct,
      violations,
      summary:
        violations.length === 0
          ? `SELL order passes deterministic liquidity and position checks (${weightPct}% post-trade weight).`
          : `SELL order rejected: ${violations.join(' ')}`,
    };
  }

  // BUY order checks
  if (notional > input.cash_balance) {
    violations.push(
      `Insufficient virtual cash balance (required ₹${notional.toFixed(2)}, available ₹${input.cash_balance.toFixed(2)}).`
    );
  }

  const postCashPct = ((input.cash_balance - notional) / totalValue) * 100;
  if (postCashPct < input.config.min_cash_reserve_pct) {
    violations.push(
      `Minimum cash reserve breach: post-trade cash ${postCashPct.toFixed(2)}% falls below ${input.config.min_cash_reserve_pct}% floor.`
    );
  }

  const postCompanyValue = existingValue + notional;
  const proposedWeightPct = (postCompanyValue / totalValue) * 100;
  if (proposedWeightPct > input.config.max_position_pct) {
    violations.push(
      `Position concentration limit breach: ${input.company_code} weight ${proposedWeightPct.toFixed(2)}% exceeds ${input.config.max_position_pct}% cap.`
    );
  }

  const currentSectorValue = input.current_positions
    .filter((p) => p.sector === input.sector)
    .reduce((acc, p) => acc + p.market_value, 0);
  const postSectorPct = ((currentSectorValue + notional) / totalValue) * 100;
  if (postSectorPct > input.config.max_sector_pct) {
    violations.push(
      `Sector exposure limit breach: ${input.sector} exposure ${postSectorPct.toFixed(2)}% exceeds ${input.config.max_sector_pct}% cap.`
    );
  }

  if (!existingPos && input.current_positions.length >= input.config.max_positions) {
    violations.push(
      `Maximum position count (${input.config.max_positions}) reached; rebalance existing positions first.`
    );
  }

  if (input.current_drawdown_pct >= input.config.max_drawdown_pct) {
    violations.push(
      `Portfolio drawdown circuit breaker active: current drawdown ${input.current_drawdown_pct.toFixed(2)}% exceeds ${input.config.max_drawdown_pct}% limit.`
    );
  }

  return {
    passed: violations.length === 0,
    proposed_weight_pct: Number(proposedWeightPct.toFixed(2)),
    resulting_sector_pct: Number(postSectorPct.toFixed(2)),
    projected_cash_pct: Number(postCashPct.toFixed(2)),
    violations,
    summary:
      violations.length === 0
        ? `BUY order approved: ${input.company_code} weight ${proposedWeightPct.toFixed(2)}% (≤ ${input.config.max_position_pct}%), ${input.sector} exposure ${postSectorPct.toFixed(2)}% (≤ ${input.config.max_sector_pct}%).`
        : `BUY order rejected by deterministic Risk Manager: ${violations.join(' ')}`,
  };
}

export function computePortfolioSnapshot(
  positions: Array<{
    id: string;
    portfolio_id: string;
    company_code: string;
    sector: string;
    quantity: number;
    avg_cost: number;
    current_price: number;
  }>,
  cashBalance: number,
  initialCapital: number,
  equityCurve: Array<{ label: string; portfolio_value: number; benchmark_value: number }>,
  config: PortfolioConfig
): { enrichedPositions: PortfolioPosition[]; metrics: PortfolioMetrics } {
  const investedValue = positions.reduce((acc, p) => acc + p.quantity * p.current_price, 0);
  const totalValue = Math.max(investedValue + cashBalance, 1);

  const enrichedPositions: PortfolioPosition[] = positions.map((p) => {
    const marketValue = p.quantity * p.current_price;
    const costBasis = p.quantity * p.avg_cost;
    const unrealizedPnl = marketValue - costBasis;
    const unrealizedPnlPct = costBasis > 0 ? (unrealizedPnl / costBasis) * 100 : 0;
    const weightPct = (marketValue / totalValue) * 100;
    const riskContributionPct = investedValue > 0 ? (marketValue / investedValue) * 100 : 0;

    return {
      id: p.id,
      portfolio_id: p.portfolio_id,
      company_code: p.company_code,
      sector: p.sector,
      quantity: p.quantity,
      avg_cost: Number(p.avg_cost.toFixed(2)),
      current_price: Number(p.current_price.toFixed(2)),
      market_value: Number(marketValue.toFixed(2)),
      weight_pct: Number(weightPct.toFixed(2)),
      unrealized_pnl: Number(unrealizedPnl.toFixed(2)),
      unrealized_pnl_pct: Number(unrealizedPnlPct.toFixed(2)),
      risk_contribution_pct: Number(riskContributionPct.toFixed(2)),
    };
  });

  const sectorMap = new Map<string, number>();
  for (const pos of enrichedPositions) {
    sectorMap.set(pos.sector, (sectorMap.get(pos.sector) ?? 0) + pos.weight_pct);
  }
  const sectorExposures = Array.from(sectorMap.entries()).map(([sector, weight]) => ({
    sector,
    weight_pct: Number(weight.toFixed(2)),
    limit_pct: config.max_sector_pct,
  }));

  const fullCurve = [
    ...equityCurve,
    {
      label: 'Current',
      portfolio_value: Math.round(totalValue),
      benchmark_value: equityCurve[equityCurve.length - 1]?.benchmark_value ?? 1000000,
    },
  ];
  const perf = calculateSharpeAndDrawdown(fullCurve);
  const totalReturnFromInitial = ((totalValue - initialCapital) / Math.max(initialCapital, 1)) * 100;

  return {
    enrichedPositions,
    metrics: {
      total_value: Number(totalValue.toFixed(2)),
      cash_balance: Number(cashBalance.toFixed(2)),
      invested_value: Number(investedValue.toFixed(2)),
      total_return_pct: Number(totalReturnFromInitial.toFixed(2)),
      annualized_volatility_pct: perf.annualized_volatility_pct,
      sharpe_ratio: perf.sharpe_ratio,
      max_drawdown_pct: perf.max_drawdown_pct,
      current_drawdown_pct: perf.current_drawdown_pct,
      cash_reserve_pct: Number(((cashBalance / totalValue) * 100).toFixed(2)),
      positions_count: enrichedPositions.length,
      sector_exposures: sectorExposures,
      equity_curve: fullCurve,
    },
  };
}

export function runDeterministicStressTest(
  positions: PortfolioPosition[],
  cashBalance: number,
  shockPctBySector: Record<string, number>,
  defaultShockPct: number,
  config: PortfolioConfig
): {
  pre_shock_value: number;
  post_shock_value: number;
  portfolio_impact_pct: number;
  breaches_drawdown_limit: boolean;
  position_impacts: Array<{ company_code: string; sector: string; pre_value: number; post_value: number; impact_pct: number }>;
} {
  const invested = positions.reduce((a, p) => a + p.market_value, 0);
  const preValue = invested + cashBalance;

  const positionImpacts = positions.map((p) => {
    const shock = shockPctBySector[p.sector] ?? defaultShockPct;
    const postVal = Math.max(0, p.market_value * (1 + shock / 100));
    return {
      company_code: p.company_code,
      sector: p.sector,
      pre_value: Number(p.market_value.toFixed(2)),
      post_value: Number(postVal.toFixed(2)),
      impact_pct: Number(shock.toFixed(2)),
    };
  });

  const postInvested = positionImpacts.reduce((a, p) => a + p.post_value, 0);
  const postValue = postInvested + cashBalance;
  const portfolioImpactPct = preValue > 0 ? ((postValue - preValue) / preValue) * 100 : 0;

  return {
    pre_shock_value: Number(preValue.toFixed(2)),
    post_shock_value: Number(postValue.toFixed(2)),
    portfolio_impact_pct: Number(portfolioImpactPct.toFixed(2)),
    breaches_drawdown_limit: Math.abs(Math.min(0, portfolioImpactPct)) > config.max_drawdown_pct,
    position_impacts: positionImpacts,
  };
}
