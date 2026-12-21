/**
 * Offline authentication and session handling.
 * ---------------------------------------------------------------------------
 * Accounts are stored locally in IndexedDB. Passwords are salted PBKDF2 hashes;
 * no password is ever stored in plain text and nothing is sent over a network.
 * There are exactly two account types: administrator (super_admin) and library
 * staff (library_staff).
 */
import { initDb, repo, getBackend } from './db.js';
import { verifyPassword, hashPassword } from './password.js';
import { isEmail, now } from './util.js';
import { STAFF_ROLES } from './permissions.js';
import { logActivity } from '../services/activity.js';

const SESSION_KEY = 'tss.session.uid';
const listeners = new Set();
const state = { ready: false, user: null, error: null };

export class AuthError extends Error {
  constructor(message, code = 'auth/error') {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function emit() {
  for (const fn of listeners) {
    try { fn(state.user); } catch (err) { console.error('[tss] auth listener failed', err); }
  }
}

async function loadProfile(uid) {
  const staffDoc = await repo.get('staff', uid);
  if (!staffDoc) return null;
  return { portal: 'staff', role: staffDoc.role, profile: staffDoc, name: staffDoc.fullName, email: staffDoc.email };
}

function shapeUser(uid, identity) {
  const profile = identity.profile || {};
  return {
    uid,
    email: identity.email,
    role: identity.role,
    portal: 'staff',
    name: identity.name,
    profile,
    permissionOverrides: profile.permissionOverrides || null,
    staffId: profile.staffId || null,
    active: profile.active !== false,
    suspended: profile.suspended === true
  };
}

async function findAccountByEmail(email) {
  const accounts = await getBackend().listAccounts();
  const target = normalizeEmail(email);
  return accounts.find((account) => normalizeEmail(account.email) === target) || null;
}

function sessionStorageAvailable() {
  try {
    localStorage.setItem('tss.test', '1');
    localStorage.removeItem('tss.test');
    return true;
  } catch {
    return false;
  }
}
const canPersist = sessionStorageAvailable();
function saveSession(uid) { if (canPersist) localStorage.setItem(SESSION_KEY, uid); }
function clearSession() { if (canPersist) localStorage.removeItem(SESSION_KEY); }
function readSession() { return canPersist ? localStorage.getItem(SESSION_KEY) : null; }

export const auth = {
  get ready() { return state.ready; },
  get user() { return state.user; },
  get isDemo() { return false; },

  onChange(fn) {
    listeners.add(fn);
    if (state.ready) fn(state.user);
    return () => listeners.delete(fn);
  },

  async init() {
    await initDb();
    if (!state.ready) {
      const uid = readSession();
      if (uid) {
        const account = await getBackend().getAccount(uid);
        const identity = account ? await loadProfile(uid) : null;
        if (identity && identity.profile.active !== false && identity.profile.suspended !== true) {
          state.user = shapeUser(uid, identity);
        } else {
          clearSession();
        }
      }
      state.ready = true;
      emit();
    }
    return state.user;
  },

  /** Sign in an administrator or member of library staff. */
  async signInStaff(email, password) {
    await initDb();
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !password) throw new AuthError('Enter your email address and password.', 'auth/missing');
    if (!isEmail(cleanEmail)) throw new AuthError('Enter a valid email address.', 'auth/invalid-email');

    const account = await findAccountByEmail(cleanEmail);
    if (!account) throw new AuthError('No staff account was found for that email address.', 'auth/user-not-found');
    if (account.disabled) throw new AuthError('This account has been deactivated. Contact an administrator.', 'auth/user-disabled');
    const ok = await verifyPassword(password, account);
    if (!ok) throw new AuthError('The password is incorrect.', 'auth/wrong-password');

    const identity = await loadProfile(account.uid);
    if (!identity || !STAFF_ROLES.includes(identity.role)) {
      throw new AuthError('This account is not a library staff account.', 'auth/wrong-portal');
    }
    if (identity.profile.active === false) {
      throw new AuthError('This staff account has been deactivated. Contact an administrator.', 'auth/user-disabled');
    }
    if (identity.profile.suspended === true) {
      throw new AuthError(
        `This staff account is suspended${identity.profile.suspendedReason ? `: ${identity.profile.suspendedReason}` : '.'} Contact an administrator.`,
        'auth/user-suspended'
      );
    }
    saveSession(account.uid);
    state.user = shapeUser(account.uid, identity);
    await repo.update('staff', account.uid, { lastLoginAt: now() }).catch(() => {});
    state.ready = true;
    emit();
    await logActivity({
      actor: { uid: account.uid, name: identity.name, role: identity.role },
      action: 'auth.login', entityType: 'staff', entityId: account.uid,
      details: `Signed in as ${identity.email}`
    }).catch(() => {});
    return state.user;
  },

  async signOut() {
    const previous = state.user;
    clearSession();
    state.user = null;
    emit();
    if (previous) {
      await logActivity({
        actor: { uid: previous.uid, name: previous.name, role: previous.role },
        action: 'auth.logout', entityType: 'staff', entityId: previous.uid,
        details: `Signed out ${previous.email || ''}`.trim()
      }).catch(() => {});
    }
  },

  async refreshUser() {
    if (!state.user) return null;
    const identity = await loadProfile(state.user.uid);
    state.user = identity ? shapeUser(state.user.uid, identity) : null;
    emit();
    return state.user;
  },

  async changePassword(currentPassword, newPassword) {
    if (!state.user) throw new AuthError('You are not signed in.', 'auth/no-user');
    if (String(newPassword).length < 8) throw new AuthError('Choose a password with at least 8 characters.', 'auth/weak-password');
    const backend = getBackend();
    const account = await backend.getAccount(state.user.uid);
    if (!account) throw new AuthError('Account not found.', 'auth/user-not-found');
    const ok = await verifyPassword(currentPassword, account);
    if (!ok) throw new AuthError('Your current password is incorrect.', 'auth/wrong-password');
    const { salt, hash, iterations } = await hashPassword(newPassword);
    await backend.putAccount({ ...account, salt, hash, iterations, updatedAt: now() });
    return true;
  },

  /** Offline systems cannot email a reset link; an administrator resets locally. */
  async sendPasswordReset() {
    throw new AuthError('This offline system cannot send email. Ask an administrator to reset your password from Staff Management.', 'auth/offline');
  }
};
