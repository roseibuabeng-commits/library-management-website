/**
 * Borrowing, returns, renewals and copy condition events.
 *
 * Every state change runs inside a database transaction that re-reads the copy,
 * the title and the student before writing, so two librarians cannot issue the
 * same physical copy, and cached counters can never drift from the copy records.
 */
import { repo } from '../core/db.js';
import { getSettings, policyFromSettings } from './settings.js';
import { notify } from './notifications.js';
import { logActivity } from './activity.js';
import {
  canIssue, canRenew, computeLoanStatus, countersFromCopies, daysOverdue,
  dueDateFrom, renewedDueDate
} from '../domain/circulation.js';
import { addDays, formatDate, now, num, sortBy, uid } from '../core/util.js';
import { findCopyByBarcode, getCopy, listCopies, syncBookCounters } from './books.js';
import { markReady, nextReservationInQueue } from './reservations.js';

export const LOAN_TABLES_LIMIT = 500;

/** All loans, newest first. */
export async function listLoans() {
  const loans = await repo.list('loans', {});
  return sortBy(loans, 'borrowDate', 'desc');
}

export async function getLoan(loanId) {
  return repo.get('loans', loanId);
}

export async function loansForStudent(studentUid) {
  const loans = await repo.list('loans', { where: [['studentUid', '==', studentUid]] });
  return sortBy(loans, 'borrowDate', 'desc');
}

export function splitLoans(loans, atMs = Date.now()) {
  const active = [];
  const overdue = [];
  const returned = [];
  for (const loan of loans) {
    const status = computeLoanStatus(loan, atMs);
    if (status === 'returned') returned.push(loan);
    else if (status === 'overdue') { overdue.push({ ...loan, overdueDays: daysOverdue(loan, atMs), effectiveStatus: 'overdue' }); active.push({ ...loan, effectiveStatus: 'overdue', overdueDays: daysOverdue(loan, atMs) }); }
    else { active.push({ ...loan, effectiveStatus: 'active' }); }
  }
  return {
    active: sortBy(active, 'dueDate', 'asc'),
    overdue: sortBy(overdue, 'dueDate', 'asc'),
    returned: sortBy(returned, 'returnedAt', 'desc'),
    all: [...active, ...returned]
  };
}

/**
 * Everything needed to validate an issue, in one read pass.
 * @param {string} barcode or copyId
 */
export async function lookupCopyForCirculation({ barcode = '', copyId = '' } = {}) {
  const copy = copyId ? await getCopy(copyId) : await findCopyByBarcode(barcode);
  if (!copy) return { found: false, copy: null, book: null, activeLoan: null };
  const book = await repo.get('books', copy.bookId);
  const activeLoan = copy.currentLoanId ? await repo.get('loans', copy.currentLoanId) : null;
  return { found: true, copy, book, activeLoan };
}

/**
 * Issue a copy to a student.
 * @param {{copyId?: string, barcode?: string, studentUid: string, actor: object, dueDate?: number}} input
 */
