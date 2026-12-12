/**
 * Governance tests — approval centre, administrator appointments, staff
 * permissions and support tickets, exercised against the real demo services.
 * Run with: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { initDb, repo } = await import('../assets/js/core/db.js');
const auth = (await import('../assets/js/core/auth.js')).auth;
const approvals = await import('../assets/js/services/approvals.js');
const adminSvc = await import('../assets/js/services/admin.js');
const supportSvc = await import('../assets/js/services/support.js');
const settingsSvc = await import('../assets/js/services/settings.js');
const booksSvc = await import('../assets/js/services/books.js');

await initDb();

const admin = { uid: 'stf_akosua', name: 'Mrs. Akosua Boateng', role: 'super_admin' };
const librarian = { uid: 'stf_kwame', name: 'Mr. Kwame Asare', role: 'librarian' };
const deskStaff = { uid: 'stf_efua', name: 'Ms. Efua Danso', role: 'library_staff' };
const student = { uid: 'stu_ama', name: 'Ama Serwaa', role: 'student' };

test('staff change request is queued, then applied on administrator approval', async () => {
  const books = await repo.list('books', {});
  const book = books.find((b) => b.status !== 'archived');
  const original = book.title;

  const outcome = await approvals.submitChange({
    type: 'book.update',
    targetId: book.id,
    targetLabel: book.title,
    before: book,
    proposed: { patch: { title: `${book.title} (Revised)` } },
    reason: 'Correct the title printed on the new edition.',
    actor: librarian
  });
  assert.equal(outcome.applied, false, 'librarian goes through approval');
  assert.equal(outcome.request.status, 'pending');
  assert.equal((await repo.get('books', book.id)).title, original, 'book is untouched while pending');

  const applied = await approvals.approveRequest(outcome.request.id, admin, 'Checked against the new edition.');
  assert.equal(applied.request.status, 'approved');
  assert.equal((await repo.get('books', book.id)).title, `${original} (Revised)`);
});

test('rejection requires a comment and leaves the record unchanged', async () => {
  const book = (await repo.list('books', {}))[0];
  const request = await approvals.submitChange({
    type: 'book.update', targetId: book.id, targetLabel: book.title, before: book,
    proposed: { patch: { category: 'Fiction' } },
    reason: 'Move this title into the fiction section.', actor: librarian
  });
  await assert.rejects(() => approvals.rejectRequest(request.request.id, admin, ''), /reason/i);
  const rejected = await approvals.rejectRequest(request.request.id, admin, 'It already sits in the right section.');
  assert.equal(rejected.request.status, 'rejected');
  assert.equal((await repo.get('books', book.id)).category, book.category);
});

test('nobody can review their own request', async () => {
  const book = (await repo.list('books', {}))[1];
  const selfRequest = {
    id: 'req_self_review', type: 'book.update', targetId: book.id, targetLabel: book.title,
    before: book, proposed: { patch: { description: 'Test' } }, reason: 'Self review attempt',
    status: 'pending', requestedByUid: admin.uid, requestedByName: admin.name,
    requestedByRole: admin.role, createdAt: Date.now(), responses: []
  };
  await repo.create('changeRequests', selfRequest, selfRequest.id);
  await assert.rejects(() => approvals.approveRequest(selfRequest.id, admin), /your own request/i);
});

test('only reviewers can approve; desk staff cannot', async () => {
  const book = (await repo.list('books', {}))[2];
  const request = await approvals.submitChange({
    type: 'book.update', targetId: book.id, targetLabel: book.title, before: book,
    proposed: { patch: { description: 'Updated blurb' } },
    reason: 'The blurb is out of date.', actor: librarian
  });
  assert.equal(approvals.canReview(deskStaff), false);
  await assert.rejects(() => approvals.approveRequest(request.request.id, deskStaff), /administrator/i);
  await approvals.cancelRequest(request.request.id, librarian);
  assert.equal((await repo.get('changeRequests', request.request.id)).status, 'cancelled');
});

test('approval rules can be switched off per action', async () => {
  await settingsSvc.saveSettings({ approvalRequiredFor: { bookAdd: false, bookEdit: true } }, admin);
  assert.equal(await approvals.approvalNeeded(librarian, 'bookAdd'), false);
  assert.equal(await approvals.approvalNeeded(librarian, 'bookEdit'), true);
  assert.equal(await approvals.approvalNeeded(admin, 'bookEdit'), false, 'administrators always apply directly');
  await settingsSvc.saveSettings({ approvalRequiredFor: { bookAdd: true, bookEdit: true } }, admin);
});

test('administrator appointment needs a second administrator', async () => {
  await repo.update('staff', 'stf_efua', { permissionOverrides: {} });
  const appointment = await adminSvc.requestAppointment(
    { staffUid: deskStaff.uid, reason: 'Needed to cover approvals during examinations.' },
    admin
  );
  assert.equal(appointment.status, 'pending');
  await assert.rejects(
    () => adminSvc.reviewAppointment(appointment.id, 'approve', '', admin),
    /nominated|your own appointment/i
  );

  // A second, already-active administrator must approve.
  await repo.update('staff', 'stf_kwame', { role: 'super_admin' });
  const secondAdmin = { uid: librarian.uid, name: librarian.name, role: 'super_admin' };
  const decided = await adminSvc.reviewAppointment(appointment.id, 'approve', 'Approved for exam cover.', secondAdmin);
  assert.equal(decided.status, 'approved');
  const promoted = await repo.get('staff', deskStaff.uid);
  assert.equal(promoted.role, 'super_admin');

  await repo.update('staff', 'stf_kwame', { role: 'librarian' });
  await repo.update('staff', 'stf_efua', { role: 'library_staff' });
});

test('the last administrator cannot be demoted', async () => {
  const count = await adminSvc.activeAdministratorCount();
  assert.ok(count >= 1);
  await assert.rejects(() => adminSvc.demoteAdministrator(admin.uid, admin), /your own|last/i);
});

test('per-account permissions are stored as overrides', async () => {
  await repo.update('staff', 'stf_efua', { role: 'library_staff', permissionOverrides: {} });
  await adminSvc.updateStaffPermissions(deskStaff.uid, { 'support.manage': true }, admin);
  const updated = await repo.get('staff', 'stf_efua');
  assert.equal(updated.permissionOverrides['support.manage'], true);
  await adminSvc.updateStaffPermissions(deskStaff.uid, { 'support.manage': false }, admin);
  assert.equal((await repo.get('staff', 'stf_efua')).permissionOverrides['support.manage'], false);
});

test('a student ticket is numbered, private and resolvable', async () => {
  const before = await supportSvc.ticketCounts();
  const ticket = await supportSvc.createTicket({
    fullName: 'Ama Serwaa', identifier: 'TSS2024001', email: 'ama.serwaa@tss.edu.gh',
    phone: '+233 24 000 0000', role: 'Student', category: 'Borrowing & returns',
    title: 'Returned book still shows on my account',
    description: 'I returned the book on Monday but it still appears in my active loans.'
  }, student);
  assert.match(ticket.ticketNumber, /^TSS-SUP-\d{4}-\d{4}$/);
  assert.equal(ticket.status, 'pending', 'new tickets start pending');

  const mine = await supportSvc.listTickets({ mineUid: student.uid });
  assert.ok(mine.some((row) => row.id === ticket.id), 'student sees their own ticket');
  const mineCounts = await supportSvc.ticketCounts(student.uid);
  assert.equal(mineCounts.total, mine.length, 'counts are scoped to the student');

  const afterAdmin = await supportSvc.ticketCounts();
  assert.ok(afterAdmin.total >= before.total, 'support team sees every ticket');

  // The reporter can reply, but cannot change the status.
  await supportSvc.addTicketResponse(ticket.id, 'The copy was handed to the desk on Monday afternoon.', student);
  await assert.rejects(() => supportSvc.updateTicketStatus(ticket.id, 'resolved', student), /support team/i);

  const resolved = await supportSvc.updateTicketStatus(ticket.id, 'resolved', admin, 'Counter corrected; book is on the shelf.');
  assert.equal(resolved.status, 'resolved');
  assert.ok(resolved.resolvedAt, 'resolution timestamp recorded');
  assert.ok(resolved.responses.length >= 2, 'conversation keeps both replies');
});

test('support tickets reject invalid input', async () => {
  await assert.rejects(
    () => supportSvc.createTicket({ category: 'Other', title: 'Hi', description: 'Too short' }, student),
    /at least 5/i
  );
  await assert.rejects(
    () => supportSvc.createTicket({ category: 'Other', title: 'Valid title', description: 'short' }, student),
    /20 characters/i
  );
});

test('book creation still produces copies and counters after the schema upgrade', async () => {
  const result = await booksSvc.createBook({
    title: 'Governance Test Title', author: 'TSS Library', isbn: '9780000000001',
    category: 'General', subject: 'General Knowledge', shelfId: 'shelf_general',
    bookCode: 'GTT1', description: 'Temporary record created by the test suite.'
  }, admin, { copies: 2, condition: 'good' });
  assert.equal(result.copies.length, 2);
  assert.equal((await repo.get('books', result.book.id)).totalCopies, 2);
  await booksSvc.archiveBook(result.book.id, admin);
  assert.equal((await repo.get('books', result.book.id)).status, 'archived');
  await booksSvc.restoreBook(result.book.id, admin);
});

void auth;

test('both portals expose the new governance and support routes', async () => {
  const { staffRoutes } = await import('../assets/js/views/staff/index.js');
  const { studentRoutes } = await import('../assets/js/views/student/index.js');
  const staffPaths = staffRoutes.map((route) => route.path);
  for (const expected of ['approvals', 'classification', 'support', 'staff', 'settings']) {
    assert.ok(staffPaths.includes(expected), `staff route table has ${expected}`);
  }
  assert.ok(studentRoutes.some((route) => route.path === 'support'), 'students have a support route');
  const approvalsRoute = staffRoutes.find((route) => route.path === 'approvals');
  assert.equal(approvalsRoute.permission, 'approvals.submit');
  const settingsRoute = staffRoutes.find((route) => route.path === 'settings');
  assert.equal(settingsRoute.permission, 'settings.view');
});

test('a staff member can request administrator access without being promoted', async () => {
  await repo.update('staff', deskStaff.uid, { role: 'library_staff', active: true, suspended: false });
  const request = await adminSvc.requestAdministratorAccess(
    { phone: '+233 24 111 2222', reason: 'I cover the library desk on Saturdays and need to approve staff changes.' },
    deskStaff
  );
  assert.equal(request.status, 'pending');
  assert.equal(request.selfRequested, true);
  assert.equal(request.staffUid, deskStaff.uid);
  assert.equal((await repo.get('staff', deskStaff.uid)).role, 'library_staff', 'the role is unchanged while pending');

  await assert.rejects(
    () => adminSvc.requestAdministratorAccess({ reason: 'A second request while the first is pending.' }, deskStaff),
    /pending/i
  );
  await assert.rejects(
    () => adminSvc.reviewAppointment(request.id, 'approve', 'Self approval attempt.', deskStaff),
    /administrator|permission/i
  );
  await assert.rejects(
    () => adminSvc.requestAdministratorAccess({ reason: 'Administrators do not need to request access.' }, admin),
    /already an administrator/i
  );
  await assert.rejects(
    () => adminSvc.requestAdministratorAccess({ reason: 'short' }, deskStaff),
    /at least 8/i
  );
});

test('only a different administrator can approve an access request, and the decision is audited', async () => {
  const pending = (await adminSvc.listAppointments({ status: 'pending' }))
    .find((row) => row.staffUid === deskStaff.uid && row.selfRequested);
  assert.ok(pending, 'the pending self-request exists');

  await repo.update('staff', librarian.uid, { role: 'super_admin' });
  const secondAdmin = { uid: librarian.uid, name: librarian.name, role: 'super_admin' };
  const approved = await adminSvc.reviewAppointment(pending.id, 'approve', 'Approved — Saturday cover confirmed.', secondAdmin);
  assert.equal(approved.status, 'approved');
  assert.equal(approved.reviewedByUid, secondAdmin.uid);
  assert.equal((await repo.get('staff', deskStaff.uid)).role, 'super_admin');

  const mine = await adminSvc.listMyAdministratorRequests(deskStaff.uid);
  assert.ok(mine.some((row) => row.id === pending.id && row.status === 'approved'));

  await adminSvc.demoteAdministrator(deskStaff.uid, secondAdmin);
  await repo.update('staff', librarian.uid, { role: 'librarian' });
});

test('library information is recorded manually and saved', async () => {
  assert.equal(settingsSvc.DEFAULT_SETTINGS.schoolName, '', 'school name is not pre-filled');
  assert.equal(settingsSvc.DEFAULT_SETTINGS.libraryName, '', 'library name is not pre-filled');
  assert.equal(settingsSvc.DEFAULT_SETTINGS.email, '', 'contact email is not pre-filled');
  assert.equal(settingsSvc.DEFAULT_SETTINGS.librarianName, '', 'librarian name is not pre-filled');
  assert.equal(settingsSvc.DEFAULT_SETTINGS.shelfCount, null, 'shelf count is not pre-filled');
  assert.equal(settingsSvc.DEFAULT_SETTINGS.address, '', 'location is not pre-filled');
  assert.equal(settingsSvc.DEFAULT_SETTINGS.weeklyOpeningHours, '', 'opening hours are not pre-filled');

  await settingsSvc.saveSettings({
    librarianName: 'Ms. Adjoa Mensah',
    shelfCount: 7,
    address: 'Block C, Tema Secondary School, Community 11, Tema',
    weeklyOpeningHours: 'Monday – Friday, 7:30 am – 4:30 pm',
    libraryNotes: 'Six subject shelves and one reference shelf.'
  }, admin);
  const saved = await settingsSvc.getSettings(true);
  assert.equal(saved.librarianName, 'Ms. Adjoa Mensah');
  assert.equal(saved.shelfCount, 7);
  assert.equal(saved.address, 'Block C, Tema Secondary School, Community 11, Tema');
  assert.equal(saved.weeklyOpeningHours, 'Monday – Friday, 7:30 am – 4:30 pm');
  assert.equal(saved.libraryNotes, 'Six subject shelves and one reference shelf.');
});
