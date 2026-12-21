/**
 * Dashboard for the offline library inventory.
 * Administrators see library totals, staffing and pending administrator
 * requests. Library staff see a read-only inventory overview and their own
 * allowed actions. Every figure comes from the local records.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { emptyState } from '../../core/ui.js';
import { hbarChart, donutChart } from '../../core/charts.js';
import { escapeHtml as esc, formatDate, formatNumber, greeting, relativeTime, truncate } from '../../core/util.js';
import { can, isAdministrator, ROLE_LABELS } from '../../core/permissions.js';
import { listAppointments, appointmentCounts, listAdministrators } from '../../services/admin.js';
import { listActivity, describeActivity } from '../../services/activity.js';
import { getSettings } from '../../services/settings.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Dashboard';
export const permission = 'dashboard.view';

const statCard = (label, value, opts = {}) => `
  <div class="stat ${opts.tone ? `is-${opts.tone}` : ''}">
    <span class="stat-icon">${icon(opts.icon || 'books')}</span>
    <div class="stat-meta">
      <div class="stat-label">${esc(label)}</div>
      <div class="stat-value">${formatNumber(value)}</div>
      ${opts.sub ? `<div class="stat-sub">${esc(opts.sub)}</div>` : ''}
    </div>
  </div>`;

function greetingName(name) {
  return String(name || '').split(' ').slice(-1)[0];
}

function countBy(rows, getter) {
  const map = new Map();
  for (const row of rows) {
    const key = getter(row) || 'Not set';
    map.set(key, (map.get(key) || 0) + 1);
  }
  return [...map.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

export async function render(container, ctx) {
  const user = ctx.user;
  const admin = isAdministrator(user);
  const [books, copies, shelves, staff, appointments, logs, settings] = await Promise.all([
    repo.list('books', {}),
    repo.list('bookCopies', {}),
    repo.list('shelves', {}),
    admin ? repo.list('staff', {}) : Promise.resolve([]),
    admin ? listAppointments({}) : Promise.resolve([]),
    listActivity({ limit: 8 }).catch(() => []),
    getSettings()
  ]);

  const activeBooks = books.filter((book) => book.status !== 'archived');
  const activeShelves = shelves.filter((shelf) => !shelf.archived);
  const availableCopies = copies.filter((copy) => copy.status === 'available');
  const unavailableCopies = copies.filter((copy) => copy.status !== 'available');
  const categories = new Set(activeBooks.map((book) => book.category).filter(Boolean));
  const staffCount = staff.filter((member) => member.active !== false && member.suspended !== true).length;
  const admins = admin ? await listAdministrators() : [];
  const counts = admin ? await appointmentCounts() : { pending: 0, approved: 0, total: 0 };
  const recent = [...activeBooks].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 5);
  const lowStock = activeBooks.filter((book) => Number(book.availableCopies) <= 1).slice(0, 6);
  const shelfRows = activeShelves.map((shelf) => ({
    label: shelf.name,
    value: copies.filter((copy) => copy.shelfId === shelf.id).length
  })).sort((a, b) => b.value - a.value).slice(0, 8);
  const categoryRows = countBy(activeBooks, (book) => book.category).slice(0, 7);
  const libraryName = settings.libraryName || 'TSS Library';

  const actions = [
    can(user, 'books.manage') ? `<a class="btn btn-primary" href="${pageHref('books.new')}">${icon('bookPlus')} Record a book</a>` : '',
    can(user, 'shelves.manage') ? `<a class="btn btn-secondary" href="${pageHref('shelves')}">${icon('shelves')} Manage shelves</a>` : '',
    admin && can(user, 'admin.appoint') ? `<a class="btn btn-secondary" href="${pageHref('appointments')}">${icon('shield')} Administrator requests${counts.pending ? ` (${counts.pending})` : ''}</a>` : ''
  ].filter(Boolean).join('');

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${esc(greeting())}, ${esc(greetingName(user.name))}</h1>
        <p>${admin ? 'Administrator overview' : 'Library inventory overview'} for ${esc(libraryName)} · ${esc(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}.</p>
      </div>
      <div class="actions">${actions}</div>
    </div>

    <div class="stat-grid mb-3">
      ${statCard('Book titles', activeBooks.length, { icon: 'books', sub: `${books.length - activeBooks.length} archived` })}
      ${statCard('Total copies', copies.length, { icon: 'library', sub: 'physical copies recorded', tone: 'navy' })}
      ${statCard('Available copies', availableCopies.length, { icon: 'checkCircle', sub: 'ready on the shelves', tone: 'green' })}
      ${statCard('Unavailable copies', unavailableCopies.length, { icon: 'alert', sub: 'lost, damaged, repair or withdrawn', tone: 'amber' })}
      ${statCard('Shelves', activeShelves.length, { icon: 'shelves', sub: 'shelves in use', tone: 'teal' })}
      ${statCard('Categories', categories.size, { icon: 'filter', sub: 'categories in the catalogue' })}
    </div>

    ${admin ? `
      <div class="stat-grid mb-3">
        ${statCard('Staff accounts', staffCount, { icon: 'users', sub: `${staff.length} account records` })}
        ${statCard('Administrators', admins.filter((a) => a.active !== false && a.suspended !== true).length, { icon: 'shield', sub: 'active administrators', tone: 'navy' })}
        ${statCard('Pending admin requests', counts.pending, { icon: 'clock', sub: 'waiting for a decision', tone: 'amber' })}
        ${statCard('Approved requests', counts.approved, { icon: 'checkCircle', sub: 'all time', tone: 'green' })}
      </div>` : ''}

    <div class="dashboard-grid">
      <div class="stack">
        <div class="card">
          <div class="card-header">
            <h2>Recently added books</h2>
            <a class="link" href="${pageHref('books')}">Open collection ${icon('arrowRight')}</a>
          </div>
          <div class="card-body tight">
            ${recent.length ? `<div class="table-wrap"><table class="table table-compact">
              <thead><tr><th>Title</th><th>Category</th><th>Copies</th><th>Available</th><th>Added</th></tr></thead>
              <tbody>${recent.map((book) => `<tr>
                <td><span class="row-title">${esc(truncate(book.title, 40))}</span><span class="row-sub">${esc(book.author || '')}</span></td>
                <td class="small">${esc(book.category || '—')}</td>
                <td class="right">${formatNumber(book.totalCopies)}</td>
                <td class="right">${formatNumber(book.availableCopies)}</td>
                <td class="small muted nowrap">${esc(formatDate(book.addedAt))}</td>
              </tr>`).join('')}</tbody>
            </table></div>` : emptyState({ iconName: 'books', title: 'No books recorded yet', message: 'Record the first book to begin the inventory.', action: can(user, 'books.manage') ? `<a class="btn btn-primary" href="${pageHref('books.new')}">Add a book</a>` : '' })}
          </div>
        </div>

        ${admin ? `<div class="card">
          <div class="card-header">
            <h2>Administrator access requests</h2>
            <a class="link" href="${pageHref('appointments')}">Review requests ${icon('arrowRight')}</a>
          </div>
          <div class="card-body tight">
            ${appointments.filter((row) => row.status === 'pending').length ? `<div class="table-wrap"><table class="table table-compact">
              <thead><tr><th>Applicant</th><th>Submitted by</th><th>Reason</th><th>Waiting</th></tr></thead>
              <tbody>${appointments.filter((row) => row.status === 'pending').slice(0, 5).map((row) => `<tr>
                <td><span class="row-title">${esc(row.staffName)}</span><span class="row-sub">${esc(row.staffEmail || '')}</span></td>
                <td class="small">${row.selfRequested ? 'Self-requested' : esc(row.requestedByName)}</td>
                <td class="small">${esc(truncate(row.reason, 55))}</td>
                <td class="small muted nowrap">${esc(relativeTime(row.createdAt))}</td>
              </tr>`).join('')}</tbody>
            </table></div>` : emptyState({ iconName: 'shield', title: 'No pending requests', message: 'Staff requests for administrator access will appear here.' })}
          </div>
        </div>` : ''}

        <div class="card">
          <div class="card-header"><h2>Books needing attention</h2></div>
          <div class="card-body tight">
            ${lowStock.length ? `<div class="table-wrap"><table class="table table-compact">
              <thead><tr><th>Title</th><th>Shelf</th><th class="right">Available</th><th class="right">Total</th></tr></thead>
              <tbody>${lowStock.map((book) => `<tr>
                <td class="small">${esc(truncate(book.title, 45))}</td>
                <td class="small">${esc(activeShelves.find((shelf) => shelf.id === book.shelfId)?.name || 'Unassigned')}</td>
                <td class="right">${formatNumber(book.availableCopies)}</td>
                <td class="right">${formatNumber(book.totalCopies)}</td>
              </tr>`).join('')}</tbody>
            </table></div>` : `<p class="small muted" style="padding:.75rem">Every title has more than one available copy.</p>`}
          </div>
        </div>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>Copies by shelf</h2><a class="link" href="${pageHref('shelves')}">Shelves</a></div>
          <div class="card-body">
            ${shelfRows.length ? hbarChart({ rows: shelfRows, ariaLabel: 'Copies per shelf' }) : '<p class="small muted">No shelves recorded yet.</p>'}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Category mix</h2><a class="link" href="${pageHref('classification')}">Categories</a></div>
          <div class="card-body">
            ${categoryRows.length ? `<div class="donut-wrap">${donutChart({
              segments: categoryRows,
              centerValue: formatNumber(activeBooks.length),
              centerLabel: 'titles',
              size: 168,
              ariaLabel: 'Titles by category'
            })}</div>` : '<p class="small muted">No categories recorded yet.</p>'}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Recent activity</h2>${admin && can(user, 'logs.view') ? `<a class="link" href="${pageHref('logs')}">Activity log</a>` : ''}</div>
          <div class="card-body tight">
            ${logs.length ? `<div class="table-wrap"><table class="table table-compact">
              <thead><tr><th>Who</th><th>Action</th><th>When</th></tr></thead>
              <tbody>${logs.slice(0, 6).map((log) => `<tr>
                <td><span class="row-title">${esc(log.actorName)}</span><span class="row-sub">${esc(ROLE_LABELS[log.actorRole] || log.actorRole || '')}</span></td>
                <td class="small">${esc(describeActivity(log.action))}<br><span class="row-sub">${esc(truncate(log.details || '', 55))}</span></td>
                <td class="small muted nowrap">${esc(relativeTime(log.createdAt))}</td>
              </tr>`).join('')}</tbody>
            </table></div>` : emptyState({ iconName: 'activity', title: 'No activity yet' })}
          </div>
        </div>
      </div>
    </div>`;
}
