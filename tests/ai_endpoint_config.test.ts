import { describe, expect, it, vi } from 'vitest';
import { onRequestPost } from '../functions/api/ai';
import { stateSessionId } from '../functions/api/_lib/state_session';
type AiPostContext = Parameters<typeof onRequestPost>[0];
type AiErrorBody = { error?: { code?: string; message?: string } };

const SECRET = 'unit-test-secret';
const NOW = Math.floor(Date.now() / 1000);

function b64url(input: string | Uint8Array | ArrayBuffer) {
  const bytes =
    typeof input === 'string'
      ? new TextEncoder().encode(input)
      : input instanceof Uint8Array
        ? input
        : new Uint8Array(input);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function signJwt(payload: Record<string, unknown>) {
  const h = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64url(JSON.stringify({ exp: NOW + 3600, ...payload }));
  const data = `${h}.${p}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return `${data}.${b64url(sig)}`;
}

function makeDb(denied?: 'daily' | 'cooldown' | 'burst') {
  const prepared: Array<{ sql: string; binds: unknown[] }> = [];
  const runs: Array<{ sql: string; binds: unknown[] }> = [];

  return {
    prepared,
    runs,
    prepare(sql: string) {
      const stmt = {
        sql,
        binds: [] as unknown[],
        bind(...args: unknown[]) {
          this.binds = args;
          return this;
        },
        async first() {
          if (denied === 'daily' && sql.includes('FROM usage_daily')) return { count: 3 };
          if (sql.includes('FROM sessions')) return { id: 'sid-1', revoked: 0, expires_at: NOW + 3600 };
          if (sql.includes('FROM users WHERE id = ? LIMIT 1')) return { is_active: 1, deleted_at: null };
          return null;
        },
        async all() {
          if (sql.includes('FROM user_roles')) return { results: [{ role: 'user' }] };
          if (sql.includes('FROM feature_flags')) return { results: [] };
          if (sql.includes('FROM feature_settings')) return { results: [] };
          return { results: [] };
        },
        async run() {
          runs.push({ sql, binds: this.binds });
          if (denied && sql.includes('UPDATE ai_rate_limits') && String(this.binds[1]).startsWith(denied + ':')) {
            return { success: true, meta: { changes: 0 } };
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
      prepared.push(stmt);
      return stmt;
    },
  };
}

async function postAi(
  db: ReturnType<typeof makeDb>,
  options: { body?: Record<string, unknown>; env?: Record<string, unknown> } = {},
) {
  const token = await signJwt({ sub: 'user-1', sid: 'sid-1' });
  const sessionProof = await stateSessionId({ sub: 'user-1', sid: 'sid-1' });
  const context: AiPostContext = {
    request: new Request('https://fitfocus.test/api/ai', {
      method: 'POST',
      headers: { Cookie: `ff_session=${token}`, 'Content-Type': 'application/json', 'X-Request-ID': 'ai-config-test-01',
        'X-FitFocus-State-Account': 'user-1', 'X-FitFocus-State-Session': sessionProof },
      body: JSON.stringify(options.body ?? { feature: 'coach', contents: 'hello' }),
    }),
    env: {
      AUTH_JWT_SECRET: SECRET,
      DB: db as unknown as D1Database,
      GEMINI_API_KEY: '',
      ...options.env,
    },
  };
  return onRequestPost(context);
}

describe('/api/ai server configuration', () => {
  it.each([
    ['unknown', 'custom_feature'],
    ['oversized before trimming', ' '.repeat(32) + 'coach'],
    ['non-string', ['coach']],
  ])('rejects %s feature labels before quota, cache or provider work', async (_case, feature) => {
    const db = makeDb();
    const kv = { get: vi.fn(), put: vi.fn() };
    const response = await postAi(db, {
      body: { feature, contents: 'hello' },
      env: { FITFOCUS_KV: kv },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'INVALID_FEATURE' } });
    expect(db.prepared.some(({ sql }) => /feature_flags|subscriptions|ai_events|ai_rate_limits|usage_daily/.test(sql))).toBe(false);
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it.each([
    ['cooldown', 'AI_COOLDOWN', 429],
    ['burst', 'AI_BURST_LIMIT', 429],
    ['daily', 'PAYWALL', 402],
  ] as const)('skips telemetry and provider calls after a %s rejection', async (reason, code, status) => {
    const db = makeDb(reason);
    const kv = { get: vi.fn(), put: vi.fn() };
    const provider = vi.fn();
    vi.stubGlobal('fetch', provider);
    try {
      const response = await postAi(db, {
        body: { feature: 'advice', contents: 'hello' },
        env: { OPENAI_API_KEY: 'test-key', FITFOCUS_KV: kv },
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
      expect(response.headers.get('X-FF-Quota')).toBe(reason === 'daily' ? 'EXCEEDED' : null);
      expect(db.prepared.some(({ sql }) => /ai_events|user_cost_daily/.test(sql))).toBe(false);
      expect(kv.get).not.toHaveBeenCalled();
      expect(kv.put).not.toHaveBeenCalled();
      expect(provider).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not mutate strict rate-limit buckets when OpenAI API key is missing', async () => {
    const db = makeDb();
    const response = await postAi(db);
    const body = await response.json() as AiErrorBody;

    expect(response.status).toBe(500);
    expect(response.headers.get('X-Request-ID')).toBe('ai-config-test-01');
    expect(body.error?.code).toBe('AI_UNAVAILABLE');
    expect(body.error?.message).not.toContain('OPENAI_API_KEY');
    expect(db.prepared.some((stmt) => stmt.sql.includes('FROM subscriptions'))).toBe(false);
    expect(db.runs.some((run) => run.sql.includes('ai_rate_limits'))).toBe(false);
    expect(db.runs.some((run) => run.sql.includes('usage_daily'))).toBe(false);
  });

  it('sends Luna requests through OpenAI Responses API and preserves structured output', async () => {
    const db = makeDb();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://api.openai.com/v1/responses');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer test-openai-key');

      const requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(requestBody.model).toBe('gpt-5.6-luna');
      expect(requestBody.store).toBe(false);
      expect(requestBody.input).toEqual([
        {
          role: 'user',
          content: [{ type: 'input_text', text: 'hello' }],
        },
      ]);

      const text = requestBody.text as { format?: Record<string, unknown> };
      expect(text.format?.type).toBe('json_schema');
      expect(text.format?.strict).toBe(true);
      expect(text.format?.schema).toEqual({
        type: 'object',
        properties: { answer: { type: 'string' } },
        required: ['answer'],
        additionalProperties: false,
      });

      return new Response(JSON.stringify({
        id: 'resp_test',
        model: 'gpt-5.6-luna',
        output: [{
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: '{"answer":"ok"}' }],
        }],
        usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const failingCache = {
      get: vi.fn().mockRejectedValue(new Error('KV unavailable')),
      put: vi.fn().mockRejectedValue(new Error('KV unavailable')),
    };

    try {
      const response = await postAi(db, {
        body: {
          feature: 'coach',
          model: 'gpt-5.6-luna',
          contents: 'hello',
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: { answer: { type: 'STRING' } },
            },
          },
        },
        env: { OPENAI_API_KEY: 'test-openai-key', FITFOCUS_KV: failingCache },
      });
      const body = await response.json() as { text?: string };

      expect(response.status).toBe(200);
      expect(body.text).toBe('{"answer":"ok"}');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(failingCache.put).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
