/**
 * Categories & classification: the seven reading areas used by the catalogue,
 * plus subject, academic level and reading purpose. Administrators (or staff
 * with the reclassify permission) can update a title's classification.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { emptyState, openModal, toast, paginate, paginationHtml, setButtonLoading } from '../../core/ui.js';
import { escapeHtml as esc, debounce, formatNumber, truncate } from '../../core/util.js';
import { can } from '../../core/permissions.js';
import { hbarChart, donutChart } from '../../core/charts.js';
import { ACADEMIC_LEVELS, READING_PURPOSES, DEFAULT_CATEGORIES, updateBook } from '../../services/books.js';
import { listShelves } from '../../services/shelves.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Book Classification';
export const permission = 'classification.view';

const PREFERENCE_GROUPS = [
  { key: 'mathematics', label: 'Mathematics', test: (text) => /math/i.test(text) },
  { key: 'science', label: 'Science', test: (text) => /physics|chemistry|biology|science|ict|agric/i.test(text) },
  { key: 'english', label: 'English & Literature', test: (text) => /english|literature/i.test(text) },
  { key: 'reference', label: 'Dictionaries & Reference', test: (text) => /dictionar|reference|encyclop/i.test(text) },
  { key: 'atlas', label: 'Atlas & Geography', test: (text) => /atlas|geograph/i.test(text) },
  { key: 'newspapers', label: 'Newspapers & General Knowledge', test: (text) => /newspaper|periodical|general|current affairs/i.test(text) },
  { key: 'other', label: 'Other', test: () => true }
];

function groupFor(book) {
  const text = `${book.category || ''} ${book.subject || ''}`;
  return PREFERENCE_GROUPS.find((group) => group.test(text));
}

export async function render(container, ctx) {
  const user = ctx.user;
  const [books, copies, shelves] = await Promise.all([
    repo.list('books', {}),
    repo.list('bookCopies', {}),
    listShelves()
  ]);
  const canClassify = can(user, 'classification.manage');
  const state = { q: '', group: '', category: '', shelfId: '', page: 1, perPage: 12 };
  const active = books.filter((book) => book.status !== 'archived');
  const shelfMap = new Map(shelves.map((shelf) => [shelf.id, shelf]));
  const copiesByBook = new Map();
  for (const copy of copies) copiesByBook.set(copy.bookId, (copiesByBook.get(copy.bookId) || 0) + 1);

  function rowsFor(all = active) {
    return all.map((book) => ({ book, group: groupFor(book), copies: copiesByBook.get(book.id) || 0 }));
  }
  const allRows = rowsFor();
  const categories = [...new Set([...DEFAULT_CATEGORIES, ...active.map((book) => book.category)])].filter(Boolean).sort();
  const totals = PREFERENCE_GROUPS.map((group) => {
    const rows = allRows.filter((row) => row.group.key === group.key);
    return { ...group, titles: rows.length, copies: rows.reduce((sum, row) => sum + row.copies, 0) };
  });
  const categoryRows = categories
    .map((category) => ({ label: category, value: active.filter((book) => book.category === category).length }))
    .filter((row) => row.value)
    .sort((a, b) => b.value - a.value);
  const shelfRows = shelves.filter((shelf) => !shelf.archived)
    .map((shelf) => ({ label: shelf.name, value: copies.filter((copy) => copy.shelfId === shelf.id).length }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Categories &amp; classification</h1>
        <p>${formatNumber(active.length)} titles arranged into ${PREFERENCE_GROUPS.length} reading categories, plus subject, level and reading purpose.</p>
      </div>
      <div class="actions">
        <a class="btn btn-secondary" href="${pageHref('books')}">${icon('books')} Catalogue</a>
      </div>
    </div>

    <div class="pref-grid mb-3">
      ${totals.map((group) => `
        <button type="button" class="pref-card ${state.group === group.key ? 'is-active' : ''}" data-group="${group.key}" aria-pressed="${state.group === group.key}">
          <span class="pref-label">${esc(group.label)}</span>
          <span class="pref-value">${formatNumber(group.titles)}</span>
          <span class="pref-sub">${formatNumber(group.copies)} copies</span>
        </button>`).join('')}
    </div>

    <div class="dashboard-grid mb-3">
      <div class="card">
        <div class="card-header"><h2>Titles by category</h2></div>
        <div class="card-body">
          ${categoryRows.length ? hbarChart({ rows: categoryRows, ariaLabel: 'Titles per category' }) : '<p class="small muted">No categories recorded yet.</p>'}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h2>Copies by shelf</h2><a class="link" href="${pageHref('shelves')}">Shelves</a></div>
        <div class="card-body">
          ${shelfRows.length ? `<div class="donut-wrap">${donutChart({
            segments: shelfRows, centerValue: formatNumber(copies.length), centerLabel: 'copies', size: 168, ariaLabel: 'Copies per shelf'
          })}</div>` : '<p class="small muted">No shelves recorded yet.</p>'}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="toolbar grow">
          <div class="search-input grow">
            ${icon('search')}
            <input class="input" id="class-search" type="search" placeholder="Search title, author, subject…" aria-label="Search titles">
          </div>
          <div class="filters">
            <select class="select" id="class-category" aria-label="Filter by category">
              <option value="">All categories</option>
              ${categories.map((category) => `<option value="${esc(category)}">${esc(category)}</option>`).join('')}
            </select>
            <select class="select" id="class-shelf" aria-label="Filter by shelf">
              <option value="">All shelves</option>
              ${shelves.filter((shelf) => !shelf.archived).map((shelf) => `<option value="${esc(shelf.id)}">${esc(shelf.name)}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-ghost btn-sm" id="clear-class">Clear</button>
          </div>
        </div>
      </div>
      <div class="card-body tight" id="class-results"></div>
    </div>
  `;

  const results = container.querySelector('#class-results');

  function filtered() {
    const q = state.q.trim().toLowerCase();
    return allRows.filter(({ book, group }) => {
      if (state.group && group.key !== state.group) return false;
      if (state.category && book.category !== state.category) return false;
      if (state.shelfId && book.shelfId !== state.shelfId) return false;
      if (!q) return true;
      return [book.title, book.author, book.subject, book.category, book.bookCode, book.isbn]
        .some((value) => String(value || '').toLowerCase().includes(q));
    });
  }

  function renderTable() {
    const rows = filtered();
    if (!rows.length) {
      results.innerHTML = emptyState({
        iconName: 'filter', title: 'No titles match these filters',
        message: 'Clear the search or choose another category.',
        action: '<button type="button" class="btn btn-secondary" id="empty-clear">Clear filters</button>'
      });
      results.querySelector('#empty-clear')?.addEventListener('click', clearFilters);
      return;
    }
    const pageData = paginate(rows, state.page, state.perPage);
    results.innerHTML = `
      <div class="table-wrap"><table class="table">
        <thead><tr><th style="min-width:240px">Title</th><th>Category</th><th>Subject</th><th>Shelf</th><th class="right">Copies</th><th>Level</th><th class="actions">Actions</th></tr></thead>
        <tbody>${pageData.items.map(({ book, group, copies: count }) => {
          const shelf = shelfMap.get(book.shelfId);
          return `<tr>
            <td><span class="row-title">${esc(truncate(book.title, 52))}</span><span class="row-sub">${esc(book.author || '')} · ${esc(group.label)}</span></td>
            <td class="small">${esc(book.category || '—')}</td>
            <td class="small">${esc(book.subject || '—')}</td>
            <td class="small">${shelf ? `${esc(shelf.name)}<br><span class="row-sub">${esc(book.shelfLocation || shelf.location)}</span>` : '<span class="muted">Unassigned</span>'}</td>
            <td class="right">${formatNumber(count)}</td>
            <td class="small">${esc(book.academicLevel || 'Not set')}</td>
            <td class="actions"><button type="button" class="btn-icon" data-classify="${esc(book.id)}" title="${canClassify ? 'Change classification' : 'View classification'}" aria-label="Classification for ${esc(book.title)}">${icon(canClassify ? 'edit' : 'eye')}</button></td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
      ${paginationHtml({ ...pageData, total: rows.length })}`;

    results.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      state.page = Number(btn.dataset.page);
      renderTable();
    }));
    results.querySelectorAll('[data-classify]').forEach((btn) => btn.addEventListener('click', () => {
      const book = active.find((item) => item.id === btn.dataset.classify);
      if (book) openClassify(book, canClassify);
    }));
  }

  function refreshCards() {
    container.querySelectorAll('[data-group]').forEach((card) => {
      const on = card.dataset.group === state.group;
      card.classList.toggle('is-active', on);
      card.setAttribute('aria-pressed', String(on));
    });
  }

  function clearFilters() {
    state.q = '';
    state.group = '';
    state.category = '';
    state.shelfId = '';
    state.page = 1;
    container.querySelector('#class-search').value = '';
    container.querySelector('#class-category').value = '';
    container.querySelector('#class-shelf').value = '';
    refreshCards();
    renderTable();
  }

  function openClassify(book, editable) {
    const shelf = shelfMap.get(book.shelfId);
    openModal({
      title: editable ? 'Change classification' : 'Book classification',
      subtitle: `${book.title} · ${book.bookCode}`,
      body: `
        <div class="alert alert-info">${icon('info')}<div>Category groups the title on the categories page. Subject, level and reading purpose help staff find suitable titles.</div></div>
        <div class="form-grid">
          <div class="field">
            <label for="cls-category">Category</label>
            <select class="select" id="cls-category" ${editable ? '' : 'disabled'}>
              ${categories.map((category) => `<option value="${esc(category)}" ${book.category === category ? 'selected' : ''}>${esc(category)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="cls-subject">Subject</label>
            <input class="input" id="cls-subject" maxlength="80" value="${esc(book.subject || '')}" ${editable ? '' : 'disabled'}>
          </div>
          <div class="field">
            <label for="cls-level">Academic level</label>
            <select class="select" id="cls-level" ${editable ? '' : 'disabled'}>
              <option value="">Not set</option>
              ${ACADEMIC_LEVELS.map((level) => `<option value="${esc(level)}" ${book.academicLevel === level ? 'selected' : ''}>${esc(level)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="cls-purpose">Reading purpose</label>
            <select class="select" id="cls-purpose" ${editable ? '' : 'disabled'}>
              <option value="">Not set</option>
              ${READING_PURPOSES.map((purpose) => `<option value="${esc(purpose)}" ${book.readingPurpose === purpose ? 'selected' : ''}>${esc(purpose)}</option>`).join('')}
            </select>
          </div>
        </div>
        <dl class="detail-list compact mt-2">
          <dt>Shelf</dt><dd>${esc(shelf ? `${shelf.name} (${shelf.code})` : 'Unassigned')}</dd>
          <dt>Exact location</dt><dd>${esc(book.shelfLocation || shelf?.location || 'Not recorded')}</dd>
        </dl>`,
      footer: editable
        ? `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
           <button type="button" class="btn btn-primary" data-save>${icon('save')} Save classification</button>`
        : '<button type="button" class="btn btn-primary" data-cancel>Close</button>',
      onMount: ({ root, close }) => {
        root.querySelector('[data-cancel]').addEventListener('click', close);
        root.querySelector('[data-save]')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          setButtonLoading(btn, true, 'Saving…');
          try {
            await updateBook(book.id, {
              category: root.querySelector('#cls-category').value,
              subject: root.querySelector('#cls-subject').value.trim(),
              academicLevel: root.querySelector('#cls-level').value,
              readingPurpose: root.querySelector('#cls-purpose').value
            }, user);
            toast('Classification saved.', 'success');
            close();
            ctx.refresh();
          } catch (err) {
            toast(err.message, 'error');
            setButtonLoading(btn, false);
          }
        });
      }
    });
  }

  container.querySelector('#class-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value;
    state.page = 1;
    renderTable();
  }, 220));
  container.querySelector('#class-category').addEventListener('change', (e) => {
    state.category = e.target.value;
    state.page = 1;
    renderTable();
  });
  container.querySelector('#class-shelf').addEventListener('change', (e) => {
    state.shelfId = e.target.value;
    state.page = 1;
    renderTable();
  });
  container.querySelector('#clear-class').addEventListener('click', clearFilters);
  container.querySelectorAll('[data-group]').forEach((card) => card.addEventListener('click', () => {
    state.group = state.group === card.dataset.group ? '' : card.dataset.group;
    state.page = 1;
    refreshCards();
    renderTable();
  }));

  renderTable();
}
