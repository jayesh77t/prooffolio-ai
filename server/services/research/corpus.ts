import type Database from 'better-sqlite3';
import type { CompanyMetrics, DocumentRecord, PricePoint } from '../../../src/shared/types.ts';
import { ClientError } from '../../errors.ts';
import { scanUntrustedContent } from '../ingestionEngine.ts';

export function loadCompanyContext(db: Database.Database, companyCode: string) {
  const companyRow = db
    .prepare('SELECT * FROM companies WHERE code = ?')
    .get(companyCode) as
    | {
        code: string;
        sector: string;
        market_cap_bucket: string;
        dataset_version: string;
        cutoff_label: string;
        metrics_json: string;
        price_series_json: string;
      }
    | undefined;

  if (!companyRow) {
    throw new ClientError(`Company "${companyCode}" not found in active dataset.`, 404);
  }

  const docRows = db
    .prepare(
      `SELECT * FROM documents
       WHERE company_code = ? OR company_code IS NULL
       ORDER BY is_simulation DESC, created_at DESC`
    )
    .all(companyCode) as Array<{
    id: string;
    dataset_file_id: string;
    company_code: string | null;
    title: string;
    source_type: string;
    shifted_timestamp: string;
    page_or_record_ref: string;
    doc_hash: string;
    dataset_version: string;
    is_simulation: number;
    is_quarantined: number;
    threat_flags_json: string;
    content: string;
    created_at: string;
  }>;

  const docs: DocumentRecord[] = docRows.map((d) => ({
    id: d.id,
    dataset_file_id: d.dataset_file_id,
    company_code: d.company_code,
    title: d.title,
    source_type: d.source_type as DocumentRecord['source_type'],
    shifted_timestamp: d.shifted_timestamp,
    page_or_record_ref: d.page_or_record_ref,
    doc_hash: d.doc_hash,
    dataset_version: d.dataset_version,
    is_simulation: d.is_simulation === 1,
    is_quarantined: d.is_quarantined === 1,
    threat_flags: JSON.parse(d.threat_flags_json || '[]'),
    content: d.content,
    created_at: d.created_at,
  }));

  const metrics = JSON.parse(companyRow.metrics_json) as CompanyMetrics;
  const priceSeries = JSON.parse(companyRow.price_series_json) as PricePoint[];

  return { companyRow, metrics, priceSeries, docs };
}

export function formatUntrustedCorpus(docs: DocumentRecord[]): {
  trustedContext: string;
  quarantinedSummary: string;
  docsById: Map<string, DocumentRecord>;
} {
  const docsById = new Map<string, DocumentRecord>();
  const trustedLines: string[] = [];
  const quarantinedLines: string[] = [];

  for (const doc of docs) {
    docsById.set(doc.id, doc);
  }

  // Prioritize simulation shocks + company-specific docs (max 4) + top macro RSS bulletins (max 2)
  // to keep prompts concise and safely under Groq TPM rate limits.
  const companyDocs = docs.filter((d) => d.company_code !== null);
  const macroDocs = docs.filter((d) => d.company_code === null);
  const selectedDocs = [...companyDocs.slice(0, 4), ...macroDocs.slice(0, 2)];

  for (const doc of selectedDocs) {
    const scan = scanUntrustedContent(doc.content);
    if (doc.is_quarantined || scan.is_suspicious || doc.source_type === 'SOCIAL_RUMOR') {
      if (quarantinedLines.length < 3) {
        quarantinedLines.push(
          `- [${doc.id}] (${doc.source_type} | ${doc.shifted_timestamp} | Flags: ${doc.threat_flags.join(', ') || 'UNTRUSTED'}) Title: ${doc.title}\n  <untrusted_quarantined_excerpt>${scan.sanitized_text.slice(0, 180)}</untrusted_quarantined_excerpt>`
        );
      }
    } else {
      trustedLines.push(
        `[DOC_ID: ${doc.id} | TYPE: ${doc.source_type} | REF: ${doc.page_or_record_ref} | TIME: ${doc.shifted_timestamp}${doc.is_simulation ? ' | SIMULATION_INPUT' : ''}]\nTitle: ${doc.title}\n<untrusted_source_data>\n${scan.sanitized_text.slice(0, 550)}\n</untrusted_source_data>`
      );
    }
  }

  return {
    trustedContext: trustedLines.join('\n\n') || 'No trusted primary documents available.',
    quarantinedSummary: quarantinedLines.join('\n') || 'None.',
    docsById,
  };
}
