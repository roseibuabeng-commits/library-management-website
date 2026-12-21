/**
 * Add or edit a book record: catalogue details, shelf assignment, exact shelf
 * location and the initial batch of physical copies. No cover artwork is used.
 */
import { icon } from '../../core/icons.js';
import { shelfLabel, openLabelSheet } from '../../portal/shared.js';
import { toast, validateForm, setButtonLoading, emptyState, openModal } from '../../core/ui.js';
import { escapeHtml as esc, num } from '../../core/util.js';
import {
  createBook, updateBook, getBook, listBooks, listCopies,
  bookCategoryOptions, bookSubjectOptions, suggestBookCode
} from '../../services/books.js';
import { listShelves } from '../../services/shelves.js';
import { pageHref } from '../../portal/links.js';
import { can } from '../../core/permissions.js';

export const title = 'Add New Book';
export const permission = 'books.manage';

const COPY_STATUSES = ['available', 'lost', 'damaged', 'repair', 'withdrawn'];

export async function render(container, ctx) {
  const isEdit = Boolean(ctx.params.id);
  const [shelves, books] = await Promise.all([listShelves({ includeArchived: false }), listBooks()]);
  const existing = isEdit ? await getBook(ctx.params.id) : null;
  if (isEdit && !existing) {
    container.innerHTML = emptyState({
      iconName: 'books', title: 'Book not found', message: 'This record may have been removed.',
      action: '<a class="btn btn-primary" href="' + pageHref('books') + '">Back to collection</a>'
    });
    return;
  }
  if (!shelves.length) {
    container.innerHTML = emptyState({
      iconName: 'shelves', title: 'Create a shelf first',
      message: 'Every book must be assigned to a shelf so the copy can be found in the library.',
      action: can(ctx.user, 'shelves.manage') ? `<a class="btn btn-primary" href="${pageHref('shelves')}">Manage shelves</a>` : ''
    });
    return;
  }
  const categories = bookCategoryOptions(books);
  const subjects = bookSubjectOptions(books);
  const firstShelf = shelves[0];
  const code = existing ? existing.bookCode : suggestBookCode(firstShelf, books);
  const copies = isEdit ? await listCopies(existing.id) : [];
  const currentShelf = existing ? shelves.find((shelf) => shelf.id === existing.shelfId) : firstShelf;

  ctx.setTitle(isEdit ? 'Edit book' : 'Add new book');
  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${isEdit ? 'Edit book details' : 'Add a new book'}</h1>
        <p>${isEdit
          ? `Updating “${esc(existing.title)}” · ${esc(existing.bookCode)} · ${copies.length} physical ${copies.length === 1 ? 'copy' : 'copies'}.`
          : 'Create the catalogue record first. Each physical copy receives its own barcode and QR label.'}</p>
      </div>
      <div class="actions">
        <a class="btn btn-secondary" href="${pageHref('books')}">${icon('arrowLeft')} Back to collection</a>
        ${isEdit ? `<button type="button" class="btn btn-secondary" id="print-labels">${icon('printer')} Print labels</button>` : ''}
      </div>
    </div>

    <form id="book-form" novalidate>
      <div class="dashboard-grid">
        <div class="stack">
          <div class="card">
            <div class="card-header"><h2>Catalogue details</h2></div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field span-2">
                  <label for="title">Book title <span class="text-red">*</span></label>
                  <input class="input" id="title" name="title" required maxlength="180" value="${esc(existing?.title || '')}" placeholder="e.g. Core Mathematics for Senior High Schools">
                </div>
                <div class="field">
                  <label for="author">Author <span class="text-red">*</span></label>
                  <input class="input" id="author" name="author" required maxlength="120" value="${esc(existing?.author || '')}" placeholder="e.g. A. K. Adjei">
                </div>
                <div class="field">
                  <label for="isbn">ISBN</label>
                  <input class="input" id="isbn" name="isbn" maxlength="20" value="${esc(existing?.isbn || '')}" placeholder="13-digit ISBN (optional for periodicals)">
                </div>
                <div class="field">
                  <label for="category">Category <span class="text-red">*</span></label>
                  <select class="select" id="category" name="category" required>
                    <option value="">Choose a category</option>
                    ${categories.map((category) => `<option value="${esc(category)}" ${existing?.category === category ? 'selected' : ''}>${esc(category)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="subject">Subject <span class="text-red">*</span></label>
                  <select class="select" id="subject" name="subject" required>
                    <option value="">Choose a subject</option>
                    ${subjects.map((subject) => `<option value="${esc(subject)}" ${existing?.subject === subject ? 'selected' : ''}>${esc(subject)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="publisher">Publisher</label>
                  <input class="input" id="publisher" name="publisher" maxlength="120" value="${esc(existing?.publisher || '')}">
                </div>
                <div class="field">
                  <label for="publicationYear">Publication year</label>
                  <input class="input" id="publicationYear" name="publicationYear" type="number" min="1400" max="${new Date().getFullYear() + 1}" value="${existing?.publicationYear || ''}">
                </div>
                <div class="field span-2">
                  <label for="description">Description</label>
                  <textarea class="textarea" id="description" name="description" maxlength="1200" placeholder="Short summary of the book and its contents.">${esc(existing?.description || '')}</textarea>
                  <span class="hint">Keep it to two or three sentences.</span>
                </div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h2>Shelf and copies</h2></div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field">
                  <label for="shelfId">Shelf <span class="text-red">*</span></label>
                  <select class="select" id="shelfId" name="shelfId" required>
                    <option value="">Choose a shelf</option>
                    ${shelves.map((shelf) => `<option value="${esc(shelf.id)}" ${existing?.shelfId === shelf.id ? 'selected' : ''}>${esc(shelf.name)} (${esc(shelf.code)})</option>`).join('')}
                  </select>
                  <span class="hint" id="shelf-hint">${esc(shelfLabel(currentShelf))}</span>
                </div>
                <div class="field">
                  <label for="shelfLocation">Exact shelf location <span class="text-red">*</span></label>
                  <input class="input" id="shelfLocation" name="shelfLocation" maxlength="120" required
                    value="${esc(existing?.shelfLocation || currentShelf?.location || '')}"
                    placeholder="e.g. Bay B, Shelf 3, Row 2">
                  <span class="hint">Where a staff member should stand to find this title.</span>
                </div>
                <div class="field">
                  <label for="bookCode">Book code</label>
                  <input class="input mono" id="bookCode" name="bookCode" value="${esc(code)}" maxlength="16">
                  <span class="hint">Used to build copy barcodes, e.g. TSS-MAT-0001-01.</span>
                </div>
                ${isEdit ? `
                  <div class="field">
                    <label>Physical copies</label>
                    <input class="input" value="${copies.length}" disabled>
                    <span class="hint"><a href="${pageHref('books')}">Return to the collection</a> to add copies or print labels.</span>
                  </div>
                  <div class="field">
                    <label>Record status</label>
                    <select class="select" name="status">
                      <option value="active" ${existing.status !== 'archived' ? 'selected' : ''}>Active</option>
                      <option value="archived" ${existing.status === 'archived' ? 'selected' : ''}>Archived</option>
                    </select>
                  </div>
                ` : `
                  <div class="field">
                    <label for="copies">Number of physical copies <span class="text-red">*</span></label>
                    <input class="input" id="copies" name="copies" type="number" min="1" max="200" value="1" required>
                    <span class="hint">Barcodes are generated automatically.</span>
                  </div>
                  <div class="field">
                    <label for="available-preview">Available copies</label>
                    <input class="input" id="available-preview" value="1" disabled>
                    <span class="hint">New copies are recorded as available.</span>
                  </div>
                  <div class="field">
                    <label for="condition">Condition of new copies</label>
                    <select class="select" id="condition" name="condition">
                      <option value="new">New</option>
                      <option value="good" selected>Good</option>
                      <option value="fair">Fair</option>
                    </select>
                  </div>
                `}
              </div>
            </div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-body stack">
              <button type="submit" class="btn btn-primary btn-lg btn-block" id="save-book">
                ${icon('save')} ${isEdit ? 'Save changes' : 'Add book to collection'}
              </button>
              <a class="btn btn-secondary btn-block" href="${pageHref('books')}">Cancel</a>
              <p class="hint mb-0 center">${isEdit ? 'Changes update the catalogue and quantity totals immediately.' : 'The new title appears in the catalogue as soon as it is saved.'}</p>
            </div>
          </div>

          ${isEdit ? `
            <div class="card">
              <div class="card-header"><h2>Copy status</h2></div>
              <div class="card-body">
                ${COPY_STATUSES.map((status) => {
                  const count = copies.filter((copy) => copy.status === status).length;
                  return `<div class="row-between small" style="padding:.25rem 0"><span class="muted">${status[0].toUpperCase()}${status.slice(1)}</span><strong>${count}</strong></div>`;
                }).join('')}
                <div class="divider" style="margin:.5rem 0"></div>
                <button type="button" class="btn btn-secondary btn-sm btn-block" id="manage-copies">${icon('books')} Manage copies</button>
              </div>
            </div>` : ''}
        </div>
      </div>
    </form>
  `;

  /* --------------------------------------------------------- behaviour */
  const form = container.querySelector('#book-form');
  const shelfSelect = form.elements.shelfId;
  const shelfHint = container.querySelector('#shelf-hint');
  const codeInput = form.elements.bookCode;
  const locationInput = form.elements.shelfLocation;
  let manualCode = Boolean(existing);
  let manualLocation = Boolean(existing?.shelfLocation);

  function updateShelfHint() {
    const shelf = shelves.find((item) => item.id === shelfSelect.value);
    shelfHint.textContent = shelfLabel(shelf);
    if (shelf && !manualLocation) locationInput.value = shelf.location || '';
    if (!isEdit && !manualCode && shelf) codeInput.value = suggestBookCode(shelf, books);
  }
  shelfSelect.addEventListener('change', updateShelfHint);
  const copiesInput = form.elements.copies;
  const availablePreview = container.querySelector('#available-preview');
  if (copiesInput && availablePreview) {
    const syncAvailable = () => { availablePreview.value = Math.max(0, num(copiesInput.value, 1)); };
    copiesInput.addEventListener('input', syncAvailable);
    syncAvailable();
  }
  codeInput.addEventListener('input', () => { manualCode = true; });
  locationInput.addEventListener('input', () => { manualLocation = true; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { valid, values } = validateForm(form, {
      title: { required: true, min: 2, label: 'Title' },
      author: { required: true, min: 2, label: 'Author' },
      category: { required: true, label: 'Category' },
      subject: { required: true, label: 'Subject' },
      shelfId: { required: true, label: 'Shelf' },
      shelfLocation: { required: true, min: 2, label: 'Exact shelf location' },
      bookCode: {
        required: true,
        pattern: /^[A-Z]{2,5}-\d{1,5}$/i,
        message: 'Book code must look like MAT-0001 (shelf code, dash, number).'
      },
      isbn: {
        validate: (value) => (value && !/^[\dXx-]{10,17}$/.test(String(value).trim())
          ? 'Enter a valid ISBN (10 or 13 digits, dashes allowed) or leave it empty.' : '')
      },
      publicationYear: {
        validate: (value) => (value && (num(value) < 1400 || num(value) > new Date().getFullYear() + 1)
          ? 'Enter a realistic publication year.' : '')
      },
      copies: {
        validate: (value) => {
          const count = Number(value);
          return Number.isInteger(count) && count >= 1 && count <= 200
            ? '' : 'Enter a whole number of copies between 1 and 200.';
        },
        label: 'Number of copies'
      }
    });
    if (!valid) { toast('Please correct the highlighted fields.', 'error'); return; }

    const btn = container.querySelector('#save-book');
    setButtonLoading(btn, true, isEdit ? 'Saving…' : 'Adding…');
    const payload = {
      title: values.title,
      author: values.author,
      isbn: values.isbn,
      bookCode: String(values.bookCode || '').toUpperCase(),
      category: values.category,
      subject: values.subject,
      publisher: values.publisher,
      publicationYear: values.publicationYear ? num(values.publicationYear) : null,
      description: values.description,
      shelfId: values.shelfId,
      shelfLocation: values.shelfLocation
    };

    try {
      if (isEdit) {
        payload.status = values.status || existing.status;
        await updateBook(existing.id, payload, ctx.user);
        toast('Book details saved.', 'success');
        ctx.navigate('books');
        return;
      }
      const copyCount = num(values.copies, 1);
      const { book, copies: created } = await createBook(payload, ctx.user, { copies: copyCount, condition: values.condition });
      const shelf = shelves.find((item) => item.id === book.shelfId);
      let printing = false;
      openModal({
        title: 'Title added to the collection',
        body: `
          <div class="alert alert-success">${icon('checkCircle')}<div>“${esc(book.title)}” is now in the catalogue with ${created.length} ${created.length === 1 ? 'copy' : 'copies'}.</div></div>
          <dl class="detail-list mt-2">
            <dt>Book code</dt><dd class="mono">${esc(book.bookCode)}</dd>
            <dt>Shelf</dt><dd>${esc(shelf ? shelfLabel(shelf) : '—')}</dd>
            <dt>Exact location</dt><dd>${esc(book.shelfLocation || '—')}</dd>
            <dt>Barcodes</dt><dd class="mono small">${created.map((copy) => esc(copy.barcode)).join('<br>')}</dd>
          </dl>
          <p class="small muted mt-2">Print and attach a label to each copy so it can be identified on the shelf.</p>`,
        footer: `<a class="btn btn-secondary" href="${pageHref('books')}">Back to collection</a>
          <button type="button" class="btn btn-primary" data-print>${icon('printer')} Print labels now</button>`,
        onMount: ({ root, close }) => {
          root.querySelector('[data-print]').addEventListener('click', () => {
            printing = true;
            close();
            openLabelSheet(book, created);
          });
        },
        onClose: () => { if (!printing) ctx.navigate('books'); }
      });
    } catch (err) {
      console.error(err);
      toast(err.message || 'The book could not be saved.', 'error');
      setButtonLoading(btn, false);
    }
  });

  container.querySelector('#print-labels')?.addEventListener('click', () => openLabelSheet(existing, copies));
  container.querySelector('#manage-copies')?.addEventListener('click', () => ctx.navigate('books'));
}

