/**
 * Request administrator access.
 *
 * Any signed-in member of staff can ask to be promoted. The request is a
 * pending record: it grants nothing by itself. A different administrator must
 * approve it, and approval is audited. Administrators see a short summary here
 * instead of the form.
 */
import { icon } from '../../core/icons.js';
import { repo } from '../../core/db.js';
import { badge, emptyState, toast, setButtonLoading } from '../../core/ui.js';
import { escapeHtml as esc, formatDateTime } from '../../core/util.js';
import { isAdministrator } from '../../core/permissions.js';
import { requestAdministratorAccess, listMyAdministratorRequests } from '../../services/admin.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Request Administrator Access';
export const permission = 'dashboard.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const admin = isAdministrator(user);
  const staff = await repo.get('staff', user.uid).catch(() => null);
  const requests = await listMyAdministratorRequests(user.uid);
  const pending = requests.find((row) => row.status === 'pending');

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Request administrator access</h1>
        <p>Ask the school's administrators to grant your account administrator rights.</p>
      </div>
      <div class="actions">
        <a class="btn btn-secondary" href="${pageHref('profile')}">${icon('user')} My profile</a>
      </div>
    </div>

    ${admin ? `
      <div class="card">
        <div class="card-body">
          <div class="alert alert-success" style="margin:0">${icon('checkCircle')}<div><strong>You are already an administrator.</strong> Use the <a href="/admin/dashboard.html">Administrator Portal</a> to approve or reject other people's requests.</div></div>
        </div>
      </div>` : `
      <div class="grid grid-2">
        <div class="card">
          <div class="card-header"><h2>Your request</h2>${pending ? badge('Pending approval', 'amber') : ''}</div>
          <div class="card-body">
            ${pending ? `
              <p class="small">Your request is waiting for an administrator to review it. You will receive a notification with the decision.</p>
              <dl class="detail-list compact">
                <dt>Submitted</dt><dd>${esc(formatDateTime(pending.createdAt))}</dd>
                <dt>Reason</dt><dd>${esc(pending.reason)}</dd>
                <dt>Status</dt><dd>${badge('Pending', 'amber')}</dd>
              </dl>` : `
              <form id="admin-request-form" novalidate>
                <div class="field">
                  <label for="req-name">Full name</label>
                  <input class="input" id="req-name" value="${esc(staff?.fullName || user.fullName || user.name || '')}" disabled>
                </div>
                <div class="field">
                  <label for="req-email">Email address</label>
                  <input class="input" id="req-email" type="email" value="${esc(staff?.email || user.email || '')}" disabled>
                  <span class="hint">This is the account that receives administrator rights.</span>
                </div>
                <div class="field">
                  <label for="req-phone">Phone number (optional)</label>
                  <input class="input" id="req-phone" name="phone" type="tel" value="${esc(staff?.phone || '')}" autocomplete="tel" placeholder="+233 …">
                </div>
                <div class="field">
                  <label for="req-reason">Reason for requesting administrator access *</label>
                  <textarea class="textarea" id="req-reason" name="reason" rows="4" required placeholder="e.g. I manage the library on Saturdays and need to approve staff changes."></textarea>
                  <span class="hint">At least 8 characters. The reason is shown to the approving administrator.</span>
                </div>
                <div data-error-slot hidden></div>
                <button type="submit" class="btn btn-primary" id="req-submit">${icon('shield')} Submit request</button>
              </form>`}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>How this works</h2></div>
          <div class="card-body">
            <ol class="rule-list">
              <li>Your request is stored as <strong>pending</strong>; your role does not change.</li>
              <li>An existing administrator reviews the request in the Administrator Portal.</li>
              <li>A different administrator must approve it — nobody can approve their own request.</li>
              <li>If approved, you receive administrator rights and a notification. Every decision is recorded in the activity log.</li>
            </ol>
            <div class="alert alert-info mt-2" style="margin-bottom:0">${icon('info')}<div>Registration never grants administrator rights. Only this approval process can.</div></div>
          </div>
        </div>
      </div>`}

    <div class="card mt-3">
      <div class="card-header"><h2>My administrator requests</h2><span class="small muted">${requests.length} record${requests.length === 1 ? '' : 's'}</span></div>
      <div class="card-body tight">
        ${requests.length ? `<div class="table-wrap"><table class="table">
          <thead><tr><th>Submitted</th><th>Reason</th><th>Status</th><th>Decision</th></tr></thead>
          <tbody>${requests.map((row) => {
            const tone = { pending: 'amber', approved: 'green', rejected: 'red', cancelled: 'default' }[row.status] || 'default';
            return `<tr>
              <td class="small nowrap">${esc(formatDateTime(row.createdAt))}</td>
              <td class="small">${esc(row.reason)}</td>
              <td>${badge(row.status, tone)}</td>
              <td class="small">${row.reviewedByName ? `${esc(row.reviewedByName)}<span class="row-sub">${esc(formatDateTime(row.reviewedAt))}${row.reviewComments ? ` · ${esc(row.reviewComments)}` : ''}</span>` : '<span class="muted">Awaiting review</span>'}</td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>` : emptyState({ iconName: 'shield', title: 'No requests yet', message: 'Requests you submit appear here with the administrator’s decision.' })}
      </div>
    </div>`;

  const form = container.querySelector('#admin-request-form');
  if (!form) return;

  const showError = (message) => {
    const slot = form.querySelector('[data-error-slot]');
    slot.hidden = !message;
    slot.innerHTML = message ? `<div class="alert alert-error">${icon('alert')}<div>${esc(message)}</div></div>` : '';
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const phone = form.elements.phone.value.trim();
    const reason = form.elements.reason.value.trim();
    if (reason.length < 8) return showError('Explain why you need administrator access (at least 8 characters).');
    const button = container.querySelector('#req-submit');
    setButtonLoading(button, true, 'Submitting…');
    try {
      await requestAdministratorAccess({ phone, reason }, user);
      toast('Request submitted. An administrator will review it.', 'success');
      ctx.refresh();
    } catch (err) {
      showError(err.message || 'The request could not be submitted.');
      setButtonLoading(button, false);
    }
  });
}
