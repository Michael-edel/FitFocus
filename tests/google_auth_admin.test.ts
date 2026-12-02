import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequestPost } from '../functions/api/auth/google';
type GoogleAuthContext = Parameters<typeof onRequestPost>[0];
type GoogleAuthBody = { error?: string };

const SECRET = 'unit-test-secret';

function makeDb() {
  const runs: Array<{ sql: string; binds: unknown[] }> = [];
  return {
    runs,
    prepare(sql: string) {
      const stmt = {
        binds: [] as unknown[],
        bind(...args: unknown[]) {
          this.binds = args;
          return this;
        },
        async first() {
          return null;
        },
        async all() {
          return { results: [] };
        },
        async run() {
          runs.push({ sql, binds: this.binds });
          return { success: true, meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };
}

async function postGoogleAuth(db: ReturnType<typeof makeDb>, emailVerified: boolean) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    aud: 'google-client-id',
    iss: 'https://accounts.google.com',
    sub: 'google-user-1',
    email: 'admin@example.com',
    name: 'Admin User',
    picture: '',
    email_verified: emailVerified ? 'true' : 'false',
  }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })));

  return postGoogleRequest(db);
}

async function postGoogleRequest(db: ReturnType<typeof makeDb>, overrides: HeadersInit = {}) {
  const headers = new Headers({ 'content-type': 'application/json', origin: 'https://fitfocus.test', 'x-forwarded-proto': 'https', 'x-request-id': 'google-identity-01' });
  new Headers(overrides).forEach((value, key) => headers.set(key, value));
  const context: GoogleAuthContext = {
    request: new Request('https://fitfocus.test/api/auth/google', {
      method: 'POST',
      headers,
      body: JSON.stringify({ credential: 'google-id-token' }),
    }),
    env: {
      AUTH_JWT_SECRET: SECRET,
      DB: db as unknown as D1Database,
      GOOGLE_CLIENT_ID: 'google-client-id',
      ADMIN_EMAILS: 'admin@example.com',
    },
    params: {},
    data: {},
    waitUntil: () => undefined,
    next: () => Promise.resolve(new Response(null, { status: 404 })),
  };
  return onRequestPost(context);
}

function hasAdminPromotion(db: ReturnType<typeof makeDb>) {
  return db.runs.some((run) => run.sql.includes('INSERT OR IGNORE INTO user_roles') && run.sql.includes("'admin'"));
}

describe('/api/auth/google admin promotion', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [{ origin: 'null' }, 403],
    [{ 'sec-fetch-site': 'cross-site' }, 403],
    [{ 'content-type': 'text/plain' }, 415],
  ] as const)('rejects incompatible request metadata before external or storage effects', async (headers, expectedStatus) => {
    const db = makeDb();
    const provider = vi.fn();
    vi.stubGlobal('fetch', provider);
    const response = await postGoogleRequest(db, headers as HeadersInit);
    expect(response.status).toBe(expectedStatus);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(provider).not.toHaveBeenCalled();
    expect(db.runs).toEqual([]);
  });

  it('does not auto-promote an admin email when Google reports it unverified', async () => {
    const db = makeDb();
    const response = await postGoogleAuth(db, false);

    expect(response.status).toBe(200);
    expect(response.headers.get('X-Request-ID')).toBe('google-identity-01');
    expect(hasAdminPromotion(db)).toBe(false);
  });

  it('auto-promotes an admin email only after Google reports it verified', async () => {
    const db = makeDb();
    const response = await postGoogleAuth(db, true);

    expect(response.status).toBe(200);
    expect(hasAdminPromotion(db)).toBe(true);
  });

  it('rejects a provider response without a stable Google subject before any user write', async () => {
    const db = makeDb();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      aud: 'google-client-id',
      iss: 'https://accounts.google.com',
      email: 'admin@example.com',
      email_verified: 'true',
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const response = await postGoogleRequest(db);
    expect(response.status).toBe(401);
    expect(db.runs).toEqual([]);
  });
  it('rejects a non-string Google subject before any user write', async () => {
    const db = makeDb();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      aud: 'google-client-id',
      iss: 'https://accounts.google.com',
      sub: { unexpected: true },
      email: 'admin@example.com',
      email_verified: 'true',
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const response = await postGoogleRequest(db);
    expect(response.status).toBe(401);
    expect(db.runs).toEqual([]);
  });
  it('does not read tokeninfo error responses through unbounded text()', async () => {
    const text = vi.fn(async () => 'not-json-error-body');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      json: async () => {
        throw new Error('not json');
      },
      text,
    })));

    const response = await postGoogleRequest(makeDb());
    const body = await response.json() as GoogleAuthBody;

    expect(response.status).toBe(401);
    expect(body.error).toBe('Invalid Google token');
    expect(text).not.toHaveBeenCalled();
  });
});
