import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadCurrentProfile } from '../functions/api/_lib/profile_read';
import { writeProfile } from '../functions/api/_lib/profile_write';
import { sqliteD1 } from './_helpers/sqliteD1';

let fixture: ReturnType<typeof sqliteD1>;
const oldId = 'legacy-account';
const newId = 'new-account';
const user = { sub: newId, email: 'same@example.com', emailVerified: true };
const original = JSON.stringify({ name: 'Original owner', weight: 73 });

beforeEach(() => {
  fixture = sqliteD1();
  const { sqlite } = fixture;
  const insertUser = sqlite.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, 1)');
  insertUser.run(oldId, 'Same@Example.com');
  insertUser.run(newId, user.email);
  sqlite.prepare('INSERT INTO user_profiles (user_id, profile_json, updated_at, version) VALUES (?, ?, 10, 3)').run(oldId, original);
  sqlite.prepare("INSERT INTO subscriptions (user_id, plan, status, updated_at) VALUES (?, 'family', 'active', 10)").run(oldId);
  sqlite.prepare('INSERT INTO user_kv (user_id, k, v, updated_at, version) VALUES (?, ?, ?, 10, 2)').run(oldId, 'fitfocus_data_legacy-account_diary', 'private');
  sqlite.prepare("INSERT INTO user_roles (user_id, role) VALUES (?, 'admin')").run(oldId);
  sqlite.prepare("INSERT INTO families (id, owner_user_id, name, created_at) VALUES ('family-1', ?, 'Original family', 10)").run(oldId);
});
afterEach(() => fixture.sqlite.close());

function expectOriginalIntact() {
  const { sqlite } = fixture;
  expect(sqlite.prepare('SELECT profile_json, version FROM user_profiles WHERE user_id = ?').get(oldId)).toMatchObject({ profile_json: original, version: 3 });
  expect(sqlite.prepare('SELECT user_id, plan FROM subscriptions').all()).toEqual([{ user_id: oldId, plan: 'family' }]);
  expect(sqlite.prepare('SELECT user_id, v FROM user_kv').all()).toEqual([{ user_id: oldId, v: 'private' }]);
  expect(sqlite.prepare('SELECT user_id, role FROM user_roles').all()).toEqual([{ user_id: oldId, role: 'admin' }]);
  expect(sqlite.prepare('SELECT owner_user_id FROM families').all()).toEqual([{ owner_user_id: oldId }]);
}

describe('profile account isolation with matching verified email', () => {
  it('returns no profile for a different subject and does not transfer data on read', async () => {
    expect(await loadCurrentProfile(fixture.db, user)).toBeNull();
    expectOriginalIntact();
    expect(fixture.sqlite.prepare('SELECT user_id FROM user_profiles WHERE user_id = ?').get(newId)).toBeUndefined();
  });

  it('creates a separate free profile on first write, without transferring ownership', async () => {
    expect(await writeProfile(fixture.db, user, { name: 'New owner', baseVersion: 0 }, 'replace')).toMatchObject({
      kind: 'saved', version: 1, profile: { id: newId, name: 'New owner', plan: 'free' },
    });
    expect(await loadCurrentProfile(fixture.db, user)).toMatchObject({ id: newId, name: 'New owner', plan: 'free' });
    expectOriginalIntact();
  });

  it('keeps existing profiles and their own subscription independent on read and patch', async () => {
    fixture.sqlite.prepare('INSERT INTO user_profiles (user_id, profile_json, updated_at, version) VALUES (?, ?, 1, 1)').run(newId, JSON.stringify({ name: 'New owner' }));
    expect(await loadCurrentProfile(fixture.db, user)).toMatchObject({ id: newId, plan: 'free' });
    expect(await writeProfile(fixture.db, user, { name: 'Updated', baseVersion: 1 }, 'patch')).toMatchObject({ kind: 'saved', version: 2, profile: { id: newId, plan: 'free' } });
    expect(await loadCurrentProfile(fixture.db, { sub: oldId, email: user.email, emailVerified: true })).toMatchObject({ id: oldId, name: 'Original owner', plan: 'family' });
    expectOriginalIntact();
  });
});
