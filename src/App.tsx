import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Briefcase,
  Building2,
  FileCheck2,
  FlaskConical,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageSquareCode,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  EDUCATIONAL_DISCLOSURE,
  type AuditLogRecord,
  type ClaimRecord,
  type CompanyRecord,
  type DatasetFileRecord,
  type DocumentRecord,
  type EvaluationOverview,
  type ForecastRecord,
  type ManipulationAlertRecord,
  type MarketEventRecord,
  type MarketSearchResult,
  type PaperTradeRecord,
  type PortfolioConfig,
  type PortfolioMetrics,
  type PortfolioPosition,
  type ProviderHealthResponse,
  type ResearchDetailData,
  type ResearchRunRecord,
  type RiskCheckRecord,
  type WorkspaceBootstrapPayload,
} from './shared/types';
import { ErrorBoundary } from './components/ErrorBoundary';

const CommandCenterView = lazy(() =>
  import('./components/OverviewAndCompanies').then((m) => ({ default: m.CommandCenterView }))
);
const CompanyExplorerView = lazy(() =>
  import('./components/OverviewAndCompanies').then((m) => ({ default: m.CompanyExplorerView }))
);
const ResearchWorkspaceView = lazy(() =>
  import('./components/ResearchAndDebate').then((m) => ({ default: m.ResearchWorkspaceView }))
);
const AgentDebateRoomView = lazy(() =>
  import('./components/ResearchAndDebate').then((m) => ({ default: m.AgentDebateRoomView }))
);
const ForecastIntelligenceView = lazy(() =>
  import('./components/ForecastAndEvidence').then((m) => ({ default: m.ForecastIntelligenceView }))
);
const EvidenceCenterView = lazy(() =>
  import('./components/ForecastAndEvidence').then((m) => ({ default: m.EvidenceCenterView }))
);
const ManipulationMonitorView = lazy(() =>
  import('./components/ManipulationAndShock').then((m) => ({ default: m.ManipulationMonitorView }))
);
const MarketShockSimulatorView = lazy(() =>
  import('./components/ManipulationAndShock').then((m) => ({ default: m.MarketShockSimulatorView }))
);
const PaperPortfolioView = lazy(() =>
  import('./components/PortfolioAndRisk').then((m) => ({ default: m.PaperPortfolioView }))
);
const RiskManagementView = lazy(() =>
  import('./components/PortfolioAndRisk').then((m) => ({ default: m.RiskManagementView }))
);
const EvaluationCenterView = lazy(() =>
  import('./components/EvaluationAuditSettings').then((m) => ({ default: m.EvaluationCenterView }))
);
const AuditLogsView = lazy(() =>
  import('./components/EvaluationAuditSettings').then((m) => ({ default: m.AuditLogsView }))
);
const SettingsView = lazy(() =>
  import('./components/EvaluationAuditSettings').then((m) => ({ default: m.SettingsView }))
);

