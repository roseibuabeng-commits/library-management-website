/**
 * ============================================================================
 *  TSS LIBRARY — CLOUD FUNCTIONS
 * ============================================================================
 *  All privileged account work happens here, with the Admin SDK:
 *
 *    createStaffAccount      Super Admin only
 *    updateStaffAccount      Super Admin only (details, role, active, password)
 *    deleteStaffAccount      Super Admin only (never self, never last admin)
 *    createStudentAccount    Librarian / Super Admin
 *    updateStudentAccount    Librarian / Super Admin (details, active, password)
 *    resolveStudentLogin     Public callable: student ID → sign-in email
 *
 *  Why a function for student sign-in? Students can sign in with their student
 *  ID, which has to be mapped to the email address held by Firebase
 *  Authentication. That mapping lives in `studentIds`, which clients cannot
 *  read — the function returns only the sign-in address, never the registry.
 *
 *  Passwords are set on the Firebase Auth user and are never written to
 *  Firestore or to logs.
 *
 *  Deploy:  firebase deploy --only functions
 *  Region:  europe-west1 (must match functionsRegion in firebase-config.js)
 * ============================================================================
 */
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');
const admin = require('firebase-admin');

admin.initializeApp();

const db = admin.firestore();
const auth = admin.auth();

setGlobalOptions({ region: 'europe-west1', maxInstances: 20 });

const STAFF_ROLES = ['super_admin', 'librarian', 'library_staff'];
const MANAGER_ROLES = ['super_admin', 'librarian'];
const STUDENT_EMAIL_DOMAIN = 'students.tsslibrary.app';
const STUDENT_ID_PATTERN = /^[A-Z0-9-]{4,20}$/;

/* ------------------------------------------------------------- helpers */
function now() {
  return Date.now();
}

function cleanEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function cleanName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function assertEmail(email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  }
}

function assertPassword(password, { required = true } = {}) {
  const value = String(password || '');
  if (!value) {
    if (required) throw new HttpsError('invalid-argument', 'A password is required for the new account.');
    return;
  }
  if (value.length < 8) throw new HttpsError('invalid-argument', 'Passwords must be at least 8 characters long.');
}

function studentEmailFor(studentId) {
  return `${String(studentId).trim().toLowerCase()}@${STUDENT_EMAIL_DOMAIN}`;
}

async function writeActivity(entry) {
  try {
    await db.collection('activityLogs').add({
      action: entry.action,
      actorUid: entry.actorUid || null,
      actorName: entry.actorName || 'System',
      entityType: entry.entityType || 'account',
      entityId: entry.entityId || null,
      summary: entry.summary || '',
      createdAt: now()
    });
  } catch (err) {
    // Logging must never break the operation itself.
    console.error('[tss] activity log failed', err);
  }
}

/** Load the caller's staff record and re-check the role server-side. */
async function requireStaff(request, roles) {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Sign in to continue.');
  }
  const snap = await db.doc(`staff/${request.auth.uid}`).get();
  if (!snap.exists) throw new HttpsError('permission-denied', 'Only library staff can perform this action.');
  const staff = { uid: snap.id, ...snap.data() };
  if (staff.active === false) throw new HttpsError('permission-denied', 'This staff account is not active.');
  if (roles && !roles.includes(staff.role)) {
    throw new HttpsError('permission-denied', 'Your role does not allow this action.');
  }
  return staff;
}

async function nextStaffId() {
  const snap = await db.collection('staff').get();
  let max = 0;
  snap.forEach((doc) => {
    const match = String(doc.data().staffId || '').match(/(\d+)$/);
    if (match) max = Math.max(max, parseInt(match[1], 10));
  });
  return `TSS-LIB-${String(max + 1).padStart(3, '0')}`;
}

async function superAdminCount() {
  const snap = await db.collection('staff').where('role', '==', 'super_admin').get();
  return snap.docs.filter((doc) => doc.data().active !== false).length;
}

/** Shared guardrails so the school can never lock itself out of the console. */
async function assertNotLastSuperAdmin(target, { demoting = false, deactivating = false, deleting = false } = {}) {
  if (target.role !== 'super_admin' || (!demoting && !deactivating && !deleting)) return;
  const count = await superAdminCount();
  if (count <= 1) {
    throw new HttpsError('failed-precondition', 'There must always be at least one active Super Admin. Promote another staff member first.');
  }
}

/* ---------------------------------------------------------- STAFF ACCOUNTS */
exports.createStaffAccount = onCall(async (request) => {
  const actor = await requireStaff(request, ['super_admin']);
  const data = request.data || {};
  const fullName = cleanName(data.fullName);
  const email = cleanEmail(data.email);
  const role = String(data.role || 'library_staff');
  const phone = String(data.phone || '').trim();

  if (fullName.length < 3) throw new HttpsError('invalid-argument', "Enter the staff member's full name.");
  assertEmail(email);
  if (!STAFF_ROLES.includes(role)) throw new HttpsError('invalid-argument', 'Choose a valid staff role.');
  assertPassword(data.password);

  const staffId = String(data.staffId || '').trim() || (await nextStaffId());
  const clash = await db.collection('staff').where('staffId', '==', staffId).limit(1).get();
  if (!clash.empty) throw new HttpsError('already-exists', `Staff ID ${staffId} is already in use.`);

  let userRecord;
  try {
    userRecord = await auth.createUser({ email, password: String(data.password), displayName: fullName, disabled: false });
  } catch (err) {
    if (err.code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'An account already exists with that email address.');
    throw new HttpsError('internal', err.message || 'The account could not be created.');
  }

  const created = now();
  const staffDoc = {
    id: userRecord.uid,
    uid: userRecord.uid,
    staffId,
    fullName,
    email,
    phone,
    role,
    active: true,
    createdAt: created,
    updatedAt: created,
    lastLoginAt: null,
    createdBy: actor.uid
  };

  try {
    await db.doc(`staff/${userRecord.uid}`).set(staffDoc);
    await auth.setCustomUserClaims(userRecord.uid, { role, portal: 'staff' });
  } catch (err) {
    await auth.deleteUser(userRecord.uid).catch(() => {});
    throw new HttpsError('internal', 'The staff record could not be saved, so the login was rolled back.');
  }

  await writeActivity({
    action: 'staff.create',
    actorUid: actor.uid,
    actorName: actor.fullName,
    entityType: 'staff',
    entityId: userRecord.uid,
    summary: `Created ${role.replace('_', ' ')} account for ${fullName} (${staffId}).`
  });

  return { staff: staffDoc };
});

exports.updateStaffAccount = onCall(async (request) => {
  const actor = await requireStaff(request, ['super_admin']);
  const data = request.data || {};
  const uid = String(data.uid || '').trim();
  if (!uid) throw new HttpsError('invalid-argument', 'A staff account ID is required.');

  const ref = db.doc(`staff/${uid}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'That staff account no longer exists.');
  const current = { uid, ...snap.data() };

  const patch = {};
  if (data.fullName !== undefined) {
    const fullName = cleanName(data.fullName);
    if (fullName.length < 3) throw new HttpsError('invalid-argument', "Enter the staff member's full name.");
    patch.fullName = fullName;
  }
  if (data.phone !== undefined) patch.phone = String(data.phone || '').trim();
  if (data.email !== undefined) {
    const email = cleanEmail(data.email);
    assertEmail(email);
    patch.email = email;
  }
  if (data.role !== undefined) {
    if (!STAFF_ROLES.includes(data.role)) throw new HttpsError('invalid-argument', 'Choose a valid staff role.');
    if (uid === actor.uid && data.role !== current.role) {
      throw new HttpsError('failed-precondition', 'You cannot change your own role.');
    }
    if (data.role !== current.role) await assertNotLastSuperAdmin(current, { demoting: true });
    patch.role = data.role;
  }
  if (data.active !== undefined) {
    const active = Boolean(data.active);
    if (uid === actor.uid && !active) throw new HttpsError('failed-precondition', 'You cannot deactivate your own account.');
    if (!active && current.active !== false) await assertNotLastSuperAdmin(current, { deactivating: true });
    patch.active = active;
  }
  patch.updatedAt = now();

  const authUpdate = {};
  if (patch.email && patch.email !== current.email) authUpdate.email = patch.email;
  if (patch.fullName) authUpdate.displayName = patch.fullName;
  if (patch.active !== undefined) authUpdate.disabled = !patch.active;
  if (data.password) {
    assertPassword(data.password);
    authUpdate.password = String(data.password);
  }

  try {
    if (Object.keys(authUpdate).length) await auth.updateUser(uid, authUpdate);
    if (patch.role) await auth.setCustomUserClaims(uid, { role: patch.role, portal: 'staff' });
    if (patch.active === false) await auth.revokeRefreshTokens(uid).catch(() => {});
  } catch (err) {
    if (err.code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'Another account already uses that email address.');
    throw new HttpsError('internal', err.message || 'The sign-in record could not be updated.');
  }

  await ref.set(patch, { merge: true });

  await writeActivity({
    action: 'staff.update',
    actorUid: actor.uid,
    actorName: actor.fullName,
    entityType: 'staff',
    entityId: uid,
    summary: `Updated the account for ${current.fullName} (${Object.keys(patch).filter((k) => k !== 'updatedAt').join(', ')}).`
  });

  return { staff: { ...current, ...patch } };
});

exports.deleteStaffAccount = onCall(async (request) => {
  const actor = await requireStaff(request, ['super_admin']);
  const uid = String((request.data || {}).uid || '').trim();
  if (!uid) throw new HttpsError('invalid-argument', 'A staff account ID is required.');
  if (uid === actor.uid) throw new HttpsError('failed-precondition', 'You cannot delete your own account.');

  const snap = await db.doc(`staff/${uid}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'That staff account no longer exists.');
  const target = { uid, ...snap.data() };
  await assertNotLastSuperAdmin(target, { deleting: true });

  try {
    await auth.deleteUser(uid);
  } catch (err) {
    if (err.code !== 'auth/user-not-found') {
      throw new HttpsError('internal', 'The sign-in record could not be deleted. Deactivate the account instead.');
    }
  }
  await db.doc(`staff/${uid}`).delete();

  await writeActivity({
    action: 'staff.delete',
    actorUid: actor.uid,
    actorName: actor.fullName,
    entityType: 'staff',
    entityId: uid,
    summary: `Deleted the staff account for ${target.fullName} (${target.staffId}).`
  });

  return { ok: true };
});

