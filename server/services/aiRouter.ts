import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type Database from 'better-sqlite3';
import { z } from 'zod';

export interface StructuredAICallOptions<T> {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  schemaDescription: string;
  maxTokens?: number;
}

export interface StructuredAICallResult<T> {
  data: T;
  provider: 'groq' | 'gemini' | 'mock';
  model: string;
  fallback_used: boolean;
  fallback_reason: string | null;
  latency_ms: number;
  token_usage: number;
}

export interface ProviderHealthStatus {
  groq_configured: boolean;
  groq_model: string;
  groq_base_url: string;
  gemini_configured: boolean;
  gemini_model: string;
  active_primary: 'groq' | 'gemini' | 'none';
}

export type MockAIExecutor = <T>(opts: StructuredAICallOptions<T>) => Promise<StructuredAICallResult<T>>;

let testMockExecutor: MockAIExecutor | null = null;

export function setMockAIExecutor(fn: MockAIExecutor | null): void {
  testMockExecutor = fn;
}

export function normalizeGroqBaseUrl(raw?: string): string {
  const cleaned = (raw?.trim() || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
  if (/\/openai$/i.test(cleaned)) {
    return `${cleaned}/v1`;
  }
  return cleaned;
}

export function getProviderHealthStatus(): ProviderHealthStatus {
  const groqConfigured = Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim());
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
  return {
    groq_configured: groqConfigured,
    groq_model: process.env.GROQ_TEXT_MODEL?.trim() || 'llama-3.3-70b-versatile',
    groq_base_url: normalizeGroqBaseUrl(process.env.GROQ_BASE_URL),
    gemini_configured: geminiConfigured,
    gemini_model: process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen',
    active_primary: groqConfigured ? 'groq' : geminiConfigured ? 'gemini' : 'none',
  };
}

const SECRET_PATTERNS: RegExp[] = [
  /\bgsk_[A-Za-z0-9]{8,}\b/g, // Groq API keys
  /\bAIza[0-9A-Za-z_-]{20,}\b/g, // Google API keys
  /\bsk-[A-Za-z0-9_-]{12,}\b/g, // OpenAI-style keys
  /\bBearer\s+[A-Za-z0-9._-]{8,}/gi, // Authorization header values
  /([?&](?:key|api_key|apikey|token)=)[^&\s"']+/gi, // query-string credentials
];

/** Removes API keys and bearer tokens from text before it is logged or returned to a client. */
export function redactSecrets(text: string): string {
  // Exact configured keys first: this works for any key format, then pattern-based fallbacks.
  const configured = [process.env.GROQ_API_KEY, process.env.GEMINI_API_KEY]
    .map((key) => key?.trim())
    .filter((key): key is string => Boolean(key) && key!.length >= 8);
  const withoutConfigured = configured.reduce((out, key) => out.split(key).join('[REDACTED]'), text);

  return SECRET_PATTERNS.reduce(
    (out, pattern) => out.replace(pattern, (_match: string, prefix: unknown) => (typeof prefix === 'string' ? `${prefix}[REDACTED]` : '[REDACTED]')),
    withoutConfigured
  );
}
function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Provider response did not contain valid JSON');
  }
}

function parseRetryDelayMs(headers: Headers): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const sec = Number(retryAfter);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(Math.ceil(sec * 1000), 6000);
    }
  }
  const resetTokens = headers.get('x-ratelimit-reset-tokens');
  if (resetTokens) {
    const match = resetTokens.match(/([\d.]+)\s*(ms|s)/i);
    if (match) {
      const val = Number(match[1]);
      const ms = match[2].toLowerCase() === 's' ? val * 1000 : val;
      if (Number.isFinite(ms) && ms > 0) {
        return Math.min(Math.ceil(ms), 6000);
      }
    }
  }
  return 1500;
}

