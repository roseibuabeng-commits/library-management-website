/**
 * Administrator governance: appointments, per-account permissions, suspension
 * and the data behind the administrator dashboard.
 *
 * Every privileged action here is re-checked by Cloud Functions and Firestore
 * rules in Firebase mode; the UI guard is only a convenience.
 */
import { repo, isDemoMode } from '../core/db.js';
import { can, isAdministrator, PERMISSION_KEYS } from '../core/permissions.js';
import { notify } from './notifications.js';
import { logActivity } from './activity.js';
import { listActivity } from './activity.js';
import { now, sortBy, uid } from '../core/util.js';
import { callFunction } from './functions.js';

export const APPOINTMENT_STATUS = {
  pending: { label: 'Pending', tone: 'amber' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
  cancelled: { label: 'Withdrawn', tone: 'default' }
};

/* ------------------------------------------------------------- readings */
export async function listAdministrators() {
  const staff = await repo.list('staff', {});
  return sortBy(staff.filter((s) => s.role === 'super_admin'), 'fullName', 'asc');
}

export async function activeAdministratorCount() {
  const admins = await listAdministrators();
  return admins.filter((a) => a.active !== false && a.suspended !== true).length;
}

export async function listAppointments({ status = '' } = {}) {
  let rows = await repo.list('adminAppointments', {});
  if (status) rows = rows.filter((r) => r.status === status);
  return sortBy(rows, 'createdAt', 'desc');
}

export async function appointmentCounts() {
  const rows = await repo.list('adminAppointments', {});
  return {
    total: rows.length,
    pending: rows.filter((r) => r.status === 'pending').length,
    approved: rows.filter((r) => r.status === 'approved').length,
    rejected: rows.filter((r) => r.status === 'rejected').length
  };
}

export async function staffActivity(uidValue, limit = 25) {
  return listActivity({ actorUid: uidValue, limit });
}

/* ----------------------------------------------------------- appointments */
function assertCanGovern(actor, what) {
  if (!actor || !actor.uid) throw new Error('Sign in to continue.');
  if (!can(actor, 'admin.appoint')) throw new Error(`Your role cannot ${what}.`);
}

/**
 * Propose that an existing staff member becomes an administrator.
 * The request must be approved by a different administrator.
 */
export async function requestAppointment({ staffUid, reason }, actor) {
  assertCanGovern(actor, 'appoint administrators');
  const target = await repo.get('staff', staffUid);
  if (!target) throw new Error('That staff account no longer exists.');
  if (target.role === 'super_admin') throw new Error(`${target.fullName} is already an administrator.`);
  if (target.uid === actor.uid) throw new Error('You cannot appoint yourself.');
  if (target.active === false || target.suspended === true) {
    throw new Error('Reactivate the account before appointing it as an administrator.');
  }
  const text = String(reason || '').trim();
  if (text.length < 8) throw new Error('Give a reason for the appointment.');

  const existing = await listAppointments({ status: 'pending' });
  if (existing.some((r) => r.staffUid === staffUid)) {
    throw new Error('There is already a pending appointment for that staff member.');
  }

  if (!isDemoMode) {
    return callFunction('appointAdministrator', { staffUid, reason: text });
  }

  const record = {
    id: uid('apt_'),
    staffUid,
    staffName: target.fullName,
    staffEmail: target.email,
    staffRole: target.role,
    requestedByUid: actor.uid,
    requestedByName: actor.name,
    reason: text,
    status: 'pending',
    reviewedByUid: null,
    reviewedByName: null,
    reviewedAt: null,
    reviewComments: '',
    createdAt: now()
  };
  await repo.create('adminAppointments', record, record.id);
  await notifyAdministrators({
    title: 'Administrator appointment awaiting approval',
    message: `${actor.name} proposed ${target.fullName} as an administrator.`,
    link: '/admin/staff-management.html'
  });
  await logActivity({
    actor, action: 'admin.appointment_request', entityType: 'adminAppointment', entityId: record.id,
    details: `Proposed ${target.fullName} as an administrator`, result: 'pending', requestId: record.id
  });
  return record;
}

/**
 * A staff member asks to become an administrator. The request is stored as a
 * pending appointment; only a *different* administrator can approve it, and
 * approval is the only path that grants the role (never registration).
 */
export async function requestAdministratorAccess({ phone = '', reason }, actor) {
  if (!actor || !actor.uid) throw new Error('Sign in to request administrator access.');
  if (isAdministrator(actor)) throw new Error('You are already an administrator.');
  const text = String(reason || '').trim();
  if (text.length < 8) throw new Error('Explain why you need administrator access (at least 8 characters).');
  const cleanPhone = String(phone || '').trim();
  if (cleanPhone && !/^[+0-9 ()-]{7,20}$/.test(cleanPhone)) throw new Error('Enter a valid phone number, or leave it blank.');

  if (!isDemoMode) {
    // The callable re-checks for an existing pending request server-side, so a
    // staff member never needs to read other people's appointment records.
    return callFunction('requestAdministratorAccess', { phone: cleanPhone, reason: text });
  }

  const existing = await listAppointments({ status: 'pending' });
  if (existing.some((row) => row.staffUid === actor.uid)) {
    throw new Error('You already have a pending administrator request.');
  }

  const staff = await repo.get('staff', actor.uid).catch(() => null);
  const record = {
    id: uid('apt_'),
    staffUid: actor.uid,
    staffName: staff?.fullName || actor.fullName || actor.name || '',
    staffEmail: staff?.email || actor.email || '',
    staffPhone: cleanPhone,
    staffRole: actor.role,
    requestedByUid: actor.uid,
    requestedByName: staff?.fullName || actor.fullName || actor.name || '',
    selfRequested: true,
    reason: text,
    status: 'pending',
    reviewedByUid: null,
    reviewedByName: null,
    reviewedAt: null,
    reviewComments: '',
    createdAt: now()
  };
  await repo.create('adminAppointments', record, record.id);
  await notifyAdministrators({
    title: 'Administrator access requested',
    message: `${record.staffName} has requested administrator access.`,
    link: '/admin/admin-appointments.html'
  });
  await logActivity({
    actor, action: 'admin.request', entityType: 'adminAppointment', entityId: record.id,
    details: `Requested administrator access: ${text}`, result: 'pending', requestId: record.id
  });
  return record;
}

/** The signed-in staff member's own administrator requests. */
export async function listMyAdministratorRequests(uidValue) {
  const rows = await repo.list('adminAppointments', { where: [['staffUid', '==', uidValue]] });
  return sortBy(rows, 'createdAt', 'desc');
}

async function notifyAdministrators(payload) {
  const staff = await repo.list('staff', {}).catch(() => []);
  const admins = staff.filter((s) => s.role === 'super_admin' && s.active !== false && s.suspended !== true);
  await Promise.all(admins.map((admin) => notify({
    userUid: admin.id,
    type: 'announcement',
    title: payload.title,
    message: payload.message,
    link: payload.link
  })));
}

export async function reviewAppointment(id, decision, comment, actor) {
  assertCanGovern(actor, 'review administrator appointments');
  const record = await repo.get('adminAppointments', id);
  if (!record) throw new Error('That appointment no longer exists.');
  if (record.status !== 'pending') throw new Error('This appointment has already been decided.');
  if (record.staffUid === actor.uid) throw new Error('You cannot approve your own appointment.');
  if (record.requestedByUid === actor.uid) {
    throw new Error('You cannot review an appointment you nominated. Ask another administrator.');
  }
  if (!['approve', 'reject'].includes(decision)) throw new Error('Choose approve or reject.');

  if (!isDemoMode) {
    return callFunction('reviewAdministratorAppointment', { appointmentId: id, decision, comment: String(comment || '').trim() });
  }

  const approved = decision === 'approve';
  const patch = {
    status: approved ? 'approved' : 'rejected',
    reviewedByUid: actor.uid,
    reviewedByName: actor.name,
    reviewedAt: now(),
    reviewComments: String(comment || '').trim()
  };
  await repo.update('adminAppointments', id, patch);

  if (approved) {
    await repo.update('staff', record.staffUid, {
      role: 'super_admin',
      updatedAt: now(),
      promotedAt: now(),
      promotedBy: actor.uid
    });
    await notify({
      userUid: record.staffUid,
      type: 'announcement',
      title: 'You are now an administrator',
      message: `${actor.name} approved your appointment. Sign out and back in to see administrator tools.`,
      link: '/staff/dashboard.html'
    });
  } else {
    await notify({
      userUid: record.staffUid,
      type: 'announcement',
      title: 'Administrator appointment declined',
      message: `${actor.name} declined the appointment${patch.reviewComments ? `: ${patch.reviewComments}` : '.'}`,
      link: '/staff/dashboard.html'
    });
  }
  await logActivity({
    actor, action: approved ? 'admin.appoint' : 'admin.appointment_reject',
    entityType: 'adminAppointment', entityId: id,
    details: `${approved ? 'Approved' : 'Rejected'} the appointment of ${record.staffName}`,
    result: 'success', requestId: id
  });
  return { ...record, ...patch };
}

/* ------------------------------------------------------------- permissions */
async function guardTarget(actor, targetUid, what) {
  if (!can(actor, 'staff.manage')) throw new Error(`Your role cannot ${what}.`);
  if (actor.uid === targetUid) throw new Error('You cannot change your own account permissions or role.');
  const target = await repo.get('staff', targetUid);
  if (!target) throw new Error('That staff account no longer exists.');
  return target;
}

export async function updateStaffPermissions(targetUid, overrides, actor) {
  const target = await guardTarget(actor, targetUid, 'manage staff permissions');
  if (isAdministrator(target)) {
    throw new Error('Administrator permissions come from the administrator role and cannot be overridden individually.');
  }
  const clean = {};
  for (const [key, value] of Object.entries(overrides || {})) {
    if (PERMISSION_KEYS.includes(key)) clean[key] = Boolean(value);
  }
  if (!isDemoMode) {
    return callFunction('updateStaffPermissions', { uid: targetUid, overrides: clean });
  }
  await repo.update('staff', targetUid, { permissionOverrides: clean, updatedAt: now() });
  await notify({
    userUid: targetUid,
    type: 'announcement',
    title: 'Your library permissions were updated',
    message: `${actor.name} changed your permissions. Sign out and back in for the change to apply.`,
    link: '/staff/dashboard.html'
  });
  await logActivity({
    actor, action: 'staff.permissions', entityType: 'staff', entityId: targetUid,
    details: `Updated permissions for ${target.fullName} (${Object.keys(clean).length} overrides)`,
    result: 'success'
  });
  return repo.get('staff', targetUid);
}

export async function suspendStaff(targetUid, reason, actor) {
  const target = await guardTarget(actor, targetUid, 'suspend staff');
  if (isAdministrator(target) && (await activeAdministratorCount()) <= 1) {
    throw new Error('The last active administrator cannot be suspended.');
  }
  const text = String(reason || '').trim();
  if (text.length < 5) throw new Error('Give a reason for the suspension.');
  if (!isDemoMode) {
    return callFunction('updateStaffAccount', { uid: targetUid, active: false, suspended: true, suspendedReason: text });
  }
  await repo.update('staff', targetUid, {
    suspended: true,
    suspendedReason: text,
    suspendedAt: now(),
    suspendedBy: actor.uid,
    active: false,
    updatedAt: now()
  });
  await logActivity({
    actor, action: 'staff.suspend', entityType: 'staff', entityId: targetUid,
    details: `Suspended ${target.fullName}: ${text}`, result: 'success'
  });
  return repo.get('staff', targetUid);
}

export async function restoreStaffAccess(targetUid, actor) {
  const target = await guardTarget(actor, targetUid, 'restore staff access');
  if (!isDemoMode) {
    return callFunction('updateStaffAccount', { uid: targetUid, active: true, suspended: false, suspendedReason: '' });
  }
  await repo.update('staff', targetUid, {
    suspended: false,
    suspendedReason: '',
    suspendedAt: null,
    active: true,
    updatedAt: now()
  });
  await notify({
    userUid: targetUid,
    type: 'announcement',
    title: 'Your account has been restored',
    message: `${actor.name} restored your library access.`,
    link: '/staff/dashboard.html'
  });
  await logActivity({
    actor, action: 'staff.restore', entityType: 'staff', entityId: targetUid,
    details: `Restored access for ${target.fullName}`, result: 'success'
  });
  return repo.get('staff', targetUid);
}

export async function demoteAdministrator(targetUid, actor) {
  const target = await guardTarget(actor, targetUid, 'change administrator access');
  if (!isAdministrator(target)) throw new Error('That staff member is not an administrator.');
  if ((await activeAdministratorCount()) <= 1) {
    throw new Error('The last active administrator cannot be demoted. Appoint another administrator first.');
  }
  if (!isDemoMode) {
    return callFunction('updateStaffAccount', { uid: targetUid, role: 'librarian' });
  }
  await repo.update('staff', targetUid, { role: 'librarian', updatedAt: now(), demotedAt: now(), demotedBy: actor.uid });
  await notify({
    userUid: targetUid,
    type: 'announcement',
    title: 'Administrator access removed',
    message: `${actor.name} removed your administrator privileges. You now have librarian access.`,
    link: '/staff/dashboard.html'
  });
  await logActivity({
    actor, action: 'admin.demote', entityType: 'staff', entityId: targetUid,
    details: `Removed administrator privileges from ${target.fullName}`, result: 'success'
  });
  return repo.get('staff', targetUid);
}

/** Reset access: issues a temporary password (demo) or a reset link (Firebase). */
export async function issuePasswordReset(targetUid, actor, temporaryPassword = '') {
  const target = await guardTarget(actor, targetUid, 'reset staff access');
  if (isDemoMode) {
    const { resetDemoPassword } = await import('./accounts.js');
    return resetDemoPassword(targetUid, temporaryPassword, actor);
  }
  return callFunction('updateStaffAccount', { uid: targetUid, password: temporaryPassword });
}
