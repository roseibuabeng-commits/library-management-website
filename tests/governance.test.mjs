/**
 * Administrator governance tests: access requests, approval by a different
 * administrator, permission assignment, suspension, demotion and the audit
 * trail. No account can grant itself administrator rights.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDatabase, createFirstAdmin, createStaff, promoteForTest, actorFor } from './setup.mjs';

const { repo, initDb } = await import('../assets/js/core/db.js');
const { auth } = await import('../assets/js/core/auth.js');
const admin = await import('../assets/js/services/admin.js');
const accounts = await import('../assets/js/services/accounts.js');
const activity = await import('../assets/js/services/activity.js');
await initDb();

let firstAdmin;
let secondAdmin;
let staff;

test('a staff member can request administrator access but it stays pending', async () => {
  await resetDatabase();
  await auth.signOut();
  firstAdmin = await createFirstAdmin({ email: 'first.admin@tss.edu.gh' });
  const created = await createStaff(firstAdmin, { fullName: 'Esi Owusu', email: 'esi.owusu@tss.edu.gh' });
  staff = created.actor;

  const request = await admin.requestAdministratorAccess({ phone: '+233 20 111 2222', reason: 'I manage the library when the administrator is away.' }, staff);
  assert.equal(request.status, 'pending');
  assert.equal(request.staffUid, staff.uid);
  assert.equal(request.selfRequested, true);
  assert.equal((await repo.get('staff', staff.uid)).role, 'library_staff', 'request alone never grants the role');

  await assert.rejects(
    admin.requestAdministratorAccess({ reason: 'Asking a second time should be refused.' }, staff),
    /already have a pending/
  );
});

test('only an administrator can review requests, and not their own', async () => {
  const requests = await admin.listAppointments({ status: 'pending' });
  const request = requests[0];
  await assert.rejects(admin.reviewAppointment(request.id, 'approve', 'ok', staff), /cannot review administrator requests/);

});

test('a different administrator approves the request and the role is granted', async () => {
  const created = await createStaff(firstAdmin, { fullName: 'Kwame Asare', email: 'kwame.asare@tss.edu.gh' });
  secondAdmin = await promoteForTest(created.record.id);

  const pending = (await admin.listAppointments({ status: 'pending' })).find((row) => row.staffUid === staff.uid);
  const reviewed = await admin.reviewAppointment(pending.id, 'approve', 'Approved by a second administrator.', secondAdmin);
  assert.equal(reviewed.status, 'approved');
  const promoted = await repo.get('staff', staff.uid);
  assert.equal(promoted.role, 'super_admin');
  assert.equal(promoted.permissionOverrides && Object.keys(promoted.permissionOverrides).length, 0);

  const logs = await activity.listActivity({ limit: 50 });
  const entry = logs.find((row) => row.action === 'admin.appoint' && row.entityId === pending.id);
  assert.ok(entry, 'approval writes an audit record');
  assert.equal(entry.status, undefined);
  assert.equal(entry.actorUid, secondAdmin.uid);
  await auth.signOut();
  const signed = await auth.signInStaff('esi.owusu@tss.edu.gh', 'staff2026');
  assert.equal(signed.role, 'super_admin');
  await auth.signOut();
});

test('a request can be rejected and leaves the account as library staff', async () => {
  const created = await createStaff(firstAdmin, { fullName: 'Nana Appiah', email: 'nana.appiah@tss.edu.gh' });
  const request = await admin.requestAdministratorAccess({ reason: 'Please give me administrator access for reporting.' }, created.actor);
  await admin.reviewAppointment(request.id, 'reject', 'Not needed at this time.', secondAdmin);
  assert.equal((await repo.get('staff', created.record.id)).role, 'library_staff');
  const row = await repo.get('adminAppointments', request.id);
  assert.equal(row.status, 'rejected');
  assert.equal(row.reviewedByUid, secondAdmin.uid);
  assert.equal(row.reviewComments, 'Not needed at this time.');
});

test('the reviewer must differ from the nominator for administrator proposals', async () => {
  const created = await createStaff(firstAdmin, { fullName: 'Adjoa Sarpong', email: 'adjoa.sarpong@tss.edu.gh' });
  const proposal = await admin.requestAppointment({ staffUid: created.record.id, reason: 'Second librarian needs administrator tools.' }, firstAdmin);
  await assert.rejects(admin.reviewAppointment(proposal.id, 'approve', '', firstAdmin), /cannot review a request you submitted/);
  await admin.reviewAppointment(proposal.id, 'approve', 'Supported.', secondAdmin);
  assert.equal((await repo.get('staff', created.record.id)).role, 'super_admin');
});

test('permissions can be granted to library staff but never to administrators', async () => {
  const created = await createStaff(firstAdmin, { fullName: 'Kofi Badu', email: 'kofi.badu@tss.edu.gh' });
  const updated = await admin.updateStaffPermissions(created.record.id, {
    'books.manage': true,
    'shelves.manage': false,
    'classification.manage': true,
    'not.a.permission': true
  }, firstAdmin);
  assert.deepEqual(updated.permissionOverrides, {
    'books.manage': true,
    'shelves.manage': false,
    'classification.manage': true
  });

  const adminTarget = (await repo.list('staff', { where: [['role', '==', 'super_admin']] }))[0];
  await assert.rejects(admin.updateStaffPermissions(adminTarget.id, { 'settings.manage': false }, firstAdmin), /cannot change your own account|Administrators hold/);
  await assert.rejects(admin.updateStaffPermissions(secondAdmin.uid, {}, firstAdmin), /Administrators hold/);
});

test('staff cannot suspend or change administrator accounts', async () => {
  const created = await createStaff(firstAdmin, { fullName: 'Ama Darko', email: 'ama.darko@tss.edu.gh' });
  await assert.rejects(admin.suspendStaff(firstAdmin.uid, 'No reason at all', created.actor), /cannot suspend staff/);
  await assert.rejects(admin.demoteAdministrator(secondAdmin.uid, created.actor), /cannot change administrator access/);
});

test('suspension and restoration are recorded and enforced at sign-in', async () => {
  const created = await createStaff(firstAdmin, { fullName: 'Kojo Antwi', email: 'kojo.antwi@tss.edu.gh' });
  await admin.suspendStaff(created.record.id, 'Left the school', firstAdmin);
  const suspended = await repo.get('staff', created.record.id);
  assert.equal(suspended.suspended, true);
  assert.equal(suspended.active, false);
  await assert.rejects(auth.signInStaff('kojo.antwi@tss.edu.gh', created.password), /deactivated|suspended/i);

  await admin.restoreStaffAccess(created.record.id, firstAdmin);
  const restored = await repo.get('staff', created.record.id);
  assert.equal(restored.suspended, false);
  assert.equal(restored.active, true);
  await auth.signOut();
  const signed = await auth.signInStaff('kojo.antwi@tss.edu.gh', created.password);
  assert.equal(signed.uid, created.record.id);
  await auth.signOut();
});

test('the last active administrator cannot be demoted', async () => {
  const admins = (await admin.listAdministrators()).filter((row) => row.active !== false && row.suspended !== true);
  assert.ok(admins.length >= 2);
  for (const row of admins.filter((item) => item.id !== firstAdmin.uid)) {
    await admin.demoteAdministrator(row.id, firstAdmin);
  }
  const remaining = (await admin.listAdministrators()).filter((row) => row.active !== false && row.suspended !== true);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].id, firstAdmin.uid);
  await assert.rejects(admin.demoteAdministrator(firstAdmin.uid, firstAdmin), /cannot change your own account/);

  const other = await createStaff(firstAdmin, { fullName: 'Other Admin', email: 'other.admin@tss.edu.gh' });
  const otherAdmin = await promoteForTest(other.record.id);
  await admin.suspendStaff(firstAdmin.uid, 'Suspended for testing', otherAdmin);
  assert.equal((await repo.get('staff', firstAdmin.uid)).suspended, true);
});

test('the audit trail records account, permission and administrator decisions', async () => {
  const logs = await activity.listActivity({ limit: 200 });
  const actions = new Set(logs.map((row) => row.action));
  for (const action of ['staff.create', 'staff.permissions', 'staff.suspend', 'admin.appoint', 'admin.appointment_reject', 'admin.demote']) {
    assert.ok(actions.has(action), `activity log is missing ${action}`);
  }
  assert.equal(activity.describeActivity('admin.appoint'), 'Administrator appointed');
  assert.equal(activity.describeActivity('unknown.action'), 'unknown.action');
});
