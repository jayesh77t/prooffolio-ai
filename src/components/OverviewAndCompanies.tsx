import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Loader2, Play, Plus, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import type {
  CompanyRecord,
  ForecastRecord,
  ManipulationAlertRecord,
  MarketSearchResult,
  PortfolioMetrics,
  ResearchRunRecord,
} from '../shared/types';

interface CommandCenterProps {
  companies: CompanyRecord[];
  researchRuns: ResearchRunRecord[];
  forecasts: ForecastRecord[];
  alerts: ManipulationAlertRecord[];
  portfolioMetrics: PortfolioMetrics | null;
  isRefreshingMarket: boolean;
  onRefreshMarket: () => void;
  onSelectCompanyAndRun: (code: string) => void;
  onNavigate: (tab: string) => void;
}

export const CommandCenterView: React.FC<CommandCenterProps> = ({
  companies,
  researchRuns,
  forecasts,
  alerts,
  portfolioMetrics,
  isRefreshingMarket,
  onRefreshMarket,
  onSelectCompanyAndRun,
  onNavigate,
}) => {
  const latestRun = researchRuns[0] ?? null;
  const latestForecast = forecasts[0] ?? null;
  const leadTicker = companies[0]?.code || 'RELIANCE.NS';

  const forecastDistData = useMemo(() => {
    const counts = { OUTPERFORM: 0, NEUTRAL: 0, UNDERPERFORM: 0 };
    for (const f of forecasts) {
      counts[f.direction] = (counts[f.direction] ?? 0) + 1;
    }
    return [
      { direction: 'Outperform', count: counts.OUTPERFORM },
      { direction: 'Neutral', count: counts.NEUTRAL },
      { direction: 'Underperform', count: counts.UNDERPERFORM },
    ];
  }, [forecasts]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-[#5EEAD4]/15 pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[#5EEAD4]">
            Live NSE Market Feed · Yahoo Finance & Indian Financial RSS
          </p>
          <h1 className="text-2xl lg:text-3xl font-semibold text-[#ECFDF5] max-w-2xl">
            Command Center
          </h1>
          <p className="text-sm text-[#99B8AE] max-w-2xl">
            Real-time multi-agent equity research, adversarial debate, live RSS manipulation defense, and mark-to-market paper portfolio risk management.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isRefreshingMarket}
            onClick={onRefreshMarket}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#5EEAD4]/25 bg-[#10231D] hover:bg-[#173129] disabled:opacity-60 text-[#ECFDF5] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isRefreshingMarket ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            )}
            {isRefreshingMarket ? 'Syncing Live Quotes...' : 'Refresh Live Data'}
          </button>
          <button
            type="button"
            onClick={() => onSelectCompanyAndRun(leadTicker)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-[#ECFDF5] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            Run {leadTicker} Research
          </button>
          <button
            type="button"
            onClick={() => onNavigate('shock')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#5EEAD4]/25 bg-[#10231D] hover:bg-[#173129] text-[#ECFDF5] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Market Shock Simulator
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <section aria-label="Desk key performance indicators" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-2">
          <p className="text-xs text-[#99B8AE]">Live Equity Coverage</p>
          <p className="text-2xl font-semibold font-mono-num text-[#ECFDF5]">{companies.length} Tickers</p>
          <p className="text-xs text-[#99B8AE]">
            {researchRuns.filter((r) => r.status === 'COMPLETED').length} completed runs · {forecasts.length} forecasts
          </p>
        </div>

        <div className="p-5 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-2">
          <p className="text-xs text-[#99B8AE]">Paper Portfolio Equity</p>
          <p className="text-2xl font-semibold font-mono-num text-[#ECFDF5]">
            ₹{portfolioMetrics ? portfolioMetrics.total_value.toLocaleString('en-IN') : '10,00,000'}
          </p>
          <p className="text-xs font-mono-num text-[#5EEAD4]">
            Return {portfolioMetrics?.total_return_pct ?? 0}% · Sharpe {portfolioMetrics?.sharpe_ratio ?? 0}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-2">
          <p className="text-xs text-[#99B8AE]">Latest Forecast Commitment</p>
          <p className="text-2xl font-semibold font-mono-num text-[#ECFDF5]">
            {latestForecast
              ? `${latestForecast.company_code} · ${(latestForecast.probability * 100).toFixed(0)}%`
              : 'Ready to Research'}
          </p>
          <p className="text-xs text-[#99B8AE]">
            {latestForecast ? `${latestForecast.direction} · ${latestForecast.horizon}` : 'Select any live stock to commit'}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-2">
          <p className="text-xs text-[#99B8AE]">Threats Quarantined</p>
          <p className="text-2xl font-semibold font-mono-num text-[#F59E0B]">
            {alerts.length} Blocked
          </p>
          <p className="text-xs text-[#99B8AE]">
            {alerts.filter((a) => a.threat_category === 'PROMPT_INJECTION').length} prompt injections ·{' '}
            {alerts.filter((a) => a.threat_category !== 'PROMPT_INJECTION').length} rumours
          </p>
        </div>
      </section>

      {/* Main Analytics Split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#ECFDF5]">Paper Portfolio vs NIFTY 50 Benchmark</h2>
              <p className="text-xs text-[#99B8AE]">
                Mark-to-market simulated equity trajectory under deterministic 10% position and 25% sector caps
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('portfolio')}
              className="text-xs font-medium text-[#5EEAD4] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Inspect Holdings
            </button>
          </div>
          <div className="h-64 w-full" role="img" aria-label="Area chart comparing paper portfolio equity against NIFTY 50 benchmark">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={portfolioMetrics?.equity_curve ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(94,234,212,0.08)" />
                <XAxis dataKey="label" stroke="#99B8AE" fontSize={11} />
                <YAxis
                  stroke="#99B8AE"
                  fontSize={11}
                  domain={['auto', 'auto']}
                  tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#071411',
                    borderColor: 'rgba(94,234,212,0.2)',
                    color: '#ECFDF5',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="portfolio_value"
                  name="Paper Portfolio"
                  stroke="#5EEAD4"
                  fill="#0D9488"
                  fillOpacity={0.22}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="benchmark_value"
                  name="Benchmark"
                  stroke="#99B8AE"
                  fill="transparent"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#ECFDF5]">Forecast Distribution</h2>
              <p className="text-xs text-[#99B8AE]">Immutable predictions committed</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('forecasts')}
              className="text-xs font-medium text-[#5EEAD4] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Ledger
            </button>
          </div>
          <div className="h-64 w-full" role="img" aria-label="Bar chart showing forecast counts by direction">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={forecastDistData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(94,234,212,0.08)" />
                <XAxis dataKey="direction" stroke="#99B8AE" fontSize={12} />
                <YAxis stroke="#99B8AE" fontSize={12} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#071411',
                    borderColor: 'rgba(94,234,212,0.2)',
                    color: '#ECFDF5',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Forecasts" fill="#0D9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Latest Research + Recent Security Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#ECFDF5]">Latest Research Synthesis</h2>
            <button
              type="button"
              onClick={() => onNavigate('research')}
              className="text-xs font-medium text-[#5EEAD4] hover:underline cursor-pointer"
            >
              Open Workspace
            </button>
          </div>
          {latestRun ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#99B8AE]">
                <span className="font-semibold text-[#ECFDF5]">{latestRun.company_code}</span>
                <span aria-hidden="true">·</span>
                <span>{latestRun.status}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{latestRun.provider_used || 'pending'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{latestRun.duration_ms} ms</span>
              </div>
              <p className="text-sm text-[#ECFDF5]/90 leading-relaxed">
                {latestRun.executive_summary || 'Analysis currently running across multi-agent pipeline...'}
              </p>
            </div>
          ) : (
            <p className="text-sm text-[#99B8AE]">
              No live research runs executed yet. Click "Run {leadTicker} Research" above to launch the 6-agent desk on live market data.
            </p>
          )}
        </div>

        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#ECFDF5]">Live RSS & Input Manipulation Defense</h2>
            <button
              type="button"
              onClick={() => onNavigate('manipulation')}
              className="text-xs font-medium text-[#5EEAD4] hover:underline cursor-pointer"
            >
              Inspect Monitor
            </button>
          </div>
          {alerts.length > 0 ? (
            <div className="divide-y divide-[#5EEAD4]/10">
              {alerts.slice(0, 3).map((alert) => (
                <div key={alert.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#F59E0B]">
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                      {alert.threat_category}
                    </span>
                    <span className="font-mono-num text-[#99B8AE]">
                      {alert.company_code || 'Market-Wide'} · {alert.verification_status}
                    </span>
                  </div>
                  <p className="text-sm text-[#ECFDF5]/90">{alert.detection_reason}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[#99B8AE]">
              All live Yahoo Finance snapshots and RSS feeds passed security verification with zero suspicious directives.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

interface CompanyExplorerProps {
  companies: CompanyRecord[];
  selectedCode: string;
  isRefreshingMarket: boolean;
  onSelectCompany: (code: string) => void;
  onRunResearch: (code: string) => void;
  onRefreshMarket: (code?: string) => void;
  onSearchTickers: (query: string) => Promise<MarketSearchResult[]>;
  onTrackTicker: (symbol: string) => Promise<void>;
}

export const CompanyExplorerView: React.FC<CompanyExplorerProps> = ({
  companies,
  selectedCode,
  isRefreshingMarket,
  onSelectCompany,
  onRunResearch,
  onRefreshMarket,
  onSearchTickers,
  onTrackTicker,
}) => {
  const [search, setSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [liveQuery, setLiveQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MarketSearchResult[]>([]);
  const [searchingLive, setSearchingLive] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);

  const sectors = useMemo(
    () => ['ALL', ...Array.from(new Set(companies.map((c) => c.sector)))],
    [companies]
  );

  const filtered = useMemo(() => {
    return companies.filter((c) => {
      if (sectorFilter !== 'ALL' && c.sector !== sectorFilter) return false;
      if (
        search.trim() &&
        !c.code.toLowerCase().includes(search.toLowerCase()) &&
        !(c.name || '').toLowerCase().includes(search.toLowerCase()) &&
        !c.sector.toLowerCase().includes(search.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [companies, search, sectorFilter]);

  const activeCompany =
    companies.find((c) => c.code === selectedCode) ?? filtered[0] ?? companies[0] ?? null;

  const handleLiveLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveQuery.trim()) return;
    setSearchingLive(true);
    setTrackError(null);
    try {
      const results = await onSearchTickers(liveQuery.trim());
      setSearchResults(results);
      if (results.length === 0) {
        setTrackError(`No listed equities found matching "${liveQuery.trim()}". Try adding .NS for NSE stocks.`);
      }
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : 'Live lookup failed');
    } finally {
      setSearchingLive(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-[#5EEAD4]/15 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-[#ECFDF5]">Live Equity Explorer</h1>
          <p className="text-sm text-[#99B8AE]">
            Live NSE NIFTY watchlist and on-demand Yahoo Finance ticker search with 30-session OHLCV and fundamentals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#99B8AE] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter watchlist..."
              aria-label="Filter tracked companies"
              className="pl-9 pr-3 py-2 rounded-lg bg-[#10231D] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5] placeholder:text-[#99B8AE]/60 focus:border-[#5EEAD4]"
            />
          </div>
          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            aria-label="Filter by sector"
            className="px-3 py-2 rounded-lg bg-[#10231D] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
          >
            {sectors.map((s) => (
              <option key={s} value={s}>
                {s === 'ALL' ? 'All Sectors' : s}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={isRefreshingMarket}
            onClick={() => onRefreshMarket()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#5EEAD4]/25 bg-[#10231D] hover:bg-[#173129] text-xs font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingMarket ? 'animate-spin' : ''}`} aria-hidden="true" />
            Sync All Live
          </button>
        </div>
      </div>

      {/* Live Yahoo Finance Ticker Search & Add */}
      <div className="p-5 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-3">
        <form onSubmit={handleLiveLookup} className="flex flex-col sm:flex-row sm:items-center gap-3">
          <label htmlFor="live-ticker-lookup" className="text-xs font-medium text-[#5EEAD4] whitespace-nowrap">
            Add Any Live Ticker:
          </label>
          <input
            id="live-ticker-lookup"
            value={liveQuery}
            onChange={(e) => setLiveQuery(e.target.value)}
            placeholder="Search NSE/BSE/Global symbol or name (e.g. ITC.NS, ZOMATO.NS, WIPRO.NS, AAPL)..."
            className="flex-1 px-3 py-2 rounded-lg bg-[#071411] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5] placeholder:text-[#99B8AE]/60"
          />
          <button
            type="submit"
            disabled={searchingLive}
            className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 text-xs font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {searchingLive ? 'Searching...' : 'Search Live Market'}
          </button>
        </form>

        {trackError && <p className="text-xs text-[#F59E0B]">{trackError}</p>}

        {searchResults.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 pt-2">
            {searchResults.map((res) => (
              <div
                key={res.symbol}
                className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/15 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#ECFDF5] truncate">{res.symbol}</p>
                  <p className="text-[#99B8AE] truncate">
                    {res.shortname} · {res.exchange}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isRefreshingMarket}
                  onClick={async () => {
                    try {
                      await onTrackTicker(res.symbol);
                      setSearchResults([]);
                      setLiveQuery('');
                    } catch (err) {
                      setTrackError(err instanceof Error ? err.message : 'Unable to sync ticker');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#064E3B] hover:bg-[#0F766E] text-[#ECFDF5] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Track & Sync
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Table */}
        <div className="xl:col-span-2 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <caption className="sr-only">
                Tracked NSE and global equities with live market valuation metrics
              </caption>
              <thead>
                <tr className="border-b border-[#5EEAD4]/15 text-xs text-[#99B8AE]">
                  <th scope="col" className="py-3 px-4 font-medium">Ticker</th>
                  <th scope="col" className="py-3 px-4 font-medium">Sector</th>
                  <th scope="col" className="py-3 px-4 font-medium text-right">Live Price</th>
                  <th scope="col" className="py-3 px-4 font-medium text-right">20d Chg</th>
                  <th scope="col" className="py-3 px-4 font-medium text-right">P/E</th>
                  <th scope="col" className="py-3 px-4 font-medium text-right">ROE</th>
                  <th scope="col" className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#5EEAD4]/10 text-sm">
                {filtered.map((c) => {
                  const isSelected = activeCompany?.code === c.code;
                  return (
                    <tr
                      key={c.code}
                      className={`transition-colors ${
                        isSelected ? 'bg-[#064E3B]/45' : 'hover:bg-[#173129]/70'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onSelectCompany(c.code)}
                          aria-pressed={isSelected}
                          aria-label={`Inspect ${c.code} details`}
                          className="text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#5EEAD4] rounded"
                        >
                          <span className="font-semibold text-[#ECFDF5] block hover:text-[#5EEAD4]">{c.code}</span>
                          <span className="text-xs text-[#99B8AE] truncate max-w-[180px] block">
                            {c.name || c.code}
                          </span>
                        </button>
                      </td>
                      <td className="py-3 px-4 text-[#99B8AE] text-xs">{c.sector}</td>
                      <td className="py-3 px-4 text-right font-mono-num">
                        ₹{c.metrics.current_price_scaled.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono-num ${
                          c.metrics.price_change_20d_pct >= 0 ? 'text-[#5EEAD4]' : 'text-[#F87171]'
                        }`}
                      >
                        {c.metrics.price_change_20d_pct >= 0 ? '+' : ''}
                        {c.metrics.price_change_20d_pct}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num">
                        {c.metrics.pe_ratio_scaled ? `${c.metrics.pe_ratio_scaled}x` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num">
                        {c.metrics.roe_pct ? `${c.metrics.roe_pct}%` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          aria-label={`Run research for ${c.code}`}
                          onClick={() => {
                            onSelectCompany(c.code);
                            onRunResearch(c.code);
                          }}
                          className="px-3 py-1 rounded-md bg-[#0F766E] hover:bg-[#115E59] text-xs font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Research
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-sm text-[#99B8AE]">
                      No tracked tickers match your filter. Use "Add Any Live Ticker" above to search Yahoo Finance.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Company Detail */}
        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-5">
          {activeCompany ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-[#99B8AE] truncate">
                    {activeCompany.sector} · {activeCompany.cutoff_label}
                  </p>
                  <h2 className="text-xl font-semibold text-[#ECFDF5] truncate">{activeCompany.code}</h2>
                  <p className="text-xs text-[#99B8AE] truncate">{activeCompany.name}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isRefreshingMarket}
                    onClick={() => onRefreshMarket(activeCompany.code)}
                    aria-label={`Refresh live quote for ${activeCompany.code}`}
                    className="p-2 rounded-lg border border-[#5EEAD4]/20 hover:bg-[#173129] text-[#5EEAD4] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingMarket ? 'animate-spin' : ''}`} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunResearch(activeCompany.code)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    Run Desk
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10">
                  <span className="text-[#99B8AE] block">Rev Growth YoY</span>
                  <span className="text-base font-mono-num font-semibold text-[#ECFDF5]">
                    {activeCompany.metrics.revenue_growth_yoy_pct}%
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10">
                  <span className="text-[#99B8AE] block">EBITDA Margin</span>
                  <span className="text-base font-mono-num font-semibold text-[#ECFDF5]">
                    {activeCompany.metrics.ebitda_margin_pct}%
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10">
                  <span className="text-[#99B8AE] block">Debt / Equity</span>
                  <span className="text-base font-mono-num font-semibold text-[#ECFDF5]">
                    {activeCompany.metrics.debt_to_equity}x
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10">
                  <span className="text-[#99B8AE] block">Free Cash Flow</span>
                  <span className="text-base font-mono-num font-semibold text-[#ECFDF5]">
                    ₹{activeCompany.metrics.free_cash_flow_cr.toLocaleString('en-IN')} Cr
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-[#99B8AE]">30-Session Live Price History</p>
                <div className="h-44 w-full" role="img" aria-label={`Price history chart for ${activeCompany.code}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={activeCompany.price_series}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(94,234,212,0.08)" />
                      <XAxis dataKey="shifted_date" stroke="#99B8AE" fontSize={10} interval={6} />
                      <YAxis stroke="#99B8AE" fontSize={10} domain={['auto', 'auto']} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#071411',
                          borderColor: 'rgba(94,234,212,0.2)',
                          color: '#ECFDF5',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="close"
                        name="Close Price"
                        stroke="#5EEAD4"
                        fill="#0D9488"
                        fillOpacity={0.2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-[#99B8AE]">Select a stock to view live market metrics.</p>
          )}
        </div>
      </div>
    </div>
  );
};
