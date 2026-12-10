/**
 * FIREBASE BACKEND (Firestore + Storage)
 * ---------------------------------------------------------------------------
 * Same repository contract as the local backend. The Firebase modular SDK is
 * loaded from the official CDN on first use, so the rest of the application has
 * no hard dependency on it and the project still runs (in demo mode) offline.
 *
 * Firestore is configured with `ignoreUndefinedProperties` and every document
 * stores plain millisecond timestamps (numbers) for portable sorting/filtering.
 */
import { firebaseConfig, functionsRegion } from '../../firebase-config.js';
import { now, uid } from '../util.js';

const SDK = 'https://www.gstatic.com/firebasejs/11.0.2';
let sdkPromise = null;

export function loadFirebaseSdk() {
  if (sdkPromise) return sdkPromise;
  sdkPromise = (async () => {
    const [appMod, authMod, storeMod, storageMod] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-firestore.js`),
      import(`${SDK}/firebase-storage.js`)
    ]);
    const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(firebaseConfig);
    const auth = authMod.getAuth(app);
    const db = storeMod.initializeFirestore(app, { ignoreUndefinedProperties: true });
    const storage = storageMod.getStorage(app);
    return { app, auth, db, storage, appMod, authMod, storeMod, storageMod };
  })();
  return sdkPromise;
}

export class FirestoreBackend {
  constructor() {
    this.mode = 'firebase';
    this.sdk = null;
    this.fs = null;
  }

  async init() {
    this.sdk = await loadFirebaseSdk();
    this.fs = this.sdk.storeMod;
  }

  _db() {
    if (!this.sdk) throw new Error('Firebase is still starting up');
    return this.sdk.db;
  }

  _doc(coll, id) {
    return this.fs.doc(this._db(), coll, id);
  }

  async get(coll, id) {
    const snap = await this.fs.getDoc(this._doc(coll, id));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  }

  async list(coll, options = {}) {
    const { where = [], orderBy = null, limit = 0 } = options;
    const constraints = [];
    for (const [field, op, value] of where) constraints.push(this.fs.where(field, op, value));
    if (orderBy) {
      const [field, dir = 'asc'] = Array.isArray(orderBy) ? orderBy : [orderBy, 'asc'];
      constraints.push(this.fs.orderBy(field, dir));
    }
    if (limit > 0) constraints.push(this.fs.limit(limit));
    // No constraints → read the whole collection.
    const ref = constraints.length
      ? this.fs.query(this.fs.collection(this._db(), coll), ...constraints)
      : this.fs.collection(this._db(), coll);
    const snap = await this.fs.getDocs(ref);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  async create(coll, data, id = null) {
    const payload = { ...data, id: id || uid(), createdAt: data.createdAt ?? now() };
    const ref = this._doc(coll, payload.id);
    const existing = await this.fs.getDoc(ref);
    if (existing.exists()) throw new Error(`A record with ID "${payload.id}" already exists`);
    await this.fs.setDoc(ref, payload);
    return payload;
  }

  async update(coll, id, patch) {
    await this.fs.updateDoc(this._doc(coll, id), patch);
    return { id, ...patch };
  }

  async remove(coll, id) {
    await this.fs.deleteDoc(this._doc(coll, id));
    return true;
  }

  /**
   * Firestore transaction. Service code must perform all reads before writes
   * (a Firestore platform rule) — all TSS circulation code follows that order.
   */
  transaction(fn) {
    return this.fs.runTransaction(this._db(), async (tx) => {
      const api = {
        get: async (coll, id) => {
          const snap = await tx.get(this._doc(coll, id));
          return snap.exists() ? { id: snap.id, ...snap.data() } : null;
        },
        list: async () => {
          throw new Error('Queries inside transactions are not supported; read documents by ID instead.');
        },
        create: async (coll, data, id = null) => {
          const ref = id ? this._doc(coll, id) : this.fs.doc(this.fs.collection(this._db(), coll));
          const payload = { ...data, id: ref.id };
          tx.set(ref, payload);
          return payload;
        },
        update: async (coll, id, patch) => {
          tx.update(this._doc(coll, id), patch);
          return { id, ...patch };
        },
        remove: async (coll, id) => {
          tx.delete(this._doc(coll, id));
        }
      };
      return fn(api);
    });
  }

  /* ------------------------------------------------------------- files */
  async putFile(path, blob, contentType) {
    const { storageMod, storage } = this.sdk;
    const ref = storageMod.ref(storage, path);
    await storageMod.uploadBytes(ref, blob, contentType ? { contentType } : undefined);
    return path;
  }

  async getDownloadUrl(path) {
    const { storageMod, storage } = this.sdk;
    return storageMod.getDownloadURL(storageMod.ref(storage, path));
  }

  async removeFile(path) {
    const { storageMod, storage } = this.sdk;
    try {
      await storageMod.deleteObject(storageMod.ref(storage, path));
    } catch {
      /* already removed — safe to ignore */
    }
  }
}

export { functionsRegion };
