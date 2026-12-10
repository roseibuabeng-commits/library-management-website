/**
 * Circulation rules — pure functions, no I/O. Used by services, the UI and the
 * Node test suite. Keeping the rules here means the same logic runs in the
 * browser, in tests, and (conceptually) in Cloud Functions.
 */
import { addDays, daysBetween, num, startOfDay } from '../core/util.js';

export const LOAN_STATUS = { ACTIVE: 'active', RETURNED: 'returned', OVERDUE: 'overdue' };

/** Derive the effective status of a loan at a point in time. */
export function computeLoanStatus(loan, atMs = Date.now()) {
  if (!loan) return LOAN_STATUS.RETURNED;
  if (loan.status === 'returned' || loan.returnedAt) return LOAN_STATUS.RETURNED;
  if (loan.status === 'lost') return 'lost';
  if (loan.status === 'damaged') return 'damaged';
  const due = num(loan.dueDate, 0);
  return startOfDay(atMs) > startOfDay(due) ? LOAN_STATUS.OVERDUE : LOAN_STATUS.ACTIVE;
}

export function daysOverdue(loan, atMs = Date.now()) {
  if (!loan || computeLoanStatus(loan, atMs) !== LOAN_STATUS.OVERDUE) return 0;
  return Math.max(0, daysBetween(loan.dueDate, atMs));
}

export function daysUntilDue(loan, atMs = Date.now()) {
  if (!loan) return 0;
  return daysBetween(atMs, loan.dueDate);
}

export function dueDateFrom(borrowDate, durationDays) {
  return addDays(borrowDate, num(durationDays, 14));
}

export function activeLoansFor(loans, studentUid) {
  return loans.filter((l) => l.studentUid === studentUid && computeLoanStatus(l) !== LOAN_STATUS.RETURNED);
}

export function overdueLoans(loans, atMs = Date.now()) {
  return loans.filter((l) => computeLoanStatus(l, atMs) === LOAN_STATUS.OVERDUE);
}

/**
 * Decide whether a physical copy may be issued to a student right now.
 * @param {{copy: object, book: object, student: object, policy: object,
 *          activeLoanCount: number, overdueCount: number,
 *          readyReservationForOther?: boolean}} input
 * @returns {{ok: boolean, code: string, reason: string}}
 */
export function canIssue({ copy, book, student, policy, activeLoanCount = 0, overdueCount = 0, readyReservationForOther = false }) {
  const fail = (code, reason) => ({ ok: false, code, reason });
  if (!student) return fail('student-missing', 'Select a registered student.');
  if (student.active === false) return fail('student-inactive', 'This student account is deactivated. Reactivate it before issuing books.');
  if (!book) return fail('book-missing', 'This copy is not linked to a catalogue record.');
  if (book.status === 'archived') return fail('book-archived', 'This title is archived and cannot be issued.');
  if (!copy) return fail('copy-missing', 'Select a physical copy to issue.');
  if (copy.status === 'lost') return fail('copy-lost', 'This copy is recorded as lost and cannot be issued.');
  if (copy.status === 'damaged' || copy.status === 'repair') return fail('copy-damaged', 'This copy is damaged or under repair and cannot be issued.');
  if (copy.status === 'borrowed' || copy.currentLoanId) return fail('copy-borrowed', 'This copy is already on loan. Choose another copy.');
  if (copy.status === 'reserved') return fail('copy-reserved', 'This copy is on hold for a reservation. Fulfil the reservation instead.');
  if (copy.status !== 'available') return fail('copy-unavailable', `This copy is marked “${copy.status}” and cannot be issued.`);
  if (readyReservationForOther) return fail('reservation-priority', 'This title is on hold for another student’s reservation. Fulfil that reservation first.');

  const limit = num(policy?.maxBooksPerStudent, 3);
  if (num(activeLoanCount) >= limit) {
    return fail('loan-limit', `This student already has ${activeLoanCount} of the ${limit} books allowed on loan.`);
  }
  if (policy?.blockOverdueBorrowers !== false && num(overdueCount) > 0) {
    return fail('overdue-block', `This student has ${overdueCount} overdue ${overdueCount === 1 ? 'book' : 'books'}. Clear the overdue items before issuing another.`);
  }
  return { ok: true, code: 'ok', reason: 'Copy is available and the student is eligible.' };
}

/**
 * Decide whether a loan may be renewed.
 * @param {{loan: object, policy: object, waitingReservations?: number, atMs?: number}} input
 */
export function canRenew({ loan, policy, waitingReservations = 0, atMs = Date.now() }) {
  const fail = (code, reason) => ({ ok: false, code, reason });
  if (!loan) return fail('loan-missing', 'Loan not found.');
  const status = computeLoanStatus(loan, atMs);
  if (status === LOAN_STATUS.RETURNED) return fail('already-returned', 'This loan has already been returned.');
  if (status === LOAN_STATUS.OVERDUE) return fail('overdue', 'Overdue loans cannot be renewed. Return the book and issue it again.');
  const max = num(policy?.maxRenewals, 0);
  if (num(loan.renewals, 0) >= max) return fail('renewal-limit', `This loan has already been renewed ${loan.renewals || 0} time(s); the limit is ${max}.`);
  if (num(waitingReservations) > 0) return fail('reservation-waiting', 'Another student is waiting for this title, so it cannot be renewed.');
  return { ok: true, code: 'ok', reason: 'Renewal allowed.' };
}

export function renewedDueDate(loan, policy) {
  const extension = num(policy?.renewalExtensionDays, 7);
  const base = Math.max(num(loan?.dueDate, Date.now()), Date.now());
  return addDays(base, extension);
}

/** Inventory counters derived from copies (source of truth for reconciliation). */
export function countersFromCopies(copies = []) {
  const total = copies.length;
  const available = copies.filter((c) => c.status === 'available').length;
  const borrowed = copies.filter((c) => c.status === 'borrowed').length;
  const reserved = copies.filter((c) => c.status === 'reserved').length;
  const lost = copies.filter((c) => c.status === 'lost').length;
  const damaged = copies.filter((c) => c.status === 'damaged').length;
  // `onShelfCopies` = physically in the building (available + reserved holds).
  // `unavailableCopies` = everything a reader cannot take from the shelf today.
  return {
    totalCopies: total,
    availableCopies: available,
    borrowedCopies: borrowed,
    reservedCopies: reserved,
    lostCopies: lost,
    damagedCopies: damaged,
    onShelfCopies: available + reserved,
    unavailableCopies: borrowed + lost + damaged
  };
}
