/** JSON shape descriptions embedded in agent prompts; the matching Zod schemas live in src/shared/types.ts. */
export const RESEARCH_SCHEMA_DESC = `{
  "company_summary": string,
  "positive_indicators": string[],
  "negative_indicators": string[],
  "historical_trends": string,
  "unresolved_questions": string[],
  "claims": [{ "claim_text": string, "stance": "FACTUAL"|"SUPPORTING", "source_document_id": string, "exact_passage": string, "page_or_record_ref": string }]
}`;

export const DEBATE_SCHEMA_DESC = `{
  "thesis": string,
  "key_arguments": string[],
  "counterarguments_addressed": string[],
  "key_risks": string[],
  "confidence_assessment": string,
  "claims": [{ "claim_text": string, "stance": "BULLISH"|"BEARISH"|"RISK", "source_document_id": string, "exact_passage": string, "page_or_record_ref": string }]
}`;

export const JUDGE_SCHEMA_DESC = `{
  "executive_summary": string,
  "direction": "OUTPERFORM"|"NEUTRAL"|"UNDERPERFORM",
  "probability": number (0.01 to 0.99),
  "horizon": string (e.g. "4 weeks"),
  "event_definition": string,
  "benchmark_definition": string,
  "supporting_claims": string[],
  "counterarguments": string[],
  "assumptions": string[],
  "risks": string[],
  "professional_report": {
    "financial_overview": string,
    "research_methodology": string,
    "bull_thesis": string,
    "bear_thesis": string,
    "evidence_quality": string,
    "forecast_summary": string,
    "key_risks": string[],
    "portfolio_implications": string,
    "limitations": string
  },
  "beginner_report": {
    "what_data_says": string,
    "what_looks_positive": string[],
    "what_looks_concerning": string[],
    "what_remains_uncertain": string[],
    "what_agents_concluded": string,
    "what_forecast_means": string,
    "what_could_change_conclusion": string[]
  }
}`;
