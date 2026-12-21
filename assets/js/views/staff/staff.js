/**
 * Staff Management, Administrator Requests and the Activity Log.
 *
 * The three views share one module because they are three tabs over the same
 * account data. Roles are never self-selected: new accounts are always Library
 * Staff, and administrator rights are granted only when a *different*
 * administrator approves a request.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import {
  badge, confirmDialog, emptyState, openModal, setButtonLoading, toast, validateForm, paginate, paginationHtml
} from '../../core/ui.js';
import {
  escapeHtml as esc, downloadCsv, formatDate, formatDateTime, formatNumber, relativeTime, truncate
} from '../../core/util.js';
import { can, PERMISSION_CATALOG, ROLE_LABELS, defaultPermissions } from '../../core/permissions.js';
import {
  createStaffAccount, updateStaffAccount, setStaffActive, deleteStaffAccount, resetLocalPassword,
  suggestTempPassword, suggestStaffId
} from '../../services/accounts.js';
import {
  APPOINTMENT_STATUS, STAFF_ASSIGNABLE_PERMISSIONS, activeAdministratorCount, appointmentCounts,
  demoteAdministrator, listAdministrators, listAppointments, requestAppointment, restoreStaffAccess,
  reviewAppointment, suspendStaff, updateStaffPermissions
} from '../../services/admin.js';
import { listActivity, describeActivity } from '../../services/activity.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Staff Management';
export const permission = 'staff.manage';

const TABS = [
  { id: 'accounts', label: 'Staff accounts', icon: 'users', permission: 'staff.manage' },
  { id: 'appointments', label: 'Administrator requests', icon: 'shield', permission: 'admin.appoint' },
  { id: 'audit', label: 'Activity log', icon: 'activity', permission: 'logs.view' }
];

export async function render(container, ctx) {
  const user = ctx.user;
  const defaultTab = ctx.query.tab || (ctx.page && ctx.page.defaults && ctx.page.defaults.tab) || 'accounts';
  const availableTabs = TABS.filter((tab) => can(user, tab.permission));
  if (!availableTabs.length) {
    container.innerHTML = emptyState({ iconName: 'lock', title: 'No access', message: 'Your account cannot open staff management.' });
    return;
  }
  const activeTab = availableTabs.some((tab) => tab.id === defaultTab) ? defaultTab : availableTabs[0].id;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>${esc(availableTabs.find((tab) => tab.id === activeTab).label)}</h1>
        <p>Local staff accounts, administrator access requests and the audit trail.</p>
      </div>
      <div class="actions" id="tab-actions"></div>
    </div>
    ${availableTabs.length > 1 ? `<div class="tabs mb-3" role="tablist">
      ${availableTabs.map((tab) => `<button type="button" class="tab ${tab.id === activeTab ? 'is-active' : ''}" data-tab="${tab.id}" role="tab" aria-selected="${tab.id === activeTab}">${icon(tab.icon)} ${esc(tab.label)}</button>`).join('')}
    </div>` : ''}
    <div id="tab-panel"></div>
  `;

  const panel = container.querySelector('#tab-panel');
  const actions = container.querySelector('#tab-actions');
  const switchTab = (tabId) => {
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tabId);
    window.history.replaceState({}, '', url);
    ctx.query.tab = tabId;
    container.querySelectorAll('[data-tab]').forEach((btn) => {
      const on = btn.dataset.tab === tabId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    const tab = availableTabs.find((item) => item.id === tabId);
    container.querySelector('h1').textContent = tab.label;
    actions.innerHTML = '';
    if (tabId === 'accounts') renderAccounts();
    else if (tabId === 'appointments') renderAppointments();
    else renderAudit();
  };

  container.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  /* ------------------------------------------------------- staff accounts */
  async function renderAccounts() {
    const staff = await repo.list('staff', {});
    const state = { q: '', status: '', page: 1, perPage: 10 };
    const admins = staff.filter((member) => member.role === 'super_admin');
    actions.innerHTML = `<button type="button" class="btn btn-primary" id="add-staff">${icon('plus')} Create staff account</button>`;
    panel.innerHTML = `
      <div class="stat-grid mb-3">
        <div class="stat"><span class="stat-icon">${icon('users')}</span><div class="stat-meta"><div class="stat-label">Staff accounts</div><div class="stat-value">${formatNumber(staff.length)}</div></div></div>
        <div class="stat is-green"><span class="stat-icon">${icon('checkCircle')}</span><div class="stat-meta"><div class="stat-label">Active</div><div class="stat-value">${formatNumber(staff.filter((m) => m.active !== false && !m.suspended).length)}</div></div></div>
        <div class="stat is-navy"><span class="stat-icon">${icon('shield')}</span><div class="stat-meta"><div class="stat-label">Administrators</div><div class="stat-value">${formatNumber(admins.length)}</div></div></div>
        <div class="stat is-amber"><span class="stat-icon">${icon('lock')}</span><div class="stat-meta"><div class="stat-label">Suspended / inactive</div><div class="stat-value">${formatNumber(staff.filter((m) => m.active === false || m.suspended).length)}</div></div></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="toolbar grow">
            <div class="search-input grow">${icon('search')}<input class="input" id="staff-search" type="search" placeholder="Search name, email or staff ID…" aria-label="Search staff"></div>
            <select class="select" id="staff-status" aria-label="Filter staff">
              <option value="">All accounts</option>
              <option value="active">Active only</option>
              <option value="suspended">Suspended only</option>
              <option value="admin">Administrators</option>
              <option value="staff">Library staff</option>
            </select>
          </div>
        </div>
        <div class="card-body tight" id="staff-results"></div>
      </div>
      <p class="hint mt-2">New accounts are created with the Library Staff role. Administrator rights are granted only through the Administrator Requests tab and must be approved by a different administrator.</p>
    `;
    const results = panel.querySelector('#staff-results');

    function filtered() {
      const q = state.q.trim().toLowerCase();
      return staff.filter((member) => {
        if (state.status === 'active' && (member.active === false || member.suspended)) return false;
        if (state.status === 'suspended' && member.active !== false && !member.suspended) return false;
        if (state.status === 'admin' && member.role !== 'super_admin') return false;
        if (state.status === 'staff' && member.role !== 'library_staff') return false;
        if (!q) return true;
        return [member.fullName, member.email, member.staffId].some((value) => String(value || '').toLowerCase().includes(q));
      });
    }

    function draw() {
      const rows = filtered();
      if (!rows.length) {
        results.innerHTML = emptyState({
          iconName: 'users', title: 'No staff accounts match',
          message: 'Create the first staff account or clear the filters.',
          action: `<button type="button" class="btn btn-primary" id="empty-add">${icon('plus')} Create staff account</button>`
        });
        results.querySelector('#empty-add')?.addEventListener('click', () => openCreate());
        return;
      }
      const pageData = paginate(rows, state.page, state.perPage);
      results.innerHTML = `
        <div class="table-wrap"><table class="table">
          <thead><tr><th style="min-width:220px">Staff member</th><th>Staff ID</th><th>Role</th><th>Status</th><th>Last sign-in</th><th class="actions">Actions</th></tr></thead>
          <tbody>${pageData.items.map((member) => {
            const isSelf = member.id === user.uid;
            const suspended = member.suspended === true || member.active === false;
            return `<tr>
              <td><span class="row-title">${esc(member.fullName)}</span><span class="row-sub">${esc(member.email)}</span></td>
              <td class="mono small">${esc(member.staffId || '—')}</td>
              <td>${badge(ROLE_LABELS[member.role] || member.role, member.role === 'super_admin' ? 'navy' : 'default')}</td>
              <td>${suspended ? badge('Suspended', 'red') : badge('Active', 'green')}</td>
              <td class="small muted">${member.lastLoginAt ? esc(relativeTime(member.lastLoginAt)) : 'Never'}</td>
              <td class="actions"><div class="row" style="justify-content:flex-end;gap:.25rem">
                <button type="button" class="btn-icon" data-edit-staff="${esc(member.id)}" title="Edit details" aria-label="Edit ${esc(member.fullName)}">${icon('edit')}</button>
                ${member.role !== 'super_admin' ? `<button type="button" class="btn-icon" data-perms="${esc(member.id)}" title="Permissions" aria-label="Permissions for ${esc(member.fullName)}">${icon('shield')}</button>` : ''}
                <button type="button" class="btn-icon" data-reset="${esc(member.id)}" title="Reset password" aria-label="Reset password for ${esc(member.fullName)}">${icon('key')}</button>
                ${member.role !== 'super_admin' ? `<button type="button" class="btn-icon" data-appoint="${esc(member.id)}" title="Propose as administrator" aria-label="Propose ${esc(member.fullName)} as administrator">${icon('star')}</button>` : ''}
                ${!isSelf ? `<button type="button" class="btn-icon" data-toggle="${esc(member.id)}" title="${suspended ? 'Restore access' : 'Suspend access'}" aria-label="${suspended ? 'Restore' : 'Suspend'} ${esc(member.fullName)}">${icon(suspended ? 'unlock' : 'lock')}</button>` : ''}
                ${!isSelf ? `<button type="button" class="btn-icon" data-delete="${esc(member.id)}" title="Remove account" aria-label="Remove ${esc(member.fullName)}" style="color:var(--red-500,#d92d20)">${icon('trash')}</button>` : ''}
              </div></td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>
        ${paginationHtml({ ...pageData, total: rows.length })}`;
      results.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
        state.page = Number(btn.dataset.page);
        draw();
      }));
      results.querySelectorAll('[data-edit-staff]').forEach((btn) => btn.addEventListener('click', () => openEdit(staff.find((m) => m.id === btn.dataset.editStaff))));
      results.querySelectorAll('[data-perms]').forEach((btn) => btn.addEventListener('click', () => openPermissions(staff.find((m) => m.id === btn.dataset.perms))));
      results.querySelectorAll('[data-reset]').forEach((btn) => btn.addEventListener('click', () => openResetPassword(staff.find((m) => m.id === btn.dataset.reset))));
      results.querySelectorAll('[data-appoint]').forEach((btn) => btn.addEventListener('click', () => openAppoint(staff.find((m) => m.id === btn.dataset.appoint))));
      results.querySelectorAll('[data-toggle]').forEach((btn) => btn.addEventListener('click', () => toggleAccess(staff.find((m) => m.id === btn.dataset.toggle))));
      results.querySelectorAll('[data-delete]').forEach((btn) => btn.addEventListener('click', () => removeAccount(staff.find((m) => m.id === btn.dataset.delete))));
    }

    function openCreate() {
      const modal = openModal({
        title: 'Create staff account',
        subtitle: 'The account is created locally on this computer.',
        body: `
          <div class="alert alert-info">${icon('info')}<div>New accounts receive the <strong>Library Staff</strong> role and the default view permissions. Give the staff member the temporary password in person, then ask them to change it from My Profile.</div></div>
          <form id="staff-form" novalidate>
            <div class="form-grid">
              <div class="field span-2"><label for="sf-name">Full name <span class="text-red">*</span></label><input class="input" id="sf-name" name="fullName" required maxlength="120" placeholder="e.g. Akosua Mensah"></div>
              <div class="field"><label for="sf-email">Email (sign-in name) <span class="text-red">*</span></label><input class="input" id="sf-email" name="email" type="email" required maxlength="140" placeholder="name@example.com" autocomplete="off"></div>
              <div class="field"><label for="sf-staffId">Staff ID</label><input class="input mono" id="sf-staffId" name="staffId" maxlength="24" value="${esc(suggestStaffId(staff))}"></div>
              <div class="field"><label for="sf-phone">Telephone</label><input class="input" id="sf-phone" name="phone" maxlength="40" placeholder="Optional"></div>
              <div class="field"><label for="sf-password">Temporary password <span class="text-red">*</span></label>
                <div class="row" style="gap:.35rem"><input class="input grow" id="sf-password" name="password" required minlength="8" autocomplete="new-password" value="${esc(suggestTempPassword())}"><button type="button" class="btn btn-secondary btn-sm" id="sf-generate" title="Generate another password">${icon('refresh')}</button></div>
                <span class="hint">At least 8 characters with letters and numbers.</span>
              </div>
            </div>
          </form>`,
        footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn btn-primary" data-save>${icon('plus')} Create account</button>`,
        onMount: ({ root, close }) => {
          const form = root.querySelector('#staff-form');
          root.querySelector('[data-cancel]').addEventListener('click', close);
          root.querySelector('#sf-generate').addEventListener('click', () => { form.elements.password.value = suggestTempPassword(); });
          root.querySelector('[data-save]').addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            const { valid, values } = validateForm(form, {
              fullName: { required: true, min: 3, label: 'Full name' },
              email: { required: true, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Enter a valid email address.', label: 'Email' },
              password: { required: true, min: 8, label: 'Password' }
            });
            if (!valid) return;
            setButtonLoading(btn, true, 'Creating…');
            try {
              await createStaffAccount({
                fullName: values.fullName, email: values.email,
                staffId: values.staffId, phone: values.phone, password: values.password
              }, user);
              toast('Staff account created. Share the temporary password in person.', 'success');
              close();
              actions.innerHTML = `<button type="button" class="btn btn-primary" id="add-staff">${icon('plus')} Create staff account</button>`;
              bindAdd();
              renderAccounts();
            } catch (err) {
              toast(err.message, 'error');
              setButtonLoading(btn, false);
            }
          });
        }
      });
      return modal;
    }

    function bindAdd() {
      container.querySelector('#add-staff')?.addEventListener('click', openCreate);
    }

    function openEdit(member) {
      if (!member) return;
      openModal({
        title: 'Edit staff details',
        subtitle: member.email,
        body: `
          <form id="edit-staff-form" novalidate>
            <div class="form-grid">
              <div class="field span-2"><label for="ef-name">Full name</label><input class="input" id="ef-name" value="${esc(member.fullName)}" maxlength="120"></div>
              <div class="field"><label for="ef-email">Email (sign-in name)</label><input class="input" id="ef-email" type="email" value="${esc(member.email)}" maxlength="140"></div>
              <div class="field"><label for="ef-staffId">Staff ID</label><input class="input mono" id="ef-staffId" value="${esc(member.staffId || '')}" maxlength="24"></div>
              <div class="field"><label for="ef-phone">Telephone</label><input class="input" id="ef-phone" value="${esc(member.phone || '')}" maxlength="40"></div>
            </div>
            <p class="hint mt-1">Changing the email also changes the address used to sign in. The role is changed only through Administrator Requests.</p>
          </form>`,
        footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn btn-primary" data-save>${icon('save')} Save details</button>`,
        onMount: ({ root, close }) => {
          root.querySelector('[data-cancel]').addEventListener('click', close);
          root.querySelector('[data-save]').addEventListener('click', async (e) => {
            const name = root.querySelector('#ef-name').value.trim();
            const email = root.querySelector('#ef-email').value.trim();
            const staffId = root.querySelector('#ef-staffId').value.trim();
            if (name.length < 3) { toast('Enter the full name.', 'error'); return; }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Enter a valid email address.', 'error'); return; }
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Saving…');
            try {
              await updateStaffAccount(member.id, {
                fullName: name, email, staffId, phone: root.querySelector('#ef-phone').value.trim()
              }, user);
              toast('Staff details saved.', 'success');
              close();
              renderAccounts();
            } catch (err) {
              toast(err.message, 'error');
              setButtonLoading(btn, false);
            }
          });
        }
      });
    }

    function openPermissions(member) {
      if (!member) return;
      const defaults = defaultPermissions('library_staff');
      openModal({
        title: 'Staff permissions',
        subtitle: member.fullName,
        body: `
          <div class="alert alert-info">${icon('info')}<div>These permissions apply on top of the Library Staff defaults. Everyone can always view the dashboard, catalogue, shelves and their own profile.</div></div>
          ${PERMISSION_CATALOG.filter((entry) => STAFF_ASSIGNABLE_PERMISSIONS.includes(entry.key) || ['books.view', 'shelves.view', 'classification.view'].includes(entry.key)).map((entry) => {
            const active = defaults.includes(entry.key) || (member.permissionOverrides || {})[entry.key] === true;
            const locked = defaults.includes(entry.key);
            return `<label class="checkbox permission-row ${entry.risky ? 'is-risky' : ''}">
              <input type="checkbox" data-perm="${esc(entry.key)}" ${active ? 'checked' : ''} ${locked ? 'disabled' : ''}>
              <span><span class="strong" style="font-size:.85rem">${esc(entry.label)}${locked ? ' (default)' : ''}</span><span class="row-sub">${esc(entry.description)}</span></span>
            </label>`;
          }).join('')}`,
        footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn btn-primary" data-save>${icon('save')} Save permissions</button>`,
        onMount: ({ root, close }) => {
          root.querySelector('[data-cancel]').addEventListener('click', close);
          root.querySelector('[data-save]').addEventListener('click', async (e) => {
            const overrides = {};
            root.querySelectorAll('[data-perm]').forEach((box) => {
              const isDefault = defaults.includes(box.dataset.perm);
              if (!isDefault) overrides[box.dataset.perm] = box.checked;
            });
            for (const key of STAFF_ASSIGNABLE_PERMISSIONS) {
              if (overrides[key] === undefined) overrides[key] = false;
            }
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Saving…');
            try {
              await updateStaffPermissions(member.id, overrides, user);
              toast('Permissions updated. The staff member should sign in again.', 'success');
              close();
              renderAccounts();
            } catch (err) {
              toast(err.message, 'error');
              setButtonLoading(btn, false);
            }
          });
        }
      });
    }

    function openResetPassword(member) {
      if (!member) return;
      openModal({
        title: 'Reset password',
        subtitle: `${member.fullName} · ${member.email}`,
        body: `
          <div class="alert alert-warn">${icon('alert')}<div>The new password replaces the old one immediately. Give it to the staff member in person and ask them to change it from My Profile.</div></div>
          <div class="field"><label for="rp-password">New temporary password</label>
            <div class="row" style="gap:.35rem"><input class="input grow" id="rp-password" value="${esc(suggestTempPassword())}" autocomplete="new-password"><button type="button" class="btn btn-secondary btn-sm" id="rp-generate">${icon('refresh')}</button></div>
            <span class="hint">At least 8 characters with letters and numbers.</span>
          </div>`,
        footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn btn-primary" data-save>${icon('key')} Set password</button>`,
        onMount: ({ root, close }) => {
          root.querySelector('[data-cancel]').addEventListener('click', close);
          root.querySelector('#rp-generate').addEventListener('click', () => { root.querySelector('#rp-password').value = suggestTempPassword(); });
          root.querySelector('[data-save]').addEventListener('click', async (e) => {
            const input = root.querySelector('#rp-password');
            if (String(input.value).length < 8) { toast('Use at least 8 characters.', 'error'); return; }
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Saving…');
            try {
              await resetLocalPassword(member.id, input.value, user);
              toast('Password reset. Give the new password to the staff member.', 'success');
              close();
            } catch (err) {
              toast(err.message, 'error');
              setButtonLoading(btn, false);
            }
          });
        }
      });
    }

    function openAppoint(member) {
      if (!member) return;
      if (!can(user, 'admin.appoint')) { toast('Your account cannot propose administrators.', 'error'); return; }
      openModal({
        title: 'Propose administrator appointment',
        subtitle: member.fullName,
        body: `
          <div class="alert alert-info">${icon('shield')}<div>You cannot approve your own proposal. Another administrator must approve it before the role is granted.</div></div>
          <div class="field"><label for="ap-reason">Reason for the appointment</label><textarea class="textarea" id="ap-reason" rows="3" maxlength="300" placeholder="Why this staff member needs administrator access."></textarea></div>`,
        footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn btn-primary" data-save>${icon('shield')} Submit for approval</button>`,
        onMount: ({ root, close }) => {
          root.querySelector('[data-cancel]').addEventListener('click', close);
          root.querySelector('[data-save]').addEventListener('click', async (e) => {
            const reason = root.querySelector('#ap-reason').value.trim();
            if (reason.length < 8) { toast('Give a reason of at least 8 characters.', 'error'); return; }
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Submitting…');
            try {
              await requestAppointment({ staffUid: member.id, reason }, user);
              toast('Proposal recorded. Another administrator must approve it.', 'success');
              close();
              switchTab('appointments');
            } catch (err) {
              toast(err.message, 'error');
              setButtonLoading(btn, false);
            }
          });
        }
      });
    }

    async function toggleAccess(member) {
      if (!member) return;
      const suspended = member.suspended === true || member.active === false;
      if (suspended) {
        const ok = await confirmDialog({
          title: 'Restore access?', message: `${member.fullName} will be able to sign in again.`,
          confirmLabel: 'Restore access'
        });
        if (!ok) return;
        try {
          if (member.role === 'super_admin') await restoreStaffAccess(member.id, user);
          else await setStaffActive(member.id, true, user);
          toast('Access restored.', 'success');
          renderAccounts();
        } catch (err) { toast(err.message, 'error'); }
        return;
      }
      openModal({
        title: 'Suspend access',
        subtitle: member.fullName,
        body: `<div class="alert alert-warn">${icon('alert')}<div>The account will not be able to sign in until an administrator restores it.</div></div>
          <div class="field"><label for="suspend-reason">Reason</label><textarea class="textarea" id="suspend-reason" rows="3" maxlength="240" placeholder="e.g. Left the school"></textarea></div>`,
        footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn btn-danger-soft" data-save>${icon('lock')} Suspend account</button>`,
        onMount: ({ root, close }) => {
          root.querySelector('[data-cancel]').addEventListener('click', close);
          root.querySelector('[data-save]').addEventListener('click', async (e) => {
            const reason = root.querySelector('#suspend-reason').value.trim();
            if (reason.length < 5) { toast('Give a reason of at least 5 characters.', 'error'); return; }
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Suspending…');
            try {
              if (member.role === 'super_admin') await suspendStaff(member.id, reason, user);
              else await setStaffActive(member.id, false, user);
              toast('Account suspended.', 'success');
              close();
              renderAccounts();
            } catch (err) {
              toast(err.message, 'error');
              setButtonLoading(btn, false);
            }
          });
        }
      });
    }

    async function removeAccount(member) {
      if (!member) return;
      const ok = await confirmDialog({
        title: 'Remove this staff account?',
        message: `${member.fullName} (${member.email}) will lose access and the sign-in account will be deleted. Their name stays in the activity log. This cannot be undone.`,
        confirmLabel: 'Remove account', danger: true
      });
      if (!ok) return;
      try {
        await deleteStaffAccount(member.id, user);
        toast('Staff account removed.', 'success');
        renderAccounts();
      } catch (err) { toast(err.message, 'error'); }
    }

    panel.querySelector('#staff-search').addEventListener('input', (e) => {
      state.q = e.target.value;
      state.page = 1;
      draw();
    });
    panel.querySelector('#staff-status').addEventListener('change', (e) => {
      state.status = e.target.value;
      state.page = 1;
      draw();
    });
    bindAdd();
    draw();
  }

  /* -------------------------------------------------- administrator requests */
  async function renderAppointments() {
    const [requests, staff, admins, counts] = await Promise.all([
      listAppointments({}), repo.list('staff', {}), listAdministrators(), appointmentCounts()
    ]);
    const state = { filter: 'pending', page: 1, perPage: 8 };
    actions.innerHTML = `<button type="button" class="btn btn-secondary" id="nominate-admin">${icon('star')} Propose a staff member</button>`;
    panel.innerHTML = `
      <div class="stat-grid mb-3">
        <div class="stat is-amber"><span class="stat-icon">${icon('clock')}</span><div class="stat-meta"><div class="stat-label">Pending requests</div><div class="stat-value">${formatNumber(counts.pending)}</div></div></div>
        <div class="stat is-green"><span class="stat-icon">${icon('checkCircle')}</span><div class="stat-meta"><div class="stat-label">Approved</div><div class="stat-value">${formatNumber(counts.approved)}</div></div></div>
        <div class="stat"><span class="stat-icon">${icon('xCircle')}</span><div class="stat-meta"><div class="stat-label">Rejected</div><div class="stat-value">${formatNumber(counts.rejected)}</div></div></div>
        <div class="stat is-navy"><span class="stat-icon">${icon('shield')}</span><div class="stat-meta"><div class="stat-label">Active administrators</div><div class="stat-value">${formatNumber(await activeAdministratorCount())}</div></div></div>
      </div>

      <div class="card mb-3">
        <div class="card-header">
          <h2>Requests</h2>
          <div class="filters">
            <select class="select" id="req-filter" aria-label="Filter requests">
              ${['pending', 'approved', 'rejected', ''].map((status) => `<option value="${status}" ${status === 'pending' ? 'selected' : ''}>${status ? APPOINTMENT_STATUS[status].label : 'All requests'}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="card-body tight" id="req-results"></div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Current administrators</h2><span class="small muted">Full access to every record and setting</span></div>
        <div class="card-body tight">
          <div class="table-wrap"><table class="table table-compact">
            <thead><tr><th>Administrator</th><th>Staff ID</th><th>Status</th><th>Appointed</th><th class="actions">Actions</th></tr></thead>
            <tbody>${admins.map((admin) => {
              const isSelf = admin.id === user.uid;
              const suspended = admin.suspended || admin.active === false;
              return `<tr>
                <td><span class="row-title">${esc(admin.fullName)}</span><span class="row-sub">${esc(admin.email)}</span></td>
                <td class="mono small">${esc(admin.staffId || '—')}</td>
                <td>${suspended ? badge('Suspended', 'red') : badge('Active', 'green')}</td>
                <td class="small muted">${admin.promotedAt ? esc(formatDate(admin.promotedAt)) : esc(formatDate(admin.createdAt))}</td>
                <td class="actions"><div class="row" style="justify-content:flex-end;gap:.25rem">
                  ${!isSelf ? `<button type="button" class="btn-icon" data-admin-toggle="${esc(admin.id)}" title="${suspended ? 'Restore' : 'Suspend'}">${icon(suspended ? 'unlock' : 'lock')}</button>
                  <button type="button" class="btn-icon" data-demote="${esc(admin.id)}" title="Remove administrator access" style="color:var(--red-500,#d92d20)">${icon('xCircle')}</button>` : '<span class="small muted">You</span>'}
                </div></td>
              </tr>`;
            }).join('') || '<tr><td colspan="5" class="muted small">No administrators recorded.</td></tr>'}</tbody>
          </table></div>
        </div>
      </div>
    `;

    const results = panel.querySelector('#req-results');

    function drawRequests() {
      const rows = requests.filter((row) => !state.filter || row.status === state.filter);
      if (!rows.length) {
        results.innerHTML = emptyState({
          iconName: 'shield', title: state.filter === 'pending' ? 'No pending requests' : 'No requests to show',
          message: 'Staff can request administrator access from their own portal. Proposals from administrators also appear here.'
        });
        return;
      }
      const pageData = paginate(rows, state.page, state.perPage);
      results.innerHTML = `
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Applicant</th><th>Requested by</th><th>Reason</th><th>Status</th><th>Submitted</th><th class="actions">Actions</th></tr></thead>
          <tbody>${pageData.items.map((row) => {
            const status = APPOINTMENT_STATUS[row.status] || APPOINTMENT_STATUS.pending;
            const canReview = row.status === 'pending' && row.staffUid !== user.uid && row.requestedByUid !== user.uid;
            return `<tr>
              <td><span class="row-title">${esc(row.staffName)}</span><span class="row-sub">${esc(row.staffEmail || '')}${row.staffPhone ? ` · ${esc(row.staffPhone)}` : ''}</span></td>
              <td class="small">${row.selfRequested ? 'Self-requested' : esc(row.requestedByName || '—')}</td>
              <td class="small" style="max-width:280px">${esc(truncate(row.reason || '', 110))}</td>
              <td>${badge(status.label, status.tone)}</td>
              <td class="small muted nowrap">${esc(relativeTime(row.createdAt))}</td>
              <td class="actions"><div class="row" style="justify-content:flex-end;gap:.25rem">
                ${canReview ? `<button type="button" class="btn btn-secondary btn-sm" data-review="${esc(row.id)}">Review</button>` : row.status === 'pending' ? '<span class="small muted">Awaiting another administrator</span>' : `<button type="button" class="btn-icon" data-detail="${esc(row.id)}" title="Decision details">${icon('eye')}</button>`}
              </div></td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>
        ${paginationHtml({ ...pageData, total: rows.length })}`;
      results.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
        state.page = Number(btn.dataset.page);
        drawRequests();
      }));
      results.querySelectorAll('[data-review]').forEach((btn) => btn.addEventListener('click', () => openReview(requests.find((row) => row.id === btn.dataset.review))));
      results.querySelectorAll('[data-detail]').forEach((btn) => btn.addEventListener('click', () => showRequestDetail(requests.find((row) => row.id === btn.dataset.detail))));
    }

    function showRequestDetail(row) {
      if (!row) return;
      openModal({
        title: 'Request decision',
        subtitle: row.staffName,
        body: `<dl class="detail-list">
          <dt>Status</dt><dd>${badge((APPOINTMENT_STATUS[row.status] || {}).label || row.status, (APPOINTMENT_STATUS[row.status] || {}).tone || 'default')}</dd>
          <dt>Reason</dt><dd>${esc(row.reason || '—')}</dd>
          <dt>Requested by</dt><dd>${row.selfRequested ? 'The applicant' : esc(row.requestedByName || '—')}</dd>
          <dt>Submitted</dt><dd>${esc(formatDateTime(row.createdAt))}</dd>
          <dt>Reviewed by</dt><dd>${esc(row.reviewedByName || '—')}</dd>
          <dt>Reviewed at</dt><dd>${row.reviewedAt ? esc(formatDateTime(row.reviewedAt)) : '—'}</dd>
          <dt>Comments</dt><dd>${esc(row.reviewComments || '—')}</dd>
        </dl>`,
        footer: '<button type="button" class="btn btn-primary" data-close>Close</button>',
        onMount: ({ root, close }) => root.querySelector('[data-close]').addEventListener('click', close)
      });
    }

    function openReview(row) {
      if (!row) return;
      openModal({
        title: 'Review administrator request',
        subtitle: `${row.staffName} · ${row.staffEmail || ''}`,
        body: `
          <div class="alert alert-info">${icon('shield')}<div>Approving grants the full administrator role and writes an audit record. Rejecting leaves the account as Library Staff.</div></div>
          <dl class="detail-list compact">
            <dt>Applicant</dt><dd>${esc(row.staffName)}</dd>
            <dt>Requested by</dt><dd>${row.selfRequested ? 'The applicant' : esc(row.requestedByName || '—')}</dd>
            <dt>Reason</dt><dd>${esc(row.reason || '—')}</dd>
            <dt>Submitted</dt><dd>${esc(formatDateTime(row.createdAt))}</dd>
          </dl>
          <div class="field mt-2"><label for="review-comment">Comments (optional)</label><textarea class="textarea" id="review-comment" rows="3" maxlength="300"></textarea></div>`,
        footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn btn-danger-soft" data-reject>${icon('xCircle')} Reject</button>
          <button type="button" class="btn btn-primary" data-approve>${icon('checkCircle')} Approve administrator</button>`,
        onMount: ({ root, close }) => {
          root.querySelector('[data-cancel]').addEventListener('click', close);
          const decide = async (decision, btn) => {
            setButtonLoading(btn, true, decision === 'approve' ? 'Approving…' : 'Rejecting…');
            try {
              await reviewAppointment(row.id, decision, root.querySelector('#review-comment').value, user);
              toast(decision === 'approve' ? 'Administrator access approved.' : 'Request rejected.', 'success');
              close();
              renderAppointments();
            } catch (err) {
              toast(err.message, 'error');
              setButtonLoading(btn, false);
            }
          };
          root.querySelector('[data-approve]').addEventListener('click', (e) => decide('approve', e.currentTarget));
          root.querySelector('[data-reject]').addEventListener('click', (e) => decide('reject', e.currentTarget));
        }
      });
    }

    function openNominate() {
      const eligible = staff.filter((member) => member.role !== 'super_admin' && member.active !== false && !member.suspended && member.id !== user.uid);
      openModal({
        title: 'Propose an administrator',
        body: eligible.length ? `
          <div class="alert alert-info">${icon('shield')}<div>The proposal must be approved by a different administrator before the role is granted.</div></div>
          <div class="field"><label for="nom-staff">Staff member</label><select class="select" id="nom-staff">${eligible.map((member) => `<option value="${esc(member.id)}">${esc(member.fullName)} (${esc(member.email)})</option>`).join('')}</select></div>
          <div class="field"><label for="nom-reason">Reason</label><textarea class="textarea" id="nom-reason" rows="3" maxlength="300"></textarea></div>`
          : emptyState({ iconName: 'users', title: 'No eligible staff', message: 'There are no active library-staff accounts to propose. Create one first.' }),
        footer: eligible.length ? `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="btn btn-primary" data-save>${icon('shield')} Submit proposal</button>` : '<button type="button" class="btn btn-primary" data-cancel>Close</button>',
        onMount: ({ root, close }) => {
          root.querySelector('[data-cancel]').addEventListener('click', close);
          root.querySelector('[data-save]')?.addEventListener('click', async (e) => {
            const reason = root.querySelector('#nom-reason').value.trim();
            if (reason.length < 8) { toast('Give a reason of at least 8 characters.', 'error'); return; }
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Submitting…');
            try {
              await requestAppointment({ staffUid: root.querySelector('#nom-staff').value, reason }, user);
              toast('Proposal recorded.', 'success');
              close();
              renderAppointments();
            } catch (err) {
              toast(err.message, 'error');
              setButtonLoading(btn, false);
            }
          });
        }
      });
    }

    panel.querySelector('#nominate-admin').addEventListener('click', openNominate);
    panel.querySelector('#req-filter').addEventListener('change', (e) => {
      state.filter = e.target.value;
      state.page = 1;
      drawRequests();
    });
    panel.querySelectorAll('[data-demote]').forEach((btn) => btn.addEventListener('click', async () => {
      const admin = admins.find((row) => row.id === btn.dataset.demote);
      const ok = await confirmDialog({
        title: 'Remove administrator access?',
        message: `${admin.fullName} will return to the Library Staff role. The change is recorded in the activity log.`,
        confirmLabel: 'Remove administrator access', danger: true
      });
      if (!ok) return;
      try {
        await demoteAdministrator(admin.id, user);
        toast('Administrator access removed.', 'success');
        renderAppointments();
      } catch (err) { toast(err.message, 'error'); }
    }));
    panel.querySelectorAll('[data-admin-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
      const admin = admins.find((row) => row.id === btn.dataset.adminToggle);
      const suspended = admin.suspended || admin.active === false;
      if (suspended) {
        try {
          await restoreStaffAccess(admin.id, user);
          toast('Administrator access restored.', 'success');
          renderAppointments();
        } catch (err) { toast(err.message, 'error'); }
        return;
      }
      openModal({
        title: 'Suspend administrator', subtitle: admin.fullName,
        body: `<div class="alert alert-warn">${icon('alert')}<div>The administrator cannot sign in until restored.</div></div><div class="field"><label for="adm-reason">Reason</label><textarea class="textarea" id="adm-reason" rows="3"></textarea></div>`,
        footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="button" class="btn btn-danger-soft" data-save>Suspend</button>`,
        onMount: ({ root, close }) => {
          root.querySelector('[data-cancel]').addEventListener('click', close);
          root.querySelector('[data-save]').addEventListener('click', async (e) => {
            const reason = root.querySelector('#adm-reason').value.trim();
            const btn = e.currentTarget;
            setButtonLoading(btn, true, 'Suspending…');
            try {
              await suspendStaff(admin.id, reason || 'Administrator access suspended.', user);
              toast('Administrator suspended.', 'success');
              close();
              renderAppointments();
            } catch (err) { toast(err.message, 'error'); setButtonLoading(btn, false); }
          });
        }
      });
    }));
    drawRequests();
  }

  /* ------------------------------------------------------------ audit log */
  async function renderAudit() {
    const logs = await listActivity({ limit: 500 });
    const state = { q: '', action: '', page: 1, perPage: 20 };
    const actionsList = [...new Set(logs.map((row) => row.action))].sort();
    actions.innerHTML = `<button type="button" class="btn btn-secondary" id="export-log">${icon('download')} Export CSV</button>`;
    panel.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="toolbar grow">
            <div class="search-input grow">${icon('search')}<input class="input" id="log-search" type="search" placeholder="Search action, staff member or details…" aria-label="Search activity"></div>
            <select class="select" id="log-action" aria-label="Filter action">
              <option value="">All actions</option>
              ${actionsList.map((action) => `<option value="${esc(action)}">${esc(describeActivity(action))}</option>`).join('')}
            </select>
          </div>
          <span class="small muted">${formatNumber(logs.length)} most recent records</span>
        </div>
        <div class="card-body tight" id="log-results"></div>
      </div>
      <p class="hint mt-2">The activity log records sign-ins, book and shelf changes, staff account changes and every administrator request decision. It is stored locally with the library records.</p>
    `;
    const results = panel.querySelector('#log-results');

    function draw() {
      const q = state.q.trim().toLowerCase();
      const rows = logs.filter((row) => {
        if (state.action && row.action !== state.action) return false;
        if (!q) return true;
        return [row.actorName, row.actorEmail, row.details, describeActivity(row.action)]
          .some((value) => String(value || '').toLowerCase().includes(q));
      });
      if (!rows.length) {
        results.innerHTML = emptyState({ iconName: 'activity', title: 'No activity matches', message: 'Clear the filters or wait for records to be added.' });
        return;
      }
      const pageData = paginate(rows, state.page, state.perPage);
      results.innerHTML = `
        <div class="table-wrap"><table class="table">
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead>
          <tbody>${pageData.items.map((row) => `<tr>
            <td class="small muted nowrap">${esc(formatDateTime(row.createdAt))}<br><span class="row-sub">${esc(relativeTime(row.createdAt))}</span></td>
            <td><span class="row-title">${esc(row.actorName || 'System')}</span><span class="row-sub">${esc(ROLE_LABELS[row.actorRole] || row.actorRole || '')}</span></td>
            <td class="small">${esc(describeActivity(row.action))}</td>
            <td class="small">${esc(row.details || '—')}${row.result ? ` <span class="muted">(${esc(row.result)})</span>` : ''}</td>
          </tr>`).join('')}</tbody>
        </table></div>
        ${paginationHtml({ ...pageData, total: rows.length })}`;
      results.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
        state.page = Number(btn.dataset.page);
        draw();
      }));
    }

    panel.querySelector('#log-search').addEventListener('input', (e) => {
      state.q = e.target.value;
      state.page = 1;
      draw();
    });
    panel.querySelector('#log-action').addEventListener('change', (e) => {
      state.action = e.target.value;
      state.page = 1;
      draw();
    });
    panel.querySelector('#export-log').addEventListener('click', () => {
      if (!logs.length) { toast('There are no activity records to export.', 'warn'); return; }
      downloadCsv(logs.map((row) => ({
        When: formatDateTime(row.createdAt), Who: row.actorName || 'System',
        Role: ROLE_LABELS[row.actorRole] || row.actorRole || '', Action: describeActivity(row.action),
        Details: row.details || '', Result: row.result || ''
      })), `tss-activity-log-${new Date().toISOString().slice(0, 10)}.csv`);
    });
    draw();
  }

  switchTab(activeTab);
}
