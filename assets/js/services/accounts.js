/**
 * Account administration (staff and students).
 *
 * Demo mode : accounts are created locally with PBKDF2 password hashes.
 * Firebase  : privileged account creation runs in Cloud Functions using the
 *             Admin SDK, so creating a staff/student account never signs the
 *             administrator out and passwords never touch Firestore.
 */
import { isDemoMode, getBackend, repo } from '../core/db.js';
import { hashPassword } from '../core/password.js';
import { isEmail, monthKey, now, num, titleCase, uid } from '../core/util.js';
import { callFunction } from './functions.js';
import { STAFF_ROLES, ROLE_LABELS } from '../core/permissions.js';
import { logActivity } from './activity.js';
import { notify } from './notifications.js';
import { studentEmailFor } from '../core/auth.js';

/* ------------------------------------------------------------- helpers */
function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function assertEmailFree(email, { excludeUid = null } = {}) {
  const clean = normalizeEmail(email);
  if (!clean) return;
  if (isDemoMode) {
    const backend = getBackend();
    const accounts = await backend.listAccounts();
    if (accounts.some((a) => normalizeEmail(a.email) === clean && a.uid !== excludeUid)) {
      throw new Error('That email address is already used by another account.');
    }
  }
  const staffHit = await repo.list('staff', { where: [['email', '==', clean]] });
  if (staffHit.some((s) => s.id !== excludeUid)) throw new Error('That email address is already used by a staff member.');
  const studentHit = await repo.list('students', { where: [['email', '==', clean]] });
  if (studentHit.some((s) => s.id !== excludeUid)) throw new Error('That email address is already used by a student.');
}

export function validatePassword(password, { required = true } = {}) {
  const value = String(password || '');
  if (!value) {
    if (required) throw new Error('A password is required for the new account.');
    return;
  }
  if (value.length < 8) throw new Error('The password must be at least 8 characters long.');
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    throw new Error('The password must contain both letters and numbers.');
  }
}

export function suggestTempPassword() {
  const words = ['Library', 'Reader', 'Shelf', 'Catalogue', 'Chapter', 'Archive'];
  const word = words[Math.floor(Math.random() * words.length)];
  const n = Math.floor(1000 + Math.random() * 9000);
  return `${word}${n}`;
}

