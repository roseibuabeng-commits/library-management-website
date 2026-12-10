/**
 * Student catalogue — search by title, author, ISBN or category, filter by
 * subject and availability, then reserve or view the exact shelf location.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { badge, emptyState, paginate, paginationHtml, toast } from '../../core/ui.js';
import { bookCover, openBookDetail, reserveBook } from '../../portal/shared.js';
import { debounce, escapeHtml as esc, formatNumber, num } from '../../core/util.js';

export const title = 'Browse Catalogue';
export const permission = 'catalogue.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const [books, shelves, loans, reservations] = await Promise.all([
    repo.list('books', {}),
    repo.list('shelves', {}),
    repo.list('loans', { where: [['studentUid', '==', user.uid]] }),
    repo.list('reservations', { where: [['studentUid', '==', user.uid]] })
  ]);
  const shelfMap = new Map(shelves.map((s) => [s.id, s]));
  const active = books.filter((b) => b.status !== 'archived');
  const categories = Array.from(new Set(active.map((b) => b.category).filter(Boolean))).sort();
  const subjects = Array.from(new Set(active.map((b) => b.subject).filter(Boolean))).sort();
  const reservedIds = new Set(reservations.filter((r) => ['pending', 'ready'].includes(r.status)).map((r) => r.bookId));
  const borrowedIds = new Set(loans.filter((l) => !l.returnedAt && l.status !== 'returned').map((l) => l.bookId));
  const state = { q: '', category: '', subject: '', availability: '', sort: 'title', page: 1 };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Browse the catalogue</h1>
        <p>${formatNumber(active.length)} titles available at the TSS Library. Search by title, author, ISBN or category.</p>
      </div>
    </div>

    <div class="card mb-3">
      <div class="card-body">
        <div class="toolbar mb-2">
          <div class="search-input grow">
            ${icon('search')}
            <input class="input" id="cat-search" type="search" placeholder="Search title, author, ISBN or category…" aria-label="Search the catalogue" autocomplete="off">
          </div>
          <button type="button" class="btn btn-secondary" id="clear-filters">${icon('refresh')} Reset</button>
        </div>
        <div class="filters">
          <select class="select" id="cat-category" aria-label="Filter by category">
            <option value="">All categories</option>
            ${categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
          </select>
          <select class="select" id="cat-subject" aria-label="Filter by subject">
            <option value="">All subjects</option>
            ${subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
          </select>
          <select class="select" id="cat-availability" aria-label="Filter by availability">
            <option value="">Any availability</option>
            <option value="available">Available now</option>
            <option value="unavailable">On loan</option>
          </select>
          <select class="select" id="cat-sort" aria-label="Sort results">
            <option value="title">Title A–Z</option>
            <option value="newest">Newest additions</option>
            <option value="popular">Most borrowed</option>
            <option value="available">Most available</option>
          </select>
        </div>
      </div>
    </div>

    <div id="cat-results"></div>
  `;

  const results = container.querySelector('#cat-results');

  function filtered() {
    const q = state.q.trim().toLowerCase();
    let rows = active.filter((book) => {
      if (state.category && book.category !== state.category) return false;
      if (state.subject && book.subject !== state.subject) return false;
      if (state.availability === 'available' && num(book.availableCopies) <= 0) return false;
      if (state.availability === 'unavailable' && num(book.availableCopies) > 0) return false;
      if (q) {
        const hay = [book.title, book.author, book.isbn, book.bookCode, book.category, book.subject, book.publisher]
          .join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (state.sort === 'newest') rows.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    else if (state.sort === 'popular') rows.sort((a, b) => num(b.timesBorrowed) - num(a.timesBorrowed));
    else if (state.sort === 'available') rows.sort((a, b) => num(b.availableCopies) - num(a.availableCopies));
    else rows.sort((a, b) => String(a.title).localeCompare(String(b.title)));
    return rows;
  }

  function renderGrid() {
    const rows = filtered();
    const pageData = paginate(rows, state.page, 12);
    if (!rows.length) {
      results.innerHTML = emptyState({
        iconName: 'search',
        title: 'No books match your search',
        message: 'Try a different word, or clear the filters to see the full catalogue.'
      });
      return;
    }
    results.innerHTML = `
      <div class="row-between mb-2">
        <span class="small muted">Showing ${pageData.from}–${pageData.to} of ${formatNumber(pageData.total)} titles</span>
      </div>
      <div class="book-grid">
        ${pageData.items.map((book) => {
          const shelf = shelfMap.get(book.shelfId);
          const isReserved = reservedIds.has(book.id);
          const isBorrowed = borrowedIds.has(book.id);
          return `
            <div class="book-card" data-book="${esc(book.id)}" style="cursor:pointer">
              <div style="position:relative">
                ${bookCover(book)}
                <span class="avail-pill">${num(book.availableCopies) > 0 ? badge(`${book.availableCopies} available`, 'green') : badge('On loan', 'amber')}</span>
              </div>
              <div class="book-card-body">
                <span class="bc-title">${esc(book.title)}</span>
                <span class="bc-author">${esc(book.author)}</span>
                <span class="bc-foot">
                  <span class="bc-cat">${esc(shelf ? shelf.name : book.category)}</span>
                  ${isBorrowed ? '<span class="xs text-blue">On loan to you</span>' : isReserved ? '<span class="xs text-teal">Reserved</span>' : `<span class="xs">${num(book.totalCopies)} copies</span>`}
                </span>
                <button type="button" class="btn btn-secondary btn-sm btn-block mt-1" data-reserve="${esc(book.id)}" ${isBorrowed || isReserved ? 'disabled' : ''}>
                  ${icon('bookmark')} ${isBorrowed ? 'On loan' : isReserved ? 'Reserved' : 'Reserve'}
                </button>
              </div>
            </div>`;
        }).join('')}
      </div>
      ${paginationHtml({ ...pageData, total: rows.length })}`;

    results.querySelectorAll('[data-book]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-reserve]')) return;
        openBookDetail({ bookId: card.dataset.book, user, portal: 'student', onChanged: () => ctx.refresh() });
      });
    });
    results.querySelectorAll('[data-reserve]').forEach((btn) => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      reserveBook({ bookId: btn.dataset.reserve, user, onDone: () => ctx.refresh() });
    }));
    results.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      state.page = Number(btn.dataset.page);
      renderGrid();
      results.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  }

  const bind = (sel, key, event = 'change') => container.querySelector(sel).addEventListener(event, (e) => {
    state[key] = e.target.value;
    state.page = 1;
    renderGrid();
  });
  container.querySelector('#cat-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value;
    state.page = 1;
    renderGrid();
  }, 220));
  bind('#cat-category', 'category');
  bind('#cat-subject', 'subject');
  bind('#cat-availability', 'availability');
  bind('#cat-sort', 'sort');
  container.querySelector('#clear-filters').addEventListener('click', () => {
    Object.assign(state, { q: '', category: '', subject: '', availability: '', page: 1 });
    container.querySelector('#cat-search').value = '';
    container.querySelector('#cat-category').value = '';
    container.querySelector('#cat-subject').value = '';
    container.querySelector('#cat-availability').value = '';
    renderGrid();
    toast('Filters cleared.', 'info');
  });

  renderGrid();
}
