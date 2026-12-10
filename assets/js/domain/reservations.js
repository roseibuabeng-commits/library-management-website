/**
 * Reservation queue rules — pure functions.
 * A reservation moves: pending → ready → fulfilled, or pending/ready →
 * cancelled / expired. Queue position is 1-based among active reservations for
 * the same title, ordered by creation time.
 */
import { num } from '../core/util.js';

export const RESERVATION_STATUS = {
  PENDING: 'pending',
  READY: 'ready',
  FULFILLED: 'fulfilled',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired'
};

export const ACTIVE_RESERVATION_STATUSES = [RESERVATION_STATUS.PENDING, RESERVATION_STATUS.READY];

export function isActive(reservation) {
  return Boolean(reservation) && ACTIVE_RESERVATION_STATUSES.includes(reservation.status);
}

/** Active reservations for a title, oldest first. */
export function queueFor(bookId, reservations) {
  return reservations
    .filter((r) => r.bookId === bookId && isActive(r))
    .sort((a, b) => num(a.createdAt) - num(b.createdAt));
}

/** 1-based position of a reservation in its title's queue (0 if not queued). */
export function queuePosition(reservation, reservations) {
  if (!isActive(reservation)) return 0;
  const queue = queueFor(reservation.bookId, reservations);
  const index = queue.findIndex((r) => r.id === reservation.id);
  return index === -1 ? 0 : index + 1;
}

export function queueAhead(reservation, reservations) {
  const pos = queuePosition(reservation, reservations);
  return pos ? pos - 1 : 0;
}

/**
 * Decide whether a student may place a reservation.
 * @param {{book: object, policy: object, activeReservations: number,
 *          alreadyReserved: boolean, hasActiveLoan: boolean, studentActive: boolean}} input
 */
export function canReserve({ book, policy, activeReservations = 0, alreadyReserved = false, hasActiveLoan = false, studentActive = true }) {
  const fail = (code, reason) => ({ ok: false, code, reason });
  if (!studentActive) return fail('student-inactive', 'Your account is not active. Please speak to the library office.');
  if (!book) return fail('book-missing', 'Book not found.');
  if (book.status === 'archived') return fail('book-archived', 'This title is no longer in the active collection.');
  if (alreadyReserved) return fail('duplicate', 'You already have an active reservation for this title.');
  if (hasActiveLoan) return fail('already-borrowed', 'You currently have a copy of this title on loan.');
  const limit = num(policy?.reservationLimit, 2);
  if (num(activeReservations) >= limit) {
    return fail('reservation-limit', `You already have ${activeReservations} active reservations; the limit is ${limit}.`);
  }
  return { ok: true, code: 'ok', reason: book.availableCopies > 0 ? 'A copy is available — collect it from the library desk.' : 'All copies are on loan. You will join the waiting queue.' };
}

/** Ready reservations whose hold window has passed. */
export function expiredReservations(reservations, atMs = Date.now()) {
  return reservations.filter((r) => r.status === RESERVATION_STATUS.READY && r.expiresAt && num(r.expiresAt) < atMs);
}

/** Next pending reservation that should be promoted when a copy frees up. */
export function nextInQueue(bookId, reservations) {
  return queueFor(bookId, reservations).find((r) => r.status === RESERVATION_STATUS.PENDING) || null;
}

export function reservationSummary(reservations) {
  const counts = { pending: 0, ready: 0, fulfilled: 0, cancelled: 0, expired: 0, total: reservations.length };
  for (const r of reservations) {
    if (counts[r.status] != null) counts[r.status] += 1;
  }
  return counts;
}

/** Suggested expiry for a hold. */
export function holdExpiry(fromMs, holdDays) {
  return num(fromMs) + num(holdDays, 3) * 86400000;
}
