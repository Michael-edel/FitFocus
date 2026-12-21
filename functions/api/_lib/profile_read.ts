import { withProtectedFields } from './legacy_sync';
import { loadActivePlan } from './plans';
import { loadStoredProfile, type ProfileWriteUser } from './profile_write';

/** Load a current account profile with server-owned identity and subscription fields. */
export async function loadCurrentProfile(db: D1Database, user: ProfileWriteUser) {
  const storedProfile = await loadStoredProfile(db, user.sub);
  if (!storedProfile) return null;

  const plan = await loadActivePlan(db, user.sub);
  return withProtectedFields(user, { ...storedProfile, plan });
}
