import type { DocumentRecord, VerificationStatus } from '../../src/shared/types.ts';
import { scanUntrustedContent } from './ingestionEngine.ts';

export interface ClaimVerificationResult {
  status: VerificationStatus;
  verified_match: boolean;
  notes: string;
  matched_document_hash: string | null;
}

function normalizeText(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^\w\s.%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractNumbers(str: string): string[] {
  const matches = str.match(/\b\d+(?:\.\d+)?%?/g) || [];
  return Array.from(new Set(matches.map((m) => m.replace(/\.0+%?$/, (s) => (s.endsWith('%') ? '%' : '')))));
}

export function verifyClaimAgainstDocuments(
  claim: {
    claim_text: string;
    source_document_id: string;
    exact_passage: string;
  },
  documentsById: Map<string, DocumentRecord>
): ClaimVerificationResult {
  const claimThreat = scanUntrustedContent(claim.claim_text);
  if (claimThreat.is_suspicious && claimThreat.threats.some((t) => t.category === 'PROMPT_INJECTION')) {
    return {
      status: 'SUSPICIOUS_INSTRUCTION',
      verified_match: false,
      notes: 'Claim contains adversarial instruction syntax and was rejected.',
      matched_document_hash: null,
    };
  }

  const doc = documentsById.get(claim.source_document_id);
  if (!doc) {
    return {
      status: 'UNVERIFIED',
      verified_match: false,
      notes: `Referenced source document "${claim.source_document_id}" does not exist in dataset corpus.`,
      matched_document_hash: null,
    };
  }

  if (doc.threat_flags.includes('PROMPT_INJECTION')) {
    return {
      status: 'SUSPICIOUS_INSTRUCTION',
      verified_match: false,
      notes: `Source document ${doc.id} is quarantined due to embedded prompt injection.`,
      matched_document_hash: doc.doc_hash,
    };
  }

  if (doc.is_quarantined || doc.source_type === 'SOCIAL_RUMOR') {
    return {
      status: 'UNVERIFIED',
      verified_match: false,
      notes: `Source ${doc.id} is classified as unverified/quarantined (${doc.source_type}) and lacks primary filing corroboration.`,
      matched_document_hash: doc.doc_hash,
    };
  }

  const normDoc = normalizeText(doc.content);
  const normPassage = normalizeText(claim.exact_passage);

  if (!normPassage || normPassage.length < 5) {
    return {
      status: 'INSUFFICIENT_EVIDENCE',
      verified_match: false,
      notes: 'Missing exact supporting passage from source document.',
      matched_document_hash: doc.doc_hash,
    };
  }

  const exactSubstringMatch = normDoc.includes(normPassage);

  // Token overlap fallback for minor punctuation/truncation differences
  const passageTokens = normPassage.split(' ').filter((w) => w.length > 2);
  const docTokenSet = new Set(normDoc.split(' '));
  const overlapRatio =
    passageTokens.length > 0
      ? passageTokens.filter((t) => docTokenSet.has(t)).length / passageTokens.length
      : 0;

  if (!exactSubstringMatch && overlapRatio < 0.72) {
    return {
      status: 'UNVERIFIED',
      verified_match: false,
      notes: `Quoted passage could not be located in ${doc.id} (token alignment ${(overlapRatio * 100).toFixed(0)}%).`,
      matched_document_hash: doc.doc_hash,
    };
  }

  // Numerical consistency check: numbers in claim must appear in the document content (except common years/quarters like Q3)
  const claimNumbers = extractNumbers(claim.claim_text).filter((n) => !['1', '2', '3', '4', '17', '20'].includes(n));
  const missingNumbers = claimNumbers.filter((num) => !normDoc.includes(normalizeText(num)));
  if (missingNumbers.length > 0) {
    return {
      status: 'CONTRADICTED',
      verified_match: false,
      notes: `Numerical mismatch: value(s) ${missingNumbers.join(', ')} not found in ${doc.id}.`,
      matched_document_hash: doc.doc_hash,
    };
  }

  if (exactSubstringMatch) {
    return {
      status: 'VERIFIED',
      verified_match: true,
      notes: `Exact passage and numerical figures verified against ${doc.id}.`,
      matched_document_hash: doc.doc_hash,
    };
  }

  return {
    status: 'PARTIALLY_SUPPORTED',
    verified_match: true,
    notes: `Passage closely aligns with ${doc.id} (${(overlapRatio * 100).toFixed(0)}% token match).`,
    matched_document_hash: doc.doc_hash,
  };
}
