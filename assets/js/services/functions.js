/**
 * Cloud Functions bridge.
 *
 * Privileged operations (account creation, student-ID → sign-in email
 * resolution) run server-side with the Admin SDK. Nothing here ever handles a
 * service account key: the callable functions authenticate the caller with their
 * Firebase ID token and re-check roles with the Admin SDK.
 */
import { isDemoMode } from '../core/db.js';
import { loadFirebaseSdk } from '../core/backends/firestore.js';
import { functionsRegion } from '../firebase-config.js';

let instancePromise = null;

async function functionsInstance() {
  if (!instancePromise) {
    instancePromise = (async () => {
      const sdk = await loadFirebaseSdk();
      const fnMod = await import('https://www.gstatic.com/firebasejs/11.0.2/firebase-functions.js');
      return { fnMod, functions: fnMod.getFunctions(sdk.app, functionsRegion) };
    })();
  }
  return instancePromise;
}

/**
 * Call a callable Cloud Function and normalise its error message.
 * @param {string} name
 * @param {object} payload
 * @returns {Promise<any>}
 */
export async function callFunction(name, payload = {}) {
  if (isDemoMode) throw new Error('Cloud Functions are not used in demo mode.');
  const { fnMod, functions } = await functionsInstance();
  try {
    const result = await fnMod.httpsCallable(functions, name)(payload);
    return result.data;
  } catch (err) {
    console.error(`[tss] Cloud Function ${name} failed`, err);
    const message = err && err.message ? String(err.message).replace(/^Firebase: /, '') : 'The server rejected this operation.';
    const failure = new Error(message);
    failure.code = err && err.code ? err.code : 'functions/unknown';
    throw failure;
  }
}
