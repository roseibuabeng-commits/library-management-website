/**
 * Test bootstrap: provides the browser globals the app expects, backed by
 * fake-indexeddb, so the real local backend + services can be exercised in Node.
 */
import 'fake-indexeddb/auto';

if (!globalThis.localStorage) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
    key: (i) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size; }
  };
}

if (!globalThis.btoa) globalThis.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
if (!globalThis.atob) globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');

export async function resetDatabase() {
  const { getBackend } = await import('../assets/js/core/db.js');
  const backend = getBackend();
  await backend.reset();
  const { initDb } = await import('../assets/js/core/db.js');
  // force reseed by clearing the in-memory init promise through reset + seed
  const { buildSeedData } = await import('../assets/js/core/seed.js');
  const { hashPassword } = await import('../assets/js/core/password.js');
  const payload = buildSeedData(Date.now());
  await backend.loadSeed(payload);
  for (const account of payload.accounts) {
    const { salt, hash, iterations } = await hashPassword(account.password);
    await backend.putAccount({
      uid: account.uid, email: account.email, role: account.role, entity: account.entity,
      salt, hash, iterations, createdAt: Date.now()
    });
  }
  return backend;
}
