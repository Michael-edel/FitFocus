import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE personal_menu_projections (user_id TEXT, week_start TEXT, items_json TEXT, PRIMARY KEY(user_id, week_start));
    CREATE TABLE family_menu_generations (family_id TEXT, week_start TEXT, menu_json TEXT, created_by_user_id TEXT,
      PRIMARY KEY(family_id, week_start));
    CREATE TABLE support_feedback (id TEXT PRIMARY KEY, user_id TEXT, created_at INTEGER);
    CREATE TABLE support_feedback_messages (id TEXT PRIMARY KEY, ticket_id TEXT, author_user_id TEXT,
      author_role TEXT, created_at INTEGER);
  `);
  for (const name of ['0023_menu_storage_limits.sql', '0024_support_storage_limits.sql']) {
    db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  }
  return db;
}

describe('durable resource policies', () => {
  it('limits new personal weeks without blocking updates to accepted weeks or another account', () => {
    const db = database();
    try {
      const save = db.prepare(`INSERT INTO personal_menu_projections VALUES (?, ?, ?)
        ON CONFLICT(user_id, week_start) DO UPDATE SET items_json=excluded.items_json`);
      for (let week = 0; week < 260; week++) save.run('a', String(week), '[]');
      expect(() => save.run('a', '260', '[]')).toThrow('MENU_STORAGE_LIMIT');
      expect(() => save.run('a', '0', '[1]')).not.toThrow();
      expect(() => save.run('b', '260', '[]')).not.toThrow();
      expect(() => save.run('b', '261', JSON.stringify(Array(501).fill(1)))).toThrow('MENU_STORAGE_LIMIT');
    } finally { db.close(); }
  });

  it('bounds family snapshots as bytes and allows a normal small replacement', () => {
    const db = database();
    try {
      const save = db.prepare(`INSERT INTO family_menu_generations VALUES (?, ?, ?, ?)
        ON CONFLICT(family_id, week_start) DO UPDATE SET menu_json=excluded.menu_json`);
      save.run('family', 'week', '{}', 'owner');
      expect(() => save.run('family', 'week', JSON.stringify({ note: 'Ж'.repeat(65_536) }), 'owner')).toThrow('MENU_STORAGE_LIMIT');
      expect(() => save.run('family', 'week', '{"note":"new"}', 'owner')).not.toThrow();
    } finally { db.close(); }
  });

  it('applies separate daily limits to tickets and user replies; preserves other participants', () => {
    const db = database();
    try {
      const create = db.prepare('INSERT INTO support_feedback VALUES (?, ?, ?)');
      for (let ticket = 0; ticket < 4; ticket++) create.run(String(ticket), 'a', 100);
      expect(() => create.run('four', 'a', 100)).toThrow('SUPPORT_STORAGE_LIMIT');
      expect(() => create.run('other', 'b', 100)).not.toThrow();
      expect(() => create.run('next-day', 'a', 86_400_101)).not.toThrow();
      const reply = db.prepare('INSERT INTO support_feedback_messages VALUES (?, ?, ?, ?, ?)');
      for (let i = 0; i < 10; i++) reply.run(String(i), 'ticket-a', 'a', 'user', 100);
      expect(() => reply.run('ten', 'ticket-b', 'a', 'user', 100)).toThrow('SUPPORT_STORAGE_LIMIT');
      expect(() => reply.run('admin', 'ticket-a', 'staff', 'admin', 100)).not.toThrow();
    } finally { db.close(); }
  });
});
