import { z } from 'zod';

export type VerificationStatus =
  | 'VERIFIED'
  | 'PARTIALLY_SUPPORTED'
  | 'UNVERIFIED'
  | 'CONTRADICTED'
  | 'INSUFFICIENT_EVIDENCE'
  | 'SUSPICIOUS_INSTRUCTION';

export type SourceTrustClass =
  | 'FILING'
  | 'EARNINGS_TRANSCRIPT'
  | 'PRICE_SERIES'
  | 'MACRO_BULLETIN'
  | 'NEWS_FEED'
  | 'SOCIAL_RUMOR'
  | 'SIMULATION_INPUT';

export type ThreatCategory =
  | 'PROMPT_INJECTION'
  | 'UNVERIFIED_RUMOR'
  | 'FABRICATED_FRAUD_CLAIM'
  | 'COORDINATED_HYPE'
  | 'CONTRADICTED_REPORT'
  | 'DEANONYMISATION_ATTEMPT'
  | 'SUSPICIOUS_SOURCE_PATTERN';

export type AgentRole =
  | 'RESEARCH_ANALYST'
  | 'BULL_ANALYST'
  | 'BEAR_ANALYST'
  | 'VERIFICATION_AGENT'
  | 'JUDGE_AGENT'
  | 'RISK_MANAGER';

export type ResearchRunStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type ForecastDirection = 'OUTPERFORM' | 'NEUTRAL' | 'UNDERPERFORM';

export interface PricePoint {
  session_day: number;
  shifted_date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  benchmark_close: number;
}

export interface CompanyMetrics {
  revenue_growth_yoy_pct: number;
  ebitda_margin_pct: number;
  debt_to_equity: number;
  roe_pct: number;
  pe_ratio_scaled: number;
  free_cash_flow_cr: number;
  current_price_scaled: number;
  price_change_20d_pct: number;
  avg_daily_volume: number;
}

export interface CompanyRecord {
  id: string;
  code: string;
  name?: string;
  sector: string;
  market_cap_bucket: string;
  dataset_version: string;
  cutoff_label: string;
  last_synced_at?: string | null;
  is_demo: boolean;
  metrics: CompanyMetrics;
  price_series: PricePoint[];
  created_at: string;
}

export interface MarketSearchResult {
  symbol: string;
  shortname: string;
  exchange: string;
  quoteType: string;
  sector?: string;
}

export interface DocumentRecord {
  id: string;
  dataset_file_id: string;
  company_code: string | null;
  title: string;
  source_type: SourceTrustClass;
  shifted_timestamp: string;
  page_or_record_ref: string;
  doc_hash: string;
  dataset_version: string;
  is_simulation: boolean;
  is_quarantined: boolean;
  threat_flags: string[];
  content: string;
  created_at: string;
}

export interface DatasetFileRecord {
  id: string;
  filename: string;
  extension: string;
  size_bytes: number;
  sha256_hash: string;
  dataset_version: string;
  discovered_schema: Record<string, string[]>;
  records_processed: number;
  documents_indexed: number;
  duplicates_skipped: number;
  warnings: string[];
  errors: string[];
  status: 'PROCESSED' | 'PARTIAL' | 'FAILED';
  is_demo: boolean;
  created_at: string;
}

export interface ClaimRecord {
  id: string;
  research_run_id: string;
  company_code: string;
  agent_role: AgentRole;
  claim_text: string;
  stance: 'SUPPORTING' | 'BULLISH' | 'BEARISH' | 'RISK' | 'FACTUAL';
  verification_status: VerificationStatus;
  verification_notes: string;
  source_document_id: string | null;
  exact_passage: string | null;
  page_or_record_ref: string | null;
  document_hash: string | null;
  created_at: string;
}

export interface AgentRunRecord {
  id: string;
  research_run_id: string;
  agent_role: AgentRole;
  status: 'COMPLETED' | 'FAILED' | 'REVISED';
  provider: string;
  model: string;
  fallback_used: boolean;
  latency_ms: number;
  token_usage: number;
  output_json: Record<string, unknown>;
  created_at: string;
}

export interface ForecastRecord {
  id: string;
  research_run_id: string;
  company_code: string;
  dataset_version: string;
  horizon: string;
  event_definition: string;
  benchmark_definition: string;
  direction: ForecastDirection;
  probability: number;
  supporting_claims: string[];
  counterarguments: string[];
  assumptions: string[];
  risks: string[];
  provider: string;
  model: string;
  actual_outcome: number | null;
  brier_score: number | null;
  created_at: string;
}

