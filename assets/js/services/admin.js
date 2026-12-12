/**
 * Administrator governance for the offline system: administrator access
 * requests, appointments, per-account permissions, suspension, restoration and
 * password resets. Every privileged action is checked again here and written to
 * the local activity log.
 */
import { getBackend, repo } from '../core/db.js';
import { can, isAdministrator } from '../core/permissions.js';
import { listActivity } from './activity.js';
import { logActivity } from './activity.js';
import { now, sortBy, uid } from '../core/util.js';

export const APPOINTMENT_STATUS = {
  pending: { label: 'Pending', tone: 'amber' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
  cancelled: { label: 'Withdrawn', tone: 'default' }
};

/* --------------------------------------------------------------- readings */
export async function listAdministrators() {
  const staff = await repo.list('staff', {});
  return sortBy(staff.filter((member) => member.role === 'super_admin'), 'fullName', 'asc');
}

export async function activeAdministratorCount() {
  const admins = await listAdministrators();
  return admins.filter((admin) => admin.active !== false && admin.suspended !== true).length;
}

export async function listAppointments({ status = '' } = {}) {
  let rows = await repo.list('adminAppointments', {});
  if (status) rows = rows.filter((row) => row.status === status);
  return sortBy(rows, 'createdAt', 'desc');
}

export async function appointmentCounts() {
  const rows = await repo.list('adminAppointments', {});
  return {
    total: rows.length,
    pending: rows.filter((row) => row.status === 'pending').length,
    approved: rows.filter((row) => row.status === 'approved').length,
    rejected: rows.filter((row) => row.status === 'rejected').length
  };
}

export async function staffActivity(uidValue, limit = 25) {
  return listActivity({ actorUid: uidValue, limit });
}

/** Permissions an administrator may add to a Library Staff account. */
export const STAFF_ASSIGNABLE_PERMISSIONS = [
  'books.manage', 'books.edit', 'books.archive', 'copies.manage',
  'shelves.manage', 'classification.manage'
];

function assertCanGovern(actor, what) {
  if (!actor || !actor.uid) throw new Error('Sign in to continue.');
  if (!can(actor, 'admin.appoint')) throw new Error(`Your account cannot ${what}.`);
}

async function setAccountRole(uidValue, role) {
  const backend = getBackend();
  const account = await backend.getAccount(uidValue);
  if (account) await backend.putAccount({ ...account, role });
}

/* ------------------------------------------------------------ requests */
/** An administrator nominates an existing member of staff. */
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
  if (existing.some((row) => row.staffUid === staffUid)) {
    throw new Error('There is already a pending request for that staff member.');
  }

  const record = {
    id: uid('apt_'), staffUid,
    staffName: target.fullName, staffEmail: target.email, staffRole: target.role,
    requestedByUid: actor.uid, requestedByName: actor.name, selfRequested: false,
    reason: text, status: 'pending',
    reviewedByUid: null, reviewedByName: null, reviewedAt: null, reviewComments: '',
    createdAt: now()
  };
  await repo.create('adminAppointments', record, record.id);
  await logActivity({
    actor, action: 'admin.appointment_request', entityType: 'adminAppointment', entityId: record.id,
    details: `Proposed ${target.fullName} as an administrator`, result: 'pending', requestId: record.id
  });
  return record;
}

/** A staff member applies for administrator access. Approval is required. */
export async function requestAdministratorAccess({ phone = '', reason }, actor) {
  if (!actor || !actor.uid) throw new Error('Sign in to request administrator access.');
  if (isAdministrator(actor)) throw new Error('You are already an administrator.');
  const text = String(reason || '').trim();
  if (text.length < 8) throw new Error('Explain why you need administrator access (at least 8 characters).');
  const cleanPhone = String(phone || '').trim();
  if (cleanPhone && !/^[+0-9 ()-]{7,20}$/.test(cleanPhone)) throw new Error('Enter a valid phone number, or leave it blank.');

  const existing = await listAppointments({ status: 'pending' });
  if (existing.some((row) => row.staffUid === actor.uid)) {
    throw new Error('You already have a pending administrator request.');
  }

  const staff = await repo.get('staff', actor.uid).catch(() => null);
  const record = {
    id: uid('apt_'), staffUid: actor.uid,
    staffName: staff?.fullName || actor.fullName || actor.name || '',
    staffEmail: staff?.email || actor.email || '',
    staffPhone: cleanPhone, staffRole: actor.role,
    requestedByUid: actor.uid,
    requestedByName: staff?.fullName || actor.fullName || actor.name || '',
    selfRequested: true, reason: text, status: 'pending',
    reviewedByUid: null, reviewedByName: null, reviewedAt: null, reviewComments: '',
    createdAt: now()
  };
  await repo.create('adminAppointments', record, record.id);
  await logActivity({
    actor, action: 'admin.request', entityType: 'adminAppointment', entityId: record.id,
    details: `Requested administrator access: ${text}`, result: 'pending', requestId: record.id
  });
  return record;
}

