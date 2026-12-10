/**
 * Reports & Analytics — every figure is computed from the live database.
 * Filters: date range and category. Exports: CSV. Printing: browser print with
 * the school report header.
 */
import { icon } from '../../core/icons.js';
import { repo } from '../../core/db.js';
import { toast, badge, printWithHeader, emptyState, paginate, paginationHtml } from '../../core/ui.js';
import { barChart, lineChart, donutChart, hbarChart, PALETTE } from '../../core/charts.js';
import {
  addDays, escapeHtml as esc, downloadCsv, formatDate, formatNumber, monthKey, monthLabel,
  num, percent, recentMonthKeys, sortBy, startOfDay, toInputDate, truncate
} from '../../core/util.js';
import {
  inventoryTotals, loansSummary, monthlySeries, categoryCounts, mostBorrowedBooks,
  mostActiveReaders, overdueLoansList, reservationStats, digitalUsage, shelfCounts
} from '../../domain/reports.js';
import { listActivity, describeActivity } from '../../services/activity.js';

export const title = 'Reports & Analytics';
export const permission = 'reports.view';

export async function render(container, ctx) {
  const [books, copies, loans, students, reservations, shelves, digital, logs] = await Promise.all([
    repo.list('books', {}),
    repo.list('bookCopies', {}),
    repo.list('loans', {}),
    repo.list('students', {}),
    repo.list('reservations', {}),
    repo.list('shelves', {}),
    repo.list('digitalResources', {}),
    listActivity({ limit: 12 })
  ]);

  const bookById = new Map(books.map((b) => [b.id, b]));
  const categories = Array.from(new Set(books.map((b) => b.category).filter(Boolean))).sort();
  const state = {
    from: toInputDate(addDays(Date.now(), -365)),
    to: toInputDate(Date.now()),
    category: '',
    readerPage: 1
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Reports &amp; analytics</h1>
        <p>Live library performance from ${books.length} titles, ${loans.length} loan records and ${students.length} student accounts.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-secondary" id="print-report">${icon('printer')} Print report</button>
        <button type="button" class="btn btn-secondary" id="export-loans">${icon('download')} Loans CSV</button>
        <button type="button" class="btn btn-primary" id="export-summary">${icon('download')} Summary CSV</button>
      </div>
    </div>

    <div class="card mb-3">
      <div class="card-body">
        <div class="toolbar">
          <div class="filters grow">
            <div class="field mb-0" style="min-width:150px">
              <label for="rep-from" class="small">From</label>
              <input class="input input-sm" id="rep-from" type="date" value="${state.from}">
            </div>
            <div class="field mb-0" style="min-width:150px">
              <label for="rep-to" class="small">To</label>
              <input class="input input-sm" id="rep-to" type="date" value="${state.to}">
            </div>
            <div class="field mb-0" style="min-width:160px">
              <label for="rep-category" class="small">Category</label>
              <select class="select input-sm" id="rep-category">
                <option value="">All categories</option>
                ${categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
              </select>
            </div>
            <div class="field mb-0">
              <label class="small">Quick range</label>
              <div class="row" style="gap:.3rem">
                <button type="button" class="chip" data-range="30">30 days</button>
                <button type="button" class="chip" data-range="90">90 days</button>
                <button type="button" class="chip" data-range="365">12 months</button>
                <button type="button" class="chip" data-range="0">All time</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div id="report-body"></div>
    <p class="hint mt-3">Generated ${esc(new Date().toLocaleString('en-GB'))} · TSS Library · Tema Secondary School</p>
  `;

  const body = container.querySelector('#report-body');

  function filteredLoans() {
    const from = state.from ? startOfDay(state.from) : null;
    const to = state.to ? startOfDay(state.to) + 86399999 : null;
    return loans.filter((loan) => {
      const ts = num(loan.borrowDate);
      if (from != null && ts < from) return false;
      if (to != null && ts > to) return false;
      if (state.category) {
        const book = bookById.get(loan.bookId);
        if (!book || book.category !== state.category) return false;
      }
      return true;
    });
  }

  let currentReaders = [];

  function renderBody() {
    const scopedLoans = filteredLoans();
    const scopedBooks = state.category ? books.filter((b) => b.category === state.category) : books;
    const inventory = inventoryTotals(books, copies);
    const summary = loansSummary(scopedLoans);
    const months = recentMonthKeys(12);
    const series = monthlySeries(scopedLoans, months);
    const annual = String(new Date().getFullYear());
    const annualMonths = Array.from({ length: 12 }, (_, i) => `${annual}-${String(i + 1).padStart(2, '0')}`);
    const annualSeries = monthlySeries(loans, annualMonths);
    const overdue = overdueLoansList(loans);
    const resStats = reservationStats(reservations);
    const digitalStats = digitalUsage(digital);
    const topBooks = mostBorrowedBooks(scopedLoans, 6);
    const readers = mostActiveReaders(scopedLoans, 20);
    currentReaders = readers;
    const readerPage = paginate(readers, state.readerPage, 8);
    const resCount = { pending: 0, ready: 0, fulfilled: 0, cancelled: 0, expired: 0 };
    for (const r of reservations) if (resCount[r.status] != null) resCount[r.status] += 1;
    const shelfRows = shelfCounts(shelves, copies, scopedBooks);

    const stat = (label, value, opts = {}) => `
      <div class="stat ${opts.tone ? `is-${opts.tone}` : ''}">
        <span class="stat-icon">${icon(opts.icon || 'chart')}</span>
        <div class="stat-meta">
          <div class="stat-label">${esc(label)}</div>
          <div class="stat-value">${typeof value === 'string' ? value : formatNumber(value)}</div>
          ${opts.sub ? `<div class="stat-sub">${opts.sub}</div>` : ''}
        </div>
      </div>`;

    body.innerHTML = `
      <div class="stat-grid section">
        ${stat('Titles', inventory.titles, { icon: 'books', tone: 'navy', sub: `${inventory.archivedTitles} archived` })}
        ${stat('Physical copies', inventory.copies, { icon: 'library' })}
        ${stat('Available', inventory.available, { icon: 'checkCircle', tone: 'green' })}
        ${stat('On loan', inventory.borrowed, { icon: 'swap', tone: 'amber', sub: `${inventory.utilisationPercent}% of stock` })}
        ${stat('Lost', inventory.lost, { icon: 'alert', tone: inventory.lost ? 'red' : 'green' })}
        ${stat('Damaged', inventory.damaged, { icon: 'flag', tone: inventory.damaged ? 'amber' : 'green' })}
        ${stat('Loans in range', summary.total, { icon: 'clipboard' })}
        ${stat('Overdue now', overdue.length, { icon: 'clock', tone: overdue.length ? 'red' : 'green' })}
      </div>

      <div class="grid grid-2 section">
        <div class="card">
          <div class="card-header"><div><h2>Monthly borrowing trend</h2><div class="small muted">Last 12 months · issued vs returned</div></div></div>
          <div class="card-body">
            ${barChart({
              labels: months.map(monthLabel),
              series: [
                { name: 'Issued', values: series.issued, color: '#0b2545' },
                { name: 'Returned', values: series.returned, color: '#0e8a96' }
              ],
              height: 250, ariaLabel: 'Monthly borrowing trend'
            })}
          </div>
        </div>
        <div class="card">
          <div class="card-header"><div><h2>Collection by category</h2><div class="small muted">Titles currently in the active collection</div></div></div>
          <div class="card-body">
            ${donutChart({
              segments: categoryCounts(scopedBooks).slice(0, 6).map((row, i) => ({ label: row.label, value: row.value, color: PALETTE[i % PALETTE.length] })),
              centerValue: formatNumber(inventory.titles),
              centerLabel: 'titles',
              ariaLabel: 'Titles by category'
            })}
          </div>
        </div>
      </div>

      <div class="grid grid-2 section">
        <div class="card">
          <div class="card-header"><div><h2>Most borrowed titles</h2><div class="small muted">In the selected period</div></div></div>
          <div class="card-body">
            ${topBooks.length
              ? hbarChart({ rows: topBooks.map((b) => ({ label: b.title, value: b.count })), color: '#0b2545', ariaLabel: 'Most borrowed titles' })
              : emptyState({ iconName: 'chart', title: 'No loans in this period', message: 'Adjust the date range to see borrowing data.' })}
          </div>
        </div>
        <div class="card">
          <div class="card-header"><div><h2>Most active readers</h2><div class="small muted">Students with the most loans in the period</div></div></div>
          <div class="card-body">
            ${readers.length
              ? hbarChart({ rows: readers.slice(0, 6).map((r) => ({ label: `${r.name} · ${r.klass || ''}`, value: r.count })), color: '#0e8a96', ariaLabel: 'Most active readers' })
              : emptyState({ iconName: 'users', title: 'No readers in this period', message: 'Adjust the date range.' })}
          </div>
        </div>
      </div>

      <div class="card section">
        <div class="card-header">
          <div><h2>Annual borrowing statistics</h2><div class="small muted">All loans recorded in ${annual}</div></div>
          <span class="badge badge-navy no-dot">${formatNumber(annualSeries.issued.reduce((a, b) => a + b, 0))} issued</span>
        </div>
        <div class="card-body">
          ${lineChart({
            labels: annualMonths.map((k) => monthLabel(k)),
            series: [{ name: `Issued ${annual}`, values: annualSeries.issued, color: '#0b2545' }],
            height: 230, ariaLabel: `Annual borrowing statistics for ${annual}`
          })}
        </div>
      </div>

      <div class="grid grid-2 section">
        <div class="card">
          <div class="card-header"><div><h2>Inventory by shelf</h2><div class="small muted">Copies and titles per shelf</div></div></div>
          <div class="card-body tight">
            <div class="table-wrap">
              <table class="table table-compact">
                <thead><tr><th>Shelf</th><th class="num">Copies</th><th class="num">Titles</th><th class="num">Capacity</th><th class="num">Used</th></tr></thead>
                <tbody>
                  ${shelfRows.map((row) => `
                    <tr>
                      <td class="strong">${esc(row.label)}</td>
                      <td class="num">${formatNumber(row.value)}</td>
                      <td class="num">${formatNumber(row.titles)}</td>
                      <td class="num">${formatNumber(row.capacity)}</td>
                      <td class="num">${percent(row.value, row.capacity)}%</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><div><h2>Reservations &amp; digital usage</h2><div class="small muted">Current queue and document activity</div></div></div>
          <div class="card-body">
            <div class="row-between small" style="padding:.3rem 0"><span class="muted">Pending reservations</span><strong>${formatNumber(resCount.pending)}</strong></div>
            <div class="row-between small" style="padding:.3rem 0"><span class="muted">Ready for collection</span><strong>${formatNumber(resCount.ready)}</strong></div>
            <div class="row-between small" style="padding:.3rem 0"><span class="muted">Fulfilled</span><strong>${formatNumber(resCount.fulfilled)}</strong></div>
            <div class="row-between small" style="padding:.3rem 0"><span class="muted">Cancelled / expired</span><strong>${formatNumber(resCount.cancelled + resCount.expired)}</strong></div>
            <div class="divider" style="margin:.6rem 0"></div>
            <div class="row-between small" style="padding:.3rem 0"><span class="muted">Digital resources published</span><strong>${formatNumber(digitalStats.published)} of ${formatNumber(digitalStats.total)}</strong></div>
            <div class="row-between small" style="padding:.3rem 0"><span class="muted">Document views</span><strong>${formatNumber(digitalStats.views)}</strong></div>
            <div class="row-between small" style="padding:.3rem 0"><span class="muted">Document downloads</span><strong>${formatNumber(digitalStats.downloads)}</strong></div>
          </div>
        </div>
      </div>

      <div class="card section">
        <div class="card-header">
          <div><h2>Overdue report</h2><div class="small muted">${overdue.length} loans past their due date</div></div>
          <button type="button" class="btn btn-secondary btn-sm" id="export-overdue">${icon('download')} CSV</button>
        </div>
        <div class="card-body tight">
          ${overdue.length ? `
            <div class="table-wrap" style="max-height:340px;overflow:auto">
              <table class="table table-compact">
                <thead><tr><th>Book</th><th>Student</th><th>Class</th><th>Due</th><th class="num">Days late</th></tr></thead>
                <tbody>
                  ${overdue.map((loan) => `
                    <tr>
                      <td>${esc(truncate(loan.bookTitle, 36))}<br><span class="row-sub mono">${esc(loan.barcode)}</span></td>
                      <td>${esc(loan.studentName)}<br><span class="row-sub">${esc(loan.studentId)}</span></td>
                      <td class="small">${esc(loan.class)}</td>
                      <td class="small">${formatDate(loan.dueDate)}</td>
                      <td class="num">${badge(`${loan.overdueDays}`, loan.overdueDays > 14 ? 'red' : 'amber')}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>` : emptyState({ iconName: 'checkCircle', title: 'No overdue loans', message: 'Every borrowed book is within its loan period.' })}
        </div>
      </div>

      <div class="card section">
        <div class="card-header">
          <div><h2>Reader activity table</h2><div class="small muted">Searchable list of borrowing activity in the selected period</div></div>
          <div class="search-input" style="max-width:240px">
            ${icon('search')}
            <input class="input input-sm" id="reader-filter" placeholder="Filter readers…">
          </div>
        </div>
        <div class="card-body tight" id="reader-table">
          ${renderReaderTable(readerPage)}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Administrative activity</h2><span class="small muted">Latest ${logs.length} entries</span></div>
        <div class="card-body">
          ${logs.map((log) => `
            <div class="activity-item">
              <span class="dot"></span>
              <div class="a-text"><strong>${esc(describeActivity(log.action))}</strong><div>${esc(log.details || '')}</div>
                <div class="xs muted">${esc(log.actorName)} · ${esc(formatDate(log.createdAt))}</div></div>
            </div>`).join('')}
        </div>
      </div>
    `;

    bindBodyEvents(scopedLoans, overdue);
  }

  function renderReaderTable(pageData) {
    if (!pageData.items.length) return emptyState({ iconName: 'users', title: 'No reader activity', message: 'No loans fall inside the selected filters.' });
    return `
      <div class="table-wrap">
        <table class="table table-compact">
          <thead><tr><th>Student</th><th>ID</th><th>Class</th><th class="num">Loans</th><th class="num">Share</th></tr></thead>
          <tbody>
            ${pageData.items.map((reader) => `
              <tr>
                <td class="strong">${esc(reader.name)}</td>
                <td class="mono small">${esc(reader.studentId)}</td>
                <td class="small">${esc(reader.klass || '—')}</td>
                <td class="num">${formatNumber(reader.count)}</td>
                <td class="num">${percent(reader.count, pageData.total ? currentReaders.reduce((a, b) => a + b.count, 0) : 1)}%</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      ${paginationHtml({ ...pageData, total: currentReaders.length })}`;
  }

  function bindBodyEvents(scopedLoans, overdue) {
    body.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      state.readerPage = Number(btn.dataset.page);
      renderBody();
    }));
    body.querySelector('#reader-filter')?.addEventListener('input', (e) => {
      const term = e.target.value.toLowerCase();
      const filtered = currentReaders.filter((r) => `${r.name} ${r.studentId} ${r.klass}`.toLowerCase().includes(term));
      const pageData = paginate(filtered, 1, 50);
      currentReaders = filtered;
      const holder = body.querySelector('#reader-table');
      holder.innerHTML = renderReaderTable(pageData);
      bindBodyEvents(scopedLoans, overdue);
      const input = body.querySelector('#reader-filter');
      if (input) { input.value = e.target.value; input.focus(); }
    });
    body.querySelector('#export-overdue')?.addEventListener('click', () => {
      if (!overdue.length) { toast('No overdue loans to export.', 'warn'); return; }
      downloadCsv(overdue.map((l) => ({
        Book: l.bookTitle, Barcode: l.barcode, Student: l.studentName, StudentID: l.studentId,
        Class: l.class, DueDate: formatDate(l.dueDate), DaysLate: l.overdueDays, IssuedBy: l.issuedByName || ''
      })), `tss-overdue-${new Date().toISOString().slice(0, 10)}.csv`);
      toast('Overdue report exported.', 'success');
    });
    // expose for the export buttons
    body.__loans = scopedLoans;
  }

  /* ------------------------------------------------------------ filters */
  container.querySelector('#rep-from').addEventListener('change', (e) => {
    state.from = e.target.value;
    state.readerPage = 1;
    renderBody();
  });
  container.querySelector('#rep-to').addEventListener('change', (e) => {
    state.to = e.target.value;
    state.readerPage = 1;
    renderBody();
  });
  container.querySelector('#rep-category').addEventListener('change', (e) => {
    state.category = e.target.value;
    state.readerPage = 1;
    renderBody();
  });
  container.querySelectorAll('[data-range]').forEach((chip) => chip.addEventListener('click', () => {
    const days = Number(chip.dataset.range);
    state.to = toInputDate(Date.now());
    state.from = days ? toInputDate(addDays(Date.now(), -days)) : '';
    container.querySelector('#rep-from').value = state.from;
    container.querySelector('#rep-to').value = state.to;
    state.readerPage = 1;
    renderBody();
  }));

  container.querySelector('#print-report').addEventListener('click', () => {
    printWithHeader('Library report', body);
  });

  container.querySelector('#export-loans').addEventListener('click', () => {
    const rows = filteredLoans();
    if (!rows.length) { toast('No loans in the selected range.', 'warn'); return; }
    downloadCsv(rows.map((l) => ({
      Book: l.bookTitle, Barcode: l.barcode, Student: l.studentName, StudentID: l.studentId, Class: l.class,
      Borrowed: formatDate(l.borrowDate), Due: formatDate(l.dueDate),
      Returned: l.returnedAt ? formatDate(l.returnedAt) : '',
      Status: l.returnedAt ? 'Returned' : (startOfDay(l.dueDate) < startOfDay(Date.now()) ? 'Overdue' : 'Active'),
      Renewals: l.renewals || 0, IssuedBy: l.issuedByName || ''
    })), `tss-loans-${new Date().toISOString().slice(0, 10)}.csv`, [
      { key: 'Book', label: 'Book' }, { key: 'Barcode', label: 'Barcode' }, { key: 'Student', label: 'Student' },
      { key: 'StudentID', label: 'Student ID' }, { key: 'Class', label: 'Class' }, { key: 'Borrowed', label: 'Borrowed' },
      { key: 'Due', label: 'Due' }, { key: 'Returned', label: 'Returned' }, { key: 'Status', label: 'Status' },
      { key: 'Renewals', label: 'Renewals' }, { key: 'IssuedBy', label: 'Issued by' }
    ]);
    toast(`${rows.length} loan records exported.`, 'success');
  });

  container.querySelector('#export-summary').addEventListener('click', () => {
    const inventory = inventoryTotals(books, copies);
    const summary = loansSummary(filteredLoans());
    const rows = [
      { Metric: 'Book titles', Value: inventory.titles },
      { Metric: 'Archived titles', Value: inventory.archivedTitles },
      { Metric: 'Physical copies', Value: inventory.copies },
      { Metric: 'Available copies', Value: inventory.available },
      { Metric: 'Borrowed copies', Value: inventory.borrowed },
      { Metric: 'Reserved copies', Value: inventory.reserved },
      { Metric: 'Lost copies', Value: inventory.lost },
      { Metric: 'Damaged copies', Value: inventory.damaged },
      { Metric: 'Stock utilisation (%)', Value: inventory.utilisationPercent },
      { Metric: 'Loans in range', Value: summary.total },
      { Metric: 'Active loans', Value: summary.active },
      { Metric: 'Overdue loans', Value: loansSummary(loans).overdue },
      { Metric: 'Registered students', Value: students.length },
      { Metric: 'Active students', Value: students.filter((s) => s.active !== false).length },
      { Metric: 'Reservations (all)', Value: reservations.length },
      { Metric: 'Digital resources', Value: digital.length },
      { Metric: 'Report from', Value: state.from || 'all time' },
      { Metric: 'Report to', Value: state.to || 'today' }
    ];
    downloadCsv(rows, `tss-library-summary-${new Date().toISOString().slice(0, 10)}.csv`);
    toast('Summary exported.', 'success');
  });

  renderBody();
}
