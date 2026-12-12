/**
 * Student dashboard — my loans, due dates, reservations and recommendations.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { badge, emptyState } from '../../core/ui.js';
import { bookCover, reserveBook, openBookDetail } from '../../portal/shared.js';
import { computeLoanStatus, daysOverdue } from '../../domain/circulation.js';
import { queuePosition } from '../../domain/reservations.js';
import { recommendBooks } from '../../domain/recommendations.js';
import {
  daysBetween, escapeHtml as esc, formatDate, greeting, num, relativeTime, truncate
} from '../../core/util.js';
import { listNotifications, notificationMeta } from '../../services/notifications.js';
import { pageHref } from '../../portal/links.js';

export const title = 'My Dashboard';
export const permission = 'loans.viewOwn';

export async function render(container, ctx) {
  const user = ctx.user;
  const student = user.profile;
  const [books, loans, reservations, notifications] = await Promise.all([
    repo.list('books', {}),
    repo.list('loans', { where: [['studentUid', '==', user.uid]] }),
    repo.list('reservations', { where: [['studentUid', '==', user.uid]] }),
    listNotifications(user.uid, { limit: 5 })
  ]);

  const bookMap = new Map(books.map((b) => [b.id, b]));
  const activeLoans = loans.filter((l) => computeLoanStatus(l) !== 'returned')
    .sort((a, b) => a.dueDate - b.dueDate);
  const overdue = activeLoans.filter((l) => computeLoanStatus(l) === 'overdue');
  const dueSoon = activeLoans.filter((l) => computeLoanStatus(l) === 'active' && daysBetween(Date.now(), l.dueDate) <= 3);
  const activeReservations = reservations
    .filter((r) => ['pending', 'ready'].includes(r.status))
    .sort((a, b) => a.createdAt - b.createdAt);
  const readyReservations = activeReservations.filter((r) => r.status === 'ready');
  const recommendations = recommendBooks({ student, books, loans, reservations, limit: 4 });
  const unread = notifications.filter((n) => !n.read).length;

  const stat = (label, value, opts = {}) => `
    <div class="stat ${opts.tone ? `is-${opts.tone}` : ''}">
      <span class="stat-icon">${icon(opts.icon || 'books')}</span>
      <div class="stat-meta">
        <div class="stat-label">${esc(label)}</div>
        <div class="stat-value">${value}</div>
        ${opts.sub ? `<div class="stat-sub">${opts.sub}</div>` : ''}
      </div>
    </div>`;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${esc(greeting())}, ${esc(student.fullName.split(' ')[0])}</h1>
        <p>${esc(student.studentId)} · ${esc(student.class)} · ${esc(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
      </div>
      <div class="actions">
        <a class="btn btn-primary" href="${pageHref('catalogue')}">${icon('search')} Browse catalogue</a>
      </div>
    </div>

    ${readyReservations.length ? `
      <div class="alert alert-success mb-3">
        ${icon('checkCircle')}
        <div><strong>Ready for collection:</strong> ${readyReservations.map((r) => `“${esc(r.bookTitle)}”`).join(', ')} — collect at the circulation desk before ${formatDate(Math.min(...readyReservations.map((r) => r.expiresAt)))}.</div>
      </div>` : ''}
    ${overdue.length ? `
      <div class="alert alert-error mb-3">
        ${icon('alert')}
        <div><strong>${overdue.length} overdue ${overdue.length === 1 ? 'book' : 'books'}.</strong> Please return ${overdue.length === 1 ? 'it' : 'them'} to the library as soon as possible. Borrowing is blocked while books are overdue.</div>
      </div>` : ''}

    <div class="stat-grid section">
      ${stat('Books on loan', activeLoans.length, { icon: 'books', tone: 'navy', sub: `${3 - activeLoans.length > 0 ? `${3 - activeLoans.length} more allowed` : 'Limit reached'}` })}
      ${stat('Due within 3 days', dueSoon.length, { icon: 'clock', tone: dueSoon.length ? 'amber' : 'green' })}
      ${stat('Overdue', overdue.length, { icon: 'alert', tone: overdue.length ? 'red' : 'green', sub: overdue.length ? `${daysOverdue(overdue[0])} days late` : 'Nothing overdue' })}
      ${stat('Reservations', activeReservations.length, { icon: 'bookmark', tone: 'purple', sub: `${readyReservations.length} ready` })}
      ${stat('Unread notices', unread, { icon: 'bell', tone: unread ? 'amber' : 'green' })}
    </div>

    <div class="dashboard-grid">
      <div class="stack">
        <div class="card">
          <div class="card-header">
            <div><h2>My current loans</h2><div class="small muted">Return or renew at the circulation desk.</div></div>
            <a href="${pageHref('loans')}" class="small strong">All borrowing</a>
          </div>
          <div class="card-body tight">
            ${activeLoans.length ? `
              <div class="table-wrap">
                <table class="table table-compact">
                  <thead><tr><th>Book</th><th>Due</th><th>Status</th></tr></thead>
                  <tbody>
                    ${activeLoans.slice(0, 5).map((loan) => {
                      const status = computeLoanStatus(loan);
                      const days = daysBetween(Date.now(), loan.dueDate);
                      return `
                        <tr>
                          <td><span class="row-title">${esc(truncate(loan.bookTitle, 40))}</span><span class="row-sub mono">${esc(loan.barcode)}</span></td>
                          <td class="small">${formatDate(loan.dueDate)}<br><span class="row-sub">${status === 'overdue' ? `${daysOverdue(loan)} days late` : `${days} days left`}</span></td>
                          <td>${status === 'overdue' ? badge('Overdue', 'red') : days <= 3 ? badge('Due soon', 'amber') : badge('On loan', 'blue')}</td>
                        </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>` : emptyState({
                iconName: 'books',
                title: 'You have no books on loan',
                message: 'Browse the catalogue and reserve a title, then collect it from the library desk.',
                action: '<a class="btn btn-primary" href="' + pageHref('catalogue') + '">Browse the catalogue</a>'
              })}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div><h2>Recommended for you</h2><div class="small muted">Based on your interests and what TSS students are reading.</div></div>
            <a href="${pageHref('profile')}" class="small strong">Edit interests</a>
          </div>
          <div class="card-body">
            ${recommendations.length ? `
              <div class="book-grid" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr))">
                ${recommendations.map(({ book, reasons }) => `
                  <button type="button" class="book-card" data-book="${esc(book.id)}">
                    ${bookCover(book)}
                    <div class="book-card-body">
                      <span class="bc-title">${esc(book.title)}</span>
                      <span class="bc-author">${esc(book.author)}</span>
                      <span class="bc-foot"><span class="bc-cat">${esc(reasons[0] || '')}</span>${badge(num(book.availableCopies) > 0 ? 'Available' : 'Wait list', num(book.availableCopies) > 0 ? 'green' : 'amber')}</span>
                    </div>
                  </button>`).join('')}
              </div>` : emptyState({
                iconName: 'sparkles',
                title: 'Add your reading interests',
                message: 'Tell the library what you enjoy and recommendations will appear here.',
                action: '<a class="btn btn-primary" href="' + pageHref('profile') + '">Choose interests</a>'
              })}
          </div>
        </div>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>My reservations</h2><a href="${pageHref('reservations')}" class="small">Manage</a></div>
          <div class="card-body">
            ${activeReservations.length ? activeReservations.slice(0, 4).map((r) => {
              const book = bookMap.get(r.bookId);
              const position = queuePosition(r, reservations);
              return `<div class="queue-item">
                <span class="queue-pos ${position === 1 ? 'is-first' : ''}">${position || '✓'}</span>
                <div style="flex:1;min-width:0">
                  <div class="strong" style="font-size:.83rem">${esc(truncate(r.bookTitle, 32))}</div>
                  <div class="xs muted">${r.status === 'ready' ? `Ready until ${formatDate(r.expiresAt)}` : `In queue · position ${position}`}</div>
                </div>
                ${r.status === 'ready' ? badge('Ready', 'green') : badge('Waiting', 'amber')}
              </div>`;
            }).join('') : '<p class="small muted mb-0">No active reservations. Reserve a title from the catalogue.</p>'}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Latest notices</h2><a href="${pageHref('notifications')}" class="small">All</a></div>
          <div class="card-body">
            ${notifications.length ? notifications.map((n) => {
              const meta = notificationMeta(n.type);
              return `<div class="notif-item" style="padding:.65rem 0;border-bottom:1px solid var(--border)">
                <span class="notif-icon t-${meta.tone}">${icon(meta.icon)}</span>
                <div class="notif-body" style="flex:1;min-width:0">
                  <div class="n-title" style="font-size:.83rem">${esc(n.title)}</div>
                  <div class="n-text clamp-2">${esc(n.message)}</div>
                  <div class="n-time">${esc(relativeTime(n.createdAt))}</div>
                </div>
              </div>`;
            }).join('') : '<p class="small muted mb-0">You have no notifications yet.</p>'}
          </div>
        </div>

        <div class="card">
          <div class="card-body">
            <div class="row-between mb-2">
              <div>
                <div class="strong" style="font-size:.9rem">Digital library</div>
                <div class="xs muted">Approved study materials available online</div>
              </div>
              ${icon('fileText')}
            </div>
            <a class="btn btn-teal btn-block" href="${pageHref('digital')}">${icon('bookOpen')} Open digital library</a>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-book]').forEach((btn) => btn.addEventListener('click', () => {
    openBookDetail({ bookId: btn.dataset.book, user, portal: 'student', onChanged: () => ctx.refresh() });
  }));
}
