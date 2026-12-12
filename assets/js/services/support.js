/**
 * Support tickets — the contact / report-a-problem workflow.
 *
 * A ticket is created by any signed-in user (staff or student), gets a unique
 * ticket number, notifies the support team, and is then triaged by an
 * administrator or a staff member granted `support.manage`.
 *
 * Tickets are private: only the reporter and support managers can read them.
 * Firestore rules enforce the same rule (see firestore.rules).
 */
import { repo, isDemoMode, putFile, getDownloadUrl } from '../core/db.js';
import { can, isAdministrator } from '../core/permissions.js';
import { notify } from './notifications.js';
import { logActivity } from './activity.js';
import { escapeHtml as esc, formatDateTime, now, sortBy, uid, unique } from '../core/util.js';
import { callFunction } from './functions.js';

export const TICKET_CATEGORIES = [
  'Login problems',
  'Book management problems',
  'Database problems',
  'Borrowing and return problems',
  'Reservation problems',
  'QR / barcode scanning problems',
  'Digital library problems',
  'Notification problems',
  'Account and permissions problems',
  'Website errors',
  'Other'
];

export const TICKET_STATUSES = [
  { key: 'pending', label: 'Pending', tone: 'amber', icon: 'clock', description: 'Received and waiting for the support team.' },
  { key: 'review', label: 'Under review', tone: 'blue', icon: 'eye', description: 'A staff member is checking the details.' },
  { key: 'progress', label: 'In progress', tone: 'teal', icon: 'refresh', description: 'Someone is fixing the problem.' },
  { key: 'resolved', label: 'Resolved', tone: 'green', icon: 'checkCircle', description: 'The problem has been dealt with. Reply if it is not.' },
  { key: 'rejected', label: 'Rejected', tone: 'red', icon: 'xCircle', description: 'Closed with an explanation in the conversation.' }
];

export const TICKET_ROLES = ['Super Admin', 'Librarian', 'Library Staff', 'Student', 'Other'];

export function statusMeta(status) {
  return TICKET_STATUSES.find((s) => s.key === status) || TICKET_STATUSES[0];
}

export function canManageSupport(user) {
  return can(user, 'support.manage');
}

export function canViewTicket(ticket, user) {
  if (!ticket || !user) return false;
  return ticket.reporterUid === user.uid || canManageSupport(user);
}

/* ------------------------------------------------------------- numbering */
function nextTicketNumber(existing) {
  const year = new Date().getFullYear();
  const prefix = `TSS-SUP-${year}-`;
  let max = 0;
  for (const ticket of existing) {
    const number = String(ticket.ticketNumber || '');
    if (number.startsWith(prefix)) {
      const n = parseInt(number.slice(prefix.length), 10);
      if (Number.isFinite(n)) max = Math.max(max, n);
    }
  }
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

/* ---------------------------------------------------------------- uploads */
async function storeAttachment(file, ticketId) {
  if (!file) return { attachmentPath: '', attachmentName: '', attachmentUrl: '' };
  if (file.size > 5 * 1024 * 1024) throw new Error('Attachments must be smaller than 5 MB.');
  if (isDemoMode) {
    if (file.size > 1.5 * 1024 * 1024) {
      throw new Error('In demo mode attachments are kept in the browser, so keep them under 1.5 MB.');
    }
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('The attachment could not be read.'));
      reader.readAsDataURL(file);
    });
    return { attachmentPath: '', attachmentName: file.name || 'attachment', attachmentUrl: dataUrl };
  }
  const safeName = String(file.name || 'attachment').replace(/[^A-Za-z0-9._-]/g, '_').slice(-60);
  const path = `support/${ticketId}/${uid('file_')}-${safeName}`;
  await putFile(path, file, file.type || 'application/octet-stream');
  const url = await getDownloadUrl(path);
  return { attachmentPath: path, attachmentName: file.name || safeName, attachmentUrl: url };
}

/* ---------------------------------------------------------------- create */
/**
 * @param {{fullName: string, identifier?: string, email?: string, phone?: string, role?: string, category: string, title: string, description: string, file?: File|null}} input
 * @param {object} user signed-in user
 */
