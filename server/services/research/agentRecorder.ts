import type Database from 'better-sqlite3';
import type { AgentRole } from '../../../src/shared/types.ts';
import { newId } from '../../ids.ts';
import type { StructuredAICallResult } from '../aiRouter.ts';

export type AgentRunStatus = 'COMPLETED' | 'FAILED' | 'REVISED';

/** Persists one agent_runs row per agent call and accumulates run-level telemetry. */
export class AgentRecorder {
  totalTokens = 0;
  lastProvider = 'unknown';
  lastModel = 'unknown';
  fallbackTriggered = false;

  constructor(
    private readonly db: Database.Database,
    private readonly runId: string
  ) {}

  /** Records an LLM-backed agent call. */
  recordAi(role: AgentRole, status: AgentRunStatus, result: StructuredAICallResult<unknown>): void {
    this.totalTokens += result.token_usage;
    this.lastProvider = result.provider;
    this.lastModel = result.model;
    if (result.fallback_used) this.fallbackTriggered = true;
    this.insert(role, status, {
      provider: result.provider,
      model: result.model,
      fallbackUsed: result.fallback_used,
      latencyMs: result.latency_ms,
      tokens: result.token_usage,
      output: result.data,
    });
  }

  /** Records a deterministic (non-LLM) stage such as the verification gate or risk engine. */
  recordDeterministic(role: AgentRole, provider: string, model: string, latencyMs: number, output: unknown): void {
    this.insert(role, 'COMPLETED', { provider, model, fallbackUsed: false, latencyMs, tokens: 0, output });
  }

  private insert(
    role: AgentRole,
    status: AgentRunStatus,
    entry: {
      provider: string;
      model: string;
      fallbackUsed: boolean;
      latencyMs: number;
      tokens: number;
      output: unknown;
    }
  ): void {
    this.db
      .prepare(
        `INSERT INTO agent_runs (
          id, research_run_id, agent_role, status, provider, model, fallback_used,
          latency_ms, token_usage, output_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        newId('AG'),
        this.runId,
        role,
        status,
        entry.provider,
        entry.model,
        entry.fallbackUsed ? 1 : 0,
        entry.latencyMs,
        entry.tokens,
        JSON.stringify(entry.output),
        new Date().toISOString()
      );
  }
}
