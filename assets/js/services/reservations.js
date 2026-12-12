/**
 * Reservations and the waiting queue.
 *
 * Note: fulfilment does not create a loan here. The desk scans the held copy and
 * issues it through `issueLoan`, which closes the student's ready reservation in
 * the same workflow. Keeping one path for issuing avoids duplicated rules.
 */
import { repo, isDemoMode } from '../core/db.js';
import { callFunction } from './functions.js';
import { getSettings, policyFromSettings } from './settings.js';
import { notify } from './notifications.js';
import { logActivity } from './activity.js';
import {
  canReserve, isActive, queueFor, queuePosition, reservationSummary,
  nextInQueue, expiredReservations
} from '../domain/reservations.js';
import { computeLoanStatus } from '../domain/circulation.js';
import { formatDate, now, num, sortBy, uid } from '../core/util.js';

export async function listReservations() {
  return sortBy(await repo.list('reservations', {}), 'createdAt', 'desc');
}

export async function getReservation(id) {
  return repo.get('reservations', id);
}

export async function reservationsForStudent(studentUid) {
  const rows = await repo.list('reservations', { where: [['studentUid', '==', studentUid]] });
  return sortBy(rows, 'createdAt', 'desc');
}

export async function reservationsForBook(bookId) {
  const rows = await repo.list('reservations', { where: [['bookId', '==', bookId]] });
  return queueFor(bookId, rows);
}

export { reservationSummary, queuePosition, queueFor };

/**
 * Eligibility for the "Reserve" button, without writing anything.
 * @returns {Promise<{ok: boolean, reason: string, code: string, queueLength: number}>}
 */
export async function checkEligibility({ bookId, studentUid }) {
  const [book, student, allReservations, studentLoans] = await Promise.all([
    repo.get('books', bookId),
    repo.get('students', studentUid),
    repo.list('reservations', { where: [['bookId', '==', bookId]] }),
    repo.list('loans', { where: [['studentUid', '==', studentUid]] })
  ]);
  const settings = await getSettings();
  const policy = policyFromSettings(settings);
  const studentReservations = await repo.list('reservations', { where: [['studentUid', '==', studentUid]] });
  const activeReservations = studentReservations.filter(isActive).length;
  const alreadyReserved = studentReservations.some((r) => r.bookId === bookId && isActive(r));
  const hasActiveLoan = studentLoans.some((l) => l.bookId === bookId && computeLoanStatus(l) !== 'returned');
  const result = canReserve({
    book, policy, activeReservations, alreadyReserved, hasActiveLoan,
    studentActive: student ? student.active !== false : false
  });
  const queue = queueFor(bookId, allReservations);
  return { ...result, queueLength: queue.length, policy };
}

/**
 * Place a reservation. When a copy is free the hold is confirmed immediately.
 * @param {{bookId: string, studentUid: string, actor?: object}} input
 */
export async function createReservation({ bookId, studentUid, actor = null }) {
  // Students cannot write reservations, copies or book counters directly:
  // in Firebase mode their requests run through a Cloud Function that repeats
  // every eligibility check server-side. Staff keep the client-side path.
  if (!isDemoMode && (!actor || actor.role === 'student')) {
    const result = await callFunction('createReservation', { bookId });
    return result.reservation;
  }
  const eligibility = await checkEligibility({ bookId, studentUid });
  if (!eligibility.ok) {
    const error = new Error(eligibility.reason);
    error.code = eligibility.code;
    throw error;
  }
  const [book, student, all] = await Promise.all([
    repo.get('books', bookId),
    repo.get('students', studentUid),
    repo.list('reservations', { where: [['bookId', '==', bookId]] })
  ]);
  const createdAt = now();
  const id = uid('res_');
  const doc = {
    id,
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
    handledBy: null,
    notes: ''
  };
  await repo.transaction(async (tx) => {
    const freshBook = await tx.get('books', bookId);
    if (!freshBook || freshBook.status === 'archived') throw new Error('This title is no longer available.');
    const existing = await tx.list('reservations', { where: [['studentUid', '==', studentUid]] });
    if (existing.some((r) => r.bookId === bookId && ['pending', 'ready'].includes(r.status))) {
      throw new Error('You already have an active reservation for this title.');
    }
    await tx.create('reservations', doc, id);
  });

  const position = all.filter(isActive).length + 1;
  await notify({
    userUid: studentUid,
    type: 'reservation',
    title: 'Reservation placed',
    message: `You reserved “${book.title}”. You are number ${position} in the queue.`,
    link: '/student/reservations.html'
  });
  await logActivity({
    actor: actor || { uid: studentUid, name: student.fullName, role: 'student' },
    action: 'reservation.create', entityType: 'reservation', entityId: id,
    details: `Reserved “${book.title}” · queue position ${position}`
  });
  await bumpCounter(studentUid, 1);

  // If a copy is on the shelf, hold it straight away.
  if (num(book.availableCopies) > 0 && position === 1) {
    try {
      await markReady(id, actor || { uid: studentUid, name: 'Self-service', role: 'student' });
    } catch (err) {
      console.warn('[tss] auto-hold failed', err);
    }
  }
  return repo.get('reservations', id);
}