export async function createTicket(input, user) {
  if (!user || !user.uid) throw new Error('Sign in to report a problem.');
  const title = String(input.title || '').trim();
  const description = String(input.description || '').trim();
  const category = TICKET_CATEGORIES.includes(input.category) ? input.category : 'Other';
  if (title.length < 5) throw new Error('Give the problem a short title (at least 5 characters).');
  if (description.length < 20) throw new Error('Describe the problem in at least 20 characters so it can be investigated.');

  const existing = await repo.list('supportTickets', {});
  const id = uid('sup_');
  const ticketNumber = nextTicketNumber(existing);
  const attachment = await storeAttachment(input.file, id).catch((err) => {
    throw new Error(err.message);
  });

  const ticket = {
    id,
    ticketNumber,
    reporterUid: user.uid,
    reporterName: String(input.fullName || user.name || '').trim() || user.name || 'User',
    reporterRole: String(input.role || user.role || 'Other'),
    reporterIdentifier: String(input.identifier || user.staffId || user.studentId || '').trim(),
    email: String(input.email || user.email || '').trim(),
    phone: String(input.phone || '').trim(),
    category,
    title,
    description,
    status: 'pending',
    assignedToUid: null,
    assignedToName: '',
    responses: [],
    attachmentPath: attachment.attachmentPath,
    attachmentName: attachment.attachmentName,
    attachmentUrl: attachment.attachmentUrl,
    createdAt: now(),
    updatedAt: now(),
    resolvedAt: null
  };

  if (!isDemoMode) {
    return callFunction('createSupportTicket', {
      category, title, description,
      fullName: ticket.reporterName, role: ticket.reporterRole,
      identifier: ticket.reporterIdentifier, email: ticket.email, phone: ticket.phone,
      attachmentPath: attachment.attachmentPath, attachmentName: attachment.attachmentName,
      attachmentUrl: attachment.attachmentUrl
    });
  }

  await repo.create('supportTickets', ticket, id);
  await notifySupportTeam(ticket);
  await logActivity({
    actor: user, action: 'support.create', entityType: 'supportTicket', entityId: id,
    details: `Reported “${title}” (${category}) · ticket ${ticketNumber}`, result: 'pending', requestId: id
  });
  return ticket;
}

async function notifySupportTeam(ticket) {
  const staff = await repo.list('staff', {}).catch(() => []);
  const team = staff.filter((member) => member.active !== false && member.suspended !== true
    && (isAdministrator({ role: member.role }) || (member.permissionOverrides && member.permissionOverrides['support.manage'] === true)));
  await Promise.all(team.map((member) => notify({
    userUid: member.id,
    type: 'announcement',
    title: `Support ticket ${ticket.ticketNumber}`,
    message: `${ticket.reporterName} reported: ${ticket.title}`,
    link: '/staff/support.html'
  })));
  return team.length;
}

/* ------------------------------------------------------------------ read */
export async function listTickets({ status = '', mineUid = '', q = '', category = '' } = {}) {
  let rows = await repo.list('supportTickets', {});
  if (mineUid) rows = rows.filter((t) => t.reporterUid === mineUid);
  if (status === 'open') rows = rows.filter((t) => ['pending', 'review', 'progress'].includes(t.status));
  else if (status) rows = rows.filter((t) => t.status === status);
  if (category) rows = rows.filter((t) => t.category === category);
  const query = String(q || '').trim().toLowerCase();
  if (query) {
    rows = rows.filter((t) => [t.ticketNumber, t.title, t.description, t.reporterName, t.category]
      .join(' ').toLowerCase().includes(query));
  }
  return sortBy(rows, 'createdAt', 'desc');
}

export async function getTicket(id, user) {
  const ticket = await repo.get('supportTickets', id);
  if (!ticket) return null;
  if (user && !canViewTicket(ticket, user)) throw new Error('You do not have access to this ticket.');
  return ticket;
}

export async function ticketCounts(scopeUid = '') {
  const rows = await listTickets({ mineUid: scopeUid });
  const counts = { total: rows.length, pending: 0, review: 0, progress: 0, resolved: 0, rejected: 0 };
  for (const row of rows) if (counts[row.status] !== undefined) counts[row.status] += 1;
  counts.open = counts.pending + counts.review + counts.progress;
  return counts;
}

export function ticketCategoriesWithCounts(tickets = []) {
  const map = new Map(TICKET_CATEGORIES.map((c) => [c, 0]));
  for (const t of tickets) map.set(t.category, (map.get(t.category) || 0) + 1);
  return Array.from(map.entries()).map(([label, count]) => ({ label, count }));
}

/* ---------------------------------------------------------------- update */
async function patchTicket(id, patch, actor) {
  await repo.update('supportTickets', id, { ...patch, updatedAt: now() });
  return repo.get('supportTickets', id);
}