/* -------------------------------------------------------- STUDENT ACCOUNTS */
exports.createStudentAccount = onCall(async (request) => {
  const actor = await requireStaff(request, MANAGER_ROLES);
  const data = request.data || {};
  const fullName = cleanName(data.fullName);
  const studentId = String(data.studentId || '').trim().toUpperCase();
  const klass = String(data.klass || '').trim();
  const email = cleanEmail(data.email);
  const interests = Array.isArray(data.interests) ? data.interests.slice(0, 12).map(String) : [];

  if (fullName.length < 3) throw new HttpsError('invalid-argument', "Enter the student's full name.");
  if (!STUDENT_ID_PATTERN.test(studentId)) throw new HttpsError('invalid-argument', 'Student ID must be 4–20 letters, numbers or dashes.');
  if (!klass) throw new HttpsError('invalid-argument', "Select the student's class.");
  if (email) assertEmail(email);
  assertPassword(data.password);

  const registryRef = db.doc(`studentIds/${studentId}`);
  if ((await registryRef.get()).exists) {
    throw new HttpsError('already-exists', `Student ID ${studentId} is already registered.`);
  }

  const loginEmail = email || studentEmailFor(studentId);
  let userRecord;
  try {
    userRecord = await auth.createUser({ email: loginEmail, password: String(data.password), displayName: fullName, disabled: false });
  } catch (err) {
    if (err.code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'An account already exists with those sign-in details.');
    throw new HttpsError('internal', err.message || 'The student account could not be created.');
  }

  const created = now();
  const studentDoc = {
    id: userRecord.uid,
    uid: userRecord.uid,
    studentId,
    fullName,
    class: klass,
    email,
    role: 'student',
    active: true,
    interests,
    activeLoans: 0,
    activeReservations: 0,
    createdAt: created,
    updatedAt: created,
    lastLoginAt: null,
    createdBy: actor.uid
  };

  try {
    await db.runTransaction(async (tx) => {
      const registry = await tx.get(registryRef);
      if (registry.exists) throw new HttpsError('already-exists', `Student ID ${studentId} is already registered.`);
      tx.set(registryRef, { studentId, uid: userRecord.uid, loginEmail, createdAt: created });
      tx.set(db.doc(`students/${userRecord.uid}`), studentDoc);
    });
    await auth.setCustomUserClaims(userRecord.uid, { role: 'student', portal: 'student' });
  } catch (err) {
    await auth.deleteUser(userRecord.uid).catch(() => {});
    throw err instanceof HttpsError ? err : new HttpsError('internal', 'The student record could not be saved, so the login was rolled back.');
  }

  await writeActivity({
    action: 'student.create',
    actorUid: actor.uid,
    actorName: actor.fullName,
    entityType: 'student',
    entityId: userRecord.uid,
    summary: `Registered ${fullName} (${studentId}, ${klass}).`
  });

  return { student: studentDoc };
});

