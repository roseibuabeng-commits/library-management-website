/**
 * My reservations — queue position, collection window and cancellation.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { badge, statusBadge, emptyState, confirmDialog, toast } from '../../core/ui.js';
import { bookCover } from '../../portal/shared.js';
import { queuePosition } from '../../domain/reservations.js';
import { escapeHtml as esc, formatDate, formatNumber, relativeTime, truncate } from '../../core/util.js';
import { cancelReservation } from '../../services/reservations.js';
import { getSettings, policyFromSettings } from '../../services/settings.js';
import { pageHref } from '../../portal/links.js';

export const title = 'My Reservations';
export const permission = 'reservations.create';

export async function render(container, ctx) {
  const user = ctx.user;
  const [reservations, books, allReservations, settings] = await Promise.all([
    repo.list('reservations', { where: [['studentUid', '==', user.uid]] }),
    repo.list('books', {}),
    repo.list('reservations', {}),
    getSettings()
  ]);
  const policy = policyFromSettings(settings);
  const bookMap = new Map(books.map((b) => [b.id, b]));
  const active = reservations.filter((r) => ['pending', 'ready'].includes(r.status))
    .sort((a, b) => a.createdAt - b.createdAt);
  const past = reservations.filter((r) => !['pending', 'ready'].includes(r.status))
    .sort((a, b) => b.createdAt - a.createdAt);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>My reservations</h1>
        <p>${active.length} active of ${policy.reservationLimit} allowed · holds last ${policy.reservationHoldDays} days.</p>
      </div>
      <div class="actions"><a class="btn btn-primary" href="${pageHref('catalogue')}">${icon('search')} Reserve another book</a></div>
    </div>

    ${active.some((r) => r.status === 'ready') ? `
      <div class="alert alert-success mb-3">
        ${icon('checkCircle')}
        <div>You have a book waiting at the circulation desk. Collect it before the hold expires.</div>
      </div>` : ''}

    <div class="stack mb-3">
      ${active.length ? active.map((r) => {
        const book = bookMap.get(r.bookId);
        const position = queuePosition(r, allReservations);
        const ready = r.status === 'ready';
        return `
          <div class="card">
            <div class="card-body">
              <div class="row" style="align-items:flex-start;gap:1rem;flex-wrap:wrap">
                <div style="width:56px;flex:none">${bookCover(book)}</div>
                <div style="flex:1;min-width:200px">
                  <div class="row-between" style="align-items:flex-start;gap:.5rem">
                    <div>
                      <h3 style="font-size:.98rem">${esc(r.bookTitle)}</h3>
                      <div class="small muted">${esc(book?.author || '')}</div>
                    </div>
                    ${ready ? badge('Ready for collection', 'green') : badge('In queue', 'amber')}
                  </div>
                  <div class="row wrap mt-1" style="gap:.4rem">
                    <span class="kv-pill">${icon('bookmark')} ${ready ? 'Held for you' : `Queue position ${position}`}</span>
                    <span class="kv-pill">${icon('calendar')} Requested ${formatDate(r.createdAt)}</span>
                    ${ready && r.expiresAt ? `<span class="kv-pill">${icon('clock')} Collect by ${formatDate(r.expiresAt)}</span>` : ''}
                  </div>
                  <div class="small muted mt-2">
                    ${ready
                      ? 'Bring your student ID to the circulation desk. If the hold expires, the copy is offered to the next student.'
                      : position === 1 ? 'You are next in line — you will be notified as soon as a copy is returned.' : `There ${position - 1 === 1 ? 'is 1 student' : `are ${position - 1} students`} ahead of you.`}
                  </div>
                </div>
                <div style="flex:none">
                  <button type="button" class="btn btn-secondary btn-sm" data-cancel="${esc(r.id)}">${icon('x')} Cancel</button>
                </div>
              </div>
            </div>
          </div>`;
      }).join('') : `<div class="card"><div class="card-body">${emptyState({
        iconName: 'bookmark',
        title: 'No active reservations',
        message: 'Reserve a title from the catalogue. If every copy is on loan you will join the waiting queue.',
        action: '<a class="btn btn-primary" href="' + pageHref('catalogue') + '">Browse the catalogue</a>'
      })}</div></div>`}
    </div>

    ${past.length ? `
      <div class="card">
        <div class="card-header"><h2>Earlier reservations</h2><span class="small muted">${formatNumber(past.length)} records</span></div>
        <div class="card-body tight">
          <div class="table-wrap">
            <table class="table table-compact">
              <thead><tr><th>Book</th><th>Requested</th><th>Status</th><th>Handled</th></tr></thead>
              <tbody>
                ${past.map((r) => `
                  <tr>
                    <td>${esc(truncate(r.bookTitle, 42))}</td>
                    <td class="small">${formatDate(r.createdAt)}</td>
                    <td>${statusBadge(r.status, 'reservation')}</td>
                    <td class="small muted">${esc(relativeTime(r.cancelledAt || r.fulfilledAt || r.expiredAt || r.createdAt))}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>` : ''}
  `;

  container.querySelectorAll('[data-cancel]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Cancel this reservation?',
      message: 'You will lose your place in the queue for this title.',
      confirmLabel: 'Cancel reservation', danger: true
    });
    if (!ok) return;
    try {
      await cancelReservation(btn.dataset.cancel, user, 'Cancelled by student.');
      toast('Reservation cancelled.', 'success');
      ctx.refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  }));
}
