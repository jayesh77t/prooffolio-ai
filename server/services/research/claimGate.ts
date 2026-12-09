import type Database from 'better-sqlite3';
import type { AgentRole, DocumentRecord } from '../../../src/shared/types.ts';
import { newId } from '../../ids.ts';
import { type ClaimVerificationResult, verifyClaimAgainstDocuments } from '../verificationEngine.ts';

export interface CandidateClaim {
  agent_role: AgentRole;
  claim_text: string;
  stance: string;
  source_document_id: string;
  exact_passage: string;
  page_or_record_ref: string;
}

export interface VerifiedClaim {
  claim: CandidateClaim;
  verdict: ClaimVerificationResult;
}

type RawClaim = Omit<CandidateClaim, 'agent_role'>;

export function tagClaims(role: AgentRole, claims: RawClaim[]): CandidateClaim[] {
  return claims.map((c) => ({ ...c, agent_role: role }));
}

/** Runs the deterministic passage/number verifier over every candidate claim. */
export function verifyCandidates(
  candidates: CandidateClaim[],
  docsById: Map<string, DocumentRecord>
): VerifiedClaim[] {
  return candidates.map((claim) => ({ claim, verdict: verifyClaimAgainstDocuments(claim, docsById) }));
}

export function failedClaimsFor(results: VerifiedClaim[], role: AgentRole): VerifiedClaim[] {
  return results.filter((r) => r.claim.agent_role === role && !r.verdict.verified_match);
}

export function formatRejectionFeedback(failed: VerifiedClaim[]): string {
  return failed.map((f) => `- Rejected: "${f.claim.claim_text}" (${f.verdict.notes})`).join('\n');
}

export function summarizeVerified(results: VerifiedClaim[]): string {
  return results
    .filter((r) => r.verdict.verified_match)
    .map((r) => `[${r.claim.agent_role} | ${r.verdict.status} | ${r.claim.source_document_id}] ${r.claim.claim_text}`)
    .join('\n');
}

export function summarizeRejected(results: VerifiedClaim[]): string {
  return results
    .filter((r) => !r.verdict.verified_match)
    .map((r) => `[REJECTED: ${r.verdict.status}] ${r.claim.claim_text} (${r.verdict.notes})`)
    .join('\n');
}

/** Stores every claim and its citation (including rejected ones) in a single transaction. */
export function persistClaims(
  db: Database.Database,
  runId: string,
  companyCode: string,
  results: VerifiedClaim[],
  docsById: Map<string, DocumentRecord>
): void {
  const insertClaim = db.prepare(`
    INSERT INTO claims (id, research_run_id, company_code, agent_role, claim_text, stance, verification_status, verification_notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertCitation = db.prepare(`
    INSERT INTO citations (id, claim_id, source_document_id, exact_passage, page_or_record_ref, document_hash, verified_match, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const now = new Date().toISOString();

  db.transaction(() => {
    for (const { claim, verdict } of results) {
      const claimId = newId('CLM');
      insertClaim.run(
        claimId,
        runId,
        companyCode,
        claim.agent_role,
        claim.claim_text,
        claim.stance,
        verdict.status,
        verdict.notes,
        now
      );
      insertCitation.run(
        newId('CIT'),
        claimId,
        docsById.has(claim.source_document_id) ? claim.source_document_id : null,
        claim.exact_passage,
        claim.page_or_record_ref,
        verdict.matched_document_hash,
        verdict.verified_match ? 1 : 0,
        now
      );
    }
  })();
}
