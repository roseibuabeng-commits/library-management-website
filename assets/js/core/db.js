/**
 * Offline database facade.
 * ---------------------------------------------------------------------------
 * The application uses IndexedDB only. There is no cloud database, external API
 * or online authentication anywhere in this build.
 * Everything above this file talks to `repo`, and all of it lives on the
 * computer running the application.
 */
import { LocalBackend } from './backends/local.js';
import { buildSeedData } from './seed.js';
import { hashPassword } from './password.js';
import { now } from './util.js';

const LISTENERS = new Set();
let backend = null;
let initPromise = null;

export function onDataChange(handler) {
  LISTENERS.add(handler);
  return () => LISTENERS.delete(handler);
}

function emit(meta) {
  for (const handler of LISTENERS) {
    try {
      handler(meta);
    } catch (err) {
      console.error('[tss] data-change listener failed', err);
    }
  }
}

export const mode = 'local';
export const isDemoMode = false;
export const isOffline = true;

export function getBackend() {
  if (!backend) throw new Error('The local database is not ready yet.');
  return backend;
}

async function seedLocalBackend(local) {
  const payload = buildSeedData(now());
  await local.loadSeed(payload);
  for (const account of payload.accounts || []) {
    const { salt, hash, iterations } = await hashPassword(account.password);
    await local.putAccount({
      uid: account.uid,
      email: account.email,
      role: account.role,
      entity: account.entity,
      salt,
      hash,
      iterations,
      createdAt: now()
    });
  }
  return payload;
}

export function initDb() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    backend = new LocalBackend();
    await backend.init();
    if (!(await backend.isSeeded())) {
      await seedLocalBackend(backend);
    }
    return backend;
  })().catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

/** Repository contract used by every service and view. */
export const repo = {
  get mode() {
    return 'local';
  },
  get: (coll, id) => getBackend().get(coll, id),
  list: (coll, options) => getBackend().list(coll, options),
  async create(coll, data, id) {
    const result = await getBackend().create(coll, data, id);
    emit({ action: 'create', coll, id: result.id });
    return result;
  },
  async update(coll, id, patch) {
    const result = await getBackend().update(coll, id, patch);
    emit({ action: 'update', coll, id });
    return result;
  },
  async remove(coll, id) {
    const result = await getBackend().remove(coll, id);
    emit({ action: 'remove', coll, id });
    return result;
  },
  async transaction(fn) {
    const result = await getBackend().transaction(fn);
    emit({ action: 'transaction' });
    return result;
  }
};

/** Downloadable backup of every library record and local sign-in account. */
export async function exportBackup() {
  const snapshot = await getBackend().exportSnapshot();
  return {
    application: 'TSS Library Inventory',
    formatVersion: 1,
    exportedAt: now(),
    storage: 'IndexedDB (offline)',
    ...snapshot
  };
}

/**
 * Replace the local database with a backup file. The caller must confirm this
 * first: restoration replaces catalogues, shelves, staff records and accounts.
 */
export async function importBackup(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || !snapshot.collections) {
    throw new Error('This file is not a TSS Library backup.');
  }
  if (snapshot.application && snapshot.application !== 'TSS Library Inventory') {
    throw new Error('This backup was created by a different application.');
  }
  await getBackend().importSnapshot(snapshot);
  emit({ action: 'import' });
  return true;
}

/** Clear the local database and restore the empty starting state. */
export async function resetLocalData() {
  const b = getBackend();
  await b.reset();
  await seedLocalBackend(b);
  emit({ action: 'reset' });
}

/* Backwards-compatible names used by older code/tests. */
export const exportSnapshot = exportBackup;
export const importSnapshot = importBackup;
export const resetDemoData = resetLocalData;
