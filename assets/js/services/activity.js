/**
 * Activity log — an append-only audit trail of inventory, account and
 * administrator decisions, stored locally with the library records.
 */
import { repo } from '../core/db.js';
import { now, uid } from '../core/util.js';

export const ACTIVITY_ACTIONS = {
  'book.create': 'Book added',
  'book.update': 'Book updated',
  'book.archive': 'Book archived',
  'book.restore': 'Book restored',
  'book.delete': 'Book deleted',
  'copy.added': 'Copies added',
  'copy.updated': 'Copy updated',
  'copy.lost': 'Copy marked lost',
  'copy.damaged': 'Copy marked damaged',
  'shelf.create': 'Shelf created',
  'shelf.update': 'Shelf updated',
  'shelf.archive': 'Shelf archived',
  'staff.create': 'Staff account created',
  'staff.update': 'Staff account updated',
  'staff.activate': 'Staff account activated',
  'staff.deactivate': 'Staff account deactivated',
  'staff.delete': 'Staff account removed',
  'staff.password': 'Staff password reset',
  'staff.permissions': 'Staff permissions updated',
  'staff.suspend': 'Staff account suspended',
  'staff.restore': 'Staff account restored',
  'admin.request': 'Administrator access requested',
  'admin.appointment_request': 'Administrator appointment requested',
  'admin.appoint': 'Administrator appointed',
  'admin.appointment_reject': 'Administrator request rejected',
  'admin.demote': 'Administrator access removed',
  'settings.setup': 'First administrator created',
  'settings.update': 'Library information updated',
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'backup.export': 'Backup exported',
  'backup.import': 'Backup restored',
  'data.reset': 'All local records deleted'
};

/**
 * @param {{actor?: {uid?: string, name?: string, role?: string}|null, action: string, entityType?: string, entityId?: string, details?: string}} entry
 */
export async function logActivity({ actor, action, entityType = '', entityId = '', details = '', result = 'success', requestId = null }) {
  const record = {
    id: uid('log_'),
    actorUid: actor?.uid || 'system',
    actorName: actor?.name || 'System',
    actorRole: actor?.role || 'system',
    action,
    entityType,
    entityId,
    details,
    result,
    requestId,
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
