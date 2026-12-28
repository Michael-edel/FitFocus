import { supportTicketQuotaReached } from './support_write_quota';
import { uuid } from './db';
import { createSupportTicket } from './support_ticket_create';
import {
  deleteStoredSupportAttachments,
  fileToAttachment,
  SupportAttachmentTooLargeError,
  type SupportAttachmentBucket,
  type SupportAttachmentRecord,
} from './support_attachments';

function parseSteps(value: string) {
  const lines = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.length ? JSON.stringify(lines) : null;
}

function detectBrowserFromUserAgent(userAgent: string) {
  if (/Edg\//i.test(userAgent)) return 'Edge';
  if (/Chrome\//i.test(userAgent) && !/Edg\//i.test(userAgent)) return 'Chrome';
  if (/Firefox\//i.test(userAgent)) return 'Firefox';
  if (/Safari\//i.test(userAgent) && !/Chrome\//i.test(userAgent)) return 'Safari';
  return '';
}

function detectDeviceFromUserAgent(userAgent: string) {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'iPhone / iPad';
  if (/Android/i.test(userAgent)) return 'Android';
  if (/Windows/i.test(userAgent)) return 'Windows';
  if (/Macintosh/i.test(userAgent)) return 'Mac';
  if (/Linux/i.test(userAgent)) return 'Linux';
  return '';
}

function buildSystemContext(request: Request, clientContext: string) {
  const userAgent = (request.headers.get('user-agent') || '').slice(0, 512);
  const rawClient = clientContext.trim();
  const client = rawClient.length > 4000 ? `${rawClient.slice(0, 4000)}...` : rawClient;
  const lines = [
    'Серверная диагностика:',
    `Detected device: ${detectDeviceFromUserAgent(userAgent)?.slice(0, 512) || 'unknown'}`,
    `Detected browser: ${detectBrowserFromUserAgent(userAgent)?.slice(0, 512) || 'unknown'}`,
    `User-Agent: ${userAgent?.slice(0, 512) || 'unknown'}`,
    `Sec-CH-UA: ${request.headers.get('sec-ch-ua')?.slice(0, 512) || 'unknown'}`,
    `Sec-CH-UA-Platform: ${request.headers.get('sec-ch-ua-platform')?.slice(0, 512) || 'unknown'}`,
    `Sec-CH-UA-Mobile: ${request.headers.get('sec-ch-ua-mobile')?.slice(0, 512) || 'unknown'}`,
    `CF-IPCountry: ${request.headers.get('cf-ipcountry')?.slice(0, 512) || 'unknown'}`,
    `CF-Ray: ${request.headers.get('cf-ray')?.slice(0, 512) || 'unknown'}`,
    `Received: ${new Date().toISOString()}`,
  ];
  if (client) lines.push('', 'Клиентская диагностика:', client.length > 4000 ? `${client.slice(0, 4000)}...` : client);
  return lines.join('\n');
}

export type SupportTicketSubmission =
  | { kind: 'validation'; fields: string[] }
  | { kind: 'fields-too-long' }
  | { kind: 'limit' }
  | { kind: 'too-many-attachments' }
  | { kind: 'attachment-too-large' | 'inline-limit' }
  | { kind: 'attachment-processing-failed' }
  | { kind: 'success'; ticketId: string; attachmentCount: number };

/** Validates a support form, captures bounded diagnostics, and creates its ticket with compensating R2 cleanup. */
export async function submitSupportTicket({
  db,
  userId,
  bucket,
  request,
  form,
}: {
  db: D1Database;
  userId: string;
  bucket: SupportAttachmentBucket | undefined;
  request: Request;
  form: FormData;
}): Promise<SupportTicketSubmission> {
  const category = String(form.get('category') || '').trim() || 'Ошибка';
  const section = String(form.get('section') || '').trim() || 'Другое';
  const subject = String(form.get('subject') || '').trim();
  const message = String(form.get('message') || '').trim();
  const files = form.getAll('attachments').filter((entry): entry is File => entry instanceof File && entry.size > 0);
  const limits = { category: 80, section: 80, subject: 200, message: 4000, steps: 4000,
    device: 120, browser: 120, contact: 320, app_version: 80, system_context: 4000 };
  if (Object.entries(limits).some(([field, max]) => {
    const value = form.get(field);
    return value !== null && (typeof value !== 'string' || value.length > max);
  })) return { kind: 'fields-too-long' };
  const fields: string[] = [];
  if (!subject) fields.push('subject');
  if (!message && files.length === 0) fields.push('message');
  if (fields.length) return { kind: 'validation', fields };
  if (files.length > 3) return { kind: 'too-many-attachments' };
  if (await supportTicketQuotaReached(db, userId)) return { kind: 'limit' };

  const userAgent = request.headers.get('user-agent') || '';
  const ticketId = uuid();
  const attachments: SupportAttachmentRecord[] = [];
  try {
    for (const [index, file] of files.entries()) {
      attachments.push(await fileToAttachment(file, { bucket, ticketId, index }));
    }
  } catch (error: unknown) {
    await deleteStoredSupportAttachments(bucket, attachments);
    return error instanceof SupportAttachmentTooLargeError
      ? { kind: error.inlineOnly ? 'inline-limit' : 'attachment-too-large' }
      : { kind: 'attachment-processing-failed' };
  }

  try {
    const created = await createSupportTicket({
      db,
      userId,
      input: {
        ticketId,
        category,
        section,
        subject,
        message,
        stepsJson: parseSteps(String(form.get('steps') || '').trim()),
        device: String(form.get('device') || '').trim() || detectDeviceFromUserAgent(userAgent),
        browser: String(form.get('browser') || '').trim() || detectBrowserFromUserAgent(userAgent),
        contact: String(form.get('contact') || '').trim(),
        appVersion: String(form.get('app_version') || '').trim(),
        adminNote: `Системная диагностика\n${buildSystemContext(request, String(form.get('system_context') || ''))}`,
        attachments,
      },
    });
    return { kind: 'success', ticketId: created.ticketId, attachmentCount: created.attachmentCount };
  } catch (error) {
    await deleteStoredSupportAttachments(bucket, attachments);
    if (error instanceof Error && /\bSUPPORT_STORAGE_LIMIT\b/.test(error.message)) return { kind: 'limit' };
    throw error;
  }
}
