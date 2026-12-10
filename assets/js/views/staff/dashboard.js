/**
 * Staff dashboard — live library metrics, monthly borrowing statistics,
 * overdue follow-up and recent activity.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { badge, emptyState, statusBadge } from '../../core/ui.js';
import { barChart } from '../../core/charts.js';
import {
  escapeHtml as esc, formatDate, formatNumber, greeting, monthKey, monthLabel,
  recentMonthKeys, relativeTime, truncate
} from '../../core/util.js';
import { can } from '../../core/permissions.js';
import { inventoryTotals, loansSummary, monthlySeries, reservationStats, overdueLoansList, trendDelta } from '../../domain/reports.js';
import { listActivity, describeActivity } from '../../services/activity.js';
import { openScanner } from '../../portal/shared.js';

export const title = 'Dashboard';
export const permission = 'dashboard.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const [books, copies, students, loans, reservations, shelves, logs] = await Promise.all([
    repo.list('books', {}),
    repo.list('bookCopies', {}),
    repo.list('students', {}),
    repo.list('loans', {}),
    repo.list('reservations', {}),
    repo.list('shelves', {}),
    listActivity({ limit: 8 })
  ]);

  const inventory = inventoryTotals(books, copies);
  const loanSummary = loansSummary(loans);
  const resStats = reservationStats(reservations);
  const overdue = overdueLoansList(loans);
  const months = recentMonthKeys(6);
  const series = monthlySeries(loans, months);
  const thisMonth = series.issued[series.issued.length - 1] || 0;
  const lastMonth = series.issued[series.issued.length - 2] || 0;
  const delta = trendDelta(thisMonth, lastMonth);
  const activeStudents = students.filter((s) => s.active !== false).length;
  const activeShelves = shelves.filter((s) => !s.archived).length;

  const stat = (label, value, opts = {}) => `
    <div class="stat ${opts.tone ? `is-${opts.tone}` : ''}">
      <span class="stat-icon">${icon(opts.icon || 'books')}</span>
      <div class="stat-meta">
        <div class="stat-label">${esc(label)}</div>
        <div class="stat-value">${formatNumber(value)}</div>
        ${opts.sub ? `<div class="stat-sub">${opts.sub}</div>` : ''}
      </div>
    </div>`;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${esc(greeting())}, ${esc(user.name.split(' ').slice(-1)[0])}</h1>
        <p>Live overview of the TSS Library collection and circulation for ${esc(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}.</p>
      </div>
      <div class="actions">
        ${can(user, 'circulation.issue') ? `<button type="button" class="btn btn-secondary" id="dash-scan">${icon('qr')} Scan a copy</button>` : ''}
        ${can(user, 'books.manage') ? `<a class="btn btn-primary" href="#/books/new">${icon('bookPlus')} Add new book</a>` : ''}
        ${can(user, 'circulation.issue') ? `<a class="btn btn-teal" href="#/circulation">${icon('swap')} Issue / return</a>` : ''}
      </div>
    </div>

    <div class="stat-grid section">
      ${stat('Book titles', inventory.titles, { icon: 'books', tone: 'navy', sub: `${inventory.archivedTitles} archived` })}
      ${stat('Physical copies', inventory.copies, { icon: 'library', sub: `${inventory.reserved} on hold` })}
      ${stat('Available copies', inventory.available, { icon: 'checkCircle', tone: 'green', sub: `${inventory.utilisationPercent}% of stock on loan` })}
      ${stat('Borrowed copies', inventory.borrowed, { icon: 'swap', tone: 'amber' })}
      ${stat('Registered students', activeStudents, { icon: 'users', tone: 'navy', sub: `${students.length - activeStudents} inactive` })}
      ${stat('Active reservations', resStats.active, { icon: 'bookmark', tone: 'purple', sub: `${resStats.ready} ready for collection` })}
      ${stat('Overdue books', overdue.length, { icon: 'clock', tone: overdue.length ? 'red' : 'green', sub: overdue.length ? 'Needs follow-up' : 'All clear' })}
      ${stat('Shelves', activeShelves, { icon: 'shelves', tone: 'navy', sub: `${inventory.lost} lost · ${inventory.damaged} damaged` })}
    </div>

    <div class="dashboard-grid">
      <div class="stack">
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Monthly borrowing</h2>
              <div class="small muted">Books issued and returned over the last six months</div>
            </div>
            <div class="row" style="gap:.4rem">
              <span class="badge ${delta >= 0 ? 'badge-green' : 'badge-amber'} no-dot">${delta >= 0 ? '+' : ''}${delta}% vs last month</span>
            </div>
          </div>
          <div class="card-body">
            ${barChart({
              labels: months.map(monthLabel),
              series: [
                { name: 'Issued', values: series.issued, color: '#0b2545' },
                { name: 'Returned', values: series.returned, color: '#0e8a96' }
              ],
              height: 250,
              ariaLabel: 'Monthly borrowing statistics for the last six months'
            })}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2>Overdue books</h2>
              <div class="small muted">${overdue.length ? `${overdue.length} ${overdue.length === 1 ? 'loan needs' : 'loans need'} follow-up` : 'No books are overdue'}</div>
            </div>
            <a href="#/circulation" class="link small strong">Open circulation</a>
          </div>
          <div class="card-body tight">
            ${overdue.length ? `
              <div class="table-wrap">
                <table class="table table-compact">
                  <thead><tr><th>Book</th><th>Student</th><th>Due</th><th class="num">Days late</th></tr></thead>
                  <tbody>
                    ${overdue.slice(0, 6).map((loan) => `
                      <tr class="overdue-row">
                        <td><span class="row-title">${esc(truncate(loan.bookTitle, 38))}</span><span class="row-sub mono">${esc(loan.barcode)}</span></td>
                        <td><span class="row-title">${esc(loan.studentName)}</span><span class="row-sub">${esc(loan.studentId)} · ${esc(loan.class)}</span></td>
                        <td class="small">${formatDate(loan.dueDate)}</td>
                        <td class="num">${badge(`${loan.overdueDays} d`, 'red')}</td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>
              ${overdue.length > 6 ? `<div class="card-footer small muted">And ${overdue.length - 6} more overdue ${overdue.length - 6 === 1 ? 'loan' : 'loans'}.</div>` : ''}
            ` : emptyState({ iconName: 'checkCircle', title: 'No overdue books', message: 'Every borrowed book is within its loan period.', action: '' })}
          </div>
        </div>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>Quick actions</h2></div>
          <div class="card-body">
            <div class="quick-actions">
              ${can(user, 'circulation.issue') ? `<a class="quick-action" href="#/circulation">${icon('swap')}<span>Issue a book</span></a>` : ''}
              ${can(user, 'circulation.return') ? `<a class="quick-action" href="#/circulation?tab=return">${icon('undo')}<span>Return a book</span></a>` : ''}
              ${can(user, 'books.manage') ? `<a class="quick-action" href="#/books/new">${icon('bookPlus')}<span>Add a title</span></a>` : ''}
              ${can(user, 'students.manage') ? `<a class="quick-action" href="#/students">${icon('user')}<span>Register student</span></a>` : ''}
              ${can(user, 'reports.view') ? `<a class="quick-action" href="#/reports">${icon('chart')}<span>Run a report</span></a>` : ''}
              ${can(user, 'digital.manage') ? `<a class="quick-action" href="#/digital">${icon('fileText')}<span>Upload PDF</span></a>` : ''}
              ${can(user, 'reservations.manage') ? `<a class="quick-action" href="#/reservations">${icon('bookmark')}<span>Manage reservations</span></a>` : ''}
              ${can(user, 'notifications.send') ? `<a class="quick-action" href="#/notifications?compose=1">${icon('bell')}<span>Send announcement</span></a>` : ''}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2>Recent activity</h2>
            <a href="#/reports" class="small">View reports</a>
          </div>
          <div class="card-body">
            ${logs.length ? logs.map((log) => `
              <div class="activity-item">
                <span class="dot"></span>
                <div class="a-text">
                  <strong>${esc(describeActivity(log.action))}</strong>
                  <div>${esc(log.details || '')}</div>
                  <div class="xs muted">${esc(log.actorName)} · ${esc(relativeTime(log.createdAt))}</div>
                </div>
              </div>`).join('') : emptyState({ iconName: 'activity', title: 'No activity yet', message: 'Actions performed in the library will appear here.' })}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>At a glance</h2></div>
          <div class="card-body stack" style="gap:.85rem">
            <div>
              <div class="row-between small"><span class="muted">Stock on loan</span><span class="strong">${inventory.utilisationPercent}%</span></div>
              <div class="progress mt-1"><span style="width:${inventory.utilisationPercent}%"></span></div>
            </div>
            <div>
              <div class="row-between small"><span class="muted">Books returned this month</span><span class="strong">${formatNumber(series.returned[series.returned.length - 1] || 0)}</span></div>
              <div class="row-between small mt-1"><span class="muted">Loans issued this month</span><span class="strong">${formatNumber(thisMonth)}</span></div>
            </div>
            <div class="divider" style="margin:.25rem 0"></div>
            <div class="row-between small"><span class="muted">Reservations awaiting action</span><span>${resStats.pending ? badge(`${resStats.pending} pending`, 'amber') : badge('None', 'green')}</span></div>
            <div class="row-between small"><span class="muted">Current loans</span><span>${loanSummary.active ? badge(`${loanSummary.active} active`, 'blue') : badge('None', 'default')}</span></div>
          </div>
        </div>
      </div>
    </div>
  `;

  const scanBtn = container.querySelector('#dash-scan');
  if (scanBtn) {
    scanBtn.addEventListener('click', () => {
      openScanner({
        onDetect: async (result) => {
          ctx.navigate(`circulation?barcode=${encodeURIComponent(result.barcode)}`);
        }
      });
    });
  }
}
