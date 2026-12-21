/**
 * Offline service tests: first-administrator setup, local sign-in, shelves,
 * books and copies, categories, library information, staff accounts and the
 * backup/restore round trip. Everything runs against fake IndexedDB.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDatabase, createFirstAdmin, createStaff, promoteForTest } from './setup.mjs';

const { repo, exportBackup, importBackup, resetLocalData, getBackend } = await import('../assets/js/core/db.js');
const { auth } = await import('../assets/js/core/auth.js');
await import('../assets/js/core/db.js').then((m) => m.initDb());

const shelves = await import('../assets/js/services/shelves.js');
const books = await import('../assets/js/services/books.js');
const settings = await import('../assets/js/services/settings.js');
const accounts = await import('../assets/js/services/accounts.js');
const setup = await import('../assets/js/services/setup.js');

let admin;

test('a fresh database has no accounts and requires first-administrator setup', async () => {
  await resetDatabase();
  await auth.signOut();
  const status = await setup.administratorSetupStatus();
  assert.equal(status.needsSetup, true);
  assert.equal((await repo.list('staff', {})).length, 0);
  assert.equal((await repo.list('books', {})).length, 0);
  assert.equal((await getBackend().listAccounts()).length, 0);
});

test('the first administrator is created with the supplied credentials', async () => {
  admin = await createFirstAdmin();
  assert.equal(admin.role, 'super_admin');
  const status = await setup.administratorSetupStatus();
  assert.equal(status.needsSetup, false);
  await assert.rejects(
    setup.createInitialAdministrator({ fullName: 'Second Admin', email: 'second@tss.edu.gh', password: 'admin2026' }),
    /already has an administrator/
  );
});

test('local sign-in accepts the right password and rejects the wrong one', async () => {
  await auth.signOut();
  const user = await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');
  assert.equal(user.role, 'super_admin');
  assert.equal(user.name, 'Akosua Boateng');
  await auth.signOut();
  await assert.rejects(auth.signInStaff('akosua.boateng@tss.edu.gh', 'wrong-password'), /incorrect/i);
  await assert.rejects(auth.signInStaff('missing@tss.edu.gh', 'admin2026'), /No staff account/);
});

test('shelves are created with unique codes and locations', async () => {
  const shelf = await shelves.createShelf({ name: 'Mathematics', code: 'MAT', location: 'Bay C, Shelf 5', description: 'Maths titles', capacity: 120 }, admin);
  assert.equal(shelf.code, 'MAT');
  await assert.rejects(shelves.createShelf({ name: 'Maths again', code: 'MAT', location: 'Elsewhere' }, admin), /already in use/);
  await assert.rejects(shelves.createShelf({ name: 'Bad code', code: '1234', location: 'x' }, admin), /2.5 letters/);
  const list = await shelves.listShelves({ includeArchived: false });
  assert.equal(list.length, 1);
  await shelves.updateShelf(shelf.id, { location: 'Bay C, Shelf 6' }, admin);
  assert.equal((await shelves.getShelf(shelf.id)).location, 'Bay C, Shelf 6');
});

test('a book and its physical copies are recorded with live counters', async () => {
  const shelf = (await shelves.listShelves())[0];
  const { book, copies } = await books.createBook({
    title: 'Core Mathematics for SHS',
    author: 'A. K. Adjei',
    isbn: '9789988000001',
    category: 'Mathematics',
    subject: 'Mathematics',
    shelfId: shelf.id,
    shelfLocation: 'Bay C, Shelf 6, Row 2'
  }, admin, { copies: 3, condition: 'good' });

  assert.equal(copies.length, 3);
  assert.equal(book.totalCopies, 3);
  assert.equal(book.availableCopies, 3);
  assert.equal(book.unavailableCopies, 0);
  assert.match(copies[0].barcode, /^TSS-MAT-\d{4}-01$/);
  assert.ok(copies.every((copy) => copy.status === 'available'));
  assert.equal((await repo.list('bookCopies', {})).length, 3);
});

test('changing a copy status updates the cached book counters', async () => {
  const book = (await books.listBooks())[0];
  const copy = (await books.listCopies(book.id))[0];
  await books.updateCopy(copy.id, { status: 'damaged', notes: 'Torn pages' }, admin);
  await books.syncBookCounters(book.id);
  const updated = await books.getBook(book.id);
  assert.equal(updated.availableCopies, 2);
  assert.equal(updated.unavailableCopies, 1);
  assert.equal(updated.totalCopies, 3);
  await assert.rejects(books.updateCopy(copy.id, { status: 'borrowed' }, admin), /valid inventory status/);
});

test('adding copies keeps barcodes unique and totals correct', async () => {
  const book = (await books.listBooks())[0];
  const added = await books.addCopies(book.id, 2, admin, { condition: 'new' });
  assert.equal(added.length, 2);
  const all = await repo.list('bookCopies', {});
  assert.equal(new Set(all.map((copy) => copy.barcode)).size, all.length);
  const refreshed = await books.getBook(book.id);
  assert.equal(refreshed.totalCopies, 5);
  assert.equal(refreshed.availableCopies, 4);
});

test('book search and filters work over local records', async () => {
  const all = await books.listBooks();
  assert.equal(books.filterBooks(all, { q: 'mathematics' }).length, 1);
  assert.equal(books.filterBooks(all, { category: 'Mathematics' }).length, 1);
  assert.equal(books.filterBooks(all, { availability: 'available' }).length, 1);
  assert.equal(books.filterBooks(all, { q: 'nothing matches this' }).length, 0);
});

test('the seven required categories are offered and can be persisted', async () => {
  const expected = [
    'Mathematics', 'Science', 'English & Literature', 'Dictionaries & Reference',
    'Atlas & Geography', 'Newspapers & General Knowledge', 'Other'
  ];
  for (const category of expected) assert.ok(books.DEFAULT_CATEGORIES.includes(category), `missing category ${category}`);
  const book = (await books.listBooks())[0];
  await books.updateBook(book.id, { category: 'Science', subject: 'Physics', academicLevel: 'SHS 2', readingPurpose: 'Core textbook' }, admin);
  const updated = await books.getBook(book.id);
  assert.equal(updated.category, 'Science');
  assert.equal(updated.subject, 'Physics');
});

test('archiving and deleting titles behave as documented', async () => {
  const book = (await books.listBooks())[0];
  await books.archiveBook(book.id, admin);
  assert.equal((await books.getBook(book.id)).status, 'archived');
  await books.restoreBook(book.id, admin);
  assert.equal((await books.getBook(book.id)).status, 'active');

  const extra = await books.createBook({ title: 'Temporary title', author: 'Test Author', category: 'Other', subject: 'General Knowledge', shelfId: book.shelfId }, admin, { copies: 1 });
  await books.deleteBookRecord(extra.book.id, admin);
  assert.equal(await books.getBook(extra.book.id), null);
  assert.equal((await repo.list('bookCopies', { where: [['bookId', '==', extra.book.id]] })).length, 0);
  const shelf = (await shelves.listShelves())[0];
  await books.createBook({ title: 'Staff cannot delete', author: 'Test Author', category: 'Other', subject: 'General Knowledge', shelfId: shelf.id }, admin, { copies: 1 });
  const target = (await books.listBooks()).find((row) => row.title === 'Staff cannot delete');
  const staff = await createStaff(admin, { fullName: 'Deleter Staff' });
  await assert.rejects(books.deleteBookRecord(target.id, staff.actor), /Only an administrator/);
});

test('library information starts blank and saves the administrator entries', async () => {
  const blank = await settings.getSettings(true);
  assert.equal(blank.schoolName, '');
  assert.equal(blank.libraryName, '');
  assert.equal(blank.shelfCount, null);
  assert.equal(blank.email, 'tsslibrarymanagement@gmail.com');
  await settings.saveSettings({
    schoolName: 'Tema Secondary School',
    libraryName: 'TSS Main Library',
    librarianName: 'Akosua Boateng',
    email: 'tsslibrarymanagement@gmail.com',
    address: 'Tema Community 1',
    shelfCount: 12,
    weeklyOpeningHours: 'Monday to Friday, 7:30 am to 5:00 pm'
  }, admin);
  const saved = await settings.getSettings(true);
  assert.equal(saved.schoolName, 'Tema Secondary School');
  assert.equal(saved.libraryName, 'TSS Main Library');
  assert.equal(saved.shelfCount, 12);
  assert.equal(saved.email, 'tsslibrarymanagement@gmail.com');
  const staff = await createStaff(admin, { fullName: 'Settings Reader' });
  await assert.rejects(settings.saveSettings({ libraryName: 'Hacked' }, staff.actor), /Only an administrator/);
});

test('staff accounts are created with the Library Staff role and can sign in', async () => {
  const { record, actor, password } = await createStaff(admin, { fullName: 'Yaw Mensah', email: 'yaw.mensah@tss.edu.gh' });
  assert.equal(record.role, 'library_staff');
  assert.match(record.staffId, /^TSS-LIB-\d{3}$/);
  await assert.rejects(accounts.createStaffAccount({ fullName: 'Duplicate', email: 'yaw.mensah@tss.edu.gh', password: 'other2026' }, admin), /already/);
  await auth.signOut();
  const signedIn = await auth.signInStaff('yaw.mensah@tss.edu.gh', password);
  assert.equal(signedIn.role, 'library_staff');
  await auth.signOut();
  await accounts.setStaffActive(actor.uid, false, admin);
  await assert.rejects(auth.signInStaff('yaw.mensah@tss.edu.gh', password), /deactivated|disabled/i);
});

test('password reset changes the stored hash and the new password works', async () => {
  const target = (await repo.list('staff', { where: [['email', '==', 'yaw.mensah@tss.edu.gh']] }))[0];
  await accounts.setStaffActive(target.id, true, admin);
  await accounts.resetLocalPassword(target.id, 'NewPass2026', admin);
  await auth.signOut();
  await assert.rejects(auth.signInStaff('yaw.mensah@tss.edu.gh', 'staff2026'), /incorrect/i);
  const user = await auth.signInStaff('yaw.mensah@tss.edu.gh', 'NewPass2026');
  assert.equal(user.uid, target.id);
  await auth.signOut();
});

test('the only administrator cannot be suspended or demoted', async () => {
  const admins = await repo.list('staff', { where: [['role', '==', 'super_admin']] });
  assert.equal(admins.length, 1);
  await assert.rejects(accounts.setStaffActive(admins[0].id, false, admin), /At least one active administrator/);
});

test('backup export includes accounts and restore replaces the local database', async () => {
  const snapshot = await exportBackup();
  assert.equal(snapshot.application, 'TSS Library Inventory');
  assert.equal(snapshot.formatVersion, 1);
  assert.ok(Array.isArray(snapshot.accounts));
  assert.ok(snapshot.accounts.length >= 2);
  assert.ok(snapshot.collections.books.length >= 1);

  const bookIds = snapshot.collections.books.map((book) => book.id);
  await repo.remove('books', bookIds[0]);
  await resetLocalData();
  assert.equal((await repo.list('books', {})).length, 0);
  await importBackup(snapshot);
  assert.equal((await repo.list('books', {})).length, snapshot.collections.books.length);
  assert.equal((await getBackend().listAccounts()).length, snapshot.accounts.length);

  const secondBook = await books.createBook({ title: 'Not in backup', author: 'Someone', category: 'Other', subject: 'General Knowledge', shelfId: snapshot.collections.shelves[0].id }, admin, { copies: 1 });
  await importBackup(snapshot);
  assert.equal(await books.getBook(secondBook.book.id), null, 'restore removes records added after the backup');
});

test('an invalid backup file is rejected', async () => {
  await assert.rejects(importBackup({ hello: 'world' }), /not a TSS Library backup/);
  await assert.rejects(importBackup({ application: 'Something Else', collections: {} }), /different application/);
});
