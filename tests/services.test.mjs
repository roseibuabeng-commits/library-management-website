/**
 * Data-layer and domain tests. Run with: npm test
 * These exercise the real services against the local (IndexedDB) backend.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { initDb, repo } = await import('../assets/js/core/db.js');
const { buildSeedData } = await import('../assets/js/core/seed.js');
const auth = (await import('../assets/js/core/auth.js')).auth;
const booksSvc = await import('../assets/js/services/books.js');
const loansSvc = await import('../assets/js/services/loans.js');
const resSvc = await import('../assets/js/services/reservations.js');
const settingsSvc = await import('../assets/js/services/settings.js');
const studentsSvc = await import('../assets/js/services/students.js');
const accountsSvc = await import('../assets/js/services/accounts.js');
const notificationSvc = await import('../assets/js/services/notifications.js');
const digitalSvc = await import('../assets/js/services/digital.js');
const { computeLoanStatus, canIssue, canRenew, dueDateFrom } = await import('../assets/js/domain/circulation.js');
const { queuePosition, canReserve } = await import('../assets/js/domain/reservations.js');
const { recommendBooks } = await import('../assets/js/domain/recommendations.js');
const reports = await import('../assets/js/domain/reports.js');
const { parseScanValue } = await import('../assets/js/core/barcode.js');
const { toCsv, recentMonthKeys } = await import('../assets/js/core/util.js');

await initDb();
const admin = { uid: 'stf_akosua', name: 'Mrs. Akosua Boateng', role: 'super_admin' };
const librarian = { uid: 'stf_kwame', name: 'Mr. Kwame Asare', role: 'librarian' };

test('demo dataset is internally consistent', async () => {
  const books = await repo.list('books', {});
  const copies = await repo.list('bookCopies', {});
  const loans = await repo.list('loans', {});
  assert.ok(books.length >= 30, 'expected a full demo catalogue');
  assert.ok(copies.length > 100, 'expected individual copy records');
  for (const book of books) {
    const own = copies.filter((c) => c.bookId === book.id);
    assert.equal(book.totalCopies, own.length, `${book.title} totalCopies`);
    assert.equal(book.availableCopies, own.filter((c) => c.status === 'available').length, `${book.title} availableCopies`);
    assert.equal(book.borrowedCopies, own.filter((c) => c.status === 'borrowed').length, `${book.title} borrowedCopies`);
  }
  for (const copy of copies.filter((c) => c.status === 'borrowed')) {
    const loan = loans.find((l) => l.id === copy.currentLoanId);
    assert.ok(loan, `borrowed copy ${copy.barcode} has an active loan`);
    assert.notEqual(loan.status, 'returned');
  }
  const shelfCount = (await repo.list('shelves', {})).length;
  assert.equal(shelfCount, 9, 'all nine school shelves are seeded');
});

test('passwords are hashed and never stored in plain text', async () => {
  const { getBackend } = await import('../assets/js/core/db.js');
  const accounts = await getBackend().listAccounts();
  assert.ok(accounts.length > 0);
  for (const account of accounts) {
    assert.ok(account.hash && account.salt, 'account has a hash and salt');
    assert.equal(account.password, undefined);
  }
});

test('staff and student authentication with role resolution', async () => {
  const staff = await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');
  assert.equal(staff.role, 'super_admin');
  assert.equal(staff.portal, 'staff');
  await auth.signOut();

  await assert.rejects(() => auth.signInStaff('akosua.boateng@tss.edu.gh', 'wrong-password'), /incorrect/i);
  await assert.rejects(() => auth.signInStaff('nobody@tss.edu.gh', 'admin2026'), /No staff account/i);

  const student = await auth.signInStudent('TSS2024001', 'student2026');
  assert.equal(student.role, 'student');
  assert.equal(student.profile.fullName, 'Ama Serwaa');
  await auth.signOut();

  // A staff account must not be able to use the student portal and vice versa.
  await assert.rejects(() => auth.signInStudent('akosua.boateng@tss.edu.gh', 'admin2026'), /staff account/i);
  await assert.rejects(() => auth.signInStaff('ama.serwaa@tss.edu.gh', 'student2026'), /student account/i);
});

test('student self-registration validates and prevents duplicate IDs', async () => {
  await assert.rejects(
    () => auth.registerStudent({ studentId: 'TSS2024001', fullName: 'Test Person', klass: '1 Arts 1', password: 'password1' }),
    /already registered/i
  );
  await assert.rejects(
    () => auth.registerStudent({ studentId: 'TSS2025099', fullName: 'Test Person', klass: '1 Arts 1', password: 'short' }),
    /at least 8/i
  );
  const result = await auth.registerStudent({
    studentId: 'TSS2025099', fullName: 'Akosua Test', klass: '1 Arts 1', password: 'library2026', interests: ['Fiction']
  });
  assert.equal(result.user.role, 'student');
  assert.equal(result.user.profile.studentId, 'TSS2025099');
  assert.equal(result.user.profile.active, true);
  await auth.signOut();
  const login = await auth.signInStudent('TSS2025099', 'library2026');
  assert.equal(login.profile.fullName, 'Akosua Test');
  await auth.signOut();
});

test('issues a copy, blocks duplicates, enforces limits and returns safely', async () => {
  await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');
  const book = (await repo.list('books', {})).find((b) => b.id === 'bk_animal_farm');
  const copies = await repo.list('bookCopies', { where: [['bookId', '==', book.id]] });
  const copy = copies.find((c) => c.status === 'available');
  const student = (await repo.list('students', {})).find((s) => s.id === 'stu_yaw');

  const beforeBook = await repo.get('books', book.id);
  const loan = await loansSvc.issueLoan({ copyId: copy.id, studentUid: student.id, actor: librarian });
  const afterBook = await repo.get('books', book.id);
  assert.equal(afterBook.availableCopies, beforeBook.availableCopies - 1);
  assert.equal(afterBook.borrowedCopies, beforeBook.borrowedCopies + 1);
  assert.equal(computeLoanStatus(loan), 'active');
  assert.ok(loan.dueDate > Date.now());

  // Same physical copy cannot be issued twice.
  await assert.rejects(() => loansSvc.issueLoan({ copyId: copy.id, studentUid: 'stu_kofi', actor: librarian }), /already on loan|reserved|just been issued/i);

  // Returning restores availability.
  await loansSvc.returnLoan({ loanId: loan.id, actor: librarian });
  const restored = await repo.get('books', book.id);
  assert.equal(restored.availableCopies, beforeBook.availableCopies);
  const returnedLoan = await repo.get('loans', loan.id);
  assert.equal(returnedLoan.status, 'returned');
  assert.ok(returnedLoan.returnedAt);

  // Returning twice is refused.
  await assert.rejects(() => loansSvc.returnLoan({ loanId: loan.id, actor: librarian }), /already been returned/i);
  await auth.signOut();
});

test('borrowing limit and overdue block are enforced', async () => {
  await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');
  const settings = await settingsSvc.getSettings();
  const available = (await repo.list('bookCopies', {})).filter((c) => c.status === 'available');
  // Ama currently has 2 active loans in the demo data (one overdue).
  const ama = await repo.get('students', 'stu_ama');
  const amaActive = (await loansSvc.loansForStudent(ama.id)).filter((l) => computeLoanStatus(l) !== 'returned');
  assert.ok(amaActive.length >= 1);
  const overdue = amaActive.some((l) => computeLoanStatus(l) === 'overdue');
  if (overdue) {
    const candidate = available.find((c) => c.bookId !== 'bk_core_maths');
    await assert.rejects(
      () => loansSvc.issueLoan({ copyId: candidate.id, studentUid: ama.id, actor: librarian }),
      /overdue/i
    );
  }
  // Fill a fresh student up to the limit, then expect a refusal.
  const fresh = await repo.get('students', 'stu_selorm');
  let issued = (await loansSvc.loansForStudent(fresh.id)).filter((l) => computeLoanStatus(l) !== 'returned').length;
  const pool = [...available];
  while (issued < settings.maxBooksPerStudent) {
    const copy = pool.shift();
    await loansSvc.issueLoan({ copyId: copy.id, studentUid: fresh.id, actor: librarian });
    issued += 1;
  }
  const extra = pool.find((c) => c.status === 'available');
  await assert.rejects(
    () => loansSvc.issueLoan({ copyId: extra.id, studentUid: fresh.id, actor: librarian }),
    /limit|already has/i
  );
  await auth.signOut();
});

test('renewal rules respect the configured policy', async () => {
  const loans = await repo.list('loans', {});
  const active = loans.find((l) => l.status !== 'returned' && computeLoanStatus(l) === 'active');
  const policy = { maxRenewals: 1, renewalExtensionDays: 7, blockOverdueBorrowers: true };
  const ok = canRenew({ loan: active, policy, waitingReservations: 0 });
  assert.equal(ok.ok, true);
  const renewed = await loansSvc.renewLoan({ loanId: active.id, actor: librarian });
  assert.ok(renewed.dueDate > active.dueDate);
  const again = canRenew({ loan: renewed, policy, waitingReservations: 0 });
  assert.equal(again.ok, false);
  assert.match(again.reason, /renewed/i);
  const waiting = canRenew({ loan: active, policy, waitingReservations: 2 });
  assert.equal(waiting.ok, false);
});

test('reservation queue: positions, limits, holds and expiry', async () => {
  await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');
  const book = (await repo.list('books', {})).find((b) => b.id === 'bk_sofia_placeholder' || b.id === 'bk_old_man_sea');
  const student = (await repo.list('students', {})).find((s) => s.id === 'stu_kojo');
  const before = await resSvc.reservationsForStudent(student.id);

  const reservation = await resSvc.createReservation({ bookId: book.id, studentUid: student.id });
  assert.ok(['pending', 'ready'].includes(reservation.status));
  const all = await repo.list('reservations', { where: [['bookId', '==', book.id]] });
  assert.ok(queuePosition(reservation, all) >= 1);

  await assert.rejects(
    () => resSvc.createReservation({ bookId: book.id, studentUid: student.id }),
    /already have an active reservation/i
  );

  const limitCheck = canReserve({
    book, policy: { reservationLimit: 1 }, activeReservations: 1, alreadyReserved: false, hasActiveLoan: false, studentActive: true
  });
  assert.equal(limitCheck.ok, false);

  if (reservation.status === 'ready') {
    const held = await repo.get('bookCopies', reservation.copyId);
    assert.equal(held.status, 'reserved');
    await resSvc.cancelReservation(reservation.id, librarian, 'Test cancellation');
    const freed = await repo.get('bookCopies', reservation.copyId);
    assert.equal(freed.status, 'available');
  } else {
    await resSvc.cancelReservation(reservation.id, librarian, 'Test cancellation');
  }
  const after = await resSvc.reservationsForStudent(student.id);
  assert.equal(after.length, before.length + 1);
  assert.equal(after[0].status, 'cancelled');
  await auth.signOut();
});

test('staff-created accounts: staff and student, with duplicate protection', async () => {
  await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');
  await assert.rejects(
    () => accountsSvc.createStaffAccount({ fullName: 'Dup User', email: 'kwame.asare@tss.edu.gh', role: 'library_staff', password: 'test1234' }, admin),
    /already/i
  );
  const created = await accountsSvc.createStaffAccount({
    fullName: 'Miss Adwoa Baffour', email: 'adwoa.baffour@tss.edu.gh', role: 'library_staff', password: 'frontdesk2026'
  }, admin);
  assert.equal(created.role, 'library_staff');
  assert.match(created.staffId, /^TSS-LIB-/);

  await auth.signOut();
  const signedIn = await auth.signInStaff('adwoa.baffour@tss.edu.gh', 'frontdesk2026');
  assert.equal(signedIn.role, 'library_staff');
  await auth.signOut();
  await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');

  const student = await accountsSvc.createStudentAccount({
    fullName: 'Kofi Test Student', studentId: 'TSS2025150', klass: '2 Arts 2', email: '', password: 'student2026'
  }, admin);
  assert.equal(student.student.studentId, 'TSS2025150');
  await auth.signOut();
  const studentLogin = await auth.signInStudent('TSS2025150', 'student2026');
  assert.equal(studentLogin.profile.fullName, 'Kofi Test Student');
  await auth.signOut();

  // Deactivated accounts cannot sign in.
  await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');
  await accountsSvc.setStaffActive(created.id, false, admin);
  await auth.signOut();
  await assert.rejects(() => auth.signInStaff('adwoa.baffour@tss.edu.gh', 'frontdesk2026'), /deactivated/i);
  await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');
});

test('activity log records operations', async () => {
  const logs = await repo.list('activityLogs', {});
  assert.ok(logs.length > 8);
  const issue = logs.find((l) => l.action === 'loan.issue');
  assert.ok(issue, 'an issue was logged');
  assert.ok(issue.actorName);
});

test('notifications: unread counts and mark-all-read', async () => {
  const student = await repo.get('students', 'stu_ama');
  const unreadBefore = await notificationSvc.unreadCount(student.id);
  assert.ok(unreadBefore > 0);
  await notificationSvc.markAllRead(student.id);
  assert.equal(await notificationSvc.unreadCount(student.id), 0);
  const sent = await notificationSvc.sendAnnouncement({
    audience: 'students', title: 'Test announcement', message: 'Library closes early on Friday.', sentBy: admin
  });
  assert.ok(sent.recipients > 0);
  const staffUnread = await notificationSvc.unreadCount('stf_kwame');
  assert.ok(staffUnread >= 1);
});

test('digital library: published resources only for students', async () => {
  const all = await digitalSvc.listResources();
  const published = await digitalSvc.listResources({ publishedOnly: true });
  assert.ok(all.length > published.length);
  assert.ok(published.every((r) => r.published));
  const draft = all.find((r) => !r.published);
  assert.ok(draft);
  const url = await digitalSvc.openResource(published[0]);
  assert.ok(url.startsWith('blob:'), 'demo PDFs resolve to a blob URL');
  const updated = await digitalSvc.setPublished(draft.id, true, admin);
  assert.equal(updated.published, true);
  await digitalSvc.setPublished(draft.id, false, admin);
});

test('reports are derived from real data', async () => {
  const books = await repo.list('books', {});
  const copies = await repo.list('bookCopies', {});
  const loans = await repo.list('loans', {});
  const totals = reports.inventoryTotals(books, copies);
  assert.equal(totals.copies, copies.length);
  assert.equal(totals.titles, books.filter((b) => b.status !== 'archived').length);
  const summary = reports.loansSummary(loans);
  assert.equal(summary.total, loans.length);
  const keys = recentMonthKeys(6);
  const series = reports.monthlySeries(loans, keys);
  assert.equal(series.issued.length, 6);
  assert.ok(series.issued.some((v) => v > 0));
  const top = reports.mostBorrowedBooks(loans, 5);
  assert.ok(top.length > 0 && top[0].count >= top[top.length - 1].count);
  const readers = reports.mostActiveReaders(loans, 5);
  assert.ok(readers.length > 0);
  const overdue = reports.overdueLoansList(loans);
  assert.ok(overdue.every((l) => l.overdueDays > 0));
  const csv = toCsv(top, [{ key: 'title', label: 'Title' }, { key: 'count', label: 'Loans' }]);
  assert.match(csv.split('\r\n')[0], /Title,Loans/);
});

test('recommendations respect interests and exclude borrowed titles', async () => {
  const books = await repo.list('books', {});
  const loans = await repo.list('loans', {});
  const student = await repo.get('students', 'stu_ama');
  const recs = recommendBooks({ student, books, loans, limit: 5 });
  assert.ok(recs.length > 0);
  const borrowedIds = new Set(loans.filter((l) => l.studentUid === student.id).map((l) => l.bookId));
  assert.ok(recs.every((r) => !borrowedIds.has(r.book.id)));
  assert.ok(recs.every((r) => r.reasons.length > 0));
});

test('barcode parsing accepts QR payloads and bare barcodes', () => {
  assert.equal(parseScanValue('TSSLIB:COPY:tss-fic-0001-03').barcode, 'TSS-FIC-0001-03');
  assert.equal(parseScanValue('TSS-FIC-0001-03').type, 'copy');
  assert.equal(parseScanValue('TSS-FIC-0001-03').barcode, 'TSS-FIC-0001-03');
  assert.equal(parseScanValue('https://tss.example/scan?copy=TSS-SCI-0015-02').barcode, 'TSS-SCI-0015-02');
  assert.equal(parseScanValue('random text').type, 'unknown');
});

test('student profile self-service whitelist', async () => {
  const student = await repo.get('students', 'stu_adjoa');
  const updated = await studentsSvc.updateOwnProfile(student.id, {
    interests: ['Fiction', 'History'], email: 'adjoa.new@tss.edu.gh', fullName: 'Not Allowed'
  }, { uid: student.id, name: student.fullName, role: 'student' });
  assert.deepEqual(updated.interests, ['Fiction', 'History']);
  assert.equal(updated.fullName, student.fullName, 'name changes are ignored for self-service');
});

test('book creation generates copies with unique barcodes', async () => {
  const shelf = (await repo.list('shelves', {})).find((s) => s.code === 'FIC');
  const { book, copies } = await booksSvc.createBook({
    title: 'Test Title', author: 'Test Author', category: 'Fiction', subject: 'English Language',
    shelfId: shelf.id, description: 'A test record', publicationYear: 2020
  }, admin, { copies: 3 });
  assert.equal(copies.length, 3);
  assert.equal(new Set(copies.map((c) => c.barcode)).size, 3);
  assert.equal(book.availableCopies, 3);
  const again = await booksSvc.addCopies(book.id, 2, admin);
  assert.equal(again.length, 2);
  const refreshed = await repo.get('books', book.id);
  assert.equal(refreshed.totalCopies, 5);
  assert.equal(refreshed.availableCopies, 5);
  await booksSvc.archiveBook(book.id, admin);
  assert.equal((await repo.get('books', book.id)).status, 'archived');
});

test('due date helper and policy defaults', async () => {
  const start = new Date(2026, 0, 10, 12).getTime();
  assert.equal(new Date(dueDateFrom(start, 14)).getDate(), 24);
  const settings = await settingsSvc.getSettings();
  assert.equal(settings.maxBooksPerStudent, 3);
  assert.equal(settings.loanDurationDays, 14);
  const seed = buildSeedData(Date.now());
  assert.equal(seed.collections.shelves.length, 9);
  assert.ok(seed.collections.digitalResources.some((r) => r.published));
});

test('issue guard rejects unavailable copies', () => {
  const copy = { id: 'c1', status: 'lost' };
  const result = canIssue({
    copy, book: { status: 'active' }, student: { active: true }, policy: { maxBooksPerStudent: 3, blockOverdueBorrowers: true },
    activeLoanCount: 0, overdueCount: 0
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /lost/i);
});
