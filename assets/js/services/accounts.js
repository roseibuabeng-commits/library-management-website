/**
 * Local staff-account administration.
 *
 * Accounts and salted PBKDF2 password hashes live in IndexedDB on this
 * computer. Creating an account never stores the plain password anywhere.
 * Only library-staff accounts are created here; administrator rights are granted
 * through the administrator request approval process.
 */
import { getBackend, repo } from '../core/db.js';
import { hashPassword } from '../core/password.js';
import { can } from '../core/permissions.js';
import { isEmail, now, uid } from '../core/util.js';
import { logActivity } from './activity.js';

function assertStaffManager(actor, what = 'manage staff accounts') {
  if (!actor || !can(actor, 'staff.manage')) throw new Error(`Your account cannot ${what}.`);
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function assertEmailFree(email, { excludeUid = null } = {}) {
  const clean = normalizeEmail(email);
  if (!clean) return;
  const accounts = await getBackend().listAccounts();
  if (accounts.some((account) => normalizeEmail(account.email) === clean && account.uid !== excludeUid)) {
    throw new Error('That email address is already used by another account.');
  }
  const staffHit = await repo.list('staff', { where: [['email', '==', clean]] });
  if (staffHit.some((member) => member.id !== excludeUid)) throw new Error('That email address is already used by a staff member.');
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
    const match = String(member.staffId || '').match(/(\d+)$/);
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return `TSS-LIB-${String(max + 1).padStart(3, '0')}`;
}

/** Create a library-staff account. */
export async function createStaffAccount(input, actor) {
  assertStaffManager(actor, 'manage staff accounts');
  const fullName = String(input.fullName || '').trim();
  const email = normalizeEmail(input.email);
  if (fullName.length < 3) throw new Error('Enter the staff member’s full name.');
  if (!isEmail(email)) throw new Error('Enter a valid email address.');
  validatePassword(input.password);
  await assertEmailFree(email);

  const staff = await repo.list('staff', {});
  const staffId = String(input.staffId || '').trim() || suggestStaffId(staff);
  if (staff.some((member) => member.staffId === staffId)) throw new Error(`Staff ID ${staffId} is already in use.`);

  const backend = getBackend();
  const accounts = await backend.listAccounts();
  if (accounts.some((account) => normalizeEmail(account.email) === email)) {
    throw new Error('An account already exists with that email address.');
  }

  const uidValue = uid('stf_');
  const createdAt = now();
  const staffDoc = {
    id: uidValue, uid: uidValue, staffId, fullName, email,
    phone: String(input.phone || '').trim(), role: 'library_staff',
    active: true, createdAt, updatedAt: createdAt, lastLoginAt: null,
    createdBy: actor?.uid || null
  };
  const { salt, hash, iterations } = await hashPassword(input.password);
  await repo.create('staff', staffDoc, uidValue);
  await backend.putAccount({ uid: uidValue, email, role: 'library_staff', entity: 'staff', salt, hash, iterations, createdAt });
  await logActivity({
    actor, action: 'staff.create', entityType: 'staff', entityId: uidValue,
    details: `Created Library Staff account for ${fullName} (${email})`
  });
  return staffDoc;
}

/** Update name, email, phone or staff ID. Roles are changed only through the administrator process. */
export async function updateStaffAccount(staffUid, patch, actor) {
  assertStaffManager(actor, 'manage staff accounts');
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
  if (patch.staffId !== undefined) {
    const staffId = String(patch.staffId).trim();
    const all = await repo.list('staff', {});
    if (all.some((member) => member.id !== staffUid && member.staffId === staffId)) {
      throw new Error(`Staff ID ${staffId} is already in use.`);
    }
    clean.staffId = staffId;
  }
  clean.updatedAt = now();

  await repo.update('staff', staffUid, clean);
  if (clean.email) {
    const backend = getBackend();
    const account = await backend.getAccount(staffUid);
    if (account) await backend.putAccount({ ...account, email: clean.email });
  }
  await logActivity({
    actor, action: 'staff.update', entityType: 'staff', entityId: staffUid,
    details: `Updated staff account ${clean.fullName || staff.fullName}`
  });
  return { ...staff, ...clean };
}

export async function setStaffActive(staffUid, active, actor) {
  assertStaffManager(actor, 'manage staff accounts');
  const staff = await repo.get('staff', staffUid);
  if (!staff) throw new Error('Staff account not found.');
  if (!active && staff.role === 'super_admin') {
    const admins = (await repo.list('staff', { where: [['role', '==', 'super_admin']] }))
      .filter((member) => member.active !== false && member.id !== staffUid);
    if (!admins.length) throw new Error('At least one active administrator must remain.');
  }
  await repo.update('staff', staffUid, { active: Boolean(active), updatedAt: now() });
  const backend = getBackend();
  const account = await backend.getAccount(staffUid);
  if (account) await backend.putAccount({ ...account, disabled: !active });
  await logActivity({
    actor, action: active ? 'staff.activate' : 'staff.deactivate', entityType: 'staff', entityId: staffUid,
    details: `${active ? 'Activated' : 'Deactivated'} staff account for ${staff.fullName}`
  });
}

export async function deleteStaffAccount(staffUid, actor) {
  assertStaffManager(actor, 'manage staff accounts');
  const staff = await repo.get('staff', staffUid);
  if (!staff) throw new Error('Staff account not found.');
  if (staff.role === 'super_admin') {
    const admins = (await repo.list('staff', { where: [['role', '==', 'super_admin']] }))
      .filter((member) => member.id !== staffUid);
    if (!admins.length) throw new Error('You cannot remove the only administrator account.');
  }
  const backend = getBackend();
  await backend.removeAccount(staffUid);
  await repo.remove('staff', staffUid);
  await logActivity({
    actor, action: 'staff.delete', entityType: 'staff', entityId: staffUid,
    details: `Removed staff account for ${staff.fullName}`
  });
}

/** Reset a local password. The new temporary password is chosen by the administrator. */
export async function resetLocalPassword(accountUid, newPassword, actor) {
  assertStaffManager(actor, 'reset staff passwords');
  validatePassword(newPassword);
  const backend = getBackend();
  const account = await backend.getAccount(accountUid);
  if (!account) throw new Error('Account not found.');
  const { salt, hash, iterations } = await hashPassword(newPassword);
  await backend.putAccount({ ...account, salt, hash, iterations, updatedAt: now() });
  await logActivity({
    actor, action: 'staff.password', entityType: 'staff', entityId: accountUid,
    details: 'Reset an account password'
  });
}

/* Name retained for older callers. */
export const resetDemoPassword = resetLocalPassword;
