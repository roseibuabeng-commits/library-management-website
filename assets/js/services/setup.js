/**
 * First-administrator setup.
 *
 * There are no administrator credentials in this repository. On a live
 * deployment the first administrator is created by the installer through
 * `initialiseAdministrator`, which runs with the Admin SDK and refuses to run
 * once an administrator exists. Demo mode mirrors the same rule against the
 * local dataset, but the bundled demo dataset already ships with a sample
 * administrator so the portal can be explored immediately.
 */
import { isDemoMode, getBackend, repo } from '../core/db.js';
import { hashPassword } from '../core/password.js';
import { now, uid } from '../core/util.js';
import { callFunction } from './functions.js';
import { logActivity } from './activity.js';

export function validateSetupPassword(password) {
  const value = String(password || '');
  if (value.length < 8) throw new Error('Choose a password with at least 8 characters.');
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    throw new Error('Use at least one letter and one number in the password.');
  }
  return true;
}

/** @returns {Promise<{needsSetup: boolean, configuredAt?: number|null}>} */
export async function administratorSetupStatus() {
  if (isDemoMode) {
    const staff = await repo.list('staff', {});
    return { needsSetup: !staff.some((member) => member.role === 'super_admin' && member.active !== false) };
  }
  return callFunction('administratorSetupStatus');
}

/**
 * Create the very first administrator. The caller supplies their own name,
 * email and password; nothing is pre-filled or generated.
 * @param {{fullName: string, email: string, phone?: string, password: string, setupCode?: string}} input
 */
export async function createInitialAdministrator(input) {
  const fullName = String(input.fullName || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const phone = String(input.phone || '').trim();
  const password = String(input.password || '');
  const setupCode = String(input.setupCode || '').trim();

  if (fullName.length < 3) throw new Error('Enter the administrator’s full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
  if (phone && !/^[+0-9 ()-]{7,20}$/.test(phone)) throw new Error('Enter a valid phone number, or leave it blank.');
  validateSetupPassword(password);

  const status = await administratorSetupStatus();
  if (!status.needsSetup) throw new Error('This library already has an administrator. Sign in instead.');

  if (!isDemoMode) {
    return callFunction('initialiseAdministrator', { fullName, email, phone, password, setupCode });
  }

  // Demo mode: write the same records the Admin SDK function writes.
  const staff = await repo.list('staff', {});
  if (staff.some((member) => member.email.toLowerCase() === email)) {
    throw new Error('That email address is already used by a staff member.');
  }
  const backend = getBackend();
  const accounts = await backend.listAccounts();
  if (accounts.some((account) => String(account.email).toLowerCase() === email)) {
    throw new Error('A local sign-in already uses that email address.');
  }

  const uidValue = uid('stf_');
  const createdAt = now();
  const { salt, hash, iterations } = await hashPassword(password);
  const staffDoc = {
    id: uidValue, uid: uidValue, staffId: 'TSS-ADM-001', fullName, email, phone,
    role: 'super_admin', active: true, permissionOverrides: {},
    createdAt, updatedAt: createdAt, lastLoginAt: null, createdBy: null
  };
  await repo.create('staff', staffDoc, uidValue);
  await backend.putAccount({
    uid: uidValue, email, role: 'super_admin', entity: 'staff', salt, hash, iterations, createdAt
  });
  await logActivity({
    actor: staffDoc, action: 'settings.setup', entityType: 'staff', entityId: uidValue,
    details: 'Created the first administrator account'
  }).catch(() => {});
  return { uid: uidValue, email };
}
