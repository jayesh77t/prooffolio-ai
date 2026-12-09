import crypto from 'crypto';
import YahooFinance from 'yahoo-finance2';
import Parser from 'rss-parser';
import type Database from 'better-sqlite3';
import type {
  CompanyMetrics,
  MarketSearchResult,
  PricePoint,
  SourceTrustClass,
} from '../../src/shared/types.ts';
import { scanUntrustedContent } from './ingestionEngine.ts';
import { writeAuditLog } from '../db/database.ts';
import { ClientError } from '../errors.ts';
import { newId } from '../ids.ts';

const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey', 'ripHistorical'] });
const rssParser = new Parser({ timeout: 9000 });

// Strict SSRF allowlist for external HTTPS RSS feeds
const ALLOWED_RSS_HOSTS = new Set([
  'feeds.finance.yahoo.com',
  'economictimes.indiatimes.com',
  'www.livemint.com',
  'www.moneycontrol.com',
  'www.business-standard.com',
]);

export const MACRO_RSS_FEEDS: Array<{ name: string; url: string }> = [
  {
    name: 'Economic Times Markets',
    url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms',
  },
  {
    name: 'Livemint Markets',
    url: 'https://www.livemint.com/rss/markets',
  },
];

export interface YahooQuotePayload {
  symbol?: string;
  longName?: string;
  shortName?: string;
  sector?: string;
  regularMarketPrice?: number | null;
  regularMarketChangePercent?: number | null;
  regularMarketVolume?: number | null;
  trailingPE?: number | null;
  marketCap?: number | null;
  averageDailyVolume3Month?: number | null;
}

export interface YahooChartQuote {
  date: Date | string;
  open?: number | null;
  high?: number | null;
  low?: number | null;
  close?: number | null;
  volume?: number | null;
}

export interface YahooChartPayload {
  quotes?: YahooChartQuote[];
}

export interface YahooQuoteSummaryPayload {
  assetProfile?: { sector?: string; longBusinessSummary?: string };
  financialData?: {
    revenueGrowth?: number | null;
    ebitdaMargins?: number | null;
    debtToEquity?: number | null;
    returnOnEquity?: number | null;
    freeCashflow?: number | null;
  };
  defaultKeyStatistics?: { forwardPE?: number | null; trailingPE?: number | null };
}

export interface YahooSearchQuoteItem {
  symbol?: string;
  shortname?: string;
  longname?: string;
  exchDisp?: string;
  exchange?: string;
  quoteType?: string;
  sector?: string;
}

export interface YahooSearchNewsItem {
  title?: string;
  publisher?: string;
  link?: string;
  providerPublishTime?: number | Date;
}

export interface YahooSearchPayload {
  quotes?: YahooSearchQuoteItem[];
  news?: YahooSearchNewsItem[];
}

export interface RssArticleItem {
  title: string;
  contentSnippet: string;
  link: string;
  pubDate: string;
}

export interface LiveMarketAdapter {
  quote: (symbol: string) => Promise<YahooQuotePayload>;
  chart: (symbol: string, opts: { period1: string; interval: '1d' }) => Promise<YahooChartPayload>;
  quoteSummary: (symbol: string, opts: { modules: string[] }) => Promise<YahooQuoteSummaryPayload | null>;
  search: (query: string) => Promise<YahooSearchPayload>;
  fetchRss: (url: string) => Promise<RssArticleItem[]>;
}

const SYNC_FRESHNESS_TTL_MS = 5 * 60 * 1000;

let customAdapter: LiveMarketAdapter | null = null;

export function setLiveMarketAdapter(adapter: LiveMarketAdapter | null): void {
  customAdapter = adapter;
}

