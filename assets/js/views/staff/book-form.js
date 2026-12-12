/**
 * Add / edit a book title, including cover upload, shelf assignment and the
 * initial batch of physical copies.
 */
import { icon } from '../../core/icons.js';
import { bookCover, shelfLabel, openLabelSheet } from '../../portal/shared.js';
import { toast, validateForm, setButtonLoading, emptyState } from '../../core/ui.js';
import { escapeHtml as esc, num, now } from '../../core/util.js';
import {
  createBook, updateBook, getBook, listBooks, listCopies, bookCategoryOptions,
  bookSubjectOptions, suggestBookCode, DEFAULT_CATEGORIES, DEFAULT_SUBJECTS
} from '../../services/books.js';
import { listShelves } from '../../services/shelves.js';
import { uploadCoverImage, isImage } from '../../services/storage.js';
import { openModal } from '../../core/ui.js';
import { runProtectedChange } from '../../portal/approval.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Add New Book';
export const permission = 'books.manage';

export async function render(container, ctx) {
  const isEdit = Boolean(ctx.params.id);
  const [shelves, books] = await Promise.all([listShelves({ includeArchived: false }), listBooks()]);
  const existing = isEdit ? await getBook(ctx.params.id) : null;
  if (isEdit && !existing) {
    container.innerHTML = emptyState({ iconName: 'books', title: 'Book not found', message: 'This record may have been removed.', action: '<a class="btn btn-primary" href="' + pageHref('books') + '">Back to collection</a>' });
    return;
  }
  if (!shelves.length) {
    container.innerHTML = emptyState({
      iconName: 'shelves', title: 'Create a shelf first',
      message: 'Every book must be assigned to a shelf so students can find the physical copy.',
      action: '<a class="btn btn-primary" href="' + pageHref('shelves') + '">Manage shelves</a>'
    });
    return;
  }
  const categories = bookCategoryOptions(books);
  const subjects = bookSubjectOptions(books);
  const firstShelf = shelves[0];
  const code = existing ? existing.bookCode : suggestBookCode(firstShelf, books);
  const copies = isEdit ? await listCopies(existing.id) : [];

  ctx.setTitle(isEdit ? 'Edit book' : 'Add new book');
  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${isEdit ? 'Edit book details' : 'Add a new book'}</h1>
        <p>${isEdit
          ? `Updating “${esc(existing.title)}” · ${esc(existing.bookCode)} · ${copies.length} physical ${copies.length === 1 ? 'copy' : 'copies'}.`
          : 'Create the catalogue record first. Each physical copy gets its own barcode and QR label.'}</p>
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
                  <input class="input" id="title" name="title" required maxlength="180" value="${esc(existing?.title || '')}" placeholder="e.g. Things Fall Apart">
                </div>
                <div class="field">
                  <label for="author">Author <span class="text-red">*</span></label>
                  <input class="input" id="author" name="author" required maxlength="120" value="${esc(existing?.author || '')}" placeholder="e.g. Chinua Achebe">
                </div>
                <div class="field">
                  <label for="isbn">ISBN</label>
                  <input class="input" id="isbn" name="isbn" maxlength="20" value="${esc(existing?.isbn || '')}" placeholder="13-digit ISBN (optional for periodicals)">
                </div>
                <div class="field">
                  <label for="category">Category <span class="text-red">*</span></label>
                  <select class="select" id="category" name="category" required>
                    <option value="">Choose a category</option>
                    ${categories.map((c) => `<option value="${esc(c)}" ${existing?.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="subject">Subject <span class="text-red">*</span></label>
                  <select class="select" id="subject" name="subject" required>
                    <option value="">Choose a subject</option>
                    ${subjects.map((s) => `<option value="${esc(s)}" ${existing?.subject === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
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
                  <textarea class="textarea" id="description" name="description" maxlength="1200" placeholder="Short summary shown to students in the catalogue.">${esc(existing?.description || '')}</textarea>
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
                    ${shelves.map((s) => `<option value="${esc(s.id)}" ${existing?.shelfId === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.code)})</option>`).join('')}
                  </select>
                  <span class="hint" id="shelf-hint">${esc(shelfLabel(existing ? shelves.find((s) => s.id === existing.shelfId) : firstShelf))}</span>
                </div>
                <div class="field">
                  <label for="bookCode">Book code</label>
                  <input class="input mono" id="bookCode" name="bookCode" value="${esc(code)}" maxlength="16">
                  <span class="hint">Used to build copy barcodes, e.g. TSS-FIC-0001-01.</span>
                </div>
                ${isEdit ? `
                  <div class="field">
                    <label>Physical copies</label>
                    <input class="input" value="${copies.length}" disabled>
                    <span class="hint"><a href="${pageHref('books')}">Return to the collection</a> to add copies or edit labels.</span>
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
                    <span class="hint">New copies are available until they are borrowed.</span>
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
              <label class="checkbox mt-1">
                <input type="checkbox" name="featured" ${existing?.featured ? 'checked' : ''}>
                <span>Feature this title in student recommendations</span>
              </label>
            </div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-header"><h2>Cover image</h2></div>
            <div class="card-body">
              <div id="cover-preview" style="max-width:190px;margin:0 auto 1rem">
                ${existing?.coverUrl ? bookCover(existing) : `
                  <div class="book-cover"><div class="cover-fallback" style="background:linear-gradient(150deg,#0b2545,#123a5f)">
                    <span class="cf-mark">TSS Library</span>
                    <span class="cf-title">Cover preview</span>
                    <span class="cf-author">Upload an image</span>
                  </div></div>`}
              </div>
              <div class="field mb-0">
                <label for="cover-file">Upload cover (JPG, PNG or WebP, max 4 MB)</label>
                <input class="input" id="cover-file" type="file" accept="image/png,image/jpeg,image/webp">
                <span class="hint">Images are resized automatically. Leave empty to use the designed cover.</span>
              </div>
              ${existing?.coverUrl ? '<button type="button" class="btn btn-ghost btn-sm mt-1" id="remove-cover">Remove cover image</button>' : ''}
            </div>
          </div>

          <div class="card">
            <div class="card-body stack">
              <button type="submit" class="btn btn-primary btn-lg btn-block" id="save-book">
                ${icon('save')} ${isEdit ? 'Save changes' : 'Add book to collection'}
              </button>
              <a class="btn btn-secondary btn-block" href="${pageHref('books')}">Cancel</a>
              <p class="hint mb-0 center">Titles with copies on loan cannot be archived until the copies are returned.</p>
            </div>
          </div>

          ${isEdit ? `
            <div class="card">
              <div class="card-header"><h2>Copy status</h2></div>
              <div class="card-body">
                ${['available', 'borrowed', 'reserved', 'lost', 'damaged'].map((status) => {
                  const count = copies.filter((c) => c.status === status).length;
                  return `<div class="row-between small" style="padding:.25rem 0"><span class="muted">${status}</span><strong>${count}</strong></div>`;
                }).join('')}
                <div class="divider" style="margin:.5rem 0"></div>
                <button type="button" class="btn btn-secondary btn-sm btn-block" id="manage-copies">${icon('books')} Manage copies on the record</button>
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
  let coverValue = { coverUrl: existing?.coverUrl || '', coverPath: existing?.coverPath || '' };
  let manualCode = Boolean(existing);

  function updateShelfHint() {
    const shelf = shelves.find((s) => s.id === shelfSelect.value);
    shelfHint.textContent = shelfLabel(shelf);
    if (!isEdit && !manualCode && shelf) {
      codeInput.value = suggestBookCode(shelf, books);
    }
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

  const coverInput = container.querySelector('#cover-file');
  coverInput.addEventListener('change', async () => {
    const file = coverInput.files && coverInput.files[0];
    if (!file) return;
    if (!isImage(file)) { toast('Choose a JPG, PNG or WebP image.', 'error'); coverInput.value = ''; return; }
    try {
      toast('Uploading cover…', 'info', { timeout: 1500 });
      coverValue = await uploadCoverImage(file);
      const preview = container.querySelector('#cover-preview');
      preview.innerHTML = `<img src="${esc(coverValue.coverUrl)}" alt="Cover preview" style="width:100%;border-radius:10px;box-shadow:var(--shadow-md)">`;
      toast('Cover uploaded.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  const removeCover = container.querySelector('#remove-cover');
  if (removeCover) removeCover.addEventListener('click', () => {
    coverValue = { coverUrl: '', coverPath: '' };
    container.querySelector('#cover-preview').innerHTML = `
      <div class="book-cover"><div class="cover-fallback" style="background:linear-gradient(150deg,#0b2545,#123a5f)">
        <span class="cf-mark">TSS Library</span><span class="cf-title">Cover removed</span><span class="cf-author">The designed cover will be used</span>
      </div></div>`;
    toast('Cover image removed.', 'info');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { valid, values } = validateForm(form, {
      title: { required: true, min: 2, label: 'Title' },
      author: { required: true, min: 2, label: 'Author' },
      category: { required: true, label: 'Category' },
      subject: { required: true, label: 'Subject' },
      shelfId: { required: true, label: 'Shelf' },
      bookCode: {
        required: true,
        pattern: /^[A-Z]{2,5}-\d{1,5}$/i,
        message: 'Book code must look like FIC-0001 (shelf code, dash, number).'
      },
      isbn: {
        validate: (value) => (value && !/^[\dXx-]{10,17}$/.test(String(value).trim())
          ? 'Enter a valid ISBN (10 or 13 digits, dashes allowed) or leave it empty.' : '')
      },
      publicationYear: {
        validate: (value) => (value && (num(value) < 1400 || num(value) > new Date().getFullYear() + 1)
          ? 'Enter a realistic publication year.' : '')
      },
      copies: { min: 1, max: 200, label: 'Number of copies' }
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
      shelfLocation: values.shelfLocation,
      coverUrl: coverValue.coverUrl,
      coverPath: coverValue.coverPath,
      featured: Boolean(values.featured)
    };
    try {
      if (isEdit) {
        payload.status = values.status || existing.status;
        const run = await runProtectedChange({
          user: ctx.user,
          key: 'bookEdit',
          type: 'book.update',
          targetId: existing.id,
          targetLabel: payload.title,
          before: existing,
          proposed: { patch: payload },
          direct: () => updateBook(existing.id, payload, ctx.user),
          successMessage: 'Book details saved.'
        });
        if (run.status !== 'cancelled') ctx.navigate(run.status === 'queued' ? 'approvals' : 'books');
      } else {
        const copyCount = num(values.copies, 1);
        const run = await runProtectedChange({
          user: ctx.user,
          key: 'bookAdd',
          type: 'book.create',
          targetLabel: payload.title,
          proposed: { book: payload, copies: copyCount, condition: values.condition },
          direct: () => createBook(payload, ctx.user, { copies: copyCount, condition: values.condition }),
          successMessage: `“${payload.title}” added to the collection.`
        });
        if (run.status === 'queued') {
          ctx.navigate('approvals');
        } else if (run.status === 'applied') {
          const { book, copies: created } = run.outcome;
          const shelf = shelves.find((s) => s.id === book.shelfId);
          openModal({
            title: 'Title added to the collection',
            body: `
              <div class="alert alert-success">${icon('checkCircle')}<div>“${esc(book.title)}” is now in the catalogue with ${created.length} ${created.length === 1 ? 'copy' : 'copies'}.</div></div>
              <dl class="detail-list mt-2">
                <dt>Book code</dt><dd class="mono">${esc(book.bookCode)}</dd>
                <dt>Shelf</dt><dd>${esc(shelf ? shelfLabel(shelf) : '—')}</dd>
                <dt>Barcodes</dt><dd class="mono small">${created.map((c) => esc(c.barcode)).join('<br>')}</dd>
              </dl>
              <p class="small muted mt-2">Print and attach a label to each copy so it can be scanned at the desk.</p>`,
            footer: `<a class="btn btn-secondary" href="${pageHref('books')}">Back to collection</a>
              <button type="button" class="btn btn-primary" data-print>${icon('printer')} Print labels now</button>`,
            onMount: ({ root, close }) => {
              root.querySelector('[data-print]').addEventListener('click', () => {
                close();
                openLabelSheet(book, created);
              });
            }
          });
          ctx.navigate('books');
        }
      }
    } catch (err) {
      console.error(err);
      toast(err.message || 'The book could not be saved.', 'error');
      setButtonLoading(btn, false);
    }
  });

  const printLabels = container.querySelector('#print-labels');
  if (printLabels) printLabels.addEventListener('click', () => openLabelSheet(existing, copies));
  const manageCopies = container.querySelector('#manage-copies');
  if (manageCopies) manageCopies.addEventListener('click', () => ctx.navigate('books'));
}
