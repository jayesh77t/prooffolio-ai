# Prooffolio AI — Autonomous Financial Intelligence & Research Desk

**Evidence over speculation. Intelligence over noise.**

Prooffolio AI is a full-stack multi-agent equity research desk built for **PromptWaves by jsmyn.labs**. It pulls live NSE and global market data from Yahoo Finance and allowlisted Indian financial RSS feeds, runs an adversarial Bull vs. Bear debate, verifies every claim against the exact source passage, quarantines prompt injection and rumours, commits to probability forecasts against `NIFTY 50 (^NSEI)`, and enforces risk limits on a simulated paper portfolio.

---

## 1. Chosen Vertical

**Fintech & Capital Markets: Institutional Equity Research & Risk Governance Assistant**

- **Personas:** equity research analysts, portfolio risk managers, and first-time retail investors who want institutional-grade due diligence plus a plain-language explanation backed by primary sources.
- **Problem solved:** generic financial chatbots invent numbers, swallow poisoned headlines, never score their own forecasts, and ignore concentration limits. Prooffolio AI answers each of these with a deterministic verifier, input quarantine, Brier-score accountability and risk rules that AI output cannot override.

---

## 2. Approach and Decision Logic

The design keeps **probabilistic reasoning (LLMs)** apart from **deterministic checks (TypeScript)**. Agents propose; code decides.

| Stage | Who | What happens |
| --- | --- | --- |
| 1. Evidence retrieval | Code | Live quote, 30-session OHLCV vs `^NSEI`, fundamentals, allowlisted RSS items and uploaded filings are indexed. Each document is scanned and suspicious ones are quarantined before any prompt is built. |
| 2. Research | LLM | Research Analyst extracts claims, each tied to a `source_document_id` and a verbatim `exact_passage`. |
| 3. Debate | LLM | Independent Bull and Bear analysts build opposing theses from the same evidence. |
| 4. Verification gate | Code | Every claim is checked against the indexed passage and numbers. Failed Bull/Bear claims get **at most one** revision round, then are rejected. |
| 5. Judge | LLM | Judge sees only verified claims and returns direction, probability, and two reports (Institutional and Beginner). |
| 6. Risk audit | Code | A hypothetical 5% position is tested against the caps below. Paper orders use the same rules. |

**Risk rules (cannot be bypassed by AI output):** 10% single stock, 25% sector, 15% minimum cash, 10% drawdown alert, max 12 positions. Orders that break a rule are stored as `REJECTED` with the reasons (HTTP 422).

**Provider routing:** Groq (`llama-3.3-70b-versatile`) is primary, Google Gemini is the fallback. Both are parsed into the same Zod schemas, so the UI and later stages do not care which one answered. Identical `(dataset_version, company, agent role, corpus fingerprint, prompt)` calls are served from an SQLite cache, and the cache is bypassed for market-shock re-analysis.

**Honest evaluation:** a forecast cannot be scored until its outcome is known, so Brier score and accuracy show `PENDING EVALUATION` until you call `POST /api/forecasts/:id/resolve`. Nothing is fabricated.

---

## 3. How the Solution Works

```
React 19 + Vite SPA (13 lazy-loaded views, axe-core audited)
          │  typed REST  /api/*
          ▼
Express gateway: security headers + CSP, CORS allowlist, rate limits, Zod validation, safe errors
          │
 routes/      thin HTTP handlers (workspace, market, research, evidence, portfolio, events, evaluation)
 services/    business logic
   research/  corpus, prompts, claimGate, riskAudit, agentRecorder  (used by researchOrchestrator)
   marketShockService · tradeService · portfolioService · evaluationService
   aiRouter · liveMarketService · ingestionEngine · verificationEngine · financeEngine
          │
SQLite (17 tables, 12 indexes, WAL): seeded on first boot, no committed .db file needed
```

### Main workflows
1. **First boot:** the schema is created, 8 NSE stocks (`RELIANCE.NS`, `TCS.NS`, `HDFCBANK.NS`, `INFY.NS`, `ICICIBANK.NS`, `TATAMOTORS.NS`, `SUNPHARMA.NS`, `LT.NS`) and a ₹10,00,000 paper portfolio are seeded, and live quotes sync in the background.
2. **Explore and upload:** search any NSE or global ticker (5-minute freshness TTL), or upload `CSV`, `XLSX`, `JSON`, `PDF` or `TXT` filings.
3. **Research:** run the pipeline, watch stage progress, switch between Institutional and Beginner reports, inspect verbatim passages and SHA-256 hashes in Evidence Center, export CSV or PDF.
4. **Market shock simulator:** inject a rate hike, a fraud allegation or a poisoned document. The event is scanned, quarantined if needed, the thesis is re-run, and a before/after comparison is stored.
5. **Paper trading:** place BUY/SELL orders gated by the risk engine.