exports.updateStudentAccount = onCall(async (request) => {
  const actor = await requireStaff(request, MANAGER_ROLES);
  const data = request.data || {};
  const uid = String(data.uid || '').trim();
  if (!uid) throw new HttpsError('invalid-argument', 'A student record ID is required.');

  const ref = db.doc(`students/${uid}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'That student record no longer exists.');
  const current = { uid, ...snap.data() };

  const patch = { updatedAt: now() };
  if (data.fullName !== undefined) {
    const fullName = cleanName(data.fullName);
    if (fullName.length < 3) throw new HttpsError('invalid-argument', "Enter the student's full name.");
    patch.fullName = fullName;
  }
  if (data.klass !== undefined) {
    const klass = String(data.klass || '').trim();
    if (!klass) throw new HttpsError('invalid-argument', "Select the student's class.");
    patch.class = klass;
  }
  if (data.email !== undefined) {
    const email = cleanEmail(data.email);
    if (email) assertEmail(email);
    patch.email = email;
  }
  if (data.interests !== undefined) {
    patch.interests = Array.isArray(data.interests) ? data.interests.slice(0, 12).map(String) : [];
  }
  if (data.active !== undefined) patch.active = Boolean(data.active);

  const authUpdate = {};
  if (patch.fullName) authUpdate.displayName = patch.fullName;
  if (patch.active !== undefined) authUpdate.disabled = !patch.active;
  if (data.password) {
    assertPassword(data.password);
    authUpdate.password = String(data.password);
  }

  // Keep the sign-in address in step with the registry entry.
  const loginEmail = patch.email !== undefined ? patch.email : current.email;
  const registryRef = db.doc(`studentIds/${current.studentId}`);
  const registrySnap = await registryRef.get();
  const effectiveLoginEmail = loginEmail || (registrySnap.exists ? registrySnap.data().loginEmail : studentEmailFor(current.studentId));
  if (patch.email !== undefined && effectiveLoginEmail !== (registrySnap.exists ? registrySnap.data().loginEmail : '')) {
    authUpdate.email = effectiveLoginEmail;
  }

  try {
    if (Object.keys(authUpdate).length) await auth.updateUser(uid, authUpdate);
    if (patch.active === false) await auth.revokeRefreshTokens(uid).catch(() => {});
  } catch (err) {
    if (err.code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'Another account already uses that email address.');
    throw new HttpsError('internal', err.message || 'The sign-in record could not be updated.');
  }

  await ref.set(patch, { merge: true });
  const registryUpdate = { loginEmail: effectiveLoginEmail };
  if (patch.class) registryUpdate.class = patch.class;
  if (registrySnap.exists) await registryRef.set(registryUpdate, { merge: true });
  else await registryRef.set({ studentId: current.studentId, uid, loginEmail: effectiveLoginEmail, createdAt: now() });

  await writeActivity({
    action: 'student.update',
    actorUid: actor.uid,
    actorName: actor.fullName,
    entityType: 'student',
    entityId: uid,
    summary: `Updated ${current.fullName} (${current.studentId}).`
  });

  return { student: { ...current, ...patch } };
});

/* ------------------------------------------------------------ RESERVATIONS */
/**
 * Reservation writes are student-facing, so they run here rather than in the
 * client: the queue, copy hold and counters must move together, and a student
 * must never be able to write another student's record.
 */
const DAY_MS = 86400000;

async function loadPolicy() {
  const snap = await db.doc('settings/library').get();
  const s = snap.exists ? snap.data() : {};
  return {
    reservationLimit: Number(s.reservationLimit) > 0 ? Number(s.reservationLimit) : 2,
    holdDays: Number(s.reservationHoldDays) > 0 ? Number(s.reservationHoldDays) : 3
  };
}

function activeReservation(r) {
  return r && ['pending', 'ready'].includes(r.status);
}

async function bumpStudentCounter(studentUid, field, delta) {
  const ref = db.doc(`students/${studentUid}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  const current = Number(snap.data()[field] || 0);
  await ref.set({ [field]: Math.max(0, current + delta) }, { merge: true });
}

async function notifyStudent(userUid, title, message, link) {
  await db.collection('notifications').add({
    userUid, type: 'reservation', title, message, link,
    read: false, createdAt: now()
  });
}

exports.createReservation = onCall(async (request) => {
  const data = request.data || {};
  const bookId = String(data.bookId || '').trim();
  if (!bookId) throw new HttpsError('invalid-argument', 'Choose a book to reserve.');

  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to reserve a book.');
  const callerSnap = await db.doc(`students/${request.auth.uid}`).get();
  const isSelf = callerSnap.exists && callerSnap.data().active !== false;
  let studentUid = request.auth.uid;
  if (!isSelf) {
    // Staff may reserve on a student's behalf; students may only reserve for themselves.
    await requireStaff(request, MANAGER_ROLES);
    studentUid = String(data.studentUid || '').trim();
    if (!studentUid) throw new HttpsError('invalid-argument', 'Choose a student.');
  }

  const policy = await loadPolicy();
  const studentSnap = await db.doc(`students/${studentUid}`).get();
  if (!studentSnap.exists) throw new HttpsError('not-found', 'Student record not found.');
  const student = studentSnap.data();
  if (student.active === false) throw new HttpsError('failed-precondition', 'This student account is not active.');

  const bookSnap = await db.doc(`books/${bookId}`).get();
  if (!bookSnap.exists) throw new HttpsError('not-found', 'This title is no longer in the catalogue.');
  const book = bookSnap.data();
  if (book.status === 'archived') throw new HttpsError('failed-precondition', 'This title is no longer available.');

  const [mine, bookReservations, myLoans] = await Promise.all([
    db.collection('reservations').where('studentUid', '==', studentUid).get(),
    db.collection('reservations').where('bookId', '==', bookId).get(),
    db.collection('loans').where('studentUid', '==', studentUid).get()
  ]);
  const myReservations = mine.docs.map((d) => d.data());
  const active = myReservations.filter(activeReservation);
  if (active.some((r) => r.bookId === bookId)) {
    throw new HttpsError('already-exists', 'You already have an active reservation for this title.');
  }
  if (active.length >= policy.reservationLimit) {
    throw new HttpsError('failed-precondition', `You can hold at most ${policy.reservationLimit} reservations at a time.`);
  }
  if (myLoans.docs.some((d) => d.data().bookId === bookId && d.data().status !== 'returned')) {
    throw new HttpsError('failed-precondition', 'You already have this book on loan.');
  }

  const queueBefore = bookReservations.docs.filter((d) => activeReservation(d.data())).length;
  const createdAt = now();
  const ref = db.collection('reservations').doc();
  const reservation = {
    id: ref.id,
    bookId,
    bookTitle: book.title,
    studentUid,
    studentId: student.studentId,
    studentName: student.fullName,
    class: student.class,
    status: 'pending',
    copyId: null,
    createdAt,
    readyAt: null,
    expiresAt: null,
    handledBy: isSelf ? null : request.auth.uid,
    notes: ''
  };
  await ref.set(reservation);

  const position = queueBefore + 1;
  await notifyStudent(studentUid, 'Reservation placed',
    `You reserved “${book.title}”. You are number ${position} in the queue.`,
    '/student/reservations.html');
  await bumpStudentCounter(studentUid, 'activeReservations', 1);
  await writeActivity({
    action: 'reservation.create', actorUid: request.auth.uid,
    actorName: isSelf ? student.fullName : 'Library staff',
    entityType: 'reservation', entityId: ref.id,
    summary: `Reserved “${book.title}” · queue position ${position}`
  });

  // A copy on the shelf is held for the student immediately.
  if (Number(book.availableCopies || 0) > 0) {
    try {
      const available = await db.collection('bookCopies')
        .where('bookId', '==', bookId).where('status', '==', 'available').limit(1).get();
      if (!available.empty) {
        const copyRef = available.docs[0].ref;
        const expiresAt = now() + policy.holdDays * DAY_MS;
        await db.runTransaction(async (tx) => {
          const copySnap = await tx.get(copyRef);
          if (!copySnap.exists || copySnap.data().status !== 'available') return;
          tx.update(copyRef, { status: 'reserved', reservedFor: studentUid, updatedAt: now() });
          tx.set(ref, {
            status: 'ready', copyId: copyRef.id, readyAt: now(), expiresAt,
            handledBy: request.auth.uid
          }, { merge: true });
          tx.set(db.doc(`books/${bookId}`), {
            availableCopies: Math.max(0, Number(book.availableCopies || 0) - 1),
            reservedCopies: Number(book.reservedCopies || 0) + 1,
            updatedAt: now()
          }, { merge: true });
        });
        await notifyStudent(studentUid, 'Your reservation is ready',
          `“${book.title}” is being held for you until ${new Date(expiresAt).toISOString().slice(0, 10)}. Collect it from the library desk.`,
          '/student/reservations.html');
      }
    } catch (err) {
      console.error('[tss] auto-hold failed', err);
    }
  }

  const fresh = await ref.get();
  return { reservation: { id: fresh.id, ...fresh.data() } };
});

exports.cancelReservation = onCall(async (request) => {
  const data = request.data || {};
  const reservationId = String(data.reservationId || '').trim();
  const reason = String(data.reason || '').trim().slice(0, 300);
  if (!reservationId) throw new HttpsError('invalid-argument', 'A reservation ID is required.');
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to continue.');

  const ref = db.doc(`reservations/${reservationId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Reservation not found.');
  const reservation = { id: snap.id, ...snap.data() };
  if (!activeReservation(reservation)) throw new HttpsError('failed-precondition', 'This reservation is no longer active.');

  let staff = null;
  if (reservation.studentUid !== request.auth.uid) {
    staff = await requireStaff(request, MANAGER_ROLES);
  }

  const copyRef = reservation.copyId ? db.doc(`bookCopies/${reservation.copyId}`) : null;
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (!fresh.exists || !activeReservation(fresh.data())) {
      throw new HttpsError('failed-precondition', 'This reservation is no longer active.');
    }
    tx.update(ref, {
      status: 'cancelled', cancelledAt: now(), cancelledBy: request.auth.uid,
      notes: reason || fresh.data().notes || ''
    });
    if (copyRef) {
      const copySnap = await tx.get(copyRef);
      if (copySnap.exists) {
        tx.update(copyRef, { status: 'available', reservedFor: null, updatedAt: now() });
      }
    }
  });

  if (copyRef) {
    const copies = await db.collection('bookCopies').where('bookId', '==', reservation.bookId).get();
    const rows = copies.docs.map((d) => d.data());
    await db.doc(`books/${reservation.bookId}`).set({
      availableCopies: rows.filter((c) => c.status === 'available').length,
      reservedCopies: rows.filter((c) => c.status === 'reserved').length,
      updatedAt: now()
    }, { merge: true });
  }

  await bumpStudentCounter(reservation.studentUid, 'activeReservations', -1);
  await notifyStudent(reservation.studentUid, 'Reservation cancelled',
    `Your reservation for “${reservation.bookTitle}” was cancelled.${reason ? ` ${reason}` : ''}`,
    '/student/reservations.html');
  await writeActivity({
    action: 'reservation.cancel', actorUid: request.auth.uid,
    actorName: staff ? staff.fullName : reservation.studentName,
    entityType: 'reservation', entityId: reservationId,
    summary: `Cancelled reservation for “${reservation.bookTitle}” (${reservation.studentName})${reason ? ` · ${reason}` : ''}`
  });

  // Promote the next person in the queue when a held copy came back.
  if (copyRef) {
    const policy = await loadPolicy();
    const waiting = await db.collection('reservations')
      .where('bookId', '==', reservation.bookId).where('status', '==', 'pending').get();
    const next = waiting.docs
      .sort((a, b) => Number(a.data().createdAt || 0) - Number(b.data().createdAt || 0))[0];
    if (next) {
      const copyId = reservation.copyId;
      const expiresAt = now() + policy.holdDays * DAY_MS;
      await db.runTransaction(async (tx) => {
        // Reads before writes: Firestore requires it in both SDKs.
        const book = await tx.get(db.doc(`books/${reservation.bookId}`));
        tx.update(next.ref, { status: 'ready', copyId, readyAt: now(), expiresAt, handledBy: request.auth.uid });
        tx.update(db.doc(`bookCopies/${copyId}`), { status: 'reserved', reservedFor: next.data().studentUid, updatedAt: now() });
        if (book.exists) {
          tx.set(book.ref, {
            availableCopies: Math.max(0, Number(book.data().availableCopies || 0) - 1),
            reservedCopies: Number(book.data().reservedCopies || 0) + 1,
            updatedAt: now()
          }, { merge: true });
        }
      });
      await notifyStudent(next.data().studentUid, 'Your reservation is ready',
        `“${next.data().bookTitle}” is now being held for you until ${new Date(expiresAt).toISOString().slice(0, 10)}.`,
        '/student/reservations.html');
    }
  }

  return { ok: true };
});

/* --------------------------------------------------------- SIGN-IN SUPPORT */
/**
 * Resolve a student ID to the email address Firebase Authentication knows.
 * Deliberately public: a student must be able to sign in with the ID on their
 * card. The response contains nothing the student cannot already see, and the
 * registry collection itself stays unreadable to clients.
 */
exports.resolveStudentLogin = onCall({ cors: true }, async (request) => {
  const studentId = String((request.data || {}).studentId || '').trim().toUpperCase();
  if (!STUDENT_ID_PATTERN.test(studentId)) {
    throw new HttpsError('invalid-argument', 'Enter the student ID printed on your school ID card.');
  }
  const snap = await db.doc(`studentIds/${studentId}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'No student account matches that ID.');
  const { loginEmail } = snap.data();
  if (!loginEmail) throw new HttpsError('not-found', 'No student account matches that ID.');
  return { loginEmail };
});

/* ============================================================================
 *  GOVERNANCE: PERMISSIONS, ADMINISTRATOR APPOINTMENTS
 * ==========================================================================*/

/**
 * Server-side mirror of the permission catalogue in assets/js/core/permissions.js.
 * Keep the two lists in sync — the functions file is the enforcement point.
 */
const PERMISSION_KEYS = [
  'books.view', 'books.manage', 'books.edit', 'books.delete', 'copies.manage', 'shelves.manage',
  'classification.view', 'circulation.issue', 'circulation.return', 'reservations.view',
  'reservations.manage', 'students.view', 'students.register', 'students.manage',
  'digital.view', 'digital.manage', 'notifications.view', 'notifications.send',
  'reports.view', 'reports.export', 'logs.view', 'approvals.submit', 'approvals.review',
  'staff.manage', 'admin.appoint', 'settings.view', 'settings.manage', 'support.create',
  'support.manage'
];

const ROLE_PERMISSIONS = {
  super_admin: ['*'],
  librarian: [
    'dashboard.view', 'books.view', 'books.manage', 'books.edit', 'copies.manage', 'shelves.manage',
    'classification.view', 'circulation.issue', 'circulation.return', 'reservations.view',
    'reservations.manage', 'students.view', 'students.manage', 'students.register', 'digital.view',
    'digital.manage', 'reports.view', 'reports.export', 'notifications.view', 'notifications.send',
    'approvals.submit', 'approvals.viewOwn', 'support.create', 'support.manage', 'logs.view',
    'settings.view'
  ],
  library_staff: [
    'dashboard.view', 'books.view', 'classification.view', 'circulation.issue', 'circulation.return',
    'reservations.view', 'reservations.manage', 'students.view', 'students.register', 'digital.view',
    'notifications.view', 'approvals.submit', 'approvals.viewOwn', 'support.create'
  ],
  student: ['catalogue.view', 'loans.viewOwn', 'reservations.create', 'digital.view', 'profile.edit', 'support.create']
};

function staffCan(staff, permission) {
  const overrides = staff.permissionOverrides || {};
  if (Object.prototype.hasOwnProperty.call(overrides, permission)) return overrides[permission] === true;
  const granted = ROLE_PERMISSIONS[staff.role] || [];
  return granted.includes('*') || granted.includes(permission);
}

function assertCan(staff, permission, message = 'Your permissions do not allow this action.') {
  if (!staffCan(staff, permission)) throw new HttpsError('permission-denied', message);
}

async function requireReviewer(request) {
  const staff = await requireStaff(request, STAFF_ROLES);
  assertCan(staff, 'approvals.review', 'Only an administrator can review change requests.');
  return staff;
}

/**
 * Grant or revoke individual permissions for one staff account.
 * Overrides are stored on the staff document; the client can only ever read
 * them, never write them.
 */
exports.updateStaffPermissions = onCall(async (request) => {
  const actor = await requireStaff(request, ['super_admin']);
  const uidValue = String((request.data || {}).uid || '').trim();
  const overrides = (request.data || {}).overrides || {};
  if (!uidValue) throw new HttpsError('invalid-argument', 'Choose a staff account.');
  if (uidValue === actor.uid) throw new HttpsError('failed-precondition', 'You cannot change your own permissions. Ask another administrator.');

  const snap = await db.doc(`staff/${uidValue}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'That staff account no longer exists.');
  const target = snap.data();
  if (target.role === 'super_admin') throw new HttpsError('failed-precondition', 'Administrators already hold every permission.');

  const clean = {};
  Object.keys(overrides).forEach((key) => {
    if (!PERMISSION_KEYS.includes(key)) throw new HttpsError('invalid-argument', `Unknown permission: ${key}`);
    clean[key] = overrides[key] === true;
  });

  await db.doc(`staff/${uidValue}`).update({ permissionOverrides: clean, updatedAt: now(), updatedBy: actor.uid });
  await writeActivity({
    action: 'staff.permissions', actorUid: actor.uid, actorName: actor.fullName,
    entityType: 'staff', entityId: uidValue,
    summary: `Updated permissions for ${target.fullName}: ${Object.keys(clean).length} override(s)`
  });
  return { ok: true, overrides: clean };
});

/**
 * Nominate an active staff member for administrator privileges. A second
 * administrator must approve the appointment — nobody can promote themselves.
 */
exports.appointAdministrator = onCall(async (request) => {
  const actor = await requireStaff(request, STAFF_ROLES);
  assertCan(actor, 'admin.appoint', 'Only an administrator can nominate another administrator.');
  const staffUid = String((request.data || {}).staffUid || '').trim();
  const reason = String((request.data || {}).reason || '').trim();
  if (reason.length < 8) throw new HttpsError('invalid-argument', 'Explain why this appointment is needed (at least 8 characters).');
  if (staffUid === actor.uid) throw new HttpsError('failed-precondition', 'You cannot nominate yourself.');

  const targetSnap = await db.doc(`staff/${staffUid}`).get();
  if (!targetSnap.exists) throw new HttpsError('not-found', 'That staff account no longer exists.');
  const target = targetSnap.data();
  if (target.active === false) throw new HttpsError('failed-precondition', 'Reactivate this account before nominating it.');
  if (target.role === 'super_admin') throw new HttpsError('failed-precondition', 'This staff member is already an administrator.');

  const existing = await db.collection('adminAppointments').where('staffUid', '==', staffUid).where('status', '==', 'pending').get();
  if (!existing.empty) throw new HttpsError('already-exists', 'There is already a pending appointment for this staff member.');

  const id = db.collection('adminAppointments').doc().id;
  const appointment = {
    id, staffUid, staffName: target.fullName, staffRole: target.role,
    reason, status: 'pending', requestedByUid: actor.uid, requestedByName: actor.fullName,
    createdAt: now(), reviewedByUid: null, reviewedByName: null, reviewedAt: null, reviewComments: ''
  };
  await db.doc(`adminAppointments/${id}`).set(appointment);

  await writeActivity({
    action: 'admin.appoint.request', actorUid: actor.uid, actorName: actor.fullName,
    entityType: 'adminAppointment', entityId: id,
    summary: `Nominated ${target.fullName} as administrator`
  });

  const reviewers = await db.collection('staff').where('role', '==', 'super_admin').get();
  await Promise.all(reviewers.docs.filter((doc) => doc.id !== actor.uid).map((doc) => db.collection('notifications').add({
    userUid: doc.id, type: 'approval', title: 'Administrator appointment to review',
    message: `${actor.fullName} nominated ${target.fullName} as an administrator.`,
    link: '/admin/staff-management.html?tab=appointments', read: false, createdAt: now()
  })));

  return { applied: false, appointment };
});

/** Approve or reject an appointment. Self-review is refused. */
exports.reviewAdministratorAppointment = onCall(async (request) => {
  const reviewer = await requireStaff(request, ['super_admin']);
  const appointmentId = String((request.data || {}).appointmentId || '').trim();
  const decision = String((request.data || {}).decision || '').trim();
  const comment = String((request.data || {}).comment || '').trim();
  if (!appointmentId) throw new HttpsError('invalid-argument', 'Choose an appointment.');
  if (!['approve', 'reject'].includes(decision)) throw new HttpsError('invalid-argument', 'Decision must be approve or reject.');
  if (decision === 'reject' && comment.length < 4) throw new HttpsError('invalid-argument', 'Explain why the appointment is rejected.');

  const ref = db.doc(`adminAppointments/${appointmentId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'That appointment no longer exists.');
  const appointment = snap.data();
  if (appointment.status !== 'pending') throw new HttpsError('failed-precondition', 'This appointment has already been decided.');
  if (appointment.requestedByUid === reviewer.uid) throw new HttpsError('failed-precondition', 'You cannot review an appointment you nominated. Ask another administrator.');

  await ref.update({
    status: decision === 'approve' ? 'approved' : 'rejected',
    reviewedByUid: reviewer.uid, reviewedByName: reviewer.fullName,
    reviewedAt: now(), reviewComments: comment
  });

  if (decision === 'approve') {
    await db.doc(`staff/${appointment.staffUid}`).update({
      role: 'super_admin', permissionOverrides: {}, promotedAt: now(),
      promotedByUid: reviewer.uid, promotedByName: reviewer.fullName, updatedAt: now()
    });
    await auth.setCustomUserClaims(appointment.staffUid, { role: 'super_admin' }).catch((err) => {
      console.error('[tss] custom claim update failed', err);
    });
  }

  await db.collection('notifications').add({
    userUid: appointment.staffUid, type: 'approval',
    title: decision === 'approve' ? 'You are now an administrator' : 'Administrator appointment not approved',
    message: decision === 'approve'
      ? 'Your appointment was approved. Sign out and back in to see the administrator tools.'
      : `Your appointment was not approved.${comment ? ` ${comment}` : ''}`,
    link: '/staff/dashboard.html', read: false, createdAt: now()
  });

  await writeActivity({
    action: decision === 'approve' ? 'admin.appoint.approve' : 'admin.appoint.reject',
    actorUid: reviewer.uid, actorName: reviewer.fullName,
    entityType: 'adminAppointment', entityId: appointmentId,
    summary: `${decision === 'approve' ? 'Approved' : 'Rejected'} appointment for ${appointment.staffName}`
  });

  return { ok: true, status: decision === 'approve' ? 'approved' : 'rejected' };
});

/* ============================================================================
 *  CHANGE REQUESTS (ADMINISTRATOR APPROVAL CENTRE)
 * ==========================================================================*/

const REQUEST_TYPES = {
  'book.create': 'book', 'book.update': 'book', 'book.copies': 'book', 'book.archive': 'book',
  'book.restore': 'book', 'book.classify': 'book', 'shelf.create': 'shelf', 'shelf.update': 'shelf',
  'shelf.archive': 'shelf', 'digital.create': 'digitalResource', 'digital.update': 'digitalResource',
  'digital.delete': 'digitalResource', 'settings.update': 'settings'
};

const BOOK_FIELDS = [
  'title', 'author', 'isbn', 'bookCode', 'category', 'subject', 'publisher', 'publicationYear',
  'description', 'shelfId', 'coverUrl', 'coverPath', 'featured', 'status', 'academicLevel',
  'readingPurpose', 'language', 'tags', 'keywords'
];

const SHELF_FIELDS = ['name', 'code', 'location', 'description', 'capacity', 'subject', 'active'];

const SETTINGS_FIELDS = [
  'schoolName', 'libraryName', 'librarianName', 'shelfCount', 'libraryNotes',
  'motto', 'address', 'phone', 'email', 'academicYear',
  'maxBooksPerStudent', 'loanDurationDays', 'maxRenewals', 'renewalExtensionDays',
  'reservationLimit', 'reservationHoldDays', 'blockOverdueBorrowers',
  'allowStudentSelfRegistration', 'requireStaffApprovalForStudents', 'notifyOnReservationReady',
  'notifyOverdueDaysBefore', 'digitalAllowDownloadDefault', 'digitalMaxFileSizeMb',
  'weeklyOpeningHours', 'returnPolicy', 'overduePolicy', 'lostDamagedPolicy',
  'approvalRequiredFor', 'approvalNotifyReviewers'
];

function pickFields(source, fields) {
  const out = {};
  fields.forEach((field) => {
    if (source && Object.prototype.hasOwnProperty.call(source, field)) out[field] = source[field];
  });
  return out;
}

/** Materialise an approved proposal. Runs with the reviewer's identity recorded. */
async function applyProposalServer(requestDoc, reviewer) {
  const proposed = requestDoc.proposed || {};
  const targetId = requestDoc.targetId;
  const stamp = { updatedAt: now(), updatedBy: reviewer.uid };

  switch (requestDoc.type) {
    case 'book.create': {
      const bookInput = pickFields(proposed.book || {}, BOOK_FIELDS);
      if (!bookInput.title) throw new HttpsError('invalid-argument', 'The proposed book has no title.');
      const bookRef = db.collection('books').doc();
      const bookCode = String(bookInput.bookCode || `TSS-${bookRef.id.slice(-4).toUpperCase()}`).toUpperCase();
      const copies = Math.max(1, Math.min(200, Number(proposed.copies || 1)));
      await db.runTransaction(async (tx) => {
        tx.set(bookRef, {
          ...bookInput, bookCode, totalCopies: copies, availableCopies: copies, borrowedCopies: 0,
          reservedCopies: 0, damagedCopies: 0, lostCopies: 0, status: 'active',
          createdAt: now(), createdBy: reviewer.uid, createdByName: reviewer.fullName, ...stamp
        });
        for (let i = 1; i <= copies; i += 1) {
          const copyRef = db.collection('bookCopies').doc();
          tx.set(copyRef, {
            bookId: bookRef.id, bookTitle: bookInput.title, bookCode,
            barcode: `${bookCode}-${String(i).padStart(3, '0')}`,
            copyNumber: i, condition: proposed.condition || 'good', status: 'available',
            shelfId: bookInput.shelfId || null, createdAt: now(), createdBy: reviewer.uid
          });
        }
      });
      return { bookId: bookRef.id };
    }
    case 'book.update':
    case 'book.classify': {
      if (!targetId) throw new HttpsError('invalid-argument', 'No book selected.');
      await db.doc(`books/${targetId}`).update({ ...pickFields(proposed.patch || {}, BOOK_FIELDS), ...stamp });
      return { bookId: targetId };
    }
    case 'book.copies': {
      const bookSnap = await db.doc(`books/${targetId}`).get();
      if (!bookSnap.exists) throw new HttpsError('not-found', 'That book no longer exists.');
      const book = bookSnap.data();
      const count = Math.max(1, Math.min(200, Number(proposed.count || 1)));
      let start = Number(book.totalCopies || 0);
      await db.runTransaction(async (tx) => {
        for (let i = 1; i <= count; i += 1) {
          start += 1;
          tx.set(db.collection('bookCopies').doc(), {
            bookId: targetId, bookTitle: book.title, bookCode: book.bookCode,
            barcode: `${book.bookCode}-${String(start).padStart(3, '0')}`,
            copyNumber: start, condition: proposed.condition || 'good', status: 'available',
            shelfId: proposed.shelfId || book.shelfId || null, createdAt: now(), createdBy: reviewer.uid
          });
        }
        tx.update(bookSnap.ref, { totalCopies: start, availableCopies: Number(book.availableCopies || 0) + count, ...stamp });
      });
      return { added: count };
    }
    case 'book.archive':
    case 'book.restore': {
      if (!targetId) throw new HttpsError('invalid-argument', 'No book selected.');
      await db.doc(`books/${targetId}`).update({ status: requestDoc.type === 'book.archive' ? 'archived' : 'active', ...stamp });
      return { bookId: targetId };
    }
    case 'shelf.create': {
      const shelfInput = pickFields(proposed.shelf || {}, SHELF_FIELDS);
      if (!shelfInput.name) throw new HttpsError('invalid-argument', 'The proposed shelf has no name.');
      const ref = db.collection('shelves').doc();
      await ref.set({ ...shelfInput, active: shelfInput.active !== false, createdAt: now(), createdBy: reviewer.uid, ...stamp });
      return { shelfId: ref.id };
    }
    case 'shelf.update': {
      if (!targetId) throw new HttpsError('invalid-argument', 'No shelf selected.');
      await db.doc(`shelves/${targetId}`).update({ ...pickFields(proposed.patch || {}, SHELF_FIELDS), ...stamp });
      return { shelfId: targetId };
    }
    case 'shelf.archive': {
      if (!targetId) throw new HttpsError('invalid-argument', 'No shelf selected.');
      const copies = await db.collection('bookCopies').where('shelfId', '==', targetId).limit(1).get();
      if (!copies.empty) throw new HttpsError('failed-precondition', 'This shelf still holds copies and cannot be archived.');
      await db.doc(`shelves/${targetId}`).update({ active: false, ...stamp });
      return { shelfId: targetId };
    }
    case 'digital.create': {
      const meta = proposed.resource || {};
      if (!meta.storagePath || !meta.title) throw new HttpsError('invalid-argument', 'The digital resource is incomplete.');
      const ref = db.collection('digitalResources').doc(meta.id || undefined);
      await ref.set({
        title: String(meta.title).trim(), description: String(meta.description || ''),
        category: meta.category || 'Study Guide', subject: meta.subject || 'General Knowledge',
        published: meta.published !== false, allowDownload: meta.allowDownload !== false,
        storagePath: meta.storagePath, fileName: meta.fileName || `${ref.id}.pdf`,
        fileSize: Number(meta.fileSize || 0), mime: 'application/pdf',
        uploadedBy: requestDoc.requestedByUid, uploadedByName: requestDoc.requestedByName,
        uploadedAt: now(), views: 0, downloads: 0, ...stamp
      });
      return { resourceId: ref.id };
    }
    case 'digital.update': {
      if (!targetId) throw new HttpsError('invalid-argument', 'No resource selected.');
      const patch = pickFields(proposed.patch || {}, ['title', 'description', 'category', 'subject', 'published', 'allowDownload']);
      await db.doc(`digitalResources/${targetId}`).update({ ...patch, ...stamp });
      return { resourceId: targetId };
    }
    case 'digital.delete': {
      if (!targetId) throw new HttpsError('invalid-argument', 'No resource selected.');
      await db.doc(`digitalResources/${targetId}`).delete();
      return { deleted: targetId };
    }
    case 'settings.update': {
      const patch = pickFields(proposed.patch || {}, SETTINGS_FIELDS);
      await db.doc('settings/library').set({ ...patch, updatedAt: now(), updatedBy: reviewer.uid }, { merge: true });
      return { updated: Object.keys(patch).length };
    }
    default:
      throw new HttpsError('invalid-argument', `No handler for ${requestDoc.type}.`);
  }
}

/** Staff submit; administrators apply immediately (and are still audited). */
/**
 * requestAdministratorAccess — a signed-in staff member asks to be promoted.
 *
 * It never grants the role. The request is an adminAppointments document that
 * only a different administrator can approve through
 * reviewAdministratorAppointment. Ordinary staff cannot approve anything here.
 */
exports.requestAdministratorAccess = onCall(async (request) => {
  const actor = await requireStaff(request, STAFF_ROLES);
  if (actor.role === 'super_admin') throw new HttpsError('failed-precondition', 'You are already an administrator.');
  if (actor.active === false || actor.suspended === true) {
    throw new HttpsError('permission-denied', 'This account is not active. Contact the librarian.');
  }
  const data = request.data || {};
  const reason = String(data.reason || '').trim();
  const phone = String(data.phone || '').trim() || actor.phone || '';
  if (reason.length < 8) throw new HttpsError('invalid-argument', 'Explain why you need administrator access (at least 8 characters).');
  if (phone && !/^[+0-9 ()-]{7,20}$/.test(phone)) throw new HttpsError('invalid-argument', 'Enter a valid phone number, or leave it blank.');

  const pending = await db.collection('adminAppointments')
    .where('staffUid', '==', actor.uid)
    .where('status', '==', 'pending')
    .get();
  if (!pending.empty) throw new HttpsError('already-exists', 'You already have a pending administrator request.');

  const id = db.collection('adminAppointments').doc().id;
  const appointment = {
    id, staffUid: actor.uid, staffName: actor.fullName || '', staffEmail: actor.email || '',
    staffPhone: phone, staffRole: actor.role,
    requestedByUid: actor.uid, requestedByName: actor.fullName || '', selfRequested: true,
    reason, status: 'pending', reviewedByUid: null, reviewedByName: null,
    reviewedAt: null, reviewComments: '', createdAt: now()
  };
  await db.doc(`adminAppointments/${id}`).set(appointment);

  await writeActivity({
    action: 'admin.request', actorUid: actor.uid, actorName: actor.fullName || '',
    entityType: 'adminAppointment', entityId: id,
    summary: `Requested administrator access: ${reason}`
  });

  const admins = await db.collection('staff').where('role', '==', 'super_admin').get();
  await Promise.all(admins.docs.filter((doc) => doc.id !== actor.uid).map((doc) => db.collection('notifications').add({
    userUid: doc.id, type: 'approval', title: 'Administrator access requested',
    message: `${actor.fullName || 'A staff member'} requested administrator access.`,
    link: '/admin/admin-appointments.html', read: false, createdAt: now()
  })));

  return { appointment };
});

exports.submitChangeRequest = onCall(async (request) => {
  const staff = await requireStaff(request, STAFF_ROLES);
  const data = request.data || {};
  const type = String(data.type || '');
  if (!REQUEST_TYPES[type]) throw new HttpsError('invalid-argument', 'Unknown change type.');
  const reason = String(data.reason || '').trim();
  if (reason.length < 8) throw new HttpsError('invalid-argument', 'Give a short reason for the change (at least 8 characters).');

  const targetLabel = String(data.targetLabel || 'Untitled').slice(0, 160);
  const base = {
    type, entityType: REQUEST_TYPES[type], targetId: data.targetId || null, targetLabel,
    before: data.before || null, proposed: data.proposed || {},
    reason, requestedByUid: staff.uid, requestedByName: staff.fullName,
    requestedByRole: staff.role, createdAt: now()
  };

  if (staff.role === 'super_admin') {
    const result = await applyProposalServer({ ...base, type }, staff);
    await writeActivity({
      action: 'change.direct', actorUid: staff.uid, actorName: staff.fullName,
      entityType: REQUEST_TYPES[type], entityId: base.targetId,
      summary: `Applied directly (administrator): ${targetLabel}`
    });
    return { applied: true, result };
  }

  assertCan(staff, 'approvals.submit');
  const ref = db.collection('changeRequests').doc();
  const doc = {
    id: ref.id, ...base, summary: `${targetLabel} · ${type}`, status: 'pending',
    reviewedByUid: null, reviewedByName: null, reviewedAt: null,
    reviewComments: '', infoMessage: '', appliedAt: null
  };
  await ref.set(doc);

  const reviewers = await db.collection('staff').where('role', '==', 'super_admin').get();
  await Promise.all(reviewers.docs.filter((item) => item.id !== staff.uid).map((item) => db.collection('notifications').add({
    userUid: item.id, type: 'approval', title: 'Change request awaiting review',
    message: `${staff.fullName} submitted “${targetLabel}” for approval.`,
    link: '/staff/my-requests.html', read: false, createdAt: now()
  })));

  await writeActivity({
    action: 'request.create', actorUid: staff.uid, actorName: staff.fullName,
    entityType: 'changeRequest', entityId: ref.id,
    summary: `Submitted ${type} for “${targetLabel}”`
  });

  return { applied: false, request: doc };
});

/** Approve, reject, ask for more information, or cancel. */
exports.reviewChangeRequest = onCall(async (request) => {
  const data = request.data || {};
  const requestId = String(data.requestId || '').trim();
  const action = String(data.action || '');
  const comment = String(data.comment || '').trim();
  if (!requestId) throw new HttpsError('invalid-argument', 'Choose a change request.');

  const ref = db.doc(`changeRequests/${requestId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'That request no longer exists.');
  const requestDoc = snap.data();

  if (action === 'cancel') {
    const staff = await requireStaff(request, STAFF_ROLES);
    if (requestDoc.requestedByUid !== staff.uid && staff.role !== 'super_admin') {
      throw new HttpsError('permission-denied', 'You can only withdraw your own requests.');
    }
    if (!['pending', 'info_requested'].includes(requestDoc.status)) {
      throw new HttpsError('failed-precondition', 'This request has already been decided.');
    }
    await ref.update({ status: 'cancelled', cancelledAt: now(), cancelledByUid: staff.uid });
    await writeActivity({
      action: 'request.cancel', actorUid: staff.uid, actorName: staff.fullName,
      entityType: 'changeRequest', entityId: requestId,
      summary: `Withdrew request “${requestDoc.targetLabel}”`
    });
    return { ok: true, status: 'cancelled' };
  }

  const reviewer = await requireReviewer(request);
  if (requestDoc.requestedByUid === reviewer.uid) {
    throw new HttpsError('failed-precondition', 'You cannot review your own request. Ask another administrator.');
  }
  if (!['pending', 'info_requested'].includes(requestDoc.status)) {
    throw new HttpsError('failed-precondition', 'This request has already been decided.');
  }
  if (!['approve', 'reject', 'info'].includes(action)) {
    throw new HttpsError('invalid-argument', 'Unknown review action.');
  }
  if (action === 'info' && comment.length < 4) throw new HttpsError('invalid-argument', 'Write the information you need.');
  if (action === 'reject' && comment.length < 4) throw new HttpsError('invalid-argument', 'Give a reason for rejecting the request.');

  if (action === 'info') {
    await ref.update({
      status: 'info_requested', infoMessage: comment,
      reviewedByUid: reviewer.uid, reviewedByName: reviewer.fullName, reviewedAt: now()
    });
    await db.collection('notifications').add({
      userUid: requestDoc.requestedByUid, type: 'approval', title: 'More information needed',
      message: `${reviewer.fullName} asked for more information about “${requestDoc.targetLabel}”. ${comment}`,
      link: '/staff/my-requests.html', read: false, createdAt: now()
    });
    await writeActivity({
      action: 'request.info', actorUid: reviewer.uid, actorName: reviewer.fullName,
      entityType: 'changeRequest', entityId: requestId,
      summary: `Asked for more information on “${requestDoc.targetLabel}”`
    });
    return { ok: true, status: 'info_requested' };
  }

  if (action === 'reject') {
    await ref.update({
      status: 'rejected', reviewComments: comment,
      reviewedByUid: reviewer.uid, reviewedByName: reviewer.fullName, reviewedAt: now()
    });
    await db.collection('notifications').add({
      userUid: requestDoc.requestedByUid, type: 'approval', title: 'Change request rejected',
      message: `“${requestDoc.targetLabel}” was rejected. ${comment}`,
      link: '/staff/my-requests.html', read: false, createdAt: now()
    });
    await writeActivity({
      action: 'request.reject', actorUid: reviewer.uid, actorName: reviewer.fullName,
      entityType: 'changeRequest', entityId: requestId,
      summary: `Rejected “${requestDoc.targetLabel}”: ${comment}`
    });
    return { ok: true, status: 'rejected' };
  }

  // Approve: apply first, then record. If applying fails the request is
  // rejected with the error so the reviewer is never told a change landed when
  // it did not.
  let result;
  try {
    result = await applyProposalServer(requestDoc, reviewer);
  } catch (err) {
    const message = err && err.message ? err.message : 'The change could not be applied.';
    await ref.update({
      status: 'rejected', reviewComments: `Approval failed: ${message}`, applyError: message,
      reviewedByUid: reviewer.uid, reviewedByName: reviewer.fullName, reviewedAt: now()
    });
    throw new HttpsError('failed-precondition', `The change could not be applied: ${message}`);
  }

  await ref.update({
    status: 'approved', reviewComments: comment, appliedAt: now(), applyResult: result || null,
    reviewedByUid: reviewer.uid, reviewedByName: reviewer.fullName, reviewedAt: now()
  });
  await db.collection('notifications').add({
    userUid: requestDoc.requestedByUid, type: 'approval', title: 'Change request approved',
    message: `“${requestDoc.targetLabel}” was approved and applied.${comment ? ` ${comment}` : ''}`,
    link: '/staff/dashboard.html', read: false, createdAt: now()
  });
  await writeActivity({
    action: 'request.approve', actorUid: reviewer.uid, actorName: reviewer.fullName,
    entityType: 'changeRequest', entityId: requestId,
    summary: `Approved and applied “${requestDoc.targetLabel}”`
  });

  return { ok: true, status: 'approved', result };
});

/* ============================================================================
 *  SUPPORT TICKETS
 * ==========================================================================*/

const CONTACT_TOPICS = [
  'General enquiry', 'Library membership', 'Borrowing or returns', 'Reservations',
  'Digital library', 'Report a website problem', 'Other'
];

const TICKET_CATEGORIES = [
  'Login problems',
  'Book management problems',
  'Database problems',
  'Borrowing and return problems',
  'Reservation problems',
  'QR / barcode scanning problems',
  'Digital library problems',
  'Notification problems',
  'Account and permissions problems',
  'Website errors',
  'Other'
];
const TICKET_STATUSES = ['pending', 'review', 'progress', 'resolved', 'rejected'];

async function nextTicketNumber() {
  return db.runTransaction(async (tx) => {
    const counterRef = db.doc('settings/supportCounter');
    const snap = await tx.get(counterRef);
    const year = new Date().getFullYear();
    const state = snap.exists ? snap.data() : { year, value: 0 };
    const value = state.year === year ? Number(state.value || 0) + 1 : 1;
    tx.set(counterRef, { year, value, updatedAt: now() }, { merge: true });
    return `TSS-SUP-${year}-${String(value).padStart(4, '0')}`;
  });
}

function ticketRequesterRole(staff) {
  if (!staff) return 'Student';
  return staff.role === 'super_admin' ? 'Super Admin' : staff.role === 'librarian' ? 'Librarian' : 'Library Staff';
}

/** Create a support ticket. Students and staff both use this callable. */
exports.createSupportTicket = onCall(async (request) => {
  if (!request.auth || !request.auth.uid) throw new HttpsError('unauthenticated', 'Sign in to report a problem.');
  const uid = request.auth.uid;
  const data = request.data || {};
  const category = String(data.category || '').trim();
  const title = String(data.title || '').trim();
  const description = String(data.description || '').trim();
  if (!TICKET_CATEGORIES.includes(category)) throw new HttpsError('invalid-argument', 'Choose a problem category.');
  if (title.length < 5) throw new HttpsError('invalid-argument', 'Give the problem a short title (at least 5 characters).');
  if (description.length < 20) throw new HttpsError('invalid-argument', 'Describe the problem in at least 20 characters.');

  const staffSnap = await db.doc(`staff/${uid}`).get();
  const studentSnap = staffSnap.exists ? null : await db.doc(`students/${uid}`).get();
  if (!staffSnap.exists && !studentSnap?.exists) throw new HttpsError('permission-denied', 'No library account matches this sign-in.');

  const reporter = staffSnap.exists
    ? { name: staffSnap.data().fullName, role: ticketRequesterRole(staffSnap.data()), identifier: staffSnap.data().staffId || '' }
    : {
        name: studentSnap.data().fullName,
        role: 'Student',
        identifier: studentSnap.data().studentId || ''
      };
  const email = data.email ? String(data.email).trim() : (staffSnap.exists ? staffSnap.data().email : studentSnap.data().email) || '';
  const phone = String(data.phone || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  if (phone && !/^[+0-9 ()-]{7,20}$/.test(phone)) throw new HttpsError('invalid-argument', 'Enter a valid phone number.');

  const attachmentUrl = String(data.attachmentUrl || '');
  if (attachmentUrl && attachmentUrl.length > 2_000_000) throw new HttpsError('invalid-argument', 'The attachment is too large.');

  const ticketNumber = await nextTicketNumber();
  const ref = db.collection('supportTickets').doc();
  const ticket = {
    id: ref.id, ticketNumber, category, title, description,
    reporterUid: uid, reporterName: reporter.name, reporterRole: reporter.role,
    reporterIdentifier: reporter.identifier, email, phone,
    attachmentUrl: attachmentUrl || null, attachmentName: String(data.attachmentName || '').trim() || null,
    status: 'pending', assignedToUid: null, assignedToName: '',
    responses: [], createdAt: now(), updatedAt: now(), resolvedAt: null
  };
  await ref.set(ticket);

  await writeActivity({
    action: 'support.create', actorUid: uid, actorName: reporter.name,
    entityType: 'supportTicket', entityId: ref.id,
    summary: `Reported ${category}: ${title}`
  });

  const admins = await db.collection('staff').where('role', '==', 'super_admin').get();
  const librarians = await db.collection('staff').where('role', '==', 'librarian').get();
  const recipients = new Set(admins.docs.map((doc) => doc.id));
  librarians.docs.forEach((doc) => recipients.add(doc.id));
  await Promise.all(Array.from(recipients).map((id) => db.collection('notifications').add({
    userUid: id, type: 'support', title: `New support ticket ${ticketNumber}`,
    message: `${reporter.name} · ${category} · ${title}`,
    link: '/staff/support.html', read: false, createdAt: now()
  })));

  return ticket;
});

/** Reply, reassign, or change status. The reporter can only reply. */
exports.updateSupportTicket = onCall(async (request) => {
  if (!request.auth || !request.auth.uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  const uid = request.auth.uid;
  const data = request.data || {};
  const ticketId = String(data.ticketId || '').trim();
  if (!ticketId) throw new HttpsError('invalid-argument', 'Choose a ticket.');
  const ref = db.doc(`supportTickets/${ticketId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'That ticket no longer exists.');
  const ticket = snap.data();

  const staffSnap = await db.doc(`staff/${uid}`).get();
  const staff = staffSnap.exists ? { uid, ...staffSnap.data() } : null;
  const isReporter = ticket.reporterUid === uid;
  const canManage = staff ? staffCan(staff, 'support.manage') : false;
  if (!isReporter && !canManage) throw new HttpsError('permission-denied', 'You do not have access to this ticket.');

  const message = String(data.message || data.note || '').trim();
  const status = data.status ? String(data.status) : '';
  const assignedToUid = data.assignedToUid !== undefined ? data.assignedToUid : null;
  const wantsAdminChange = Boolean(status) || assignedToUid !== null;
  if (wantsAdminChange && !canManage) throw new HttpsError('permission-denied', 'Only the support team can change a ticket.');
  if (!message && !wantsAdminChange) throw new HttpsError('invalid-argument', 'Nothing to update.');
  if (message && message.length < 2) throw new HttpsError('invalid-argument', 'Write a message first.');
  if (status && !TICKET_STATUSES.includes(status)) throw new HttpsError('invalid-argument', 'Unknown ticket status.');

  const authorName = staff ? staff.fullName : ticket.reporterName;
  const responses = Array.isArray(ticket.responses) ? ticket.responses.slice() : [];
  if (message) {
    responses.push({
      id: `rep_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      authorUid: uid, authorName, authorRole: staff ? staff.role : 'student',
      message, internal: false, createdAt: now()
    });
  }

  const patch = { responses, updatedAt: now() };
  if (status && status !== ticket.status) {
    patch.status = status;
    patch.resolvedAt = status === 'resolved' ? now() : null;
  }
  if (assignedToUid !== null) {
    if (assignedToUid) {
      const assignee = await db.doc(`staff/${assignedToUid}`).get();
      if (!assignee.exists) throw new HttpsError('not-found', 'That staff member no longer exists.');
      patch.assignedToUid = assignedToUid;
      patch.assignedToName = assignee.data().fullName;
    } else {
      patch.assignedToUid = null;
      patch.assignedToName = '';
    }
  }
  await ref.update(patch);

  const recipient = staff ? ticket.reporterUid : (ticket.assignedToUid || null);
  if (recipient && message) {
    await db.collection('notifications').add({
      userUid: recipient, type: 'support', title: `Update on ticket ${ticket.ticketNumber}`,
      message: message.slice(0, 240), link: staff ? '/student/support.html' : '/staff/support.html',
      read: false, createdAt: now()
    });
  }
  if (status && status !== ticket.status) {
    await db.collection('notifications').add({
      userUid: ticket.reporterUid, type: 'support', title: `Ticket ${ticket.ticketNumber} is now ${status}`,
      message: message || `Your ticket status changed to ${status}.`,
      link: '/student/support.html', read: false, createdAt: now()
    });
  }

  await writeActivity({
    action: 'support.update', actorUid: uid, actorName: authorName,
    entityType: 'supportTicket', entityId: ticketId,
    summary: `Updated ticket ${ticket.ticketNumber}${status ? ` · ${status}` : ''}`
  });

  const updated = await ref.get();
  return { id: updated.id, ...updated.data() };
});

/* ============================================================================
 *  PUBLIC WEBSITE MESSAGES
 * ==========================================================================*/

/**
 * sendContactMessage — public callable, no sign-in required.
 *
 * The public contact form must work for people without a library account, so
 * this callable is deliberately unauthenticated. It writes only a validated
 * contactMessages document (never anything else), rate-limits by email address
 * and records the source. Clients cannot write contactMessages directly.
 */
exports.sendContactMessage = onCall({ cors: true }, async (request) => {
  const data = request.data || {};
  const name = String(data.name || '').trim();
  const email = String(data.email || '').trim();
  const phone = String(data.phone || '').trim();
  const topic = String(data.topic || '').trim();
  const message = String(data.message || '').trim();

  if (name.length < 2 || name.length > 120) throw new HttpsError('invalid-argument', 'Enter your name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  if (phone && !/^[+0-9 ()-]{7,20}$/.test(phone)) throw new HttpsError('invalid-argument', 'Enter a valid phone number.');
  if (message.length < 20) throw new HttpsError('invalid-argument', 'Write at least 20 characters so the library can help.');
  if (message.length > 4000) throw new HttpsError('invalid-argument', 'Keep the message under 4,000 characters.');
  if (!CONTACT_TOPICS.includes(topic)) throw new HttpsError('invalid-argument', 'Choose a topic.');

  // Simple abuse guard: three messages per address per hour.
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recent = await db.collection('contactMessages')
    .where('email', '==', email)
    .where('createdAt', '>', hourAgo)
    .get();
  if (recent.size >= 3) {
    throw new HttpsError('resource-exhausted', 'You have sent several messages in the last hour. Please wait before sending another.');
  }

  const ref = db.collection('contactMessages').doc();
  const record = {
    id: ref.id, name, email, phone: phone || '', topic, message,
    status: 'new', createdAt: now(), source: 'contact-form'
  };
  await ref.set(record);

  const recipients = new Set();
  for (const role of ['super_admin', 'librarian']) {
    const snap = await db.collection('staff').where('role', '==', role).get();
    snap.docs.forEach((doc) => recipients.add(doc.id));
  }
  await Promise.all(Array.from(recipients).map((uid) => db.collection('notifications').add({
    userUid: uid, type: 'support',
    title: 'New website message',
    message: `${name} · ${topic}`,
    link: '/admin/support-tickets.html', read: false, createdAt: now()
  })));

  return { id: ref.id, status: 'new' };
});

/* ============================================================================
 *  FIRST ADMINISTRATOR SETUP
 * ==========================================================================*/

/**
 * The very first administrator is created by the person who installs the
 * system, not by a seeded account. There are no administrator credentials in
 * this repository: the owner chooses the name, email and password on
 * /admin/setup.html.
 *
 * Server-side guarantees:
 *   • works only while `system/initialSetup` does not exist and no
 *     super_admin exists in `staff`;
 *   • the lock document is created before the Auth account, so two people
 *     cannot both become the first administrator;
 *   • optionally requires ADMIN_SETUP_CODE (a Firebase secret) as a second
 *     factor controlled by the school/installer;
 *   • the password is sent to Firebase Authentication only — never stored in
 *     Firestore or written to logs.
 */
const SETUP_LOCK = 'system/initialSetup';

async function administratorSetupState() {
  const [lock, admins] = await Promise.all([
    db.doc(SETUP_LOCK).get(),
    db.collection('staff').where('role', '==', 'super_admin').limit(1).get()
  ]);
  return {
    needsSetup: !lock.exists && admins.empty,
    configuredAt: lock.exists ? lock.data().configuredAt || null : null
  };
}

/** Public, read-only: does this deployment still need its first administrator? */
exports.administratorSetupStatus = onCall({ cors: true }, async () => administratorSetupState());

exports.initialiseAdministrator = onCall({ cors: true }, async (request) => {
  const state = await administratorSetupState();
  if (!state.needsSetup) {
    throw new HttpsError('failed-precondition', 'This library already has an administrator. Sign in at /admin/login.html instead.');
  }

  const data = request.data || {};
  const fullName = String(data.fullName || '').trim();
  const email = String(data.email || '').trim().toLowerCase();
  const phone = String(data.phone || '').trim();
  const password = String(data.password || '');
  const setupCode = String(data.setupCode || '').trim();

  if (fullName.length < 3 || fullName.length > 120) throw new HttpsError('invalid-argument', 'Enter the administrator’s full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  if (phone && !/^[+0-9 ()-]{7,20}$/.test(phone)) throw new HttpsError('invalid-argument', 'Enter a valid phone number, or leave it blank.');
  if (password.length < 8) throw new HttpsError('invalid-argument', 'Choose a password with at least 8 characters.');
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) throw new HttpsError('invalid-argument', 'Use at least one letter and one number in the password.');

  const requiredCode = process.env.ADMIN_SETUP_CODE || '';
  if (requiredCode && setupCode !== requiredCode) {
    throw new HttpsError('permission-denied', 'The setup security code is not correct. Ask the school IT coordinator for the code.');
  }

  const createdAt = now();
  const lockRef = db.doc(SETUP_LOCK);
  try {
    await lockRef.create({ configuredBy: email, stage: 'creating', createdAt });
  } catch {
    throw new HttpsError('failed-precondition', 'Setup was already started by someone else. Refresh the page.');
  }

  let authUser = null;
  try {
    authUser = await auth.createUser({ email, password, displayName: fullName, emailVerified: false });
    const uid = authUser.uid;
    const staffDoc = {
      id: uid, uid, staffId: 'TSS-ADM-001', fullName, email, phone,
      role: 'super_admin', active: true, permissionOverrides: {},
      createdAt, updatedAt: createdAt, lastLoginAt: null, createdBy: null
    };
    await db.doc(`staff/${uid}`).set(staffDoc);
    await lockRef.set({ configuredBy: email, uid, stage: 'complete', createdAt, completedAt: now() });
    await writeActivity({
      action: 'settings.setup', actorUid: uid, actorName: fullName,
      entityType: 'staff', entityId: uid,
      summary: 'Created the first administrator account'
    }).catch(() => {});
    return { uid, email };
  } catch (err) {
    // Roll back so the installer can try again (for example after fixing the
    // email address or a network failure).
    if (authUser) await auth.deleteUser(authUser.uid).catch(() => {});
    await lockRef.delete().catch(() => {});
    if (err instanceof HttpsError) throw err;
    const code = err?.code || '';
    if (code.includes('email-already-exists')) {
      throw new HttpsError('already-exists', 'A Firebase sign-in already uses that email address. Use another address.');
    }
    throw new HttpsError('internal', 'The administrator account could not be created. Try again or check the Functions logs.');
  }
});
