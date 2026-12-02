import { safeJsonParseObject } from './json';

export type AiTelemetryEnv = {
  DB?: D1Database;
  FITFOCUS_KV?: {
    get(key: string, options?: { type?: 'text' | 'json' | 'arrayBuffer' | 'stream' }): Promise<unknown>;
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<unknown>;
  };
};

type UsageRecord = {
  count: number;
  errorCount: number;
  totalLatency: number;
  totalBytesIn: number;
  cacheHits: number;
  lastStatus: number;
  lastTs: number;
};

export const AI_TELEMETRY_FEATURE_MAX_LENGTH = 32;
export const AI_EVENT_USER_DAILY_BUDGET = 100;
export const AI_EVENT_GLOBAL_DAILY_BUDGET = 10_000;
export const AI_EVENT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const AI_EVENT_CLEANUP_BATCH_SIZE = 10_000;

export const AI_TELEMETRY_FEATURES = [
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
] as const;

export type AiTelemetryFeature = typeof AI_TELEMETRY_FEATURES[number];

const AI_TELEMETRY_FEATURE_SET = new Set<string>(AI_TELEMETRY_FEATURES);

/** Accepts only server-owned telemetry dimensions used by current or compatibility clients. */
export function parseAiTelemetryFeature(value: unknown): AiTelemetryFeature | null {
  if (typeof value !== 'string' || value.length > AI_TELEMETRY_FEATURE_MAX_LENGTH) return null;
  const feature = value.trim();
  return AI_TELEMETRY_FEATURE_SET.has(feature) ? feature as AiTelemetryFeature : null;
}

export type AiEventArgs = {
  userId: string;
  feature: string;
  status: number;
  latencyMs: number;
  safeMode: boolean;
  requestJson?: unknown;
  responseJson?: unknown;
  error?: string | null;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  isFallback?: boolean;
};

const EMPTY_USAGE_RECORD: UsageRecord = {
  count: 0, errorCount: 0, totalLatency: 0, totalBytesIn: 0, cacheHits: 0, lastStatus: 0, lastTs: 0,
};

type ChangesResult = {
  meta?: { changes?: number } | null;
  changes?: number;
};

function changesOf(result: ChangesResult | null | undefined): number {
  const changes = Number(result?.meta?.changes ?? result?.changes ?? 0);
  return Number.isFinite(changes) ? changes : 0;
}

