/**
 * Tiny promise wrapper around IndexedDB. Used by the offline backend to
 * persist documents and local sign-in accounts between page loads.
 */
const DB_NAME = 'tss-library-offline';
const DB_VERSION = 1;
const STORES = {
  docs: { keyPath: 'pk', indexes: [{ name: 'coll', keyPath: 'coll' }] },
  files: { keyPath: 'key' },
  accounts: { keyPath: 'uid' },
  meta: { keyPath: 'key' }
};

let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, def] of Object.entries(STORES)) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: def.keyPath });
          for (const idx of def.indexes || []) store.createIndex(idx.name, idx.keyPath, { unique: false });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open local database'));
    req.onblocked = () => reject(new Error('Local database is blocked by another tab'));
  });
  return dbPromise;
}

function run(storeName, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(storeName, mode);
    } catch (err) {
      reject(err);
      return;
    }
    const store = tx.objectStore(storeName);
    let result;
    try {
      result = fn(store);
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
    tx.onerror = () => reject(tx.error || new Error('Local database write failed'));
    tx.onabort = () => reject(tx.error || new Error('Local database transaction aborted'));
  }));
}

const wrap = (req) => ({ __req: req });

export const idb = {
  getAll(store) {
    return run(store, 'readonly', (s) => wrap(s.getAll()));
  },
  get(store, key) {
    return run(store, 'readonly', (s) => wrap(s.get(key)));
  },
  put(store, value) {
    return run(store, 'readwrite', (s) => { s.put(value); return value; });
  },
  putMany(store, values) {
    return run(store, 'readwrite', (s) => { for (const v of values) s.put(v); return values; });
  },
  del(store, key) {
    return run(store, 'readwrite', (s) => { s.delete(key); return true; });
  },
  clear(store) {
    return run(store, 'readwrite', (s) => { s.clear(); return true; });
  }
};
