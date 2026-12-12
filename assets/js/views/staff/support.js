/**
 * Help & Support — the contact / report-a-problem desk for staff and the
 * administrator support dashboard in one page.
 */
import { icon } from '../../core/icons.js';
import { emptyState, openModal, toast } from '../../core/ui.js';
import { escapeHtml as esc, debounce, formatDateTime } from '../../core/util.js';
import { can } from '../../core/permissions.js';
import { listTickets, ticketCounts, TICKET_CATEGORIES, TICKET_STATUSES } from '../../services/support.js';
import { listContactMessages, markContactMessageRead } from '../../services/contact.js';
import {
  ticketFormHtml, wireTicketForm, ticketsTable, openTicketDetail
} from '../../portal/support.js';

export const title = 'Help & Support';
export const permission = 'support.create';

export async function render(container, ctx) {
  const user = ctx.user;
  const manage = can(user, 'support.manage');
  const state = { view: manage ? 'all' : 'mine', status: '', category: '', q: '' };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Help &amp; support</h1>
        <p>${manage
          ? 'Every problem reported by staff and students, with triage, assignment and resolution.'
          : 'Report a problem with the library system and follow its progress. The support team is notified immediately.'}</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-primary" id="new-ticket">${icon('plus')} Report a problem</button>
      </div>
    </div>

    <div class="stat-grid mb-3" id="ticket-stats"></div>

    <div class="card">
      <div class="card-header">
        <div class="tabs" style="border:0;margin:-.4rem 0" id="support-tabs">
          <button type="button" class="tab ${state.view === 'mine' ? 'is-active' : ''}" data-view="mine">My tickets</button>
          ${manage ? `<button type="button" class="tab ${state.view === 'all' ? 'is-active' : ''}" data-view="all">All tickets</button>` : ''}
          ${manage ? `<button type="button" class="tab" data-view="website">Website messages</button>` : ''}
        </div>
        <div class="row" style="gap:.4rem">
          <div class="search-input" style="min-width:220px">${icon('search')}
            <input class="input input-sm" id="ticket-search" type="search" placeholder="Search tickets…" aria-label="Search tickets">
          </div>
          <select class="select input-sm" id="ticket-status" aria-label="Filter by status" style="width:auto">
            <option value="">All statuses</option>
            <option value="open">Open</option>
            ${TICKET_STATUSES.map((s) => `<option value="${s.key}">${esc(s.label)}</option>`).join('')}
          </select>
          <select class="select input-sm" id="ticket-category" aria-label="Filter by category" style="width:auto">
            <option value="">All categories</option>
            ${TICKET_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="card-body" id="ticket-list"></div>
    </div>
  `;

  const listHost = container.querySelector('#ticket-list');
  const statsHost = container.querySelector('#ticket-stats');

  async function refreshWebsite() {
    listHost.innerHTML = '<p class="small muted">Loading messages…</p>';
    let rows = [];
    try {
      rows = await listContactMessages();
    } catch (err) {
      listHost.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>${esc(err.message || 'Website messages could not be loaded.')}</div></div>`;
      return;
    }
    if (!rows.length) {
      listHost.innerHTML = emptyState({
        iconName: 'mail',
        title: 'No website messages',
        message: 'Messages sent from the public contact form appear here. Only the support team can read them.'
      });
      return;
    }
    listHost.innerHTML = `<p class="small muted mb-2">${rows.length} message${rows.length === 1 ? '' : 's'} from the public contact form. These people have no library account, so reply by email.</p>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Received</th><th>From</th><th>Topic</th><th>Message</th><th>Status</th><th></th></tr></thead>
        <tbody>${rows.map((msg) => `<tr>
          <td class="small nowrap">${esc(formatDateTime(msg.createdAt))}</td>
          <td><span class="row-title">${esc(msg.name)}</span><span class="row-sub"><a href="mailto:${esc(msg.email)}">${esc(msg.email)}</a>${msg.phone ? ` · ${esc(msg.phone)}` : ''}</span></td>
          <td class="small">${esc(msg.topic)}</td>
          <td class="small" style="max-width:380px;white-space:pre-wrap">${esc(msg.message)}</td>
          <td><span class="badge ${msg.status === 'read' ? 'badge-green' : 'badge-amber'}">${msg.status === 'read' ? 'Read' : 'New'}</span></td>
          <td class="actions">${msg.status === 'read' ? '' : `<button type="button" class="btn btn-secondary btn-sm" data-mark-read="${esc(msg.id)}">Mark read</button>`}</td>
        </tr>`).join('')}</tbody></table></div>`;
    listHost.querySelectorAll('[data-mark-read]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await markContactMessageRead(btn.dataset.markRead);
          toast('Message marked as read.', 'success');
          await refreshWebsite();
        } catch (err) {
          btn.disabled = false;
          toast(err.message || 'Could not update the message.', 'error');
        }
      });
    });
  }

  async function refresh() {
    if (state.view === 'website') {
      await refreshWebsite();
      return;
    }
    const rows = await listTickets({
      mineUid: state.view === 'mine' ? user.uid : '',
      status: state.status,
      category: state.category,
      q: state.q
    });
    const all = state.view === 'mine'
      ? await ticketCounts(user.uid)
      : await ticketCounts();
    statsHost.innerHTML = `
      <div class="stat is-amber"><span class="stat-icon">${icon('clock')}</span><div class="stat-meta"><div class="stat-label">Open tickets</div><div class="stat-value">${all.open}</div><div class="stat-sub">${all.pending} new · ${all.progress} in progress</div></div></div>
      <div class="stat is-green"><span class="stat-icon">${icon('checkCircle')}</span><div class="stat-meta"><div class="stat-label">Resolved</div><div class="stat-value">${all.resolved}</div><div class="stat-sub">closed successfully</div></div></div>
      <div class="stat"><span class="stat-icon">${icon('help')}</span><div class="stat-meta"><div class="stat-label">Total tickets</div><div class="stat-value">${all.total}</div><div class="stat-sub">${state.view === 'mine' ? 'raised by you' : 'reported by everyone'}</div></div></div>
      <div class="stat is-blue"><span class="stat-icon">${icon('refresh')}</span><div class="stat-meta"><div class="stat-label">Under review</div><div class="stat-value">${all.review}</div><div class="stat-sub">being looked at</div></div></div>`;

    if (!rows.length) {
      listHost.innerHTML = emptyState({
        iconName: 'help',
        title: state.view === 'mine' ? 'You have not reported any problems' : 'No tickets in this view',
        message: 'If something is not working, use “Report a problem” and the support team will follow it up.',
        action: `<button type="button" class="btn btn-primary btn-sm mt-1" id="empty-new-ticket">Report a problem</button>`
      });
      listHost.querySelector('#empty-new-ticket')?.addEventListener('click', openForm);
      return;
    }
    listHost.innerHTML = ticketsTable(rows, user, { showReporter: state.view === 'all' });
    listHost.querySelectorAll('[data-ticket]').forEach((btn) => {
      btn.addEventListener('click', () => openTicket(btn.dataset.ticket));
    });
  }

  async function openTicket(id) {
    await openTicketDetail(id, user, { onChanged: refresh });
  }

  function openForm() {
    const modal = openModal({
      title: 'Report a problem',
      subtitle: 'Give as much detail as you can — the ticket goes straight to the support team.',
      size: 'lg',
      body: ticketFormHtml(user),
      footer: '<button type="button" class="btn btn-secondary" data-close>Cancel</button>'
    });
    modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', modal.close));
    wireTicketForm(modal.root, user, {
      onCreated: (ticket) => {
        modal.close();
        refresh();
        openTicket(ticket.id);
      }
    });
  }

  container.querySelector('#new-ticket').addEventListener('click', openForm);

  container.querySelector('#support-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-view]');
    if (!tab) return;
    state.view = tab.dataset.view;
    container.querySelectorAll('#support-tabs .tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    refresh();
  });

  container.querySelector('#ticket-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value;
    refresh();
  }, 220));
  container.querySelector('#ticket-status').addEventListener('change', (e) => { state.status = e.target.value; refresh(); });
  container.querySelector('#ticket-category').addEventListener('change', (e) => { state.category = e.target.value; refresh(); });

  await refresh();

  const deepLink = ctx.query.get('ticket');
  if (deepLink) openTicket(deepLink);

  void toast;
  void esc;
}
