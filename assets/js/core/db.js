/**
 * Database facade.
 * ---------------------------------------------------------------------------
 * Chooses the Firestore backend when real Firebase credentials are present and
 * the local demo backend otherwise. Everything above this file (services, views)
 * talks only to `repo`, so behaviour and business rules are identical in both
 * modes.
 */
import { backendMode } from '../firebase-config.js';
import { LocalBackend } from './backends/local.js';
import { FirestoreBackend } from './backends/firestore.js';
import { buildSeedData } from './seed.js';
import { hashPassword } from './password.js';
import { now } from './util.js';

const LISTENERS = new Set();
let backend = null;
let initPromise = null;

/** Subscribe to data changes (used to refresh views and badges). */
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

export const mode = backendMode;
export const isDemoMode = backendMode === 'local';

export function getBackend() {
  if (!backend) throw new Error('Database is not ready yet');
  return backend;
}

async function seedLocalBackend(local) {
  const payload = buildSeedData(now());
  await local.loadSeed(payload);
  for (const account of payload.accounts) {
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
  console.info('[tss] Demo dataset loaded:', payload.version);
  return payload;
}

export function initDb() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    backend = backendMode === 'firebase' ? new FirestoreBackend() : new LocalBackend();
    await backend.init();
    if (backend.mode === 'local' && !(await backend.isSeeded())) {
      await seedLocalBackend(backend);
    }
    return backend;
  })().catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

/** Repository contract shared by both backends. */
export const repo = {
  get mode() {
    return backend ? backend.mode : backendMode;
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

/* ------------------------------------------------------------ file helpers */
export async function putFile(path, blob, contentType) {
  return getBackend().putFile(path, blob, contentType);
}

export async function getFileBlob(path) {
  const b = getBackend();
  if (typeof b.getFile === 'function') return b.getFile(path);
  throw new Error('Binary file reads are only available in demo mode');
}

export async function getDownloadUrl(path) {
  const b = getBackend();
  if (typeof b.getDownloadUrl === 'function') return b.getDownloadUrl(path);
  return null;
}

export async function removeFile(path) {
  const b = getBackend();
  if (typeof b.removeFile === 'function') {
    try { await b.removeFile(path); } catch (err) { console.warn('[tss] file removal failed', err); }
  }
}

/* --------------------------------------------------- demo-mode management */
export async function resetDemoData() {
  const b = getBackend();
  if (b.mode !== 'local') throw new Error('Demo data can only be reset while running in demo mode.');
  await b.reset();
  await seedLocalBackend(b);
  emit({ action: 'reset' });
}

export async function exportSnapshot() {
  const b = getBackend();
  if (typeof b.exportSnapshot === 'function') return b.exportSnapshot();
  throw new Error('Snapshot export is available in demo mode. Use the Firebase CLI (gcloud firestore export) or the admin backup script for production.');
}

export async function importSnapshot(snapshot) {
  const b = getBackend();
  if (typeof b.importSnapshot === 'function') {
    await b.importSnapshot(snapshot);
    emit({ action: 'import' });
    return true;
  }
  throw new Error('Snapshot import is available in demo mode.');
}