export async function updateTicketStatus(id, status, actor, note = '') {
  if (!canManageSupport(actor)) throw new Error('Only the support team can change a ticket status.');
  if (!TICKET_STATUSES.some((s) => s.key === status)) throw new Error('Choose a valid ticket status.');
  const ticket = await repo.get('supportTickets', id);
  if (!ticket) throw new Error('That ticket no longer exists.');

  if (!isDemoMode) {
    return callFunction('updateSupportTicket', { ticketId: id, status, note });
  }

  const responses = Array.isArray(ticket.responses) ? ticket.responses.slice() : [];
  if (String(note || '').trim()) {
    responses.push({
      id: uid('rep_'),
      authorUid: actor.uid,
      authorName: actor.name || 'Support team',
      authorRole: actor.role,
      message: String(note).trim(),
      internal: false,
      createdAt: now()
    });
  }
  const patch = {
    status,
    responses,
    resolvedAt: status === 'resolved' ? now() : ticket.resolvedAt || null,
    assignedToUid: ticket.assignedToUid || actor.uid,
    assignedToName: ticket.assignedToName || actor.name || 'Support team'
  };
  await patchTicket(id, patch, actor);
  await notify({
    userUid: ticket.reporterUid,
    type: 'announcement',
    title: `Ticket ${ticket.ticketNumber} is now ${statusMeta(status).label.toLowerCase()}`,
    message: String(note || '').trim() || `Your support ticket “${ticket.title}” was updated.`,
    link: `/student/support.html?ticket=${id}`
  });
  await logActivity({
    actor, action: 'support.update', entityType: 'supportTicket', entityId: id,
    details: `Ticket ${ticket.ticketNumber} → ${statusMeta(status).label}`, result: 'success', requestId: id
  });
  return repo.get('supportTickets', id);
}

export async function addTicketResponse(id, message, actor) {
  const ticket = await repo.get('supportTickets', id);
  if (!ticket) throw new Error('That ticket no longer exists.');
  if (!canViewTicket(ticket, actor)) throw new Error('You do not have access to this ticket.');
  const text = String(message || '').trim();
  if (text.length < 2) throw new Error('Write a message first.');
  if (!isDemoMode) {
    return callFunction('updateSupportTicket', { ticketId: id, message: text });
  }
  const responses = Array.isArray(ticket.responses) ? ticket.responses.slice() : [];
  responses.push({
    id: uid('rep_'),
    authorUid: actor.uid,
    authorName: actor.name || 'User',
    authorRole: actor.role,
    message: text,
    internal: false,
    createdAt: now()
  });
  await repo.update('supportTickets', id, { responses, updatedAt: now() });
  const notifyUid = ticket.reporterUid === actor.uid
    ? (ticket.assignedToUid || null)
    : ticket.reporterUid;
  if (notifyUid) {
    await notify({
      userUid: notifyUid,
      type: 'announcement',
      title: `New reply on ticket ${ticket.ticketNumber}`,
      message: text.slice(0, 240),
      link: ticket.reporterUid === notifyUid ? `/student/support.html?ticket=${id}` : '/staff/support.html'
    });
  }
  return repo.get('supportTickets', id);
}

export async function assignTicket(id, adminUid, actor) {
  if (!canManageSupport(actor)) throw new Error('Only the support team can assign tickets.');
  const admin = await repo.get('staff', adminUid);
  if (!admin) throw new Error('That staff member no longer exists.');
  if (!isDemoMode) {
    return callFunction('updateSupportTicket', { ticketId: id, assignedToUid: adminUid });
  }
  await patchTicket(id, { assignedToUid: adminUid, assignedToName: admin.fullName }, actor);
  await logActivity({
    actor, action: 'support.assign', entityType: 'supportTicket', entityId: id,
    details: `Assigned a ticket to ${admin.fullName}`, result: 'success', requestId: id
  });
  return repo.get('supportTickets', id);
}

/** Markdown-free plain-text summary used by the printable receipt. */
export function ticketSummaryText(ticket) {
  if (!ticket) return '';
  return [
    `Ticket ${ticket.ticketNumber}`,
    `Reported by ${ticket.reporterName} (${ticket.reporterRole})`,
    `Category: ${ticket.category}`,
    `Title: ${ticket.title}`,
    `Submitted: ${formatDateTime(ticket.createdAt)}`,
    `Status: ${statusMeta(ticket.status).label}`,
    '',
    ticket.description
  ].join('\n');
}

export { esc, unique };
