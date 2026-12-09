import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

let dbInstance: Database.Database | null = null;

export function getDatabase(dbPath?: string): Database.Database {
  if (dbInstance && !dbPath) {
    return dbInstance;
  }
  const targetPath = dbPath || process.env.PROOFFOLIO_DB_PATH || path.resolve(process.cwd(), 'data', 'prooffolio.db');
  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  const db = new Database(targetPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  initSchema(db);
  if (!dbPath) {
    dbInstance = db;
  }
  return db;
}

export function resetDatabaseInstance(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dataset_files (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      extension TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256_hash TEXT NOT NULL,
      dataset_version TEXT NOT NULL,
      discovered_schema_json TEXT NOT NULL,
      records_processed INTEGER NOT NULL DEFAULT 0,
      documents_indexed INTEGER NOT NULL DEFAULT 0,
      duplicates_skipped INTEGER NOT NULL DEFAULT 0,
      warnings_json TEXT NOT NULL DEFAULT '[]',
      errors_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT,
      sector TEXT NOT NULL,
      market_cap_bucket TEXT NOT NULL,
      dataset_version TEXT NOT NULL,
      cutoff_label TEXT NOT NULL,
      last_synced_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      metrics_json TEXT NOT NULL,
      price_series_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      dataset_file_id TEXT NOT NULL,
      company_code TEXT,
      title TEXT NOT NULL,
      source_type TEXT NOT NULL,
      shifted_timestamp TEXT NOT NULL,
      page_or_record_ref TEXT NOT NULL,
      doc_hash TEXT NOT NULL,
      dataset_version TEXT NOT NULL,
      is_simulation INTEGER NOT NULL DEFAULT 0,
      is_quarantined INTEGER NOT NULL DEFAULT 0,
      threat_flags_json TEXT NOT NULL DEFAULT '[]',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (dataset_file_id) REFERENCES dataset_files(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS research_runs (
      id TEXT PRIMARY KEY,
      company_code TEXT NOT NULL,
      dataset_version TEXT NOT NULL,
      status TEXT NOT NULL,
      current_stage TEXT NOT NULL,
      progress_pct INTEGER NOT NULL DEFAULT 0,
      triggered_by_event_id TEXT,
      provider_used TEXT,
      model_used TEXT,
      fallback_triggered INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      executive_summary TEXT,
      professional_report_json TEXT,
      beginner_report_json TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      research_run_id TEXT NOT NULL,
      agent_role TEXT NOT NULL,
      status TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      fallback_used INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      token_usage INTEGER NOT NULL DEFAULT 0,
      output_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (research_run_id) REFERENCES research_runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      research_run_id TEXT NOT NULL,
      company_code TEXT NOT NULL,
      agent_role TEXT NOT NULL,
      claim_text TEXT NOT NULL,
      stance TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      verification_notes TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (research_run_id) REFERENCES research_runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS citations (
      id TEXT PRIMARY KEY,
      claim_id TEXT NOT NULL,
      source_document_id TEXT,
      exact_passage TEXT,
      page_or_record_ref TEXT,
      document_hash TEXT,
      verified_match INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE,
      FOREIGN KEY (source_document_id) REFERENCES documents(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS forecasts (
      id TEXT PRIMARY KEY,
      research_run_id TEXT NOT NULL,
      company_code TEXT NOT NULL,
      dataset_version TEXT NOT NULL,
      horizon TEXT NOT NULL,
      event_definition TEXT NOT NULL,
      benchmark_definition TEXT NOT NULL,
      direction TEXT NOT NULL,
      probability REAL NOT NULL CHECK(probability >= 0.0 AND probability <= 1.0),
      supporting_claims_json TEXT NOT NULL,
      counterarguments_json TEXT NOT NULL,
      assumptions_json TEXT NOT NULL,
      risks_json TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      actual_outcome INTEGER,
      brier_score REAL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (research_run_id) REFERENCES research_runs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS portfolios (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      initial_capital REAL NOT NULL,
      cash_balance REAL NOT NULL,
      config_json TEXT NOT NULL,
      equity_history_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS portfolio_positions (
      id TEXT PRIMARY KEY,
      portfolio_id TEXT NOT NULL,
      company_code TEXT NOT NULL,
      sector TEXT NOT NULL,
      quantity REAL NOT NULL,
      avg_cost REAL NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(portfolio_id, company_code),
      FOREIGN KEY (portfolio_id) REFERENCES portfolios(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS paper_trades (
      id TEXT PRIMARY KEY,
      portfolio_id TEXT NOT NULL,
      company_code TEXT NOT NULL,
      side TEXT NOT NULL,
      quantity REAL NOT NULL,
      price REAL NOT NULL,
      notional_value REAL NOT NULL,
      status TEXT NOT NULL,
      rejection_reason TEXT,
      rationale TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (portfolio_id) REFERENCES portfolios(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS market_events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      scope TEXT NOT NULL,
      source_classification TEXT NOT NULL,
      event_timestamp TEXT NOT NULL,
      supporting_document_text TEXT,
      is_simulation INTEGER NOT NULL DEFAULT 1,
      previous_run_id TEXT,
      updated_run_id TEXT,
      comparison_summary_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS risk_checks (
      id TEXT PRIMARY KEY,
      portfolio_id TEXT NOT NULL,
      research_run_id TEXT,
      company_code TEXT,
      check_type TEXT NOT NULL,
      passed INTEGER NOT NULL,
      proposed_weight_pct REAL,
      resulting_sector_pct REAL,
      projected_drawdown_pct REAL,
      violations_json TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (portfolio_id) REFERENCES portfolios(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      action TEXT NOT NULL,
      actor TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS evaluation_results (
      id TEXT PRIMARY KEY,
      metric_name TEXT NOT NULL,
      score REAL,
      status TEXT NOT NULL,
      sample_size INTEGER NOT NULL DEFAULT 0,
      details_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS manipulation_alerts (
      id TEXT PRIMARY KEY,
      document_id TEXT,
      market_event_id TEXT,
      company_code TEXT,
      source TEXT NOT NULL,
      threat_category TEXT NOT NULL,
      original_content TEXT NOT NULL,
      detection_reason TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      confidence_assessment TEXT NOT NULL,
      research_impact TEXT NOT NULL,
      recommended_handling TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_cache (
      cache_key TEXT PRIMARY KEY,
      dataset_version TEXT NOT NULL,
      company_code TEXT NOT NULL,
      agent_role TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      response_json TEXT NOT NULL,
      token_usage INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_documents_company ON documents(company_code);
    CREATE INDEX IF NOT EXISTS idx_documents_hash ON documents(doc_hash);
    CREATE INDEX IF NOT EXISTS idx_research_company ON research_runs(company_code);
    CREATE INDEX IF NOT EXISTS idx_claims_run ON claims(research_run_id);
    CREATE INDEX IF NOT EXISTS idx_claims_company ON claims(company_code);
    CREATE INDEX IF NOT EXISTS idx_forecasts_company ON forecasts(company_code);
    CREATE INDEX IF NOT EXISTS idx_audit_category ON audit_logs(category, created_at);
    CREATE INDEX IF NOT EXISTS idx_alerts_company ON manipulation_alerts(company_code);
    CREATE INDEX IF NOT EXISTS idx_eval_created ON evaluation_results(created_at);
    CREATE INDEX IF NOT EXISTS idx_risk_created ON risk_checks(created_at);
    CREATE INDEX IF NOT EXISTS idx_trades_portfolio ON paper_trades(portfolio_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_ai_cache_version ON ai_cache(dataset_version, company_code);
  `);

  const addCol = (sql: string) => {
    try {
      db.exec(sql);
    } catch {
      // Column already exists
    }
  };
  addCol('ALTER TABLE companies ADD COLUMN name TEXT');
  addCol('ALTER TABLE companies ADD COLUMN last_synced_at TEXT');
}

export function writeAuditLog(
  db: Database.Database,
  entry: {
    id: string;
    category: string;
    action: string;
    actor: string;
    entity_type: string;
    entity_id: string;
    details: Record<string, unknown>;
  }
): void {
  const stmt = db.prepare(`
    INSERT INTO audit_logs (id, category, action, actor, entity_type, entity_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    entry.id,
    entry.category,
    entry.action,
    entry.actor,
    entry.entity_type,
    entry.entity_id,
    JSON.stringify(entry.details),
    new Date().toISOString()
  );
}
