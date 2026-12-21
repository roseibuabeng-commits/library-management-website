/**
 * Library information stored in one local settings document (`settings/library`).
 *
 * Every value starts blank. The administrator enters the school's own details
 * and saves them; nothing is invented or filled in automatically.
 */
import { repo } from '../core/db.js';
import { can } from '../core/permissions.js';
import { now } from '../core/util.js';
import { logActivity } from './activity.js';

export const SETTINGS_ID = 'library';

export const DEFAULT_SETTINGS = {
  id: SETTINGS_ID,
  schoolName: '',
  libraryName: '',
  librarianName: '',
  shelfCount: null,
  libraryNotes: '',
  motto: '',
  address: '',
  phone: '',
  email: 'tsslibrarymanagement@gmail.com',
  academicYear: '',
  weeklyOpeningHours: '',
  updatedAt: null,
  updatedBy: null
};

export const EDITABLE_SETTING_FIELDS = [
  'schoolName', 'libraryName', 'librarianName', 'shelfCount', 'libraryNotes',
  'motto', 'address', 'phone', 'email', 'academicYear', 'weeklyOpeningHours'
];

let cache = null;
let inFlight = null;

export async function getSettings(force = false) {
  if (cache && !force) return cache;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const doc = await repo.get('settings', SETTINGS_ID);
      cache = { ...DEFAULT_SETTINGS, ...(doc || {}) };
    } catch (err) {
      console.warn('[tss] could not load library settings, using blanks', err);
      cache = { ...DEFAULT_SETTINGS };
    }
    return cache;
  })().finally(() => { inFlight = null; });
  return inFlight;
}

export function cachedSettings() {
  return cache || { ...DEFAULT_SETTINGS };
}

export async function saveSettings(patch, actor) {
  if (actor && !can(actor, 'settings.manage')) {
    throw new Error('Only an administrator can change the library information.');
  }
  const clean = {};
  for (const key of EDITABLE_SETTING_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) clean[key] = patch[key];
  }
  clean.updatedAt = now();
  clean.updatedBy = actor ? actor.uid : null;
  const existing = await repo.get('settings', SETTINGS_ID);
  if (existing) {
    await repo.update('settings', SETTINGS_ID, clean);
  } else {
    await repo.create('settings', { ...DEFAULT_SETTINGS, ...clean }, SETTINGS_ID);
  }
  cache = { ...(cache || DEFAULT_SETTINGS), ...clean };
  await logActivity({
    actor, action: 'settings.update', entityType: 'settings', entityId: SETTINGS_ID,
    details: `Updated library information (${Object.keys(clean).filter((key) => !key.startsWith('updated') && key !== 'updatedBy').join(', ')})`
  }).catch(() => {});
  return cache;
}