export async function issueLoan({ copyId = '', barcode = '', studentUid, actor, dueDate = null }) {
  const settings = await getSettings();
  const policy = policyFromSettings(settings);
  const copy = copyId ? await getCopy(copyId) : await findCopyByBarcode(barcode);
  if (!copy) throw new Error('No physical copy matches that barcode. Check the label and try again.');
  const [book, student, studentLoans, reservations] = await Promise.all([
    repo.get('books', copy.bookId),
    repo.get('students', studentUid),
    repo.list('loans', { where: [['studentUid', '==', studentUid]] }),
    repo.list('reservations', { where: [['bookId', '==', copy.bookId]] })
  ]);
  const activeLoanCount = studentLoans.filter((l) => computeLoanStatus(l) !== 'returned').length;
  const overdueCount = studentLoans.filter((l) => computeLoanStatus(l) === 'overdue').length;
  const readyReservation = reservations.find((r) => r.status === 'ready');
  const readyReservationForOther = Boolean(readyReservation && readyReservation.studentUid !== studentUid);

  const check = canIssue({
    copy, book, student, policy, activeLoanCount, overdueCount,
    readyReservationForOther: readyReservationForOther && !copy.currentLoanId
  });
  if (!check.ok) {
    const error = new Error(check.reason);
    error.code = check.code;
    throw error;
  }

  const borrowDate = now();
  const dueDateValue = dueDate || dueDateFrom(borrowDate, policy.loanDurationDays);
  const loanId = uid('loan_');
  const loanDoc = {
    id: loanId,
    copyId: copy.id,
    barcode: copy.barcode,
    bookId: copy.bookId,
    bookTitle: book?.title || copy.bookTitle || 'Unknown title',
    studentUid,
    studentId: student.studentId,
    studentName: student.fullName,
    class: student.class,
    borrowDate,
    dueDate: dueDateValue,
    status: 'active',
    issuedBy: actor?.uid || null,
    issuedByName: actor?.name || 'Library staff',
    returnedAt: null,
    returnedTo: null,
    renewals: 0,
    notes: ''
  };

  await repo.transaction(async (tx) => {
    const [freshCopy, freshBook, freshStudent, existingLoans] = await Promise.all([
      tx.get('bookCopies', copy.id),
      tx.get('books', copy.bookId),
      tx.get('students', studentUid),
      tx.list('loans', { where: [['studentUid', '==', studentUid]] })
    ]);
    if (!freshCopy) throw new Error('This copy no longer exists.');
    if (freshCopy.status !== 'available' || freshCopy.currentLoanId) {
      throw new Error('This copy has just been issued or reserved by someone else. Refresh and try another copy.');
    }
    if (!freshStudent || freshStudent.active === false) throw new Error('This student account is not active.');
    const freshActive = existingLoans.filter((l) => l.status !== 'returned' && !l.returnedAt).length;
    if (freshActive >= policy.maxBooksPerStudent) {
      throw new Error(`This student already has ${freshActive} books on loan (limit ${policy.maxBooksPerStudent}).`);
    }
    const freshBookCounters = countersFromCopies(
      (await tx.list('bookCopies', { where: [['bookId', '==', copy.bookId]] })).map((c) => (c.id === copy.id ? { ...c, status: 'borrowed' } : c))
    );
    await tx.create('loans', loanDoc, loanId);
    await tx.update('bookCopies', copy.id, {
      status: 'borrowed', currentLoanId: loanId, reservedFor: null, updatedAt: borrowDate
    });
    await tx.update('books', copy.bookId, {
      ...freshBookCounters,
      timesBorrowed: num(freshBook?.timesBorrowed) + 1,
      updatedAt: borrowDate
    });
    await tx.update('students', studentUid, { activeLoans: freshActive + 1, updatedAt: borrowDate });
  });

  await notify({
    userUid: studentUid,
    type: 'borrow',
    title: 'Borrowing confirmed',
    message: `You borrowed “${loanDoc.bookTitle}” (${copy.barcode}). It is due on ${formatDate(dueDateValue)}.`,
    link: '/student/my-borrowings.html'
  });
  await logActivity({
    actor, action: 'loan.issue', entityType: 'loan', entityId: loanId,
    details: `Issued “${loanDoc.bookTitle}” (${copy.barcode}) to ${student.fullName} (${student.studentId}) · due ${formatDate(dueDateValue)}`
  });

  // If this student held a ready reservation for the title, close it out.
  const ownedReservation = reservations.find((r) => r.status === 'ready' && r.studentUid === studentUid);
  if (ownedReservation) {
    await repo.update('reservations', ownedReservation.id, {
      status: 'fulfilled', fulfilledAt: borrowDate, copyId: copy.id, handledBy: actor?.uid || null
    }).catch(() => {});
  }

  return loanDoc;
}

/**
 * Process a return.
 * @param {{loanId: string, actor: object, condition?: 'good'|'fair'|'poor'|'damaged', note?: string}} input
 */
