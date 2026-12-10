/**
 * Authentication and session handling.
 * ---------------------------------------------------------------------------
 * Demo mode  : local accounts in IndexedDB, PBKDF2 password hashes.
 * Firebase   : Firebase Authentication (email/password). Students without an
 *              email address get a school-issued sign-in address derived from
 *              their student ID: <studentid>@students.tsslibrary.app
 *
 * The active role always comes from the staff/students document, never from the
 * client, and is re-checked by Security Rules on every request.
 */
import { initDb, repo, isDemoMode } from './db.js';
import { verifyPassword, hashPassword } from './password.js';
import { loadFirebaseSdk } from './backends/firestore.js';
import { isEmail, now } from './util.js';
import { STAFF_ROLES } from './permissions.js';
import { callFunction } from '../services/functions.js';

export const STUDENT_EMAIL_DOMAIN = 'students.tsslibrary.app';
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

function emit() {
  for (const fn of listeners) {
    try { fn(state.user); } catch (err) { console.error('[tss] auth listener failed', err); }
  }
}

export function studentEmailFor(studentId) {
  return `${String(studentId).trim().toLowerCase()}@${STUDENT_EMAIL_DOMAIN}`;
}

/**
 * Map a student ID to the address used to sign in.
 * The registry (studentIds) is not readable by anonymous clients — in Firebase
 * mode the lookup happens in the resolveStudentLogin Cloud Function, which
 * returns only the sign-in address for a well-formed student ID.
 */
