/**
 * Books Collection — searchable, filterable inventory of titles.
 */
import { icon } from '../../core/icons.js';
import { bookCover, openBookDetail } from '../../portal/shared.js';
import {
  emptyState, paginate, paginationHtml, toast, statusBadge, confirmDialog
} from '../../core/ui.js';
import {
  escapeHtml as esc, debounce, downloadCsv, formatDate, formatNumber, num, truncate
} from '../../core/util.js';
import { can, isAdministrator } from '../../core/permissions.js';
import {
  listBooks, listAllCopies, filterBooks, bookCategoryOptions, bookSubjectOptions, archiveBook, restoreBook, deleteBookRecord
} from '../../services/books.js';
import { listShelves } from '../../services/shelves.js';
import { runProtectedChange } from '../../portal/approval.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Books Collection';
export const permission = 'books.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const [books, copies, shelves] = await Promise.all([listBooks(), listAllCopies(), listShelves()]);
  const shelfMap = new Map(shelves.map((s) => [s.id, s]));
  const state = {
    q: '',
    category: '',
    subject: '',
    shelfId: '',
    status: 'active',
    availability: '',
    sort: 'title',
    page: 1,
    perPage: 10
  };
  const categories = bookCategoryOptions(books);
  const subjects = bookSubjectOptions(books);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Books collection</h1>
        <p>${formatNumber(books.length)} titles · ${formatNumber(copies.length)} physical copies across ${shelves.filter((s) => !s.archived).length} shelves.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-secondary" id="export-books">${icon('download')} Export CSV</button>
        ${can(user, 'books.manage') ? `<a class="btn btn-primary" href="${pageHref('books.new')}">${icon('bookPlus')} Add new book</a>` : ''}
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="toolbar grow">
          <div class="search-input grow">
            ${icon('search')}
            <input class="input" id="book-search" type="search" placeholder="Search title, author, ISBN, book code…" aria-label="Search books">
          </div>
          <div class="filters">
            <select class="select" id="filter-category" aria-label="Filter by category">
              <option value="">All categories</option>
              ${categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
            </select>
            <select class="select" id="filter-subject" aria-label="Filter by subject">
              <option value="">All subjects</option>
              ${subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
            </select>
            <select class="select" id="filter-shelf" aria-label="Filter by shelf">
              <option value="">All shelves</option>
              ${shelves.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
            </select>
            <select class="select" id="filter-availability" aria-label="Filter by availability">
              <option value="">Any availability</option>
              <option value="available">Available now</option>
              <option value="unavailable">All copies out</option>
            </select>
            <select class="select" id="filter-status" aria-label="Filter by record status">
              <option value="active">Active records</option>
              <option value="archived">Archived</option>
              <option value="">All records</option>
            </select>
            <select class="select" id="filter-sort" aria-label="Sort books">
              <option value="title">Title A–Z</option>
              <option value="title-desc">Title Z–A</option>
              <option value="newest">Newest first</option>
              <option value="popular">Most borrowed</option>
              <option value="available">Most available</option>
            </select>
          </div>
        </div>
      </div>
      <div class="card-body tight" id="books-results"></div>
    </div>
  `;

  const results = container.querySelector('#books-results');

  function currentRows() {
    return filterBooks(books, state);
  }

  function renderResults() {
    const rows = currentRows();
    const pageData = paginate(rows, state.page, state.perPage);
    if (!rows.length) {
      results.innerHTML = emptyState({
        iconName: 'books',
        title: 'No books match these filters',
        message: 'Try a different search term, clear the filters, or add a new title to the collection.',
        action: can(user, 'books.manage') ? '<a class="btn btn-primary" href="' + pageHref('books.new') + '">Add a book</a>' : ''
      });
      return;
    }
    results.innerHTML = `
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th style="min-width:260px">Title</th>
              <th>Category</th>
              <th>Shelf</th>
              <th class="num">Total</th>
              <th class="num">Available</th>
              <th class="num">Borrowed</th>
              <th class="num">On shelf</th>
              <th>Status</th>
              <th>Added</th>
              <th class="actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${pageData.items.map((book) => {
              const shelf = shelfMap.get(book.shelfId);
              return `
                <tr data-book-id="${esc(book.id)}">
                  <td>
                    <div class="cell-user">
                      <div style="width:34px;flex:none">${bookCover(book)}</div>
                      <div style="min-width:0">
                        <span class="row-title" style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(book.title)}</span>
                        <span class="row-sub">${esc(book.author)} · <span class="mono">${esc(book.bookCode || '—')}</span></span>
                      </div>
                    </div>
                  </td>
                  <td><span class="small">${esc(book.category || '—')}</span><br><span class="row-sub">${esc(book.subject || '')}</span></td>
                  <td class="small">${shelf ? `${esc(shelf.name)}<br><span class="row-sub">${esc(book.shelfLocation || shelf.location)}</span>` : '<span class="muted">Unassigned</span>'}</td>
                  <td class="num">${formatNumber(book.totalCopies)}</td>
                  <td class="num"><strong style="color:${num(book.availableCopies) ? 'var(--green-600)' : 'var(--amber-600)'}">${formatNumber(book.availableCopies)}</strong></td>
                  <td class="num">${formatNumber(book.borrowedCopies)}</td>
                  <td class="num">${formatNumber(book.onShelfCopies ?? book.availableCopies)}</td>
                  <td>${statusBadge(book.status || 'active', 'book')}</td>
                  <td class="small muted">${formatDate(book.addedAt)}</td>
                  <td class="actions">
                    <div class="row" style="justify-content:flex-end;gap:.25rem">
                      <button type="button" class="btn-icon" data-action="view" title="View details" aria-label="View ${esc(book.title)}">${icon('eye')}</button>
                      ${can(user, 'books.manage') ? `<button type="button" class="btn-icon" data-action="edit" title="Edit" aria-label="Edit ${esc(book.title)}">${icon('edit')}</button>` : ''}
                      ${can(user, 'books.manage') ? `<button type="button" class="btn-icon" data-action="${book.status === 'archived' ? 'restore' : 'archive'}" title="${book.status === 'archived' ? 'Restore' : 'Archive'}" aria-label="${book.status === 'archived' ? 'Restore' : 'Archive'} ${esc(book.title)}">${icon(book.status === 'archived' ? 'undo' : 'archive')}</button>` : ''}
                      ${isAdministrator(user) ? `<button type="button" class="btn-icon" data-action="delete" title="Delete permanently" aria-label="Delete ${esc(book.title)} permanently" style="color:var(--red-500,#d92d20)">${icon('trash')}</button>` : ''}
                    </div>
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      ${paginationHtml({ ...pageData, total: rows.length })}`;

    results.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      state.page = Number(btn.dataset.page);
      renderResults();
      container.querySelector('.card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));

    results.querySelectorAll('tr[data-book-id]').forEach((row) => {
      const bookId = row.dataset.bookId;
      row.querySelectorAll('[data-action]').forEach((btn) => btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const action = btn.dataset.action;
        const book = books.find((b) => b.id === bookId);
        if (action === 'view') {
          openBookDetail({ bookId, user, portal: 'staff', onChanged: () => ctx.refresh() });
        } else if (action === 'edit') {
          ctx.navigate(`books/${bookId}/edit`);
        } else if (action === 'archive') {
          const ok = await confirmDialog({
            title: 'Archive this title?',
            message: `“${book.title}” will be removed from the active catalogue. Copies already on loan must be returned first.`,
            confirmLabel: 'Archive title'
          });
          if (!ok) return;
          try {
            const run = await runProtectedChange({
              user, key: 'bookArchive', type: 'book.archive', targetId: bookId,
              targetLabel: book.title, before: book, proposed: { status: 'archived' },
              direct: () => archiveBook(bookId, user), successMessage: 'Title archived.'
            });
            if (run.status !== 'cancelled') ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        } else if (action === 'delete') {
          const ok = await confirmDialog({
            title: 'Delete this book permanently?',
            message: `The title “${book.title}” and its ${num(book.totalCopies)} copy record(s) will be deleted. Circulation history keeps the title text, but the copies and their barcodes cannot be recovered. Archive instead if you only want to take it off the shelves.`,
            confirmLabel: 'Delete permanently',
            danger: true
          });
          if (!ok) return;
          try {
            await deleteBookRecord(bookId, user);
            toast(`“${book.title}” was deleted.`, 'success');
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        } else if (action === 'restore') {
          try {
            const run = await runProtectedChange({
              user, key: 'bookArchive', type: 'book.restore', targetId: bookId,
              targetLabel: book.title, before: book, proposed: { status: 'active' },
              direct: () => restoreBook(bookId, user), successMessage: 'Title restored to the active collection.'
            });
            if (run.status !== 'cancelled') ctx.refresh();
          } catch (err) { toast(err.message, 'error'); }
        }
      }));
    });
  }

  // Filters
  const search = container.querySelector('#book-search');
  search.addEventListener('input', debounce(() => {
    state.q = search.value;
    state.page = 1;
    renderResults();
  }, 220));
  const bind = (id, key, cast = (v) => v) => {
    const el = container.querySelector(id);
    el.addEventListener('change', () => {
      state[key] = cast(el.value);
      state.page = 1;
      renderResults();
    });
  };
  bind('#filter-category', 'category');
  bind('#filter-subject', 'subject');
  bind('#filter-shelf', 'shelfId');
  bind('#filter-availability', 'availability');
  bind('#filter-status', 'status');
  bind('#filter-sort', 'sort');

  container.querySelector('#export-books').addEventListener('click', () => {
    const rows = currentRows().map((book) => ({
      Title: book.title,
      Author: book.author,
      ISBN: book.isbn,
      BookCode: book.bookCode,
      Category: book.category,
      Subject: book.subject,
      Shelf: shelfMap.get(book.shelfId)?.name || '',
      Location: shelfMap.get(book.shelfId)?.location || '',
      Publisher: book.publisher,
      Year: book.publicationYear || '',
      TotalCopies: book.totalCopies,
      AvailableCopies: book.availableCopies,
      BorrowedCopies: book.borrowedCopies,
      Status: book.status,
      Added: formatDate(book.addedAt)
    }));
    if (!rows.length) { toast('There are no rows to export with the current filters.', 'warn'); return; }
    downloadCsv(rows, `tss-books-${new Date().toISOString().slice(0, 10)}.csv`);
    toast(`${rows.length} ${rows.length === 1 ? 'title' : 'titles'} exported.`, 'success');
  });

  renderResults();
}