export async function returnLoan({ loanId, actor, condition = 'good', note = '' }) {
  const loan = await repo.get('loans', loanId);
  if (!loan) throw new Error('Loan not found.');
  if (loan.status === 'returned' || loan.returnedAt) {
    throw new Error('This loan has already been returned.');
  }
  const copy = await repo.get('bookCopies', loan.copyId);
  if (!copy) throw new Error('The physical copy for this loan no longer exists.');
  const markDamaged = condition === 'damaged' || condition === 'poor';
  const returnedAt = now();

  await repo.transaction(async (tx) => {
    const [freshLoan, freshCopy, freshStudent, copies] = await Promise.all([
      tx.get('loans', loanId),
      tx.get('bookCopies', loan.copyId),
      tx.get('students', loan.studentUid),
      tx.list('bookCopies', { where: [['bookId', '==', loan.bookId]] })
    ]);
    if (!freshLoan) throw new Error('Loan not found.');
    if (freshLoan.status === 'returned' || freshLoan.returnedAt) throw new Error('This loan has already been returned.');
    if (!freshCopy) throw new Error('The physical copy for this loan no longer exists.');
    const nextCopies = copies.map((c) => (c.id === freshCopy.id
      ? { ...c, status: markDamaged ? 'damaged' : 'available' }
      : c));
    await tx.update('loans', loanId, {
      status: 'returned',
      returnedAt,
      returnedTo: actor?.uid || null,
      returnCondition: condition,
      notes: note ? `${freshLoan.notes || ''}${freshLoan.notes ? ' · ' : ''}${note}` : freshLoan.notes || ''
    });
    await tx.update('bookCopies', freshCopy.id, {
      status: markDamaged ? 'damaged' : 'available',
      currentLoanId: null,
      reservedFor: null,
      condition: markDamaged ? 'poor' : (condition || freshCopy.condition),
      updatedAt: returnedAt
    });
    await tx.update('books', loan.bookId, { ...countersFromCopies(nextCopies), updatedAt: returnedAt });
    if (freshStudent) {
      await tx.update('students', loan.studentUid, {
        activeLoans: Math.max(0, num(freshStudent.activeLoans) - 1),
        updatedAt: returnedAt
      });
    }
  });

  await notify({
    userUid: loan.studentUid,
    type: 'returned',
    title: 'Return recorded',
    message: `“${loan.bookTitle}” was returned on ${formatDate(returnedAt)}. Thank you!`,
    link: '/student/my-borrowings.html'
  });
  await logActivity({
    actor, action: 'loan.return', entityType: 'loan', entityId: loanId,
    details: `Received “${loan.bookTitle}” (${loan.barcode}) from ${loan.studentName}${markDamaged ? ' · returned damaged' : ''}`
  });

  // Offer a freed copy to the next student in the reservation queue.
  if (!markDamaged) {
    try {
      const next = await nextReservationInQueue(loan.bookId);
      if (next) await markReady(next.id, actor);
    } catch (err) {
      console.warn('[tss] could not promote the next reservation', err);
    }
  }
  return { ...loan, status: 'returned', returnedAt, returnCondition: condition };
}

/** Extend a loan under the configured renewal policy. */
export async function renewLoan({ loanId, actor }) {
  const settings = await getSettings();
  const policy = policyFromSettings(settings);
  const loan = await repo.get('loans', loanId);
  if (!loan) throw new Error('Loan not found.');
  const waiting = await repo.list('reservations', { where: [['bookId', '==', loan.bookId]] });
  const waitingActive = waiting.filter((r) => ['pending', 'ready'].includes(r.status) && r.studentUid !== loan.studentUid).length;
  const check = canRenew({ loan, policy, waitingReservations: waitingActive });
  if (!check.ok) throw new Error(check.reason);
  const newDue = renewedDueDate(loan, policy);
  await repo.transaction(async (tx) => {
    const fresh = await tx.get('loans', loanId);
    if (!fresh || fresh.status === 'returned') throw new Error('This loan has already been returned.');
    await tx.update('loans', loanId, {
      dueDate: newDue,
      renewals: num(fresh.renewals) + 1,
      lastRenewedAt: now(),
      lastRenewedBy: actor?.uid || null
    });
  });
  await notify({
    userUid: loan.studentUid,
    type: 'due',
    title: 'Loan renewed',
    message: `“${loan.bookTitle}” is now due on ${formatDate(newDue)}.`,
    link: '/student/my-borrowings.html'
  });
  await logActivity({
    actor, action: 'loan.renew', entityType: 'loan', entityId: loanId,
    details: `Renewed “${loan.bookTitle}” for ${loan.studentName} · new due date ${formatDate(newDue)}`
  });
  return { ...loan, dueDate: newDue, renewals: num(loan.renewals) + 1 };
}

/**
 * Record a copy as lost or damaged. Lost copies on loan also close the loan.
 * @param {{copyId: string, status: 'lost'|'damaged'|'available'|'repair'|'withdrawn', note?: string, actor: object}} input
 */
