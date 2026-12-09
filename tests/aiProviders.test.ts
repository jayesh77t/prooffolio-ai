import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const geminiMock = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: geminiMock.generateContent };
  },
}));

import {
  executeStructuredAI,
  getProviderHealthStatus,
  probeConfiguredProviders,
  redactSecrets,
  setMockAIExecutor,
} from '../server/services/aiRouter.ts';

const schema = z.object({ answer: z.string() });
const callOptions = {
  systemPrompt: 'You are a test agent.',
  userPrompt: 'Say hello.',
  schema,
  schemaDescription: '{"answer": string}',
  maxTokens: 200,
};

interface FetchCall {
  url: string;
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
}

function groqResponse(content: string, tokens = 42): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: tokens } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function errorResponse(status: number, body: string, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers });
}

/** Installs a fetch stub that serves `/chat/completions` from a queue and rejects `/models` discovery. */
function stubGroq(queue: Array<() => Response>): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/models')) return errorResponse(500, 'no discovery');
      calls.push({
        url: String(url),
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      const next = queue.shift();
      if (!next) throw new Error('unexpected extra Groq call');
      return next();
    })
  );
  return calls;
}

describe('AI provider router', () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    setMockAIExecutor(null);
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_BASE_URL;
    delete process.env.GROQ_TEXT_MODEL;
    geminiMock.generateContent.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = { ...envBackup };
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('Groq primary', () => {
    beforeEach(() => {
      process.env.GROQ_API_KEY = 'gsk_test_key_123456';
    });

    it('calls the OpenAI-compatible endpoint with bearer auth and JSON mode, and parses fenced JSON', async () => {
      const calls = stubGroq([() => groqResponse('```json\n{"answer":"hi"}\n```', 77)]);
      const result = await executeStructuredAI(callOptions);

      expect(result).toMatchObject({ data: { answer: 'hi' }, provider: 'groq', fallback_used: false, token_usage: 77 });
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect(calls[0].headers.Authorization).toBe('Bearer gsk_test_key_123456');
      expect(calls[0].body?.response_format).toEqual({ type: 'json_object' });
      expect(calls[0].body?.temperature).toBe(0.1);
      const messages = (calls[0].body?.messages ?? []) as Array<{ role: string; content: string }>;
      expect(messages.find((m) => m.role === 'system')?.content).toContain('{"answer": string}');
    });

    it('retries once after a rate limit using the Retry-After header', async () => {
      const calls = stubGroq([() => errorResponse(429, 'slow down', { 'retry-after': '0.001' }), () => groqResponse('{"answer":"ok"}')]);
      const result = await executeStructuredAI(callOptions);
      expect(result.data.answer).toBe('ok');
      expect(calls).toHaveLength(2);
    });

    it('drops JSON mode and raises the token budget when the provider rejects response_format', async () => {
      const calls = stubGroq([
        () => errorResponse(400, '{"error":{"code":"json_validate_failed"}}'),
        () => groqResponse('Here you go: {"answer":"plain"} thanks'),
      ]);
      const result = await executeStructuredAI(callOptions);
      expect(result.data.answer).toBe('plain');
      expect(calls[1].body?.response_format).toBeUndefined();
      expect(Number(calls[1].body?.max_tokens)).toBeGreaterThanOrEqual(2400);
    });

    it('does not retry authentication failures', async () => {
      const calls = stubGroq([() => errorResponse(401, '{"error":"invalid_api_key"}')]);
      await expect(executeStructuredAI(callOptions)).rejects.toThrow(/Groq primary failed and no GEMINI_API_KEY fallback/);
      expect(calls).toHaveLength(1);
    });

    it('keeps the original cause when no fallback exists, and never exposes the API key', async () => {
      stubGroq([() => errorResponse(403, 'key gsk_test_key_123456 rejected')]);
      const error = await executeStructuredAI(callOptions).catch((e: unknown) => e as Error);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/HTTP 403/);
      expect((error as Error).message).not.toContain('gsk_test_key_123456');
      expect((error as Error).cause).toBeInstanceOf(Error);
    });

    it('rejects responses that do not match the schema after one retry', async () => {
      vi.useFakeTimers();
      stubGroq([() => groqResponse('{"wrong":1}'), () => groqResponse('{"wrong":2}')]);
      const pending = executeStructuredAI(callOptions).catch((e: unknown) => e as Error);
      await vi.advanceTimersByTimeAsync(2000);
      const error = await pending;
      vi.useRealTimers();
      expect(error).toBeInstanceOf(Error);
    });

    it('honours GROQ_BASE_URL and GROQ_TEXT_MODEL', async () => {
      process.env.GROQ_BASE_URL = 'https://proxy.example.com/openai/';
      process.env.GROQ_TEXT_MODEL = 'custom-model';
      const calls = stubGroq([() => groqResponse('{"answer":"x"}')]);
      const result = await executeStructuredAI(callOptions);
      expect(calls[0].url).toBe('https://proxy.example.com/openai/v1/chat/completions');
      expect(calls[0].body?.model).toBe('custom-model');
      expect(result.model).toBe('custom-model');
    });
  });

  describe('Gemini fallback', () => {
    beforeEach(() => {
      process.env.GROQ_API_KEY = 'gsk_test_key_123456';
      process.env.GEMINI_API_KEY = 'AIzaSyTESTKEY1234567890abcdef';
    });

    it('falls back to Gemini with a redacted reason when Groq fails', async () => {
      stubGroq([
        () => errorResponse(500, 'upstream exploded for Bearer gsk_test_key_123456', { 'retry-after': '0.001' }),
        () => errorResponse(500, 'still broken', { 'retry-after': '0.001' }),
      ]);
      geminiMock.generateContent.mockResolvedValue({ text: '{"answer":"from gemini"}', usageMetadata: { totalTokenCount: 55 } });

      const result = await executeStructuredAI(callOptions);
      expect(result).toMatchObject({ provider: 'gemini', fallback_used: true, token_usage: 55, data: { answer: 'from gemini' } });
      expect(result.fallback_reason).toMatch(/HTTP 500/);
      expect(result.fallback_reason).not.toContain('gsk_test_key_123456');
      const request = geminiMock.generateContent.mock.calls[0][0] as { config: { responseMimeType: string; systemInstruction: string } };
      expect(request.config.responseMimeType).toBe('application/json');
      expect(request.config.systemInstruction).toContain('{"answer": string}');
    });

    it('routes straight to Gemini when only a Gemini key is configured', async () => {
      delete process.env.GROQ_API_KEY;
      geminiMock.generateContent.mockResolvedValue({ text: '{"answer":"direct"}' });
      const result = await executeStructuredAI(callOptions);
      expect(result.provider).toBe('gemini');
      expect(result.fallback_reason).toMatch(/GROQ_API_KEY not configured/);
      expect(result.token_usage).toBeGreaterThan(0);
    });

    it('stops trying further Gemini models after a permission error', async () => {
      delete process.env.GROQ_API_KEY;
      geminiMock.generateContent.mockRejectedValue(new Error('403 PERMISSION_DENIED'));
      await expect(executeStructuredAI(callOptions)).rejects.toThrow(/PERMISSION_DENIED/);
      expect(geminiMock.generateContent).toHaveBeenCalledTimes(1);
    });

    it('fails when Gemini returns empty text', async () => {
      delete process.env.GROQ_API_KEY;
      geminiMock.generateContent.mockResolvedValue({ text: '' });
      await expect(executeStructuredAI(callOptions)).rejects.toThrow(/empty response text/);
    });
  });

  it('refuses to run without any provider credentials', async () => {
    await expect(executeStructuredAI(callOptions)).rejects.toThrow(/No AI provider credentials configured/);
  });

  it('reports provider health from environment configuration', () => {
    expect(getProviderHealthStatus()).toMatchObject({ groq_configured: false, gemini_configured: false, active_primary: 'none' });
    process.env.GEMINI_API_KEY = 'x';
    expect(getProviderHealthStatus().active_primary).toBe('gemini');
    process.env.GROQ_API_KEY = 'y';
    process.env.GROQ_TEXT_MODEL = 'm1';
    expect(getProviderHealthStatus()).toMatchObject({ active_primary: 'groq', groq_model: 'm1' });
  });

  it('probes configured providers and redacts secrets in reported errors', async () => {
    process.env.GROQ_API_KEY = 'gsk_test_key_123456';
    stubGroq([() => errorResponse(401, 'bad key gsk_test_key_123456')]);
    const probe = await probeConfiguredProviders();
    expect(probe.groq).toMatchObject({ configured: true, ok: false });
    expect(probe.groq.error).not.toContain('gsk_test_key_123456');
    expect(probe.gemini).toMatchObject({ configured: false, ok: false });
  });

  describe('redactSecrets', () => {
    it('removes API keys, bearer tokens and query credentials', () => {
      const dirty =
        'Failed Bearer abc.def-ghi_12345 with gsk_ABCDEFGH12345678 and AIzaSyA1B2C3D4E5F6G7H8I9J0K1 via https://x.test/v1?key=SECRET123&alt=json sk-proj_abcdefghijkl';
      const clean = redactSecrets(dirty);
      for (const secret of ['abc.def-ghi_12345', 'gsk_ABCDEFGH12345678', 'AIzaSyA1B2C3D4E5F6G7H8I9J0K1', 'SECRET123', 'sk-proj_abcdefghijkl']) {
        expect(clean).not.toContain(secret);
      }
      expect(clean).toContain('alt=json');
      expect(clean).toContain('key=[REDACTED]');
    });

    it('leaves ordinary text untouched', () => {
      expect(redactSecrets('Groq (llama) HTTP 500: upstream error')).toBe('Groq (llama) HTTP 500: upstream error');
    });
  });
});