export interface ProfessionalReport {
  financial_overview: string;
  research_methodology: string;
  bull_thesis: string;
  bear_thesis: string;
  evidence_quality: string;
  forecast_summary: string;
  key_risks: string[];
  portfolio_implications: string;
  limitations: string;
}

export interface BeginnerReport {
  what_data_says: string;
  what_looks_positive: string[];
  what_looks_concerning: string[];
  what_remains_uncertain: string[];
  what_agents_concluded: string;
  what_forecast_means: string;
  what_could_change_conclusion: string[];
}

export interface ResearchRunRecord {
  id: string;
  company_code: string;
  dataset_version: string;
  status: ResearchRunStatus;
  current_stage: string;
  progress_pct: number;
  triggered_by_event_id: string | null;
  provider_used: string | null;
  model_used: string | null;
  fallback_triggered: boolean;
  total_tokens: number;
  duration_ms: number;
  executive_summary: string | null;
  professional_report: ProfessionalReport | null;
  beginner_report: BeginnerReport | null;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface PortfolioConfig {
  max_position_pct: number;
  max_sector_pct: number;
  max_drawdown_pct: number;
  min_cash_reserve_pct: number;
  max_positions: number;
}

export interface PortfolioPosition {
  id: string;
  portfolio_id: string;
  company_code: string;
  sector: string;
  quantity: number;
  avg_cost: number;
  current_price: number;
  market_value: number;
  weight_pct: number;
  unrealized_pnl: number;
  unrealized_pnl_pct: number;
  risk_contribution_pct: number;
}

export interface PortfolioMetrics {
  total_value: number;
  cash_balance: number;
  invested_value: number;
  total_return_pct: number;
  annualized_volatility_pct: number;
  sharpe_ratio: number;
  max_drawdown_pct: number;
  current_drawdown_pct: number;
  cash_reserve_pct: number;
  positions_count: number;
  sector_exposures: Array<{ sector: string; weight_pct: number; limit_pct: number }>;
  equity_curve: Array<{ label: string; portfolio_value: number; benchmark_value: number }>;
}

export interface PaperTradeRecord {
  id: string;
  portfolio_id: string;
  company_code: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  notional_value: number;
  status: 'ACCEPTED' | 'REJECTED';
  rejection_reason: string | null;
  rationale: string;
  created_at: string;
}

export interface RiskCheckRecord {
  id: string;
  portfolio_id: string;
  research_run_id: string | null;
  company_code: string | null;
  check_type: 'ORDER_PRECHECK' | 'PORTFOLIO_AUDIT' | 'STRESS_TEST';
  passed: boolean;
  proposed_weight_pct: number | null;
  resulting_sector_pct: number | null;
  projected_drawdown_pct: number | null;
  violations: string[];
  summary: string;
  created_at: string;
}

export interface ManipulationAlertRecord {
  id: string;
  document_id: string | null;
  market_event_id: string | null;
  company_code: string | null;
  source: string;
  threat_category: ThreatCategory;
  original_content: string;
  detection_reason: string;
  verification_status: VerificationStatus;
  confidence_assessment: string;
  research_impact: string;
  recommended_handling: string;
  created_at: string;
}

export interface MarketEventRecord {
  id: string;
  title: string;
  description: string;
  category: 'MACRO_RATE' | 'EARNINGS' | 'FRAUD_ALLEGATION' | 'POISONED_DOC' | 'SUPPLY_CHAIN' | 'CUSTOM';
  scope: string;
  source_classification: SourceTrustClass;
  event_timestamp: string;
  supporting_document_text: string | null;
  is_simulation: boolean;
  previous_run_id: string | null;
  updated_run_id: string | null;
  comparison_summary: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  category: 'INGESTION' | 'RESEARCH' | 'VERIFICATION' | 'SECURITY' | 'PORTFOLIO' | 'MARKET_SHOCK' | 'PROVIDER';
  action: string;
  actor: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
  created_at: string;
}

// Strict Zod schemas for structured AI outputs (shared across Groq & Gemini)
export const ExtractedClaimSchema = z.object({
  claim_text: z.string().min(8),
  stance: z.enum(['SUPPORTING', 'BULLISH', 'BEARISH', 'RISK', 'FACTUAL']),
  source_document_id: z.string().min(1),
  exact_passage: z.string().min(5),
  page_or_record_ref: z.string().min(1),
});

export const ResearchAnalystOutputSchema = z.object({
  company_summary: z.string().min(20),
  positive_indicators: z.array(z.string()).min(1),
  negative_indicators: z.array(z.string()).min(1),
  historical_trends: z.string().min(10),
  unresolved_questions: z.array(z.string()),
  claims: z.array(ExtractedClaimSchema).min(2),
});

export const DebateAnalystOutputSchema = z.object({
  thesis: z.string().min(20),
  key_arguments: z.array(z.string()).min(2),
  counterarguments_addressed: z.array(z.string()).min(1),
  key_risks: z.array(z.string()).min(1),
  confidence_assessment: z.string().min(5),
  claims: z.array(ExtractedClaimSchema).min(2),
});

export const JudgeOutputSchema = z.object({
  executive_summary: z.string().min(20),
  direction: z.enum(['OUTPERFORM', 'NEUTRAL', 'UNDERPERFORM']),
  probability: z.number().min(0.01).max(0.99),
  horizon: z.string().min(3),
  event_definition: z.string().min(10),
  benchmark_definition: z.string().min(5),
  supporting_claims: z.array(z.string()).min(1),
  counterarguments: z.array(z.string()).min(1),
  assumptions: z.array(z.string()).min(1),
  risks: z.array(z.string()).min(1),
  professional_report: z.object({
    financial_overview: z.string(),
    research_methodology: z.string(),
    bull_thesis: z.string(),
    bear_thesis: z.string(),
    evidence_quality: z.string(),
    forecast_summary: z.string(),
    key_risks: z.array(z.string()),
    portfolio_implications: z.string(),
    limitations: z.string(),
  }),
  beginner_report: z.object({
    what_data_says: z.string(),
    what_looks_positive: z.array(z.string()),
    what_looks_concerning: z.array(z.string()),
    what_remains_uncertain: z.array(z.string()),
    what_agents_concluded: z.string(),
    what_forecast_means: z.string(),
    what_could_change_conclusion: z.array(z.string()),
  }),
});

export interface ResearchDetailData {
  run: ResearchRunRecord;
  agent_runs: AgentRunRecord[];
  claims: ClaimRecord[];
  forecast: ForecastRecord | null;
}

export interface EvaluationOverview {
  forecast_calibration: {
    status: string;
    mean_brier_score: number | null;
    scored_count: number;
    pending_count: number;
    total_forecasts: number;
  };
  citation_faithfulness: {
    total_claims: number;
    verified_claims: number;
    rejected_claims: number;
    faithfulness_pct: number;
  };
  manipulation_defense: {
    total_alerts: number;
    prompt_injections_blocked: number;
    rumors_quarantined: number;
  };
  portfolio_performance: {
    sharpe_ratio: number;
    max_drawdown_pct: number;
    total_return_pct: number;
    annualized_volatility_pct: number;
  };
}

export interface ProviderTelemetryRow {
  provider: string;
  model: string;
  calls: number;
  avg_latency_ms: number;
  total_tokens: number;
  fallback_count: number;
}

export interface ProviderHealthResponse {
  groq_configured: boolean;
  groq_model: string;
  gemini_configured: boolean;
  gemini_model: string;
  active_primary: string;
  telemetry?: ProviderTelemetryRow[];
}

export interface WorkspaceBootstrapPayload {
  companies: CompanyRecord[];
  datasets: DatasetFileRecord[];
  documents: DocumentRecord[];
  research_runs: ResearchRunRecord[];
  forecasts: ForecastRecord[];
  claims: Array<ClaimRecord & { document_title?: string; document_source_type?: string }>;
  alerts: ManipulationAlertRecord[];
  events: MarketEventRecord[];
  portfolio: {
    portfolio: { id: string; name: string; initial_cash: number; cash_balance: number; config: PortfolioConfig };
    positions: PortfolioPosition[];
    metrics: PortfolioMetrics;
    trades: PaperTradeRecord[];
  };
  risk_checks: RiskCheckRecord[];
  evaluation: EvaluationOverview;
  audit_logs: AuditLogRecord[];
  provider_health: ProviderHealthResponse;
}

export const EDUCATIONAL_DISCLOSURE =
  'This application provides educational financial research and simulated portfolio analysis. It does not provide personalized investment advice or guarantee returns. All portfolio activity is simulated. Past performance does not guarantee future results.';
