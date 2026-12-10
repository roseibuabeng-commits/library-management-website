/**
 * Feature-level tests for the pieces the checklist calls out explicitly:
 * catalogue search, permissions, announcements, digital upload validation,
 * CSV export, settings propagation, labels and lost-copy handling.
 *
 * Run with: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { initDb, repo } = await import('../assets/js/core/db.js');
await initDb();

const { filterBooks } = await import('../assets/js/services/books.js');
const { sendAnnouncement, listNotifications } = await import('../assets/js/services/notifications.js');
const { uploadPdf, MAX_COVER_BYTES } = await import('../assets/js/services/storage.js');
const { saveSettings, getSettings, policyFromSettings, DEFAULT_SETTINGS } = await import('../assets/js/services/settings.js');
const { toCsv, recentMonthKeys, monthLabel } = await import('../assets/js/core/util.js');
const { paginate } = await import('../assets/js/core/ui.js');
const { copyPayload, parseScanValue, COPY_QR_PREFIX } = await import('../assets/js/core/barcode.js');
const { can, navFor, STAFF_NAV, STUDENT_NAV, PERMISSIONS } = await import('../assets/js/core/permissions.js');
const { setCopyCondition } = await import('../assets/js/services/loans.js');

const admin = { uid: 'stf_akosua', name: 'Mrs. Akosua Boateng', role: 'super_admin' };
const librarian = { uid: 'stf_kwame', name: 'Mr. Kwame Asare', role: 'librarian' };
const desk = { uid: 'stf_efua', name: 'Ms. Efua Danso', role: 'library_staff' };
const student = { uid: 'stu_tss2024001', name: 'Ama Serwaa', role: 'student' };

test('catalogue search matches titles, authors and ISBNs; filters and sorting work', async () => {
  const books = await repo.list('books', {});
  const byWord = filterBooks(books, { q: 'mathematics' });
  assert.ok(byWord.length > 0, 'keyword search finds titles');
  assert.ok(byWord.every((b) => `${b.title} ${b.author} ${b.subject} ${b.category}`.toLowerCase().includes('mathematics')));

  const author = byWord[0].author.split(' ')[0];
  const byAuthor = filterBooks(books, { q: author });
  assert.ok(byAuthor.length > 0, 'author search works');

  const available = filterBooks(books, { availability: 'available' });
  assert.ok(available.every((b) => b.availableCopies > 0));

  const unavailable = filterBooks(books, { availability: 'unavailable' });
  assert.ok(unavailable.every((b) => b.availableCopies <= 0));

  const category = books[0].category;
  const byCategory = filterBooks(books, { category });
  assert.ok(byCategory.every((b) => b.category === category));

  const sorted = filterBooks(books, { sort: 'title-asc' });
  const titles = sorted.map((b) => b.title);
  assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b)), 'title sort is alphabetical');

  assert.equal(filterBooks(books, { q: 'zzzz-no-such-book' }).length, 0);
});

test('pagination maths used by every table', () => {
  const rows = Array.from({ length: 23 }, (_, i) => i + 1);
  const first = paginate(rows, 1, 10);
  assert.equal(first.items.length, 10);
  assert.equal(first.totalPages, 3);
  assert.equal(first.from, 1);
  assert.equal(first.to, 10);
  const last = paginate(rows, 3, 10);
  assert.deepEqual(last.items, [21, 22, 23]);
  const clamped = paginate(rows, 99, 10);
  assert.equal(clamped.page, 3, 'out-of-range page is clamped');
  assert.equal(paginate([], 1, 10).totalPages, 1);
});

test('role permissions and navigation differ by role', () => {
  assert.ok(can(admin, 'settings.view'));
  assert.ok(can(admin, 'staff.manage'));
  assert.ok(can(librarian, 'books.manage'));
  assert.ok(can(librarian, 'students.manage'));
  assert.equal(can(librarian, 'staff.manage'), false, 'librarians cannot manage staff accounts');
  assert.ok(can(desk, 'circulation.issue'));
  assert.equal(can(desk, 'books.manage'), false, 'desk staff cannot edit the catalogue');
  assert.equal(can(desk, 'reports.view'), false, 'desk staff cannot open reports');
  assert.ok(can(student, 'catalogue.view'));
  assert.ok(can(student, 'reservations.create'));
  assert.equal(can(student, 'students.view'), false);
  assert.equal(can(null, 'dashboard.view'), false);

  for (const role of Object.keys(PERMISSIONS)) {
    const user = { role };
    const nav = role === 'student' ? navFor(user, STUDENT_NAV) : navFor(user, STAFF_NAV);
    assert.ok(nav.length > 0, `${role} has navigation`);
    for (const item of nav) assert.ok(can(user, item.permission), `${role} nav item ${item.id} matches its permission`);
  }
  const deskNav = navFor(desk, STAFF_NAV).map((i) => i.id);
  assert.ok(!deskNav.includes('settings'), 'settings hidden from desk staff');
  assert.ok(!deskNav.includes('staff'), 'staff management hidden from desk staff');
});

test('announcements reach the right audience only', async () => {
  const students = await repo.list('students', { where: [['active', '==', true]] });
  const staff = await repo.list('staff', { where: [['active', '==', true]] });
  const targetClass = students[0].class;

  const toClass = await sendAnnouncement({
    audience: `class:${targetClass}`,
    title: 'Class notice',
    message: 'Library orientation for your class tomorrow.',
    sentBy: admin
  });
  const expected = students.filter((s) => s.class === targetClass).length;
  assert.equal(toClass.recipients, expected, 'class announcement reaches only that class');

  const inbox = await listNotifications(students[0].id, { limit: 50 });
  assert.ok(inbox.some((n) => n.title === 'Class notice'), 'class member received the notice');

  const toStaff = await sendAnnouncement({ audience: 'staff', title: 'Staff briefing', message: 'Stock take Friday.', sentBy: admin });
  assert.equal(toStaff.recipients, staff.length);

  const toAll = await sendAnnouncement({ audience: 'all', title: 'Library closed', message: 'Closed for the holiday.', sentBy: admin });
  assert.equal(toAll.recipients, new Set([...students.map((s) => s.id), ...staff.map((s) => s.id)]).size);
});

test('digital upload accepts PDFs only and rejects oversize files', async () => {
  const pdf = { type: 'application/pdf', size: 1024, name: 'notes.pdf' };
  const uploaded = await uploadPdf(pdf, { maxMb: 25, resourceId: 'dig_test' });
  assert.equal(uploaded.mime, 'application/pdf');
  assert.equal(uploaded.storagePath, 'digital/dig_test/original.pdf');

  await assert.rejects(() => uploadPdf({ type: 'text/plain', size: 10, name: 'notes.txt' }), /PDF/i);
  await assert.rejects(
    () => uploadPdf({ type: 'application/pdf', size: 30 * 1024 * 1024, name: 'huge.pdf' }, { maxMb: 25 }),
    /limit is 25 MB/i
  );
  assert.equal(MAX_COVER_BYTES, 4 * 1024 * 1024);
});

test('CSV export quotes separators, quotes and newlines', () => {
  const csv = toCsv([
    { title: 'Things Fall Apart', author: 'Achebe, Chinua', note: 'He said "read" it' },
    { title: 'Line\nbreak', author: 'Test', note: '' }
  ], [
    { key: 'title', label: 'Title' },
    { key: 'author', label: 'Author' },
    { key: 'note', label: 'Note' }
  ]);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'Title,Author,Note');
  assert.ok(csv.includes('"Achebe, Chinua"'), 'commas are quoted');
  assert.ok(csv.includes('"He said ""read"" it"'), 'quotes are doubled');
  assert.ok(csv.includes('"Line\nbreak"'), 'newlines are quoted');
});

test('saving settings changes the policy used by circulation', async () => {
  const before = policyFromSettings(await getSettings());
  assert.equal(before.maxBooksPerStudent, DEFAULT_SETTINGS.maxBooksPerStudent);

  await saveSettings({
    maxBooksPerStudent: 5,
    loanDurationDays: 21,
    reservationLimit: 1,
    reservationHoldDays: 2,
    allowStudentSelfRegistration: false,
    injectedField: 'should be ignored'
  }, admin);

  const stored = await repo.get('settings', 'library');
  assert.equal(stored.maxBooksPerStudent, 5);
  assert.equal(stored.loanDurationDays, 21);
  assert.equal(stored.allowStudentSelfRegistration, false);
  assert.equal(stored.injectedField, undefined, 'unknown fields are not persisted');

  const policy = policyFromSettings(await getSettings(true));
  assert.equal(policy.maxBooksPerStudent, 5);
  assert.equal(policy.loanDurationDays, 21);
  assert.equal(policy.reservationLimit, 1);
  assert.equal(policy.reservationHoldDays, 2);

  // restore the school defaults for the rest of the suite
  await saveSettings({
    maxBooksPerStudent: DEFAULT_SETTINGS.maxBooksPerStudent,
    loanDurationDays: DEFAULT_SETTINGS.loanDurationDays,
    reservationLimit: DEFAULT_SETTINGS.reservationLimit,
    reservationHoldDays: DEFAULT_SETTINGS.reservationHoldDays,
    allowStudentSelfRegistration: true
  }, admin);
});

test('QR payloads and barcode labels round-trip', () => {
  const barcode = 'TSS-SCI-0002-03';
  const payload = copyPayload(barcode);
  assert.equal(payload, `${COPY_QR_PREFIX}${barcode}`);

  const fromQr = parseScanValue(payload);
  assert.equal(fromQr.barcode, barcode);
  assert.equal(fromQr.type, 'copy');

  const fromBarcode = parseScanValue(barcode);
  assert.equal(fromBarcode.barcode, barcode, 'bare barcode also accepted');
  assert.equal(fromBarcode.type, 'copy');

  const messy = parseScanValue('  tss-sci-0002-03  ');
  assert.equal(messy.barcode, barcode, 'scanner casing and spaces tolerated');

  assert.equal(parseScanValue('').type, 'unknown');
  assert.equal(parseScanValue('TSSLIB:UNKNOWN:123').type, 'unknown');
});

test('marking a copy lost takes it out of circulation and updates counters', async () => {
  const copies = await repo.list('bookCopies', { where: [['status', '==', 'available']] });
  const copy = copies[0];
  const bookBefore = await repo.get('books', copy.bookId);

  await setCopyCondition({ copyId: copy.id, status: 'lost', note: 'Not returned at end of term', actor: librarian });

  const updatedCopy = await repo.get('bookCopies', copy.id);
  assert.equal(updatedCopy.status, 'lost');
  const bookAfter = await repo.get('books', copy.bookId);
  assert.equal(bookAfter.availableCopies, bookBefore.availableCopies - 1);
  assert.ok(bookAfter.totalCopies >= bookAfter.availableCopies);

  // Restore so later tests see the seeded state.
  await setCopyCondition({ copyId: copy.id, status: 'available', note: 'Found on the shelf', actor: librarian });
});

test('month helpers used by the reports page', () => {
  const keys = recentMonthKeys(6, new Date('2026-03-15T00:00:00Z').getTime());
  assert.equal(keys.length, 6);
  assert.equal(keys[keys.length - 1], '2026-03');
  assert.deepEqual(keys, [...keys].sort(), 'keys are chronological');
  assert.match(monthLabel(keys[0]), /^[A-Z][a-z]{2} \d{2}$/, 'short month labels for chart axes');
  assert.equal(monthLabel('2026-03'), 'Mar 26');
});
