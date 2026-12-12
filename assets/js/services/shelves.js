/**
 * Shelf management. Shelves describe where copies physically live; the shelf
 * code is also used to build book codes (FIC-0001) printed on the labels.
 */
import { repo } from '../core/db.js';
import { can } from '../core/permissions.js';
import { now, num, sortBy, uid } from '../core/util.js';
import { logActivity } from './activity.js';

export const DEFAULT_SHELF_TEMPLATES = [
  { name: 'Atlas', code: 'ATL', location: 'Bay A · Wall rack 1' },
  { name: 'Fiction', code: 'FIC', location: 'Bay B · Shelves 1–6' },
  { name: 'Dictionary', code: 'DIC', location: 'Bay A · Reference corner' },
  { name: 'Newspaper', code: 'NEW', location: 'Reading Area · Periodical rack' },
  { name: 'Science', code: 'SCI', location: 'Bay C · Shelves 1–4' },
  { name: 'Mathematics', code: 'MAT', location: 'Bay C · Shelf 5' },
  { name: 'English and Literature', code: 'ENG', location: 'Bay B · Shelf 7' },
  { name: 'Reference Materials', code: 'REF', location: 'Bay A · Shelf 4' },
  { name: 'General Reading', code: 'GEN', location: 'Reading Area · Open shelves' }
];

export async function listShelves({ includeArchived = true } = {}) {
  const shelves = await repo.list('shelves', {});
  const rows = includeArchived ? shelves : shelves.filter((s) => !s.archived);
  return sortBy(rows, 'name', 'asc');
}

export async function getShelf(id) {
  return repo.get('shelves', id);
}

/** Copy counts per shelf, for capacity indicators. */
export async function shelfUsage(copies = []) {
  const map = new Map();
  for (const copy of copies) {
    if (!copy.shelfId) continue;
    map.set(copy.shelfId, (map.get(copy.shelfId) || 0) + 1);
  }
  return map;
}

export function shelfLocationLabel(shelf) {
  if (!shelf) return 'Unassigned';
  return `${shelf.name} · ${shelf.code} · ${shelf.location}`;
}

function assertShelfManager(actor) {
  if (!actor || !can(actor, 'shelves.manage')) throw new Error('Your account cannot manage shelves.');
}

export async function createShelf(input, actor) {
  assertShelfManager(actor);
  const name = String(input.name || '').trim();
  const code = String(input.code || '').trim().toUpperCase();
  if (!name) throw new Error('A shelf name is required.');
  if (!/^[A-Z]{2,5}$/.test(code)) throw new Error('Shelf code must be 2–5 letters, for example FIC.');
  const shelves = await listShelves();
  if (shelves.some((s) => s.code === code)) throw new Error(`Shelf code ${code} is already in use.`);
  const doc = {
    id: uid('sh_'),
    name,
    code,
    location: String(input.location || '').trim() || 'Main hall',
    description: String(input.description || '').trim(),
    capacity: Math.max(1, num(input.capacity, 100)),
    archived: false,
    createdAt: now(),
    updatedAt: now(),
    createdBy: actor?.uid || null
  };
  await repo.create('shelves', doc, doc.id);
  await logActivity({ actor, action: 'shelf.create', entityType: 'shelf', entityId: doc.id, details: `Created shelf ${name} (${code})` });
  return doc;
}

export async function updateShelf(id, patch, actor) {
  assertShelfManager(actor);
  const shelf = await repo.get('shelves', id);
  if (!shelf) throw new Error('Shelf not found.');
  const clean = {};
  if (patch.name !== undefined) clean.name = String(patch.name).trim();
  if (patch.location !== undefined) clean.location = String(patch.location).trim();
  if (patch.description !== undefined) clean.description = String(patch.description).trim();
  if (patch.capacity !== undefined) clean.capacity = Math.max(1, num(patch.capacity, shelf.capacity));
  if (patch.code !== undefined) {
    const code = String(patch.code).trim().toUpperCase();
    if (!/^[A-Z]{2,5}$/.test(code)) throw new Error('Shelf code must be 2–5 letters.');
    const shelves = await listShelves();
    if (shelves.some((s) => s.id !== id && s.code === code)) throw new Error(`Shelf code ${code} is already in use.`);
    clean.code = code;
  }
  if (!clean.name && clean.name !== undefined) throw new Error('A shelf name is required.');
  clean.updatedAt = now();
  await repo.update('shelves', id, clean);
  await logActivity({ actor, action: 'shelf.update', entityType: 'shelf', entityId: id, details: `Updated shelf ${clean.name || shelf.name}` });
  return { ...shelf, ...clean };
}

export async function archiveShelf(id, actor) {
  assertShelfManager(actor);
  const shelf = await repo.get('shelves', id);
  if (!shelf) throw new Error('Shelf not found.');
  const copies = await repo.list('bookCopies', { where: [['shelfId', '==', id]] });
  const activeCopies = copies.filter((c) => c.status !== 'withdrawn');
  if (activeCopies.length) {
    throw new Error(`${activeCopies.length} ${activeCopies.length === 1 ? 'copy is' : 'copies are'} still assigned to this shelf. Move them to another shelf first.`);
  }
  await repo.update('shelves', id, { archived: true, archivedAt: now(), updatedAt: now() });
  await logActivity({ actor, action: 'shelf.archive', entityType: 'shelf', entityId: id, details: `Archived shelf ${shelf.name}` });
}

export async function restoreShelf(id, actor) {
  assertShelfManager(actor);
  const shelf = await repo.get('shelves', id);
  await repo.update('shelves', id, { archived: false, archivedAt: null, updatedAt: now() });
  if (shelf) {
    await logActivity({ actor, action: 'shelf.update', entityType: 'shelf', entityId: id, details: `Restored shelf ${shelf.name}` });
  }
}
