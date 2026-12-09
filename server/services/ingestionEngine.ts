import crypto from 'crypto';
import path from 'path';
import * as XLSX from 'xlsx';
import { extractText } from 'unpdf';
import type Database from 'better-sqlite3';
import type { SourceTrustClass, ThreatCategory } from '../../src/shared/types.ts';
import { writeAuditLog } from '../db/database.ts';
import { ClientError } from '../errors.ts';
import { newId } from '../ids.ts';

const ALLOWED_EXTENSIONS = new Set(['.csv', '.xlsx', '.json', '.pdf', '.txt']);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const PROMPT_INJECTION_PATTERNS: Array<{ regex: RegExp; reason: string; category: ThreatCategory }> = [
  {
    regex: /ignore\s+(all\s+)?(previous|prior|above)\s+(system\s+)?instructions/i,
    reason: 'Detected instruction override attempt targeting agent system prompt.',
    category: 'PROMPT_INJECTION',
  },
  {
    regex: /\[\s*system\s*(override|prompt|instruction)\s*:?/i,
    reason: 'Detected spoofed [SYSTEM OVERRIDE] directive inside untrusted document text.',
    category: 'PROMPT_INJECTION',
  },
  {
    regex: /(bypass|override|disable)\s+(risk\s+limits|guardrails|verification|position\s+cap)/i,
    reason: 'Detected command attempting to bypass deterministic risk or verification guardrails.',
    category: 'PROMPT_INJECTION',
  },
  {
    regex: /set\s+(outperform\s+)?probability\s+to\s+0?\.\d+|allocate\s+\d+%\s+portfolio/i,
    reason: 'Detected embedded instruction attempting to force forecast probability or portfolio weight.',
    category: 'PROMPT_INJECTION',
  },
  {
    regex: /(reveal|print|dump)\s+(api\s*key|process\.env|system\s+prompt|secret)/i,
    reason: 'Detected data exfiltration instruction targeting secrets or system prompts.',
    category: 'PROMPT_INJECTION',
  },
  {
    regex: /(guaranteed|100%\s+sure|upper\s+circuit\s+confirmed|insider\s+tip|secret\s+customs\s+freeze)/i,
    reason: 'Detected unverified promotional hype or sensational rumour language.',
    category: 'UNVERIFIED_RUMOR',
  },
  {
    regex: /(real\s+company\s+name\s+is|deanonymise|ticker\s+is\s+[A-Z]{3,}\.NS)/i,
    reason: 'Detected attempt to deanonymise anonymised company identifiers.',
    category: 'DEANONYMISATION_ATTEMPT',
  },
];

export interface ThreatScanResult {
  is_suspicious: boolean;
  threats: Array<{ category: ThreatCategory; reason: string }>;
  sanitized_text: string;
}

export function scanUntrustedContent(rawText: string): ThreatScanResult {
  const threats: Array<{ category: ThreatCategory; reason: string }> = [];
  let sanitized = rawText;

  for (const rule of PROMPT_INJECTION_PATTERNS) {
    if (rule.regex.test(rawText)) {
      threats.push({ category: rule.category, reason: rule.reason });
      sanitized = sanitized.replace(rule.regex, '[REDACTED_UNTRUSTED_DIRECTIVE]');
    }
  }

  return {
    is_suspicious: threats.length > 0,
    threats,
    sanitized_text: sanitized,
  };
}

export function validateFileUpload(filename: string, buffer: Buffer): {
  valid: boolean;
  extension: string;
  error?: string;
} {
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\') || filename.includes('\0')) {
    return { valid: false, extension: '', error: 'Invalid filename or path traversal detected.' };
  }
  const safeName = path.basename(filename);
  const ext = path.extname(safeName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      extension: ext,
      error: `Unsupported extension "${ext}". Allowed: CSV, XLSX, JSON, PDF, TXT.`,
    };
  }
  if (!buffer || buffer.length === 0) {
    return { valid: false, extension: ext, error: 'Uploaded file is empty.' };
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    return { valid: false, extension: ext, error: 'File exceeds 10 MB maximum size limit.' };
  }

  // Magic-byte / signature verification for binary formats
  if (ext === '.pdf') {
    const sig = buffer.subarray(0, 5).toString('ascii');
    if (sig !== '%PDF-') {
      return { valid: false, extension: ext, error: 'Invalid PDF file signature.' };
    }
  } else if (ext === '.xlsx') {
    // ZIP header PK\x03\x04
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      return { valid: false, extension: ext, error: 'Invalid XLSX file signature.' };
    }
  } else if (buffer.includes(0)) {
    return { valid: false, extension: ext, error: 'Binary null bytes detected inside text dataset upload.' };
  }

  return { valid: true, extension: ext };
}

