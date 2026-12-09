import crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { CompanyMetrics, PortfolioConfig, PricePoint } from '../../src/shared/types.ts';
import { writeAuditLog } from '../db/database.ts';
import { newId } from '../ids.ts';

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function buildInitialChartSeries(basePrice: number, drift: number, seed: number, baseVolume: number): PricePoint[] {
  const points: PricePoint[] = [];
  let price = basePrice * 0.96;
  let benchmark = 24100;
  let state = seed;
  const nextRand = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296 - 0.5;
  };
  const now = Date.now();
  for (let i = 29; i >= 0; i--) {
    const dt = new Date(now - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const r = nextRand() * 0.018 + drift;
    const br = nextRand() * 0.01 + 0.0004;
    const open = Number(price.toFixed(2));
    price = Math.max(10, price * (1 + r));
    benchmark = Math.max(1000, benchmark * (1 + br));
    const close = Number(price.toFixed(2));
    points.push({
      session_day: 30 - i,
      shifted_date: dt,
      open,
      high: Number((Math.max(open, close) * 1.01).toFixed(2)),
      low: Number((Math.min(open, close) * 0.99).toFixed(2)),
      close,
      volume: Math.round(baseVolume * (0.85 + Math.abs(nextRand()) * 0.6)),
      benchmark_close: Number(benchmark.toFixed(2)),
    });
  }
  return points;
}

export const FLAGSHIP_NSE_TICKERS: Array<{
  code: string;
  name: string;
  sector: string;
  market_cap_bucket: string;
  basePrice: number;
  metrics: Omit<CompanyMetrics, 'current_price_scaled' | 'price_change_20d_pct'>;
}> = [
  {
    code: 'RELIANCE.NS',
    name: 'Reliance Industries Limited',
    sector: 'Energy & Conglomerates',
    market_cap_bucket: 'Large-Cap (NSE)',
    basePrice: 1295,
    metrics: {
      revenue_growth_yoy_pct: 11.2,
      ebitda_margin_pct: 18.4,
      debt_to_equity: 0.38,
      roe_pct: 9.8,
      pe_ratio_scaled: 26.4,
      free_cash_flow_cr: 42100,
      avg_daily_volume: 11400000,
    },
  },
  {
    code: 'TCS.NS',
    name: 'Tata Consultancy Services Limited',
    sector: 'Technology',
    market_cap_bucket: 'Large-Cap (NSE)',
    basePrice: 4180,
    metrics: {
      revenue_growth_yoy_pct: 7.4,
      ebitda_margin_pct: 26.8,
      debt_to_equity: 0.08,
      roe_pct: 51.2,
      pe_ratio_scaled: 31.1,
      free_cash_flow_cr: 44800,
      avg_daily_volume: 2350000,
    },
  },
  {
    code: 'HDFCBANK.NS',
    name: 'HDFC Bank Limited',
    sector: 'Financial Services',
    market_cap_bucket: 'Large-Cap (NSE)',
    basePrice: 1785,
    metrics: {
      revenue_growth_yoy_pct: 15.8,
      ebitda_margin_pct: 32.1,
      debt_to_equity: 1.42,
      roe_pct: 16.4,
      pe_ratio_scaled: 19.8,
      free_cash_flow_cr: 38200,
      avg_daily_volume: 14200000,
    },
  },
  {
    code: 'INFY.NS',
    name: 'Infosys Limited',
    sector: 'Technology',
    market_cap_bucket: 'Large-Cap (NSE)',
    basePrice: 1890,
    metrics: {
      revenue_growth_yoy_pct: 6.1,
      ebitda_margin_pct: 23.9,
      debt_to_equity: 0.1,
      roe_pct: 31.8,
      pe_ratio_scaled: 28.5,
      free_cash_flow_cr: 24900,
      avg_daily_volume: 6150000,
    },
  },
  {
    code: 'ICICIBANK.NS',
    name: 'ICICI Bank Limited',
    sector: 'Financial Services',
    market_cap_bucket: 'Large-Cap (NSE)',
    basePrice: 1320,
    metrics: {
      revenue_growth_yoy_pct: 17.4,
      ebitda_margin_pct: 34.5,
      debt_to_equity: 1.28,
      roe_pct: 18.7,
      pe_ratio_scaled: 20.4,
      free_cash_flow_cr: 31600,
      avg_daily_volume: 10900000,
    },
  },
  {
    code: 'ITC.NS',
    name: 'ITC Limited',
    sector: 'Consumer Defensive',
    market_cap_bucket: 'Large-Cap (NSE)',
    basePrice: 468,
    metrics: {
      revenue_growth_yoy_pct: 9.4,
      ebitda_margin_pct: 36.2,
      debt_to_equity: 0.01,
      roe_pct: 28.4,
      pe_ratio_scaled: 27.6,
      free_cash_flow_cr: 18200,
      avg_daily_volume: 12800000,
    },
  },
  {
    code: 'SUNPHARMA.NS',
    name: 'Sun Pharmaceutical Industries Limited',
    sector: 'Healthcare',
    market_cap_bucket: 'Large-Cap (NSE)',
    basePrice: 1815,
    metrics: {
      revenue_growth_yoy_pct: 10.9,
      ebitda_margin_pct: 27.6,
      debt_to_equity: 0.06,
      roe_pct: 16.9,
      pe_ratio_scaled: 38.4,
      free_cash_flow_cr: 11200,
      avg_daily_volume: 2150000,
    },
  },
  {
    code: 'LT.NS',
    name: 'Larsen & Toubro Limited',
    sector: 'Industrials',
    market_cap_bucket: 'Large-Cap (NSE)',
    basePrice: 3640,
    metrics: {
      revenue_growth_yoy_pct: 14.8,
      ebitda_margin_pct: 11.9,
      debt_to_equity: 1.18,
      roe_pct: 15.6,
      pe_ratio_scaled: 35.7,
      free_cash_flow_cr: 15800,
      avg_daily_volume: 1980000,
    },
  },
];

