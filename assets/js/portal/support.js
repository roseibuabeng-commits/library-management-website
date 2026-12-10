/**
 * Shared support-ticket UI: the report form, the ticket detail dialog (with the
 * administrator triage controls) and the printable receipt. Used by the staff
 * Help & Support page and the student portal.
 */
import { icon } from '../core/icons.js';
import { openModal, toast, badge, setButtonLoading } from '../core/ui.js';
import { escapeHtml as esc, formatDateTime, relativeTime, truncate } from '../core/util.js';
import { printWithHeader } from '../core/ui.js';
import { ROLE_LABELS } from '../core/permissions.js';
import {
  TICKET_CATEGORIES, TICKET_STATUSES, statusMeta, createTicket, addTicketResponse,
  updateTicketStatus, assignTicket, canManageSupport, canViewTicket, ticketSummaryText
} from '../services/support.js';
import { repo } from '../core/db.js';

const ROLE_OPTIONS = ['Super Admin', 'Librarian', 'Library Staff', 'Student', 'Other'];

export function ticketStatusBadge(status) {
  const meta = statusMeta(status);
  return badge(meta.label, meta.tone);
}

/** Markup for the "report a problem" form. */
export function ticketFormHtml(user, { compact = false } = {}) {
  const role = ROLE_LABELS[user.role] || 'Other';
  return `
    <form id="ticket-form" novalidate class="${compact ? '' : 'form-grid'}">
      <div data-error-slot hidden></div>
      <div class="field">
        <label for="t-fullName">Full name *</label>
        <input class="input" id="t-fullName" name="fullName" required maxlength="100" value="${esc(user.name || '')}">
      </div>
      <div class="field">
        <label for="t-identifier">Staff or student ID</label>
        <input class="input mono" id="t-identifier" name="identifier" maxlength="20" value="${esc(user.staffId || user.studentId || '')}" placeholder="e.g. TSS-LIB-003 or TSS2024001">
      </div>
      <div class="field">
        <label for="t-email">Email address *</label>
        <input class="input" id="t-email" name="email" type="email" required maxlength="120" value="${esc(user.email || '')}">
      </div>
      <div class="field">
        <label for="t-phone">Contact number (optional)</label>
        <input class="input" id="t-phone" name="phone" type="tel" maxlength="30" placeholder="+233 …">
      </div>
      <div class="field">
        <label for="t-role">Your role *</label>
        <select class="select" id="t-role" name="role" required>
          ${ROLE_OPTIONS.map((r) => `<option value="${esc(r)}" ${r === role ? 'selected' : ''}>${esc(r)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="t-category">Problem category *</label>
        <select class="select" id="t-category" name="category" required>
          ${TICKET_CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
        </select>
      </div>
      <div class="field span-2">
        <label for="t-title">Problem title *</label>
        <input class="input" id="t-title" name="title" required minlength="5" maxlength="120" placeholder="A short summary, e.g. Scanner will not read shelf labels">
      </div>
      <div class="field span-2">
        <label for="t-description">What happened? *</label>
        <textarea class="textarea" id="t-description" name="description" rows="5" required minlength="20" maxlength="2000" placeholder="Describe the steps you took, what you expected and what happened instead. Mention the page or book involved."></textarea>
        <span class="hint">At least 20 characters. The more detail, the faster the fix.</span>
      </div>
      <div class="field span-2">
        <label for="t-file">Screenshot or attachment (optional, max 5 MB)</label>
        <input class="input" id="t-file" name="file" type="file" accept="image/*,application/pdf,text/plain">
      </div>
      <div class="field span-2">
        <button type="submit" class="btn btn-primary">${icon('paperclip')} Submit ticket</button>
      </div>
    </form>`;
}

function formError(form, message) {
  const slot = form.querySelector('[data-error-slot]');
  if (!slot) return;
  slot.hidden = !message;
  slot.innerHTML = message ? `<div class="alert alert-error">${icon('alert')}<div>${esc(message)}</div></div>` : '';
}

/** Wire the form; resolves with the created ticket. */
export function wireTicketForm(scope, user, { onCreated } = {}) {
  const form = scope.querySelector('#ticket-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError(form, '');
    const values = Object.fromEntries(new FormData(form).entries());
    const fileInput = form.querySelector('#t-file');
    const button = form.querySelector('button[type=submit]');
    if (!values.fullName || !values.email) {
      formError(form, 'Your name and email address are required so the team can reply.');
      return;
    }
    setButtonLoading(button, true, 'Submitting…');
    try {
      const ticket = await createTicket({
        fullName: values.fullName,
        identifier: values.identifier,
        email: values.email,
        phone: values.phone,
        role: values.role,
        category: values.category,
        title: values.title,
        description: values.description,
        file: fileInput && fileInput.files ? fileInput.files[0] : null
      }, user);
      form.reset();
      toast(`Ticket ${ticket.ticketNumber || ''} created. The support team has been notified.`, 'success');
      if (onCreated) onCreated(ticket);
    } catch (err) {
      formError(form, err.message);
    }
    setButtonLoading(button, false);
  });
}

/** Printable receipt for a ticket. */
export function printTicket(ticket) {
  printWithHeader('Support ticket', `
    <div class="print-ticket">
      <dl class="detail-list">
        <dt>Ticket number</dt><dd class="mono">${esc(ticket.ticketNumber)}</dd>
        <dt>Reported by</dt><dd>${esc(ticket.reporterName)} (${esc(ticket.reporterRole)})</dd>
        <dt>Contact</dt><dd>${esc(ticket.email || '—')} ${ticket.phone ? `· ${esc(ticket.phone)}` : ''}</dd>
        <dt>Category</dt><dd>${esc(ticket.category)}</dd>
        <dt>Submitted</dt><dd>${esc(formatDateTime(ticket.createdAt))}</dd>
        <dt>Status</dt><dd>${esc(statusMeta(ticket.status).label)}</dd>
        <dt>Handled by</dt><dd>${esc(ticket.assignedToName || 'Unassigned')}</dd>
      </dl>
      <h3 style="font-size:.95rem;margin:1rem 0 .4rem">${esc(ticket.title)}</h3>
      <p style="white-space:pre-wrap;font-size:.9rem">${esc(ticket.description)}</p>
      ${ticket.responses?.length ? `<h3 style="font-size:.9rem;margin:1rem 0 .3rem">Responses</h3>
        ${ticket.responses.map((r) => `<p style="font-size:.85rem;margin:.35rem 0"><strong>${esc(r.authorName)}</strong> · ${esc(formatDateTime(r.createdAt))}<br>${esc(r.message)}</p>`).join('')}` : ''}
      <p style="margin-top:1.25rem;font-size:.8rem;color:#555">Keep this receipt. Quote ticket ${esc(ticket.ticketNumber)} when following up with the library office.</p>
    </div>
  `);
}

/**
 * Full ticket dialog: details, responses, reply box and — for the support team —
 * status controls, assignment and the printable receipt.
 */
export async function openTicketDetail(ticketId, user, { onChanged } = {}) {
  const { getTicket } = await import('../services/support.js');
  let ticket;
  try {
    ticket = await getTicket(ticketId, user);
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  if (!ticket) {
    toast('That ticket could not be found.', 'error');
    return;
  }
  if (!canViewTicket(ticket, user)) {
    toast('You do not have access to this ticket.', 'error');
    return;
  }

  const manage = canManageSupport(user);
  const modal = openModal({
    title: `Ticket ${ticket.ticketNumber}`,
    subtitle: ticket.title,
    size: 'lg',
    body: ticketDetailHtml(ticket, user, manage),
    footer: `
      <button type="button" class="btn btn-secondary" data-close>Close</button>
      <button type="button" class="btn btn-secondary" id="print-ticket">${icon('printer')} Print receipt</button>
      ${manage ? `<button type="button" class="btn btn-primary" id="save-ticket">Update ticket</button>` : ''}
    `
  });

  modal.root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', modal.close));
  modal.root.querySelector('#print-ticket').addEventListener('click', () => printTicket(ticket));
  if (manage) populateAssignees(modal.root);

  modal.root.querySelector('#reply-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = modal.root.querySelector('#reply-message');
    const button = e.currentTarget.querySelector('button[type=submit]');
    if (!input.value.trim()) return;
    setButtonLoading(button, true, 'Sending…');
    try {
      ticket = await addTicketResponse(ticket.id, input.value, user);
      input.value = '';
      refreshBody();
      toast('Reply sent.', 'success');
      if (onChanged) onChanged();
    } catch (err) {
      toast(err.message, 'error');
    }
    setButtonLoading(button, false);
  });

  modal.root.querySelector('#save-ticket')?.addEventListener('click', async () => {
    const status = modal.root.querySelector('#t-status')?.value;
    const note = modal.root.querySelector('#t-note')?.value || '';
    const assignee = modal.root.querySelector('#t-assign')?.value || '';
    const button = modal.root.querySelector('#save-ticket');
    setButtonLoading(button, true, 'Saving…');
    try {
      let updated = ticket;
      if (status && status !== ticket.status) updated = await updateTicketStatus(ticket.id, status, user, note);
      else if (note.trim()) updated = await addTicketResponse(ticket.id, note, user);
      if (assignee && assignee !== ticket.assignedToUid) updated = await assignTicket(ticket.id, assignee, user);
      ticket = updated;
      refreshBody();
      toast('Ticket updated. The reporter has been notified.', 'success');
      if (onChanged) onChanged();
    } catch (err) {
      toast(err.message, 'error');
    }
    setButtonLoading(button, false);
  });

  function refreshBody() {
    modal.body.innerHTML = ticketDetailHtml(ticket, user, manage);
    if (manage) populateAssignees(modal.body);
    const reply = modal.body.querySelector('#reply-form');
    if (reply) {
      reply.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = modal.body.querySelector('#reply-message');
        try {
          ticket = await addTicketResponse(ticket.id, input.value, user);
          refreshBody();
          toast('Reply sent.', 'success');
          if (onChanged) onChanged();
        } catch (err) { toast(err.message, 'error'); }
      });
    }
    if (manage) {
      const status = modal.body.querySelector('#t-status');
      if (status) status.addEventListener('change', () => {});
    }
  }
}

function ticketDetailHtml(ticket, user, manage) {
  const meta = statusMeta(ticket.status);
  return `
    <div class="row-between mb-2" style="flex-wrap:wrap;gap:.5rem">
      <div>${badge(meta.label, meta.tone)} <span class="small muted">${esc(ticket.category)}</span></div>
      <div class="small muted">${esc(formatDateTime(ticket.createdAt))} · ${esc(relativeTime(ticket.createdAt))}</div>
    </div>
    <dl class="detail-list">
      <dt>Reported by</dt><dd>${esc(ticket.reporterName)} · ${esc(ticket.reporterRole)}${ticket.reporterIdentifier ? ` · ${esc(ticket.reporterIdentifier)}` : ''}</dd>
      <dt>Contact</dt><dd>${esc(ticket.email || '—')}${ticket.phone ? ` · ${esc(ticket.phone)}` : ''}</dd>
      <dt>Assigned to</dt><dd>${esc(ticket.assignedToName || 'Not assigned yet')}</dd>
      <dt>Status</dt><dd>${esc(meta.label)}</dd>
    </dl>
    <h3 class="fieldset-title">${esc(ticket.title)}</h3>
    <p class="small" style="white-space:pre-wrap">${esc(ticket.description)}</p>
    ${ticket.attachmentUrl ? `<p class="small"><a href="${esc(ticket.attachmentUrl)}" target="_blank" rel="noopener">${icon('paperclip')} ${esc(ticket.attachmentName || 'Attachment')}</a></p>` : ''}

    <div class="divider"></div>
    <h3 style="font-size:.9rem;margin-bottom:.6rem">Conversation</h3>
    ${(ticket.responses || []).length ? `<div class="stack" style="gap:.5rem">
      ${ticket.responses.map((r) => `
        <div class="card card-flat" style="padding:.7rem .85rem">
          <div class="row-between"><span class="strong small">${esc(r.authorName)}</span><span class="xs muted">${esc(relativeTime(r.createdAt))}</span></div>
          <div class="small" style="white-space:pre-wrap;margin-top:.25rem">${esc(r.message)}</div>
        </div>`).join('')}
    </div>` : '<p class="small muted">No replies yet.</p>'}

    <form id="reply-form" class="mt-2">
      <div class="field">
        <label for="reply-message">Add a reply</label>
        <textarea class="textarea" id="reply-message" rows="2" placeholder="Add information or answer the support team."></textarea>
      </div>
      <button type="submit" class="btn btn-secondary btn-sm">Send reply</button>
    </form>

    ${manage ? `
      <div class="divider"></div>
      <h3 style="font-size:.9rem;margin-bottom:.6rem">Support team controls</h3>
      <div class="form-grid">
        <div class="field">
          <label for="t-status">Status</label>
          <select class="select" id="t-status">
            ${TICKET_STATUSES.map((s) => `<option value="${s.key}" ${s.key === ticket.status ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="t-assign">Assign to</label>
          <select class="select" id="t-assign" data-current="${esc(ticket.assignedToUid || '')}">
            <option value="">Unassigned</option>
          </select>
        </div>
        <div class="field span-2">
          <label for="t-note">Note to the reporter (added as a reply when the status changes)</label>
          <textarea class="textarea" id="t-note" rows="2" placeholder="e.g. The labels have been reprinted; please test the scanner again."></textarea>
        </div>
      </div>
    ` : ''}
  `;
}

/** Load the staff list into the assign dropdown once the modal is open. */
export async function populateAssignees(root) {
  const select = root.querySelector('#t-assign');
  if (!select) return;
  try {
    const staff = await repo.list('staff', {});
    const current = select.dataset.current;
    select.innerHTML = `<option value="">Unassigned</option>${staff.map((s) => `<option value="${esc(s.id)}" ${s.id === current ? 'selected' : ''}>${esc(s.fullName)}</option>`).join('')}`;
  } catch { /* ignore */ }
}

/** Compact ticket table used by both portals. */
export function ticketsTable(rows, user, { onOpen, showReporter = false }) {
  return `<div class="table-wrap">
    <table class="table">
      <thead><tr><th>Ticket</th>${showReporter ? '<th>Reported by</th>' : ''}<th>Category</th><th>Submitted</th><th>Status</th><th class="actions"></th></tr></thead>
      <tbody>
        ${rows.map((ticket) => `
          <tr>
            <td>
              <span class="row-title">${esc(truncate(ticket.title, 46))}</span>
              <span class="row-sub mono">${esc(ticket.ticketNumber)}</span>
            </td>
            ${showReporter ? `<td><span class="row-title">${esc(ticket.reporterName)}</span><span class="row-sub">${esc(ticket.reporterRole)}${ticket.assignedToName ? ` · ${esc(ticket.assignedToName)}` : ''}</span></td>` : ''}
            <td class="small">${esc(ticket.category)}</td>
            <td class="small nowrap">${esc(relativeTime(ticket.createdAt))}</td>
            <td>${ticketStatusBadge(ticket.status)}</td>
            <td class="actions"><button type="button" class="btn btn-secondary btn-sm" data-ticket="${esc(ticket.id)}">Open</button></td>
          </tr>`).join('')}
      </tbody>
    </table>
  </div>`;
}

export { TICKET_STATUSES, canManageSupport, ticketSummaryText };
