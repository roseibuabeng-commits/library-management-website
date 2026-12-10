/**
 * Password hashing for the offline demo backend.
 * Production uses Firebase Authentication — passwords never reach Firestore.
 * Here we use PBKDF2-SHA-256 (WebCrypto) with a per-account random salt.
 */
const ITERATIONS = 120000;

function toBase64(bytes) {
  let binary = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) binary += String.fromCharCode(arr[i]);
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function subtle() {
  const s = globalThis.crypto && globalThis.crypto.subtle;
  if (!s) throw new Error('This browser does not support secure password hashing (WebCrypto).');
  return s;
}

async function derive(password, saltBytes, iterations) {
  const key = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    key,
    256
  );
  return new Uint8Array(bits);
}

/** @returns {Promise<{hash: string, salt: string, iterations: number}>} */
export async function hashPassword(password) {
  const saltBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, saltBytes, ITERATIONS);
  return { hash: toBase64(hash), salt: toBase64(saltBytes), iterations: ITERATIONS };
}

/** Constant-time-ish verification. */
export async function verifyPassword(password, record) {
  if (!record || !record.hash || !record.salt) return false;
  const saltBytes = fromBase64(record.salt);
  const candidate = await derive(password, saltBytes, Number(record.iterations) || ITERATIONS);
  const expected = fromBase64(record.hash);
  if (candidate.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= candidate[i] ^ expected[i];
  return diff === 0;
}
