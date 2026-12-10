/**
 * ============================================================================
 *  TSS LIBRARY — FIREBASE CONFIGURATION
 * ============================================================================
 *  Firebase project:  tss-library-management-s
 *
 *  HOW TO CONNECT THE REAL BACKEND
 *  1. Open https://console.firebase.google.com/project/tss-library-management-s
 *  2. Project settings → General → Your apps → Web app → SDK setup and configuration
 *  3. Copy the `firebaseConfig` values below.
 *  4. Enable: Authentication (Email/Password), Cloud Firestore, Storage, Hosting.
 *  5. Run `firebase deploy --only firestore:rules,firestore:indexes,storage,functions`
 *     (see README.md, section "Firebase deployment").
 *
 *  SECURITY NOTES
 *  - These web values are public identifiers, not secrets. Access is controlled by
 *    Firestore Security Rules, Storage Rules and Cloud Functions (see repo root).
 *  - NEVER put a service-account JSON key, admin SDK private key or password in
 *    this file or anywhere else in frontend code.
 *
 *  While the placeholders below are still in place the application runs in
 *  OFFLINE DEMO MODE: all data is stored locally in the browser (IndexedDB) so the
 *  whole product can be reviewed and tested without a Firebase project. The
 *  interface clearly labels that mode. As soon as real values are supplied the app
 *  switches to Firebase Authentication + Firestore + Storage automatically.
 * ============================================================================
 */

export const firebaseConfig = {
  apiKey: 'PASTE_FIREBASE_API_KEY_HERE',
  authDomain: 'tss-library-management-s.firebaseapp.com',
  projectId: 'tss-library-management-s',
  storageBucket: 'tss-library-management-s.appspot.com',
  messagingSenderId: 'PASTE_MESSAGING_SENDER_ID_HERE',
  appId: 'PASTE_FIREBASE_APP_ID_HERE'
};

/** Placeholder tokens that must be replaced before the real backend is used. */
const PLACEHOLDERS = [/PASTE_[A-Z_]+/, /^YOUR_/i, /^<.*>$/];

/**
 * True when every required config value is present and is not a placeholder.
 * @returns {boolean}
 */
export function hasFirebaseConfig() {
  const required = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'appId'];
  return required.every((key) => {
    const value = String(firebaseConfig[key] || '').trim();
    return value && !PLACEHOLDERS.some((pattern) => pattern.test(value));
  });
}

export const firebaseProjectId = firebaseConfig.projectId;

/** Which persistence layer the running build uses. */
export const backendMode = hasFirebaseConfig() ? 'firebase' : 'local';

/** Optional regional settings used by Cloud Functions deployments. */
export const functionsRegion = 'europe-west1';
