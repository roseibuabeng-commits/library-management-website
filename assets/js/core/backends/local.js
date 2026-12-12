/**
 * OFFLINE BACKEND (IndexedDB)
 * ---------------------------------------------------------------------------
 * Every record is stored in the browser's IndexedDB on this computer. The
 * application never contacts a server. A manual backup exports the same data as
 * a JSON file, and restoration replaces the local database from that file.
 */
import { idb } from '../idb.js';
import { uid, now } from '../util.js';

const COLLECTIONS = [
  'staff', 'books', 'bookCopies', 'shelves', 'activityLogs', 'adminAppointments', 'settings'
];

function matchesOp(docValue, op, value) {
  switch (op) {
    case '==': return docValue === value;
    case '!=': return docValue !== value;
    case '>': return docValue > value;
    case '>=': return docValue >= value;
    case '<': return docValue < value;
    case '<=': return docValue <= value;
    case 'in': return Array.isArray(value) && value.includes(docValue);
    case 'not-in': return Array.isArray(value) && !value.includes(docValue);
    case 'array-contains': return Array.isArray(docValue) && docValue.includes(value);
    case 'array-contains-any': return Array.isArray(docValue) && Array.isArray(value) && value.some((v) => docValue.includes(v));
    default: throw new Error(`Unsupported query operator: ${op}`);
  }
}

export class LocalBackend {
  constructor() {
    this.mode = 'local';
    this.collections = new Map();
    this._lock = Promise.resolve();
    this.ready = false;
  }

  async init() {
    const rows = await idb.getAll('docs');
    this.collections = new Map();
    for (const row of rows) {
      if (!this.collections.has(row.coll)) this.collections.set(row.coll, new Map());
      this.collections.get(row.coll).set(row.id, row.data);
    }
    this.ready = true;
  }

