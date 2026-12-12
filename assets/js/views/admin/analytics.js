/**
 * Analytics — long-range trends and inventory health, computed from the live
 * database. Read-only: no figures are typed in by hand.
 */
import { icon } from '../../core/icons.js';
import { repo } from '../../core/db.js';
import { toast } from '../../core/ui.js';
import { barChart, lineChart, donutChart, hbarChart } from '../../core/charts.js';
import {
  escapeHtml as esc, formatNumber, monthLabel, num, percent, recentMonthKeys, downloadCsv
} from '../../core/util.js';
import {
  monthlySeries, mostBorrowedBooks, mostActiveReaders, reservationStats, digitalUsage,
  availabilityByCategory, circulationCoverage, trendDelta, inventoryTotals
} from '../../domain/reports.js';

export const title = 'Analytics';
export const permission = 'reports.view';

export async function render(container, ctx) {
  const [books, copies, loans, students, staff, reservations, shelves, digital] = await Promise.all([
    repo.list('books', {}),
    repo.list('bookCopies', {}),
    repo.list('loans', {}),
    repo.list('students', {}),
    repo.list('staff', {}),
    repo.list('reservations', {}),
    repo.list('shelves', {}),
    repo.list('digitalResources', {})
  ]);

  const months = recentMonthKeys(12);
  const series = monthlySeries(loans, months);
  const issuedNow = series.issued[series.issued.length - 1] || 0;
  const issuedBefore = series.issued[series.issued.length - 2] || 0;
  const coverage = circulationCoverage(books, loans);
  const coveragePercent = books.length
    ? Math.round((coverage.circulatingTitles / Math.max(1, books.filter((b) => b.status !== 'archived').length)) * 100)
    : 0;
  const delta = trendDelta(issuedNow, issuedBefore);
  const topBooks = mostBorrowedBooks(loans, 8).map((row) => {
    const book = books.find((b) => b.id === row.bookId);
    return { label: row.title, value: row.count, meta: book?.category || '' };
  });
  const topReaders = mostActiveReaders(loans, 8);
  const inventory = inventoryTotals(books, copies);
  const category = availabilityByCategory(books, copies);
  const reservationCounts = reservationStats(reservations);
  const digitalTotals = digitalUsage(digital);
  const shelfRows = shelves.map((shelf) => ({
    label: shelf.name,
    value: copies.filter((copy) => copy.shelfId === shelf.id && copy.status === 'available').length,
    meta: `${shelf.code || ''}`
  }));

  const stat = (label, value, sub, tone = '') => `
    <div class="stat ${tone ? `is-${tone}` : ''}">
      <span class="stat-icon">${icon('trending')}</span>
      <div class="stat-meta">
        <div class="stat-label">${esc(label)}</div>
        <div class="stat-value">${value}</div>
        ${sub ? `<div class="stat-sub">${sub}</div>` : ''}
      </div>
    </div>`;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Analytics</h1>
        <p>Twelve months of real circulation, inventory and reading activity — ${formatNumber(loans.length)} loan records analysed.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-secondary" id="export-analytics">${icon('download')} Export top titles CSV</button>
        <a class="btn btn-primary" href="/admin/reports.html">${icon('chart')} Reports</a>
      </div>
    </div>

    <div class="stat-grid mb-3">
      ${stat('Loans this month', formatNumber(issuedNow), `${delta.direction === 'flat' ? 'No change' : `${delta.direction === 'up' ? '+' : ''}${num(delta.value)}% vs last month`}`, delta.direction === 'up' ? 'green' : delta.direction === 'down' ? 'red' : 'navy')}
      ${stat('Titles in catalogue', formatNumber(inventory.titles), `${formatNumber(inventory.copies)} physical copies`)}
      ${stat('Circulation coverage', `${num(coveragePercent)}%`, `${formatNumber(coverage.circulatingTitles)} titles ever borrowed`, 'teal')}
      ${stat('Open reservations', formatNumber(reservationCounts.pending + reservationCounts.ready), `${reservationCounts.ready} ready for collection`, 'amber')}
      ${stat('Active readers', formatNumber(new Set(loans.map((loan) => loan.studentUid)).size), 'students with a loan record', 'blue')}
      ${stat('Digital resources', formatNumber(digitalTotals.total || digital.length, 0), `${formatNumber(digitalTotals.views || 0)} views`, 'purple')}
    </div>

    <div class="card mb-3">
      <div class="card-header"><h2>Issue and return trend</h2><span class="small muted">Last 12 months</span></div>
      <div class="card-body">
        ${barChart({
          labels: months.map(monthLabel),
          series: [
            { label: 'Issued', values: series.issued },
            { label: 'Returned', values: series.returned }
          ],
          height: 260,
          ariaLabel: 'Issues and returns over the last twelve months'
        })}
      </div>
    </div>

    <div class="grid grid-2 mb-3">
      <div class="card">
        <div class="card-header"><h2>Most borrowed titles</h2><a class="link" href="/admin/reports.html">Full report</a></div>
        <div class="card-body">
          ${topBooks.length ? hbarChart({ rows: topBooks, ariaLabel: 'Most borrowed titles' }) : '<p class="small muted">No loans recorded yet.</p>'}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h2>Availability by category</h2></div>
        <div class="card-body">
          ${category.length
            ? hbarChart({
                rows: category.slice(0, 8).map((row) => ({
                  label: row.label,
                  value: num(row.available),
                  meta: `${num(row.borrowed)} on loan`
                })),
                color: '#2e90fa',
                ariaLabel: 'Available copies by category'
              })
            : '<p class="small muted">No categories recorded.</p>'}
        </div>
      </div>
    </div>

    <div class="grid grid-2 mb-3">
      <div class="card">
        <div class="card-header"><h2>Top readers</h2></div>
        <div class="card-body tight">
          <div class="table-wrap">
            <table class="table table-compact">
              <thead><tr><th>Student</th><th>Class</th><th>Loans</th></tr></thead>
              <tbody>
                ${topReaders.map((reader) => {
                  const student = students.find((s) => s.id === reader.studentUid || s.uid === reader.studentUid);
                  return `<tr>
                    <td class="small strong">${esc(reader.name || student?.fullName || 'Student')}</td>
                    <td class="small">${esc(reader.klass || student?.class || '—')}</td>
                    <td class="small">${formatNumber(reader.count)}</td>
                  </tr>`;
                }).join('') || '<tr><td colspan="3" class="small muted">No borrowing activity yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h2>Stock by shelf</h2><span class="small muted">Available copies</span></div>
        <div class="card-body">
          ${shelfRows.length ? hbarChart({ rows: shelfRows, color: '#12b76a', ariaLabel: 'Available copies by shelf' }) : '<p class="small muted">No shelves recorded.</p>'}
        </div>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="card-header"><h2>Borrowing by month</h2></div>
        <div class="card-body">
          ${lineChart({
            labels: months.map(monthLabel),
            series: [{ label: 'Issued', values: series.issued }],
            height: 220,
            ariaLabel: 'Monthly loans line chart'
          })}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h2>Inventory health</h2></div>
        <div class="card-body">
          <div class="row" style="gap:1.25rem;flex-wrap:wrap;align-items:center">
            ${donutChart({
              segments: [
                { label: 'Available', value: num(inventory.available), color: '#12b76a' },
                { label: 'Borrowed', value: num(inventory.borrowed), color: '#2e90fa' },
                { label: 'Damaged', value: num(inventory.damaged), color: '#f79009' },
                { label: 'Lost', value: num(inventory.lost), color: '#f04438' }
              ],
              centerValue: formatNumber(inventory.copies),
              centerLabel: 'copies',
              size: 168,
              ariaLabel: 'Inventory status distribution'
            })}
            <dl class="detail-list compact grow" style="min-width:180px">
              <dt>Titles</dt><dd>${formatNumber(books.length)}</dd>
              <dt>Copies</dt><dd>${formatNumber(copies.length)}</dd>
              <dt>Students</dt><dd>${formatNumber(students.length)}</dd>
              <dt>Staff</dt><dd>${formatNumber(staff.length)}</dd>
              <dt>Coverage</dt><dd>${num(coveragePercent)}% of titles borrowed</dd>
            </dl>
          </div>
          <p class="hint mt-2">Damaged and lost copies are excluded from availability, so the figures match what the desk can actually hand out.</p>
        </div>
      </div>
    </div>`;

  container.querySelector('#export-analytics').addEventListener('click', () => {
    if (!topBooks.length) {
      toast('There is nothing to export yet.', 'warn');
      return;
    }
    downloadCsv(
      ['Title', 'Category', 'Times borrowed'],
      topBooks.map((row) => [row.label, row.meta || '', row.value]),
      'tss-top-titles.csv'
    );
    toast('Top titles exported.', 'success');
  });

  void percent;
  void ctx;
}
