/**
 * Approval Centre — the administrator review queue and each staff member's own
 * submission history.
 *
 * Staff never write official records directly: they submit a change request and
 * wait for a decision. Routine circulation is handled elsewhere and is exempt.
 */
import { icon } from '../../core/icons.js';
import { badge, emptyState, openModal, confirmDialog, toast, paginate, paginationHtml, loadingBlock } from '../../core/ui.js';
import { escapeHtml as esc, debounce, formatDateTime, relativeTime, truncate } from '../../core/util.js';
import { can, isAdministrator, ROLE_LABELS } from '../../core/permissions.js';
import { pageHref } from '../../portal/links.js';
import {
  listRequests, requestMeta, statusMeta, approveRequest, rejectRequest,
  requestMoreInformation, cancelRequest, diffRows, canReview, requestCounts
} from '../../services/approvals.js';

export const title = 'Approval Centre';
export const permission = 'approvals.submit';

const TABS = [
  { id: 'open', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: '', label: 'All requests' }
];

export async function render(container, ctx) {
  const user = ctx.user;
  const reviewer = canReview(user);
  const state = {
    tab: ctx.query.get('tab') || 'open',
    q: '',
    type: '',
    mine: !reviewer,
    page: 1,
    perPage: 12
  };

  const counts = reviewer
    ? await requestCounts()
    : countRequests(await listRequests({ requesterUid: user.uid }));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${reviewer ? 'Approval centre' : 'My change requests'}</h1>
        <p>${reviewer
          ? 'Review every proposed change before it becomes part of the official library records. Decisions are recorded in the audit trail.'
          : 'Track the changes you have submitted. An administrator must approve them before they take effect.'}</p>
      </div>
      <div class="actions">
        ${can(user, 'books.manage') ? `<a class="btn btn-secondary" href="${pageHref('books.new')}">${icon('bookPlus')} Propose a book</a>` : ''}
        ${isAdministrator(user) ? `<a class="btn btn-secondary" href="${pageHref('staff')}">${icon('shield')} Staff oversight</a>` : ''}
      </div>
    </div>

    <div class="stat-grid mb-3">
      <div class="stat is-amber"><span class="stat-icon">${icon('clock')}</span><div class="stat-meta"><div class="stat-label">Pending</div><div class="stat-value" id="c-pending">${counts.pending}</div><div class="stat-sub">waiting for a decision</div></div></div>
      <div class="stat is-blue"><span class="stat-icon">${icon('info')}</span><div class="stat-meta"><div class="stat-label">More information</div><div class="stat-value" id="c-info">${counts.info}</div><div class="stat-sub">returned to the requester</div></div></div>
      <div class="stat is-green"><span class="stat-icon">${icon('checkCircle')}</span><div class="stat-meta"><div class="stat-label">Approved</div><div class="stat-value" id="c-approved">${counts.approved}</div><div class="stat-sub">applied to the records</div></div></div>
      <div class="stat is-red"><span class="stat-icon">${icon('xCircle')}</span><div class="stat-meta"><div class="stat-label">Rejected</div><div class="stat-value" id="c-rejected">${counts.rejected}</div><div class="stat-sub">records unchanged</div></div></div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="tabs" style="border:0;margin:-.4rem 0" id="approval-tabs">
          ${TABS.map((tab) => `<button type="button" class="tab ${tab.id === state.tab ? 'is-active' : ''}" data-tab="${tab.id}">${tab.label}<span class="count" data-count="${tab.id}"></span></button>`).join('')}
        </div>
        <div class="row" style="gap:.4rem">
          ${reviewer ? `<label class="checkbox small"><input type="checkbox" id="only-mine" ${state.mine ? 'checked' : ''}> <span>Only mine</span></label>` : ''}
          <button type="button" class="btn-icon" id="refresh-requests" title="Refresh" aria-label="Refresh">${icon('refresh')}</button>
        </div>
      </div>
      <div class="card-body">
        <div class="toolbar mb-2">
          <div class="search-input grow">
            ${icon('search')}
            <input class="input" id="approval-search" type="search" placeholder="Search by title, staff member or reason…" aria-label="Search change requests">
          </div>
          <div class="filters">
            <select class="select" id="approval-type" aria-label="Filter by request type">
              <option value="">All request types</option>
              <option value="book.create">New book</option>
              <option value="book.update">Book edit</option>
              <option value="book.copies">Copy counts</option>
              <option value="book.classify">Classification</option>
              <option value="book.archive">Archive book</option>
              <option value="shelf.update">Shelf change</option>
              <option value="digital.create">Digital resource</option>
              <option value="digital.update">Digital resource edit</option>
              <option value="settings.update">Settings</option>
            </select>
          </div>
        </div>
        <div id="approval-results">${loadingBlock('Loading requests…')}</div>
      </div>
    </div>
  `;

  const results = container.querySelector('#approval-results');

  async function reload() {
    results.innerHTML = loadingBlock('Loading requests…');
    try {
      let rows = await listRequests({ status: state.tab, type: state.type, q: state.q });
      if (state.mine) rows = rows.filter((r) => r.requestedByUid === user.uid);
      const pageData = paginate(rows, state.page, state.perPage);
      document.querySelectorAll('[data-count]').forEach((el) => {
        el.textContent = '';
      });
      if (!rows.length) {
        results.innerHTML = emptyState({
          iconName: 'checkCircle',
          title: state.tab === 'open' ? 'Nothing waiting for approval' : 'No requests in this view',
          message: state.tab === 'open'
            ? (reviewer ? 'Staff change requests will appear here as soon as they are submitted.' : 'Submit a change from the catalogue and track its decision here.')
            : 'Try another tab or clear the filters.'
        });
        return;
      }
      results.innerHTML = `
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Request</th><th>Staff member</th><th>Submitted</th><th>Status</th><th class="actions">Actions</th></tr>
            </thead>
            <tbody>
              ${pageData.items.map((request) => {
                const meta = requestMeta(request.type);
                const status = statusMeta(request.status);
                return `<tr>
                  <td>
                    <span class="row-title">${esc(truncate(request.targetLabel, 46))}</span>
                    <span class="row-sub">${esc(meta.label)}${request.summary && request.summary.includes('—') ? ` · ${esc(truncate(request.summary.split('—')[1].trim(), 48))}` : ''}</span>
                  </td>
                  <td>
                    <span class="row-title">${esc(request.requestedByName)}</span>
                    <span class="row-sub">${esc(ROLE_LABELS[request.requestedByRole] || request.requestedByRole)}</span>
                  </td>
                  <td class="small"><span class="nowrap">${esc(formatDateTime(request.createdAt))}</span><br><span class="row-sub">${esc(relativeTime(request.createdAt))}</span></td>
                  <td>${badge(status.label, status.tone)}</td>
                  <td class="actions">
                    <div class="row" style="justify-content:flex-end;gap:.3rem">
                      <button type="button" class="btn ${request.status === 'pending' || request.status === 'info_requested' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-open="${esc(request.id)}">
                        ${request.status === 'pending' || request.status === 'info_requested' ? (reviewer ? 'Review' : 'View') : 'Details'}
                      </button>
                      ${['pending', 'info_requested'].includes(request.status) && (request.requestedByUid === user.uid || reviewer)
                        ? `<button type="button" class="btn btn-ghost btn-sm" data-withdraw="${esc(request.id)}">Withdraw</button>` : ''}
                    </div>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${paginationHtml(pageData)}`;

      results.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
        state.page = Number(btn.dataset.page);
        reload();
      }));
      results.querySelectorAll('[data-open]').forEach((btn) => btn.addEventListener('click', () => openRequest(btn.dataset.open)));
      results.querySelectorAll('[data-withdraw]').forEach((btn) => btn.addEventListener('click', () => withdraw(btn.dataset.withdraw)));
    } catch (err) {
      results.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>${esc(err.message)}</div></div>`;
    }
  }

  function withdraw(id) {
    confirmDialog({
      title: 'Withdraw this request?',
      message: 'The request will be closed and the official records stay as they are.',
      confirmLabel: 'Withdraw request',
      danger: true
    }).then(async (ok) => {
      if (!ok) return;
      try {
        await cancelRequest(id, user);
        toast('Request withdrawn.', 'success');
        refreshCounts();
        reload();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  async function refreshCounts() {
    const fresh = await requestCounts();
    const set = (id, value) => { const el = container.querySelector(`#c-${id}`); if (el) el.textContent = value; };
    set('pending', fresh.pending);
    set('info', fresh.info);
    set('approved', fresh.approved);
    set('rejected', fresh.rejected);
  }

  async function openRequest(id) {
    const rows = await listRequests({});
    const request = rows.find((r) => r.id === id);
    if (!request) { toast('That request is no longer available.', 'error'); return; }
    const status = statusMeta(request.status);
    const meta = requestMeta(request.type);
    const undecided = ['pending', 'info_requested'].includes(request.status);
    const isOwn = request.requestedByUid === user.uid;
    const canDecide = reviewer && undecided && !isOwn;
    const rows2 = diffRows(flattenForDiff(request.before), flattenForDiff(proposedForDiff(request)));

    const modal = openModal({
      title: meta.label,
      subtitle: request.targetLabel,
      size: 'lg',
      body: `
        <div class="row-between mb-2" style="flex-wrap:wrap;gap:.5rem">
          <div>${badge(status.label, status.tone)} <span class="small muted">${esc(request.id)}</span></div>
          <div class="small muted">${esc(formatDateTime(request.createdAt))} · ${esc(relativeTime(request.createdAt))}</div>
        </div>

        <dl class="detail-list">
          <dt>Requested by</dt><dd>${esc(request.requestedByName)} · ${esc(ROLE_LABELS[request.requestedByRole] || request.requestedByRole)}</dd>
          <dt>Change</dt><dd>${esc(meta.label)}</dd>
          <dt>Reason</dt><dd>${esc(request.reason || '—')}</dd>
          ${request.reviewedByName ? `<dt>Reviewed by</dt><dd>${esc(request.reviewedByName)} · ${esc(formatDateTime(request.reviewedAt))}</dd>` : ''}
          ${request.reviewComments ? `<dt>Review comments</dt><dd>${esc(request.reviewComments)}</dd>` : ''}
          ${request.infoMessage ? `<dt>Information requested</dt><dd>${esc(request.infoMessage)}</dd>` : ''}
        </dl>

        <h3 class="fieldset-title">Existing information → proposed information</h3>
        ${rows2.length ? `<div class="table-wrap">
          <table class="table table-compact">
            <thead><tr><th>Field</th><th>Current</th><th>Proposed</th></tr></thead>
            <tbody>${rows2.map((row) => `
              <tr>
                <td class="mono small">${esc(row.field)}</td>
                <td class="small">${esc(row.from)}</td>
                <td class="small strong">${esc(row.to)}</td>
              </tr>`).join('')}</tbody>
          </table>
        </div>` : `<div class="alert alert-info">${icon('info')}<div>${esc(describeProposal(request))}</div></div>`}

        ${canDecide ? `
          <div class="divider"></div>
          <div class="field">
            <label for="review-comment">Comment to the staff member${request.status === 'pending' ? ' (required for rejection)' : ''}</label>
            <textarea class="textarea" id="review-comment" rows="3" placeholder="Explain the decision or note anything the staff member should know."></textarea>
          </div>
          ${request.status === 'info_requested' ? '<div data-reupload class="field"><label for="revised-proposal">Revise the proposal (optional, JSON is not needed — describe it)</label><textarea class="textarea" id="revised-proposal" rows="2" placeholder="Optional note about what you changed."></textarea></div>' : ''}
        ` : ''}
        ${!reviewer && undecided ? `<div class="alert alert-info mt-2">${icon('clock')}<div>This request is waiting for an administrator. You will be notified as soon as it is decided.</div></div>` : ''}
        ${isOwn && undecided ? `<div class="alert alert-warn mt-2">${icon('info')}<div>You cannot review your own request — another administrator must decide it.</div></div>` : ''}
      `,
      footer: `
        <button type="button" class="btn btn-secondary" data-close>Close</button>
        ${canDecide ? `
          <button type="button" class="btn btn-secondary" id="ask-info">Ask for information</button>
          <button type="button" class="btn btn-danger-soft" id="reject-request">Reject</button>
          <button type="button" class="btn btn-primary" id="approve-request">Approve &amp; apply</button>` : ''}
      `
    });

    modal.root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', modal.close));

    const comment = () => {
      const input = modal.root.querySelector('#review-comment');
      return input ? input.value.trim() : '';
    };
    const finish = (message) => {
      modal.close();
      toast(message, 'success');
      refreshCounts();
      reload();
    };

    modal.root.querySelector('#approve-request')?.addEventListener('click', (e) => {
      const button = e.currentTarget;
      button.disabled = true;
      approveRequest(id, user, comment())
        .then(() => finish('Change approved and applied to the library records.'))
        .catch((err) => { toast(err.message, 'error'); button.disabled = false; });
    });

    modal.root.querySelector('#reject-request')?.addEventListener('click', async (e) => {
      const text = comment();
      if (!text) {
        toast('Give a reason for the rejection in the comment box.', 'warn');
        return;
      }
      e.currentTarget.disabled = true;
      try {
        await rejectRequest(id, user, text, text);
        finish('Request rejected. The library records are unchanged.');
      } catch (err) {
        toast(err.message, 'error');
        e.currentTarget.disabled = false;
      }
    });

    modal.root.querySelector('#ask-info')?.addEventListener('click', async (e) => {
      const text = comment();
      if (!text) {
        toast('Explain what information you need in the comment box.', 'warn');
        return;
      }
      e.currentTarget.disabled = true;
      try {
        await requestMoreInformation(id, user, text);
        finish('The staff member has been asked for more information.');
      } catch (err) {
        toast(err.message, 'error');
        e.currentTarget.disabled = false;
      }
    });
  }

  container.querySelector('#approval-tabs').addEventListener('click', (e) => {
    const button = e.target.closest('[data-tab]');
    if (!button) return;
    state.tab = button.dataset.tab;
    state.page = 1;
    container.querySelectorAll('#approval-tabs .tab').forEach((tab) => tab.classList.toggle('is-active', tab === button));
    reload();
  });

  container.querySelector('#approval-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value;
    state.page = 1;
    reload();
  }, 220));

  container.querySelector('#approval-type').addEventListener('change', (e) => {
    state.type = e.target.value;
    state.page = 1;
    reload();
  });

  container.querySelector('#only-mine')?.addEventListener('change', (e) => {
    state.mine = e.target.checked;
    state.page = 1;
    reload();
  });

  container.querySelector('#refresh-requests').addEventListener('click', () => { refreshCounts(); reload(); });

  await reload();

  const deepLink = ctx.query.get('request');
  if (deepLink) openRequest(deepLink);
}

/* ------------------------------------------------------------- helpers */
function countRequests(rows) {
  const count = (statuses) => rows.filter((row) => statuses.includes(row.status)).length;
  return {
    pending: count(['pending']),
    info: count(['info_requested']),
    approved: count(['approved']),
    rejected: count(['rejected']),
    open: count(['pending', 'info_requested'])
  };
}

function flattenForDiff(value) {
  return value || {};
}

function proposedForDiff(request) {
  const proposed = request.proposed || {};
  if (request.type === 'book.update' || request.type === 'book.classify' || request.type === 'shelf.update' || request.type === 'settings.update' || request.type === 'digital.update') {
    return proposed.patch || proposed;
  }
  if (request.type === 'book.create') return proposed.book || proposed;
  if (request.type === 'book.copies') return { copiesToAdd: proposed.count, condition: proposed.condition };
  if (request.type === 'digital.create') return proposed.resource || proposed;
  return proposed;
}

function describeProposal(request) {
  const proposed = proposedForDiff(request);
  const entries = Object.entries(proposed).filter(([, value]) => value !== undefined && value !== null && value !== '');
  if (!entries.length) return 'The proposal carries no field changes.';
  return entries.map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`).join(' · ');
}

