import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Download, Printer, ShieldAlert, XCircle } from 'lucide-react';
import type {
  CompanyRecord,
  PaperTradeRecord,
  PortfolioConfig,
  PortfolioMetrics,
  PortfolioPosition,
  RiskCheckRecord,
} from '../shared/types';
import { downloadCsv, downloadPdfReport } from '../utils/exportUtils';

interface PaperPortfolioProps {
  companies: CompanyRecord[];
  positions: PortfolioPosition[];
  metrics: PortfolioMetrics;
  config: PortfolioConfig;
  trades: PaperTradeRecord[];
  onSubmitTrade: (payload: {
    company_code: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    rationale: string;
  }) => Promise<{ status: string; risk_check: { summary: string; violations: string[] } }>;
}

export const PaperPortfolioView: React.FC<PaperPortfolioProps> = ({
  companies,
  positions,
  metrics,
  config,
  trades,
  onSubmitTrade,
}) => {
  const [companyCode, setCompanyCode] = useState(companies[0]?.code || 'RELIANCE.NS');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantity, setQuantity] = useState('50');
  const [rationale, setRationale] = useState('Research-backed tactical allocation');
  const [tradeFeedback, setTradeFeedback] = useState<{ accepted: boolean; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectedCompany = companies.find((c) => c.code === companyCode);
  const estimatedOrderVal = (Number(quantity) || 0) * (selectedCompany?.metrics.current_price_scaled || 0);

  const handleOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setTradeFeedback(null);
    try {
      const res = await onSubmitTrade({
        company_code: companyCode,
        side,
        quantity: Number(quantity),
        rationale,
      });
      setTradeFeedback({
        accepted: res.status === 'ACCEPTED',
        message: res.risk_check.summary,
      });
    } catch (err) {
      setTradeFeedback({
        accepted: false,
        message: err instanceof Error ? err.message : 'Order failed',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportHoldingsCsv = () => {
    downloadCsv(
      'prooffolio_paper_holdings.csv',
      ['Company', 'Sector', 'Quantity', 'Avg Cost', 'Current Price', 'Market Value', 'Weight %', 'Unrealized P&L'],
      positions.map((p) => [
        p.company_code,
        p.sector,
        p.quantity,
        p.avg_cost,
        p.current_price,
        p.market_value,
        p.weight_pct,
        p.unrealized_pnl,
      ]),
      { datasetVersion: companies[0]?.dataset_version || 'live-market-feed' }
    );
  };

  const handleExportPdf = () => {
    void downloadPdfReport({
      filename: 'Paper_Portfolio_Report.pdf',
      title: 'Paper Portfolio & Risk Governance Report',
      subtitle: `Simulated virtual portfolio gated by ${config.max_position_pct}% single-stock and ${config.max_sector_pct}% sector limits.`,
      metadata: [
        { label: 'Dataset', value: companies[0]?.dataset_version || 'live-market-feed' },
        { label: 'Positions', value: String(positions.length) },
      ],
      kpis: [
        { label: 'Total Equity', value: `INR ${metrics.total_value.toLocaleString('en-IN')}` },
        { label: 'Virtual Cash', value: `INR ${metrics.cash_balance.toLocaleString('en-IN')} (${metrics.cash_reserve_pct}%)` },
        { label: 'Total Return', value: `${metrics.total_return_pct >= 0 ? '+' : ''}${metrics.total_return_pct}%` },
        { label: 'Sharpe / Max DD', value: `${metrics.sharpe_ratio} / ${metrics.max_drawdown_pct}%` },
      ],
      tables: [
        {
          title: 'Active Simulated Holdings',
          columns: ['Ticker', 'Sector', 'Qty', 'Market Value', 'Weight %', 'Unrealized P&L'],
          rows: positions.map((p) => [
            p.company_code,
            p.sector,
            p.quantity,
            `INR ${p.market_value.toLocaleString('en-IN')}`,
            `${p.weight_pct}%`,
            `${p.unrealized_pnl >= 0 ? '+' : ''}INR ${p.unrealized_pnl.toLocaleString('en-IN')} (${p.unrealized_pnl_pct}%)`,
          ]),
        },
        {
          title: 'Recent Paper Trade Ledger (Accepted & Rejected)',
          columns: ['Ticker', 'Side', 'Qty', 'Notional', 'Status / Risk Reason'],
          rows: trades.slice(0, 15).map((t) => [
            t.company_code,
            t.side,
            t.quantity,
            `INR ${t.notional_value.toLocaleString('en-IN')}`,
            t.status === 'ACCEPTED' ? 'ACCEPTED' : `REJECTED: ${t.rejection_reason || 'Risk limit breach'}`,
          ]),
        },
      ],
      assumptions: [
        `Single-stock cap ${config.max_position_pct}%, sector cap ${config.max_sector_pct}%, min cash reserve ${config.min_cash_reserve_pct}%, and max drawdown alert ${config.max_drawdown_pct}%.`,
      ],
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-[#5EEAD4]/15 pb-5 no-print">
        <div>
          <h1 className="text-2xl font-semibold text-[#ECFDF5]">Paper Portfolio</h1>
          <p className="text-sm text-[#99B8AE]">
            Simulated virtual portfolio only. Every trade is gated by deterministic {config.max_position_pct}% position and {config.max_sector_pct}% sector limits.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleExportHoldingsCsv}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#5EEAD4]/20 bg-[#10231D] hover:bg-[#173129] text-xs font-medium text-[#ECFDF5] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export Holdings CSV
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#5EEAD4]/20 bg-[#10231D] hover:bg-[#173129] text-xs font-medium text-[#ECFDF5] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Export PDF
          </button>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="p-4 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15">
          <p className="text-xs text-[#99B8AE]">Total Equity</p>
          <p className="text-lg font-mono-num font-semibold text-[#ECFDF5]">
            ₹{metrics.total_value.toLocaleString('en-IN')}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15">
          <p className="text-xs text-[#99B8AE]">Virtual Cash</p>
          <p className="text-lg font-mono-num font-semibold text-[#5EEAD4]">
            ₹{metrics.cash_balance.toLocaleString('en-IN')} ({metrics.cash_reserve_pct}%)
          </p>
        </div>
        <div className="p-4 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15">
          <p className="text-xs text-[#99B8AE]">Total Return</p>
          <p className={`text-lg font-mono-num font-semibold ${metrics.total_return_pct >= 0 ? 'text-[#5EEAD4]' : 'text-[#F87171]'}`}>
            {metrics.total_return_pct >= 0 ? '+' : ''}
            {metrics.total_return_pct}%
          </p>
        </div>
        <div className="p-4 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15">
          <p className="text-xs text-[#99B8AE]">Sharpe Ratio</p>
          <p className="text-lg font-mono-num font-semibold text-[#ECFDF5]">{metrics.sharpe_ratio}</p>
        </div>
        <div className="p-4 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15">
          <p className="text-xs text-[#99B8AE]">Max Drawdown</p>
          <p className="text-lg font-mono-num font-semibold text-[#F59E0B]">{metrics.max_drawdown_pct}%</p>
        </div>
      </div>

      {/* Trade Ticket + Holdings */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <form onSubmit={handleOrder} className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-4 no-print">
          <h2 className="text-base font-semibold text-[#ECFDF5]">Simulate Paper Order</h2>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#071411] border border-[#5EEAD4]/15">
            <button
              type="button"
              onClick={() => setSide('BUY')}
              className={`py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                side === 'BUY' ? 'bg-[#0F766E] text-[#ECFDF5]' : 'text-[#99B8AE]'
              }`}
            >
              BUY (Simulated)
            </button>
            <button
              type="button"
              onClick={() => setSide('SELL')}
              className={`py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                side === 'SELL' ? 'bg-[#F59E0B]/30 text-[#ECFDF5]' : 'text-[#99B8AE]'
              }`}
            >
              SELL (Simulated)
            </button>
          </div>

          <div className="space-y-1">
            <label htmlFor="trade-company" className="text-xs text-[#99B8AE]">Tracked Equity (NSE / Yahoo Finance)</label>
            <select
              id="trade-company"
              value={companyCode}
              onChange={(e) => setCompanyCode(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#071411] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
            >
              {companies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — ₹{c.metrics.current_price_scaled.toFixed(2)} · {c.sector}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="trade-qty" className="text-xs text-[#99B8AE]">
              Quantity (Try 350+ units to test 10% cap rejection)
            </label>
            <input
              id="trade-qty"
              type="number"
              min="1"
              step="1"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#071411] border border-[#5EEAD4]/20 text-sm font-mono-num text-[#ECFDF5]"
            />
            <p className="text-xs font-mono-num text-[#99B8AE]">
              Estimated Notional: ₹{estimatedOrderVal.toLocaleString('en-IN', { maximumFractionDigits: 0 })} (
              {((estimatedOrderVal / Math.max(metrics.total_value, 1)) * 100).toFixed(1)}% of equity)
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="trade-rationale" className="text-xs text-[#99B8AE]">Trade Rationale</label>
            <input
              id="trade-rationale"
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#071411] border border-[#5EEAD4]/20 text-sm text-[#ECFDF5]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full px-4 py-2.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-60 text-sm font-medium text-[#ECFDF5] cursor-pointer"
          >
            {submitting ? 'Checking Risk Limits...' : `Submit Simulated ${side}`}
          </button>

          {tradeFeedback && (
            <div
              role="status"
              className={`p-3 rounded-lg border text-xs ${
                tradeFeedback.accepted
                  ? 'bg-[#064E3B]/40 border-[#5EEAD4]/30 text-[#ECFDF5]'
                  : 'bg-[#EF4444]/15 border-[#F87171]/40 text-[#ECFDF5]'
              }`}
            >
              {tradeFeedback.message}
            </div>
          )}
        </form>

        {/* Holdings Table */}
        <div className="xl:col-span-2 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 overflow-hidden print-container">
          <div className="p-5 border-b border-[#5EEAD4]/15">
            <h2 className="text-base font-semibold text-[#ECFDF5]">Active Simulated Holdings</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <caption className="sr-only">
                Active simulated portfolio holdings, market values, weights, and unrealized P&L
              </caption>
              <thead>
                <tr className="border-b border-[#5EEAD4]/15 text-xs text-[#99B8AE]">
                  <th scope="col" className="py-3 px-4 font-medium">Company</th>
                  <th scope="col" className="py-3 px-4 font-medium">Sector</th>
                  <th scope="col" className="py-3 px-4 font-medium text-right">Qty</th>
                  <th scope="col" className="py-3 px-4 font-medium text-right">Market Value</th>
                  <th scope="col" className="py-3 px-4 font-medium text-right">Weight</th>
                  <th scope="col" className="py-3 px-4 font-medium text-right">Unrealized P&L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#5EEAD4]/10 text-sm">
                {positions.map((pos) => (
                  <tr key={pos.id}>
                    <td className="py-3 px-4 font-semibold text-[#ECFDF5]">{pos.company_code}</td>
                    <td className="py-3 px-4 text-[#99B8AE]">{pos.sector}</td>
                    <td className="py-3 px-4 text-right font-mono-num">{pos.quantity}</td>
                    <td className="py-3 px-4 text-right font-mono-num">
                      ₹{pos.market_value.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-[#5EEAD4]">
                      {pos.weight_pct}%
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono-num ${
                        pos.unrealized_pnl >= 0 ? 'text-[#5EEAD4]' : 'text-[#F87171]'
                      }`}
                    >
                      {pos.unrealized_pnl >= 0 ? '+' : ''}₹{pos.unrealized_pnl.toLocaleString('en-IN')} (
                      {pos.unrealized_pnl_pct}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Trade History */}
          <div className="p-5 border-t border-[#5EEAD4]/15 space-y-3">
            <h3 className="text-sm font-semibold text-[#ECFDF5]">Recent Paper Trade Ledger (Accepted & Rejected)</h3>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {trades.slice(0, 8).map((t) => (
                <div
                  key={t.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 p-3 rounded-lg bg-[#071411] border border-[#5EEAD4]/10 text-xs"
                >
                  <div className="flex items-center gap-2">
                    {t.status === 'ACCEPTED' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#5EEAD4]" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-[#F87171]" aria-hidden="true" />
                    )}
                    <span className="font-semibold text-[#ECFDF5]">
                      {t.side} {t.quantity} × {t.company_code}
                    </span>
                    <span className="font-mono-num text-[#99B8AE]">
                      (₹{t.notional_value.toLocaleString('en-IN')})
                    </span>
                  </div>
                  <span className={t.status === 'ACCEPTED' ? 'text-[#5EEAD4]' : 'text-[#F87171]'}>
                    {t.status === 'ACCEPTED' ? 'ACCEPTED' : t.rejection_reason}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface RiskManagementProps {
  config: PortfolioConfig;
  metrics: PortfolioMetrics;
  checks: RiskCheckRecord[];
  onRunStressTest: (shockPct: number) => Promise<{
    pre_shock_value: number;
    post_shock_value: number;
    portfolio_impact_pct: number;
    breaches_drawdown_limit: boolean;
  }>;
}

export const RiskManagementView: React.FC<RiskManagementProps> = ({
  config,
  metrics,
  checks,
  onRunStressTest,
}) => {
  const [shockPct, setShockPct] = useState('-15');
  const [stressResult, setStressResult] = useState<{
    pre_shock_value: number;
    post_shock_value: number;
    portfolio_impact_pct: number;
    breaches_drawdown_limit: boolean;
  } | null>(null);

  const handleStress = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onRunStressTest(Number(shockPct));
    setStressResult(res);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#5EEAD4]/15 pb-5">
        <h1 className="text-2xl font-semibold text-[#ECFDF5]">Risk Management</h1>
        <p className="text-sm text-[#99B8AE]">
          Deterministic portfolio constraints enforced in server code. AI agents cannot override concentration or drawdown limits.
        </p>
      </div>

      {/* Constraints & Sector Exposure Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-4">
          <h2 className="text-base font-semibold text-[#ECFDF5]">Sector Exposure vs {config.max_sector_pct}% Cap</h2>
          <div className="h-56 w-full" role="img" aria-label="Sector exposure bar chart against portfolio limit">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.sector_exposures} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(94,234,212,0.08)" />
                <XAxis type="number" domain={[0, Math.max(30, config.max_sector_pct + 5)]} stroke="#99B8AE" fontSize={11} unit="%" />
                <YAxis type="category" dataKey="sector" stroke="#99B8AE" fontSize={11} width={140} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#071411',
                    borderColor: 'rgba(94,234,212,0.2)',
                    color: '#ECFDF5',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="weight_pct" name="Exposure %" fill="#0D9488" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <form onSubmit={handleStress} className="p-6 rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 space-y-4">
          <h2 className="text-base font-semibold text-[#ECFDF5]">Deterministic Portfolio Stress Test</h2>
          <p className="text-xs text-[#99B8AE]">
            Simulate an instantaneous market drawdown shock across all invested positions against the {config.max_drawdown_pct}% drawdown circuit breaker.
          </p>
          <div className="flex items-end gap-3">
            <div className="flex-1 space-y-1">
              <label htmlFor="stress-shock" className="text-xs text-[#99B8AE]">Equity Shock (%)</label>
              <input
                id="stress-shock"
                type="number"
                min="-90"
                max="50"
                value={shockPct}
                onChange={(e) => setShockPct(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#071411] border border-[#5EEAD4]/20 text-sm font-mono-num text-[#ECFDF5]"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-sm font-medium text-[#ECFDF5] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Run Stress Test
            </button>
          </div>

          {stressResult && (
            <div className="p-4 rounded-lg bg-[#071411] border border-[#5EEAD4]/20 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#99B8AE]">Projected Portfolio Impact</span>
                <span className="font-mono-num font-semibold text-[#F59E0B]">
                  {stressResult.portfolio_impact_pct}%
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#99B8AE]">Post-Shock Valuation</span>
                <span className="font-mono-num text-[#ECFDF5]">
                  ₹{stressResult.post_shock_value.toLocaleString('en-IN')}
                </span>
              </div>
              <p className={stressResult.breaches_drawdown_limit ? 'text-[#F87171]' : 'text-[#5EEAD4]'}>
                {stressResult.breaches_drawdown_limit
                  ? `ALERT: Drawdown breaches ${config.max_drawdown_pct}% demonstration threshold.`
                  : `PASS: Cash buffer preserves portfolio within ${config.max_drawdown_pct}% threshold.`}
              </p>
            </div>
          )}
        </form>
      </div>

      {/* Deterministic Risk Check Log */}
      <div className="rounded-xl bg-[#10231D] border border-[#5EEAD4]/15 overflow-hidden">
        <div className="p-5 border-b border-[#5EEAD4]/15">
          <h2 className="text-base font-semibold text-[#ECFDF5]">Deterministic Risk Check Audit</h2>
        </div>
        <div className="divide-y divide-[#5EEAD4]/10">
          {checks.map((chk) => (
            <div key={chk.id} className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-2 text-sm">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className={`inline-flex items-center gap-1 font-semibold ${chk.passed ? 'text-[#5EEAD4]' : 'text-[#F87171]'}`}>
                    {chk.passed ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> : <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />}
                    {chk.passed ? 'PASSED' : 'REJECTED'}
                  </span>
                  <span className="font-mono-num text-[#99B8AE]">
                    {chk.check_type} · {chk.company_code || 'PORTFOLIO'}
                  </span>
                </div>
                <p className="text-[#ECFDF5]/90">{chk.summary}</p>
              </div>
              <span className="text-xs font-mono-num text-[#99B8AE] shrink-0">
                {new Date(chk.created_at).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
