import { describe, expect, it, vi } from 'vitest';
import { submitSupportTicket } from '../functions/api/_lib/support_ticket_submission';
import { replyToMySupportTicket } from '../functions/api/_lib/support_ticket_user_reply';
import { readMySupportTicketDetail } from '../functions/api/_lib/support_ticket_user_read';
import { readAdminSupportTicketDetail } from '../functions/api/_lib/support_ticket_admin_read';
import { sqliteD1 } from './_helpers/sqliteD1';

function supportFixture() {
  const { db, sqlite } = sqliteD1();
  const userId = 'owner';
  const request = new Request('https://fitfocus.test/api/support/feedback');
  const form = new FormData();
  form.set('subject', 'Question');
  form.set('message', 'Details');
  form.set('attachments', new File(['hello'], 'note.txt', { type: 'text/plain' }));
  const put = vi.fn(async (_key: string) => undefined);
  const remove = vi.fn(async (_keys: string | string[]) => undefined);
  const bucket = { put, get: async () => null, delete: remove };
  const input = { db, userId, request, form, bucket };
  const fillDailyQuota = () => {
    const add = sqlite.prepare(`INSERT INTO support_feedback_messages
      (id, ticket_id, author_user_id, author_role, message, created_at)
      VALUES (?, 'older-ticket', ?, 'user', 'message', ?)`);
    for (let index = 0; index < 10; index++) add.run('m' + index, userId, Date.now());
  };
  return { sqlite, input, fillDailyQuota, put, remove };
}

describe('support upload and write limits', () => {
  it('includes the first message of a new ticket in the quota before uploading', async () => {
    const { sqlite, input, fillDailyQuota, put } = supportFixture();
    try {
      fillDailyQuota();
      expect(await submitSupportTicket(input)).toEqual({ kind: 'limit' });
      expect(put).not.toHaveBeenCalled();
      expect(await submitSupportTicket({ ...input, userId: 'another' })).toMatchObject({ kind: 'success' });
    } finally { sqlite.close(); }
  });

  it('rolls back the ticket and deletes its upload when a concurrent write consumes the last slot', async () => {
    const { sqlite, input, fillDailyQuota, put, remove } = supportFixture();
    try {
      put.mockImplementationOnce(async () => { fillDailyQuota(); return undefined; });
      expect(await submitSupportTicket(input)).toEqual({ kind: 'limit' });
      expect(put).toHaveBeenCalledTimes(1);
      expect(remove).toHaveBeenCalledWith([put.mock.calls[0][0]]);
      expect(sqlite.prepare('SELECT id FROM support_feedback').all()).toHaveLength(0);
      expect(sqlite.prepare('SELECT id FROM support_feedback_messages').all()).toHaveLength(10);
    } finally { sqlite.close(); }
  });

  it('returns scoped download links without inline bytes or object keys for either reader', async () => {
    const { sqlite, input } = supportFixture();
    try {
      const created = await submitSupportTicket({ ...input, bucket: undefined });
      if (created.kind !== 'success') throw new Error('ticket creation failed');
      const { db, userId, form } = input;
      form.set('ticket_id', created.ticketId);
      expect(await replyToMySupportTicket(input)).toMatchObject({ kind: 'success' });
      expect(await readMySupportTicketDetail(db, 'another', created.ticketId)).toBeNull();
      for (const ticket of [await readMySupportTicketDetail(db, userId, created.ticketId),
        await readAdminSupportTicketDetail(db, created.ticketId)]) {
        expect(ticket?.attachments?.[0].data_url).toContain('/api/support/attachment?id=' + created.ticketId);
        expect(ticket?.messages?.[1].attachments[0].data_url).toContain('messageId=');
        expect(JSON.stringify(ticket)).not.toMatch(/attachments_json|storage_key|base64/);
      }
    } finally { sqlite.close(); }
  });

  it('allows up to 64 KiB inline and 2 MiB in object storage, and distinguishes an outage', async () => {
    const { sqlite, input, put } = supportFixture();
    try {
      const file = (bytes: number) => input.form.set('attachments', new File([new Uint8Array(bytes)], 'note.bin'));
      file(65536);
      expect(await submitSupportTicket({ ...input, bucket: undefined })).toMatchObject({ kind: 'success' });
      file(65537);
      expect(await submitSupportTicket({ ...input, bucket: undefined })).toEqual({ kind: 'inline-limit' });
      put.mockRejectedValueOnce(new Error('unavailable'));
      expect(await submitSupportTicket(input)).toEqual({ kind: 'inline-limit' });
      file(2 * 1024 * 1024);
      expect(await submitSupportTicket(input)).toMatchObject({ kind: 'success' });
      file(2 * 1024 * 1024 + 1);
      expect(await submitSupportTicket(input)).toEqual({ kind: 'attachment-too-large' });
      expect(put).toHaveBeenCalledTimes(2);
    } finally { sqlite.close(); }
  });

  it('rejects empty attachment placeholders and oversized text before storing a reply', async () => {
    const { sqlite, input, put } = supportFixture();
    try {
      const { form } = input;
      form.set('ticket_id', 'existing-ticket');
      form.set('message', ' ');
      form.set('attachments', new File([], 'empty.txt'));
      expect(await replyToMySupportTicket(input)).toMatchObject({ kind: 'bad-request' });
      form.set('message', 'a'.repeat(4001));
      expect(await replyToMySupportTicket(input)).toEqual({ kind: 'fields-too-long' });
      expect(put).not.toHaveBeenCalled();
    } finally { sqlite.close(); }
  });
});
