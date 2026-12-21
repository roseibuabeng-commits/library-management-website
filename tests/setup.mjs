/**
 * Test bootstrap: browser globals expected by the offline app, fake IndexedDB,
 * and helpers that start every suite from a genuinely empty library.
 */
import 'fake-indexeddb/auto';

if (!globalThis.localStorage) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
    key: (index) => Array.from(store.keys())[index] ?? null,
    get length() { return store.size; }
  };
}

if (!globalThis.btoa) globalThis.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
if (!globalThis.atob) globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');

/** Clear every local record, account and setting; leaves the empty seed marker. */
export async function resetDatabase() {
  const { initDb, getBackend } = await import('../assets/js/core/db.js');
  const { buildSeedData } = await import('../assets/js/core/seed.js');
  await initDb();
  const backend = getBackend();
  await backend.reset();
  await backend.loadSeed(buildSeedData(Date.now()));
  return backend;
}

/** Create the first administrator through the real setup service. */
export async function createFirstAdmin(overrides = {}) {
  const { createInitialAdministrator } = await import('../assets/js/services/setup.js');
  const input = {
    fullName: 'Akosua Boateng',
    email: 'akosua.boateng@tss.edu.gh',
    phone: '+233 24 000 0001',
    password: 'admin2026',
    ...overrides
  };
  const result = await createInitialAdministrator(input);
  return actorFor(result.uid);
}

/** Build the actor object the services expect from a staff record. */
export async function actorFor(uid) {
  const { repo } = await import('../assets/js/core/db.js');
  const staff = await repo.get('staff', uid);
  if (!staff) throw new Error(`Test fixture: staff ${uid} not found`);
  return {
    uid: staff.id,
    name: staff.fullName,
    email: staff.email,
    role: staff.role,
    fullName: staff.fullName,
    profile: staff,
    permissionOverrides: staff.permissionOverrides || null
  };
}

/** Create a library-staff account through the real service. */
export async function createStaff(admin, overrides = {}) {
  const { createStaffAccount } = await import('../assets/js/services/accounts.js');
  const input = {
    fullName: 'Yaw Mensah',
    email: `staff${Math.random().toString(36).slice(2, 8)}@tss.edu.gh`,
    password: 'staff2026',
    ...overrides
  };
  const record = await createStaffAccount(input, admin);
  return { record, actor: await actorFor(record.id), password: input.password };
}

/**
 * Test-only fixture: turn an existing library-staff account into a second
 * administrator so approval rules (which require a different reviewer) can be
 * exercised. The application itself only grants the role through approval.
 */
export async function promoteForTest(staffUid) {
  const { repo, getBackend } = await import('../assets/js/core/db.js');
  await repo.update('staff', staffUid, { role: 'super_admin', permissionOverrides: {} });
  const backend = getBackend();
  const account = await backend.getAccount(staffUid);
  if (account) await backend.putAccount({ ...account, role: 'super_admin' });
  return actorFor(staffUid);
}