export async function listMyAdministratorRequests(uidValue) {
  const rows = await repo.list('adminAppointments', { where: [['staffUid', '==', uidValue]] });
  return sortBy(rows, 'createdAt', 'desc');
}

/** Approve or reject a request. The reviewer must be a different administrator. */
export async function reviewAppointment(id, decision, comment, actor) {
  assertCanGovern(actor, 'review administrator requests');
  const record = await repo.get('adminAppointments', id);
  if (!record) throw new Error('That request no longer exists.');
  if (record.status !== 'pending') throw new Error('This request has already been decided.');
  if (record.staffUid === actor.uid) throw new Error('You cannot approve your own request.');
  if (record.requestedByUid === actor.uid) {
    throw new Error('You cannot review a request you submitted. Ask another administrator.');
  }
  if (!['approve', 'reject'].includes(decision)) throw new Error('Choose approve or reject.');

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
      role: 'super_admin', permissionOverrides: {},
      updatedAt: now(), promotedAt: now(), promotedBy: actor.uid
    });
    await setAccountRole(record.staffUid, 'super_admin');
  }
  await logActivity({
    actor,
    action: approved ? 'admin.appoint' : 'admin.appointment_reject',
    entityType: 'adminAppointment', entityId: id,
    details: `${approved ? 'Approved' : 'Rejected'} the administrator request from ${record.staffName}`,
    result: 'success', requestId: id
  });
  return { ...record, ...patch };
}

/* --------------------------------------------------------- permissions */
async function guardTarget(actor, targetUid, what) {
  if (!can(actor, 'staff.manage')) throw new Error(`Your account cannot ${what}.`);
  if (actor.uid === targetUid) throw new Error('You cannot change your own account permissions, role or access.');
  const target = await repo.get('staff', targetUid);
  if (!target) throw new Error('That staff account no longer exists.');
  return target;
}

export async function updateStaffPermissions(targetUid, overrides, actor) {
  const target = await guardTarget(actor, targetUid, 'manage staff permissions');
  if (isAdministrator(target)) {
    throw new Error('Administrators hold the full permission set; revoke administrator access to change it.');
  }
  const clean = {};
  for (const [key, value] of Object.entries(overrides || {})) {
    if (STAFF_ASSIGNABLE_PERMISSIONS.includes(key)) clean[key] = Boolean(value);
  }
  await repo.update('staff', targetUid, { permissionOverrides: clean, updatedAt: now() });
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
  await repo.update('staff', targetUid, {
    suspended: true, suspendedReason: text, suspendedAt: now(), suspendedBy: actor.uid,
    active: false, updatedAt: now()
  });
  const backend = getBackend();
  const account = await backend.getAccount(targetUid);
  if (account) await backend.putAccount({ ...account, disabled: true });
  await logActivity({
    actor, action: 'staff.suspend', entityType: 'staff', entityId: targetUid,
    details: `Suspended ${target.fullName}: ${text}`, result: 'success'
  });
  return repo.get('staff', targetUid);
}

export async function restoreStaffAccess(targetUid, actor) {
  const target = await guardTarget(actor, targetUid, 'restore staff access');
  await repo.update('staff', targetUid, {
    suspended: false, suspendedReason: '', suspendedAt: null, active: true, updatedAt: now()
  });
  const backend = getBackend();
  const account = await backend.getAccount(targetUid);
  if (account) await backend.putAccount({ ...account, disabled: false });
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
  await repo.update('staff', targetUid, {
    role: 'library_staff', permissionOverrides: {}, updatedAt: now(), demotedAt: now(), demotedBy: actor.uid
  });
  await setAccountRole(targetUid, 'library_staff');
  await logActivity({
    actor, action: 'admin.demote', entityType: 'staff', entityId: targetUid,
    details: `Removed administrator privileges from ${target.fullName}`, result: 'success'
  });
  return repo.get('staff', targetUid);
}

/** Choose a new temporary password locally. */
export async function issuePasswordReset(targetUid, actor, temporaryPassword = '') {
  await guardTarget(actor, targetUid, 'reset staff access');
  const { resetLocalPassword } = await import('./accounts.js');
  return resetLocalPassword(targetUid, temporaryPassword, actor);
}
