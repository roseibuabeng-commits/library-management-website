/**
 * Reporting aggregations — pure functions over arrays of documents.
 * Everything is derived from real Firestore/local data; nothing is fabricated.
 */
import { monthKey, num, percent, startOfDay } from '../core/util.js';
import { computeLoanStatus, daysOverdue } from './circulation.js';

export function inRange(ts, fromMs, toMs) {
  const value = num(ts, 0);
  if (fromMs != null && value < fromMs) return false;
  if (toMs != null && value > toMs) return false;
  return true;
}

/** Issue/return counts per month for the given month keys (YYYY-MM). */
export function monthlySeries(loans = [], monthKeys = []) {
  const issued = new Map(monthKeys.map((k) => [k, 0]));
  const returned = new Map(monthKeys.map((k) => [k, 0]));
  for (const loan of loans) {
    const ik = monthKey(loan.borrowDate);
    if (issued.has(ik)) issued.set(ik, issued.get(ik) + 1);
    if (loan.returnedAt) {
      const rk = monthKey(loan.returnedAt);
      if (returned.has(rk)) returned.set(rk, returned.get(rk) + 1);
    }
  }
  return {
    issued: monthKeys.map((k) => issued.get(k) || 0),
    returned: monthKeys.map((k) => returned.get(k) || 0)
  };
}

export function loansSummary(loans = [], atMs = Date.now()) {
  let active = 0;
  let overdue = 0;
  let returned = 0;
  for (const loan of loans) {
    const status = computeLoanStatus(loan, atMs);
    if (status === 'returned') returned += 1;
    else {
      active += 1;
      if (status === 'overdue') overdue += 1;
    }
  }
  return { total: loans.length, active, overdue, returned, onTime: returned };
}

export function inventoryTotals(books = [], copies = []) {
  const activeBooks = books.filter((b) => b.status !== 'archived');
  const counts = {
    titles: activeBooks.length,
    archivedTitles: books.length - activeBooks.length,
    copies: copies.length,
    available: copies.filter((c) => c.status === 'available').length,
    borrowed: copies.filter((c) => c.status === 'borrowed').length,
    reserved: copies.filter((c) => c.status === 'reserved').length,
    lost: copies.filter((c) => c.status === 'lost').length,
    damaged: copies.filter((c) => c.status === 'damaged').length
  };
  counts.utilisationPercent = percent(counts.borrowed, counts.copies);
  return counts;
}