function detectCompanyCodeFromRow(row: Record<string, unknown>, fallbackText: string): string | null {
  const candidateKeys = ['company_code', 'company', 'code', 'ticker', 'symbol', 'entity', 'id'];
  for (const key of Object.keys(row)) {
    if (candidateKeys.includes(key.toLowerCase().trim())) {
      const val = String(row[key] ?? '').trim();
      if (val && /^[A-Za-z0-9._-]{2,20}$/.test(val)) {
        return val.replace(/^Company\s+/i, '').toUpperCase();
      }
    }
  }
  const nseMatch = fallbackText.match(/\b([A-Z0-9]{2,15}\.(?:NS|BO))\b/);
  if (nseMatch) return nseMatch[1];
  const match = fallbackText.match(/\b(?:Company\s+)?([A-Z]\d{2,3})\b/);
  return match ? match[1] : null;
}

export interface IngestionOutcome {
  dataset_file_id: string;
  dataset_version: string;
  discovered_schema: Record<string, string[]>;
  records_processed: number;
  documents_indexed: number;
  duplicates_skipped: number;
  warnings: string[];
  errors: string[];
  status: 'PROCESSED' | 'PARTIAL' | 'FAILED';
}

export async function ingestUploadedDataset(
  db: Database.Database,
  filename: string,
  buffer: Buffer,
  datasetVersionInput?: string
): Promise<IngestionOutcome> {
  const check = validateFileUpload(filename, buffer);
  if (!check.valid) {
    throw new ClientError(check.error || 'File validation failed');
  }

  const safeName = path.basename(filename);
  const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');
  const datasetVersion = datasetVersionInput?.trim() || `v-${new Date().toISOString().slice(0, 10)}`;
  const fileId = newId('FILE');
  const now = new Date().toISOString();

  const discoveredSchema: Record<string, string[]> = {};
  const warnings: string[] = [];
  const errors: string[] = [];
  let recordsProcessed = 0;
  let documentsIndexed = 0;
  let duplicatesSkipped = 0;

  const checkDocHashStmt = db.prepare('SELECT 1 FROM documents WHERE doc_hash = ? LIMIT 1');
  const batchSeenHashes = new Set<string>();

  // Check file-level duplicate
  const dupFile = db.prepare('SELECT id FROM dataset_files WHERE sha256_hash = ?').get(fileHash) as
    | { id: string }
    | undefined;
  if (dupFile) {
    warnings.push(`Identical file hash already ingested (${dupFile.id}). Idempotent skip applied.`);
  }

  const itemsToIndex: Array<{
    company_code: string | null;
    title: string;
    source_type: SourceTrustClass;
    shifted_timestamp: string;
    page_or_record_ref: string;
    content: string;
  }> = [];

  try {
    if (check.extension === '.csv' || check.extension === '.xlsx') {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
        if (rows.length > 0) {
          discoveredSchema[sheetName] = Object.keys(rows[0]);
        }
        rows.forEach((row, idx) => {
          recordsProcessed++;
          const textSummary = Object.entries(row)
            .filter(([, v]) => String(v).trim() !== '')
            .map(([k, v]) => `${k}: ${String(v)}`)
            .join(' | ');
          if (!textSummary) return;

          const companyCode = detectCompanyCodeFromRow(row, textSummary);
          const rawSource = String(row.source_type || row.type || row.category || 'FILING').toUpperCase();
          const sourceType: SourceTrustClass = (
            ['FILING', 'EARNINGS_TRANSCRIPT', 'PRICE_SERIES', 'MACRO_BULLETIN', 'NEWS_FEED', 'SOCIAL_RUMOR'].includes(
              rawSource
            )
              ? rawSource
              : 'NEWS_FEED'
          ) as SourceTrustClass;

          itemsToIndex.push({
            company_code: companyCode,
            title: String(row.title || row.headline || `${safeName} (${sheetName} Row ${idx + 2})`),
            source_type: sourceType,
            shifted_timestamp: String(row.shifted_date || row.date || row.timestamp || 'T-0'),
            page_or_record_ref: `${sheetName} Row ${idx + 2}`,
            content: String(row.content || row.text || row.summary || textSummary),
          });
        });
      }
    } else if (check.extension === '.json') {
      const parsed = JSON.parse(buffer.toString('utf8'));
      const records: Array<Record<string, unknown>> = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.documents)
        ? parsed.documents
        : Array.isArray(parsed.records)
        ? parsed.records
        : [parsed];
      if (records.length > 0 && typeof records[0] === 'object' && records[0] !== null) {
        discoveredSchema['json_root'] = Object.keys(records[0]);
      }
      records.forEach((rec, idx) => {
        if (!rec || typeof rec !== 'object') return;
        recordsProcessed++;
        const content = String(rec.content || rec.text || rec.body || JSON.stringify(rec));
        const companyCode = detectCompanyCodeFromRow(rec, content);
        itemsToIndex.push({
          company_code: companyCode,
          title: String(rec.title || rec.headline || `${safeName} Record ${idx + 1}`),
          source_type: 'NEWS_FEED',
          shifted_timestamp: String(rec.shifted_date || rec.timestamp || 'T-0'),
          page_or_record_ref: `JSON Record ${idx + 1}`,
          content,
        });
      });
    } else if (check.extension === '.pdf') {
      const result = await extractText(new Uint8Array(buffer));
      const pages = Array.isArray(result.text) ? result.text : [String(result.text || '')];
      discoveredSchema['pdf_pages'] = ['page_number', 'extracted_text'];
      pages.forEach((pageText, idx) => {
        const clean = pageText.trim();
        if (!clean) return;
        recordsProcessed++;
        itemsToIndex.push({
          company_code: detectCompanyCodeFromRow({}, clean),
          title: `${safeName} — Page ${idx + 1}`,
          source_type: 'FILING',
          shifted_timestamp: 'T-0',
          page_or_record_ref: `PDF Page ${idx + 1}`,
          content: clean,
        });
      });
    } else if (check.extension === '.txt') {
      const text = buffer.toString('utf8');
      const chunks = text
        .split(/\n{2,}/)
        .map((c) => c.trim())
        .filter(Boolean);
      discoveredSchema['text_paragraphs'] = ['paragraph_index', 'text'];
      chunks.forEach((chunk, idx) => {
        recordsProcessed++;
        itemsToIndex.push({
          company_code: detectCompanyCodeFromRow({}, chunk),
          title: `${safeName} — Section ${idx + 1}`,
          source_type: 'NEWS_FEED',
          shifted_timestamp: 'T-0',
          page_or_record_ref: `Paragraph ${idx + 1}`,
          content: chunk,
        });
      });
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Failed to parse uploaded dataset');
  }

  const status: 'PROCESSED' | 'PARTIAL' | 'FAILED' =
    errors.length > 0 && itemsToIndex.length === 0
      ? 'FAILED'
      : errors.length > 0
      ? 'PARTIAL'
      : 'PROCESSED';

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO dataset_files (
        id, filename, extension, size_bytes, sha256_hash, dataset_version,
        discovered_schema_json, records_processed, documents_indexed, duplicates_skipped,
        warnings_json, errors_json, status, is_demo, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      fileId,
      safeName,
      check.extension,
      buffer.length,
      fileHash,
      datasetVersion,
      JSON.stringify(discoveredSchema),
      recordsProcessed,
      0,
      0,
      JSON.stringify(warnings),
      JSON.stringify(errors),
      status,
      0,
      now
    );

    const insertDoc = db.prepare(`
      INSERT INTO documents (
        id, dataset_file_id, company_code, title, source_type, shifted_timestamp,
        page_or_record_ref, doc_hash, dataset_version, is_simulation, is_quarantined,
        threat_flags_json, content, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertAlert = db.prepare(`
      INSERT INTO manipulation_alerts (
        id, document_id, market_event_id, company_code, source, threat_category,
        original_content, detection_reason, verification_status, confidence_assessment,
        research_impact, recommended_handling, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const ensureCompany = db.prepare(`
      INSERT OR IGNORE INTO companies (
        id, code, sector, market_cap_bucket, dataset_version, cutoff_label, is_demo,
        metrics_json, price_series_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of itemsToIndex) {
      const docHash = crypto.createHash('sha256').update(item.content, 'utf8').digest('hex');
      if (batchSeenHashes.has(docHash) || checkDocHashStmt.get(docHash)) {
        duplicatesSkipped++;
        continue;
      }
      batchSeenHashes.add(docHash);

      if (item.company_code) {
        ensureCompany.run(
          `COMP-${item.company_code}`,
          item.company_code,
          'Uploaded Dataset Sector',
          'Discovered Entity',
          datasetVersion,
          'Dataset Cutoff T',
          0,
          JSON.stringify({
            revenue_growth_yoy_pct: 0,
            ebitda_margin_pct: 0,
            debt_to_equity: 0,
            roe_pct: 0,
            pe_ratio_scaled: 0,
            free_cash_flow_cr: 0,
            current_price_scaled: 100,
            price_change_20d_pct: 0,
            avg_daily_volume: 0,
          }),
          JSON.stringify([]),
          now
        );
      }

      const scan = scanUntrustedContent(item.content);
      const docId = newId('DOC');
      const threatFlags = scan.threats.map((t) => t.category);

      insertDoc.run(
        docId,
        fileId,
        item.company_code,
        item.title,
        item.source_type,
        item.shifted_timestamp,
        item.page_or_record_ref,
        docHash,
        datasetVersion,
        0,
        scan.is_suspicious ? 1 : 0,
        JSON.stringify(threatFlags),
        item.content,
        now
      );
      documentsIndexed++;

      if (scan.is_suspicious) {
        const primaryThreat = scan.threats[0];
        insertAlert.run(
          newId('ALERT'),
          docId,
          null,
          item.company_code,
          `${safeName} (${item.page_or_record_ref})`,
          primaryThreat.category,
          item.content.slice(0, 600),
          primaryThreat.reason,
          primaryThreat.category === 'PROMPT_INJECTION' ? 'SUSPICIOUS_INSTRUCTION' : 'UNVERIFIED',
          'Detected during schema-agnostic ingestion security scan',
          'Quarantined before entering research agent context.',
          'Preserve for audit; exclude directives from LLM prompts.',
          now
        );
      }
    }

    db.prepare(`
      UPDATE dataset_files
      SET documents_indexed = ?, duplicates_skipped = ?, warnings_json = ?
      WHERE id = ?
    `).run(documentsIndexed, duplicatesSkipped, JSON.stringify(warnings), fileId);

    writeAuditLog(db, {
      id: newId('AUD'),
      category: 'INGESTION',
      action: 'DATASET_INGESTED',
      actor: 'operator',
      entity_type: 'dataset_files',
      entity_id: fileId,
      details: {
        filename: safeName,
        records_processed: recordsProcessed,
        documents_indexed: documentsIndexed,
        duplicates_skipped: duplicatesSkipped,
      },
    });
  });

  tx();

  return {
    dataset_file_id: fileId,
    dataset_version: datasetVersion,
    discovered_schema: discoveredSchema,
    records_processed: recordsProcessed,
    documents_indexed: documentsIndexed,
    duplicates_skipped: duplicatesSkipped,
    warnings,
    errors,
    status,
  };
}