async function resolveStudentEmail(raw) {
  const studentId = String(raw).trim().toUpperCase();
  if (isDemoMode) {
    const registry = await repo.get('studentIds', studentId).catch(() => null);
    return registry && registry.loginEmail ? normalizeEmail(registry.loginEmail) : studentEmailFor(studentId);
  }
  try {
    const result = await callFunction('resolveStudentLogin', { studentId });
    if (result && result.loginEmail) return normalizeEmail(result.loginEmail);
  } catch (err) {
    console.warn('[tss] student ID lookup failed', err);
  }
  throw new AuthError('No student account matches that ID. Check the ID or register a new account.', 'auth/user-not-found');
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function loadProfile(uid) {
  const staffDoc = await repo.get('staff', uid);
  if (staffDoc) {
    return { portal: 'staff', role: staffDoc.role, profile: staffDoc, name: staffDoc.fullName, email: staffDoc.email };
  }
  const studentDoc = await repo.get('students', uid);
  if (studentDoc) {
    return { portal: 'student', role: 'student', profile: studentDoc, name: studentDoc.fullName, email: studentDoc.email || studentEmailFor(studentDoc.studentId) };
  }
  return null;
}

function shapeUser(uid, identity) {
  const profile = identity.profile || {};
  return {
    uid,
    email: identity.email,
    role: identity.role,
    portal: identity.portal,
    name: identity.name,
    profile,
    // Governance fields are copied out of the profile so permission checks do
    // not depend on how each caller nests the record.
    permissionOverrides: profile.permissionOverrides || null,
    staffId: profile.staffId || null,
    studentId: profile.studentId || null,
    active: profile.active !== false,
    suspended: profile.suspended === true
  };
}

export function mapFirebaseError(err) {
  const code = err && err.code ? String(err.code) : '';
  const map = {
    'auth/invalid-email': 'That email address is not valid.',
    'auth/user-disabled': 'This account has been deactivated. Please contact the library office.',
    'auth/user-not-found': 'No account was found for those details.',
    'auth/wrong-password': 'The password is incorrect.',
    'auth/invalid-credential': 'The email or password is incorrect.',
    'auth/email-already-in-use': 'An account already exists with that email address.',
    'auth/weak-password': 'Choose a stronger password (at least 8 characters).',
    'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
    'auth/network-request-failed': 'Network problem. Check the internet connection and try again.',
    'auth/requires-recent-login': 'Please sign in again before changing your password.',
    'auth/operation-not-allowed': 'Email/password sign-in is not enabled for this Firebase project.'
  };
  if (map[code]) return new AuthError(map[code], code);
  if (err instanceof AuthError) return err;
  return new AuthError(err && err.message ? err.message : 'Sign-in failed. Please try again.', code || 'auth/error');
}

/* ----------------------------------------------------------- local helpers */
async function localAccounts() {
  await initDb();
  const { getBackend } = await import('./db.js');
  return getBackend();
}

async function findLocalAccountByEmail(email) {
  const backend = await localAccounts();
  const accounts = await backend.listAccounts();
  const target = normalizeEmail(email);
  return accounts.find((a) => normalizeEmail(a.email) === target) || null;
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

function saveSession(uid) {
  if (canPersist) localStorage.setItem(SESSION_KEY, uid);
}
function clearSession() {
  if (canPersist) localStorage.removeItem(SESSION_KEY);
}
function readSession() {
  if (!canPersist) return null;
  return localStorage.getItem(SESSION_KEY);
}

async function markLogin(uid, portal) {
  const patch = { lastLoginAt: now() };
  try {
    await repo.update(portal === 'staff' ? 'staff' : 'students', uid, patch);
  } catch {
    /* non-critical */
  }
}

/* ------------------------------------------------------------ Firebase glue */
async function firebaseAuth() {
  const sdk = await loadFirebaseSdk();
  return sdk;
}

function mapFirebaseUser(fbUser) {
  return { uid: fbUser.uid, email: fbUser.email || '' };
}

/* ------------------------------------------------------------------- API */
export const auth = {
  get ready() { return state.ready; },
  get user() { return state.user; },
  get isDemo() { return isDemoMode; },

  onChange(fn) {
    listeners.add(fn);
    if (state.ready) fn(state.user);
    return () => listeners.delete(fn);
  },

  /** Restore any existing session. Call once during app bootstrap. */
  async init() {
    await initDb();
    if (!state.ready) {
      if (isDemoMode) {
        const uid = readSession();
        if (uid) {
          const backend = await localAccounts();
          const account = await backend.getAccount(uid);
          if (account) {
            const identity = await loadProfile(uid);
            if (identity && identity.profile.active !== false) {
              state.user = shapeUser(uid, identity);
            } else {
              clearSession();
            }
          } else {
            clearSession();
          }
        }
        state.ready = true;
        emit();
      } else {
        const { authMod, auth: fbAuth } = await firebaseAuth();
        await new Promise((resolve) => {
          let settled = false;
          authMod.onAuthStateChanged(fbAuth, async (fbUser) => {
            if (fbUser) {
              const identity = await loadProfile(fbUser.uid);
              state.user = identity && identity.profile.active !== false ? shapeUser(fbUser.uid, identity) : null;
              if (!state.user) await authMod.signOut(fbAuth);
            } else {
              state.user = null;
            }
            if (!state.ready) {
              state.ready = true;
              emit();
            } else {
              emit();
            }
            if (!settled) {
              settled = true;
              resolve();
            }
          });
        });
      }
    }
    return state.user;
  },

  /** Sign a staff member in (staff portal only). */
  async signInStaff(email, password) {
    await initDb();
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !password) {
      throw new AuthError('Enter your school email address and password.', 'auth/missing');
    }
    if (!isEmail(cleanEmail)) {
      throw new AuthError('Enter the email address issued by the school, for example akosua.boateng@tss.edu.gh.', 'auth/invalid-email');
    }
    let uid;
    if (isDemoMode) {
      const account = await findLocalAccountByEmail(cleanEmail);
      if (account && account.entity === 'student') {
        throw new AuthError('That is a student account. Please use the student portal to sign in.', 'auth/wrong-portal');
      }
      if (!account) {
        throw new AuthError('No staff account was found for that email address.', 'auth/user-not-found');
      }
      const ok = await verifyPassword(password, account);
      if (!ok) throw new AuthError('The password is incorrect.', 'auth/wrong-password');
      uid = account.uid;
    } else {
      const { authMod, auth: fbAuth } = await firebaseAuth();
      try {
        const cred = await authMod.signInWithEmailAndPassword(fbAuth, cleanEmail, password);
        uid = cred.user.uid;
      } catch (err) {
        throw mapFirebaseError(err);
      }
    }
    const identity = await loadProfile(uid);
    if (!identity || identity.portal !== 'staff' || !STAFF_ROLES.includes(identity.role)) {
      if (!isDemoMode) {
        const { authMod, auth: fbAuth } = await firebaseAuth();
        await authMod.signOut(fbAuth);
      }
      throw new AuthError('That account is not a staff account. Use the student portal to sign in.', 'auth/wrong-portal');
    }
    if (identity.profile.active === false) {
      throw new AuthError('This staff account has been deactivated. Contact the Super Admin.', 'auth/user-disabled');
    }
    if (identity.profile.suspended === true) {
      throw new AuthError(
        `This staff account is suspended${identity.profile.suspendedReason ? `: ${identity.profile.suspendedReason}` : '.'} Contact the Super Admin.`,
        'auth/user-suspended'
      );
    }
    saveSession(uid);
    state.user = shapeUser(uid, identity);
    await markLogin(uid, 'staff');
    state.ready = true;
    emit();
    return state.user;
  },

  /** Sign a student in with their student ID or email address. */
  async signInStudent(identifier, password) {
    await initDb();
    const raw = String(identifier || '').trim();
    if (!raw || !password) throw new AuthError('Enter your student ID (or email) and password.', 'auth/missing');
    const email = isEmail(raw) ? normalizeEmail(raw) : await resolveStudentEmail(raw);
    let uid;
    if (isDemoMode) {
      const account = await findLocalAccountByEmail(email);
      if (account && account.entity === 'staff') {
        throw new AuthError('That is a staff account. Please use the staff portal.', 'auth/wrong-portal');
      }
      if (!account) {
        throw new AuthError('No student account matches that ID. Check the ID or register a new account.', 'auth/user-not-found');
      }
      const ok = await verifyPassword(password, account);
      if (!ok) throw new AuthError('The password is incorrect.', 'auth/wrong-password');
      uid = account.uid;
    } else {
      const { authMod, auth: fbAuth } = await firebaseAuth();
      try {
        const cred = await authMod.signInWithEmailAndPassword(fbAuth, email, password);
        uid = cred.user.uid;
      } catch (err) {
        throw mapFirebaseError(err);
      }
    }
    const identity = await loadProfile(uid);
    if (!identity || identity.portal !== 'student') {
      if (!isDemoMode) {
        const { authMod, auth: fbAuth } = await firebaseAuth();
        await authMod.signOut(fbAuth);
      }
      throw new AuthError('That is a staff account. Please use the staff portal.', 'auth/wrong-portal');
    }
    if (identity.profile.active === false) {
      throw new AuthError('This student account is not active. Please speak to the library office.', 'auth/user-disabled');
    }
    saveSession(uid);
    state.user = shapeUser(uid, identity);
    await markLogin(uid, 'student');
    state.ready = true;
    emit();
    return state.user;
  },

  /**
   * Student self-registration.
   * @param {{studentId: string, fullName: string, klass: string, email?: string, password: string, interests?: string[]}} input
   */
  async registerStudent(input) {
    await initDb();
    const studentId = String(input.studentId || '').trim().toUpperCase();
    const fullName = String(input.fullName || '').trim().replace(/\s+/g, ' ');
    const klass = String(input.klass || '').trim();
    const email = normalizeEmail(input.email);
    const password = String(input.password || '');

    if (!/^[A-Z0-9-]{4,20}$/.test(studentId)) {
      throw new AuthError('Student ID must be 4–20 letters, numbers or dashes (for example TSS2025014).', 'register/invalid-id');
    }
    if (fullName.length < 3) throw new AuthError('Enter your full name as it appears on your school ID.', 'register/invalid-name');
    if (!klass) throw new AuthError('Select your class.', 'register/invalid-class');
    if (email && !isEmail(email)) throw new AuthError('Enter a valid email address or leave the field empty.', 'register/invalid-email');
    if (password.length < 8) throw new AuthError('Choose a password with at least 8 characters.', 'register/weak-password');
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      throw new AuthError('Your password must include both letters and numbers.', 'register/weak-password');
    }

    const existing = await repo.list('students', { where: [['studentId', '==', studentId]] });
    if (existing.length) {
      throw new AuthError('That student ID is already registered. Sign in instead, or contact the library office.', 'register/id-taken');
    }
    if (email) {
      const byEmail = await repo.list('students', { where: [['email', '==', email]] });
      if (byEmail.length) throw new AuthError('That email address is already registered.', 'register/email-taken');
    }

    const loginEmail = email || studentEmailFor(studentId);
    const createdAt = now();
    let uid;

    if (isDemoMode) {
      const backend = await localAccounts();
      const accounts = await backend.listAccounts();
      if (accounts.some((a) => normalizeEmail(a.email) === loginEmail)) {
        throw new AuthError('An account already exists for those details. Try signing in.', 'register/duplicate');
      }
      uid = `stu_${studentId.toLowerCase()}`;
      const { salt, hash, iterations } = await hashPassword(password);
      const studentDoc = {
        id: uid, studentId, fullName, class: klass, email, active: true,
        interests: Array.isArray(input.interests) ? input.interests : [],
        createdAt, updatedAt: createdAt, lastLoginAt: createdAt, createdBy: 'self-registration'
      };
      const run = await backend.transaction(async (tx) => {
        const again = await tx.list('students', { where: [['studentId', '==', studentId]] });
        if (again.length) throw new AuthError('That student ID is already registered.', 'register/id-taken');
        await tx.create('students', studentDoc, uid);
        await tx.create('studentIds', { studentId, uid, loginEmail, createdAt }, studentId);
        return studentDoc;
      });
      await backend.putAccount({
        uid, email: loginEmail, role: 'student', entity: 'student', salt, hash, iterations, createdAt
      });
      saveSession(uid);
      const identity = await loadProfile(uid);
      state.user = shapeUser(uid, identity);
      state.ready = true;
      emit();
      return { user: state.user, student: run };
    }

    // Firebase: create the auth user, then claim the student ID atomically.
    const { authMod, auth: fbAuth, storeMod, db } = await firebaseAuth();
    let cred;
    try {
      cred = await authMod.createUserWithEmailAndPassword(fbAuth, loginEmail, password);
    } catch (err) {
      throw mapFirebaseError(err);
    }
    uid = cred.user.uid;
    const studentDoc = {
      id: uid, uid, studentId, fullName, class: klass, email, active: true,
      interests: Array.isArray(input.interests) ? input.interests : [],
      role: 'student', createdAt, updatedAt: createdAt, lastLoginAt: createdAt, createdBy: 'self-registration'
    };
    try {
      await storeMod.runTransaction(db, async (tx) => {
        const registryRef = storeMod.doc(db, 'studentIds', studentId);
        const registry = await tx.get(registryRef);
        if (registry.exists()) throw new AuthError('That student ID is already registered.', 'register/id-taken');
        tx.set(registryRef, { studentId, uid, loginEmail, createdAt });
        tx.set(storeMod.doc(db, 'students', uid), studentDoc);
      });
    } catch (err) {
      console.error('[tss] student registration failed', err);
      try { await cred.user.delete(); } catch { /* ignore */ }
      throw err instanceof AuthError ? err : new AuthError('Registration could not be completed. Please try again or see the library office.', 'register/failed');
    }
    const identity = await loadProfile(uid);
    state.user = shapeUser(uid, identity);
    state.ready = true;
    emit();
    return { user: state.user, student: studentDoc };
  },

  async signOut() {
    if (isDemoMode) {
      clearSession();
    } else {
      const { authMod, auth: fbAuth } = await firebaseAuth();
      await authMod.signOut(fbAuth);
    }
    state.user = null;
    emit();
  },

  /** Refresh the cached profile (after editing name, role, etc.). */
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
    if (isDemoMode) {
      const backend = await localAccounts();
      const account = await backend.getAccount(state.user.uid);
      if (!account) throw new AuthError('Account not found.', 'auth/user-not-found');
      const ok = await verifyPassword(currentPassword, account);
      if (!ok) throw new AuthError('Your current password is incorrect.', 'auth/wrong-password');
      const { salt, hash, iterations } = await hashPassword(newPassword);
      await backend.putAccount({ ...account, salt, hash, iterations, updatedAt: now() });
      return true;
    }
    const { authMod, auth: fbAuth } = await firebaseAuth();
    const fbUser = fbAuth.currentUser;
    if (!fbUser || !fbUser.email) throw new AuthError('You are not signed in.', 'auth/no-user');
    try {
      const credential = authMod.EmailAuthProvider.credential(fbUser.email, currentPassword);
      await authMod.reauthenticateWithCredential(fbUser, credential);
      await authMod.updatePassword(fbUser, newPassword);
      return true;
    } catch (err) {
      throw mapFirebaseError(err);
    }
  },

  async sendPasswordReset(email) {
    const cleanEmail = normalizeEmail(email);
    if (!isEmail(cleanEmail)) throw new AuthError('Enter a valid email address.', 'auth/invalid-email');
    if (isDemoMode) {
      throw new AuthError(
        'In demo mode no email can be sent. Sign in with a demo account, or ask library staff to reset your password. Email resets work automatically once Firebase is connected.',
        'auth/demo-mode'
      );
    }
    const { authMod, auth: fbAuth } = await firebaseAuth();
    try {
      await authMod.sendPasswordResetEmail(fbAuth, cleanEmail);
      return true;
    } catch (err) {
      throw mapFirebaseError(err);
    }
  }
};