export function categoryCounts(books = []) {
  const map = new Map();
  for (const book of books) {
    if (book.status === 'archived') continue;
    const key = book.category || 'Uncategorised';
    map.set(key, (map.get(key) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

export function shelfCounts(shelves = [], copies = [], books = []) {
  const byShelf = new Map(shelves.map((s) => [s.id, { label: s.name, value: 0, titles: 0, capacity: num(s.capacity) }]));
  for (const copy of copies) {
    if (byShelf.has(copy.shelfId)) byShelf.get(copy.shelfId).value += 1;
  }
  for (const book of books) {
    if (book.status === 'archived') continue;
    if (byShelf.has(book.shelfId)) byShelf.get(book.shelfId).titles += 1;
  }
  return Array.from(byShelf.values()).sort((a, b) => b.value - a.value);
}

export function mostBorrowedBooks(loans = [], limit = 8) {
  const map = new Map();
  for (const loan of loans) {
    const key = loan.bookId;
    if (!map.has(key)) map.set(key, { bookId: key, title: loan.bookTitle, count: 0 });
    map.get(key).count += 1;
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, limit);
}

export function mostActiveReaders(loans = [], limit = 8) {
  const map = new Map();
  for (const loan of loans) {
    const key = loan.studentUid;
    if (!key) continue;
    if (!map.has(key)) {
      map.set(key, { studentUid: key, name: loan.studentName, studentId: loan.studentId, klass: loan.class, count: 0 });
    }
    map.get(key).count += 1;
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, limit);
}

export function overdueLoansList(loans = [], atMs = Date.now()) {
  return loans
    .filter((loan) => computeLoanStatus(loan, atMs) === 'overdue')
    .map((loan) => ({ ...loan, overdueDays: daysOverdue(loan, atMs) }))
    .sort((a, b) => b.overdueDays - a.overdueDays);
}

export function reservationStats(reservations = []) {
  const counts = { pending: 0, ready: 0, fulfilled: 0, cancelled: 0, expired: 0, total: reservations.length };
  for (const r of reservations) {
    if (counts[r.status] != null) counts[r.status] += 1;
  }
  counts.active = counts.pending + counts.ready;
  return counts;
}

export function digitalUsage(resources = []) {
  const published = resources.filter((r) => r.published);
  return {
    total: resources.length,
    published: published.length,
    drafts: resources.length - published.length,
    views: resources.reduce((sum, r) => sum + num(r.views), 0),
    downloads: resources.reduce((sum, r) => sum + num(r.downloads), 0),
    mostViewed: [...resources].sort((a, b) => num(b.views) - num(a.views)).slice(0, 5).map((r) => ({ label: r.title, value: num(r.views) }))
  };
}

/** Loans whose borrowDate falls inside a date window (inclusive days). */
export function filterLoansByDate(loans = [], fromDate, toDate) {
  const from = fromDate ? startOfDay(fromDate) : null;
  const to = toDate ? startOfDay(toDate) + 86399999 : null;
  return loans.filter((loan) => inRange(loan.borrowDate, from, to));
}

/** Compare two periods for the dashboard "vs previous month" hints. */
export function trendDelta(current, previous) {
  const c = num(current);
  const p = num(previous);
  if (!p) return c ? 100 : 0;
  return Math.round(((c - p) / p) * 100);
}

export function annualSeries(loans = [], year) {
  const keys = [];
  for (let m = 1; m <= 12; m++) keys.push(`${year}-${String(m).padStart(2, '0')}`);
  return { keys, ...monthlySeries(loans, keys) };
}

/**
 * The ten headline figures used by the administrator dashboard.
 * Titles are counted from `books`; every copy figure is counted from the
 * individual `bookCopies` records, never from a cached total.
 */
export function libraryStatistics({ books = [], copies = [], shelves = [], students = [], staff = [], loans = [], reservations = [] } = {}, atMs = Date.now()) {
  const byStatus = { available: 0, borrowed: 0, reserved: 0, lost: 0, damaged: 0, repair: 0, withdrawn: 0 };
  for (const copy of copies) {
    const status = COPY_STATUS_KEYS.includes(copy.status) ? copy.status : 'available';
    byStatus[status] += 1;
  }
  const activeLoans = loans.filter((loan) => computeLoanStatus(loan, atMs) !== 'returned');
  const overdue = activeLoans.filter((loan) => computeLoanStatus(loan, atMs) === 'overdue');
  const activeReservations = reservations.filter((r) => ['pending', 'ready'].includes(r.status));
  const activeBooks = books.filter((b) => b.status !== 'archived');
  const categories = new Set(activeBooks.map((b) => b.category).filter(Boolean));
  const subjects = new Set(activeBooks.map((b) => b.subject).filter(Boolean));
  return {
    titles: activeBooks.length,
    archivedTitles: books.filter((b) => b.status === 'archived').length,
    categories: categories.size,
    subjects: subjects.size,
    physicalCopies: copies.length,
    onShelf: byStatus.available + byStatus.reserved,
    available: byStatus.available,
    onHold: byStatus.reserved,
    borrowed: byStatus.borrowed,
    unavailable: byStatus.borrowed + byStatus.lost + byStatus.damaged + byStatus.repair + byStatus.withdrawn,
    damaged: byStatus.damaged,
    lost: byStatus.lost,
    inRepair: byStatus.repair,
    withdrawn: byStatus.withdrawn,
    shelves: shelves.length,
    students: students.filter((s) => s.active !== false).length,
    studentsTotal: students.length,
    staff: staff.length,
    activeStaff: staff.filter((s) => s.active !== false && s.suspended !== true).length,
    suspendedStaff: staff.filter((s) => s.suspended === true).length,
    administrators: staff.filter((s) => s.role === 'super_admin' && s.active !== false).length,
    activeLoans: activeLoans.length,
    overdue: overdue.length,
    reservations: activeReservations.length,
    byStatus
  };
}

const COPY_STATUS_KEYS = ['available', 'borrowed', 'reserved', 'lost', 'damaged', 'repair', 'withdrawn'];

/** Copy counts grouped by an arbitrary key (subject, category, shelf, preference). */
export function distribution(books = [], copies = [], keyFn, { useCopies = true } = {}) {
  const bookById = new Map(books.map((book) => [book.id, book]));
  const counts = new Map();
  if (useCopies) {
    for (const copy of copies) {
      const book = bookById.get(copy.bookId);
      const key = String(keyFn(book || {}, copy) || 'Unclassified');
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  } else {
    for (const book of books) {
      if (book.status === 'archived') continue;
      const key = String(keyFn(book) || 'Unclassified');
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

/** Copy-level availability broken down by class/category (for stacked charts). */
export function availabilityByCategory(books = [], copies = []) {
  const bookById = new Map(books.map((book) => [book.id, book]));
  const rows = new Map();
  for (const copy of copies) {
    const book = bookById.get(copy.bookId) || {};
    const key = book.category || 'Unclassified';
    if (!rows.has(key)) rows.set(key, { label: key, available: 0, borrowed: 0, other: 0 });
    const row = rows.get(key);
    if (copy.status === 'available') row.available += 1;
    else if (copy.status === 'borrowed') row.borrowed += 1;
    else row.other += 1;
  }
  return Array.from(rows.values()).sort((a, b) => (b.available + b.borrowed + b.other) - (a.available + a.borrowed + a.other));
}

/** Titles that have never circulated vs. the most borrowed titles. */
export function circulationCoverage(books = [], loans = []) {
  const borrowedIds = new Set(loans.map((l) => l.bookId));
  const neverBorrowed = books.filter((b) => b.status !== 'archived' && !borrowedIds.has(b.id));
  return {
    circulatingTitles: books.filter((b) => b.status !== 'archived' && borrowedIds.has(b.id)).length,
    neverBorrowed: neverBorrowed.map((b) => ({ id: b.id, title: b.title })),
    neverBorrowedCount: neverBorrowed.length
  };
}
