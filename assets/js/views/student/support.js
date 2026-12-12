/**
 * Student Help & Support — report a problem, follow replies, print a receipt.
 * Tickets are private: the reporter and the support team only.
 */
import { icon } from '../../core/icons.js';
import { escapeHtml as esc } from '../../core/util.js';
import { getSettings } from '../../services/settings.js';
import { listTickets, ticketCounts } from '../../services/support.js';
import { ticketFormHtml, wireTicketForm, ticketsTable, openTicketDetail, TICKET_STATUSES } from '../../portal/support.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Help & Support';
export const permission = 'support.create';

export async function render(container, ctx) {
  const user = ctx.user;
  const settings = await getSettings();
  let tickets = [];
  let counts = { open: 0, total: 0, resolved: 0 };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Help &amp; support</h1>
        <p>Report a problem with the library or your account. You will get a ticket number and can follow every reply here.</p>
      </div>
      <div class="actions">
        <a class="btn btn-secondary" href="${pageHref('dashboard')}">${icon('dashboard')} Back to dashboard</a>
      </div>
    </div>

    <div class="grid grid-3 mb-3" id="support-stats"></div>

    <div class="grid grid-2">
      <div class="card" id="report-card">
        <div class="card-header"><h2>Report a problem</h2><span class="small muted">Takes about a minute</span></div>
        <div class="card-body" id="report-body">${ticketFormHtml(user)}</div>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>Common questions</h2></div>
          <div class="card-body">
            <details class="faq"><summary>A book I returned still shows as borrowed</summary><p>Bring the copy to the desk. Staff can confirm the return and correct the record — do not borrow it again before that.</p></details>
            <details class="faq"><summary>I cannot log in</summary><p>Check your student ID and password. If you still cannot sign in, report it here from another account or ask at the library desk; staff can reset your password.</p></details>
            <details class="faq"><summary>My reservation expired</summary><p>Reserved copies are held for ${esc(String(settings.reservationHoldDays))} days. Ask staff to place a new reservation for you.</p></details>
            <details class="faq"><summary>A PDF will not open</summary><p>Report it with the resource title. Digital resources open in the browser; very large files may take a moment on slow connections.</p></details>
            <details class="faq"><summary>Who can see my ticket?</summary><p>Only you and the library support team. Your email and phone are used to contact you about this issue, nothing else.</p></details>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Contact the library</h2></div>
          <div class="card-body tight">
            <dl class="detail-list compact">
              <dt>Email</dt><dd>${esc(settings.email || 'tsslibrarymanagement@gmail.com')}</dd>
              <dt>Phone</dt><dd>${esc(settings.phone || 'Not recorded yet')}</dd>
              <dt>Librarian</dt><dd>${esc(settings.librarianName || 'Not recorded yet')}</dd>
              <dt>Shelves</dt><dd>${settings.shelfCount ? `${esc(String(settings.shelfCount))} recorded` : 'Not recorded yet'}</dd>
              <dt>Opening hours</dt><dd>${esc(settings.weeklyOpeningHours || 'Not recorded yet')}</dd>
              <dt>Location</dt><dd>${esc(settings.address || 'Not recorded yet')}</dd>
              ${settings.libraryNotes ? `<dt>Library information</dt><dd>${esc(settings.libraryNotes)}</dd>` : ''}
            </dl>
          </div>
        </div>
      </div>
    </div>

    <div class="card mt-3">
      <div class="card-header">
        <h2>My tickets</h2>
        <span class="small muted" id="ticket-summary">Loading…</span>
      </div>
      <div class="card-body tight" id="ticket-list"></div>
    </div>

    <div class="card mt-3">
      <div class="card-header"><h2>What happens next</h2></div>
      <div class="card-body">
        <div class="timeline-flow">
          ${TICKET_STATUSES.map((status) => `
            <div class="flow-step">
              <span class="flow-dot"></span>
              <div><strong>${esc(status.label)}</strong><div class="small muted">${esc(status.description || '')}</div></div>
            </div>`).join('')}
        </div>
      </div>
    </div>
  `;

  wireTicketForm(container, user, { onCreated: () => load() });

  async function load() {
    try {
      [tickets, counts] = await Promise.all([listTickets({ mineUid: user.uid }), ticketCounts(user.uid)]);
    } catch (err) {
      container.querySelector('#ticket-list').innerHTML = `<p class="small muted" style="padding:1rem">${esc(err.message)}</p>`;
      return;
    }

    const stat = (label, value, tone, hint) => `
      <div class="stat is-${tone}">
        <span class="stat-icon">${icon('help')}</span>
        <div class="stat-meta">
          <div class="stat-label">${esc(label)}</div>
          <div class="stat-value">${value}</div>
          <div class="stat-sub">${esc(hint)}</div>
        </div>
      </div>`;

    container.querySelector('#support-stats').innerHTML = [
      stat('Open tickets', counts.open, 'amber', 'Waiting on the library'),
      stat('Resolved', counts.resolved, 'green', 'Closed successfully'),
      stat('Total reports', counts.total, 'navy', `Since ${esc(settings.academicYear)}`)
    ].join('');

    container.querySelector('#ticket-summary').textContent = tickets.length
      ? `${tickets.length} ticket${tickets.length === 1 ? '' : 's'} · ${counts.open} open`
      : 'No tickets yet';

    const host = container.querySelector('#ticket-list');
    if (!tickets.length) {
      host.innerHTML = `<div class="empty-state" style="padding:2rem 1rem">
        <div class="empty-icon">${icon('help')}</div>
        <h3>Nothing to report</h3>
        <p>When something goes wrong, submit the form above and the ticket will appear here.</p>
      </div>`;
      return;
    }

    host.innerHTML = ticketsTable(tickets, user, {});
    host.querySelectorAll('[data-ticket]').forEach((btn) => btn.addEventListener('click', async () => {
      await openTicketDetail(btn.dataset.ticket, user, { onChanged: () => load() });
    }));
  }

  await load();
}
