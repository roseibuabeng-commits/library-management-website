/**
 * Books (titles) and physical copies.
 * A title and its copies are separate documents: `books/{id}` holds catalogue
 * data and cached counters, `bookCopies/{id}` holds one record per physical item
 * with its own barcode, shelf and status.
 */
import { repo } from '../core/db.js';
import { can } from '../core/permissions.js';
import { now, num, sortBy, uid, unique } from '../core/util.js';
import { logActivity } from './activity.js';

export const COPY_STATUSES = ['available', 'lost', 'damaged', 'repair', 'withdrawn'];
export const COPY_CONDITIONS = ['new', 'good', 'fair', 'poor'];

/**
 * School categories requested by the library: subject-based classification plus
 * the reference, fiction and periodical shelves.
 */
export const DEFAULT_CATEGORIES = [
  'Mathematics',
  'Science',
  'English & Literature',
  'Dictionaries & Reference',
  'Atlas & Geography',
  'Newspapers & General Knowledge',
  'Other'
];

/** Academic level a title is intended for. */
export const ACADEMIC_LEVELS = ['SHS 1', 'SHS 2', 'SHS 3', 'All levels', 'Staff reference'];

/** Reading purpose of a title (the "book preference" of the catalogue). */
export const READING_PURPOSES = [
  'Core textbook', 'Supplementary reading', 'Reference', 'Exam preparation',
  'Leisure reading', 'Current affairs'
];

export const DEFAULT_SUBJECTS = [
  'English Language', 'Literature-in-English', 'Mathematics', 'Elective Mathematics',
  'Integrated Science', 'Biology', 'Chemistry', 'Physics', 'ICT', 'Social Studies',
  'Geography', 'History', 'Current Affairs', 'General Knowledge', 'Career Guidance'
];

export async function listBooks() {
  return repo.list('books', {});
}

export async function getBook(bookId) {
  return repo.get('books', bookId);
}

export async function listCopies(bookId) {
  return repo.list('bookCopies', { where: [['bookId', '==', bookId]] });
}

export async function listAllCopies() {
  return repo.list('bookCopies', {});
}

export async function findCopyByBarcode(barcode) {
  const clean = String(barcode || '').trim().toUpperCase();
  if (!clean) return null;
  const rows = await repo.list('bookCopies', { where: [['barcode', '==', clean]] });
  return rows[0] || null;
}

export async function getCopy(copyId) {
  return repo.get('bookCopies', copyId);
}

/** Join a copy with its parent title and shelf for display. */
export function describeCopy(copy, book, shelves = []) {
  const shelf = shelves.find((s) => s.id === (copy.shelfId || book?.shelfId));
  return {
    ...copy,
    title: book?.title || 'Unknown title',
    author: book?.author || '',
    bookCode: book?.bookCode || '',
    shelfName: shelf?.name || 'Unassigned',
    shelfCode: shelf?.code || '',
    shelfLocation: shelf ? `${shelf.code} · ${shelf.location}` : 'Unassigned'
  };
}

/** Suggested book code, e.g. FIC-0031, derived from the shelf code. */
export function suggestBookCode(shelf, books) {
  const prefix = (shelf?.code || 'GEN').toUpperCase();
  const taken = new Set(books.map((b) => String(b.bookCode || '').toUpperCase()));
  let n = 1;
  while (taken.has(`${prefix}-${String(n).padStart(4, '0')}`)) n += 1;
  return `${prefix}-${String(n).padStart(4, '0')}`;
}

/** Next free barcode for a title, e.g. TSS-FIC-0001-07. */
export function suggestBarcode(bookCode, copies) {
  const prefix = `TSS-${bookCode}-`;
  let max = 0;
  for (const copy of copies) {
    if (copy.barcode && copy.barcode.startsWith(prefix)) {
      const n = parseInt(copy.barcode.slice(prefix.length), 10);
      if (Number.isFinite(n)) max = Math.max(max, n);
    }
  }
  return `${prefix}${String(max + 1).padStart(2, '0')}`;
}

export function barcodeIsUnique(barcode, copies) {
  return !copies.some((c) => c.barcode === barcode);
}

/* ------------------------------------------------------------ filtering */
/**
 * @param {object[]} books
 * @param {{q?: string, category?: string, subject?: string, shelfId?: string, availability?: string, status?: string, sort?: string}} filters
 */