---

## 4. Assumptions

- **Benchmark and horizon:** forecasts compare against `NIFTY 50 (^NSEI)` over 4 weeks unless the judge states otherwise.
- **Simulation only:** balances, orders and stress tests are educational. No brokerage is ever contacted.
- **Network and keys:** live quotes and LLM calls need outbound HTTPS and at least one of `GROQ_API_KEY` / `GEMINI_API_KEY` on the server. Tests mock all of these.
- **Single-operator tool:** there is no user login. The API is meant to run on localhost or behind your own access control. State-changing routes are rate limited and the origin allowlist blocks other websites from calling it from a browser.
- **Persistence:** the database lives at `./data/prooffolio.db` (git-ignored). On cloud hosts, mount a volume and set `PROOFFOLIO_DB_PATH`.
- **Gemini model name:** `GEMINI_MODEL` defaults to `gemini-4-hydrogen` as supplied by the AI Studio template. Override it if your key uses another model.

---

## 5. Quality, Security, Efficiency, Testing, Accessibility

| Area | What is in the repo |
| --- | --- |
| **Code quality** | `tsc --strict` with `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`. `oxlint` (TypeScript, React, import, a11y rules) runs clean. Route files only handle HTTP; logic lives in services. The 580-line research workflow is split into staged functions and a `research/` module. One `newId()` helper replaces 28 copies of the same ID expression. |
| **Security** | API keys are server-only and redacted from logs, errors and provider probes. Production `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`), `nosniff`, `COOP/CORP`, HSTS over HTTPS, `no-store` on API responses. CORS allows only localhost, the request host, `APP_URL` and `ALLOWED_ORIGINS`. Rate limits cover LLM, upload, market, event and reset routes plus a general cap on writes. Errors are mapped by `sendError()`: only `ClientError` and validation messages reach the client, internal details stay in server logs. SSRF host allowlist for RSS, upload signature and null-byte checks, CSV formula escaping, parameterised SQL, prompt-injection quarantine. |
| **Efficiency** | The first page load downloads only the 100 kB (gzipped) main bundle. Charts and PDF code load on demand. Gzip responses, 1-year immutable caching for hashed assets, one batched `/api/workspace/bootstrap` call, SQL pagination, 5-minute market TTL, dataset-versioned AI cache, SQLite WAL and indexes. |
| **Testing** | **89 Vitest tests in 11 files** (`npm test`): finance math, citation verification, SSRF and upload safety, Groq to Gemini routing with a mocked `fetch` and SDK (retry, JSON-mode fallback, auth failure, redaction), full research pipeline including the bounded revision and cancellation, every API route, CORS/CSP/rate-limit/error-leak hardening, caching, PDF output, and **axe-core WCAG audits** of the views and the whole app shell (with a negative control proving the audit can fail). About 70% line coverage (`npm run test:coverage`). |
| **Accessibility** | Skip link, landmarks, captioned tables with `scope`, descriptive button labels, `role="status"` and `progressbar` semantics, visible focus rings, reduced-motion support, AA colour contrast, `<noscript>` message. |

---

## 6. Setup and Commands

Requires **Node.js 22.12 or newer**.

```bash
cp .env.example .env     # add GROQ_API_KEY and/or GEMINI_API_KEY
npm install
npm run dev              # http://localhost:3000
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Express + Vite dev server on port 3000 |
| `npm run build && NODE_ENV=production npm start` | Production build and server (serves `dist/`, enables CSP) |
| `npm test` | Run all tests |
| `npm run test:coverage` | Tests with a coverage report |
| `npm run lint` | Strict type-check, then `oxlint` |
| `npm run check` | Lint, tests and build in one go |

### Environment variables
`GROQ_API_KEY`, `GROQ_BASE_URL`, `GROQ_TEXT_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `APP_URL`, `PORT`, `PROOFFOLIO_DB_PATH`, and optionally `ALLOWED_ORIGINS` (extra browser origins for the API) and `FRAME_ANCESTORS` (who may embed the app). See `.env.example`.

### Repository size and branch
Only source is tracked (under 1 MB). `.gitignore` excludes `node_modules/`, `dist/`, `coverage/`, `.env*`, `data/`, `*.db*` and `.aistudio/`. Single branch: `main`.

---

## AI Tooling Disclosure

Built with Google AI Studio for the initial full-stack scaffold, then reviewed, refactored and tested with Kiro. Runtime models are Groq `llama-3.3-70b-versatile` (primary) and Google Gemini (fallback).

## Educational & Paper-Trading Disclaimer

> This application provides educational financial research and simulated portfolio analysis. It does not provide personalized investment advice or guarantee returns. All portfolio activity is simulated. Past performance does not guarantee future results.
