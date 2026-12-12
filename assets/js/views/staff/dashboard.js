/**
 * Dashboard — one route, two audiences.
 *
 *  Administrator : the full oversight dashboard (library statistics, pending
 *                  approvals, appointments, support, staff monitoring, audit).
 *  Staff         : personal workspace (my permissions, my requests, my activity)
 *                  plus a read-only snapshot of the collection they serve.
 *
 * Every figure is calculated from Firestore/IndexedDB records on load. Nothing
 * here is a hard-coded sample number.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { badge, emptyState } from '../../core/ui.js';
import { barChart, hbarChart, donutChart } from '../../core/charts.js';
import {
  escapeHtml as esc, formatNumber, greeting, monthLabel, recentMonthKeys, relativeTime, truncate
} from '../../core/util.js';
import { can, isAdministrator, PERMISSIONS, PERMISSION_CATALOG, ROLE_LABELS } from '../../core/permissions.js';
import {
  libraryStatistics, loansSummary, monthlySeries, distribution, availabilityByCategory,
  overdueLoansList, mostBorrowedBooks, trendDelta
} from '../../domain/reports.js';
import { listRequests, requestCounts, requestMeta, statusMeta } from '../../services/approvals.js';
import { listAppointments, appointmentCounts } from '../../services/admin.js';
import { listTickets, ticketCounts } from '../../services/support.js';
import { listActivity, describeActivity } from '../../services/activity.js';
import { listNotifications } from '../../services/notifications.js';
import { openScanner } from '../../portal/shared.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Dashboard';
export const permission = 'dashboard.view';

const statCard = (label, value, opts = {}) => `
  <div class="stat ${opts.tone ? `is-${opts.tone}` : ''}" ${opts.title ? `title="${esc(opts.title)}"` : ''}>
    <span class="stat-icon">${icon(opts.icon || 'books')}</span>
    <div class="stat-meta">
      <div class="stat-label">${esc(label)}</div>
      <div class="stat-value">${formatNumber(value)}</div>
      ${opts.sub ? `<div class="stat-sub">${opts.sub}</div>` : ''}
    </div>
  </div>`;

function greetingName(name) {
  return String(name || '').split(' ').slice(-1)[0];
}

export async function render(container, ctx) {
  const user = ctx.user;
  const admin = isAdministrator(user);
  const [books, copies, shelves, students, staff, loans, reservations, logs, notifications] = await Promise.all([
    repo.list('books', {}),
    repo.list('bookCopies', {}),
    repo.list('shelves', {}),
    repo.list('students', {}),
    repo.list('staff', {}),
    repo.list('loans', {}),
    repo.list('reservations', {}),
    listActivity({ limit: 12 }),
    listNotifications(user.uid, { limit: 6 }).catch(() => [])
  ]);

  const stats = libraryStatistics({ books, copies, shelves, students, staff, loans, reservations });
  const loanSummary = loansSummary(loans);
  const overdue = overdueLoansList(loans);
  const months = recentMonthKeys(6);
  const series = monthlySeries(loans, months);
  const thisMonth = series.issued[series.issued.length - 1] || 0;
  const lastMonth = series.issued[series.issued.length - 2] || 0;
  const delta = trendDelta(thisMonth, lastMonth);
  const unread = notifications.filter((n) => !n.read).length;

  if (admin) {
    await renderAdministrator(container, ctx, {
      books, copies, shelves, students, staff, loans, reservations, logs, notifications,
      stats, loanSummary, overdue, months, series, thisMonth, lastMonth, delta, unread
    });
    return;
  }
  renderStaff(container, ctx, {
    books, copies, shelves, students, loans, logs, notifications,
    stats, loanSummary, overdue, months, series, thisMonth, delta, unread
  });
}

/* ============================================================== ADMIN ==== */
async function renderAdministrator(container, ctx, data) {
  const user = ctx.user;
  const [requests, counts, appointments, appointmentStats, tickets, ticketStat] = await Promise.all([
    listRequests({ status: 'open' }),
    requestCounts(),
    listAppointments({ status: 'pending' }),
    appointmentCounts(),
    listTickets({ status: 'open' }),
    ticketCounts()
  ]);

  const subjectRows = distribution(data.books, data.copies, (book) => book.subject, { useCopies: true }).slice(0, 8);
  const categoryRows = distribution(data.books, data.copies, (book) => book.category, { useCopies: true }).slice(0, 6);
  const shelfRows = distribution(data.books, data.copies, (book, copy) => {
    const shelf = data.shelves.find((s) => s.id === (copy.shelfId || book.shelfId));
    return shelf ? shelf.name : 'Unassigned';
  }, { useCopies: true });
  const availability = availabilityByCategory(data.books, data.copies).slice(0, 6);
  const topBooks = mostBorrowedBooks(data.loans, 5);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${esc(greeting())}, ${esc(greetingName(user.name))}</h1>
        <p>Administrator overview for ${esc(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}. Every figure is calculated from the library records.</p>
      </div>
      <div class="actions">
        ${can(user, 'books.manage') ? `<a class="btn btn-secondary" href="${pageHref('books.new')}">${icon('bookPlus')} Add book</a>` : ''}
        ${can(user, 'approvals.review') && counts.open ? `<a class="btn btn-primary" href="${pageHref('approvals')}">${icon('checkCircle')} Review ${counts.open} request${counts.open === 1 ? '' : 's'}</a>` : '<a class="btn btn-primary" href="' + pageHref('approvals') + '">Approval centre</a>'}
      </div>
    </div>

    <div class="stat-grid mb-3">
      ${statCard('Book titles', data.stats.titles, { icon: 'books', sub: `${data.stats.archivedTitles} archived` })}
      ${statCard('Physical copies', data.stats.physicalCopies, { icon: 'library', sub: 'every copy on record', tone: 'navy' })}
      ${statCard('On the shelves', data.stats.onShelf, { icon: 'shelves', sub: `${data.stats.onHold} held for readers`, tone: 'green' })}
      ${statCard('Borrowed', data.stats.borrowed, { icon: 'swap', sub: `${data.stats.overdue} overdue`, tone: 'amber' })}
      ${statCard('Available now', data.stats.available, { icon: 'checkCircle', sub: 'ready to borrow', tone: 'teal' })}
      ${statCard('Unavailable', data.stats.unavailable, { icon: 'xCircle', sub: 'borrowed, lost or damaged', tone: 'red' })}
      ${statCard('Damaged', data.stats.damaged, { icon: 'alert', sub: 'needs repair or replacement' })}
      ${statCard('Lost', data.stats.lost, { icon: 'flag', sub: 'written off or missing' })}
      ${statCard('Shelves', data.stats.shelves, { icon: 'shelves', sub: 'school shelf list' })}
      ${statCard('Categories', data.stats.categories, { icon: 'filter', sub: `${data.stats.subjects} subjects in use` })}
      ${statCard('Registered students', data.stats.students, { icon: 'users', sub: `${data.stats.studentsTotal} records`, tone: 'purple' })}
    </div>

    <div class="stat-grid mb-3">
      ${statCard('Staff accounts', data.stats.staff, { icon: 'shield', sub: `${data.stats.activeStaff} active` })}
      ${statCard('Administrators', data.stats.administrators, { icon: 'key', sub: 'full oversight', tone: 'navy' })}
      ${statCard('Pending approvals', counts.open, { icon: 'clipboard', sub: `${counts.pending} new · ${counts.info} awaiting info`, tone: 'amber' })}
      ${statCard('Administrator appointments', appointmentStats.pending, { icon: 'user', sub: `${appointmentStats.approved} approved in total` })}
      ${statCard('Outstanding reservations', data.stats.reservations, { icon: 'bookmark', sub: 'pending and held', tone: 'teal' })}
      ${statCard('Overdue books', data.stats.overdue, { icon: 'clock', sub: 'readers to follow up', tone: 'red' })}
      ${statCard('Open support tickets', ticketStat.open, { icon: 'help', sub: `${ticketStat.total} reported in total` })}
      ${statCard('Loans this month', data.thisMonth, { icon: 'trending', sub: `${data.delta.direction === 'up' ? '▲' : data.delta.direction === 'down' ? '▼' : '■'} ${Math.abs(data.delta.delta)} vs last month` })}
    </div>

    <div class="dashboard-grid">
      <div class="stack">
        <div class="card">
          <div class="card-header">
            <h2>Pending change requests</h2>
            <a class="link" href="${pageHref('approvals')}">Open approval centre ${icon('arrowRight')}</a>
          </div>
          <div class="card-body ${requests.length ? 'tight' : ''}">
            ${requests.length ? `<div class="table-wrap">
              <table class="table table-compact">
                <thead><tr><th>Request</th><th>Staff</th><th>Submitted</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  ${requests.slice(0, 6).map((request) => {
                    const meta = requestMeta(request.type);
                    return `<tr>
                      <td><span class="row-title">${esc(truncate(request.targetLabel, 34))}</span><span class="row-sub">${esc(meta.label)}</span></td>
                      <td><span class="row-title">${esc(request.requestedByName)}</span><span class="row-sub">${esc(ROLE_LABELS[request.requestedByRole] || request.requestedByRole)}</span></td>
                      <td class="small">${esc(relativeTime(request.createdAt))}</td>
                      <td>${badge(statusMeta(request.status).label, statusMeta(request.status).tone)}</td>
                      <td class="actions"><a class="btn btn-secondary btn-sm" href="${pageHref('approvals', { request: request.id })}">Review</a></td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>` : emptyState({ iconName: 'checkCircle', title: 'No requests waiting', message: 'Staff changes that need your approval will appear here.' })}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Borrowing over the last six months</h2></div>
          <div class="card-body">
            ${barChart({
              labels: data.months.map(monthLabel),
              series: [{ name: 'Issued', values: data.series.issued, color: '#0b2545' }, { name: 'Returned', values: data.series.returned, color: '#0e8a96' }],
              height: 220,
              ariaLabel: 'Loans issued and returned per month'
            })}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Recent activity by staff</h2><a class="link" href="${pageHref('staff')}">Staff &amp; audit ${icon('arrowRight')}</a></div>
          <div class="card-body tight">
            ${data.logs.length ? `<div class="table-wrap"><table class="table table-compact">
              <thead><tr><th>Who</th><th>Action</th><th>When</th></tr></thead>
              <tbody>${data.logs.slice(0, 8).map((log) => `<tr>
                <td><span class="row-title">${esc(log.actorName)}</span><span class="row-sub">${esc(ROLE_LABELS[log.actorRole] || log.actorRole)}</span></td>
                <td class="small">${esc(describeActivity(log.action))}<br><span class="row-sub">${esc(truncate(log.details || '', 60))}</span></td>
                <td class="small nowrap">${esc(relativeTime(log.createdAt))}</td>
              </tr>`).join('')}</tbody>
            </table></div>` : emptyState({ iconName: 'activity', title: 'No activity yet' })}
          </div>
        </div>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>Collection by shelf</h2><a class="link" href="${pageHref('shelves')}">Shelves</a></div>
          <div class="card-body">
            ${hbarChart({ rows: shelfRows.map((row) => ({ label: row.label, value: row.value })), ariaLabel: 'Copies per shelf' })}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Copies by subject</h2><a class="link" href="${pageHref('classification')}">Classify</a></div>
          <div class="card-body">
            ${hbarChart({ rows: subjectRows.map((row) => ({ label: row.label, value: row.value })), color: '#0b2545', ariaLabel: 'Copies per subject' })}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Category mix</h2></div>
          <div class="card-body">
            <div class="donut-wrap">
              ${donutChart({
                segments: categoryRows.map((row) => ({ label: row.label, value: row.value })),
                centerValue: formatNumber(data.stats.physicalCopies),
                centerLabel: 'copies',
                size: 176,
                ariaLabel: 'Copy distribution by category'
              })}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Availability by category</h2></div>
          <div class="card-body tight">
            <div class="table-wrap"><table class="table table-compact">
              <thead><tr><th>Category</th><th class="right">Available</th><th class="right">Borrowed</th><th class="right">Other</th></tr></thead>
              <tbody>${availability.map((row) => `<tr>
                <td class="small">${esc(row.label)}</td>
                <td class="right">${formatNumber(row.available)}</td>
                <td class="right">${formatNumber(row.borrowed)}</td>
                <td class="right muted">${formatNumber(row.other)}</td>
              </tr>`).join('') || '<tr><td colspan="4" class="small muted">No copies recorded yet.</td></tr>'}</tbody>
            </table></div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Most borrowed</h2><a class="link" href="${pageHref('reports')}">Reports</a></div>
          <div class="card-body tight">
            ${topBooks.length ? `<div class="table-wrap"><table class="table table-compact">
              <thead><tr><th>Title</th><th class="right">Loans</th></tr></thead>
              <tbody>${topBooks.map((row) => `<tr><td class="small">${esc(truncate(row.title, 40))}</td><td class="right">${formatNumber(row.count)}</td></tr>`).join('')}</tbody>
            </table></div>` : '<p class="small muted">No loans recorded yet.</p>'}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Needs attention</h2></div>
          <div class="card-body">
            <div class="stack" style="gap:.6rem">
              ${data.overdue.length ? `<a class="alert alert-error" href="${pageHref('reports')}" style="text-decoration:none">${icon('clock')}<div><strong>${data.overdue.length} overdue ${data.overdue.length === 1 ? 'loan' : 'loans'}</strong><div class="small">Oldest: ${esc(data.overdue[0].bookTitle || 'a book')} — ${esc(data.overdue[0].studentName || 'a reader')}</div></div></a>` : `<div class="alert alert-success">${icon('check')}<div>No overdue loans right now.</div></div>`}
              ${appointments.length ? `<a class="alert alert-warn" href="${pageHref('staff')}" style="text-decoration:none">${icon('shield')}<div><strong>${appointments.length} administrator appointment awaiting approval</strong><div class="small">${esc(appointments[0].staffName)} was nominated by ${esc(appointments[0].requestedByName)}.</div></div></a>` : ''}
              ${tickets.length ? `<a class="alert alert-info" href="${pageHref('support')}" style="text-decoration:none">${icon('help')}<div><strong>${tickets.length} open support ${tickets.length === 1 ? 'ticket' : 'tickets'}</strong><div class="small">${esc(tickets[0].title)}</div></div></a>` : ''}
              ${data.stats.lost || data.stats.damaged ? `<div class="alert alert-warn">${icon('alert')}<div><strong>${data.stats.lost} lost · ${data.stats.damaged} damaged</strong><div class="small">Record replacements or write-offs from the circulation desk.</div></div></div>` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

/* ============================================================== STAFF ==== */
function renderStaff(container, ctx, data) {
  const user = ctx.user;
  const permissions = PERMISSION_CATALOG.filter((entry) => can(user, entry.key));
  const roleDefaults = new Set(PERMISSIONS[user.role] || []);
  const extra = permissions.filter((p) => roleDefaults.size && !roleDefaults.has(p.key) && !roleDefaults.has('*'));
  const revoked = PERMISSION_CATALOG.filter((p) => roleDefaults.has(p.key) && !can(user, p.key));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${esc(greeting())}, ${esc(greetingName(user.name))}</h1>
        <p>${esc(ROLE_LABELS[user.role] || user.role)} · ${esc(user.staffId || '')} · ${esc(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
      </div>
      <div class="actions">
        ${can(user, 'circulation.issue') ? `<a class="btn btn-primary" href="${pageHref('circulation', { tab: 'issue' })}">${icon('swap')} Issue a book</a>` : ''}
        ${can(user, 'books.manage') ? `<a class="btn btn-secondary" href="${pageHref('books.new')}">${icon('bookPlus')} Add book</a>` : ''}
      </div>
    </div>

    <div class="alert alert-info mb-3">
      ${icon('info')}
      <div style="flex:1">
        <strong>Changes to library records need administrator approval.</strong>
        <div class="small">Additions, edits, copy counts, shelf moves and classifications are submitted as requests. Circulation at the desk (issue, return, renew, hold) stays immediate.</div>
      </div>
      <a class="btn btn-secondary btn-sm" href="${pageHref('approvals')}">My requests</a>
    </div>

    <div class="stat-grid mb-3">
      ${statCard('Books available', data.stats.available, { icon: 'checkCircle', sub: `${data.stats.physicalCopies} copies on record`, tone: 'green' })}
      ${statCard('On the shelves', data.stats.onShelf, { icon: 'shelves', sub: `${data.stats.titles} titles` })}
      ${statCard('Borrowed now', data.stats.borrowed, { icon: 'swap', sub: `${data.stats.overdue} overdue`, tone: 'amber' })}
      ${statCard('Loans this month', data.thisMonth, { icon: 'trending', sub: `${data.delta.direction === 'up' ? '▲' : data.delta.direction === 'down' ? '▼' : '■'} ${Math.abs(data.delta.delta)} vs last month` })}
    </div>

    <div class="dashboard-grid">
      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>My submitted requests</h2><a class="link" href="${pageHref('approvals')}">All requests</a></div>
          <div class="card-body tight" id="my-requests">
            <div class="loading-block"><span class="spinner spinner-dark"></span>Loading your requests…</div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Borrowing this term</h2></div>
          <div class="card-body">
            ${barChart({
              labels: data.months.map(monthLabel),
              series: [{ name: 'Issued', values: data.series.issued, color: '#0b2545' }, { name: 'Returned', values: data.series.returned, color: '#0e8a96' }],
              height: 200,
              ariaLabel: 'Loans issued and returned per month'
            })}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>My recent activity</h2></div>
          <div class="card-body tight">
            ${data.logs.filter((log) => log.actorUid === user.uid).length ? `<div class="table-wrap"><table class="table table-compact">
              <tbody>${data.logs.filter((log) => log.actorUid === user.uid).slice(0, 8).map((log) => `<tr>
                <td><span class="row-title">${esc(describeActivity(log.action))}</span><span class="row-sub">${esc(truncate(log.details || '', 70))}</span></td>
                <td class="small nowrap muted">${esc(relativeTime(log.createdAt))}</td>
              </tr>`).join('')}</tbody>
            </table></div>` : '<p class="small muted" style="padding:1rem">Nothing recorded yet — your sign-ins and desk work appear here.</p>'}
          </div>
        </div>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>My permissions</h2><span class="badge badge-blue">${esc(ROLE_LABELS[user.role] || user.role)}</span></div>
          <div class="card-body">
            <div class="chip-row wrap" style="display:flex;flex-wrap:wrap;gap:.35rem">
              ${permissions.map((entry) => `<span class="chip" title="${esc(entry.description)}">${esc(entry.label)}</span>`).join('') || '<span class="small muted">No permissions assigned.</span>'}
            </div>
            ${extra.length ? `<p class="hint mt-2">Granted to you individually: ${esc(extra.map((e) => e.label).join(', '))}.</p>` : ''}
            ${revoked.length ? `<p class="hint mt-1">Removed from your account: ${esc(revoked.map((e) => e.label).join(', '))}.</p>` : ''}
            <p class="hint mt-2">Permissions are set by an administrator. If something you need is missing, use <a href="${pageHref('support')}">Help &amp; support</a>.</p>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Notifications</h2><a class="link" href="${pageHref('notifications')}">All ${data.unread ? `(${data.unread} unread)` : ''}</a></div>
          <div class="card-body tight">
            ${data.notifications.length ? `<div class="notif-list">${data.notifications.slice(0, 5).map((n) => `
              <div class="notif-item ${n.read ? '' : 'is-unread'}">
                <div style="min-width:0">
                  <div class="n-title" style="font-size:.82rem">${esc(n.title)}</div>
                  <div class="n-text small">${esc(truncate(n.message, 90))}</div>
                  <div class="n-time xs">${esc(relativeTime(n.createdAt))}</div>
                </div>
              </div>`).join('')}</div>` : '<p class="small muted" style="padding:1rem">No notifications yet.</p>'}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Quick actions</h2></div>
          <div class="card-body">
            <div class="quick-actions" style="display:grid;gap:.5rem">
              ${can(user, 'books.view') ? `<a class="btn btn-secondary" href="${pageHref('books')}">${icon('books')} Browse collection</a>` : ''}
              ${can(user, 'circulation.issue') ? `<a class="btn btn-secondary" href="${pageHref('circulation')}">${icon('swap')} Circulation desk</a>` : ''}
              ${can(user, 'students.view') ? `<a class="btn btn-secondary" href="${pageHref('students')}">${icon('users')} Students</a>` : ''}
              ${can(user, 'reservations.view') ? `<a class="btn btn-secondary" href="${pageHref('reservations')}">${icon('bookmark')} Reservations</a>` : ''}
              ${can(user, 'books.view') ? `<button type="button" class="btn btn-secondary" id="scan-any">${icon('camera')} Scan a copy</button>` : ''}
              <a class="btn btn-secondary" href="${pageHref('support')}">${icon('help')} Report a problem</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#scan-any')?.addEventListener('click', () => {
    openScanner({
      title: 'Scan a copy',
      onDetect: (parsed) => {
        if (parsed && parsed.barcode) window.location.hash = `#/circulation?tab=issue&barcode=${encodeURIComponent(parsed.barcode)}`;
      }
    });
  });

  // Personal requests are loaded after paint so the dashboard stays fast.
  listRequests({ requesterUid: user.uid, limit: 20 }).then((rows) => {
    const host = container.querySelector('#my-requests');
    if (!host) return;
    if (!rows.length) {
      host.innerHTML = emptyState({
        iconName: 'clipboard',
        title: 'No requests yet',
        message: 'When you propose a change to the collection it will appear here with its approval status.',
        action: can(user, 'books.manage') ? '<a class="btn btn-primary btn-sm mt-1" href="' + pageHref('books.new') + '">Propose a book</a>' : ''
      });
      return;
    }
    host.innerHTML = `<div class="table-wrap"><table class="table table-compact">
      <thead><tr><th>Request</th><th>Status</th><th>Submitted</th><th></th></tr></thead>
      <tbody>${rows.slice(0, 6).map((request) => `
        <tr>
          <td><span class="row-title">${esc(truncate(request.targetLabel, 34))}</span><span class="row-sub">${esc(requestMeta(request.type).label)}</span></td>
          <td>${badge(statusMeta(request.status).label, statusMeta(request.status).tone)}</td>
          <td class="small nowrap">${esc(relativeTime(request.createdAt))}</td>
          <td class="actions"><a class="btn btn-ghost btn-sm" href="${pageHref('approvals', { request: request.id })}">Open</a></td>
        </tr>`).join('')}</tbody>
    </table></div>`;
  }).catch(() => {
    const host = container.querySelector('#my-requests');
    if (host) host.innerHTML = '<p class="small muted" style="padding:1rem">Your requests could not be loaded.</p>';
  });
}
