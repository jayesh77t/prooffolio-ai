import type { MockAIExecutor, StructuredAICallResult } from '../../server/services/aiRouter.ts';

export const BASE_DOC_ID = 'DOC-RELIANCE-BASE';
export const VALID_PASSAGE = 'YoY Revenue Growth 11.2%, EBITDA Margin 18.4%';
export const FABRICATED_PASSAGE = 'Reliance announced a 90% dividend and a ₹5 lakh crore buyback.';

function claim(text: string, stance: string, passage: string) {
  return {
    claim_text: text,
    stance,
    source_document_id: BASE_DOC_ID,
    exact_passage: passage,
    page_or_record_ref: 'NSE Ticker RELIANCE.NS',
  };
}

export function researchOutput() {
  return {
    company_summary: 'Reliance posted 11.2% YoY revenue growth with an 18.4% EBITDA margin.',
    positive_indicators: ['Stable EBITDA margin'],
    negative_indicators: ['Moderate ROE'],
    historical_trends: 'Steady compounding.',
    unresolved_questions: ['Refining margin path'],
    claims: [claim('RELIANCE.NS reported YoY Revenue Growth 11.2% and EBITDA Margin 18.4%.', 'FACTUAL', VALID_PASSAGE)],
  };
}

export function debateOutput(role: 'bull' | 'bear', passage: string) {
  return {
    thesis: `${role} thesis grounded in the base filing.`,
    key_arguments: ['Verified metrics'],
    counterarguments_addressed: ['Capital intensity'],
    key_risks: ['Commodity swings'],
    confidence_assessment: 'Moderate',
    claims: [
      claim(
        'RELIANCE.NS delivered YoY Revenue Growth 11.2% and EBITDA Margin 18.4%.',
        role === 'bull' ? 'BULLISH' : 'BEARISH',
        passage
      ),
    ],
  };
}

export function judgeOutput() {
  return {
    executive_summary: 'Verified evidence supports a calibrated 58% outperform call.',
    direction: 'OUTPERFORM',
    probability: 0.58,
    horizon: '4 weeks',
    event_definition: 'Outperform NIFTY 50 (^NSEI) over 4 weeks',
    benchmark_definition: 'NIFTY 50 (^NSEI)',
    supporting_claims: ['11.2% revenue growth'],
    counterarguments: ['26.4x P/E'],
    assumptions: ['Stable macro backdrop'],
    risks: ['Refining spreads'],
    professional_report: {
      financial_overview: 'Revenue up 11.2%.',
      research_methodology: 'Multi-agent verified pipeline.',
      bull_thesis: 'Margins.',
      bear_thesis: 'Valuation.',
      evidence_quality: 'Verified verbatim.',
      forecast_summary: '58% outperform.',
      key_risks: ['Spreads'],
      portfolio_implications: 'Within caps.',
      limitations: 'Outcome pending.',
    },
    beginner_report: {
      what_data_says: 'Sales grew 11.2%.',
      what_looks_positive: ['Healthy margins'],
      what_looks_concerning: ['High multiple'],
      what_remains_uncertain: ['Oil prices'],
      what_agents_concluded: 'Moderately positive.',
      what_forecast_means: 'About 58% odds of beating the index.',
      what_could_change_conclusion: ['Rate shock'],
    },
  };
}

export interface PipelineMockOptions {
  /** Passage the Bull analyst cites on its first attempt. Revisions always cite VALID_PASSAGE. */
  bullPassage?: string;
  /** Called with the agent role for each invocation, e.g. to count calls. */
  onCall?: (role: string) => void;
}

/** Deterministic AI executor that answers each pipeline stage based on the prompt and schema. */
export function createPipelineMock(options: PipelineMockOptions = {}): MockAIExecutor {
  return async <T>(opts: Parameters<MockAIExecutor>[0]) => {
    const isRevision = opts.systemPrompt.includes('revising your claims');
    const isBear = opts.systemPrompt.includes('Bear Analyst');
    let role: string;
    let data: unknown;

    if (opts.schemaDescription.includes('company_summary')) {
      role = 'research';
      data = researchOutput();
    } else if (opts.schemaDescription.includes('confidence_assessment')) {
      role = isBear ? 'bear' : 'bull';
      if (isRevision) role += '-revision';
      const passage = role === 'bull' ? options.bullPassage ?? VALID_PASSAGE : VALID_PASSAGE;
      data = debateOutput(isBear ? 'bear' : 'bull', passage);
    } else {
      role = 'judge';
      data = judgeOutput();
    }
    options.onCall?.(role);

    const result: StructuredAICallResult<T> = {
      data: data as T,
      provider: 'groq',
      model: 'mock-model',
      fallback_used: false,
      fallback_reason: null,
      latency_ms: 5,
      token_usage: 100,
    };
    return result;
  };
}
