/**
 * Staff management — accounts, individual permissions, suspension, administrator
 * appointments and the audit trail.
 *
 * Only an administrator reaches this page (`staff.manage`). Privileged writes
 * are performed by Cloud Functions in Firebase mode; the browser only proposes
 * them.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import {
  badge, emptyState, openModal, confirmDialog, toast, setButtonLoading, paginate, paginationHtml,
  avatar
} from '../../core/ui.js';
import { escapeHtml as esc, debounce, formatDate, formatDateTime, relativeTime, truncate } from '../../core/util.js';
import {
  can, PERMISSION_CATALOG, PERMISSIONS, ROLE_LABELS, ROLE_DESCRIPTIONS, STAFF_ROLES
} from '../../core/permissions.js';
import {
  createStaffAccount, updateStaffAccount, setStaffActive, deleteStaffAccount, suggestTempPassword, validatePassword
} from '../../services/accounts.js';
import {
  updateStaffPermissions, suspendStaff, restoreStaffAccess, demoteAdministrator,
  issuePasswordReset, listAppointments, appointmentCounts, reviewAppointment,
  requestAppointment, listAdministrators, activeAdministratorCount
} from '../../services/admin.js';
import { listActivity, describeActivity } from '../../services/activity.js';
import { downloadCsv } from '../../core/util.js';

export const title = 'Staff Management';
export const permission = 'staff.manage';

export async function render(container, ctx) {
  const user = ctx.user;
  const [staff, appointments, admins, logs] = await Promise.all([
    repo.list('staff', {}),
    listAppointments({}),
    listAdministrators(),
    listActivity({ limit: 80 })
  ]);
  const appointmentStats = await appointmentCounts();
  const state = { tab: ctx.query.get('tab') || 'accounts', q: '', page: 1, logQ: '' };

  const suspended = staff.filter((s) => s.suspended === true);
  const activeCount = staff.filter((s) => s.active !== false && s.suspended !== true).length;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Staff management</h1>
        <p>Accounts, roles, individual permissions and administrator appointments. Every change is audited.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-primary" id="add-staff">${icon('plus')} Register staff</button>
      </div>
    </div>

    <div class="stat-grid mb-3">
      <div class="stat"><span class="stat-icon">${icon('users')}</span><div class="stat-meta"><div class="stat-label">Staff accounts</div><div class="stat-value">${staff.length}</div><div class="stat-sub">${activeCount} active</div></div></div>
      <div class="stat is-navy"><span class="stat-icon">${icon('shield')}</span><div class="stat-meta"><div class="stat-label">Administrators</div><div class="stat-value">${admins.length}</div><div class="stat-sub">${await activeAdministratorCount()} active</div></div></div>
      <div class="stat is-amber"><span class="stat-icon">${icon('user')}</span><div class="stat-meta"><div class="stat-label">Pending appointments</div><div class="stat-value">${appointmentStats.pending}</div><div class="stat-sub">awaiting approval</div></div></div>
      <div class="stat is-red"><span class="stat-icon">${icon('lock')}</span><div class="stat-meta"><div class="stat-label">Suspended</div><div class="stat-value">${suspended.length}</div><div class="stat-sub">access blocked</div></div></div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="tabs" style="border:0;margin:-.4rem 0" id="staff-tabs">
          <button type="button" class="tab ${state.tab === 'accounts' ? 'is-active' : ''}" data-tab="accounts">Staff accounts</button>
          <button type="button" class="tab ${state.tab === 'appointments' ? 'is-active' : ''}" data-tab="appointments">Administrator appointments <span class="count">${appointmentStats.pending || ''}</span></button>
          <button type="button" class="tab ${state.tab === 'audit' ? 'is-active' : ''}" data-tab="audit">Activity &amp; audit</button>
        </div>
        <div class="row" style="gap:.4rem">
          <div class="search-input" style="min-width:210px">${icon('search')}
            <input class="input input-sm" id="staff-search" type="search" placeholder="Search staff…" aria-label="Search staff">
          </div>
        </div>
      </div>
      <div class="card-body" id="staff-panel"></div>
    </div>
  `;

  const panel = container.querySelector('#staff-panel');

  function renderPanel() {
    if (state.tab === 'accounts') renderAccounts();
    else if (state.tab === 'appointments') renderAppointments();
    else renderAudit();
  }

  /* ------------------------------------------------------------- accounts */
  function renderAccounts() {
    const q = state.q.trim().toLowerCase();
    const rows = staff.filter((member) => !q || [member.fullName, member.email, member.staffId, member.role]
      .join(' ').toLowerCase().includes(q));
    const pageData = paginate(rows, state.page, 10);

    if (!rows.length) {
      panel.innerHTML = emptyState({ iconName: 'users', title: 'No staff match', message: 'Try a different search.' });
      return;
    }

    panel.innerHTML = `
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Staff member</th><th>Role</th><th>Status</th><th>Permissions</th><th>Last sign-in</th><th class="actions">Actions</th></tr></thead>
          <tbody>
            ${pageData.items.map((member) => {
              const isSelf = member.id === user.uid;
              const overrides = member.permissionOverrides || {};
              const overrideCount = Object.values(overrides).filter(Boolean).length + Object.values(overrides).filter((v) => v === false).length;
              const statusBadge = member.suspended
                ? badge('Suspended', 'red')
                : member.active === false ? badge('Inactive', 'default') : badge('Active', 'green');
              return `<tr>
                <td>
                  <div class="cell-user">
                    ${avatar(member.fullName, 'sm')}
                    <div>
                      <span class="row-title">${esc(member.fullName)}${isSelf ? ' <span class="xs muted">(you)</span>' : ''}</span>
                      <span class="row-sub">${esc(member.staffId || '')} · ${esc(member.email)}</span>
                    </div>
                  </div>
                </td>
                <td>${badge(ROLE_LABELS[member.role] || member.role, member.role === 'super_admin' ? 'navy' : member.role === 'librarian' ? 'blue' : 'teal')}</td>
                <td>${statusBadge}${member.suspended && member.suspendedReason ? `<div class="row-sub" title="${esc(member.suspendedReason)}">${esc(truncate(member.suspendedReason, 28))}</div>` : ''}</td>
                <td class="small">${member.role === 'super_admin' ? 'All permissions' : `${overrideCount ? `${overrideCount} override${overrideCount === 1 ? '' : 's'}` : 'Role defaults'}`}</td>
                <td class="small">${member.lastLoginAt ? esc(relativeTime(member.lastLoginAt)) : '<span class="muted">Never</span>'}</td>
                <td class="actions">
                  <div class="row" style="justify-content:flex-end;gap:.25rem">
                    <button type="button" class="btn-icon" data-edit="${esc(member.id)}" title="Edit details" aria-label="Edit ${esc(member.fullName)}">${icon('edit')}</button>
                    ${member.role !== 'super_admin' ? `<button type="button" class="btn-icon" data-perms="${esc(member.id)}" title="Permissions" aria-label="Permissions for ${esc(member.fullName)}">${icon('key')}</button>` : ''}
                    ${member.role !== 'super_admin' ? `<button type="button" class="btn-icon" data-appoint="${esc(member.id)}" title="Nominate as administrator" aria-label="Nominate ${esc(member.fullName)} as administrator">${icon('shield')}</button>` : ''}
                    ${!isSelf ? `<button type="button" class="btn-icon" data-reset="${esc(member.id)}" title="Reset access" aria-label="Reset access for ${esc(member.fullName)}">${icon('lock')}</button>` : ''}
                    ${!isSelf ? (member.suspended
                      ? `<button type="button" class="btn-icon" data-restore="${esc(member.id)}" title="Restore access" aria-label="Restore ${esc(member.fullName)}">${icon('unlock')}</button>`
                      : `<button type="button" class="btn-icon" data-suspend="${esc(member.id)}" title="Suspend account" aria-label="Suspend ${esc(member.fullName)}">${icon('lock')}</button>`) : ''}
                    ${!isSelf && member.role === 'super_admin' ? `<button type="button" class="btn-icon" data-demote="${esc(member.id)}" title="Remove administrator access" aria-label="Demote ${esc(member.fullName)}">${icon('xCircle')}</button>` : ''}
                    ${!isSelf ? `<button type="button" class="btn-icon" data-delete="${esc(member.id)}" title="Delete account" aria-label="Delete ${esc(member.fullName)}">${icon('trash')}</button>` : ''}
                  </div>
                </td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      ${paginationHtml(pageData)}`;

    panel.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      state.page = Number(btn.dataset.page);
      renderAccounts();
    }));
    panel.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => openStaffForm(staff.find((s) => s.id === btn.dataset.edit))));
    panel.querySelectorAll('[data-perms]').forEach((btn) => btn.addEventListener('click', () => openPermissions(staff.find((s) => s.id === btn.dataset.perms))));
    panel.querySelectorAll('[data-appoint]').forEach((btn) => btn.addEventListener('click', () => nominate(staff.find((s) => s.id === btn.dataset.appoint))));
    panel.querySelectorAll('[data-reset]').forEach((btn) => btn.addEventListener('click', () => resetAccess(staff.find((s) => s.id === btn.dataset.reset))));
    panel.querySelectorAll('[data-suspend]').forEach((btn) => btn.addEventListener('click', () => suspend(staff.find((s) => s.id === btn.dataset.suspend))));
    panel.querySelectorAll('[data-restore]').forEach((btn) => btn.addEventListener('click', () => restore(staff.find((s) => s.id === btn.dataset.restore))));
    panel.querySelectorAll('[data-demote]').forEach((btn) => btn.addEventListener('click', () => demote(staff.find((s) => s.id === btn.dataset.demote))));
    panel.querySelectorAll('[data-delete]').forEach((btn) => btn.addEventListener('click', () => remove(staff.find((s) => s.id === btn.dataset.delete))));
  }

  /* --------------------------------------------------------- appointments */
  function renderAppointments() {
    const adminRows = admins.map((admin) => `
      <tr>
        <td><div class="cell-user">${avatar(admin.fullName, 'sm')}<div><span class="row-title">${esc(admin.fullName)}</span><span class="row-sub">${esc(admin.staffId || '')} · ${esc(admin.email)}</span></div></div></td>
        <td>${badge('Administrator', 'navy')}</td>
        <td class="small">${admin.promotedAt ? esc(formatDate(admin.promotedAt)) : 'Original administrator'}</td>
        <td>${admin.id === user.uid ? '<span class="small muted">Current session</span>' : badge(admin.active === false ? 'Suspended' : 'Active', admin.active === false ? 'default' : 'green')}</td>
        <td class="actions">${admin.id === user.uid ? '<span class="small muted">—</span>' : `
          <div class="row" style="justify-content:flex-end;gap:.3rem;flex-wrap:wrap">
            <button type="button" class="btn btn-ghost btn-sm" data-admin-perms="${esc(admin.id)}">Permissions</button>
            ${admin.active === false
              ? `<button type="button" class="btn btn-secondary btn-sm" data-admin-restore="${esc(admin.id)}">Restore</button>`
              : `<button type="button" class="btn btn-secondary btn-sm" data-admin-suspend="${esc(admin.id)}">Suspend</button>`}
            <button type="button" class="btn btn-danger btn-sm" data-admin-demote="${esc(admin.id)}">Revoke admin</button>
          </div>`}</td>
      </tr>`).join('');

    panel.innerHTML = `
      <div class="card card-flat mb-3">
        <div class="card-header"><h2>Administrators</h2><span class="small muted">${admins.length} account${admins.length === 1 ? '' : 's'} · administrators hold the full permission set</span></div>
        <div class="table-wrap">
          <table class="table table-compact">
            <thead><tr><th>Administrator</th><th>Role</th><th>Appointed</th><th>Status</th><th class="actions">Manage access</th></tr></thead>
            <tbody>${adminRows || '<tr><td colspan="5" class="small muted">No administrators found.</td></tr>'}</tbody>
          </table>
        </div>
      </div>

      <div class="card card-flat">
        <div class="card-header"><h2>Appointment requests</h2><span class="small muted">A different administrator must approve each appointment.</span></div>
        ${appointments.length ? `<div class="table-wrap">
          <table class="table">
            <thead><tr><th>Applicant</th><th>Submitted by</th><th>Reason</th><th>Status</th><th class="actions">Decision</th></tr></thead>
            <tbody>${appointments.map((apt) => {
              const tone = { pending: 'amber', approved: 'green', rejected: 'red' }[apt.status] || 'default';
              const ownRequest = apt.staffUid === user.uid || apt.requestedByUid === user.uid;
              const canDecide = apt.status === 'pending' && !ownRequest;
              return `<tr>
                <td><span class="row-title">${esc(apt.staffName)}</span><span class="row-sub">${esc(apt.staffEmail || '')}${apt.staffPhone ? ` · ${esc(apt.staffPhone)}` : ''}</span></td>
                <td class="small">${apt.selfRequested ? 'Self-requested' : esc(apt.requestedByName)}<br><span class="row-sub">${esc(relativeTime(apt.createdAt))}</span></td>
                <td class="small">${esc(truncate(apt.reason, 60))}</td>
                <td>${badge(apt.status, tone)}${apt.reviewedByName ? `<div class="row-sub">${esc(apt.reviewedByName)} · ${esc(formatDate(apt.reviewedAt))}</div>` : ''}</td>
                <td class="actions">
                  ${apt.status === 'pending' && ownRequest ? '<span class="small muted">Awaiting another administrator</span>' : canDecide ? `<div class="row" style="justify-content:flex-end;gap:.3rem">
                    <button type="button" class="btn btn-secondary btn-sm" data-apt-reject="${esc(apt.id)}">Reject</button>
                    <button type="button" class="btn btn-primary btn-sm" data-apt-approve="${esc(apt.id)}">Approve</button>
                  </div>` : '<span class="small muted">—</span>'}
                </td>
              </tr>`;
            }).join('')}</tbody>
          </table>
        </div>` : emptyState({ iconName: 'shield', title: 'No administrator requests', message: 'Staff can request administrator access from their own portal; you can also nominate someone from the Staff accounts tab.' })}
      </div>`;

    panel.querySelectorAll('[data-apt-approve]').forEach((btn) => btn.addEventListener('click', () => decideAppointment(btn.dataset.aptApprove, 'approve')));
    panel.querySelectorAll('[data-apt-reject]').forEach((btn) => btn.addEventListener('click', () => decideAppointment(btn.dataset.aptReject, 'reject')));
    panel.querySelectorAll('[data-admin-perms]').forEach((btn) => btn.addEventListener('click', () => showAdminPermissions(admins.find((a) => a.id === btn.dataset.adminPerms))));
    panel.querySelectorAll('[data-admin-suspend]').forEach((btn) => btn.addEventListener('click', () => suspend(admins.find((a) => a.id === btn.dataset.adminSuspend))));
    panel.querySelectorAll('[data-admin-restore]').forEach((btn) => btn.addEventListener('click', () => restore(admins.find((a) => a.id === btn.dataset.adminRestore))));
    panel.querySelectorAll('[data-admin-demote]').forEach((btn) => btn.addEventListener('click', () => demote(admins.find((a) => a.id === btn.dataset.adminDemote))));
  }


  function showAdminPermissions(member) {
    if (!member) return;
    const groups = [...new Set(PERMISSION_CATALOG.map((p) => p.group))];
    const modal = openModal({
      title: `Administrator permissions · ${member.fullName}`,
      subtitle: 'Administrators hold every permission for as long as they hold the role.',
      size: 'lg',
      body: `
        <div class="alert alert-info">${icon('shield')}<div>An administrator has the full permission set, so there is nothing to tick or untick here. To give a member of staff selected permissions without administrator rights, use <strong>Staff accounts → Permissions</strong>. To remove administrator rights, use <strong>Revoke admin</strong>.</div></div>
        <div class="stack">${groups.map((group) => `
          <div>
            <h3 class="small strong" style="margin:.75rem 0 .35rem">${esc(group)}</h3>
            <div class="grid grid-2" style="gap:.25rem .75rem">
              ${PERMISSION_CATALOG.filter((p) => p.group === group).map((p) => `<label class="checkbox"><input type="checkbox" checked disabled> <span>${esc(p.label)}</span></label>`).join('')}
            </div>
          </div>`).join('')}</div>`,
      footer: '<button type="button" class="btn btn-secondary" data-close>Close</button>'
    });
    modal.root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', modal.close));
  }

  function decideAppointment(id, decision) {
    const modal = openModal({
      title: decision === 'approve' ? 'Approve administrator access' : 'Reject administrator request',
      body: `
        <p class="small">${decision === 'approve'
          ? 'The applicant immediately receives full administrator privileges. The decision and your name are recorded in the audit log.'
          : 'The request is closed. The staff member keeps their current role and can submit a new request later.'}</p>
        <div class="field">
          <label for="apt-comment">Comment${decision === 'reject' ? ' (required)' : ''}</label>
          <textarea class="textarea" id="apt-comment" rows="3" placeholder="Note for the record."></textarea>
        </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn ${decision === 'approve' ? 'btn-primary' : 'btn-danger'}" id="apt-confirm">${decision === 'approve' ? 'Approve appointment' : 'Reject appointment'}</button>`
    });
    modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', modal.close));
    modal.root.querySelector('#apt-confirm').addEventListener('click', async (e) => {
      const comment = modal.root.querySelector('#apt-comment').value.trim();
      if (decision === 'reject' && comment.length < 4) {
        toast('Give a reason for the rejection.', 'warn');
        return;
      }
      const button = e.currentTarget;
      setButtonLoading(button, true, 'Saving…');
      try {
        await reviewAppointment(id, decision, comment, user);
        modal.close();
        toast(decision === 'approve' ? 'Administrator appointed. They must sign in again to see the new tools.' : 'Appointment rejected.', 'success');
        ctx.refresh();
      } catch (err) {
        toast(err.message, 'error');
        setButtonLoading(button, false);
      }
    });
  }

  /* ---------------------------------------------------------------- audit */
  function renderAudit() {
    const q = state.logQ.trim().toLowerCase();
    const rows = logs.filter((log) => !q || [log.actorName, log.action, log.details, log.result]
      .join(' ').toLowerCase().includes(q));
    panel.innerHTML = `
      <div class="row-between mb-2" style="gap:.5rem;flex-wrap:wrap">
        <span class="small muted">${rows.length} recorded ${rows.length === 1 ? 'entry' : 'entries'} · newest first · append-only</span>
        <button type="button" class="btn btn-secondary btn-sm" id="export-audit">${icon('download')} Export CSV</button>
      </div>
      ${rows.length ? `<div class="table-wrap"><table class="table table-compact">
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th><th>Result</th></tr></thead>
        <tbody>${rows.map((log) => `<tr>
          <td class="small nowrap">${esc(formatDateTime(log.createdAt))}<br><span class="row-sub">${esc(relativeTime(log.createdAt))}</span></td>
          <td class="small"><span class="row-title">${esc(log.actorName)}</span><span class="row-sub">${esc(ROLE_LABELS[log.actorRole] || log.actorRole)}</span></td>
          <td class="small">${esc(describeActivity(log.action))}</td>
          <td class="small">${esc(truncate(log.details || '', 70))}${log.requestId ? `<br><span class="row-sub mono">${esc(log.requestId)}</span>` : ''}</td>
          <td>${badge(log.result || 'success', log.result === 'pending' ? 'amber' : log.result === 'error' ? 'red' : 'green')}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : emptyState({ iconName: 'activity', title: 'No activity recorded yet' })}
    `;
    panel.querySelector('#export-audit').addEventListener('click', () => {
      downloadCsv(rows.map((log) => ({
        time: formatDateTime(log.createdAt),
        user: log.actorName,
        role: log.actorRole,
        action: log.action,
        details: log.details,
        result: log.result || 'success',
        record: log.entityId || '',
        requestId: log.requestId || ''
      })), `tss-audit-${new Date().toISOString().slice(0, 10)}.csv`, [
        { key: 'time', label: 'Time' }, { key: 'user', label: 'User' }, { key: 'role', label: 'Role' },
        { key: 'action', label: 'Action' }, { key: 'details', label: 'Details' }, { key: 'result', label: 'Result' },
        { key: 'record', label: 'Record' }, { key: 'requestId', label: 'Request ID' }
      ]);
      toast('Audit log exported.', 'success');
    });
  }

  /* --------------------------------------------------------------- forms */
  function openStaffForm(member) {
    const editing = Boolean(member);
    const modal = openModal({
      title: editing ? 'Edit staff account' : 'Register a staff member',
      subtitle: editing ? member.email : 'The account is created securely; the password is never stored in the database.',
      size: 'lg',
      body: `
        <div data-error-slot hidden></div>
        <div class="form-grid">
          <div class="field"><label for="s-name">Full name *</label><input class="input" id="s-name" maxlength="100" value="${esc(member?.fullName || '')}" placeholder="e.g. Ms. Yaa Mensah"></div>
          <div class="field"><label for="s-email">School email *</label><input class="input" id="s-email" type="email" maxlength="120" value="${esc(member?.email || '')}" placeholder="name@tss.edu.gh"></div>
          <div class="field"><label for="s-staffid">Staff ID</label><input class="input mono" id="s-staffid" maxlength="20" value="${esc(member?.staffId || '')}" placeholder="Generated automatically"></div>
          <div class="field"><label for="s-phone">Phone</label><input class="input" id="s-phone" type="tel" maxlength="30" value="${esc(member?.phone || '')}" placeholder="+233 …"></div>
          <div class="field"><label for="s-role">Role *</label>
            <select class="select" id="s-role">
              ${STAFF_ROLES.map((role) => `<option value="${role}" ${member?.role === role ? 'selected' : ''}>${esc(ROLE_LABELS[role])}</option>`).join('')}
            </select>
            <span class="hint" id="role-hint">${esc(ROLE_DESCRIPTIONS[member?.role || 'library_staff'])}</span>
          </div>
          ${editing ? '' : `<div class="field"><label for="s-password">Temporary password *</label>
            <div class="row" style="gap:.35rem">
              <input class="input mono grow" id="s-password" value="${esc(suggestTempPassword())}">
              <button type="button" class="btn btn-secondary btn-sm" id="regen-password">New</button>
            </div>
            <span class="hint">Give this to the staff member; they should change it after signing in.</span></div>`}
        </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="save-staff">${editing ? 'Save changes' : 'Create account'}</button>`
    });
    modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', modal.close));
    modal.root.querySelector('#s-role').addEventListener('change', (e) => {
      modal.root.querySelector('#role-hint').textContent = ROLE_DESCRIPTIONS[e.target.value] || '';
    });
    modal.root.querySelector('#regen-password')?.addEventListener('click', () => {
      modal.root.querySelector('#s-password').value = suggestTempPassword();
    });
    modal.root.querySelector('#save-staff').addEventListener('click', async (e) => {
      const button = e.currentTarget;
      const slot = modal.root.querySelector('[data-error-slot]');
      const fail = (message) => {
        slot.hidden = false;
        slot.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>${esc(message)}</div></div>`;
      };
      const data = {
        fullName: modal.root.querySelector('#s-name').value.trim(),
        email: modal.root.querySelector('#s-email').value.trim(),
        staffId: modal.root.querySelector('#s-staffid').value.trim(),
        phone: modal.root.querySelector('#s-phone').value.trim(),
        role: modal.root.querySelector('#s-role').value
      };
      if (data.fullName.length < 3) { fail('Enter the staff member’s full name.'); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) { fail('Enter a valid school email address.'); return; }
      setButtonLoading(button, true, editing ? 'Saving…' : 'Creating…');
      try {
        if (editing) {
          await updateStaffAccount(member.id, { fullName: data.fullName, email: data.email, phone: data.phone, role: data.role }, user);
          toast('Staff account updated.', 'success');
        } else {
          const password = modal.root.querySelector('#s-password').value;
          validatePassword(password);
          await createStaffAccount({ ...data, password }, user);
          toast('Staff account created. Share the temporary password securely.', 'success');
        }
        modal.close();
        ctx.refresh();
      } catch (err) {
        fail(err.message);
        setButtonLoading(button, false);
      }
    });
  }

  function openPermissions(member) {
    const defaults = new Set(PERMISSIONS[member.role] || []);
    const overrides = member.permissionOverrides || {};
    const effective = (key) => (Object.prototype.hasOwnProperty.call(overrides, key)
      ? overrides[key] === true
      : defaults.has(key));

    const groups = [...new Set(PERMISSION_CATALOG.map((p) => p.group))];
    const modal = openModal({
      title: `Permissions · ${member.fullName}`,
      subtitle: `${ROLE_LABELS[member.role]} · changes apply the next time they sign in`,
      size: 'lg',
      body: `
        <div class="alert alert-warn">${icon('shield')}<div>Permissions control what this staff member can do. Governance permissions (approvals, appointments, settings) are high risk — grant them deliberately.</div></div>
        <div class="stack" id="perm-groups">
          ${groups.map((group) => `
            <div>
              <h3 class="fieldset-title" style="margin-top:.6rem">${esc(group)}</h3>
              ${PERMISSION_CATALOG.filter((p) => p.group === group).map((entry) => `
                <label class="checkbox" style="align-items:flex-start;margin-bottom:.45rem">
                  <input type="checkbox" data-perm="${esc(entry.key)}" ${effective(entry.key) ? 'checked' : ''} ${entry.risky ? 'data-risky="1"' : ''}>
                  <span>
                    <span class="strong" style="font-size:.83rem">${esc(entry.label)}${entry.risky ? ' <span class="badge badge-red no-dot" style="margin-left:.25rem">high risk</span>' : ''}</span>
                    <span class="row-sub">${esc(entry.description)}</span>
                  </span>
                </label>`).join('')}
            </div>`).join('')}
        </div>
        <div class="row-between mt-2">
          <button type="button" class="btn btn-ghost btn-sm" id="perm-reset">Reset to role defaults</button>
          <span class="small muted" id="perm-count"></span>
        </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="perm-save">Save permissions</button>`
    });
    modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', modal.close));

    const boxes = Array.from(modal.root.querySelectorAll('[data-perm]'));
    const counter = modal.root.querySelector('#perm-count');
    const updateCount = () => {
      const granted = boxes.filter((b) => b.checked).length;
      counter.textContent = `${granted} of ${boxes.length} permissions granted`;
    };
    boxes.forEach((box) => box.addEventListener('change', updateCount));
    updateCount();

    modal.root.querySelector('#perm-reset').addEventListener('click', () => {
      boxes.forEach((box) => { box.checked = defaults.has(box.dataset.perm); });
      updateCount();
    });

    modal.root.querySelector('#perm-save').addEventListener('click', async (e) => {
      const button = e.currentTarget;
      const map = {};
      for (const box of boxes) {
        const key = box.dataset.perm;
        const roleDefault = defaults.has(key);
        if (box.checked !== roleDefault) map[key] = box.checked;
      }
      setButtonLoading(button, true, 'Saving…');
      try {
        await updateStaffPermissions(member.id, map, user);
        modal.close();
        toast(`Permissions saved for ${member.fullName}.`, 'success');
        ctx.refresh();
      } catch (err) {
        toast(err.message, 'error');
        setButtonLoading(button, false);
      }
    });
  }

  function nominate(member) {
    const modal = openModal({
      title: `Nominate ${member.fullName} as administrator`,
      subtitle: 'Another administrator must approve the appointment.',
      body: `
        <div class="alert alert-info">${icon('info')}<div>Administrators can approve change requests, manage staff, appoint other administrators and change library settings. You cannot approve your own nomination.</div></div>
        <div class="field"><label for="nom-reason">Reason *</label>
          <textarea class="textarea" id="nom-reason" rows="3" placeholder="e.g. Kwame runs the library day to day and should approve stock changes when I am on leave."></textarea></div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="nom-save">Submit nomination</button>`
    });
    modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', modal.close));
    modal.root.querySelector('#nom-save').addEventListener('click', async (e) => {
      const reason = modal.root.querySelector('#nom-reason').value.trim();
      const button = e.currentTarget;
      setButtonLoading(button, true, 'Submitting…');
      try {
        await requestAppointment({ staffUid: member.id, reason }, user);
        modal.close();
        toast('Nomination recorded. A different administrator must approve it.', 'success');
        state.tab = 'appointments';
        ctx.refresh();
      } catch (err) {
        toast(err.message, 'error');
        setButtonLoading(button, false);
      }
    });
  }

  function resetAccess(member) {
    const modal = openModal({
      title: `Reset access · ${member.fullName}`,
      body: `
        <p class="small">Set a new temporary password${member.email ? ` for <strong>${esc(member.email)}</strong>` : ''}. The staff member should change it after signing in.</p>
        <div class="field"><label for="reset-pass">Temporary password</label>
          <div class="row" style="gap:.35rem">
            <input class="input mono grow" id="reset-pass" value="${esc(suggestTempPassword())}">
            <button type="button" class="btn btn-secondary btn-sm" id="reset-regen">New</button>
          </div>
        </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="reset-save">Reset password</button>`
    });
    modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', modal.close));
    modal.root.querySelector('#reset-regen').addEventListener('click', () => {
      modal.root.querySelector('#reset-pass').value = suggestTempPassword();
    });
    modal.root.querySelector('#reset-save').addEventListener('click', async (e) => {
      const button = e.currentTarget;
      const password = modal.root.querySelector('#reset-pass').value;
      setButtonLoading(button, true, 'Resetting…');
      try {
        await issuePasswordReset(member.id, user, password);
        modal.close();
        toast(`Access reset. Share the temporary password with ${member.fullName}.`, 'success');
        ctx.refresh();
      } catch (err) {
        toast(err.message, 'error');
        setButtonLoading(button, false);
      }
    });
  }

  function suspend(member) {
    const modal = openModal({
      title: `Suspend ${member.fullName}`,
      subtitle: 'Their sign-in is blocked immediately until access is restored.',
      body: `<div class="field"><label for="sus-reason">Reason *</label>
        <textarea class="textarea" id="sus-reason" rows="3" placeholder="e.g. Under investigation — stock discrepancy in Bay B."></textarea></div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn btn-danger" id="sus-save">Suspend account</button>`
    });
    modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', modal.close));
    modal.root.querySelector('#sus-save').addEventListener('click', async (e) => {
      const reason = modal.root.querySelector('#sus-reason').value.trim();
      const button = e.currentTarget;
      setButtonLoading(button, true, 'Suspending…');
      try {
        await suspendStaff(member.id, reason, user);
        modal.close();
        toast(`${member.fullName} has been suspended.`, 'success');
        ctx.refresh();
      } catch (err) {
        toast(err.message, 'error');
        setButtonLoading(button, false);
      }
    });
  }

  function restore(member) {
    confirmDialog({
      title: `Restore ${member.fullName}?`,
      message: 'Their account becomes active again and they can sign in.',
      confirmLabel: 'Restore access'
    }).then(async (ok) => {
      if (!ok) return;
      try {
        await restoreStaffAccess(member.id, user);
        toast('Access restored.', 'success');
        ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  function demote(member) {
    confirmDialog({
      title: `Remove administrator access from ${member.fullName}?`,
      message: 'They become a Librarian. The last active administrator cannot be demoted.',
      confirmLabel: 'Remove administrator access',
      danger: true
    }).then(async (ok) => {
      if (!ok) return;
      try {
        await demoteAdministrator(member.id, user);
        toast('Administrator access removed.', 'success');
        ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  function remove(member) {
    confirmDialog({
      title: `Delete ${member.fullName}?`,
      message: 'The sign-in is removed permanently. Their audit history is kept. Consider suspending instead.',
      confirmLabel: 'Delete account',
      danger: true
    }).then(async (ok) => {
      if (!ok) return;
      try {
        await deleteStaffAccount(member.id, user);
        toast('Staff account deleted.', 'success');
        ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  /* --------------------------------------------------------------- wiring */
  container.querySelector('#add-staff').addEventListener('click', () => openStaffForm(null));
  container.querySelector('#staff-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (!tab) return;
    state.tab = tab.dataset.tab;
    container.querySelectorAll('#staff-tabs .tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    renderPanel();
  });
  container.querySelector('#staff-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value;
    state.logQ = e.target.value;
    state.page = 1;
    renderPanel();
  }, 200));

  renderPanel();
  void setStaffActive;
  void can;
}
