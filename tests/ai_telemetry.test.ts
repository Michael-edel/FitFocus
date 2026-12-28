import { describe, expect, it } from 'vitest';
import { aiTelemetryFeature, logAiEvent, logAiUsage, parseAiFeature } from '../functions/api/_lib/ai_telemetry';

describe('AI telemetry', () => {
  it('preserves supported feature labels and the default for requests without a label', () => {
    for (const name of [
      'ai', 'coach', 'advice', 'coach_advice', 'weekly_menu', 'weekly_plan', 'menu_week',
      'personal_plan', 'family_menu', 'family_menu_repair', 'foodphoto', 'foodphoto_enhanced',
      'plateau', 'wis_text', 'recipe', 'council_architect', 'council_nutritionist',
      'council_physiologist', 'council_psychologist', 'council_chairman',
    ]) expect(parseAiFeature(name)).toBe(name);
    expect(parseAiFeature('  advice  ')).toBe('advice');
    for (const raw of [null, undefined, '', '  ']) expect(parseAiFeature(raw)).toBe('ai');
  });

  it('uses a single fallback bucket for unrecognized labels', () => {
    expect(aiTelemetryFeature('weekly_menu')).toBe('weekly_menu');
    expect(aiTelemetryFeature('unknown-one')).toBe('ai');
    expect(aiTelemetryFeature('unknown-two')).toBe('ai');
  });

  it('falls back to the legacy ai_events schema without interrupting delivery', async () => {
    const statements: Array<{ sql: string; binds: unknown[] }> = [];
    const db = {
      prepare(sql: string) {
        const statement = {
          binds: [] as unknown[],
          bind(...binds: unknown[]) { this.binds = binds; return this; },
          async run() {
            statements.push({ sql, binds: this.binds });
            if (sql.includes('estimated_cost_usd')) throw new Error('legacy schema');
            return { success: true };
          },
        };
        return statement;
      },
    };
    await logAiEvent({ DB: db as unknown as D1Database }, {
      userId: 'user-1', feature: 'advice', status: 200, latencyMs: 12, safeMode: false,
      model: 'm'.repeat(200), error: 'e'.repeat(1024), totalTokens: 4,
    });
    expect(statements).toHaveLength(2);
    expect(statements[1].sql).not.toContain('estimated_cost_usd');
    expect(statements[0].binds[10]).toBe('m'.repeat(128));
    for (const { binds } of statements) expect(binds[9]).toBe('e'.repeat(512));
    expect(statements[1].binds).toHaveLength(10);
  });

  it('aggregates compact usage without request content', async () => {
    const writes: Array<{ key: string; value: string }> = [];
    const env = {
      FITFOCUS_KV: {
        async get() { return JSON.stringify({ count: 2, totalLatency: 5 }); },
        async put(key: string, value: string) { writes.push({ key, value }); },
      },
    };
    await logAiUsage(env, { identity: 'user-1', feature: 'advice', status: 500, latency: 8, bytesIn: 12, cacheHit: true });
    const usage = JSON.parse(writes[0].value);
    expect(usage).toMatchObject({ count: 3, errorCount: 1, totalLatency: 13, totalBytesIn: 12, cacheHits: 1, lastStatus: 500 });
    expect(writes[0].key).toContain(':user-1:advice');
  });
});
