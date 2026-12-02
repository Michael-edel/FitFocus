import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { parsePushSubscription } from '../functions/api/_lib/push';
import { MAX_PUSH_SUBSCRIPTIONS, savePushSubscription } from '../functions/api/_lib/push_subscriptions';

describe('push subscription bounds', () => {
  const keys = { p256dh: 'B' + 'A'.repeat(86), auth: 'A'.repeat(22) };

  it('accepts expected endpoint and key dimensions', () => {
    expect(parsePushSubscription({ endpoint: 'https://fcm.googleapis.com/send/device', keys })).not.toBeNull();
    expect(parsePushSubscription({ endpoint: 'https://fcm.googleapis.com/send/device', keys: { ...keys, auth: 'invalid' } })).toBeNull();
  });

  it('rejects an extra device without blocking refresh of an existing device', async () => {
    const sqlite = new DatabaseSync(':memory:');
    try {
      sqlite.exec(`CREATE TABLE push_subscriptions (
        id TEXT PRIMARY KEY, user_id TEXT, endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT,
        content_encoding TEXT, device_label TEXT, user_agent TEXT, created_at INTEGER,
        updated_at INTEGER, last_sent_at INTEGER, last_error TEXT, enabled INTEGER
      )`);
      const db = {
        prepare(sql: string) {
          const stmt = sqlite.prepare(sql);
          return { bind(...args: Array<string | number | null>) {
            return {
              async run() { return { meta: { changes: Number(stmt.run(...args).changes) } }; },
              async all() { return { results: stmt.all(...args) }; },
            };
          } };
        },
      } as unknown as D1Database;
      const save = (index: number) => savePushSubscription({
        db, userId: 'account', deviceLabel: 'device', userAgent: null, id: () => String(index),
        subscription: { ...keys, endpoint: 'https://fcm.googleapis.com/send/' + index, contentEncoding: 'aes128gcm' },
      });
      for (let i = 0; i < MAX_PUSH_SUBSCRIPTIONS; i++) expect((await save(i)).ok).toBe(true);
      expect(await save(MAX_PUSH_SUBSCRIPTIONS)).toEqual({ ok: false, error: 'PUSH_SUBSCRIPTION_LIMIT' });
      expect((await save(0)).ok).toBe(true);
      expect(sqlite.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get()?.n).toBe(MAX_PUSH_SUBSCRIPTIONS);
    } finally {
      sqlite.close();
    }
  });
});
