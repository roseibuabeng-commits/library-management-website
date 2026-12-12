/**
 * Book details — a full page for one catalogue title, with its shelf location,
 * copy availability and the reserve action. Opened from the catalogue with
 * `book-details.html?id=<bookId>`.
 */
import { icon } from '../../core/icons.js';
import { emptyState, badge } from '../../core/ui.js';
import { escapeHtml as esc, formatNumber, num, truncate } from '../../core/util.js';
import { getBook, listCopies } from '../../services/books.js';
import { listShelves } from '../../services/shelves.js';
import { reservationsForBook } from '../../services/reservations.js';
import { bookCover, availabilityBadge, shelfLabel, reserveBook, openBookDetail } from '../../portal/shared.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Book Details';
export const permission = 'catalogue.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const bookId = ctx.query.get('id') || ctx.params.id;
  if (!bookId) {
    container.innerHTML = emptyState({
      iconName: 'books',
      title: 'Choose a book',
      message: 'Open a title from the catalogue to see its details and shelf location.',
      action: `<a class="btn btn-primary" href="${pageHref('catalogue')}">Browse the catalogue</a>`
    });
    return;
  }

  let book;
  try {
    book = await getBook(bookId);
  } catch {
    book = null;
  }
  if (!book) {
    container.innerHTML = emptyState({
      iconName: 'books',
      title: 'Book not found',
      message: 'This title may have been archived or removed from the catalogue.',
      action: `<a class="btn btn-primary" href="${pageHref('catalogue')}">Back to the catalogue</a>`
    });
    return;
  }

  const [copies, shelves, queue] = await Promise.all([
    listCopies(book.id),
    listShelves(),
    reservationsForBook(book.id).catch(() => [])
  ]);

  const shelf = shelves.find((s) => s.id === book.shelfId) || null;
  const onShelf = copies.filter((c) => c.status === 'available');
  const waiting = queue.filter((r) => ['pending', 'ready'].includes(r.status));
  const categories = [book.category, book.subject, book.academicLevel, book.readingPurpose].filter(Boolean);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <a href="${pageHref('catalogue')}" class="small muted" style="display:inline-flex;align-items:center;gap:.3rem;margin-bottom:.5rem">
          ${icon('arrowLeft')} Back to the catalogue
        </a>
        <h1>${esc(book.title)}</h1>
        <p>${esc(book.author || 'Author not recorded')}${book.publicationYear ? ` · ${esc(String(book.publicationYear))}` : ''}</p>
      </div>
      <div class="actions">
        ${availabilityBadge(book)}
      </div>
    </div>

    <div class="dashboard-grid">
      <div class="stack">
        <div class="card">
          <div class="card-body">
            <div class="row" style="align-items:flex-start;gap:1.25rem;flex-wrap:wrap">
              <div style="width:140px;max-width:38vw;flex:none">${bookCover(book, { className: 'cover-thumb-lg' })}</div>
              <div style="min-width:0;flex:1">
                <div class="chip-row mb-2">
                  ${categories.map((value) => `<span class="chip">${esc(value)}</span>`).join('') || '<span class="chip">Unclassified</span>'}
                </div>
                <dl class="detail-list">
                  <dt>Book code</dt><dd class="mono">${esc(book.bookCode || '—')}</dd>
                  <dt>ISBN</dt><dd class="mono">${esc(book.isbn || 'Not recorded')}</dd>
                  <dt>Publisher</dt><dd>${esc(book.publisher || 'Not recorded')}</dd>
                  <dt>Language</dt><dd>${esc(book.language || 'English')}</dd>
                  <dt>Shelf</dt><dd>${esc(shelf ? shelfLabel(shelf) : 'Not assigned')}</dd>
                  <dt>Status</dt><dd>${book.status === 'archived' ? badge('Archived', 'default') : badge('In the catalogue', 'green')}</dd>
                </dl>
                ${book.description ? `<p class="small mt-2" style="white-space:pre-wrap">${esc(book.description)}</p>` : ''}
                ${(book.keywords || []).length ? `<p class="hint mt-2">Keywords: ${esc((book.keywords || []).join(', '))}</p>` : ''}
              </div>
            </div>
          </div>
        </div>

        <div class="card mt-3">
          <div class="card-header"><h2>Availability</h2><span class="small muted">Each physical copy has its own barcode</span></div>
          <div class="card-body">
            <div class="grid grid-3">
              <div class="card card-flat" style="padding:.85rem"><div class="stat-label">Total copies</div><div class="strong" style="font-size:1.25rem">${formatNumber(book.totalCopies)}</div></div>
              <div class="card card-flat" style="padding:.85rem"><div class="stat-label">On shelf</div><div class="strong" style="font-size:1.25rem">${formatNumber(onShelf.length)}</div></div>
              <div class="card card-flat" style="padding:.85rem"><div class="stat-label">Waiting queue</div><div class="strong" style="font-size:1.25rem">${formatNumber(waiting.length)}</div></div>
            </div>
            <div class="table-wrap mt-2">
              <table class="table table-compact">
                <thead><tr><th>Copy</th><th>Barcode</th><th>Condition</th><th>Status</th></tr></thead>
                <tbody>
                  ${copies.map((copy) => `
                    <tr>
                      <td class="small">Copy ${esc(String(copy.copyNumber || '—'))}</td>
                      <td class="mono small">${esc(copy.barcode)}</td>
                      <td class="small">${esc(copy.condition || 'good')}</td>
                      <td>${badge(
                        copy.status === 'available' ? 'On shelf' : copy.status === 'borrowed' ? 'On loan' : copy.status === 'reserved' ? 'On hold' : copy.status,
                        copy.status === 'available' ? 'green' : copy.status === 'borrowed' ? 'navy' : copy.status === 'reserved' ? 'amber' : 'default'
                      )}</td>
                    </tr>`).join('') || '<tr><td colspan="4" class="small muted">No copies recorded for this title.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>Reserve this book</h2></div>
          <div class="card-body">
            <p class="small muted">Reservations are held at the circulation desk for a few days once a copy is ready. Routine borrowing happens at the desk — this page only places the hold.</p>
            <button type="button" class="btn btn-primary btn-block mt-2" id="reserve-book" ${num(book.availableCopies) > 0 ? '' : ''}>
              ${icon('bookmark')} ${num(book.availableCopies) > 0 ? 'Reserve a copy' : 'Join the waiting queue'}
            </button>
            <button type="button" class="btn btn-secondary btn-block mt-1" id="preview-book">
              ${icon('eye')} Quick preview
            </button>
            <p class="hint mt-2">Hold period and limits are set by the library in System Settings.</p>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Where to find it</h2></div>
          <div class="card-body tight">
            <dl class="detail-list compact">
              <dt>Shelf</dt><dd>${esc(shelf ? shelf.name : 'Unassigned')}</dd>
              <dt>Code</dt><dd class="mono">${esc(shelf ? shelf.code : '—')}</dd>
              <dt>Location</dt><dd>${esc(shelf ? shelf.location : 'Ask at the circulation desk')}</dd>
            </dl>
            <p class="hint" style="padding:.9rem 1rem 0">Copy labels show the shelf code and copy number, so ${esc(truncate(book.bookCode || 'the book code', 18))}-01 is copy one on that shelf.</p>
          </div>
        </div>
      </div>
    </div>`;

  container.querySelector('#reserve-book').addEventListener('click', () => {
    reserveBook({ bookId: book.id, user, onDone: () => ctx.refresh() });
  });
  container.querySelector('#preview-book').addEventListener('click', () => {
    openBookDetail({ bookId: book.id, user, portal: 'student', onChanged: () => ctx.refresh() });
  });
}
