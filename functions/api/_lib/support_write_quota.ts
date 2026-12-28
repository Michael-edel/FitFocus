import { nowMs } from './db';

const DAY_MS = 86_400_000;

/** Cheap early refusal before uploads. SQLite triggers also check atomically when writing. */
export async function supportTicketQuotaReached(db: D1Database, userId: string): Promise<boolean> {
  // Creating a ticket also inserts its first message in the same batch.
  const since = nowMs() - DAY_MS;
  const row = await db.prepare(`SELECT (
    EXISTS (SELECT 1 FROM support_feedback WHERE user_id=? LIMIT 1 OFFSET 119)
    OR EXISTS (SELECT 1 FROM support_feedback WHERE user_id=? AND created_at>=? LIMIT 1 OFFSET 3)
    OR EXISTS (SELECT 1 FROM support_feedback_messages
      WHERE author_user_id=? AND author_role='user' AND created_at>=? LIMIT 1 OFFSET 9)
  ) AS blocked`).bind(userId, userId, since, userId, since).first<{ blocked: number }>();
  return Number(row?.blocked) === 1;
}

export async function supportReplyQuotaReached(db: D1Database, userId: string, ticketId: string): Promise<boolean> {
  const row = await db.prepare(`SELECT (
    EXISTS (SELECT 1 FROM support_feedback_messages WHERE ticket_id=? AND author_role='user' LIMIT 1 OFFSET 24)
    OR EXISTS (SELECT 1 FROM support_feedback_messages
      WHERE author_user_id=? AND author_role='user' AND created_at>=? LIMIT 1 OFFSET 9)
  ) AS blocked`).bind(ticketId, userId, nowMs() - DAY_MS).first<{ blocked: number }>();
  return Number(row?.blocked) === 1;
}