export function filterBooks(books, filters = {}) {
  const q = String(filters.q || '').trim().toLowerCase();
  let rows = books.filter((book) => {
    if (filters.status === 'active' && book.status === 'archived') return false;
    if (filters.status === 'archived' && book.status !== 'archived') return false;
    if (filters.category && book.category !== filters.category) return false;
    if (filters.subject && book.subject !== filters.subject) return false;
    if (filters.shelfId && book.shelfId !== filters.shelfId) return false;
    if (filters.availability === 'available' && num(book.availableCopies) <= 0) return false;
    if (filters.availability === 'unavailable' && num(book.availableCopies) > 0) return false;
    if (q) {
      const haystack = [book.title, book.author, book.isbn, book.bookCode, book.category, book.subject, book.publisher]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
  switch (filters.sort) {
    case 'title-desc': rows = sortBy(rows, 'title', 'desc'); break;
    case 'newest': rows = sortBy(rows, 'addedAt', 'desc'); break;
    case 'oldest': rows = sortBy(rows, 'addedAt', 'asc'); break;
    case 'popular': rows = sortBy(rows, 'timesBorrowed', 'desc'); break;
    case 'available': rows = sortBy(rows, 'availableCopies', 'desc'); break;
    default: rows = sortBy(rows, 'title', 'asc');
  }
  return rows;
}

export function bookCategoryOptions(books) {
  return unique([...DEFAULT_CATEGORIES, ...books.map((b) => b.category)]).sort((a, b) => a.localeCompare(b));
}

export function bookSubjectOptions(books) {
  return unique([...DEFAULT_SUBJECTS, ...books.map((b) => b.subject)]).sort((a, b) => a.localeCompare(b));
}

/** Cached counters derived from the physical copy records. */
function countersFromCopies(copies = []) {
  const count = (status) => copies.filter((copy) => copy.status === status).length;
  const available = count('available');
  const borrowed = count('borrowed');
  const reserved = count('reserved');
  const lost = count('lost');
  const damaged = count('damaged');
  return {
    totalCopies: copies.length,
    availableCopies: available,
    borrowedCopies: borrowed,
    reservedCopies: reserved,
    lostCopies: lost,
    damagedCopies: damaged,
    onShelfCopies: available + reserved,
    unavailableCopies: copies.length - available
  };
}

/* --------------------------------------------------------------- writes */
function assertCan(actor, permissions, what) {
  if (!actor || !permissions.some((permission) => can(actor, permission))) {
    throw new Error(`Your account cannot ${what}.`);
  }
}

function normalizeBookInput(input, shelf) {
  const title = String(input.title || '').trim();
  const author = String(input.author || '').trim();
  return {
    title,
    author,
    isbn: String(input.isbn || '').trim(),
    bookCode: String(input.bookCode || '').trim().toUpperCase(),
    subject: String(input.subject || '').trim() || 'General Knowledge',
    category: String(input.category || '').trim() || 'Other',
    description: String(input.description || '').trim(),
    publisher: String(input.publisher || '').trim(),
    publicationYear: input.publicationYear ? num(input.publicationYear) : null,
    shelfId: input.shelfId || shelf?.id || '',
    shelfLocation: String(input.shelfLocation || '').trim() || (shelf ? shelf.location : ''),
    academicLevel: ACADEMIC_LEVELS.includes(input.academicLevel) ? input.academicLevel : 'All levels',
    readingPurpose: READING_PURPOSES.includes(input.readingPurpose) ? input.readingPurpose : 'Supplementary reading',
    status: input.status === 'archived' ? 'archived' : 'active',
    featured: Boolean(input.featured),
    tags: unique([input.category, input.subject, ...(Array.isArray(input.tags) ? input.tags : [])].filter(Boolean))
  };
}

/**
 * Create a title together with its first physical copies.
 * @param {object} input form values
 * @param {object} actor signed-in staff member
 * @param {{copies?: number, condition?: string}} [options]
 */
export async function createBook(input, actor, options = {}) {
  assertCan(actor, ['books.manage'], 'add books');
  const shelf = input.shelfId ? await repo.get('shelves', input.shelfId) : null;
  const books = await listBooks();
  const copiesInLibrary = await listAllCopies();
  const base = normalizeBookInput(input, shelf);
  if (!base.title) throw new Error('A book title is required.');
  if (!base.author) throw new Error('An author is required.');
  if (!base.shelfId) throw new Error('Assign the book to a shelf.');

  const bookCode = base.bookCode || suggestBookCode(shelf, books);
  if (books.some((b) => String(b.bookCode).toUpperCase() === bookCode.toUpperCase())) {
    throw new Error(`Book code ${bookCode} is already used by another title.`);
  }
  const copyCount = Math.max(1, Math.min(500, num(options.copies ?? input.copies, 1)));
  const condition = COPY_CONDITIONS.includes(options.condition) ? options.condition : 'good';
  const bookId = uid('bk_');
  const createdAt = now();
  const bookDoc = {
    ...base,
    id: bookId,
    bookCode,
    totalCopies: 0,
    availableCopies: 0,
    borrowedCopies: 0,
    reservedCopies: 0,
    timesBorrowed: 0,
    addedAt: createdAt,
    addedBy: actor?.uid || null,
    updatedAt: createdAt
  };

  const newCopies = [];
  let workingCopies = [...copiesInLibrary];
  for (let i = 0; i < copyCount; i++) {
    const barcode = suggestBarcode(bookCode, workingCopies);
    if (!barcodeIsUnique(barcode, workingCopies)) throw new Error('Could not generate a unique barcode. Try again.');
    const copy = {
      id: `${bookId}_c${String(i + 1).padStart(2, '0')}`,
      bookId,
      bookTitle: base.title,
      barcode,
      shelfId: base.shelfId,
      status: 'available',
      condition,
      acquisitionDate: createdAt,
      currentLoanId: null,
      reservedFor: null,
      notes: '',
      createdAt
    };
    newCopies.push(copy);
    workingCopies = [...workingCopies, copy];
  }
  const counters = countersFromCopies(newCopies);
  Object.assign(bookDoc, counters);

  await repo.transaction(async (tx) => {
    await tx.create('books', bookDoc, bookId);
    for (const copy of newCopies) await tx.create('bookCopies', copy, copy.id);
  });

  await logActivity({
    actor, action: 'book.create', entityType: 'book', entityId: bookId,
    details: `Added “${base.title}” (${bookCode}) with ${copyCount} ${copyCount === 1 ? 'copy' : 'copies'}`
  });
  return { book: bookDoc, copies: newCopies };
}

export async function updateBook(bookId, patch, actor) {
  assertCan(actor, ['books.edit', 'books.manage', 'classification.manage'], 'edit books');
  const existing = await repo.get('books', bookId);
  if (!existing) throw new Error('Book not found.');
  const allowed = ['title', 'author', 'isbn', 'bookCode', 'subject', 'category', 'description', 'publisher',
    'publicationYear', 'shelfId', 'shelfLocation', 'academicLevel', 'readingPurpose',
    'status', 'featured', 'tags'];
  const clean = {};
  for (const key of allowed) {
    if (patch[key] !== undefined) clean[key] = patch[key];
  }
  if (clean.status !== undefined && clean.status !== existing.status) {
    const archiveChange = clean.status === 'archived' || existing.status === 'archived';
    if (archiveChange) assertCan(actor, ['books.archive', 'books.manage'], 'archive or restore books');
  }
  if (clean.title !== undefined) clean.title = String(clean.title).trim();
  if (clean.title === '') throw new Error('A book title is required.');
  if (clean.bookCode !== undefined) {
    const code = String(clean.bookCode).trim().toUpperCase();
    const all = await listBooks();
    if (all.some((b) => b.id !== bookId && String(b.bookCode).toUpperCase() === code)) {
      throw new Error(`Book code ${code} is already used by another title.`);
    }
    clean.bookCode = code;
  }
  clean.updatedAt = now();
  await repo.update('books', bookId, clean);

  // Keep denormalised copy titles/shelf in step with the title record.
  if (clean.title || clean.shelfId) {
    const copies = await listCopies(bookId);
    for (const copy of copies) {
      const patchCopy = {};
      if (clean.title) patchCopy.bookTitle = clean.title;
      if (clean.shelfId) patchCopy.shelfId = clean.shelfId;
      if (Object.keys(patchCopy).length) await repo.update('bookCopies', copy.id, patchCopy);
    }
  }
  await logActivity({
    actor, action: 'book.update', entityType: 'book', entityId: bookId,
    details: `Updated “${clean.title || existing.title}”${clean.status && clean.status !== existing.status ? ` · status ${clean.status}` : ''}`
  });
  return repo.get('books', bookId);
}

export async function archiveBook(bookId, actor) {
  assertCan(actor, ['books.archive', 'books.manage'], 'archive books');
  const copies = await listCopies(bookId);
  const book = await repo.get('books', bookId);
  await repo.update('books', bookId, { status: 'archived', archivedAt: now(), archivedBy: actor?.uid || null, updatedAt: now() });
  await logActivity({
    actor, action: 'book.archive', entityType: 'book', entityId: bookId,
    details: `Archived “${book?.title || bookId}”`
  });
}

/**
 * Permanently delete a title and its copy records (administrator only).
 * The records are removed from this computer's local database.
 */
export async function deleteBookRecord(bookId, actor) {
  if (!actor || actor.role !== 'super_admin') {
    throw new Error('Only an administrator can delete a book record.');
  }
  const book = await repo.get('books', bookId);
  if (!book) throw new Error('Book not found.');
  const copies = await listCopies(bookId);
  for (const copy of copies) await repo.remove('bookCopies', copy.id);
  await repo.remove('books', bookId);
  await logActivity({
    actor, action: 'book.delete', entityType: 'book', entityId: bookId,
    details: `Deleted “${book.title}” and ${copies.length} copy record${copies.length === 1 ? '' : 's'}`
  });
  return { book, copies: copies.length };
}

export async function restoreBook(bookId, actor) {
  assertCan(actor, ['books.archive', 'books.manage'], 'restore books');
  const book = await repo.get('books', bookId);
  await repo.update('books', bookId, { status: 'active', archivedAt: null, updatedAt: now() });
  await logActivity({
    actor, action: 'book.restore', entityType: 'book', entityId: bookId,
    details: `Restored “${book?.title || bookId}” to the active collection`
  });
}

/** Recalculate cached counters from the copies (single source of truth). */
export async function syncBookCounters(bookId) {
  // Internal counter rebuild; permission is checked by the calling operation.
  const copies = await listCopies(bookId);
  const counters = countersFromCopies(copies);
  const book = await repo.get('books', bookId);
  const borrowed = copies.filter((c) => c.status === 'borrowed').length;
  const update = { ...counters, updatedAt: now() };
  if (book) update.timesBorrowed = num(book.timesBorrowed);
  await repo.update('books', bookId, update);
  return { ...update, borrowed, copies };
}

/** Add more physical copies to an existing title. */
export async function addCopies(bookId, count, actor, { condition = 'good', shelfId = null } = {}) {
  assertCan(actor, ['copies.manage', 'books.manage'], 'add copies');
  const book = await repo.get('books', bookId);
  if (!book) throw new Error('Book not found.');
  const copies = await listAllCopies();
  const bookCopies = copies.filter((c) => c.bookId === bookId);
  const qty = Math.max(1, Math.min(200, num(count, 1)));
  const created = [];
  let working = copies;
  for (let i = 0; i < qty; i++) {
    const barcode = suggestBarcode(book.bookCode, working.filter((c) => c.bookId === bookId));
    const copy = {
      id: uid('cp_'),
      bookId,
      bookTitle: book.title,
      barcode,
      shelfId: shelfId || book.shelfId,
      status: 'available',
      condition: COPY_CONDITIONS.includes(condition) ? condition : 'good',
      acquisitionDate: now(),
      currentLoanId: null,
      reservedFor: null,
      notes: '',
      createdAt: now()
    };
    await repo.create('bookCopies', copy, copy.id);
    working = [...working, copy];
    created.push(copy);
  }
  await syncBookCounters(bookId);
  await logActivity({
    actor, action: 'copy.added', entityType: 'book', entityId: bookId,
    details: `Added ${qty} ${qty === 1 ? 'copy' : 'copies'} of “${book.title}” (${created.map((c) => c.barcode).join(', ')})`
  });
  return created;
}

/** Update a copy's shelf, condition, inventory status or note. */
export async function updateCopy(copyId, patch, actor) {
  assertCan(actor, ['copies.manage', 'books.manage'], 'manage copies');
  const copy = await repo.get('bookCopies', copyId);
  if (!copy) throw new Error('Copy not found.');
  const allowed = ['shelfId', 'condition', 'notes', 'status'];
  const clean = {};
  for (const key of allowed) {
    if (patch[key] !== undefined) clean[key] = patch[key];
  }
  if (clean.status && !COPY_STATUSES.includes(clean.status)) throw new Error('Choose a valid inventory status.');
  clean.updatedAt = now();
  await repo.update('bookCopies', copyId, clean);
  if (clean.status) await syncBookCounters(copy.bookId);
  await logActivity({
    actor, action: 'copy.updated', entityType: 'bookCopy', entityId: copyId,
    details: `Updated copy ${copy.barcode}${clean.status ? ` → ${clean.status}` : ''}${clean.condition ? ` · condition ${clean.condition}` : ''}`
  });
  return { ...copy, ...clean };
}

/** Titles sharing a copy barcode prefix (used by the scanner). */
export async function bookForCopy(copy) {
  if (!copy) return null;
  return repo.get('books', copy.bookId);
}
