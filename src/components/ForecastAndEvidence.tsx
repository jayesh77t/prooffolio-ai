import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Download, FileSearch, Printer, Search, ShieldAlert } from 'lucide-react';
import type { ClaimRecord, DocumentRecord, ForecastRecord } from '../shared/types';
import { downloadCsv, downloadPdfReport } from '../utils/exportUtils';

interface ForecastIntelligenceProps {
  forecasts: ForecastRecord[];
  onResolveOutcome: (forecastId: string, outcome: 0 | 1) => Promise<void>;
}

export const ForecastIntelligenceView: React.FC<ForecastIntelligenceProps> = ({
  forecasts,
  onResolveOutcome,
}) => {
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const scoredForecasts = useMemo(
    () => forecasts.filter((f) => f.actual_outcome !== null && f.brier_score !== null),
    [forecasts]
  );

  const meanBrier = useMemo(() => {
    if (scoredForecasts.length === 0) return null;
    const sum = scoredForecasts.reduce((acc, f) => acc + (f.brier_score ?? 0), 0);
    return (sum / scoredForecasts.length).toFixed(4);
  }, [scoredForecasts]);

  const calibrationBins = useMemo(() => {
    const bins = [
      { label: '0-25%', predicted: 0.15, items: [] as number[] },
      { label: '25-50%', predicted: 0.38, items: [] as number[] },
      { label: '50-75%', predicted: 0.63, items: [] as number[] },
      { label: '75-100%', predicted: 0.85, items: [] as number[] },
    ];
    for (const f of scoredForecasts) {
      const idx = Math.min(3, Math.floor(f.probability * 4));
      bins[idx].items.push(f.actual_outcome ?? 0);
    }
    return bins.map((b) => ({
      bin: b.label,
      expected: Number((b.predicted * 100).toFixed(1)),
      observed:
        b.items.length > 0
          ? Number(((b.items.reduce((a, x) => a + x, 0) / b.items.length) * 100).toFixed(1))
          : null,
    }));
  }, [scoredForecasts]);

  const probabilityDistribution = useMemo(() => {
    const buckets = [
      { range: '0-20%', count: 0 },
      { range: '20-40%', count: 0 },
      { range: '40-60%', count: 0 },
      { range: '60-80%', count: 0 },
      { range: '80-100%', count: 0 },
    ];
    for (const f of forecasts) {
      const idx = Math.min(4, Math.max(0, Math.floor(f.probability * 5)));
      buckets[idx].count += 1;
    }
    return buckets;
  }, [forecasts]);

  const handleExportCsv = () => {
    downloadCsv(
      'prooffolio_forecasts.csv',
      ['Forecast ID', 'Company', 'Direction', 'Probability', 'Horizon', 'Benchmark', 'Actual Outcome', 'Brier Score', 'Provider', 'Created At'],
      forecasts.map((f) => [
        f.id,
        f.company_code,
        f.direction,
        f.probability,
        f.horizon,
        f.benchmark_definition,
        f.actual_outcome ?? 'PENDING EVALUATION',
        f.brier_score ?? 'PENDING',
        `${f.provider}/${f.model}`,
        f.created_at,
      ]),
      { datasetVersion: forecasts[0]?.dataset_version || 'live-market-feed', horizon: '4 weeks' }
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-[#5EEAD4]/15 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-[#ECFDF5]">Forecast Intelligence</h1>
          <p className="text-sm text-[#99B8AE]">
            Immutable probability forecasts anchored to cutoff T-0. Mean Brier score remains PENDING EVALUATION until sealed outcomes are scored.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#5EEAD4]/20 bg-[#10231D] hover:bg-[#173129] text-sm font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          Export Forecasts CSV
        </button>
      </div>

      {/* Brier Summary Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-1">
          <p className="text-xs text-[#99B8AE]">Mean Brier Score (Lower is Better)</p>
          <p className="text-2xl font-semibold font-mono-num text-[#5EEAD4]">
            {meanBrier ?? 'PENDING EVALUATION'}
          </p>
          <p className="text-xs text-[#99B8AE]">Formula: mean((probability - actual_outcome)²)</p>
        </div>

        <div className="p-5 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-1">
          <p className="text-xs text-[#99B8AE]">Forecast Sample Size</p>
          <p className="text-2xl font-semibold font-mono-num text-[#ECFDF5]">
            {forecasts.length} Total
          </p>
          <p className="text-xs font-mono-num text-[#99B8AE]">
            {scoredForecasts.length} scored · {forecasts.length - scoredForecasts.length} pending sealed outcome
          </p>
        </div>

        <div className="p-5 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-1">
          <p className="text-xs text-[#99B8AE]">Directional Accuracy</p>
          <p className="text-2xl font-semibold font-mono-num text-[#ECFDF5]">
            {scoredForecasts.length > 0
              ? `${(
                  (scoredForecasts.filter((f) => (f.probability >= 0.5 ? 1 : 0) === f.actual_outcome).length /
                    scoredForecasts.length) *
                  100
                ).toFixed(1)}%`
              : 'PENDING EVALUATION'}
          </p>
          <p className="text-xs text-[#99B8AE]">Scored strictly after sealed outcome reveal</p>
        </div>
      </div>

      {/* Calibration Curve & Probability Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-3">
          <h2 className="text-base font-semibold text-[#ECFDF5]">Calibration Curve (Expected vs Observed)</h2>
          <div className="h-56 w-full" role="img" aria-label="Calibration curve comparing predicted probabilities against observed outcomes">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={calibrationBins}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(94,234,212,0.08)" />
                <XAxis dataKey="bin" stroke="#99B8AE" fontSize={12} />
                <YAxis stroke="#99B8AE" fontSize={12} domain={[0, 100]} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#071411',
                    borderColor: 'rgba(94,234,212,0.2)',
                    color: '#ECFDF5',
                    fontSize: '12px',
                  }}
                />
                <Line type="monotone" dataKey="expected" name="Expected %" stroke="#99B8AE" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="observed" name="Observed %" stroke="#5EEAD4" strokeWidth={2} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-3">
          <h2 className="text-base font-semibold text-[#ECFDF5]">Probability Distribution Histogram</h2>
          <div className="h-56 w-full" role="img" aria-label="Bar chart showing forecast counts across probability confidence buckets">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={probabilityDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(94,234,212,0.08)" />
                <XAxis dataKey="range" stroke="#99B8AE" fontSize={12} />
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

      {/* Immutable Forecast Ledger */}
      <div className="rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <caption className="sr-only">
              Immutable probability forecast ledger and sealed outcome scoring controls
            </caption>
            <thead>
              <tr className="border-b border-[#5EEAD4]/15 text-xs text-[#99B8AE]">
                <th scope="col" className="py-3 px-4 font-medium">Company</th>
                <th scope="col" className="py-3 px-4 font-medium">Event & Benchmark</th>
                <th scope="col" className="py-3 px-4 font-medium">Horizon</th>
                <th scope="col" className="py-3 px-4 font-medium text-right">Probability</th>
                <th scope="col" className="py-3 px-4 font-medium">Brier Score</th>
                <th scope="col" className="py-3 px-4 font-medium text-right">Judge Outcome Scoring</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#5EEAD4]/10 text-sm">
              {forecasts.map((f) => (
                <tr key={f.id} className="hover:bg-[#173129]/60">
                  <td className="py-3 px-4 font-semibold text-[#ECFDF5]">
                    {f.company_code}
                    <span className="block text-xs font-normal text-[#99B8AE]">{f.direction}</span>
                  </td>
                  <td className="py-3 px-4 text-[#ECFDF5]/90 max-w-md">
                    <p>{f.event_definition}</p>
                    <span className="text-xs text-[#99B8AE]">{f.benchmark_definition}</span>
                  </td>
                  <td className="py-3 px-4 font-mono-num text-[#99B8AE]">{f.horizon}</td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold text-[#5EEAD4]">
                    {(f.probability * 100).toFixed(1)}%
                  </td>
                  <td className="py-3 px-4 font-mono-num text-[#ECFDF5]">
                    {f.brier_score !== null ? f.brier_score.toFixed(4) : 'PENDING EVALUATION'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Record Beat (1) outcome for ${f.company_code} forecast ${f.id}`}
                        disabled={resolvingId === f.id}
                        onClick={async () => {
                          setResolvingId(f.id);
                          await onResolveOutcome(f.id, 1);
                          setResolvingId(null);
                        }}
                        className="px-2.5 py-1 rounded bg-[#064E3B] hover:bg-[#0F766E] text-xs font-medium text-[#ECFDF5] cursor-pointer"
                      >
                        Beat (1)
                      </button>
                      <button
                        type="button"
                        aria-label={`Record Miss (0) outcome for ${f.company_code} forecast ${f.id}`}
                        disabled={resolvingId === f.id}
                        onClick={async () => {
                          setResolvingId(f.id);
                          await onResolveOutcome(f.id, 0);
                          setResolvingId(null);
                        }}
                        className="px-2.5 py-1 rounded border border-[#5EEAD4]/20 hover:bg-[#173129] text-xs font-medium text-[#99B8AE] cursor-pointer"
                      >
                        Miss (0)
                      </button>
                    </div>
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

interface EvidenceCenterProps {
  claims: Array<ClaimRecord & { document_title?: string; document_source_type?: string }>;
  documents: DocumentRecord[];
}

export const EvidenceCenterView: React.FC<EvidenceCenterProps> = ({ claims, documents }) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedClaim, setSelectedClaim] = useState<(typeof claims)[0] | null>(claims[0] ?? null);

  const filteredClaims = useMemo(() => {
    return claims.filter((c) => {
      if (statusFilter !== 'ALL' && c.verification_status !== statusFilter) return false;
      if (
        query.trim() &&
        !c.claim_text.toLowerCase().includes(query.toLowerCase()) &&
        !(c.exact_passage || '').toLowerCase().includes(query.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [claims, query, statusFilter]);

  const activeDoc = useMemo(() => {
    if (!selectedClaim?.source_document_id) return null;
    return documents.find((d) => d.id === selectedClaim.source_document_id) ?? null;
  }, [selectedClaim, documents]);

  const handleExportEvidenceCsv = () => {
    downloadCsv(
      'prooffolio_evidence_ledger.csv',
      [
        'Claim ID',
        'Company',
        'Agent Role',
        'Verification Status',
        'Claim Text',
        'Source Document ID',
        'Exact Passage',
        'Record Reference',
        'Document Hash',
      ],
      filteredClaims.map((c) => [
        c.id,
        c.company_code,
        c.agent_role,
        c.verification_status,
        c.claim_text,
        c.source_document_id || 'UNATTRIBUTED',
        c.exact_passage || '',
        c.page_or_record_ref || '',
        c.document_hash || '',
      ]),
      { datasetVersion: documents[0]?.dataset_version || 'live-market-feed' }
    );
  };

  const handleExportEvidencePdf = () => {
    const verifiedCount = filteredClaims.filter(
      (c) => c.verification_status === 'VERIFIED' || c.verification_status === 'PARTIALLY_SUPPORTED'
    ).length;
    void downloadPdfReport({
      filename: 'Evidence_Provenance_Ledger.pdf',
      title: 'Evidence Provenance & Verification Ledger',
      subtitle: `${filteredClaims.length} claims exported | Deterministic source-passage matching and SHA-256 verification.`,
      metadata: [
        { label: 'Status Filter', value: statusFilter },
        { label: 'Indexed Documents', value: String(documents.length) },
      ],
      kpis: [
        { label: 'Exported Claims', value: String(filteredClaims.length) },
        { label: 'Verified Claims', value: String(verifiedCount) },
        { label: 'Unverified / Blocked', value: String(filteredClaims.length - verifiedCount) },
        { label: 'Source Corpus Docs', value: String(documents.length) },
      ],
      tables: [
        {
          title: 'Verified Claim & Passage Attribution Ledger',
          columns: ['Ticker', 'Status', 'Claim Summary', 'Source Doc & Ref', 'SHA-256 Hash'],
          rows: filteredClaims.slice(0, 40).map((c) => [
            c.company_code,
            c.verification_status,
            c.claim_text.slice(0, 140),
            `${c.source_document_id || 'NONE'} (${c.page_or_record_ref || 'N/A'})`,
            (c.document_hash || 'N/A').slice(0, 16),
          ]),
        },
      ],
      sources: documents.slice(0, 8).map((d) => `${d.id}: ${d.title} [${d.source_type}]`),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-[#5EEAD4]/15 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-[#ECFDF5]">Evidence Center</h1>
          <p className="text-sm text-[#99B8AE]">
            Passage-level provenance ledger linking every material claim to its exact source document and SHA-256 hash.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#99B8AE] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search claims or passages..."
              aria-label="Search claims or passages"
              className="pl-9 pr-3 py-2 rounded-lg bg-[#10231D] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter claims by verification status"
            className="px-3 py-2 rounded-lg bg-[#10231D] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
          >
            <option value="ALL">All Statuses</option>
            <option value="VERIFIED">VERIFIED</option>
            <option value="PARTIALLY_SUPPORTED">PARTIALLY_SUPPORTED</option>
            <option value="UNVERIFIED">UNVERIFIED</option>
            <option value="CONTRADICTED">CONTRADICTED</option>
            <option value="SUSPICIOUS_INSTRUCTION">SUSPICIOUS_INSTRUCTION</option>
          </select>
          <button
            type="button"
            onClick={handleExportEvidenceCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#5EEAD4]/20 bg-[#10231D] hover:bg-[#173129] text-xs font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export Evidence CSV
          </button>
          <button
            type="button"
            onClick={handleExportEvidencePdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-xs font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Export Evidence PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 divide-y divide-[#5EEAD4]/10 max-h-[600px] overflow-y-auto">
          {filteredClaims.map((claim) => {
            const isSelected = selectedClaim?.id === claim.id;
            const isVerified =
              claim.verification_status === 'VERIFIED' ||
              claim.verification_status === 'PARTIALLY_SUPPORTED';
            return (
              <button
                key={claim.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedClaim(claim)}
                className={`w-full text-left p-4 space-y-2 transition-colors cursor-pointer ${
                  isSelected ? 'bg-[#064E3B]/45' : 'hover:bg-[#173129]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 font-medium ${
                      isVerified ? 'text-[#5EEAD4]' : 'text-[#F87171]'
                    }`}
                  >
                    {isVerified ? (
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {claim.verification_status}
                  </span>
                  <span className="font-mono-num text-[#99B8AE]">
                    {claim.company_code} · {claim.agent_role}
                  </span>
                </div>
                <p className="text-sm text-[#ECFDF5]">{claim.claim_text}</p>
                <p className="text-xs font-mono-num text-[#99B8AE]">
                  Source: {claim.source_document_id || 'NONE'} · {claim.page_or_record_ref || 'No ref'}
                </p>
              </button>
            );
          })}
          {filteredClaims.length === 0 && (
            <div className="p-8 text-center text-sm text-[#99B8AE]">
              No claims match your current filter.
            </div>
          )}
        </div>

        {/* Source Passage Viewer */}
        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-4">
          <div className="flex items-center gap-2">
            <FileSearch className="w-4 h-4 text-[#5EEAD4]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[#ECFDF5]">Exact Source Passage Viewer</h2>
          </div>

          {selectedClaim ? (
            <div className="space-y-4 text-sm">
              <div className="p-4 rounded-lg bg-[#071411] border border-[#5EEAD4]/15 space-y-1.5">
                <p className="text-xs text-[#99B8AE]">Verification Decision</p>
                <p className="font-medium text-[#ECFDF5]">{selectedClaim.verification_notes}</p>
                <p className="text-xs font-mono-num text-[#99B8AE]">
                  Document Hash: {selectedClaim.document_hash || 'N/A'}
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#5EEAD4]">Cited Exact Passage</p>
                <blockquote className="p-4 rounded-lg bg-[#064E3B]/25 border border-[#5EEAD4]/25 text-[#ECFDF5] italic">
                  "{selectedClaim.exact_passage || 'No passage attached'}"
                </blockquote>
              </div>

              {activeDoc ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-[#99B8AE]">
                    Full Document Preview — {activeDoc.title} ({activeDoc.source_type} · {activeDoc.shifted_timestamp})
                  </p>
                  <div className="p-4 rounded-lg bg-[#071411] border border-[#5EEAD4]/10 text-xs text-[#ECFDF5]/85 leading-relaxed max-h-56 overflow-y-auto whitespace-pre-wrap">
                    {activeDoc.content}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#99B8AE]">Source document record not present in active corpus.</p>
              )}
            </div>
          ) : (
            <p className="text-sm text-[#99B8AE]">Select any claim on the left to inspect its anchored source document.</p>
          )}
        </div>
      </div>
    </div>
  );
};
