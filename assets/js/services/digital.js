/**
 * Digital PDF library. Students only ever see published resources; unpublished
 * drafts stay visible to staff who can manage the library.
 */
import { repo } from '../core/db.js';
import { getSettings, policyFromSettings } from './settings.js';
import { logActivity } from './activity.js';
import { notify } from './notifications.js';
import { now, num, sortBy, titleCase, unique } from '../core/util.js';
import { deleteStoredFile, resolvePdfUrl, uploadPdf } from './storage.js';

export const DIGITAL_CATEGORIES = ['Study Guide', 'Textbook', 'Past Questions', 'Practical', 'Orientation', 'Reading List', 'Research', 'Other'];

export async function listResources({ publishedOnly = false } = {}) {
  const rows = await repo.list('digitalResources', {});
  const filtered = publishedOnly ? rows.filter((r) => r.published) : rows;
  return sortBy(filtered, 'uploadedAt', 'desc');
}

export async function getResource(id) {
  return repo.get('digitalResources', id);
}

export function filterResources(resources, { q = '', category = '', subject = '', access = '' } = {}) {
  const term = String(q).trim().toLowerCase();
  return resources.filter((resource) => {
    if (category && resource.category !== category) return false;
    if (subject && resource.subject !== subject) return false;
    if (access === 'downloadable' && !resource.allowDownload) return false;
    if (access === 'view-only' && resource.allowDownload) return false;
    if (term) {
      const haystack = [resource.title, resource.description, resource.category, resource.subject, resource.fileName].join(' ').toLowerCase();
      if (!haystack.includes(term)) return false;
    }
    return true;
  });
}

export function resourceFacets(resources) {
  return {
    categories: unique([...DIGITAL_CATEGORIES, ...resources.map((r) => r.category)]).filter(Boolean).sort(),
    subjects: unique(resources.map((r) => r.subject)).filter(Boolean).sort()
  };
}

/**
 * Upload a PDF and create its catalogue entry.
 * @param {{title: string, description?: string, category?: string, subject?: string, published?: boolean, allowDownload?: boolean, file: File}} input
 * @param {object} actor
 */
export async function createResource(input, actor) {
  const title = String(input.title || '').trim();
  if (title.length < 3) throw new Error('Enter a title for the resource.');
  if (!input.file) throw new Error('Choose a PDF file to upload.');
  const settings = await getSettings();
  const policy = policyFromSettings(settings);
  const id = `dig_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const uploaded = await uploadPdf(input.file, { maxMb: policy.digitalMaxFileSizeMb, resourceId: id });
  return createResourceFromUpload({
    id,
    title,
    description: input.description,
    category: input.category,
    subject: input.subject,
    published: input.published,
    allowDownload: input.allowDownload,
    storagePath: uploaded.storagePath,
    fileName: uploaded.fileName,
    fileSize: uploaded.fileSize,
    mime: 'application/pdf'
  }, actor, { policy });
}

/**
 * Create the catalogue record for a PDF that has already been uploaded. Used
 * directly by managers and by the approval workflow after an administrator
 * approves a staff submission.
 */
export async function createResourceFromUpload(meta, actor, { policy = null } = {}) {
  const title = String(meta.title || '').trim();
  if (title.length < 3) throw new Error('Enter a title for the resource.');
  if (!meta.storagePath) throw new Error('The uploaded file could not be found.');
  const id = meta.id || `dig_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const doc = {
    id,
    title,
    description: String(meta.description || '').trim(),
    category: String(meta.category || 'Study Guide'),
    subject: String(meta.subject || '').trim() || 'General Knowledge',
    published: meta.published !== false,
    allowDownload: meta.allowDownload !== undefined ? Boolean(meta.allowDownload) : (policy ? policy.digitalAllowDownloadDefault : true),
    storagePath: meta.storagePath,
    fileName: meta.fileName || `${id}.pdf`,
    fileSize: Number(meta.fileSize || 0),
    mime: 'application/pdf',
    uploadedBy: actor?.uid || null,
    uploadedByName: actor?.name || 'Library staff',
    uploadedAt: now(),
    views: 0,
    downloads: 0
  };
  await repo.create('digitalResources', doc, id);
  await logActivity({
    actor, action: 'digital.upload', entityType: 'digitalResource', entityId: id,
    details: `Added “${title}” (${(doc.fileSize / 1048576).toFixed(1)} MB)${doc.published ? '' : ' · draft'}`
  });
  if (doc.published) {
    try {
      const students = await repo.list('students', { where: [['active', '==', true]] });
      await Promise.all(students.map((student) => notify({
        userUid: student.id,
        type: 'digital',
        title: 'New digital resource',
        message: `“${title}” is now available in the digital library (${doc.subject}).`,
        link: '/student/digital-library.html'
      })));
    } catch (err) {
      console.warn('[tss] could not notify students about the new resource', err);
    }
  }
  return doc;
}

