/**
 * File uploads.
 * Covers  : images in Storage, readable by signed-in users.
 * PDFs    : private objects under digital/{resourceId}/…; Storage Rules consult
 *           the Firestore record so only published resources are readable by
 *           students. No public URL is ever stored — a URL is minted on demand
 *           for an authorised user.
 */
import { isDemoMode, putFile, getFileBlob, getDownloadUrl, removeFile } from '../core/db.js';
import { uid, readFileAsDataUrl, num } from '../core/util.js';

export const MAX_COVER_BYTES = 4 * 1024 * 1024;
const blobUrlCache = new Map();

export function isImage(file) {
  return Boolean(file) && /^image\/(png|jpe?g|webp|gif)$/i.test(file.type);
}

export function isPdf(file) {
  return Boolean(file) && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || ''));
}

/** Downscale and compress a cover image in the browser. */
async function compressImage(file, maxWidth = 600, quality = 0.82) {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxWidth / bitmap.width);
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (bitmap.close) bitmap.close();
    return blob || file;
  } catch (err) {
    console.warn('[tss] cover compression failed, using original', err);
    return file;
  }
}

/**
 * @param {File} file
 * @returns {Promise<{coverUrl: string, coverPath: string}>}
 */
export async function uploadCoverImage(file) {
  if (!isImage(file)) throw new Error('Choose a JPG, PNG or WebP image for the cover.');
  if (file.size > MAX_COVER_BYTES) throw new Error('Cover images must be smaller than 4 MB.');
  const blob = await compressImage(file);
  if (isDemoMode) {
    const dataUrl = typeof blob === 'string' ? blob : await readFileAsDataUrl(blob);
    return { coverUrl: dataUrl, coverPath: '' };
  }
  const path = `covers/${uid('cover_')}.jpg`;
  await putFile(path, blob, 'image/jpeg');
  const url = await getDownloadUrl(path);
  return { coverUrl: url, coverPath: path };
}

/**
 * @param {File} file
 * @param {{maxMb?: number}} [options]
 * @returns {Promise<{storagePath: string, fileName: string, fileSize: number, mime: string}>}
 */
export async function uploadPdf(file, { maxMb = 25, resourceId = null } = {}) {
  if (!isPdf(file)) throw new Error('Digital resources must be PDF files.');
  const limit = num(maxMb, 25) * 1024 * 1024;
  if (file.size > limit) throw new Error(`This PDF is ${(file.size / 1048576).toFixed(1)} MB. The limit is ${maxMb} MB.`);
  const id = resourceId || uid('dig_');
  const path = `digital/${id}/original.pdf`;
  await putFile(path, file, 'application/pdf');
  return { storagePath: path, fileName: file.name || `${id}.pdf`, fileSize: file.size, mime: 'application/pdf', resourceId: id };
}

/**
 * Resolve a stored PDF to a URL the browser can display.
 * Demo mode: object URL from IndexedDB. Firebase: short-lived download URL
 * minted for an authorised user.
 */
export async function resolvePdfUrl(resource) {
  if (!resource || !resource.storagePath) return null;
  if (!isDemoMode && resource.downloadUrl && resource.downloadUrlUrl) {
    // reserved for future cached URLs
  }
  if (blobUrlCache.has(resource.storagePath)) return blobUrlCache.get(resource.storagePath);
  if (isDemoMode) {
    const blob = await getFileBlob(resource.storagePath);
    if (!blob) return null;
    const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
    blobUrlCache.set(resource.storagePath, url);
    return url;
  }
  const url = await getDownloadUrl(resource.storagePath);
  blobUrlCache.set(resource.storagePath, url);
  return url;
}

export async function deleteStoredFile(path) {
  if (!path) return;
  const cached = blobUrlCache.get(path);
  if (cached && cached.startsWith('blob:')) URL.revokeObjectURL(cached);
  blobUrlCache.delete(path);
  await removeFile(path);
}

export function clearUrlCache() {
  for (const url of blobUrlCache.values()) {
    if (typeof url === 'string' && url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
  blobUrlCache.clear();
}