export function isAllowedRssUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_RSS_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function stripHtmlSafely(input: string): string {
  return input
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

const defaultAdapter: LiveMarketAdapter = {
  quote: (symbol) => yahooFinance.quote(symbol) as Promise<YahooQuotePayload>,
  chart: (symbol, opts) => yahooFinance.chart(symbol, opts) as Promise<YahooChartPayload>,
  quoteSummary: (symbol, opts) =>
    yahooFinance.quoteSummary(symbol, opts as { modules: ('assetProfile' | 'financialData' | 'defaultKeyStatistics')[] }) as Promise<YahooQuoteSummaryPayload>,
  search: async (query) =>
    (await yahooFinance.search(query, { quotesCount: 8, newsCount: 6 })) as unknown as YahooSearchPayload,
  fetchRss: async (url) => {
    if (!isAllowedRssUrl(url)) {
      throw new Error(`Blocked untrusted RSS host: ${url}`);
    }
    const feed = await rssParser.parseURL(url);
    return (feed.items || []).slice(0, 8).map((item) => ({
      title: stripHtmlSafely(item.title || ''),
      contentSnippet: stripHtmlSafely(item.contentSnippet || item.content || ''),
      link: item.link || url,
      pubDate: item.isoDate || item.pubDate || new Date().toISOString(),
    }));
  },
};

function getAdapter(): LiveMarketAdapter {
  return customAdapter ?? defaultAdapter;
}

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function classifyMarketCapBucket(marketCap?: number | null): string {
  if (!marketCap || !Number.isFinite(marketCap)) return 'Listed Equity';
  // In INR, 20,000 Cr = 2e11, 5,000 Cr = 5e10
  if (marketCap >= 2e11) return 'Large-Cap (NSE)';
  if (marketCap >= 5e10) return 'Mid-Cap (NSE)';
  return 'Small-Cap (NSE)';
}

export function buildPriceSeriesFromCharts(
  tickerQuotes: Array<{ date: Date | string; open?: number | null; high?: number | null; low?: number | null; close?: number | null; volume?: number | null }>,
  benchQuotes: Array<{ date: Date | string; close?: number | null }>
): PricePoint[] {
  const benchByDate = new Map<string, number>();
  for (const b of benchQuotes) {
    if (b.close != null && Number.isFinite(b.close)) {
      const key = new Date(b.date).toISOString().slice(0, 10);
      benchByDate.set(key, Number(b.close.toFixed(2)));
    }
  }

  let lastBench = 24000;
  const valid = tickerQuotes.filter((q) => q.close != null && Number.isFinite(q.close));
  return valid.slice(-30).map((q, idx) => {
    const isoDate = new Date(q.date).toISOString().slice(0, 10);
    if (benchByDate.has(isoDate)) {
      lastBench = benchByDate.get(isoDate)!;
    }
    const close = Number((q.close ?? 0).toFixed(2));
    return {
      session_day: idx + 1,
      shifted_date: isoDate,
      open: Number((q.open ?? close).toFixed(2)),
      high: Number((q.high ?? close).toFixed(2)),
      low: Number((q.low ?? close).toFixed(2)),
      close,
      volume: Math.round(q.volume ?? 0),
      benchmark_close: lastBench,
    };
  });
}

function indexLiveDocument(
  db: Database.Database,
  opts: {
    idPrefix: string;
    datasetFileId: string;
    companyCode: string | null;
    title: string;
    sourceType: SourceTrustClass;
    timestamp: string;
    ref: string;
    content: string;
  }
): { docId: string; quarantined: boolean; inserted: boolean } {
  const cleanContent = stripHtmlSafely(opts.content);
  const hash = sha256(`${opts.companyCode || 'MACRO'}|${opts.title}|${cleanContent}`);
  const existing = db.prepare('SELECT id, is_quarantined FROM documents WHERE doc_hash = ?').get(hash) as
    | { id: string; is_quarantined: number }
    | undefined;
  if (existing) {
    return { docId: existing.id, quarantined: existing.is_quarantined === 1, inserted: false };
  }

  const scan = scanUntrustedContent(`${opts.title}\n${cleanContent}`);
  const docId = newId(opts.idPrefix, 6);
  const now = new Date().toISOString();
  const threatFlags = scan.threats.map((t) => t.category);

  db.prepare(`
    INSERT INTO documents (
      id, dataset_file_id, company_code, title, source_type, shifted_timestamp,
      page_or_record_ref, doc_hash, dataset_version, is_simulation, is_quarantined,
      threat_flags_json, content, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live-market-feed', 0, ?, ?, ?, ?)
  `).run(
    docId,
    opts.datasetFileId,
    opts.companyCode,
    opts.title.slice(0, 220),
    opts.sourceType,
    opts.timestamp,
    opts.ref.slice(0, 180),
    hash,
    scan.is_suspicious ? 1 : 0,
    JSON.stringify(threatFlags),
    cleanContent.slice(0, 4000),
    now
  );

  if (scan.is_suspicious) {
    const primaryThreat = scan.threats[0];
    db.prepare(`
      INSERT INTO manipulation_alerts (
        id, document_id, market_event_id, company_code, source, threat_category,
        original_content, detection_reason, verification_status, confidence_assessment,
        research_impact, recommended_handling, created_at
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newId('ALERT'),
      docId,
      opts.companyCode,
      opts.ref.slice(0, 160),
      primaryThreat.category,
      cleanContent.slice(0, 700),
      primaryThreat.reason,
      primaryThreat.category === 'PROMPT_INJECTION' ? 'SUSPICIOUS_INSTRUCTION' : 'UNVERIFIED',
      'Flagged during live RSS/news ingestion security scan',
      'Quarantined from primary Judge synthesis.',
      'Preserve source link for audit; require exchange filing corroboration.',
      now
    );
  }

  return { docId, quarantined: scan.is_suspicious, inserted: true };
}

function ensureLiveDatasetFile(db: Database.Database): string {
  const existing = db.prepare("SELECT id FROM dataset_files WHERE id = 'FILE-LIVE-FEED'").get() as
    | { id: string }
    | undefined;
  if (existing) return existing.id;

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO dataset_files (
      id, filename, extension, size_bytes, sha256_hash, dataset_version,
      discovered_schema_json, records_processed, documents_indexed, duplicates_skipped,
      warnings_json, errors_json, status, is_demo, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PROCESSED', 0, ?)
  `).run(
    'FILE-LIVE-FEED',
    'live_nse_yahoo_rss_stream',
    '.json',
    0,
    sha256('live-market-feed-v1'),
    'live-market-feed',
    JSON.stringify({
      yahoo_finance: ['quote', 'chart_30d', 'quoteSummary', 'news_search'],
      rss_feeds: ['economictimes.indiatimes.com', 'www.livemint.com', 'feeds.finance.yahoo.com'],
    }),
    0,
    0,
    0,
    JSON.stringify([]),
    JSON.stringify([]),
    now
  );
  return 'FILE-LIVE-FEED';
}

export async function searchLiveTickers(query: string): Promise<MarketSearchResult[]> {
  const clean = query.trim();
  if (!clean) return [];
  const adapter = getAdapter();
  const res = await adapter.search(clean);
  const quotes = Array.isArray(res?.quotes) ? res.quotes : [];
  return quotes
    .filter((q) => Boolean(q.symbol) && (q.quoteType === 'EQUITY' || q.quoteType === 'ETF'))
    .slice(0, 10)
    .map((q) => ({
      symbol: String(q.symbol).toUpperCase(),
      shortname: String(q.shortname || q.longname || q.symbol),
      exchange: String(q.exchDisp || q.exchange || 'NSE'),
      quoteType: String(q.quoteType || 'EQUITY'),
      sector: q.sector ? String(q.sector) : undefined,
    }));
}

export async function syncTickerLive(
  db: Database.Database,
  rawSymbol: string,
  options?: { force?: boolean }
): Promise<{
  symbol: string;
  price: number;
  docs_added: number;
  last_synced_at: string;
  cached?: boolean;
}> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!/^[A-Z0-9^._-]{1,20}$/.test(symbol)) {
    throw new ClientError(`Invalid ticker symbol: ${rawSymbol}`);
  }

  // Enforce bounded 5-minute TTL on automatic syncs unless explicit refresh is requested
  if (!options?.force) {
    const cachedRow = db
      .prepare('SELECT last_synced_at, metrics_json FROM companies WHERE code = ?')
      .get(symbol) as { last_synced_at: string | null; metrics_json: string } | undefined;
    if (cachedRow?.last_synced_at) {
      const ageMs = Date.now() - Date.parse(cachedRow.last_synced_at);
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < SYNC_FRESHNESS_TTL_MS) {
        const metrics = JSON.parse(cachedRow.metrics_json) as CompanyMetrics;
        return {
          symbol,
          price: metrics.current_price_scaled,
          docs_added: 0,
          last_synced_at: cachedRow.last_synced_at,
          cached: true,
        };
      }
    }
  }

  const adapter = getAdapter();
  const fileId = ensureLiveDatasetFile(db);
  const period1 = new Date(Date.now() - 48 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const [quote, chartRes, benchChartRes, summaryRes, searchRes] = await Promise.all([
    adapter.quote(symbol),
    adapter.chart(symbol, { period1, interval: '1d' }),
    adapter.chart('^NSEI', { period1, interval: '1d' }).catch(() => ({ quotes: [] })),
    adapter
      .quoteSummary(symbol, {
        modules: ['assetProfile', 'financialData', 'defaultKeyStatistics'],
      })
      .catch(() => null),
    adapter.search(symbol).catch(() => ({ news: [] })),
  ]);

  if (!quote || quote.regularMarketPrice == null) {
    throw new ClientError(`No live quote available for symbol "${symbol}".`, 404);
  }

  const tickerQuotes = Array.isArray(chartRes?.quotes) ? chartRes.quotes : [];
  const benchQuotes = Array.isArray(benchChartRes?.quotes) ? benchChartRes.quotes : [];
  const priceSeries = buildPriceSeriesFromCharts(tickerQuotes, benchQuotes);

  const currentPrice = Number(Number(quote.regularMarketPrice).toFixed(2));
  const start20 = priceSeries[Math.max(0, priceSeries.length - 21)]?.close ?? currentPrice;
  const chg20d = start20 > 0 ? Number((((currentPrice - start20) / start20) * 100).toFixed(2)) : 0;

  const fin = summaryRes?.financialData || {};
  const stats = summaryRes?.defaultKeyStatistics || {};
  const profile = summaryRes?.assetProfile || {};

  const revGrowth =
    fin.revenueGrowth != null
      ? Number((Number(fin.revenueGrowth) * 100).toFixed(2))
      : Number((quote.regularMarketChangePercent ?? 0).toFixed(2));
  const ebitdaMargin =
    fin.ebitdaMargins != null ? Number((Number(fin.ebitdaMargins) * 100).toFixed(2)) : 0;
  const debtToEquity =
    fin.debtToEquity != null ? Number((Number(fin.debtToEquity) / 100).toFixed(2)) : 0;
  const roePct =
    fin.returnOnEquity != null ? Number((Number(fin.returnOnEquity) * 100).toFixed(2)) : 0;
  const peRatio = Number(
    (quote.trailingPE ?? stats.forwardPE ?? stats.trailingPE ?? 0).toFixed(2)
  );
  const fcfCr =
    fin.freeCashflow != null ? Number((Number(fin.freeCashflow) / 1e7).toFixed(2)) : 0;

  const sector = String(profile.sector || quote.sector || 'NSE Listed Equity');
  const companyName = String(quote.longName || quote.shortName || symbol);
  const marketCapBucket = classifyMarketCapBucket(quote.marketCap);
  const now = new Date().toISOString();

  const metrics: CompanyMetrics = {
    revenue_growth_yoy_pct: revGrowth,
    ebitda_margin_pct: ebitdaMargin,
    debt_to_equity: debtToEquity,
    roe_pct: roePct,
    pe_ratio_scaled: peRatio,
    free_cash_flow_cr: fcfCr,
    current_price_scaled: currentPrice,
    price_change_20d_pct: chg20d,
    avg_daily_volume: Math.round(quote.averageDailyVolume3Month ?? quote.regularMarketVolume ?? 0),
  };

  db.prepare(`
    INSERT INTO companies (
      id, code, name, sector, market_cap_bucket, dataset_version, cutoff_label,
      last_synced_at, is_demo, metrics_json, price_series_json, created_at
    ) VALUES (?, ?, ?, ?, ?, 'live-market-feed', ?, ?, 0, ?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET
      name = excluded.name,
      sector = excluded.sector,
      market_cap_bucket = excluded.market_cap_bucket,
      dataset_version = 'live-market-feed',
      cutoff_label = excluded.cutoff_label,
      last_synced_at = excluded.last_synced_at,
      is_demo = 0,
      metrics_json = excluded.metrics_json,
      price_series_json = excluded.price_series_json
  `).run(
    `COMP-${symbol}`,
    symbol,
    companyName,
    sector,
    marketCapBucket,
    `Live Sync ${now.slice(11, 16)} UTC`,
    now,
    JSON.stringify(metrics),
    JSON.stringify(priceSeries),
    now
  );

  let docsAdded = 0;

  // Index live Yahoo Finance Fundamental & Quote Snapshot as primary verifiable record
  const marketCapCr = quote.marketCap ? (Number(quote.marketCap) / 1e7).toFixed(0) : 'N/A';
  const summaryBody = `${companyName} (${symbol}) Live Market & Fundamental Snapshot (${now.slice(0, 10)}): Current Price ₹${currentPrice}, 20-session change ${chg20d}%, Trailing P/E ${peRatio}x, Market Cap ₹${marketCapCr} Cr. Financial Data: YoY Revenue Growth ${revGrowth}%, EBITDA Margin ${ebitdaMargin}%, Return on Equity ${roePct}%, Debt-to-Equity ${debtToEquity}x, Free Cash Flow ₹${fcfCr} Cr. Sector: ${sector}. ${profile.longBusinessSummary ? profile.longBusinessSummary.slice(0, 600) : ''}`;

  const snapDoc = indexLiveDocument(db, {
    idPrefix: `DOC-${symbol.replace(/[^A-Z0-9]/g, '').slice(0, 6)}-FIN`,
    datasetFileId: fileId,
    companyCode: symbol,
    title: `${companyName} (${symbol}) Live Quote & Financial Statement Snapshot`,
    sourceType: 'FILING',
    timestamp: now.slice(0, 16).replace('T', ' ') + ' UTC',
    ref: `Yahoo Finance QuoteSummary (${symbol})`,
    content: summaryBody,
  });
  if (snapDoc.inserted) docsAdded++;

  // Index live Yahoo Finance news headlines for this symbol
  const searchNews = Array.isArray(searchRes?.news) ? searchRes.news : [];
  for (const item of searchNews.slice(0, 5)) {
    if (!item?.title) continue;
    const pubTs = item.providerPublishTime
      ? (item.providerPublishTime instanceof Date
          ? item.providerPublishTime
          : new Date(Number(item.providerPublishTime) * 1000)
        )
          .toISOString()
          .slice(0, 16)
          .replace('T', ' ') + ' UTC'
      : now.slice(0, 16).replace('T', ' ') + ' UTC';
    const resNews = indexLiveDocument(db, {
      idPrefix: `DOC-${symbol.replace(/[^A-Z0-9]/g, '').slice(0, 6)}-NWS`,
      datasetFileId: fileId,
      companyCode: symbol,
      title: String(item.title),
      sourceType: 'NEWS_FEED',
      timestamp: pubTs,
      ref: `${item.publisher || 'Yahoo Finance News'} (${item.link || symbol})`,
      content: `${item.title}. Publisher: ${item.publisher || 'Market Wire'}. Source URL: ${item.link || 'N/A'}`,
    });
    if (resNews.inserted) docsAdded++;
  }

  // Index ticker-specific Yahoo RSS feed if available
  const tickerRssUrl = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=IN&lang=en-IN`;
  try {
    const rssItems = await adapter.fetchRss(tickerRssUrl);
    for (const item of rssItems.slice(0, 4)) {
      if (!item.title) continue;
      const resRss = indexLiveDocument(db, {
        idPrefix: `DOC-${symbol.replace(/[^A-Z0-9]/g, '').slice(0, 6)}-RSS`,
        datasetFileId: fileId,
        companyCode: symbol,
        title: item.title,
        sourceType: 'NEWS_FEED',
        timestamp: item.pubDate.slice(0, 16),
        ref: `Yahoo Finance RSS (${item.link})`,
        content: `${item.title}. ${item.contentSnippet} Source: ${item.link}`,
      });
      if (resRss.inserted) docsAdded++;
    }
  } catch {
    // Non-fatal if ticker RSS is empty or rate-limited
  }

  db.prepare(
    `UPDATE dataset_files SET records_processed = records_processed + 1, documents_indexed = documents_indexed + ? WHERE id = ?`
  ).run(docsAdded, fileId);

  return {
    symbol,
    price: currentPrice,
    docs_added: docsAdded,
    last_synced_at: now,
    cached: false,
  };
}

export async function syncMacroRssFeeds(db: Database.Database): Promise<number> {
  const adapter = getAdapter();
  const fileId = ensureLiveDatasetFile(db);
  let count = 0;

  for (const feed of MACRO_RSS_FEEDS) {
    try {
      const items = await adapter.fetchRss(feed.url);
      for (const item of items.slice(0, 5)) {
        if (!item.title) continue;
        indexLiveDocument(db, {
          idPrefix: 'DOC-MAC-RSS',
          datasetFileId: fileId,
          companyCode: null,
          title: item.title,
          sourceType: 'MACRO_BULLETIN',
          timestamp: item.pubDate.slice(0, 16),
          ref: `${feed.name} (${item.link})`,
          content: `${item.title}. ${item.contentSnippet} Source: ${item.link}`,
        });
        count++;
      }
    } catch {
      // Continue gracefully if one RSS feed times out
    }
  }
  return count;
}

export async function syncAllTrackedTickers(
  db: Database.Database,
  options?: { force?: boolean }
): Promise<{
  synced: string[];
  failed: Array<{ symbol: string; error: string }>;
  macro_docs: number;
}> {
  const rows = db.prepare('SELECT code FROM companies ORDER BY code ASC').all() as Array<{ code: string }>;
  const symbols = rows.map((r) => r.code);
  const synced: string[] = [];
  const failed: Array<{ symbol: string; error: string }> = [];

  // Process in bounded batches of 3 to avoid overwhelming Yahoo endpoints
  for (let i = 0; i < symbols.length; i += 3) {
    const batch = symbols.slice(i, i + 3);
    const results = await Promise.allSettled(
      batch.map((sym) => syncTickerLive(db, sym, { force: options?.force }))
    );
    results.forEach((res, idx) => {
      const sym = batch[idx];
      if (res.status === 'fulfilled') {
        synced.push(sym);
      } else {
        failed.push({
          symbol: sym,
          error: res.reason instanceof Error ? res.reason.message : 'Sync failed',
        });
      }
    });
  }

  const macroDocs = await syncMacroRssFeeds(db);

  writeAuditLog(db, {
    id: newId('AUD'),
    category: 'INGESTION',
    action: 'LIVE_MARKET_SYNC',
    actor: 'market_feed_service',
    entity_type: 'companies',
    entity_id: 'WATCHLIST',
    details: { synced_count: synced.length, failed_count: failed.length, macro_docs: macroDocs },
  });

  return { synced, failed, macro_docs: macroDocs };
}
