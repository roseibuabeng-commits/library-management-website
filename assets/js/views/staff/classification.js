/**
 * Book preference & classification workspace.
 *
 * Subject, category, academic level and reading purpose are first-class fields
 * on every title, so the catalogue can be sliced for lessons, reading lists and
 * recommendations. Reclassifying a title is a change request for staff and an
 * immediate, audited action for an administrator.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { badge, emptyState, openModal, toast, paginate, paginationHtml } from '../../core/ui.js';
import { escapeHtml as esc, debounce, formatNumber, num, truncate } from '../../core/util.js';
import { can, isAdministrator } from '../../core/permissions.js';
import { barChart, hbarChart, donutChart } from '../../core/charts.js';
import { distribution } from '../../domain/reports.js';
import { ACADEMIC_LEVELS, READING_PURPOSES, DEFAULT_CATEGORIES } from '../../services/books.js';
import { submitChange, requestMeta } from '../../services/approvals.js';
import { listShelves } from '../../services/shelves.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Book Classification';
export const permission = 'classification.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const [books, copies, shelves, loans] = await Promise.all([
    repo.list('books', {}),
    repo.list('bookCopies', {}),
    listShelves(),
    repo.list('loans', {})
  ]);

  const state = { q: '', group: '', subject: '', category: '', level: '', purpose: '', page: 1, perPage: 12 };
  const active = books.filter((b) => b.status !== 'archived');

  // The seven reading areas the school asked to see. A title belongs to the
  // first group that matches its category or subject; everything else is Other.
  const PREFERENCE_GROUPS = [
    { key: 'mathematics', label: 'Mathematics', test: (text) => /math/i.test(text) },
    { key: 'science', label: 'Science', test: (text) => /physics|chemistry|biology|science|ict|agric/i.test(text) },
    { key: 'english', label: 'English and Literature', test: (text) => /english|literature/i.test(text) },
    { key: 'reference', label: 'Dictionaries and Reference', test: (text) => /dictionar|reference|encyclop/i.test(text) },
    { key: 'atlas', label: 'Atlas and Geography', test: (text) => /atlas|geograph/i.test(text) },
    { key: 'newspapers', label: 'Newspapers and General Knowledge', test: (text) => /newspaper|periodical|general|current affairs/i.test(text) }
  ];
  function groupFor(book) {
    const text = `${book.category || ''} ${book.subject || ''}`;
    return PREFERENCE_GROUPS.find((group) => group.test(text)) || { key: 'other', label: 'Other' };
  }
  const copiesByBook = new Map();
  for (const copy of copies) copiesByBook.set(copy.bookId, (copiesByBook.get(copy.bookId) || 0) + 1);
  const groupCounts = [...PREFERENCE_GROUPS, { key: 'other', label: 'Other' }].map((group) => {
    const titles = active.filter((book) => groupFor(book).key === group.key);
    return { ...group, titles: titles.length, copies: titles.reduce((sum, book) => sum + (copiesByBook.get(book.id) || 0), 0) };
  });

  const subjectRows = distribution(books, copies, (book) => book.subject || 'Unclassified');
  const categoryRows = distribution(books, copies, (book) => book.category || 'Unclassified', { useCopies: false });
  const levelRows = distribution(books, copies, (book) => book.academicLevel || 'Not set', { useCopies: false });
  const purposeRows = distribution(books, copies, (book) => book.readingPurpose || 'Not set', { useCopies: false });
  const unclassified = active.filter((b) => !b.academicLevel || !b.readingPurpose).length;
  const demand = new Map();
  for (const loan of loans) demand.set(loan.bookId, (demand.get(loan.bookId) || 0) + 1);
  const popular = [...active].sort((a, b) => (demand.get(b.id) || 0) - (demand.get(a.id) || 0)).slice(0, 5);

  const subjects = Array.from(new Set([...active.map((b) => b.subject), 'General Knowledge'])).filter(Boolean).sort();
  const categories = Array.from(new Set([...DEFAULT_CATEGORIES, ...active.map((b) => b.category)])).filter(Boolean).sort();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Book preferences &amp; categories</h1>
        <p>The seven reading areas used by the catalogue, plus academic level and reading purpose.</p>
      </div>
      <div class="actions">
        ${can(user, 'books.manage') ? `<button type="button" class="btn btn-primary" id="bulk-classify">${icon('filter')} Classify titles</button>` : ''}
        <a class="btn btn-secondary" href="${pageHref('books')}">${icon('books')} Catalogue</a>
      </div>
    </div>

    <div class="pref-grid mb-3">
      ${groupCounts.map((group) => `
        <button type="button" class="pref-card ${state.group === group.key ? 'is-active' : ''}" data-group="${group.key}" aria-pressed="${state.group === group.key}">
          <span class="pref-label">${esc(group.label)}</span>
          <span class="pref-value">${formatNumber(group.titles)}</span>
          <span class="pref-sub">${formatNumber(group.copies)} copies</span>
        </button>`).join('')}
    </div>

    <div class="dashboard-grid mb-3">
      <div class="card">
        <div class="card-header"><h2>Distribution by subject</h2></div>
        <div class="card-body">${hbarChart({ rows: subjectRows.slice(0, 8), ariaLabel: 'Copies per subject' })}</div>
      </div>
      <div class="card">
        <div class="card-header"><h2>By reading purpose</h2></div>
        <div class="card-body">
          <div class="donut-wrap">
            ${donutChart({
              segments: purposeRows.map((row) => ({ label: row.label, value: row.value })),
              centerValue: formatNumber(active.length),
              centerLabel: 'titles',
              size: 168,
              ariaLabel: 'Titles by reading purpose'
            })}
          </div>
        </div>
      </div>
    </div>

    <div class="grid grid-2 mb-3">
      <div class="card">
        <div class="card-header"><h2>Academic levels</h2></div>
        <div class="card-body">${barChart({
          labels: levelRows.map((row) => row.label),
          series: [{ name: 'Titles', values: levelRows.map((row) => row.value), color: '#0b2545' }],
          height: 190,
          ariaLabel: 'Titles per academic level'
        })}</div>
      </div>
      <div class="card">
        <div class="card-header"><h2>Categories</h2></div>
        <div class="card-body">${barChart({
          labels: categoryRows.slice(0, 7).map((row) => row.label),
          series: [{ name: 'Titles', values: categoryRows.slice(0, 7).map((row) => row.value), color: '#0e8a96' }],
          height: 190,
          ariaLabel: 'Titles per category'
        })}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h2>Titles</h2><span class="small muted" id="class-count"></span></div>
      <div class="card-body">
        <div class="toolbar mb-2">
          <div class="search-input grow">${icon('search')}
            <input class="input" id="class-search" type="search" placeholder="Search title, author, subject…" aria-label="Search titles">
          </div>
          <div class="filters">
            <select class="select" id="f-subject" aria-label="Subject"><option value="">All subjects</option>${subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select>
            <select class="select" id="f-category" aria-label="Category"><option value="">All categories</option>${categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
            <select class="select" id="f-level" aria-label="Academic level"><option value="">All levels</option>${ACADEMIC_LEVELS.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('')}</select>
            <select class="select" id="f-purpose" aria-label="Reading purpose"><option value="">All purposes</option>${READING_PURPOSES.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select>
          </div>
        </div>
        <div id="class-results"></div>
      </div>
    </div>
  `;

  const results = container.querySelector('#class-results');

  function filtered() {
    const q = state.q.trim().toLowerCase();
    return active.filter((book) => {
      if (state.group && groupFor(book).key !== state.group) return false;
      if (state.subject && book.subject !== state.subject) return false;
      if (state.category && book.category !== state.category) return false;
      if (state.level && (book.academicLevel || 'All levels') !== state.level) return false;
      if (state.purpose && (book.readingPurpose || '') !== state.purpose) return false;
      if (q && ![book.title, book.author, book.subject, book.category, book.isbn].join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderTable() {
    const rows = filtered();
    const pageData = paginate(rows, state.page, state.perPage);
    container.querySelector('#class-count').textContent = `${rows.length} ${rows.length === 1 ? 'title' : 'titles'}`;
    if (!rows.length) {
      results.innerHTML = emptyState({ iconName: 'filter', title: 'No titles match', message: 'Clear the filters or add a new title to the catalogue.' });
      return;
    }
    results.innerHTML = `
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Title</th><th>Subject</th><th>Category</th><th>Level</th><th>Purpose</th><th class="right">Copies</th><th class="actions"></th></tr></thead>
          <tbody>
            ${pageData.items.map((book) => `
              <tr>
                <td><span class="row-title">${esc(truncate(book.title, 44))}</span><span class="row-sub">${esc(book.author)} · ${esc(book.bookCode || '')}</span></td>
                <td class="small">${esc(book.subject || '—')}</td>
                <td class="small">${esc(book.category || '—')}</td>
                <td class="small">${book.academicLevel ? `<span class="badge badge-blue no-dot">${esc(book.academicLevel)}</span>` : '<span class="badge badge-amber no-dot">Not set</span>'}</td>
                <td class="small">${book.readingPurpose ? esc(book.readingPurpose) : '<span class="muted">Not set</span>'}</td>
                <td class="right small">${formatNumber(book.totalCopies)} <span class="muted">(${formatNumber(demand.get(book.id) || 0)} loans)</span></td>
                <td class="actions">
                  ${can(user, 'books.edit') ? `<button type="button" class="btn btn-secondary btn-sm" data-classify="${esc(book.id)}">${icon('filter')} Classify</button>` : ''}
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      ${paginationHtml(pageData)}`;

    results.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      state.page = Number(btn.dataset.page);
      renderTable();
    }));
    results.querySelectorAll('[data-classify]').forEach((btn) => btn.addEventListener('click', () => {
      openClassify([active.find((b) => b.id === btn.dataset.classify)].filter(Boolean));
    }));
  }

  function openClassify(selection) {
    const book = selection[0];
    if (!book) return;
    const modal = openModal({
      title: 'Classify title',
      subtitle: book.title,
      size: 'lg',
      body: `
        <div class="form-grid">
          <div class="field">
            <label for="c-subject">Subject</label>
            <input class="input" id="c-subject" value="${esc(book.subject || '')}" list="subject-list">
            <datalist id="subject-list">${subjects.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
          </div>
          <div class="field">
            <label for="c-category">Category</label>
            <select class="select" id="c-category">${categories.map((c) => `<option value="${esc(c)}" ${c === book.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label for="c-level">Academic level</label>
            <select class="select" id="c-level">${ACADEMIC_LEVELS.map((l) => `<option value="${esc(l)}" ${l === book.academicLevel ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label for="c-purpose">Reading purpose</label>
            <select class="select" id="c-purpose">${READING_PURPOSES.map((p) => `<option value="${esc(p)}" ${p === book.readingPurpose ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label for="c-shelf">Shelf</label>
            <select class="select" id="c-shelf">
              ${shelves.map((s) => `<option value="${esc(s.id)}" ${s.id === book.shelfId ? 'selected' : ''}>${esc(s.name)} — ${esc(s.location)}</option>`).join('')}
            </select>
          </div>
          <div class="field span-2">
            <label for="c-reason">Reason for the change *</label>
            <textarea class="textarea" id="c-reason" rows="2" placeholder="e.g. Added to the SHS 2 literature reading list."></textarea>
            ${!isAdministrator(user) ? '<span class="hint">This will be submitted to an administrator for approval.</span>' : ''}
          </div>
        </div>
      `,
      footer: '<button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" id="save-classification">Save classification</button>'
    });
    modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', modal.close));
    modal.root.querySelector('#save-classification').addEventListener('click', async (e) => {
      const patch = {
        subject: modal.root.querySelector('#c-subject').value.trim(),
        category: modal.root.querySelector('#c-category').value,
        academicLevel: modal.root.querySelector('#c-level').value,
        readingPurpose: modal.root.querySelector('#c-purpose').value,
        shelfId: modal.root.querySelector('#c-shelf').value
      };
      const reason = modal.root.querySelector('#c-reason').value.trim();
      const button = e.currentTarget;
      button.disabled = true;
      try {
        const outcome = await submitChange({
          type: 'book.classify',
          targetId: book.id,
          targetLabel: book.title,
          before: {
            subject: book.subject, category: book.category,
            academicLevel: book.academicLevel, readingPurpose: book.readingPurpose, shelfId: book.shelfId
          },
          proposed: { patch },
          reason,
          actor: user
        });
        modal.close();
        if (outcome.applied) {
          toast('Classification updated.', 'success');
        } else {
          toast('Submitted for administrator approval. You will be notified of the decision.', 'info');
        }
        ctx.refresh();
      } catch (err) {
        toast(err.message, 'error');
        button.disabled = false;
      }
    });
  }

  container.querySelector('#bulk-classify')?.addEventListener('click', () => {
    const missing = active.filter((b) => !b.academicLevel || !b.readingPurpose);
    if (!missing.length) {
      toast('Every title already has a level and reading purpose.', 'info');
      return;
    }
    openBulk(missing);
  });

  function openBulk(missing) {
    const modal = openModal({
      title: 'Classify titles missing a preference',
      subtitle: `${missing.length} title${missing.length === 1 ? '' : 's'} need an academic level or reading purpose.`,
      size: 'lg',
      body: `
        <div class="alert alert-info">${icon('info')}<div>Pick a level and purpose below, then choose the titles to apply them to. Each title is submitted as its own change request.</div></div>
        <div class="form-grid">
          <div class="field">
            <label for="b-level">Academic level</label>
            <select class="select" id="b-level">${ACADEMIC_LEVELS.map((l) => `<option>${esc(l)}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label for="b-purpose">Reading purpose</label>
            <select class="select" id="b-purpose">${READING_PURPOSES.map((p) => `<option>${esc(p)}</option>`).join('')}</select>
          </div>
          <div class="field span-2">
            <label for="b-reason">Reason *</label>
            <textarea class="textarea" id="b-reason" rows="2" placeholder="e.g. Start-of-term classification sweep with the subject heads."></textarea>
          </div>
        </div>
        <div class="table-wrap" style="max-height:280px;overflow:auto">
          <table class="table table-compact">
            <tbody>${missing.map((book) => `<tr>
              <td style="width:34px"><input type="checkbox" class="b-check" value="${esc(book.id)}" checked aria-label="Select ${esc(book.title)}"></td>
              <td class="small">${esc(truncate(book.title, 46))}</td>
              <td class="small muted">${esc(book.subject || '')}</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>
      `,
      footer: '<button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" id="bulk-save">Submit classification</button>'
    });
    modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', modal.close));
    modal.root.querySelector('#bulk-save').addEventListener('click', async (e) => {
      const level = modal.root.querySelector('#b-level').value;
      const purpose = modal.root.querySelector('#b-purpose').value;
      const reason = modal.root.querySelector('#b-reason').value.trim();
      const ids = Array.from(modal.root.querySelectorAll('.b-check:checked')).map((c) => c.value);
      if (!ids.length) { toast('Select at least one title.', 'warn'); return; }
      if (reason.length < 8) { toast('Give a reason for the classification.', 'warn'); return; }
      const button = e.currentTarget;
      button.disabled = true;
      let applied = 0;
      let requested = 0;
      for (const id of ids) {
        const book = active.find((b) => b.id === id);
        try {
          const outcome = await submitChange({
            type: 'book.classify',
            targetId: id,
            targetLabel: book.title,
            before: { academicLevel: book.academicLevel, readingPurpose: book.readingPurpose },
            proposed: { patch: { academicLevel: level, readingPurpose: purpose } },
            reason,
            actor: user
          });
          if (outcome.applied) applied += 1; else requested += 1;
        } catch (err) {
          toast(`${book.title}: ${err.message}`, 'error');
        }
      }
      modal.close();
      if (requested) toast(`${requested} classification ${requested === 1 ? 'request' : 'requests'} submitted${applied ? `, ${applied} applied immediately` : ''}.`, 'success');
      else toast(`${applied} classification${applied === 1 ? '' : 's'} applied.`, 'success');
      ctx.refresh();
    });
  }

  container.querySelectorAll('.pref-card').forEach((card) => card.addEventListener('click', () => {
    state.group = state.group === card.dataset.group ? '' : card.dataset.group;
    state.page = 1;
    container.querySelectorAll('.pref-card').forEach((other) => {
      const activeNow = other.dataset.group === state.group;
      other.classList.toggle('is-active', activeNow);
      other.setAttribute('aria-pressed', String(activeNow));
    });
    renderResults();
  }));

  container.querySelector('#class-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value; state.page = 1; renderTable();
  }, 200));
  for (const [id, key] of [['f-subject', 'subject'], ['f-category', 'category'], ['f-level', 'level'], ['f-purpose', 'purpose']]) {
    container.querySelector(`#${id}`).addEventListener('change', (e) => {
      state[key] = e.target.value;
      state.page = 1;
      renderTable();
    });
  }

  renderTable();
  void num;
  void badge;
  void requestMeta;
}
