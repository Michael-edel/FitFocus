import { describe, expect, it } from 'vitest';
import { checkAiBudgetGuard, evaluateAiBudgetGuard } from '../functions/api/_lib/ai_budget_guard';

describe('AI budget guard', () => {
  it('marks each independently exhausted budget', () => {
    expect(evaluateAiBudgetGuard(
      { callsToday: 5, costUserToday: 1.2, costTotalToday: 8 },
      { maxCallsPerUserDay: 5, maxCostPerUserDay: 2, maxCostTotalDay: 8 },
    )).toMatchObject({ exceeded: true, exceedCalls: true, exceedUserCost: false, exceedTotalCost: true });
  });

  it('reads all counters and treats malformed aggregate values as zero', async () => {
    const rows = [{ ai_calls: '3', estimated_cost_usd: 'bad' }, { cost: 4.5 }];
    const calls: Array<{ sql: string; binds: unknown[] }> = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...binds: unknown[]) => ({
          first: async () => { calls.push({ sql, binds }); return rows.shift(); },
        }),
      }),
    } as unknown as D1Database;
    await expect(checkAiBudgetGuard({
      db, userId: 'user-1', dayStart: 1, maxCallsPerUserDay: 4, maxCostPerUserDay: 1, maxCostTotalDay: 5,
    })).resolves.toMatchObject({ callsToday: 3, costUserToday: 0, costTotalToday: 4.5, exceeded: false });
    expect(calls[0].sql).toContain('FROM user_cost_daily WHERE user_id = ? AND day = ?');
    expect(calls[0].binds).toEqual(['user-1', '1970-01-01']);
    expect(calls[1].sql).toContain('FROM user_cost_daily WHERE day = ?');
    expect(calls[1].sql).toContain('NOT EXISTS');
    expect(calls[1].binds).toEqual(['1970-01-01', 1, '1970-01-01']);
  });

  it('falls back to detailed events for a user without a daily rollup', async () => {
    const rows = [null, { cost: 4.5 }, { ai_calls: 2, estimated_cost_usd: 1.25 }];
    const calls: Array<{ sql: string; binds: unknown[] }> = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...binds: unknown[]) => ({
          first: async () => { calls.push({ sql, binds }); return rows.shift(); },
        }),
      }),
    } as unknown as D1Database;

    await expect(checkAiBudgetGuard({
      db, userId: 'user-1', dayStart: 1, maxCallsPerUserDay: 3, maxCostPerUserDay: 2, maxCostTotalDay: 5,
    })).resolves.toMatchObject({ callsToday: 2, costUserToday: 1.25, costTotalToday: 4.5, exceeded: false });
    expect(calls[2].sql).toContain('FROM ai_events WHERE user_id = ? AND ts >= ?');
    expect(calls[2].binds).toEqual(['user-1', 1]);
  });
});