export async function setCopyCondition({ copyId, status, note = '', actor }) {
  const copy = await repo.get('bookCopies', copyId);
  if (!copy) throw new Error('Copy not found.');
  const book = await repo.get('books', copy.bookId);
  const loan = copy.currentLoanId ? await repo.get('loans', copy.currentLoanId) : null;

  if (copy.currentLoanId && status !== 'lost') {
    throw new Error('This copy is on loan. Process the return (choose the appropriate condition) instead.');
  }

  if (status === 'lost' && loan) {
    const lostAt = now();
    await repo.transaction(async (tx) => {
      const [freshCopy, freshStudent, copies] = await Promise.all([
        tx.get('bookCopies', copyId),
        tx.get('students', loan.studentUid),
        tx.list('bookCopies', { where: [['bookId', '==', copy.bookId]] })
      ]);
      if (!freshCopy) throw new Error('Copy not found.');
      const nextCopies = copies.map((c) => (c.id === copyId ? { ...c, status: 'lost' } : c));
      await tx.update('bookCopies', copyId, {
        status: 'lost', currentLoanId: null, notes: note || freshCopy.notes || '', updatedAt: lostAt
      });
      await tx.update('loans', loan.id, {
        status: 'lost', closedAt: lostAt, notes: `Reported lost while on loan. ${note || ''}`.trim()
      });
      await tx.update('books', copy.bookId, { ...countersFromCopies(nextCopies), updatedAt: lostAt });
      if (freshStudent) {
        await tx.update('students', loan.studentUid, {
          activeLoans: Math.max(0, num(freshStudent.activeLoans) - 1),
          updatedAt: lostAt
        });
      }
    });
    await notify({
      userUid: loan.studentUid,
      type: 'account',
      title: 'Book recorded as lost',
      message: `“${loan.bookTitle}” (${copy.barcode}) has been recorded as lost on your account. Please speak to the library office.`,
      link: '/student/my-borrowings.html'
    });
  } else {
    await repo.update('bookCopies', copyId, {
      status,
      notes: note || copy.notes || '',
      condition: status === 'damaged' ? 'poor' : copy.condition,
      updatedAt: now()
    });
    await syncBookCounters(copy.bookId);
  }

  await logActivity({
    actor,
    action: status === 'lost' ? 'copy.lost' : status === 'damaged' ? 'copy.damaged' : 'copy.updated',
    entityType: 'bookCopy',
    entityId: copyId,
    details: `Copy ${copy.barcode} (${book?.title || copy.bookTitle}) marked ${status}${note ? ` · ${note}` : ''}`
  });
  return repo.get('bookCopies', copyId);
}

/** Loans due within `days` (for reminders), excluding overdue items. */
export function dueSoon(loans, days = 2, atMs = Date.now()) {
  return loans.filter((loan) => {
    if (computeLoanStatus(loan, atMs) !== 'active') return false;
    const limit = addDays(atMs, days);
    return num(loan.dueDate) <= limit;
  });
}

/**
 * Send reminders for loans that are due soon or already overdue.
 * Reminders are throttled to once a day per loan.
 */
export async function sendDueReminders({ actor, daysAhead = null } = {}) {
  const settings = await getSettings();
  const policy = policyFromSettings(settings);
  const ahead = daysAhead == null ? policy.notifyOverdueDaysBefore : daysAhead;
  const loans = await listLoans();
  const split = splitLoans(loans);
  const targets = [...split.overdue, ...dueSoon(split.active.filter((l) => l.effectiveStatus === 'active'), ahead)];
  let sent = 0;
  for (const loan of targets) {
    const last = num(loan.lastReminderAt);
    if (last && now() - last < 20 * 60 * 60 * 1000) continue;
    const overdue = loan.effectiveStatus === 'overdue';
    await notify({
      userUid: loan.studentUid,
      type: overdue ? 'overdue' : 'due',
      title: overdue ? 'Book overdue' : 'Return reminder',
      message: overdue
        ? `“${loan.bookTitle}” was due on ${formatDate(loan.dueDate)} (${loan.overdueDays} ${loan.overdueDays === 1 ? 'day' : 'days'} overdue). Please return it to the library.`
        : `“${loan.bookTitle}” is due on ${formatDate(loan.dueDate)}. Return or renew it at the library desk.`,
      link: '/student/my-borrowings.html'
    });
    await repo.update('loans', loan.id, { lastReminderAt: now() });
    sent += 1;
  }
  if (sent) {
    await logActivity({ actor, action: 'notification.send', entityType: 'loan', details: `Sent ${sent} due-date/overdue reminder(s)` });
  }
  return sent;
}

/** Repair helper: rebuild book counters from copies. */
export async function repairInventory(bookId) {
  return syncBookCounters(bookId);
}

export async function copiesAvailability(bookId) {
  const copies = await listCopies(bookId);
  return {
    available: copies.filter((c) => c.status === 'available'),
    borrowed: copies.filter((c) => c.status === 'borrowed'),
    reserved: copies.filter((c) => c.status === 'reserved'),
    unavailable: copies.filter((c) => ['lost', 'damaged', 'repair', 'withdrawn'].includes(c.status))
  };
}