function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function utcDayStart(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function normalizeCleanupLimit(value: unknown): number {
  const parsed = Number(value);
  const base = Number.isFinite(parsed) ? Math.floor(parsed) : AI_EVENT_CLEANUP_BATCH_SIZE;
  return Math.max(1, Math.min(AI_EVENT_CLEANUP_BATCH_SIZE, base));
}

async function recordAiDailyRollup(env: AiTelemetryEnv, args: AiEventArgs, now: number): Promise<void> {
  if (!env.DB) return;
  const inputTokens = Math.max(0, Math.round(Number(args.inputTokens || 0)));
  const outputTokens = Math.max(0, Math.round(Number(args.outputTokens || 0)));
  const totalTokens = Math.max(0, Math.round(Number(args.totalTokens || 0)));
  const estimatedCostUsd = Math.max(0, Number(args.estimatedCostUsd || 0));
  const latencyMs = Math.max(0, Math.round(args.latencyMs));
  await env.DB.prepare(
    `INSERT INTO user_cost_daily (
      user_id, day, ai_calls, input_tokens, output_tokens, total_tokens,
      estimated_cost_usd, fallback_calls, avg_latency_ms, p95_latency_ms, updated_at
    )
    SELECT
      ?, ?, COUNT(*) + 1,
      COALESCE(SUM(input_tokens), 0) + ?,
      COALESCE(SUM(output_tokens), 0) + ?,
      COALESCE(SUM(total_tokens), 0) + ?,
      COALESCE(SUM(estimated_cost_usd), 0) + ?,
      COALESCE(SUM(is_fallback), 0) + ?,
      CAST(ROUND((COALESCE(SUM(latency_ms), 0) + ?) / (COUNT(*) + 1)) AS INTEGER),
      0, ?
    FROM ai_events
    WHERE user_id = ? AND ts >= ?
    ON CONFLICT(user_id, day) DO UPDATE SET
      ai_calls = user_cost_daily.ai_calls + 1,
      input_tokens = user_cost_daily.input_tokens + excluded.input_tokens,
      output_tokens = user_cost_daily.output_tokens + excluded.output_tokens,
      total_tokens = user_cost_daily.total_tokens + excluded.total_tokens,
      estimated_cost_usd = user_cost_daily.estimated_cost_usd + excluded.estimated_cost_usd,
      fallback_calls = user_cost_daily.fallback_calls + excluded.fallback_calls,
      avg_latency_ms = CAST(ROUND(
        ((user_cost_daily.avg_latency_ms * user_cost_daily.ai_calls) + excluded.avg_latency_ms)
        / (user_cost_daily.ai_calls + 1)
      ) AS INTEGER),
      updated_at = excluded.updated_at`,
  ).bind(
    args.userId,
    utcDay(now),
    inputTokens,
    outputTokens,
    totalTokens,
    estimatedCostUsd,
    args.isFallback ? 1 : 0,
    latencyMs,
    now,
    args.userId,
    utcDayStart(now),
  ).run();
}

/** Writes privacy-safe AI delivery metrics; telemetry failures never affect a user request. */
export async function logAiEvent(env: AiTelemetryEnv, args: AiEventArgs): Promise<void> {
  try {
    if (!env.DB) return;
    const feature = parseAiTelemetryFeature(args.feature);
    if (!feature) return;
    const now = Date.now();
    try {
      await recordAiDailyRollup(env, { ...args, feature }, now);
    } catch {
      // Detailed telemetry still degrades safely when the rollup is unavailable.
    }
    const baseValues = [
      crypto.randomUUID(), args.userId, now, feature, args.status,
      Math.max(0, Math.round(args.latencyMs)), args.safeMode ? 1 : 0, null, null, args.error || null,
    ];
    const budgetValues = [
      args.userId, utcDayStart(now), AI_EVENT_USER_DAILY_BUDGET,
      utcDayStart(now), AI_EVENT_GLOBAL_DAILY_BUDGET,
    ];
    try {
      await env.DB.prepare(
        `INSERT INTO ai_events (
          id, user_id, ts, feature, status, latency_ms, safe_mode, request_json, response_json, error,
          model, input_tokens, output_tokens, total_tokens, estimated_cost_usd, is_fallback
        ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE (SELECT COUNT(*) FROM ai_events WHERE user_id = ? AND ts >= ?) < ?
          AND (SELECT COUNT(*) FROM ai_events WHERE ts >= ?) < ?`,
      ).bind(
        ...baseValues,
        args.model || null,
        Math.max(0, Math.round(Number(args.inputTokens || 0))),
        Math.max(0, Math.round(Number(args.outputTokens || 0))),
        Math.max(0, Math.round(Number(args.totalTokens || 0))),
        Math.max(0, Number(args.estimatedCostUsd || 0)),
        args.isFallback ? 1 : 0,
        ...budgetValues,
      ).run();
    } catch {
      await env.DB.prepare(
        `INSERT INTO ai_events (
          id, user_id, ts, feature, status, latency_ms, safe_mode, request_json, response_json, error
        ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE (SELECT COUNT(*) FROM ai_events WHERE user_id = ? AND ts >= ?) < ?
          AND (SELECT COUNT(*) FROM ai_events WHERE ts >= ?) < ?`,
      ).bind(...baseValues, ...budgetValues).run();
    }
  } catch {
    // Telemetry cannot change the public result of AI delivery.
  }
}

/** Aggregates a compact, non-content usage record in KV without affecting AI delivery. */
export async function logAiUsage(
  env: AiTelemetryEnv,
  event: { identity: string; feature: string; status: number; latency: number; bytesIn: number; cacheHit?: boolean },
): Promise<void> {
  if (!env.FITFOCUS_KV) return;
  try {
    const feature = parseAiTelemetryFeature(event.feature);
    if (!feature) return;
    const day = new Date().toISOString().slice(0, 10);
    const key = `usage:${day}:${event.identity}:${feature}`;
    const previousRaw = await env.FITFOCUS_KV.get(key);
    const previousParsed = typeof previousRaw === 'string' ? safeJsonParseObject(previousRaw) : null;
    const usage: UsageRecord = { ...EMPTY_USAGE_RECORD, ...(previousParsed ?? {}) };
    usage.count += 1;
    if (event.status >= 400) usage.errorCount += 1;
    usage.totalLatency += Number(event.latency) || 0;
    usage.totalBytesIn += Number(event.bytesIn) || 0;
    if (event.cacheHit) usage.cacheHits += 1;
    usage.lastStatus = event.status;
    usage.lastTs = Date.now();
    await env.FITFOCUS_KV.put(key, JSON.stringify(usage), { expirationTtl: 60 * 60 * 24 * 7 });
  } catch {
    // Telemetry cannot change the public result of AI delivery.
  }
}

/** Deletes expired detailed events in a bounded batch; daily rollups remain available to budget controls. */
export async function cleanupOldAiEvents(
  db: D1Database,
  olderThanMs: number,
  limit: unknown = AI_EVENT_CLEANUP_BATCH_SIZE,
): Promise<number> {
  const normalizedLimit = normalizeCleanupLimit(limit);
  const result = await db.prepare(
    `DELETE FROM ai_events
     WHERE id IN (
       SELECT id FROM ai_events WHERE ts < ? ORDER BY ts ASC LIMIT ?
     )`,
  ).bind(olderThanMs, normalizedLimit).run();
  return changesOf(result);
}
