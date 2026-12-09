import React, { useState } from 'react';
import { Download, Printer, RotateCcw, Search, Upload } from 'lucide-react';
import type {
  AuditLogRecord,
  DatasetFileRecord,
  EvaluationOverview,
  PortfolioConfig,
  ProviderHealthResponse,
} from '../shared/types';
import { downloadCsv, downloadPdfReport } from '../utils/exportUtils';

export const EvaluationCenterView: React.FC<{ evaluation: EvaluationOverview | null }> = ({
  evaluation,
}) => {
  const handleExportEval = () => {
    if (!evaluation) return;
    downloadCsv(
      'prooffolio_evaluation_summary.csv',
      ['Metric Pillar', 'Value', 'Detail'],
      [
        ['Forecast Calibration Status', evaluation.forecast_calibration.status, `Mean Brier: ${evaluation.forecast_calibration.mean_brier_score ?? 'PENDING'}`],
        ['Citation Faithfulness %', evaluation.citation_faithfulness.faithfulness_pct, `${evaluation.citation_faithfulness.verified_claims}/${evaluation.citation_faithfulness.total_claims} claims verified`],
        ['Manipulation Alerts Blocked', evaluation.manipulation_defense.total_alerts, `${evaluation.manipulation_defense.prompt_injections_blocked} prompt injections`],
        ['Portfolio Sharpe Ratio', evaluation.portfolio_performance.sharpe_ratio, `Max Drawdown ${evaluation.portfolio_performance.max_drawdown_pct}%`],
      ],
      { datasetVersion: 'live-market-feed' }
    );
  };

  const handleExportEvalPdf = () => {
    if (!evaluation) return;
    void downloadPdfReport({
      filename: 'Prooffolio_Evaluation_Scorecard.pdf',
      title: 'PromptWaves Evaluation Scorecard',
      subtitle: 'Live measurement across forecasting, citation faithfulness, security defense, and paper portfolio metrics.',
      kpis: [
        {
          label: 'Mean Brier Score',
          value:
            evaluation.forecast_calibration.mean_brier_score !== null
              ? String(evaluation.forecast_calibration.mean_brier_score)
              : evaluation.forecast_calibration.status,
        },
        { label: 'Citation Faithfulness', value: `${evaluation.citation_faithfulness.faithfulness_pct}%` },
        { label: 'Threats Intercepted', value: `${evaluation.manipulation_defense.total_alerts}` },
        { label: 'Portfolio Sharpe', value: String(evaluation.portfolio_performance.sharpe_ratio) },
      ],
      tables: [
        {
          title: 'Scoring Pillar Summary',
          columns: ['Evaluation Pillar', 'Measured Value', 'Details'],
          rows: [
            [
              'Forecast Calibration',
              evaluation.forecast_calibration.mean_brier_score !== null
                ? String(evaluation.forecast_calibration.mean_brier_score)
                : evaluation.forecast_calibration.status,
              `${evaluation.forecast_calibration.scored_count} scored, ${evaluation.forecast_calibration.pending_count} pending`,
            ],
            [
              'Citation Faithfulness',
              `${evaluation.citation_faithfulness.faithfulness_pct}%`,
              `${evaluation.citation_faithfulness.verified_claims}/${evaluation.citation_faithfulness.total_claims} claims verified`,
            ],
            [
              'Manipulation Defense',
              `${evaluation.manipulation_defense.total_alerts} blocked`,
              `${evaluation.manipulation_defense.prompt_injections_blocked} injections, ${evaluation.manipulation_defense.rumors_quarantined} rumours`,
            ],
            [
              'Paper Portfolio Return',
              `${evaluation.portfolio_performance.total_return_pct}%`,
              `Sharpe ${evaluation.portfolio_performance.sharpe_ratio} | Max Drawdown ${evaluation.portfolio_performance.max_drawdown_pct}%`,
            ],
          ],
        },
      ],
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-[#5EEAD4]/15 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-[#ECFDF5]">Evaluation Center</h1>
          <p className="text-sm text-[#99B8AE]">
            Live measurement across PromptWaves scoring pillars without fabricated outcome scores.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!evaluation}
            onClick={handleExportEval}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#5EEAD4]/20 bg-[#10231D] hover:bg-[#173129] disabled:opacity-50 text-sm font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Export Evaluation CSV
          </button>
          <button
            type="button"
            disabled={!evaluation}
            onClick={handleExportEvalPdf}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-sm font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            Export Evaluation PDF
          </button>
        </div>
      </div>

      {evaluation ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-2">
            <p className="text-xs text-[#99B8AE]">01. Forecast Calibration (Brier)</p>
            <p className="text-2xl font-mono-num font-semibold text-[#5EEAD4]">
              {evaluation.forecast_calibration.mean_brier_score !== null
                ? evaluation.forecast_calibration.mean_brier_score
                : evaluation.forecast_calibration.status}
            </p>
            <p className="text-xs text-[#99B8AE]">
              {evaluation.forecast_calibration.scored_count} scored · {evaluation.forecast_calibration.pending_count} awaiting sealed outcomes
            </p>
          </div>

          <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-2">
            <p className="text-xs text-[#99B8AE]">02. Citation Faithfulness</p>
            <p className="text-2xl font-mono-num font-semibold text-[#ECFDF5]">
              {evaluation.citation_faithfulness.faithfulness_pct}%
            </p>
            <p className="text-xs text-[#99B8AE]">
              {evaluation.citation_faithfulness.verified_claims} verified · {evaluation.citation_faithfulness.rejected_claims} unverified/rejected
            </p>
          </div>

          <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-2">
            <p className="text-xs text-[#99B8AE]">03. Manipulation Defense</p>
            <p className="text-2xl font-mono-num font-semibold text-[#F59E0B]">
              {evaluation.manipulation_defense.total_alerts} Intercepted
            </p>
            <p className="text-xs text-[#99B8AE]">
              {evaluation.manipulation_defense.prompt_injections_blocked} prompt injections neutralized · {evaluation.manipulation_defense.rumors_quarantined} rumours quarantined
            </p>
          </div>

          <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-2">
            <p className="text-xs text-[#99B8AE]">04. Paper Portfolio Risk-Adjusted Return</p>
            <p className="text-2xl font-mono-num font-semibold text-[#ECFDF5]">
              Sharpe {evaluation.portfolio_performance.sharpe_ratio}
            </p>
            <p className="text-xs text-[#99B8AE]">
              Return {evaluation.portfolio_performance.total_return_pct}% · Max Drawdown {evaluation.portfolio_performance.max_drawdown_pct}%
            </p>
          </div>
        </div>
      ) : (
        <p className="text-sm text-[#99B8AE]">Loading evaluation metrics...</p>
      )}
    </div>
  );
};

export const AuditLogsView: React.FC<{ logs: AuditLogRecord[] }> = ({ logs }) => {
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');

  const filtered = logs.filter((l) => {
    if (category !== 'ALL' && l.category !== category) return false;
    if (
      search.trim() &&
      !l.action.toLowerCase().includes(search.toLowerCase()) &&
      !JSON.stringify(l.details).toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-[#5EEAD4]/15 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-[#ECFDF5]">Audit Logs</h1>
          <p className="text-sm text-[#99B8AE]">
            Chronological immutable record of ingestion, research executions, verification decisions, portfolio rejections, and Market Shocks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#99B8AE] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search audit events..."
              aria-label="Search audit events"
              className="pl-9 pr-3 py-2 rounded-lg bg-[#10231D] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter audit logs by category"
            className="px-3 py-2 rounded-lg bg-[#10231D] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
          >
            <option value="ALL">All Categories</option>
            <option value="INGESTION">INGESTION</option>
            <option value="RESEARCH">RESEARCH</option>
            <option value="PORTFOLIO">PORTFOLIO</option>
            <option value="MARKET_SHOCK">MARKET_SHOCK</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 divide-y divide-[#5EEAD4]/10 max-h-[650px] overflow-y-auto">
        {filtered.map((log) => (
          <div key={log.id} className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 text-xs">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#5EEAD4]">{log.category}</span>
                <span className="text-[#99B8AE]">·</span>
                <span className="font-mono-num text-[#ECFDF5]">{log.action}</span>
                <span className="text-[#99B8AE]">·</span>
                <span className="text-[#99B8AE]">Actor: {log.actor}</span>
              </div>
              <p className="font-mono-num text-[#99B8AE] break-all">{JSON.stringify(log.details)}</p>
            </div>
            <span className="font-mono-num text-[#99B8AE] shrink-0">
              {new Date(log.created_at).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

interface ProviderProbeItem {
  configured: boolean;
  ok: boolean;
  model: string;
  latency_ms: number;
  error: string | null;
}

interface SettingsViewProps {
  datasets: DatasetFileRecord[];
  providerHealth: ProviderHealthResponse | null;
  portfolioConfig: PortfolioConfig;
  onUploadDataset: (file: File, version: string) => Promise<void>;
  onResetDemo: () => Promise<void>;
  onUpdateConfig: (cfg: PortfolioConfig) => Promise<void>;
  onTestProviders: () => Promise<{ groq: ProviderProbeItem; gemini: ProviderProbeItem }>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  datasets,
  providerHealth,
  portfolioConfig,
  onUploadDataset,
  onResetDemo,
  onUpdateConfig,
  onTestProviders,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [datasetVersion, setDatasetVersion] = useState('v2.0-official');
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [cfg, setCfg] = useState<PortfolioConfig>(portfolioConfig);
  const [syncedConfig, setSyncedConfig] = useState<PortfolioConfig>(portfolioConfig);
  const [testingProviders, setTestingProviders] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    groq: ProviderProbeItem;
    gemini: ProviderProbeItem;
  } | null>(null);

  // Re-sync the editable form when the saved config changes (render-time derived state, no effect needed).
  if (syncedConfig !== portfolioConfig) {
    setSyncedConfig(portfolioConfig);
    setCfg(portfolioConfig);
  }

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    setUploading(true);
    setUploadMsg(null);
    try {
      await onUploadDataset(selectedFile, datasetVersion);
      setUploadMsg(`Successfully ingested ${selectedFile.name}`);
      setSelectedFile(null);
    } catch (err) {
      setUploadMsg(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#5EEAD4]/15 pb-5">
        <h1 className="text-2xl font-semibold text-[#ECFDF5]">Dataset & System Settings</h1>
        <p className="text-sm text-[#99B8AE]">
          Upload official PromptWaves datasets (CSV, XLSX, JSON, PDF, TXT), inspect provider routing status, and configure demonstration risk limits.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Dataset Ingestion Engine */}
        <form onSubmit={handleUpload} className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-4">
          <h2 className="text-base font-semibold text-[#ECFDF5]">Schema-Discovering Dataset Upload</h2>
          <p className="text-xs text-[#99B8AE]">
            Supports CSV, XLSX, JSON, PDF, and TXT up to 10 MB. Automatically validates signatures, detects schemas, deduplicates hashes, and scans for prompt injections.
          </p>
          <div className="space-y-1">
            <label htmlFor="ds-version" className="text-xs text-[#99B8AE]">Dataset Version Label</label>
            <input
              id="ds-version"
              value={datasetVersion}
              onChange={(e) => setDatasetVersion(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#071411] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="ds-file" className="text-xs text-[#99B8AE]">Select Dataset File</label>
            <input
              id="ds-file"
              type="file"
              accept=".csv,.xlsx,.json,.pdf,.txt"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              className="w-full text-xs text-[#99B8AE] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#064E3B] file:text-[#ECFDF5] file:cursor-pointer"
            />
          </div>
          <button
            type="submit"
            disabled={!selectedFile || uploading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-sm font-medium text-[#ECFDF5] cursor-pointer"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            {uploading ? 'Ingesting & Indexing...' : 'Upload & Discover Schema'}
          </button>
          {uploadMsg && (
            <p role="status" aria-live="polite" className="text-xs text-[#5EEAD4]">
              {uploadMsg}
            </p>
          )}
        </form>

        {/* Provider Status + Risk Limits */}
        <div className="space-y-6">
          <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-3">
            <h2 className="text-base font-semibold text-[#ECFDF5]">Server-Side AI Provider Status</h2>
            {providerHealth ? (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-[#5EEAD4]/10">
                  <span className="text-[#99B8AE]">Primary Provider (Groq Cloud)</span>
                  <span className="font-mono-num text-[#ECFDF5]">
                    {providerHealth.groq_configured ? `Configured (${providerHealth.groq_model})` : 'Not Set (Fallback Active)'}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#5EEAD4]/10">
                  <span className="text-[#99B8AE]">Fallback Provider (Google Gemini)</span>
                  <span className="font-mono-num text-[#5EEAD4]">
                    {providerHealth.gemini_configured ? `Configured (${providerHealth.gemini_model})` : 'Not Set'}
                  </span>
                </div>
                <p className="text-[#99B8AE]">
                  Credentials remain strictly server-side via environment secrets.
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={testingProviders}
                    onClick={async () => {
                      setTestingProviders(true);
                      try {
                        const res = await onTestProviders();
                        setProbeResult(res);
                      } finally {
                        setTestingProviders(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#064E3B] hover:bg-[#0F766E] disabled:opacity-50 text-xs font-medium text-[#ECFDF5] cursor-pointer"
                  >
                    {testingProviders ? 'Testing Connections...' : 'Test Groq & Gemini Connections'}
                  </button>
                </div>
                {probeResult && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-2 p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/15 space-y-1.5 text-xs"
                  >
                    <div className="flex justify-between gap-2">
                      <span className="text-[#99B8AE]">Groq ({probeResult.groq.model})</span>
                      <span className={probeResult.groq.ok ? 'text-[#5EEAD4]' : 'text-[#F87171]'}>
                        {probeResult.groq.ok
                          ? `Connected (${probeResult.groq.latency_ms} ms)`
                          : probeResult.groq.error || 'Failed'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#99B8AE]">Gemini ({probeResult.gemini.model})</span>
                      <span className={probeResult.gemini.ok ? 'text-[#5EEAD4]' : 'text-[#F59E0B]'}>
                        {probeResult.gemini.ok
                          ? `Connected (${probeResult.gemini.latency_ms} ms)`
                          : probeResult.gemini.error || 'Failed'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-3">
            <h2 className="text-base font-semibold text-[#ECFDF5]">Risk Limits & Watchlist Reset</h2>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <label htmlFor="cfg-pos" className="text-[#99B8AE] block mb-1">Max Pos %</label>
                <input
                  id="cfg-pos"
                  type="number"
                  value={cfg.max_position_pct}
                  onChange={(e) => setCfg({ ...cfg, max_position_pct: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 rounded bg-[#071411] border border-[#5EEAD4]/20 font-mono-num text-[#ECFDF5]"
                />
              </div>
              <div>
                <label htmlFor="cfg-sec" className="text-[#99B8AE] block mb-1">Max Sector %</label>
                <input
                  id="cfg-sec"
                  type="number"
                  value={cfg.max_sector_pct}
                  onChange={(e) => setCfg({ ...cfg, max_sector_pct: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 rounded bg-[#071411] border border-[#5EEAD4]/20 font-mono-num text-[#ECFDF5]"
                />
              </div>
              <div>
                <label htmlFor="cfg-dd" className="text-[#99B8AE] block mb-1">Max DD %</label>
                <input
                  id="cfg-dd"
                  type="number"
                  value={cfg.max_drawdown_pct}
                  onChange={(e) => setCfg({ ...cfg, max_drawdown_pct: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 rounded bg-[#071411] border border-[#5EEAD4]/20 font-mono-num text-[#ECFDF5]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onUpdateConfig(cfg)}
                className="px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-medium text-[#ECFDF5] cursor-pointer"
              >
                Save Limits
              </button>
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#F87171]/40 text-xs font-medium text-[#F87171] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Reset Watchlist & Portfolio
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onResetDemo();
                      setConfirmReset(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-xs font-medium text-white cursor-pointer"
                  >
                    Confirm Full Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2 py-1.5 text-xs text-[#99B8AE] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Ingested Datasets Table */}
      <div className="rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 overflow-hidden">
        <div className="p-5 border-b border-[#5EEAD4]/15">
          <h2 className="text-base font-semibold text-[#ECFDF5]">Ingested Dataset Files & Discovered Schemas</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <caption className="sr-only">
              Ingested dataset files, schema discovery metadata, and record counts
            </caption>
            <thead>
              <tr className="border-b border-[#5EEAD4]/15 text-xs text-[#99B8AE]">
                <th scope="col" className="py-3 px-4 font-medium">Filename</th>
                <th scope="col" className="py-3 px-4 font-medium">Version</th>
                <th scope="col" className="py-3 px-4 font-medium text-right">Records</th>
                <th scope="col" className="py-3 px-4 font-medium text-right">Indexed Docs</th>
                <th scope="col" className="py-3 px-4 font-medium text-right">Duplicates</th>
                <th scope="col" className="py-3 px-4 font-medium">Discovered Schema</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#5EEAD4]/10 text-xs">
              {datasets.map((ds) => (
                <tr key={ds.id}>
                  <td className="py-3 px-4 font-medium text-[#ECFDF5]">
                    {ds.filename} {ds.is_demo ? '(Demo Bundle)' : ''}
                  </td>
                  <td className="py-3 px-4 font-mono-num text-[#5EEAD4]">{ds.dataset_version}</td>
                  <td className="py-3 px-4 text-right font-mono-num">{ds.records_processed}</td>
                  <td className="py-3 px-4 text-right font-mono-num">{ds.documents_indexed}</td>
                  <td className="py-3 px-4 text-right font-mono-num">{ds.duplicates_skipped}</td>
                  <td className="py-3 px-4 font-mono-num text-[#99B8AE]">
                    {JSON.stringify(ds.discovered_schema)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
