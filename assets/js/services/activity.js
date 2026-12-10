/**
 * Activity log — an append-only audit trail of administrative and circulation
 * operations. Firestore rules make this collection write-once and
 * staff-readable only.
 */
import { repo } from '../core/db.js';
import { now, uid } from '../core/util.js';

export const ACTIVITY_ACTIONS = {
  'loan.issue': 'Book issued',
  'loan.return': 'Book returned',
  'loan.renew': 'Loan renewed',
  'loan.overdue': 'Loan overdue',
  'copy.lost': 'Copy marked lost',
  'copy.damaged': 'Copy marked damaged',
  'copy.added': 'Copies added',
  'copy.updated': 'Copy updated',
  'book.create': 'Book added',
  'book.update': 'Book updated',
  'book.archive': 'Book archived',
  'book.restore': 'Book restored',
  'shelf.create': 'Shelf created',
  'shelf.update': 'Shelf updated',
  'shelf.archive': 'Shelf archived',
  'student.create': 'Student registered',
  'student.update': 'Student updated',
  'student.activate': 'Student activated',
  'student.deactivate': 'Student deactivated',
  'staff.create': 'Staff account created',
  'staff.update': 'Staff account updated',
  'staff.deactivate': 'Staff account deactivated',
  'staff.activate': 'Staff account activated',
  'staff.delete': 'Staff account removed',
  'reservation.create': 'Reservation placed',
  'reservation.cancel': 'Reservation cancelled',
  'reservation.ready': 'Reservation ready',
  'reservation.fulfil': 'Reservation fulfilled',
  'reservation.expire': 'Reservation expired',
  'digital.upload': 'Digital resource uploaded',
  'digital.update': 'Digital resource updated',
  'digital.publish': 'Digital resource published',
  'digital.unpublish': 'Digital resource unpublished',
  'digital.delete': 'Digital resource deleted',
  'settings.update': 'Settings updated',
  'notification.send': 'Announcement sent',
  'auth.login': 'Signed in',
  'demo.reset': 'Demo data reset'
};

/**
 * @param {{actor?: {uid?: string, name?: string, role?: string}|null, action: string, entityType?: string, entityId?: string, details?: string}} entry
 */
export async function logActivity({ actor, action, entityType = '', entityId = '', details = '' }) {
  const record = {
    id: uid('log_'),
    actorUid: actor?.uid || 'system',
    actorName: actor?.name || 'System',
    actorRole: actor?.role || 'system',
    action,
    entityType,
    entityId,
    details,
    createdAt: now()
  };
  try {
    await repo.create('activityLogs', record, record.id);
  } catch (err) {
    // Logging must never break the operation being logged.
    console.warn('[tss] activity log write failed', err);
  }
  return record;
}

export async function listActivity({ limit = 50, actorUid = null } = {}) {
  const where = actorUid ? [['actorUid', '==', actorUid]] : [];
  const rows = await repo.list('activityLogs', { where, orderBy: ['createdAt', 'desc'], limit });
  return rows;
}

export function describeActivity(action) {
  return ACTIVITY_ACTIONS[action] || action;
}
