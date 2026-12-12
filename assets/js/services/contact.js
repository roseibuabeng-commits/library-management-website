/**
 * Public contact messages.
 *
 * Anyone may send one from /contact.html without an account. The message is
 * stored in `contactMessages`; the library support team reads it in the
 * administrator portal. Nothing is emailed from the browser, and no message is
 * ever presented as "sent" unless the write succeeded.
 */
import { repo, isDemoMode } from '../core/db.js';
import { now, uid } from '../core/util.js';
import { callFunction } from './functions.js';

export const CONTACT_TOPICS = [
  'General enquiry',
  'Library membership',
  'Borrowing or returns',
  'Reservations',
  'Digital library',
  'Report a website problem',
  'Other'
];

/**
 * @param {{name: string, email: string, phone?: string, topic: string, message: string}} input
 */
export async function sendContactMessage(input) {
  const name = String(input.name || '').trim();
  const email = String(input.email || '').trim();
  const message = String(input.message || '').trim();
  const topic = CONTACT_TOPICS.includes(input.topic) ? input.topic : 'General enquiry';
  if (name.length < 2) throw new Error('Enter your name so the library can reply.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
  if (message.length < 20) throw new Error('Please write at least 20 characters so the library can help.');
  if (message.length > 4000) throw new Error('Please keep the message under 4,000 characters.');

  const record = {
    id: uid('msg_'),
    name,
    email,
    phone: String(input.phone || '').trim(),
    topic,
    message,
    status: 'new',
    createdAt: now(),
    source: 'contact-form'
  };

  if (!isDemoMode) {
    // The Cloud Function validates and writes with the Admin SDK so the public
    // form cannot be used to write arbitrary Firestore documents.
    return callFunction('sendContactMessage', {
      name, email, phone: record.phone, topic, message
    });
  }

  await repo.create('contactMessages', record, record.id);
  return record;
}

export async function listContactMessages(limit = 200) {
  const rows = await repo.list('contactMessages', {});
  return rows.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)).slice(0, limit);
}

export async function markContactMessageRead(id) {
  await repo.update('contactMessages', id, { status: 'read', readAt: now() });
  return repo.get('contactMessages', id);
}

export { isDemoMode };