type NavTab =
  | 'command'
  | 'companies'
  | 'research'
  | 'debate'
  | 'forecasts'
  | 'evidence'
  | 'manipulation'
  | 'portfolio'
  | 'risk'
  | 'shock'
  | 'evaluation'
  | 'audit'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'command', label: 'Command Center', icon: LayoutDashboard },
  { id: 'companies', label: 'Company Explorer', icon: Building2 },
  { id: 'research', label: 'Research Workspace', icon: Activity },
  { id: 'debate', label: 'Agent Debate Room', icon: MessageSquareCode },
  { id: 'forecasts', label: 'Forecast Intelligence', icon: TrendingUp },
  { id: 'evidence', label: 'Evidence Center', icon: FileCheck2 },
  { id: 'manipulation', label: 'Manipulation Monitor', icon: ShieldAlert },
  { id: 'portfolio', label: 'Paper Portfolio', icon: Briefcase },
  { id: 'risk', label: 'Risk Management', icon: ShieldCheck },
  { id: 'shock', label: 'Market Shock Simulator', icon: FlaskConical },
  { id: 'evaluation', label: 'Evaluation Center', icon: Award },
  { id: 'audit', label: 'Audit Logs', icon: ScrollText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const WorkspaceSkeleton: React.FC<{ label?: string }> = ({ label = 'Loading workspace panel' }) => (
  <div className="space-y-4" role="status" aria-busy="true" aria-label={label}>
    <div className="h-8 w-64 rounded bg-[#10231D] animate-pulse" />
    <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
      <div className="h-28 rounded-xl bg-[#10231D] animate-pulse" />
      <div className="h-28 rounded-xl bg-[#10231D] animate-pulse" />
      <div className="h-28 rounded-xl bg-[#10231D] animate-pulse" />
      <div className="h-28 rounded-xl bg-[#10231D] animate-pulse" />
    </div>
    <div className="h-72 rounded-xl bg-[#10231D] animate-pulse" />
  </div>
);

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('command');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<string>('RELIANCE.NS');
  const [isRefreshingMarket, setIsRefreshingMarket] = useState(false);
  const [datasets, setDatasets] = useState<DatasetFileRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [researchRuns, setResearchRuns] = useState<ResearchRunRecord[]>([]);
  const [activeRunDetail, setActiveRunDetail] = useState<ResearchDetailData | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const [forecasts, setForecasts] = useState<ForecastRecord[]>([]);
  const [claims, setClaims] = useState<Array<ClaimRecord & { document_title?: string; document_source_type?: string }>>([]);
  const [alerts, setAlerts] = useState<ManipulationAlertRecord[]>([]);
  const [events, setEvents] = useState<MarketEventRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [evaluation, setEvaluation] = useState<EvaluationOverview | null>(null);
  const [providerHealth, setProviderHealth] = useState<ProviderHealthResponse | null>(null);

  const [portfolioPositions, setPortfolioPositions] = useState<PortfolioPosition[]>([]);
  const [portfolioMetrics, setPortfolioMetrics] = useState<PortfolioMetrics | null>(null);
  const [portfolioConfig, setPortfolioConfig] = useState<PortfolioConfig>({
    max_position_pct: 10,
    max_sector_pct: 25,
    max_drawdown_pct: 10,
    min_cash_reserve_pct: 15,
    max_positions: 12,
  });
  const [paperTrades, setPaperTrades] = useState<PaperTradeRecord[]>([]);
  const [riskChecks, setRiskChecks] = useState<RiskCheckRecord[]>([]);

  const activeRunIdRef = useRef<string | null>(null);
  const pollIntervalRef = useRef<number | null>(null);

  const clearActivePoll = useCallback(() => {
    if (pollIntervalRef.current !== null) {
      window.clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  const fetchJson = useCallback(async <T,>(url: string, init?: RequestInit): Promise<{ status: number; data: T }> => {
    const res = await fetch(url, init);
    const data = (await res.json()) as T & { error?: string };
    if (!res.ok && res.status !== 422) {
      throw new Error(data?.error || `Request failed (${res.status})`);
    }
    return { status: res.status, data };
  }, []);

  const refreshAllData = useCallback(async () => {
    try {
      const { data } = await fetchJson<WorkspaceBootstrapPayload>('/api/workspace/bootstrap');

      setCompanies(data.companies);
      setDatasets(data.datasets);
      setDocuments(data.documents);
      setResearchRuns(data.research_runs);
      setForecasts(data.forecasts);
      setClaims(data.claims);
      setAlerts(data.alerts);
      setEvents(data.events);
      setPortfolioPositions(data.portfolio.positions);
      setPortfolioMetrics(data.portfolio.metrics);
      setPortfolioConfig(data.portfolio.portfolio.config);
      setPaperTrades(data.portfolio.trades);
      setRiskChecks(data.risk_checks);
      setEvaluation(data.evaluation);
      setAuditLogs(data.audit_logs);
      setProviderHealth(data.provider_health);

      if (data.research_runs.length > 0 && !activeRunIdRef.current) {
        const latestId = data.research_runs[0].id;
        const detail = await fetchJson<ResearchDetailData>(`/api/research/${latestId}`);
        activeRunIdRef.current = latestId;
        setActiveRunDetail(detail.data);
      }
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load workspace data');
    } finally {
      setLoading(false);
    }
  }, [fetchJson]);

  useEffect(() => {
    // Initial data load on mount; state updates happen after the awaited request resolves.
    // oxlint-disable-next-line react/set-state-in-effect
    void refreshAllData();
    return () => {
      clearActivePoll();
    };
  }, [refreshAllData, clearActivePoll]);

  const loadRunDetail = useCallback(
    async (runId: string) => {
      const { data } = await fetchJson<ResearchDetailData>(`/api/research/${runId}`);
      activeRunIdRef.current = runId;
      setActiveRunDetail(data);
    },
    [fetchJson]
  );

  const handleRunResearch = async (companyCode: string) => {
    setSelectedCompany(companyCode);
    setActiveTab('research');
    setErrorBanner(null);
    clearActivePoll();

    try {
      const { data } = await fetchJson<{ run_id: string }>('/api/research/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_code: companyCode }),
      });
      const runId = data.run_id;
      setIsPolling(true);
      await loadRunDetail(runId);

      pollIntervalRef.current = window.setInterval(async () => {
        try {
          const statusRes = await fetchJson<{ status: string }>(`/api/research/${runId}/status`);
          await loadRunDetail(runId);
          if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(statusRes.data.status)) {
            clearActivePoll();
            setIsPolling(false);
            await refreshAllData();
          }
        } catch {
          clearActivePoll();
          setIsPolling(false);
        }
      }, 1000);
    } catch (err) {
      setIsPolling(false);
      setErrorBanner(err instanceof Error ? err.message : 'Failed to start research');
    }
  };

  const handleCancelRun = async (runId: string) => {
    clearActivePoll();
    await fetchJson(`/api/research/${runId}/cancel`, { method: 'POST' });
    setIsPolling(false);
    await loadRunDetail(runId);
    await refreshAllData();
  };

  const handleResolveOutcome = async (forecastId: string, outcome: 0 | 1) => {
    await fetchJson(`/api/forecasts/${forecastId}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actual_outcome: outcome }),
    });
    await refreshAllData();
  };

  const handleSubmitTrade = async (payload: {
    company_code: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    rationale: string;
  }) => {
    const { data } = await fetchJson<{ status: string; risk_check: { summary: string; violations: string[] } }>(
      '/api/portfolio/trades',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    await refreshAllData();
    return data;
  };

  const handleStressTest = async (shockPct: number) => {
    const { data } = await fetchJson<{
      pre_shock_value: number;
      post_shock_value: number;
      portfolio_impact_pct: number;
      breaches_drawdown_limit: boolean;
    }>('/api/risk/stress-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ default_shock_pct: shockPct }),
    });
    await refreshAllData();
    return data;
  };

  const handleInjectAndAnalyze = async (payload: {
    title: string;
    description: string;
    category: 'MACRO_RATE' | 'EARNINGS' | 'FRAUD_ALLEGATION' | 'POISONED_DOC' | 'SUPPLY_CHAIN' | 'CUSTOM';
    scope: string;
    source_classification: 'MACRO_BULLETIN' | 'SOCIAL_RUMOR' | 'NEWS_FEED' | 'SIMULATION_INPUT';
    supporting_document_text?: string;
    target_company_code: string;
  }) => {
    const injectRes = await fetchJson<{ event_id: string }>('/api/events/inject', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const eventId = injectRes.data.event_id;
    const reanalyzeRes = await fetchJson<Record<string, unknown>>(`/api/events/${eventId}/reanalyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company_code: payload.target_company_code }),
    });
    await refreshAllData();
    return reanalyzeRes.data;
  };

  const handleUploadDataset = async (file: File, version: string) => {
    const form = new FormData();
    form.append('file', file);
    form.append('dataset_version', version);
    const res = await fetch('/api/datasets/upload', { method: 'POST', body: form });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) throw new Error(data?.error || 'Upload failed');
    await refreshAllData();
  };

  const handleResetDemo = async () => {
    clearActivePoll();
    await fetchJson('/api/demo/reset', { method: 'POST' });
    activeRunIdRef.current = null;
    setActiveRunDetail(null);
    await refreshAllData();
  };

  const handleUpdateConfig = async (cfg: PortfolioConfig) => {
    await fetchJson('/api/portfolio/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    });
    await refreshAllData();
  };

  const handleTestProviders = async () => {
    const { data } = await fetchJson<{
      groq: { configured: boolean; ok: boolean; model: string; latency_ms: number; error: string | null };
      gemini: { configured: boolean; ok: boolean; model: string; latency_ms: number; error: string | null };
    }>('/api/health/providers/test', { method: 'POST' });
    return data;
  };

  const handleRefreshMarket = async (symbol?: string) => {
    setIsRefreshingMarket(true);
    setErrorBanner(null);
    try {
      await fetchJson('/api/market/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(symbol ? { symbol } : {}),
      });
      await refreshAllData();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Live market sync failed');
    } finally {
      setIsRefreshingMarket(false);
    }
  };

  const handleSearchTickers = async (q: string) => {
    const { data } = await fetchJson<MarketSearchResult[]>(`/api/market/search?q=${encodeURIComponent(q)}`);
    return data;
  };

  const handleTrackTicker = async (symbol: string) => {
    setIsRefreshingMarket(true);
    setErrorBanner(null);
    try {
      await fetchJson('/api/market/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol }),
      });
      setSelectedCompany(symbol.toUpperCase());
      await refreshAllData();
    } finally {
      setIsRefreshingMarket(false);
    }
  };

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Command Center';
  const activeDatasetVersion = datasets[0]?.dataset_version || 'live-market-feed';

  return (
    <div className="min-h-screen bg-[#071411] text-[#ECFDF5] flex">
      {/* Keyboard Skip Link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#0F766E] focus:text-[#ECFDF5] focus:text-sm focus:font-medium"
      >
        Skip to main content
      </a>

      {/* Persistent Desktop Sidebar */}
      <aside
        aria-label="Primary navigation"
        className={`no-print fixed inset-y-0 left-0 z-40 w-[260px] bg-[#0B1C17] border-r border-[#5EEAD4]/15 flex flex-col transition-transform duration-150 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-[#5EEAD4]/15">
          <button
            type="button"
            onClick={() => {
              setActiveTab('command');
              setMobileMenuOpen(false);
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <BarChart3 className="w-5 h-5 text-[#5EEAD4] shrink-0" aria-hidden="true" />
            <span className="font-display text-lg font-bold tracking-tight text-[#ECFDF5] whitespace-nowrap shrink-0">
              Prooffolio AI
            </span>
          </button>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-[#99B8AE] hover:text-[#ECFDF5]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Workspace views" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#064E3B] text-[#ECFDF5]'
                    : 'text-[#99B8AE] hover:bg-[#10231D] hover:text-[#ECFDF5]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#5EEAD4]' : 'text-[#99B8AE]'}`} aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#5EEAD4]/15 text-xs text-[#99B8AE] space-y-1">
          <p className="font-medium text-[#ECFDF5]">PromptWaves Research Desk</p>
          <p>Paper Trading · Educational Use</p>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-[260px] flex flex-col min-w-0">
        {/* Clean Top Bar */}
        <header className="no-print h-16 px-4 lg:px-8 border-b border-[#5EEAD4]/15 bg-[#071411]/95 backdrop-blur flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#99B8AE] hover:text-[#ECFDF5]"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <span className="text-sm font-medium text-[#ECFDF5] truncate">
              {activeNavLabel}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-[#99B8AE] whitespace-nowrap">
            <span>Dataset {activeDatasetVersion}</span>
            <span aria-hidden="true">·</span>
            <span>
              AI Router:{' '}
              {providerHealth?.active_primary === 'groq'
                ? 'Groq Primary (Gemini Fallback)'
                : providerHealth?.active_primary === 'gemini'
                ? 'Gemini Active'
                : 'No Provider Key'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isPolling && (
              <button
                type="button"
                onClick={() => setActiveTab('research')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#5EEAD4]/30 bg-[#10231D] text-xs font-medium text-[#5EEAD4] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                Running Desk...
              </button>
            )}
            <button
              type="button"
              aria-label="Open dataset and provider settings"
              onClick={() => setActiveTab('settings')}
              className="p-2 rounded-lg border border-[#5EEAD4]/20 bg-[#10231D] hover:bg-[#173129] text-[#99B8AE] hover:text-[#ECFDF5] cursor-pointer"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleRunResearch(selectedCompany)}
              className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Run Research ({selectedCompany})
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 px-4 lg:px-8 py-6 max-w-[1400px] w-full mx-auto focus:outline-none">
          {errorBanner && (
            <div role="alert" className="mb-6 p-4 rounded-xl bg-[#EF4444]/15 border border-[#F87171]/40 text-sm text-[#ECFDF5]">
              {errorBanner}
            </div>
          )}

          {loading ? (
            <WorkspaceSkeleton label="Loading Prooffolio AI workspace" />
          ) : (
            <ErrorBoundary resetKey={activeTab}>
              <Suspense fallback={<WorkspaceSkeleton label={`Loading ${activeNavLabel}`} />}>
                {activeTab === 'command' && (
                  <CommandCenterView
                    companies={companies}
                    researchRuns={researchRuns}
                    forecasts={forecasts}
                    alerts={alerts}
                    portfolioMetrics={portfolioMetrics}
                    isRefreshingMarket={isRefreshingMarket}
                    onRefreshMarket={() => handleRefreshMarket()}
                    onSelectCompanyAndRun={handleRunResearch}
                    onNavigate={(tab) => setActiveTab(tab as NavTab)}
                  />
                )}

                {activeTab === 'companies' && (
                  <CompanyExplorerView
                    companies={companies}
                    selectedCode={selectedCompany}
                    isRefreshingMarket={isRefreshingMarket}
                    onSelectCompany={setSelectedCompany}
                    onRunResearch={handleRunResearch}
                    onRefreshMarket={(code) => handleRefreshMarket(code)}
                    onSearchTickers={handleSearchTickers}
                    onTrackTicker={handleTrackTicker}
                  />
                )}

                {activeTab === 'research' && (
                  <ResearchWorkspaceView
                    companies={companies}
                    researchRuns={researchRuns}
                    selectedCompanyCode={selectedCompany}
                    activeRunDetail={activeRunDetail}
                    isPolling={isPolling}
                    onSelectCompany={setSelectedCompany}
                    onSelectRun={loadRunDetail}
                    onRunResearch={handleRunResearch}
                    onCancelRun={handleCancelRun}
                  />
                )}

                {activeTab === 'debate' && (
                  <AgentDebateRoomView
                    activeRunDetail={activeRunDetail}
                    researchRuns={researchRuns}
                    onSelectRun={loadRunDetail}
                  />
                )}

                {activeTab === 'forecasts' && (
                  <ForecastIntelligenceView
                    forecasts={forecasts}
                    onResolveOutcome={handleResolveOutcome}
                  />
                )}

                {activeTab === 'evidence' && (
                  <EvidenceCenterView claims={claims} documents={documents} />
                )}

                {activeTab === 'manipulation' && <ManipulationMonitorView alerts={alerts} />}

                {activeTab === 'portfolio' && portfolioMetrics && (
                  <PaperPortfolioView
                    companies={companies}
                    positions={portfolioPositions}
                    metrics={portfolioMetrics}
                    config={portfolioConfig}
                    trades={paperTrades}
                    onSubmitTrade={handleSubmitTrade}
                  />
                )}

                {activeTab === 'risk' && portfolioMetrics && (
                  <RiskManagementView
                    config={portfolioConfig}
                    metrics={portfolioMetrics}
                    checks={riskChecks}
                    onRunStressTest={handleStressTest}
                  />
                )}

                {activeTab === 'shock' && (
                  <MarketShockSimulatorView
                    companies={companies}
                    events={events}
                    onInjectAndAnalyze={handleInjectAndAnalyze}
                  />
                )}

                {activeTab === 'evaluation' && <EvaluationCenterView evaluation={evaluation} />}

                {activeTab === 'audit' && <AuditLogsView logs={auditLogs} />}

                {activeTab === 'settings' && (
                  <SettingsView
                    datasets={datasets}
                    providerHealth={providerHealth}
                    portfolioConfig={portfolioConfig}
                    onUploadDataset={handleUploadDataset}
                    onResetDemo={handleResetDemo}
                    onUpdateConfig={handleUpdateConfig}
                    onTestProviders={handleTestProviders}
                  />
                )}
              </Suspense>
            </ErrorBoundary>
          )}
        </main>

        {/* Educational & Paper-Trading Disclosure Footer */}
        <footer className="no-print px-4 lg:px-8 py-4 border-t border-[#5EEAD4]/10 text-xs text-[#99B8AE]">
          <p className="max-w-[1400px] mx-auto">{EDUCATIONAL_DISCLOSURE}</p>
        </footer>
      </div>
    </div>
  );
}