export async function updateResource(id, patch, actor) {
  const existing = await repo.get('digitalResources', id);
  if (!existing) throw new Error('Resource not found.');
  const clean = {};
  for (const key of ['title', 'description', 'category', 'subject', 'published', 'allowDownload']) {
    if (patch[key] !== undefined) clean[key] = key === 'published' || key === 'allowDownload' ? Boolean(patch[key]) : String(patch[key]).trim();
  }
  if (clean.title !== undefined && clean.title.length < 3) throw new Error('Enter a title for the resource.');
  clean.updatedAt = now();
  await repo.update('digitalResources', id, clean);
  await logActivity({
    actor, action: clean.published !== undefined ? 'digital.publish' : 'digital.update',
    entityType: 'digitalResource', entityId: id,
    details: `Updated “${clean.title || existing.title}”${clean.published !== undefined ? ` · ${clean.published ? 'published' : 'unpublished'}` : ''}`
  });
  return { ...existing, ...clean };
}

/** Replace the PDF behind an existing resource. */
export async function replaceResourceFile(id, file, actor) {
  const existing = await repo.get('digitalResources', id);
  if (!existing) throw new Error('Resource not found.');
  const settings = await getSettings();
  const policy = policyFromSettings(settings);
  const uploaded = await uploadPdf(file, { maxMb: policy.digitalMaxFileSizeMb, resourceId: id });
  await repo.update('digitalResources', id, {
    storagePath: uploaded.storagePath,
    fileName: uploaded.fileName,
    fileSize: uploaded.fileSize,
    mime: 'application/pdf',
    updatedAt: now()
  });
  await logActivity({ actor, action: 'digital.update', entityType: 'digitalResource', entityId: id, details: `Replaced the PDF for “${existing.title}”` });
  return repo.get('digitalResources', id);
}

export async function setPublished(id, published, actor) {
  return updateResource(id, { published }, actor);
}

export async function deleteResource(id, actor) {
  const existing = await repo.get('digitalResources', id);
  if (!existing) throw new Error('Resource not found.');
  await repo.remove('digitalResources', id);
  if (existing.storagePath) await deleteStoredFile(existing.storagePath);
  await logActivity({ actor, action: 'digital.delete', entityType: 'digitalResource', entityId: id, details: `Deleted “${existing.title}”` });
}

/** Increment a usage counter without touching anything else. */
export async function recordUsage(id, field = 'views') {
  const resource = await repo.get('digitalResources', id);
  if (!resource) return;
  await repo.update('digitalResources', id, { [field]: num(resource[field]) + 1 });
}

export async function openResource(resource, { download = false } = {}) {
  const url = await resolvePdfUrl(resource);
  if (!url) throw new Error('The file for this resource is missing. Please tell library staff.');
  await recordUsage(resource.id, download ? 'downloads' : 'views');
  return url;
}

export function fileTypeLabel(resource) {
  return resource.fileName && /\.pdf$/i.test(resource.fileName) ? 'PDF' : titleCase((resource.mime || '').split('/').pop() || 'file');
}

export function downloadable(resource, user) {
  if (!resource) return false;
  if (!resource.allowDownload) return false;
  if (user && ['super_admin', 'librarian', 'library_staff'].includes(user.role)) return true;
  return true;
}