/** Student or staff cancellation. */
export async function cancelReservation(id, actor, reason = '') {
  if (!isDemoMode && (!actor || actor.role === 'student')) {
    await callFunction('cancelReservation', { reservationId: id, reason });
    return;
  }
  const reservation = await repo.get('reservations', id);
  if (!reservation) throw new Error('Reservation not found.');
  if (!isActive(reservation)) throw new Error('This reservation is no longer active.');
  const copy = reservation.copyId ? await repo.get('bookCopies', reservation.copyId) : null;
  await repo.transaction(async (tx) => {
    const fresh = await tx.get('reservations', id);
    if (!fresh || !['pending', 'ready'].includes(fresh.status)) throw new Error('This reservation is no longer active.');
    await tx.update('reservations', id, {
      status: 'cancelled',
      cancelledAt: now(),
      cancelledBy: actor?.uid || null,
      notes: reason || fresh.notes || ''
    });
    if (fresh.copyId) {
      const freshCopy = await tx.get('bookCopies', fresh.copyId);
      if (freshCopy) {
        await tx.update('bookCopies', fresh.copyId, { status: 'available', reservedFor: null, updatedAt: now() });
        const copies = await tx.list('bookCopies', { where: [['bookId', '==', fresh.bookId]] });
        await tx.update('books', fresh.bookId, {
          availableCopies: copies.filter((c) => c.status === 'available').length,
          reservedCopies: copies.filter((c) => c.status === 'reserved').length,
          updatedAt: now()
        });
      }
    }
  });
  await bumpCounter(reservation.studentUid, -1);
  await notify({
    userUid: reservation.studentUid,
    type: 'reservation',
    title: 'Reservation cancelled',
    message: `Your reservation for “${reservation.bookTitle}” was cancelled.${reason ? ` ${reason}` : ''}`,
    link: '/student/reservations.html'
  });
  await logActivity({
    actor, action: 'reservation.cancel', entityType: 'reservation', entityId: id,
    details: `Cancelled reservation for “${reservation.bookTitle}” (${reservation.studentName})${reason ? ` · ${reason}` : ''}`
  });
  if (copy) await promoteNext(reservation.bookId, actor);
}

async function bumpCounter(studentUid, delta) {
  try {
    const student = await repo.get('students', studentUid);
    if (!student) return;
    await repo.update('students', studentUid, { activeReservations: Math.max(0, num(student.activeReservations) + delta) });
  } catch {
    /* counter is a convenience only */
  }
}

/**
 * Mark a reservation ready and hold a physical copy for the student.
 * @param {string} id
 * @param {object} actor staff member (or the student for an auto-hold)
 */
export async function markReady(id, actor) {
  const settings = await getSettings();
  const policy = policyFromSettings(settings);
  const reservation = await repo.get('reservations', id);
  if (!reservation) throw new Error('Reservation not found.');
  if (reservation.status !== 'pending') throw new Error('Only pending reservations can be marked ready.');
  const copies = await repo.list('bookCopies', { where: [['bookId', '==', reservation.bookId]] });
  const available = copies.find((c) => c.status === 'available');
  if (!available) throw new Error('No copy is available to hold. Wait for a return first.');
  const expiresAt = now() + policy.reservationHoldDays * 86400000;

  await repo.transaction(async (tx) => {
    const fresh = await tx.get('reservations', id);
    if (!fresh || fresh.status !== 'pending') throw new Error('This reservation has already been processed.');
    const freshCopy = await tx.get('bookCopies', available.id);
    if (!freshCopy || freshCopy.status !== 'available') throw new Error('That copy is no longer available.');
    const freshCopies = await tx.list('bookCopies', { where: [['bookId', '==', reservation.bookId]] });
    await tx.update('reservations', id, {
      status: 'ready', readyAt: now(), expiresAt, copyId: available.id, handledBy: actor?.uid || null
    });
    await tx.update('bookCopies', available.id, {
      status: 'reserved', reservedFor: id, updatedAt: now()
    });
    await tx.update('books', reservation.bookId, {
      availableCopies: freshCopies.filter((c) => c.id !== available.id && c.status === 'available').length,
      reservedCopies: freshCopies.filter((c) => c.id === available.id || c.status === 'reserved').length,
      updatedAt: now()
    });
  });

  await notify({
    userUid: reservation.studentUid,
    type: 'ready',
    title: 'Book ready for collection',
    message: `“${reservation.bookTitle}” is waiting for you at the circulation desk until ${formatDate(expiresAt)}.`,
    link: '/student/reservations.html'
  });
  await logActivity({
    actor, action: 'reservation.ready', entityType: 'reservation', entityId: id,
    details: `Held copy ${available.barcode} of “${reservation.bookTitle}” for ${reservation.studentName} until ${formatDate(expiresAt)}`
  });
  return repo.get('reservations', id);
}