async function listAvailableGroqChatModels(apiKey: string, baseUrl: string): Promise<string[]> {
  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { data?: Array<{ id?: string }> };
    const preferredOrder = [
      'openai/gpt-oss-20b',
      'llama-3.3-70b-versatile',
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'llama-3.1-8b-instant',
      'openai/gpt-oss-120b',
    ];
    const filtered = (body.data || [])
      .map((m) => String(m.id || ''))
      .filter(
        (id) =>
          id &&
          !/whisper|tts|playai|guard|safeguard|prompt-guard|orpheus|compound/i.test(id)
      );
    return filtered.sort((a, b) => {
      const ia = preferredOrder.indexOf(a);
      const ib = preferredOrder.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  } catch {
    return [];
  }
}

async function callSingleGroqModel<T>(
  apiKey: string,
  baseUrl: string,
  model: string,
  opts: StructuredAICallOptions<T>
): Promise<{
  data: T;
  model: string;
  token_usage: number;
}> {
  const systemWithSchema = `${opts.systemPrompt}\n\nYou MUST respond with ONLY a single valid JSON object matching this exact schema:\n${opts.schemaDescription}`;
  let useJsonMode = true;
  let tokenBudget = Math.max(opts.maxTokens ?? 1800, 1200);

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const requestBody: Record<string, unknown> = {
        model,
        temperature: 0.1,
        max_tokens: tokenBudget,
        messages: [
          { role: 'system', content: systemWithSchema },
          { role: 'user', content: opts.userPrompt },
        ],
      };
      if (useJsonMode) {
        requestBody.response_format = { type: 'json_object' };
      }

      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(22000),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        const isJsonModeErr = response.status === 400 && /json_validate_failed|response_format/i.test(errBody);
        const isTransient = response.status === 429 || response.status >= 500;
        const err = new Error(`Groq (${model}) HTTP ${response.status}: ${errBody.slice(0, 220)}`);

        if (isJsonModeErr && attempt === 0) {
          lastErr = err;
          useJsonMode = false;
          tokenBudget = Math.max(tokenBudget, 2400);
          continue;
        }
        if (isTransient && attempt === 0) {
          lastErr = err;
          const waitMs = parseRetryDelayMs(response.headers);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw err;
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { total_tokens?: number };
      };
      const rawContent = payload.choices?.[0]?.message?.content;
      if (!rawContent) {
        if (attempt === 0) {
          tokenBudget = Math.min(tokenBudget * 2, 4096);
          lastErr = new Error(`Groq (${model}) returned empty content`);
          continue;
        }
        throw new Error(`Groq (${model}) returned empty content`);
      }
      const parsed = extractJsonObject(rawContent);
      const validated = opts.schema.parse(parsed);
      return {
        data: validated,
        model,
        token_usage: payload.usage?.total_tokens ?? 0,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (
        attempt === 0 &&
        /timeout|fetch|network|429|50\d|rate limit|valid JSON|Zod/i.test(lastErr.message)
      ) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr ?? new Error(`Groq (${model}) call failed`);
}

async function callGroq<T>(opts: StructuredAICallOptions<T>): Promise<{
  data: T;
  model: string;
  token_usage: number;
  intra_fallback_reason: string | null;
}> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }
  const baseUrl = normalizeGroqBaseUrl(process.env.GROQ_BASE_URL);
  const primaryModel = process.env.GROQ_TEXT_MODEL?.trim() || 'llama-3.3-70b-versatile';
  const candidateModels = [primaryModel];
  let discoveredModelsLoaded = false;

  const errors: string[] = [];
  for (let i = 0; i < candidateModels.length; i++) {
    const model = candidateModels[i];
    try {
      const res = await callSingleGroqModel(apiKey, baseUrl, model, opts);
      return {
        ...res,
        intra_fallback_reason: i > 0 ? errors.join(' | ') : null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[AI Router] Groq model "${model}" failed:`, redactSecrets(msg).slice(0, 180));
      errors.push(msg);
      if (/HTTP 401|HTTP 403|invalid_api_key/i.test(msg)) {
        break;
      }
      // Try at most 1 permitted fallback model in the user's Groq project before failing over to Gemini
      if (!discoveredModelsLoaded) {
        discoveredModelsLoaded = true;
        const available = await listAvailableGroqChatModels(apiKey, baseUrl);
        for (const alt of available) {
          if (!candidateModels.includes(alt) && candidateModels.length < 2) {
            candidateModels.push(alt);
          }
        }
      }
    }
  }
  throw new Error(errors.join(' | '));
}

let cachedGeminiClient: { apiKey: string; client: GoogleGenAI } | null = null;

function getGeminiClient(apiKey: string): GoogleGenAI {
  if (cachedGeminiClient && cachedGeminiClient.apiKey === apiKey) {
    return cachedGeminiClient.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedGeminiClient = { apiKey, client };
  return client;
}

async function callGemini<T>(opts: StructuredAICallOptions<T>): Promise<{
  data: T;
  model: string;
  token_usage: number;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }
  const configuredModel = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
  const candidateModels = Array.from(
    new Set([configuredModel, 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'])
  );

  const ai = getGeminiClient(apiKey);
  const systemInstruction = `${opts.systemPrompt}\n\nRespond ONLY with a single valid JSON object matching this exact schema:\n${opts.schemaDescription}`;

  let lastErr: Error | null = null;
  for (const model of candidateModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: opts.userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
          },
        });
        const text = response.text;
        if (!text) {
          throw new Error(`Gemini (${model}) returned empty response text`);
        }
        const parsed = extractJsonObject(text);
        const validated = opts.schema.parse(parsed);
        const tokenUsage =
          (response.usageMetadata?.totalTokenCount as number | undefined) ??
          Math.round((opts.userPrompt.length + text.length) / 4);
        return {
          data: validated,
          model,
          token_usage: tokenUsage,
        };
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        if (attempt === 0 && /429|503|500|timeout|unavailable/i.test(lastErr.message)) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        break;
      }
    }
    if (lastErr && /403|PERMISSION_DENIED|API_KEY_INVALID/i.test(lastErr.message)) {
      break;
    }
  }
  throw lastErr ?? new Error('Gemini call failed');
}

export async function executeStructuredAI<T>(
  opts: StructuredAICallOptions<T>
): Promise<StructuredAICallResult<T>> {
  if (testMockExecutor) {
    return testMockExecutor(opts);
  }

  const startedAt = Date.now();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!groqKey && !geminiKey) {
    throw new Error(
      'No AI provider credentials configured. Set GROQ_API_KEY or GEMINI_API_KEY in server environment secrets.'
    );
  }

  let fallbackReason: string | null = null;

  if (groqKey) {
    try {
      const groqRes = await callGroq(opts);
      return {
        data: groqRes.data,
        provider: 'groq',
        model: groqRes.model,
        fallback_used: Boolean(groqRes.intra_fallback_reason),
        fallback_reason: groqRes.intra_fallback_reason,
        latency_ms: Date.now() - startedAt,
        token_usage: groqRes.token_usage,
      };
    } catch (err) {
      fallbackReason = redactSecrets(err instanceof Error ? err.message : 'Groq primary provider unavailable');
      if (!geminiKey) {
        throw new Error(`Groq primary failed and no GEMINI_API_KEY fallback is configured: ${fallbackReason}`, { cause: err });
      }
    }
  } else {
    fallbackReason = 'GROQ_API_KEY not configured; routed directly to Gemini fallback';
  }

  // Fallback to Gemini
  const geminiRes = await callGemini(opts);
  return {
    data: geminiRes.data,
    provider: 'gemini',
    model: geminiRes.model,
    fallback_used: true,
    fallback_reason: fallbackReason,
    latency_ms: Date.now() - startedAt,
    token_usage: geminiRes.token_usage,
  };
}

export interface AICacheContext {
  db: Database.Database;
  datasetVersion: string;
  companyCode: string;
  agentRole: string;
  corpusFingerprint: string;
  bypassCache?: boolean;
}

export function clearAICache(db: Database.Database, companyCode?: string): number {
  if (companyCode) {
    return db.prepare('DELETE FROM ai_cache WHERE company_code = ?').run(companyCode.toUpperCase()).changes;
  }
  return db.prepare('DELETE FROM ai_cache').run().changes;
}

export async function executeCachedStructuredAI<T>(
  cacheCtx: AICacheContext,
  opts: StructuredAICallOptions<T>
): Promise<StructuredAICallResult<T> & { cache_hit: boolean }> {
  const key = crypto
    .createHash('sha256')
    .update(
      `${cacheCtx.datasetVersion}|${cacheCtx.companyCode}|${cacheCtx.agentRole}|${cacheCtx.corpusFingerprint}|${opts.systemPrompt}|${opts.userPrompt}`
    )
    .digest('hex');

  if (!cacheCtx.bypassCache) {
    const cached = cacheCtx.db
      .prepare('SELECT provider, model, response_json, token_usage FROM ai_cache WHERE cache_key = ?')
      .get(key) as
      | { provider: 'groq' | 'gemini' | 'mock'; model: string; response_json: string; token_usage: number }
      | undefined;
    if (cached) {
      try {
        const parsed = opts.schema.parse(JSON.parse(cached.response_json));
        return {
          data: parsed,
          provider: cached.provider,
          model: cached.model,
          fallback_used: false,
          fallback_reason: null,
          latency_ms: 1,
          token_usage: 0,
          cache_hit: true,
        };
      } catch {
        // Stale or mismatched schema entry; re-execute
      }
    }
  }

  const res = await executeStructuredAI(opts);
  try {
    cacheCtx.db
      .prepare(
        `INSERT INTO ai_cache (cache_key, dataset_version, company_code, agent_role, provider, model, response_json, token_usage, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           provider = excluded.provider,
           model = excluded.model,
           response_json = excluded.response_json,
           token_usage = excluded.token_usage,
           created_at = excluded.created_at`
      )
      .run(
        key,
        cacheCtx.datasetVersion,
        cacheCtx.companyCode,
        cacheCtx.agentRole,
        res.provider,
        res.model,
        JSON.stringify(res.data),
        res.token_usage,
        new Date().toISOString()
      );
  } catch {
    // Non-fatal cache write error
  }

  return { ...res, cache_hit: false };
}

export async function probeConfiguredProviders(): Promise<{
  groq: { configured: boolean; ok: boolean; model: string; latency_ms: number; error: string | null };
  gemini: { configured: boolean; ok: boolean; model: string; latency_ms: number; error: string | null };
}> {
  const pingSchema = z.object({ ok: z.boolean() });
  const pingOpts: StructuredAICallOptions<{ ok: boolean }> = {
    systemPrompt: 'Connectivity test.',
    userPrompt: 'Return {"ok": true}.',
    schema: pingSchema,
    schemaDescription: '{"ok": boolean}',
    maxTokens: 1024,
  };

  if (testMockExecutor) {
    return {
      groq: {
        configured: Boolean(process.env.GROQ_API_KEY?.trim()),
        ok: true,
        model: process.env.GROQ_TEXT_MODEL?.trim() || 'llama-3.3-70b-versatile',
        latency_ms: 5,
        error: null,
      },
      gemini: {
        configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        ok: true,
        model: process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen',
        latency_ms: 5,
        error: null,
      },
    };
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  const groqStart = Date.now();
  let groqResult = {
    configured: Boolean(groqKey),
    ok: false,
    model: process.env.GROQ_TEXT_MODEL?.trim() || 'llama-3.3-70b-versatile',
    latency_ms: 0,
    error: groqKey ? null : ('GROQ_API_KEY not configured' as string | null),
  };

  if (groqKey) {
    try {
      const res = await callGroq(pingOpts);
      groqResult = {
        configured: true,
        ok: res.data.ok === true,
        model: res.model,
        latency_ms: Date.now() - groqStart,
        error: res.intra_fallback_reason ? `Switched to ${res.model}: ${res.intra_fallback_reason}` : null,
      };
    } catch (err) {
      groqResult = {
        configured: true,
        ok: false,
        model: groqResult.model,
        latency_ms: Date.now() - groqStart,
        error: redactSecrets(err instanceof Error ? err.message : 'Groq probe failed'),
      };
    }
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const geminiStart = Date.now();
  let geminiResult = {
    configured: Boolean(geminiKey),
    ok: false,
    model: process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen',
    latency_ms: 0,
    error: geminiKey ? null : ('GEMINI_API_KEY not configured' as string | null),
  };

  if (geminiKey) {
    try {
      const res = await callGemini(pingOpts);
      geminiResult = {
        configured: true,
        ok: res.data.ok === true,
        model: res.model,
        latency_ms: Date.now() - geminiStart,
        error: null,
      };
    } catch (err) {
      geminiResult = {
        configured: true,
        ok: false,
        model: geminiResult.model,
        latency_ms: Date.now() - geminiStart,
        error: redactSecrets(err instanceof Error ? err.message : 'Gemini probe failed'),
      };
    }
  }

  return { groq: groqResult, gemini: geminiResult };
}