export function suggestStaffId(staff) {
  let max = 0;
  for (const member of staff) {
    const m = String(member.staffId || '').match(/(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `TSS-LIB-${String(max + 1).padStart(3, '0')}`;
}

export function suggestStudentId(students, date = new Date()) {
  const year = date.getFullYear();
  const prefix = `TSS${year}`;
  let max = 0;
  for (const student of students) {
    const m = String(student.studentId || '').match(/(\d+)$/);
    if (m && String(student.studentId).startsWith(prefix)) max = Math.max(max, parseInt(m[1], 10));
  }
  if (!max) {
    // Continue from the highest number overall so IDs stay unique across years.
    for (const student of students) {
      const m = String(student.studentId || '').match(/(\d+)$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

/* ------------------------------------------------------- staff accounts */
/**
 * @param {{fullName: string, email: string, phone?: string, role: string, staffId?: string, password: string}} input
 * @param {object} actor
 */
export async function createStaffAccount(input, actor) {
  const fullName = String(input.fullName || '').trim();
  const email = normalizeEmail(input.email);
  const role = String(input.role || 'library_staff');
  if (fullName.length < 3) throw new Error('Enter the staff member’s full name.');
  if (!isEmail(email)) throw new Error('Enter a valid school email address.');
  if (!STAFF_ROLES.includes(role)) throw new Error('Choose a valid staff role.');
  if (!isDemoMode) {
    validatePassword(input.password, { required: false });
    const staff = await repo.list('staff', {});
    return callFunction('createStaffAccount', {
      fullName, email, phone: String(input.phone || '').trim(), role,
      staffId: String(input.staffId || '').trim() || suggestStaffId(staff),
      password: String(input.password || '')
    });
  }

  validatePassword(input.password);
  await assertEmailFree(email);
  const staff = await repo.list('staff', {});
  const staffId = String(input.staffId || '').trim() || suggestStaffId(staff);
  if (staff.some((s) => s.staffId === staffId)) throw new Error(`Staff ID ${staffId} is already in use.`);
  const backend = getBackend();
  const accounts = await backend.listAccounts();
  const loginEmail = email;
  if (accounts.some((a) => normalizeEmail(a.email) === loginEmail)) {
    throw new Error('An account already exists with that email address.');
  }
  const uidValue = uid('stf_');
  const createdAt = now();
  const staffDoc = {
    id: uidValue, uid: uidValue, staffId, fullName, email, phone: String(input.phone || '').trim(),
    role, active: true, createdAt, updatedAt: createdAt, lastLoginAt: null, createdBy: actor?.uid || null
  };
  const { salt, hash, iterations } = await hashPassword(input.password);
  await repo.create('staff', staffDoc, uidValue);
  await backend.putAccount({ uid: uidValue, email: loginEmail, role, entity: 'staff', salt, hash, iterations, createdAt });
  await logActivity({
    actor, action: 'staff.create', entityType: 'staff', entityId: uidValue,
    details: `Created ${ROLE_LABELS[role]} account for ${fullName} (${loginEmail})`
  });
  await notify({
    userUid: uidValue, type: 'account', title: 'Welcome to TSS Library',
    message: `Your ${ROLE_LABELS[role]} account is ready. Use ${loginEmail} to sign in to the staff portal.`,
    link: '/staff/dashboard.html'
  });
  return staffDoc;
}

export async function updateStaffAccount(staffUid, patch, actor) {
  const staff = await repo.get('staff', staffUid);
  if (!staff) throw new Error('Staff account not found.');
  const clean = {};
  if (patch.fullName !== undefined) {
    clean.fullName = String(patch.fullName).trim();
    if (clean.fullName.length < 3) throw new Error('Enter the staff member’s full name.');
  }
  if (patch.phone !== undefined) clean.phone = String(patch.phone).trim();
  if (patch.email !== undefined) {
    const email = normalizeEmail(patch.email);
    if (!isEmail(email)) throw new Error('Enter a valid email address.');
    await assertEmailFree(email, { excludeUid: staffUid });
    clean.email = email;
  }
  if (patch.role !== undefined) {
    if (!STAFF_ROLES.includes(patch.role)) throw new Error('Choose a valid staff role.');
    if (staff.role === 'super_admin' && patch.role !== 'super_admin') {
      const admins = (await repo.list('staff', { where: [['role', '==', 'super_admin']] })).filter((s) => s.active !== false);
      if (admins.length <= 1) throw new Error('At least one active Super Admin must remain.');
    }
    clean.role = patch.role;
  }
  if (patch.staffId !== undefined) {
    const staffId = String(patch.staffId).trim();
    const all = await repo.list('staff', {});
    if (all.some((s) => s.id !== staffUid && s.staffId === staffId)) throw new Error(`Staff ID ${staffId} is already in use.`);
    clean.staffId = staffId;
  }
  clean.updatedAt = now();

  if (!isDemoMode) {
    const result = await callFunction('updateStaffAccount', { uid: staffUid, ...clean });
    await logActivity({ actor, action: 'staff.update', entityType: 'staff', entityId: staffUid, details: `Updated staff account ${clean.fullName || staff.fullName}` });
    return result;
  }

  await repo.update('staff', staffUid, clean);
  if (clean.email || clean.role) {
    const backend = getBackend();
    const account = await backend.getAccount(staffUid);
    if (account) {
      await backend.putAccount({
        ...account,
        email: clean.email || account.email,
        role: clean.role || account.role
      });
    }
  }
  await logActivity({
    actor, action: 'staff.update', entityType: 'staff', entityId: staffUid,
    details: `Updated staff account ${clean.fullName || staff.fullName}${clean.role ? ` · role ${ROLE_LABELS[clean.role]}` : ''}`
  });
  return { ...staff, ...clean };
}

export async function setStaffActive(staffUid, active, actor) {
  const staff = await repo.get('staff', staffUid);
  if (!staff) throw new Error('Staff account not found.');
  if (!active && staff.role === 'super_admin') {
    const admins = (await repo.list('staff', { where: [['role', '==', 'super_admin']] })).filter((s) => s.active !== false && s.id !== staffUid);
    if (!admins.length) throw new Error('At least one active Super Admin must remain.');
  }
  if (!isDemoMode) {
    await callFunction('updateStaffAccount', { uid: staffUid, active: Boolean(active) });
  } else {
    await repo.update('staff', staffUid, { active: Boolean(active), updatedAt: now() });
    const backend = getBackend();
    const account = await backend.getAccount(staffUid);
    if (account) await backend.putAccount({ ...account, disabled: !active });
  }
  await logActivity({
    actor, action: active ? 'staff.activate' : 'staff.deactivate', entityType: 'staff', entityId: staffUid,
    details: `${active ? 'Activated' : 'Deactivated'} staff account for ${staff.fullName}`
  });
}

export async function deleteStaffAccount(staffUid, actor) {
  const staff = await repo.get('staff', staffUid);
  if (!staff) throw new Error('Staff account not found.');
  if (staff.role === 'super_admin') {
    const admins = (await repo.list('staff', { where: [['role', '==', 'super_admin']] })).filter((s) => s.id !== staffUid);
    if (!admins.length) throw new Error('You cannot remove the only Super Admin account.');
  }
  if (!isDemoMode) {
    await callFunction('deleteStaffAccount', { uid: staffUid });
  } else {
    const backend = getBackend();
    await backend.removeAccount(staffUid);
    await repo.remove('staff', staffUid);
  }
  await logActivity({
    actor, action: 'staff.delete', entityType: 'staff', entityId: staffUid,
    details: `Removed staff account for ${staff.fullName}`
  });
}

/* ----------------------------------------------------- student accounts */
/**
 * @param {{fullName: string, studentId: string, klass: string, email?: string, password: string, interests?: string[]}} input
 * @param {object} actor
 */
export async function createStudentAccount(input, actor) {
  const fullName = String(input.fullName || '').trim().replace(/\s+/g, ' ');
  const studentId = String(input.studentId || '').trim().toUpperCase();
  const klass = String(input.klass || '').trim();
  const email = normalizeEmail(input.email);
  if (fullName.length < 3) throw new Error('Enter the student’s full name.');
  if (!/^[A-Z0-9-]{4,20}$/.test(studentId)) throw new Error('Student ID must be 4–20 letters, numbers or dashes.');
  if (!klass) throw new Error('Select the student’s class.');
  if (email && !isEmail(email)) throw new Error('Enter a valid email address or leave it blank.');

  const existing = await repo.list('students', { where: [['studentId', '==', studentId]] });
  if (existing.length) throw new Error(`Student ID ${studentId} is already registered.`);

  if (!isDemoMode) {
    validatePassword(input.password, { required: true });
    return callFunction('createStudentAccount', {
      fullName, studentId, klass, email, password: String(input.password),
      interests: Array.isArray(input.interests) ? input.interests : []
    });
  }

  validatePassword(input.password);
  await assertEmailFree(email);
  const backend = getBackend();
  const loginEmail = email || studentEmailFor(studentId);
  const accounts = await backend.listAccounts();
  if (accounts.some((a) => normalizeEmail(a.email) === loginEmail)) {
    throw new Error('An account already exists with those sign-in details.');
  }
  const uidValue = uid('stu_');
  const createdAt = now();
  const studentDoc = {
    id: uidValue, uid: uidValue, studentId, fullName, class: klass, email,
    active: true, interests: Array.isArray(input.interests) ? input.interests : [],
    createdAt, updatedAt: createdAt, lastLoginAt: null, createdBy: actor?.uid || null,
    activeLoans: 0, activeReservations: 0
  };
  const { salt, hash, iterations } = await hashPassword(input.password);
  await repo.transaction(async (tx) => {
    const clash = await tx.list('students', { where: [['studentId', '==', studentId]] });
    if (clash.length) throw new Error(`Student ID ${studentId} is already registered.`);
    await tx.create('students', studentDoc, uidValue);
    await tx.create('studentIds', { studentId, uid: uidValue, loginEmail, createdAt }, studentId);
  });
  await backend.putAccount({
    uid: uidValue, email: loginEmail, role: 'student', entity: 'student', salt, hash, iterations, createdAt
  });
  await logActivity({
    actor, action: 'student.create', entityType: 'student', entityId: uidValue,
    details: `Registered ${fullName} (${studentId}) · class ${klass}`
  });
  await notify({
    userUid: uidValue, type: 'account', title: 'Your library account is ready',
    message: `Welcome to TSS Library. Sign in with ${email || studentId} to browse the catalogue and reserve books.`,
    link: '/student/dashboard.html'
  });
  return { student: studentDoc, loginEmail, password: input.password };
}

export async function updateStudentAccount(studentUid, patch, actor) {
  const student = await repo.get('students', studentUid);
  if (!student) throw new Error('Student record not found.');
  const clean = {};
  if (patch.fullName !== undefined) {
    clean.fullName = String(patch.fullName).trim().replace(/\s+/g, ' ');
    if (clean.fullName.length < 3) throw new Error('Enter the student’s full name.');
  }
  if (patch.class !== undefined) {
    clean.class = String(patch.class).trim();
    if (!clean.class) throw new Error('Select the student’s class.');
  }
  if (patch.interests !== undefined) clean.interests = Array.isArray(patch.interests) ? patch.interests : [];
  if (patch.email !== undefined) {
    const email = normalizeEmail(patch.email);
    if (email && !isEmail(email)) throw new Error('Enter a valid email address or leave it blank.');
    await assertEmailFree(email, { excludeUid: studentUid });
    clean.email = email;
  }
  clean.updatedAt = now();

  if (!isDemoMode) {
    const result = await callFunction('updateStudentAccount', { uid: studentUid, ...clean });
    await logActivity({ actor, action: 'student.update', entityType: 'student', entityId: studentUid, details: `Updated student ${clean.fullName || student.fullName}` });
    return result;
  }

  await repo.update('students', studentUid, clean);
  if (clean.email !== undefined) {
    const backend = getBackend();
    const account = await backend.getAccount(studentUid);
    if (account) {
      const loginEmail = clean.email || studentEmailFor(student.studentId);
      await backend.putAccount({ ...account, email: loginEmail });
    }
  }
  await logActivity({
    actor, action: 'student.update', entityType: 'student', entityId: studentUid,
    details: `Updated student ${clean.fullName || student.fullName}`
  });
  return { ...student, ...clean };
}

export async function setStudentActive(studentUid, active, actor) {
  const student = await repo.get('students', studentUid);
  if (!student) throw new Error('Student record not found.');
  if (!isDemoMode) {
    await callFunction('updateStudentAccount', { uid: studentUid, active: Boolean(active) });
  } else {
    await repo.update('students', studentUid, { active: Boolean(active), updatedAt: now() });
  }
  await logActivity({
    actor, action: active ? 'student.activate' : 'student.deactivate', entityType: 'student', entityId: studentUid,
    details: `${active ? 'Activated' : 'Deactivated'} ${student.fullName} (${student.studentId})`
  });
  await notify({
    userUid: studentUid,
    type: 'account',
    title: active ? 'Account reactivated' : 'Account deactivated',
    message: active
      ? 'Your library account has been reactivated. You can borrow and reserve books again.'
      : 'Your library account has been deactivated. Please speak to the library office.',
    link: '/student/dashboard.html'
  });
}

/** Reset a demo password directly; Firebase mode sends a reset email instead. */
export async function resetDemoPassword(accountUid, newPassword, actor) {
  if (!isDemoMode) throw new Error('In production, password resets are handled by Firebase Authentication email links.');
  validatePassword(newPassword);
  const backend = getBackend();
  const account = await backend.getAccount(accountUid);
  if (!account) throw new Error('Account not found.');
  const { salt, hash, iterations } = await hashPassword(newPassword);
  await backend.putAccount({ ...account, salt, hash, iterations, updatedAt: now() });
  await logActivity({ actor, action: 'staff.update', entityType: 'staff', entityId: accountUid, details: 'Reset an account password' });
}

export function monthLabelForDate(ts) {
  return titleCase(monthKey(ts).replace('-', ' '));
}

export { num };
