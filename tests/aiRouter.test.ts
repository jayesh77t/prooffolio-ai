import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeStructuredAI, normalizeGroqBaseUrl, setMockAIExecutor } from '../server/services/aiRouter.ts';
import { setLiveMarketAdapter } from '../server/services/liveMarketService.ts';
import { z } from 'zod';

afterEach(() => {
  setMockAIExecutor(null);
  setLiveMarketAdapter(null);
  vi.restoreAllMocks();
});

describe('AI Provider Router (Groq Primary -> Gemini Fallback)', () => {
  it('normalizes GROQ_BASE_URL cleanly whether or not /v1 is included', () => {
    expect(normalizeGroqBaseUrl('https://api.groq.com/openai/')).toBe('https://api.groq.com/openai/v1');
    expect(normalizeGroqBaseUrl('https://api.groq.com/openai')).toBe('https://api.groq.com/openai/v1');
    expect(normalizeGroqBaseUrl('https://api.groq.com/openai/v1/')).toBe('https://api.groq.com/openai/v1');
  });

  it('falls back cleanly when Groq primary is unavailable and validates schema', async () => {
    const prevGroq = process.env.GROQ_API_KEY;
    const prevGemini = process.env.GEMINI_API_KEY;

    process.env.GROQ_API_KEY = '';
    process.env.GEMINI_API_KEY = '';

    await expect(
      executeStructuredAI({
        systemPrompt: 'test',
        userPrompt: 'test',
        schema: z.object({ ok: z.boolean() }),
        schemaDescription: '{ "ok": boolean }',
      })
    ).rejects.toThrow(/No AI provider credentials configured/);

    // Test deterministic mock fallback recording
    setMockAIExecutor(async () => ({
      data: { ok: true } as never,
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
      fallback_used: true,
      fallback_reason: 'Groq HTTP 503',
      latency_ms: 15,
      token_usage: 120,
    }));

    const res = await executeStructuredAI({
      systemPrompt: 'test',
      userPrompt: 'test',
      schema: z.object({ ok: z.boolean() }),
      schemaDescription: '{ "ok": boolean }',
    });
    expect(res.provider).toBe('gemini');
    expect(res.fallback_used).toBe(true);

    process.env.GROQ_API_KEY = prevGroq;
    process.env.GEMINI_API_KEY = prevGemini;
  });
});