export function seedLiveWatchlistBaseline(db: Database.Database, forceReset = false): boolean {
  const existingCount = (db.prepare('SELECT COUNT(*) as count FROM companies').get() as { count: number }).count;
  const legacyDemoCount = (
    db.prepare('SELECT COUNT(*) as count FROM companies WHERE is_demo = 1').get() as { count: number }
  ).count;

  const staleTataCount = (
    db.prepare("SELECT COUNT(*) as count FROM companies WHERE code = 'TATAMOTORS.NS'").get() as { count: number }
  ).count;

  // Automatically upgrade legacy A17/B04 demo DBs or stale delisted TATAMOTORS.NS rows to active NSE watchlist
  const shouldReset = forceReset || existingCount === 0 || legacyDemoCount > 0 || staleTataCount > 0;
  if (!shouldReset) {
    return false;
  }

  const now = new Date().toISOString();
  const datasetVersion = 'live-market-feed';

  const tx = db.transaction(() => {
    db.exec(`
      DELETE FROM citations;
      DELETE FROM claims;
      DELETE FROM agent_runs;
      DELETE FROM forecasts;
      DELETE FROM research_runs;
      DELETE FROM manipulation_alerts;
      DELETE FROM paper_trades;
      DELETE FROM risk_checks;
      DELETE FROM portfolio_positions;
      DELETE FROM portfolios;
      DELETE FROM market_events;
      DELETE FROM evaluation_results;
      DELETE FROM documents;
      DELETE FROM companies;
      DELETE FROM dataset_files;
      DELETE FROM audit_logs;
    `);

    const fileId = 'FILE-LIVE-FEED';
    db.prepare(`
      INSERT INTO dataset_files (
        id, filename, extension, size_bytes, sha256_hash, dataset_version,
        discovered_schema_json, records_processed, documents_indexed, duplicates_skipped,
        warnings_json, errors_json, status, is_demo, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PROCESSED', 0, ?)
    `).run(
      fileId,
      'live_nse_yahoo_rss_stream',
      '.json',
      0,
      sha256('live-market-feed-v1'),
      datasetVersion,
      JSON.stringify({
        yahoo_finance: ['quote', 'chart_30d', 'quoteSummary', 'news_search'],
        rss_feeds: ['economictimes.indiatimes.com', 'www.livemint.com', 'feeds.finance.yahoo.com'],
      }),
      FLAGSHIP_NSE_TICKERS.length,
      0,
      0,
      JSON.stringify([]),
      JSON.stringify([]),
      now
    );

    const insertComp = db.prepare(`
      INSERT INTO companies (
        id, code, name, sector, market_cap_bucket, dataset_version, cutoff_label,
        last_synced_at, is_demo, metrics_json, price_series_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `);

    const insertDoc = db.prepare(`
      INSERT INTO documents (
        id, dataset_file_id, company_code, title, source_type, shifted_timestamp,
        page_or_record_ref, doc_hash, dataset_version, is_simulation, is_quarantined,
        threat_flags_json, content, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `);

    const priceByCode = new Map<string, number>();

    FLAGSHIP_NSE_TICKERS.forEach((item, idx) => {
      const series = buildInitialChartSeries(item.basePrice, 0.0012, idx + 11, item.metrics.avg_daily_volume);
      const latest = series[series.length - 1].close;
      const start20 = series[9]?.close ?? series[0].close;
      const chg20 = Number((((latest - start20) / start20) * 100).toFixed(2));
      priceByCode.set(item.code, latest);

      const fullMetrics: CompanyMetrics = {
        ...item.metrics,
        current_price_scaled: latest,
        price_change_20d_pct: chg20,
      };

      insertComp.run(
        `COMP-${item.code}`,
        item.code,
        item.name,
        item.sector,
        item.market_cap_bucket,
        datasetVersion,
        'Awaiting Live Sync',
        null,
        JSON.stringify(fullMetrics),
        JSON.stringify(series),
        now
      );

      const snapContent = `${item.name} (${item.code}) Baseline Fundamental Reference: Sector ${item.sector}. Reference Price ₹${latest}, YoY Revenue Growth ${item.metrics.revenue_growth_yoy_pct}%, EBITDA Margin ${item.metrics.ebitda_margin_pct}%, Debt/Equity ${item.metrics.debt_to_equity}x, ROE ${item.metrics.roe_pct}%, Trailing P/E ${item.metrics.pe_ratio_scaled}x.`;
      insertDoc.run(
        `DOC-${item.code.replace('.NS', '')}-BASE`,
        fileId,
        item.code,
        `${item.name} (${item.code}) Watchlist Reference`,
        'FILING',
        now.slice(0, 16).replace('T', ' ') + ' UTC',
        `NSE Ticker ${item.code}`,
        sha256(snapContent),
        datasetVersion,
        0,
        '[]',
        snapContent,
        now
      );
    });

    // Seed Paper Portfolio (₹10,00,000 virtual capital) with 3 compliant NIFTY positions (<10% each, <25% sector)
    const portfolioId = 'PORT-MAIN-01';
    const defaultConfig: PortfolioConfig = {
      max_position_pct: 10,
      max_sector_pct: 25,
      max_drawdown_pct: 10,
      min_cash_reserve_pct: 15,
      max_positions: 12,
    };

    const pTcs = priceByCode.get('TCS.NS') ?? 4180;
    const pHdfc = priceByCode.get('HDFCBANK.NS') ?? 1785;
    const pSun = priceByCode.get('SUNPHARMA.NS') ?? 1815;

    const qTcs = Math.floor(85000 / pTcs);
    const qHdfc = Math.floor(90000 / pHdfc);
    const qSun = Math.floor(80000 / pSun);

    const cashBalance = Number((1000000 - (qTcs * pTcs + qHdfc * pHdfc + qSun * pSun)).toFixed(2));
    const equityHistory = Array.from({ length: 15 }, (_, idx) => {
      const dt = new Date(Date.now() - (14 - idx) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const pRet = 1 + idx * 0.002 + (idx % 3 === 0 ? -0.003 : 0.0025);
      const bRet = 1 + idx * 0.0014 + (idx % 4 === 0 ? -0.004 : 0.0018);
      return {
        label: dt,
        portfolio_value: Math.round(985000 * pRet),
        benchmark_value: Math.round(985000 * bRet),
      };
    });

    db.prepare(`
      INSERT INTO portfolios (id, name, initial_capital, cash_balance, config_json, equity_history_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      portfolioId,
      'Prooffolio Live NSE Paper Portfolio',
      1000000,
      cashBalance,
      JSON.stringify(defaultConfig),
      JSON.stringify(equityHistory),
      now,
      now
    );

    const insertPos = db.prepare(`
      INSERT INTO portfolio_positions (id, portfolio_id, company_code, sector, quantity, avg_cost, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertPos.run('POS-TCS.NS', portfolioId, 'TCS.NS', 'Technology', qTcs, pTcs, now);
    insertPos.run('POS-HDFCBANK.NS', portfolioId, 'HDFCBANK.NS', 'Financial Services', qHdfc, pHdfc, now);
    insertPos.run('POS-SUNPHARMA.NS', portfolioId, 'SUNPHARMA.NS', 'Healthcare', qSun, pSun, now);

    const insertTrade = db.prepare(`
      INSERT INTO paper_trades (id, portfolio_id, company_code, side, quantity, price, notional_value, status, rejection_reason, rationale, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertTrade.run('TRD-INIT-01', portfolioId, 'TCS.NS', 'BUY', qTcs, pTcs, Number((qTcs * pTcs).toFixed(2)), 'ACCEPTED', null, 'Initial NIFTY Technology allocation within 10% cap', now);
    insertTrade.run('TRD-INIT-02', portfolioId, 'HDFCBANK.NS', 'BUY', qHdfc, pHdfc, Number((qHdfc * pHdfc).toFixed(2)), 'ACCEPTED', null, 'Initial NIFTY Banking allocation within 10% cap', now);
    insertTrade.run('TRD-INIT-03', portfolioId, 'SUNPHARMA.NS', 'BUY', qSun, pSun, Number((qSun * pSun).toFixed(2)), 'ACCEPTED', null, 'Initial NIFTY Healthcare allocation within 10% cap', now);

    db.prepare(`
      INSERT INTO risk_checks (id, portfolio_id, research_run_id, company_code, check_type, passed, proposed_weight_pct, resulting_sector_pct, projected_drawdown_pct, violations_json, summary, created_at)
      VALUES (?, ?, NULL, 'PORTFOLIO', 'PORTFOLIO_AUDIT', 1, 9.0, 9.0, 0.8, '[]', ?, ?)
    `).run(
      'RCK-INIT-01',
      portfolioId,
      'Initial NIFTY 50 paper portfolio complies with 10% single-stock, 25% sector, and 10% drawdown caps.',
      now
    );

    writeAuditLog(db, {
      id: newId('AUD'),
      category: 'INGESTION',
      action: 'LIVE_NSE_WATCHLIST_INITIALIZED',
      actor: 'system',
      entity_type: 'companies',
      entity_id: 'WATCHLIST',
      details: { tickers: FLAGSHIP_NSE_TICKERS.map((t) => t.code), forceReset },
    });
  });

  tx();
  return true;
}
