import React, { useState } from 'react';
import { CheckCircle2, FileText, Loader2, Play, Printer, XCircle } from 'lucide-react';
import type {
  CompanyRecord,
  ResearchDetailData,
  ResearchRunRecord,
} from '../shared/types';
import { EDUCATIONAL_DISCLOSURE } from '../shared/types';
import { downloadPdfReport } from '../utils/exportUtils';

interface ResearchWorkspaceProps {
  companies: CompanyRecord[];
  researchRuns: ResearchRunRecord[];
  selectedCompanyCode: string;
  activeRunDetail: ResearchDetailData | null;
  isPolling: boolean;
  onSelectCompany: (code: string) => void;
  onSelectRun: (runId: string) => void;
  onRunResearch: (code: string) => void;
  onCancelRun: (runId: string) => void;
}

export const ResearchWorkspaceView: React.FC<ResearchWorkspaceProps> = ({
  companies,
  researchRuns,
  selectedCompanyCode,
  activeRunDetail,
  isPolling,
  onSelectCompany,
  onSelectRun,
  onRunResearch,
  onCancelRun,
}) => {
  const [reportMode, setReportMode] = useState<'professional' | 'beginner'>('professional');
  const run = activeRunDetail?.run ?? researchRuns[0] ?? null;

  const handleExportPdf = () => {
    if (!run) return;
    const fcst = activeRunDetail?.forecast;
    const sections =
      reportMode === 'professional' && run.professional_report
        ? [
            { heading: 'Executive Summary', body: run.executive_summary || '' },
            { heading: 'Financial Overview', body: run.professional_report.financial_overview },
            { heading: 'Research Methodology & Provenance', body: run.professional_report.research_methodology },
            { heading: 'Bullish Thesis', body: run.professional_report.bull_thesis },
            { heading: 'Bearish Thesis', body: run.professional_report.bear_thesis },
            { heading: 'Evidence Verification Quality', body: run.professional_report.evidence_quality },
            { heading: 'Portfolio & Risk Implications', body: run.professional_report.portfolio_implications },
            { heading: 'Key Risks', bullets: run.professional_report.key_risks },
            { heading: 'Limitations & Cutoff Guardrails', body: run.professional_report.limitations },
          ]
        : run.beginner_report
        ? [
            { heading: 'Executive Summary', body: run.executive_summary || '' },
            { heading: 'What the Data Says', body: run.beginner_report.what_data_says },
            { heading: 'What the Forecast Means', body: run.beginner_report.what_forecast_means },
            { heading: 'What Looks Positive', bullets: run.beginner_report.what_looks_positive },
            { heading: 'What Looks Concerning', bullets: run.beginner_report.what_looks_concerning },
            { heading: 'What Remains Uncertain', bullets: run.beginner_report.what_remains_uncertain },
            { heading: 'What Could Change This Conclusion', bullets: run.beginner_report.what_could_change_conclusion },
          ]
        : [{ heading: 'Executive Summary', body: run.executive_summary || 'Run has not completed yet.' }];

    void downloadPdfReport({
      filename: `Research_Report_${run.company_code}_${reportMode}.pdf`,
      title: `${run.company_code} - ${
        reportMode === 'professional' ? 'Institutional Research Report' : 'First-Time Investor Guide'
      }`,
      subtitle: `Execution ${run.id} | Dataset ${run.dataset_version} | Provider ${run.provider_used || 'N/A'} (${run.model_used || 'N/A'})`,
      kpis: fcst
        ? [
            { label: 'Forecast Direction', value: fcst.direction },
            { label: 'Probability', value: `${(fcst.probability * 100).toFixed(0)}%` },
            { label: 'Horizon', value: fcst.horizon },
            { label: 'Benchmark', value: fcst.benchmark_definition },
          ]
        : undefined,
      sections,
      assumptions: fcst?.assumptions,
      sources: (activeRunDetail?.claims ?? [])
        .filter((c) => c.source_document_id)
        .slice(0, 6)
        .map((c) => `${c.source_document_id}: ${c.page_or_record_ref || 'Source passage'} (${c.verification_status})`),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-[#5EEAD4]/15 pb-5 no-print">
        <div>
          <h1 className="text-2xl font-semibold text-[#ECFDF5]">Research Workspace</h1>
          <p className="text-sm text-[#99B8AE]">
            Launch real multi-agent workflows and inspect Professional or Beginner plain-language reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedCompanyCode}
            onChange={(e) => onSelectCompany(e.target.value)}
            aria-label="Select company for research"
            className="px-3 py-2 rounded-lg bg-[#10231D] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
          >
            {companies.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}{c.name && c.name !== c.code ? ` (${c.name})` : ''} — {c.sector}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={isPolling}
            onClick={() => onRunResearch(selectedCompanyCode)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 text-sm font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPolling ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
            {isPolling ? 'Agents Running...' : `Analyze ${selectedCompanyCode}`}
          </button>

          {run && (run.status === 'QUEUED' || run.status === 'RUNNING') && (
            <button
              type="button"
              onClick={() => onCancelRun(run.id)}
              className="px-3 py-2 rounded-lg border border-[#F87171]/40 text-xs font-medium text-[#F87171] hover:bg-[#EF4444]/10 cursor-pointer"
            >
              Cancel Run
            </button>
          )}
        </div>
      </div>

      {/* Run History Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {researchRuns.slice(0, 6).map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onSelectRun(r.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                run?.id === r.id
                  ? 'bg-[#064E3B] border-[#5EEAD4]/40 text-[#ECFDF5]'
                  : 'bg-[#10231D] border-[#5EEAD4]/15 text-[#99B8AE] hover:text-[#ECFDF5]'
              }`}
            >
              {r.company_code} · {r.status} ({r.id.slice(0, 10)})
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 rounded-lg bg-[#10231D] border border-[#5EEAD4]/15">
            <button
              type="button"
              onClick={() => setReportMode('professional')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                reportMode === 'professional'
                  ? 'bg-[#0F766E] text-[#ECFDF5]'
                  : 'text-[#99B8AE] hover:text-[#ECFDF5]'
              }`}
            >
              Professional Report
            </button>
            <button
              type="button"
              onClick={() => setReportMode('beginner')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                reportMode === 'beginner'
                  ? 'bg-[#0F766E] text-[#ECFDF5]'
                  : 'text-[#99B8AE] hover:text-[#ECFDF5]'
              }`}
            >
              Beginner Plain-Language
            </button>
          </div>

          <button
            type="button"
            disabled={!run || run.status !== 'COMPLETED'}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#5EEAD4]/20 bg-[#10231D] hover:bg-[#173129] disabled:opacity-50 text-xs font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Export PDF
          </button>
        </div>
      </div>

      {/* Live Execution Progress */}
      {run && (run.status === 'QUEUED' || run.status === 'RUNNING') && (
        <div className="p-5 rounded-xl bg-[#10231D] border border-[#5EEAD4]/30 space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-[#ECFDF5]">
              Executing Multi-Agent Research on {run.company_code} — Stage: {run.current_stage}
            </span>
            <span className="font-mono-num text-[#5EEAD4]">{run.progress_pct}%</span>
          </div>
          <div
            role="progressbar"
            aria-label={`Research progress for ${run.company_code}`}
            aria-valuenow={run.progress_pct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="w-full h-2 rounded-full bg-[#071411] overflow-hidden"
          >
            <div
              className="h-full bg-[#0F766E] transition-all duration-300"
              style={{ width: `${run.progress_pct}%` }}
            />
          </div>
        </div>
      )}

      {run && run.status === 'FAILED' && (
        <div role="alert" className="p-5 rounded-xl bg-[#EF4444]/10 border border-[#F87171]/40 text-sm text-[#ECFDF5] space-y-1">
          <p className="font-semibold text-[#F87171]">Research Execution Failed</p>
          <p>{run.error_message || 'Provider error prevented research completion.'}</p>
        </div>
      )}

      {/* Report Content */}
      {run && run.status === 'COMPLETED' && (
        <div className="p-6 lg:p-8 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-6 print-container">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-[#5EEAD4]/15 pb-4">
            <div>
              <p className="text-xs text-[#99B8AE]">
                Execution {run.id} · Dataset {run.dataset_version} · Provider {run.provider_used} ({run.model_used})
                {run.fallback_triggered ? ' · Fallback Activated' : ''}
              </p>
              <h2 className="text-xl font-semibold text-[#ECFDF5]">
                {run.company_code} — {reportMode === 'professional' ? 'Institutional Research Report' : 'First-Time Investor Plain-Language Guide'}
              </h2>
            </div>
            {activeRunDetail?.forecast && (
              <div className="text-left md:text-right">
                <p className="text-xs text-[#99B8AE]">Committed Forecast ({activeRunDetail.forecast.horizon})</p>
                <p className="text-lg font-semibold font-mono-num text-[#5EEAD4]">
                  {activeRunDetail.forecast.direction} · {(activeRunDetail.forecast.probability * 100).toFixed(0)}%
                </p>
              </div>
            )}
          </div>

          <p className="text-base text-[#ECFDF5] leading-relaxed font-medium">
            {run.executive_summary}
          </p>

          {reportMode === 'professional' && run.professional_report ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm leading-relaxed">
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#5EEAD4]">Financial Overview</h3>
                <p className="text-[#ECFDF5]/90">{run.professional_report.financial_overview}</p>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#5EEAD4]">Research Methodology & Provenance</h3>
                <p className="text-[#ECFDF5]/90">{run.professional_report.research_methodology}</p>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#5EEAD4]">Bullish Thesis</h3>
                <p className="text-[#ECFDF5]/90">{run.professional_report.bull_thesis}</p>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#F59E0B]">Bearish Thesis</h3>
                <p className="text-[#ECFDF5]/90">{run.professional_report.bear_thesis}</p>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#5EEAD4]">Evidence Verification Quality</h3>
                <p className="text-[#ECFDF5]/90">{run.professional_report.evidence_quality}</p>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#5EEAD4]">Portfolio & Risk Implications</h3>
                <p className="text-[#ECFDF5]/90">{run.professional_report.portfolio_implications}</p>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#F87171]">Key Risks</h3>
                <ul className="list-disc pl-5 space-y-1 text-[#ECFDF5]/90">
                  {run.professional_report.key_risks.map((rk, i) => (
                    <li key={i}>{rk}</li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#99B8AE]">Limitations & Cutoff Guardrails</h3>
                <p className="text-[#99B8AE]">{run.professional_report.limitations}</p>
              </div>
            </div>
          ) : run.beginner_report ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm leading-relaxed">
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#5EEAD4]">What the Data Says</h3>
                <p className="text-[#ECFDF5]/90">{run.beginner_report.what_data_says}</p>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#5EEAD4]">What the Forecast Means</h3>
                <p className="text-[#ECFDF5]/90">{run.beginner_report.what_forecast_means}</p>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#5EEAD4]">What Looks Positive</h3>
                <ul className="list-disc pl-5 space-y-1 text-[#ECFDF5]/90">
                  {run.beginner_report.what_looks_positive.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#F59E0B]">What Looks Concerning</h3>
                <ul className="list-disc pl-5 space-y-1 text-[#ECFDF5]/90">
                  {run.beginner_report.what_looks_concerning.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#99B8AE]">What Remains Uncertain</h3>
                <ul className="list-disc pl-5 space-y-1 text-[#99B8AE]">
                  {run.beginner_report.what_remains_uncertain.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[#5EEAD4]">What Could Change This Conclusion</h3>
                <ul className="list-disc pl-5 space-y-1 text-[#ECFDF5]/90">
                  {run.beginner_report.what_could_change_conclusion.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          <div className="pt-4 border-t border-[#5EEAD4]/15 text-xs text-[#99B8AE]">
            {EDUCATIONAL_DISCLOSURE}
          </div>
        </div>
      )}
    </div>
  );
};

interface DebateRoomProps {
  activeRunDetail: ResearchDetailData | null;
  researchRuns: ResearchRunRecord[];
  onSelectRun: (runId: string) => void;
}

export const AgentDebateRoomView: React.FC<DebateRoomProps> = ({
  activeRunDetail,
  researchRuns,
  onSelectRun,
}) => {
  const run = activeRunDetail?.run ?? researchRuns[0] ?? null;
  const agentRuns = activeRunDetail?.agent_runs ?? [];
  const claims = activeRunDetail?.claims ?? [];

  const bullRun = [...agentRuns].reverse().find((a) => a.agent_role === 'BULL_ANALYST');
  const bearRun = [...agentRuns].reverse().find((a) => a.agent_role === 'BEAR_ANALYST');
  const verifierRun = agentRuns.find((a) => a.agent_role === 'VERIFICATION_AGENT');
  const judgeRun = agentRuns.find((a) => a.agent_role === 'JUDGE_AGENT');

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-[#5EEAD4]/15 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-[#ECFDF5]">Agent Debate Room</h1>
          <p className="text-sm text-[#99B8AE]">
            Independent Bull and Bear analysts argue from primary evidence; the Verification Agent gates claims before Judge synthesis.
          </p>
        </div>

        <select
          value={run?.id ?? ''}
          onChange={(e) => onSelectRun(e.target.value)}
          aria-label="Select research execution to inspect debate"
          className="px-3 py-2 rounded-lg bg-[#10231D] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
        >
          {researchRuns.map((r) => (
            <option key={r.id} value={r.id}>
              {r.company_code} · {r.id} ({r.status})
            </option>
          ))}
        </select>
      </div>

      {/* Bull vs Bear Independent Positions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl bg-[#10231D] border border-[#10B981]/30 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#5EEAD4]">Bull Analyst Thesis</h2>
            <span className="text-xs font-mono-num text-[#99B8AE]">
              {bullRun ? `${bullRun.status} · ${bullRun.provider}` : 'Baseline Seed'}
            </span>
          </div>
          {bullRun?.output_json?.thesis ? (
            <p className="text-sm text-[#ECFDF5] leading-relaxed">{String(bullRun.output_json.thesis)}</p>
          ) : (
            <p className="text-sm text-[#ECFDF5] leading-relaxed">
              {run?.professional_report?.bull_thesis || 'Run live research to populate independent Bull thesis.'}
            </p>
          )}
          <div className="space-y-2 pt-2 border-t border-[#5EEAD4]/10">
            <p className="text-xs font-medium text-[#99B8AE]">Bullish Claims & Verification</p>
            {claims
              .filter((c) => c.agent_role === 'BULL_ANALYST' || c.stance === 'BULLISH')
              .map((c) => (
                <div key={c.id} className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-medium text-[#5EEAD4]">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {c.verification_status}
                    </span>
                    <span className="font-mono-num text-[#99B8AE]">{c.source_document_id || 'Unattributed'}</span>
                  </div>
                  <p className="text-sm text-[#ECFDF5]">{c.claim_text}</p>
                </div>
              ))}
          </div>
        </div>

        <div className="p-6 rounded-xl bg-[#10231D] border border-[#F59E0B]/30 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#F59E0B]">Bear Analyst Thesis</h2>
            <span className="text-xs font-mono-num text-[#99B8AE]">
              {bearRun ? `${bearRun.status} · ${bearRun.provider}` : 'Baseline Seed'}
            </span>
          </div>
          {bearRun?.output_json?.thesis ? (
            <p className="text-sm text-[#ECFDF5] leading-relaxed">{String(bearRun.output_json.thesis)}</p>
          ) : (
            <p className="text-sm text-[#ECFDF5] leading-relaxed">
              {run?.professional_report?.bear_thesis || 'Run live research to populate independent Bear thesis.'}
            </p>
          )}
          <div className="space-y-2 pt-2 border-t border-[#5EEAD4]/10">
            <p className="text-xs font-medium text-[#99B8AE]">Bearish Claims & Verification</p>
            {claims
              .filter((c) => c.agent_role === 'BEAR_ANALYST' || c.stance === 'BEARISH')
              .map((c) => {
                const passed = c.verification_status === 'VERIFIED' || c.verification_status === 'PARTIALLY_SUPPORTED';
                return (
                  <div key={c.id} className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          passed ? 'text-[#5EEAD4]' : 'text-[#F87171]'
                        }`}
                      >
                        {passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {c.verification_status}
                      </span>
                      <span className="font-mono-num text-[#99B8AE]">{c.source_document_id || 'Unattributed'}</span>
                    </div>
                    <p className="text-sm text-[#ECFDF5]">{c.claim_text}</p>
                    {!passed && <p className="text-xs text-[#F87171]">{c.verification_notes}</p>}
                  </div>
                );
              })}
          </div>
        </div>
      </div>

      {/* Verification Gate & CRO Judge Conclusion */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-3">
          <h3 className="text-base font-semibold text-[#ECFDF5]">Verification Agent Gate</h3>
          <p className="text-xs text-[#99B8AE]">
            Deterministic substring & numerical audit before Judge synthesis
          </p>
          <div className="grid grid-cols-3 gap-3 text-center pt-2">
            <div className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10">
              <span className="block text-xs text-[#99B8AE]">Total Claims</span>
              <span className="text-lg font-mono-num font-semibold text-[#ECFDF5]">{claims.length}</span>
            </div>
            <div className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10">
              <span className="block text-xs text-[#99B8AE]">Accepted</span>
              <span className="text-lg font-mono-num font-semibold text-[#5EEAD4]">
                {claims.filter((c) => c.verification_status === 'VERIFIED' || c.verification_status === 'PARTIALLY_SUPPORTED').length}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10">
              <span className="block text-xs text-[#99B8AE]">Rejected</span>
              <span className="text-lg font-mono-num font-semibold text-[#F87171]">
                {claims.filter((c) => c.verification_status !== 'VERIFIED' && c.verification_status !== 'PARTIALLY_SUPPORTED').length}
              </span>
            </div>
          </div>
          {verifierRun && (
            <p className="text-xs text-[#99B8AE]">
              Quarantined documents blocked: {String(verifierRun.output_json?.quarantined_docs_blocked ?? 0)}
            </p>
          )}
        </div>

        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#ECFDF5]">Chief Research Officer / Judge Synthesis</h3>
            <FileText className="w-4 h-4 text-[#5EEAD4]" aria-hidden="true" />
          </div>
          <p className="text-sm text-[#ECFDF5]/90 leading-relaxed">
            {run?.executive_summary || 'Pending Judge synthesis.'}
          </p>
          {judgeRun && (
            <p className="text-xs font-mono-num text-[#99B8AE]">
              Model: {judgeRun.provider} / {judgeRun.model} · Latency {judgeRun.latency_ms} ms · Tokens {judgeRun.token_usage}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
