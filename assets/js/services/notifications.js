/**
 * In-app notifications. One document per recipient so read/unread state is
 * per-person; announcements are fanned out by library staff.
 */
import { repo } from '../core/db.js';
import { now, uid, truncate } from '../core/util.js';

export const NOTIFICATION_TYPES = {
  reservation: { label: 'Reservation', icon: 'bookmark', tone: 'teal' },
  ready: { label: 'Ready for collection', icon: 'checkCircle', tone: 'green' },
  borrow: { label: 'Borrowing', icon: 'bookOpen', tone: 'blue' },
  due: { label: 'Due soon', icon: 'clock', tone: 'amber' },
  overdue: { label: 'Overdue', icon: 'alert', tone: 'red' },
  returned: { label: 'Returned', icon: 'check', tone: 'green' },
  announcement: { label: 'Announcement', icon: 'bell', tone: 'blue' },
  digital: { label: 'Digital library', icon: 'fileText', tone: 'purple' },
  account: { label: 'Account', icon: 'user', tone: 'default' }
};

export function notificationMeta(type) {
  return NOTIFICATION_TYPES[type] || { label: 'Notification', icon: 'bell', tone: 'default' };
}

/**
 * Create a notification. Errors are swallowed so a notification can never break
 * a circulation operation.
 * @param {{userUid: string, type: string, title: string, message: string, link?: string, createdAt?: number}} input
 */
export async function notify(input) {
  if (!input || !input.userUid) return null;
  const record = {
    id: uid('ntf_'),
    userUid: input.userUid,
    type: input.type || 'announcement',
    title: truncate(input.title || 'Library notice', 120),
    message: truncate(input.message || '', 500),
    link: input.link || '',
    read: false,
    createdAt: input.createdAt || now()
  };
  try {
    await repo.create('notifications', record, record.id);
    return record;
  } catch (err) {
    console.warn('[tss] notification failed', err);
    return null;
  }
}

export async function notifyMany(userUids, payload) {
  const unique = Array.from(new Set(userUids.filter(Boolean)));
  return Promise.all(unique.map((userUid) => notify({ ...payload, userUid })));
}

export async function listNotifications(userUid, { limit = 100 } = {}) {
  if (!userUid) return [];
  return repo.list('notifications', {
    where: [['userUid', '==', userUid]],
    orderBy: ['createdAt', 'desc'],
    limit
  });
}

export async function unreadCount(userUid) {
  if (!userUid) return 0;
  const rows = await repo.list('notifications', {
    where: [['userUid', '==', userUid], ['read', '==', false]]
  });
  return rows.length;
}

export async function markRead(id, read = true) {
  return repo.update('notifications', id, { read, readAt: read ? now() : null });
}

export async function markAllRead(userUid) {
  const rows = await repo.list('notifications', {
    where: [['userUid', '==', userUid], ['read', '==', false]]
  });
  await Promise.all(rows.map((row) => repo.update('notifications', row.id, { read: true, readAt: now() })));
  return rows.length;
}

export async function deleteNotification(id) {
  return repo.remove('notifications', id);
}

/**
 * Staff announcement. Fan-out keeps every recipient's read state independent.
 * @param {{audience: 'students'|'staff'|'all'|string, title: string, message: string, type?: string, sentBy?: object}} input
 */
export async function sendAnnouncement({ audience = 'all', title, message, type = 'announcement', sentBy = null, link = '' }) {
  let recipients = [];
  if (audience === 'students' || audience === 'all' || audience.startsWith('class:')) {
    const students = await repo.list('students', { where: [['active', '==', true]] });
    const selected = audience.startsWith('class:')
      ? students.filter((s) => s.class === audience.slice(6))
      : students;
    recipients.push(...selected.map((s) => s.id));
  }
  if (audience === 'staff' || audience === 'all') {
    const staff = await repo.list('staff', { where: [['active', '==', true]] });
    recipients.push(...staff.map((s) => s.id));
  }
  recipients = Array.from(new Set(recipients));
  const created = await notifyMany(recipients, {
    type,
    title,
    message,
    link,
    sentBy: sentBy ? sentBy.uid : null,
    audience
  });
  return { recipients: recipients.length, created: created.filter(Boolean).length };
}

/* ----------------------------------------------------- browser notifications */
export function browserNotificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function browserNotificationPermission() {
  if (!browserNotificationsSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestBrowserNotifications() {
  if (!browserNotificationsSupported()) {
    return { granted: false, reason: 'This browser does not support desktop notifications. In-app notifications still work.' };
  }
  if (Notification.permission === 'granted') return { granted: true };
  if (Notification.permission === 'denied') {
    return { granted: false, reason: 'Notifications are blocked for this site. Enable them in the browser settings.' };
  }
  const permission = await Notification.requestPermission();
  return permission === 'granted'
    ? { granted: true }
    : { granted: false, reason: 'Permission was not granted. You will still see in-app notifications.' };
}

/** Show a desktop notification when the user has allowed it. */
export function showBrowserNotification(title, body, url) {
  if (!browserNotificationsSupported() || Notification.permission !== 'granted') return false;
  try {
    const n = new Notification(title, { body, icon: '/assets/img/logo.svg', badge: '/assets/img/logo.svg', tag: `tss-${Date.now()}` });
    n.onclick = () => {
      window.focus();
      if (url) window.location.href = url;
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