/** Release a hold without cancelling the whole request (keeps queue position). */
export async function releaseHold(id, actor) {
  const reservation = await repo.get('reservations', id);
  if (!reservation || reservation.status !== 'ready') throw new Error('This reservation is not on hold.');
  await repo.update('reservations', id, { status: 'pending', copyId: null, expiresAt: null, handledBy: actor?.uid || null });
  if (reservation.copyId) {
    await repo.update('bookCopies', reservation.copyId, { status: 'available', reservedFor: null, updatedAt: now() });
    await repo.update('books', reservation.bookId, { updatedAt: now() });
    const copies = await repo.list('bookCopies', { where: [['bookId', '==', reservation.bookId]] });
    await repo.update('books', reservation.bookId, {
      availableCopies: copies.filter((c) => c.status === 'available').length,
      reservedCopies: copies.filter((c) => c.status === 'reserved').length
    });
  }
  await logActivity({ actor, action: 'reservation.update', entityType: 'reservation', entityId: id, details: `Released hold for ${reservation.studentName}` });
}

/** Promote the next pending reservation for a title to a hold, if a copy is free. */
export async function promoteNext(bookId, actor) {
  const all = await repo.list('reservations', { where: [['bookId', '==', bookId]] });
  const next = nextInQueue(bookId, all);
  if (!next) return null;
  try {
    return await markReady(next.id, actor || { uid: 'system', name: 'System', role: 'system' });
  } catch (err) {
    console.warn('[tss] promoteNext skipped:', err.message);
    return null;
  }
}

export async function nextReservationInQueue(bookId) {
  const all = await repo.list('reservations', { where: [['bookId', '==', bookId]] });
  return nextInQueue(bookId, all);
}

/**
 * Expire holds whose collection window has passed and free the copies.
 * Safe to call on every staff console load.
 */
export async function expireStaleReservations(actor) {
  const all = await repo.list('reservations', {});
  const stale = expiredReservations(all, now());
  for (const reservation of stale) {
    try {
      await repo.transaction(async (tx) => {
        const fresh = await tx.get('reservations', reservation.id);
        if (!fresh || fresh.status !== 'ready') return;
        await tx.update('reservations', reservation.id, {
          status: 'expired', expiredAt: now(), notes: 'Hold expired without collection.'
        });
        if (fresh.copyId) {
          const copy = await tx.get('bookCopies', fresh.copyId);
          if (copy && copy.status === 'reserved') {
            await tx.update('bookCopies', fresh.copyId, { status: 'available', reservedFor: null, updatedAt: now() });
            const copies = await tx.list('bookCopies', { where: [['bookId', '==', fresh.bookId]] });
            await tx.update('books', fresh.bookId, {
              availableCopies: copies.filter((c) => c.status === 'available').length,
              reservedCopies: copies.filter((c) => c.status === 'reserved').length,
              updatedAt: now()
            });
          }
        }
      });
      await bumpCounter(reservation.studentUid, -1);
      await notify({
        userUid: reservation.studentUid,
        type: 'reservation',
        title: 'Reservation expired',
        message: `The hold on “${reservation.bookTitle}” expired. Place a new reservation if you still need the book.`,
        link: '/student/reservations.html'
      });
      await logActivity({
        actor, action: 'reservation.expire', entityType: 'reservation', entityId: reservation.id,
        details: `Hold expired for “${reservation.bookTitle}” (${reservation.studentName})`
      });
      await promoteNext(reservation.bookId, actor);
    } catch (err) {
      console.warn('[tss] could not expire reservation', reservation.id, err);
    }
  }
  return stale.length;
}

/** Queue with computed positions, for the staff reservations table. */
export function withPositions(reservations) {
  return reservations.map((reservation) => ({
    ...reservation,
    position: queuePosition(reservation, reservations)
  }));
}