  /** @returns {Map<string, object>} */
  _coll(name) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    return this.collections.get(name);
  }

  async _persist(coll, id) {
    const data = this._coll(coll).get(id);
    if (data === undefined) {
      await idb.del('docs', `${coll}/${id}`);
    } else {
      await idb.put('docs', { pk: `${coll}/${id}`, coll, id, data });
    }
  }

  async get(coll, id) {
    const data = this._coll(coll).get(id);
    return data ? { id, ...structuredClone(data) } : null;
  }

  async list(coll, options = {}) {
    const { where = [], orderBy = null, limit = 0 } = options;
    let rows = Array.from(this._coll(coll).entries())
      .map(([id, data]) => ({ id, ...structuredClone(data) }));
    for (const clause of where) {
      const [field, op, value] = clause;
      rows = rows.filter((row) => matchesOp(row[field], op, value));
    }
    if (orderBy) {
      const [field, dir = 'asc'] = Array.isArray(orderBy) ? orderBy : [orderBy, 'asc'];
      rows.sort((a, b) => {
        const av = a[field];
        const bv = b[field];
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        if (typeof av === 'number' && typeof bv === 'number') return dir === 'desc' ? bv - av : av - bv;
        const cmp = String(av).localeCompare(String(bv), 'en', { numeric: true });
        return dir === 'desc' ? -cmp : cmp;
      });
    }
    if (limit > 0) rows = rows.slice(0, limit);
    return rows;
  }

  async create(coll, data, id = null) {
    const docId = id || uid();
    if (this._coll(coll).has(docId)) throw new Error(`A record with ID "${docId}" already exists`);
    const payload = { ...structuredClone(data), id: docId };
    this._coll(coll).set(docId, payload);
    await this._persist(coll, docId);
    return { id: docId, ...structuredClone(payload) };
  }

  async update(coll, id, patch) {
    const existing = this._coll(coll).get(id);
    if (!existing) throw new Error(`Record ${coll}/${id} not found`);
    const next = { ...existing, ...structuredClone(patch), id };
    this._coll(coll).set(id, next);
    await this._persist(coll, id);
    return { id, ...structuredClone(next) };
  }

  async remove(coll, id) {
    this._coll(coll).delete(id);
    await this._persist(coll, id);
    return true;
  }

  /**
   * Serialised read-modify-write block, so two services cannot interleave their
   * writes against the same local records.
   */
  transaction(fn) {
    const run = this._lock.then(async () => {
      const tx = {
        get: async (coll, id) => {
          const data = this._coll(coll).get(id);
          return data ? { id, ...structuredClone(data) } : null;
        },
        list: async (coll, options = {}) => this.list(coll, options),
        create: async (coll, data, id = null) => {
          const docId = id || uid();
          if (this._coll(coll).has(docId)) throw new Error(`A record with ID "${docId}" already exists`);
          const payload = { ...structuredClone(data), id: docId };
          this._coll(coll).set(docId, payload);
          await this._persist(coll, docId);
          return payload;
        },
        update: async (coll, id, patch) => {
          const existing = this._coll(coll).get(id);
          if (!existing) throw new Error(`Record ${coll}/${id} not found`);
          const next = { ...existing, ...structuredClone(patch), id };
          this._coll(coll).set(id, next);
          await this._persist(coll, id);
          return next;
        },
        remove: async (coll, id) => {
          this._coll(coll).delete(id);
          await this._persist(coll, id);
        }
      };
      return fn(tx);
    });
    // Keep the queue alive even if this transaction fails.
    this._lock = run.catch(() => {});
    return run;
  }

  /* ------------------------------------------------------------- files */
  async putFile(path, blob) {
    const key = path || `files/${uid()}`;
    await idb.put('files', { key, blob, updatedAt: now() });
    return key;
  }

  async getFile(key) {
    const row = await idb.get('files', key);
    return row ? row.blob : null;
  }

  async removeFile(key) {
    await idb.del('files', key);
  }

  /* ---------------------------------------------------------- accounts */
  async getAccount(uidValue) {
    return idb.get('accounts', uidValue);
  }

  async listAccounts() {
    return idb.getAll('accounts');
  }

  async putAccount(account) {
    return idb.put('accounts', account);
  }

  async removeAccount(uidValue) {
    return idb.del('accounts', uidValue);
  }

  /* -------------------------------------------------------- bulk / seed */
  async isSeeded() {
    const marker = await idb.get('meta', 'seed');
    return Boolean(marker && marker.value);
  }

  async loadSeed(payload) {
    const docs = [];
    for (const [coll, records] of Object.entries(payload.collections || {})) {
      const map = new Map();
      for (const record of records) {
        const { id, ...data } = record;
        map.set(id, { ...data, id });
        docs.push({ pk: `${coll}/${id}`, coll, id, data: { ...data, id } });
      }
      this.collections.set(coll, map);
    }
    await idb.clear('docs');
    await idb.putMany('docs', docs);
    if (payload.files) {
      for (const file of payload.files) await idb.put('files', file);
    }
    await idb.put('meta', { key: 'seed', value: payload.version || 'v1', seededAt: now() });
  }

  async reset() {
    for (const name of ['docs', 'files', 'accounts', 'meta']) await idb.clear(name);
    this.collections = new Map();
    this.ready = true;
  }

  async exportSnapshot() {
    const snapshot = { exportedAt: now(), mode: 'local', collections: {}, accounts: [] };
    for (const coll of COLLECTIONS) {
      snapshot.collections[coll] = await this.list(coll);
    }
    snapshot.accounts = await this.listAccounts();
    return snapshot;
  }

  /** Replace (not merge) the local database with the supplied backup. */
  async importSnapshot(snapshot) {
    await idb.clear('docs');
    this.collections = new Map();
    for (const [coll, records] of Object.entries(snapshot.collections || {})) {
      const map = new Map();
      const docs = [];
      for (const record of records || []) {
        const { id, ...data } = record;
        const docId = id || uid();
        map.set(docId, { ...data, id: docId });
        docs.push({ pk: `${coll}/${docId}`, coll, id: docId, data: { ...data, id: docId } });
      }
      this.collections.set(coll, map);
      if (docs.length) await idb.putMany('docs', docs);
    }
    await idb.clear('accounts');
    if (Array.isArray(snapshot.accounts) && snapshot.accounts.length) {
      await idb.putMany('accounts', snapshot.accounts);
    }
    await idb.put('meta', { key: 'seed', value: 'restored', restoredAt: now() });
  }
}
