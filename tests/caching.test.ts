import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { initSchema } from '../server/db/database.ts';
import { executeCachedStructuredAI, setMockAIExecutor } from '../server/services/aiRouter.ts';
import { setLiveMarketAdapter, syncTickerLive } from '../server/services/liveMarketService.ts';
import { z } from 'zod';
import { createTestDb } from './helpers/testDb.ts';

afterEach(() => {
  setMockAIExecutor(null);
  setLiveMarketAdapter(null);
  vi.restoreAllMocks();
});

describe('Efficiency: TTL Market Sync Caching & Dataset-Versioned AI Cache', () => {
  it('skips redundant Yahoo Finance HTTP calls within the 5-minute TTL unless force=true', async () => {
    const db = createTestDb();

    const quoteSpy = vi.fn(async (sym: string) => ({
      symbol: sym,
      longName: 'Tata Consultancy Services',
      regularMarketPrice: 4120.5,
      regularMarketChangePercent: 0.8,
      trailingPE: 29.1,
      marketCap: 15000000000000,
      averageDailyVolume3Month: 2100000,
    }));

    setLiveMarketAdapter({
      quote: quoteSpy,
      chart: async () => ({
        quotes: [{ date: '2026-12-09T00:00:00Z', open: 4100, high: 4130, low: 4090, close: 4120.5, volume: 2100000 }],
      }),
      quoteSummary: async () => ({}),
      search: async () => ({ news: [] }),
      fetchRss: async () => [],
    });

    const first = await syncTickerLive(db, 'TCS.NS');
    expect(first.cached).toBe(false);
    expect(quoteSpy).toHaveBeenCalledTimes(1);

    const second = await syncTickerLive(db, 'TCS.NS');
    expect(second.cached).toBe(true);
    expect(second.price).toBe(4120.5);
    expect(quoteSpy).toHaveBeenCalledTimes(1);

    const forced = await syncTickerLive(db, 'TCS.NS', { force: true });
    expect(forced.cached).toBe(false);
    expect(quoteSpy).toHaveBeenCalledTimes(2);
  });

  it('serves identical research corpus prompts from ai_cache and invalidates on datasetVersion change', async () => {
    const db = new Database(':memory:');
    initSchema(db);

    let aiCalls = 0;
    setMockAIExecutor(async () => {
      aiCalls += 1;
      return {
        data: { verdict: 'ok' } as never,
        provider: 'groq',
        model: 'llama-3.3-70b-versatile',
        fallback_used: false,
        fallback_reason: null,
        latency_ms: 12,
        token_usage: 150,
      };
    });

    const opts = {
      systemPrompt: 'sys',
      userPrompt: 'user prompt',
      schema: z.object({ verdict: z.string() }),
      schemaDescription: '{"verdict": string}',
    };

    const r1 = await executeCachedStructuredAI(
      {
        db,
        datasetVersion: 'live-market-feed',
        companyCode: 'TCS.NS',
        agentRole: 'RESEARCH_ANALYST',
        corpusFingerprint: 'hash-v1',
      },
      opts
    );
    expect(r1.cache_hit).toBe(false);
    expect(aiCalls).toBe(1);

    const r2 = await executeCachedStructuredAI(
      {
        db,
        datasetVersion: 'live-market-feed',
        companyCode: 'TCS.NS',
        agentRole: 'RESEARCH_ANALYST',
        corpusFingerprint: 'hash-v1',
      },
      opts
    );
    expect(r2.cache_hit).toBe(true);
    expect(aiCalls).toBe(1);

    const r3 = await executeCachedStructuredAI(
      {
        db,
        datasetVersion: 'v2.0-uploaded',
        companyCode: 'TCS.NS',
        agentRole: 'RESEARCH_ANALYST',
        corpusFingerprint: 'hash-v1',
      },
      opts
    );
    expect(r3.cache_hit).toBe(false);
    expect(aiCalls).toBe(2);
  });
});

