import { describe, expect, it } from 'vitest';
import {
  AI_EVENT_CLEANUP_BATCH_SIZE,
  AI_EVENT_GLOBAL_DAILY_BUDGET,
  AI_EVENT_USER_DAILY_BUDGET,
  cleanupOldAiEvents,
  logAiEvent,
  logAiUsage,
  parseAiTelemetryFeature,
} from '../functions/api/_lib/ai_telemetry';

describe('AI telemetry', () => {
  it('falls back to the legacy ai_events schema without interrupting delivery', async () => {
    const statements: Array<{ sql: string; binds: unknown[] }> = [];
    const db = {
      prepare(sql: string) {
        const statement = {
          binds: [] as unknown[],
          bind(...binds: unknown[]) { this.binds = binds; return this; },
          async run() {
            statements.push({ sql, binds: this.binds });
            if (sql.includes('user_cost_daily')) throw new Error('legacy rollup schema');
            if (sql.includes('INSERT INTO ai_events') && sql.includes('estimated_cost_usd')) throw new Error('legacy event schema');
            return { success: true };
          },
        };
        return statement;
      },
    };
    await logAiEvent({ DB: db as unknown as D1Database }, {
      userId: 'user-1', feature: 'coach_advice', status: 200, latencyMs: 12, safeMode: false, model: 'model-1', totalTokens: 4,
    });
    expect(statements).toHaveLength(3);
    expect(statements[2].sql).not.toContain('estimated_cost_usd');
    expect(statements[2].sql).toContain('COUNT(*) FROM ai_events');
    expect(statements[2].binds).not.toContain('model-1');
  });

  it('rolls up budget counters while atomically bounding detailed events', async () => {
    const statements: Array<{ sql: string; binds: unknown[] }> = [];
    const db = {
      prepare(sql: string) {
        return {
          binds: [] as unknown[],
          bind(...binds: unknown[]) { this.binds = binds; return this; },
          async run() { statements.push({ sql, binds: this.binds }); return { success: true, meta: { changes: 1 } }; },
        };
      },
    };

    await logAiEvent({ DB: db as unknown as D1Database }, {
      userId: 'user-1', feature: 'weekly_menu', status: 200, latencyMs: 12, safeMode: false,
      inputTokens: 3, outputTokens: 4, totalTokens: 7, estimatedCostUsd: 0.01,
    });

    expect(statements[0].sql).toContain('INSERT INTO user_cost_daily');
    expect(statements[0].sql).toContain('ON CONFLICT(user_id, day) DO UPDATE');
    expect(statements[1].sql).toContain('COUNT(*) FROM ai_events WHERE user_id = ?');
    expect(statements[1].sql).toContain('COUNT(*) FROM ai_events WHERE ts >= ?');
    expect(statements[1].binds).toContain(AI_EVENT_USER_DAILY_BUDGET);
    expect(statements[1].binds).toContain(AI_EVENT_GLOBAL_DAILY_BUDGET);
  });

  it('aggregates compact usage without request content', async () => {
    const writes: Array<{ key: string; value: string }> = [];
    const env = {
      FITFOCUS_KV: {
        async get() { return JSON.stringify({ count: 2, totalLatency: 5 }); },
        async put(key: string, value: string) { writes.push({ key, value }); },
      },
    };
    await logAiUsage(env, { identity: 'user-1', feature: 'coach_advice', status: 500, latency: 8, bytesIn: 12, cacheHit: true });
    const usage = JSON.parse(writes[0].value);
    expect(usage).toMatchObject({ count: 3, errorCount: 1, totalLatency: 13, totalBytesIn: 12, cacheHits: 1, lastStatus: 500 });
    expect(writes[0].key).toContain(':user-1:coach_advice');
  });

  it('drops unknown and oversized telemetry dimensions before persistence', async () => {
    let prepares = 0;
    let gets = 0;
    let puts = 0;
    const env = {
      DB: { prepare() { prepares += 1; throw new Error('must not prepare'); } } as unknown as D1Database,
      FITFOCUS_KV: {
        async get() { gets += 1; return null; },
        async put() { puts += 1; },
      },
    };

    await logAiEvent(env, {
      userId: 'user-1', feature: 'attacker-controlled', status: 429, latencyMs: 1, safeMode: false,
    });
    await logAiUsage(env, {
      identity: 'user-1', feature: 'x'.repeat(64), status: 429, latency: 1, bytesIn: 64,
    });

    for (const feature of [
      'ai',
      'coach',
      'coach_advice',
      'council_architect',
      'council_chairman',
      'council_nutritionist',
      'council_physiologist',
      'council_psychologist',
      'family_menu',
      'family_menu_repair',
      'foodphoto',
      'foodphoto_enhanced',
      'menu_week',
      'personal_plan',
      'plateau',
      'recipe',
      'weekly_menu',
      'weekly_plan',
      'wis_text',
    ]) {
      expect(parseAiTelemetryFeature(feature)).toBe(feature);
    }
    expect(parseAiTelemetryFeature('attacker-controlled')).toBeNull();
    expect(prepares).toBe(0);
    expect(gets).toBe(0);
    expect(puts).toBe(0);
  });

  it('deletes expired detailed events in a bounded batch', async () => {
    const runs: Array<{ sql: string; binds: unknown[] }> = [];
    const db = {
      prepare(sql: string) {
        return {
          binds: [] as unknown[],
          bind(...binds: unknown[]) { this.binds = binds; return this; },
          async run() { runs.push({ sql, binds: this.binds }); return { success: true, meta: { changes: 7 } }; },
        };
      },
    };

    await expect(cleanupOldAiEvents(db as unknown as D1Database, 12345, Number.POSITIVE_INFINITY)).resolves.toBe(7);
    expect(runs[0].sql).toContain('SELECT id FROM ai_events WHERE ts < ? ORDER BY ts ASC LIMIT ?');
    expect(runs[0].binds).toEqual([12345, AI_EVENT_CLEANUP_BATCH_SIZE]);
  });
});
