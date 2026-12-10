/**
 * Staff management (Super Admin only) — accounts, roles, status and audit trail.
 */
import { icon } from '../../core/icons.js';
import {
  openModal, confirmDialog, toast, validateForm, setButtonLoading, roleBadge, avatar,
  emptyState, selectOptions
} from '../../core/ui.js';
import {
  escapeHtml as esc, downloadCsv, formatDate, isEmail, relativeTime
} from '../../core/util.js';
import { ROLES, ROLE_LABELS, ROLE_DESCRIPTIONS, STAFF_ROLES, PERMISSIONS } from '../../core/permissions.js';
import { repo } from '../../core/db.js';
import {
  createStaffAccount, updateStaffAccount, setStaffActive, deleteStaffAccount, suggestStaffId
} from '../../services/accounts.js';
import { listActivity, describeActivity } from '../../services/activity.js';

export const title = 'Staff Management';
export const permission = 'staff.manage';

const PERMISSION_ROWS = [
  { key: 'books.manage', label: 'Manage book titles and copies' },
  { key: 'shelves.manage', label: 'Manage shelves' },
  { key: 'circulation.issue', label: 'Issue books' },
  { key: 'circulation.return', label: 'Process returns' },
  { key: 'reservations.manage', label: 'Manage reservations' },
  { key: 'students.manage', label: 'Register and edit students' },
  { key: 'digital.manage', label: 'Manage digital library' },
  { key: 'reports.view', label: 'View reports and analytics' },
  { key: 'notifications.send', label: 'Send announcements' },
  { key: 'staff.manage', label: 'Manage staff accounts' },
  { key: 'settings.view', label: 'View system settings' },
  { key: 'settings.manage', label: 'Change library policy' }
];

function hasPermission(role, permission) {
  const granted = PERMISSIONS[role] || [];
  return granted.includes('*') || granted.includes(permission);
}

export async function render(container, ctx) {
  const user = ctx.user;
  const [staff, logs] = await Promise.all([repo.list('staff', {}), listActivity({ limit: 60 })]);
  staff.sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));
  const activeStaff = staff.filter((s) => s.active !== false);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Staff management</h1>
        <p>${activeStaff.length} active staff accounts. Roles determine what each person can do; every change is written to the audit log.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-secondary" id="export-logs">${icon('download')} Export audit log</button>
        <button type="button" class="btn btn-primary" id="add-staff">${icon('shield')} Create staff account</button>
      </div>
    </div>

    <div class="alert alert-warn mb-3">
      ${icon('lock')}
      <div>Staff accounts are created through a privileged server-side operation so your own session is never interrupted. Passwords are held by Firebase Authentication — never in the database.</div>
    </div>

    <div class="card section">
      <div class="card-header"><h2>Staff accounts</h2><span class="small muted">${staff.length} total</span></div>
      <div class="card-body tight">
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Staff member</th><th>Staff ID</th><th>Role</th><th>Status</th><th>Last sign-in</th><th class="actions">Actions</th></tr></thead>
            <tbody>
              ${staff.map((member) => `
                <tr>
                  <td>
                    <div class="cell-user">
                      ${avatar(member.fullName, 'avatar-navy')}
                      <div style="min-width:0">
                        <span class="row-title">${esc(member.fullName)}${member.id === user.uid ? ' <span class="badge badge-teal no-dot">you</span>' : ''}</span>
                        <span class="row-sub">${esc(member.email)}</span>
                      </div>
                    </div>
                  </td>
                  <td class="mono small">${esc(member.staffId || '—')}</td>
                  <td>${roleBadge(member.role)}</td>
                  <td>${member.active === false ? '<span class="badge">Deactivated</span>' : '<span class="badge badge-green">Active</span>'}</td>
                  <td class="small muted">${member.lastLoginAt ? esc(relativeTime(member.lastLoginAt)) : 'Never'}</td>
                  <td class="actions">
                    <div class="row" style="justify-content:flex-end;gap:.25rem">
                      <button type="button" class="btn-icon" data-edit="${esc(member.id)}" title="Edit account" aria-label="Edit ${esc(member.fullName)}">${icon('edit')}</button>
                      <button type="button" class="btn-icon" data-toggle="${esc(member.id)}" title="${member.active === false ? 'Activate' : 'Deactivate'}" aria-label="${member.active === false ? 'Activate' : 'Deactivate'} ${esc(member.fullName)}" ${member.id === user.uid ? 'disabled' : ''}>${icon(member.active === false ? 'unlock' : 'lock')}</button>
                      <button type="button" class="btn-icon" data-delete="${esc(member.id)}" title="Remove account" aria-label="Remove ${esc(member.fullName)}" ${member.id === user.uid ? 'disabled' : ''}>${icon('trash')}</button>
                    </div>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="card section">
      <div class="card-header">
        <div><h2>Permission matrix</h2><div class="small muted">What each role can do. Enforced by Firestore Security Rules as well as the interface.</div></div>
      </div>
      <div class="card-body tight">
        <div class="table-wrap">
          <table class="table table-compact">
            <thead>
              <tr><th>Capability</th>${STAFF_ROLES.map((role) => `<th class="center">${esc(ROLE_LABELS[role])}</th>`).join('')}</tr>
            </thead>
            <tbody>
              ${PERMISSION_ROWS.map((row) => `
                <tr>
                  <td>${esc(row.label)}</td>
                  ${STAFF_ROLES.map((role) => `<td class="center">${hasPermission(role, row.key) ? icon('check', { size: 16, cls: 'text-green' }) : '<span class="muted">—</span>'}</td>`).join('')}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div><h2>Recent administrative activity</h2><div class="small muted">Audit trail of staff actions in the library system.</div></div>
        <a href="#/reports" class="small">Full reports</a>
      </div>
      <div class="card-body" style="max-height:420px;overflow:auto">
        ${logs.length ? logs.map((log) => `
          <div class="activity-item">
            <span class="dot"></span>
            <div class="a-text">
              <strong>${esc(describeActivity(log.action))}</strong>
              <div>${esc(log.details || '')}</div>
              <div class="xs muted">${esc(log.actorName)} · ${esc(ROLE_LABELS[log.actorRole] || log.actorRole)} · ${esc(formatDate(log.createdAt))}</div>
            </div>
          </div>`).join('') : emptyState({ iconName: 'activity', title: 'No activity recorded', message: 'Administrative actions will be logged here.' })}
      </div>
    </div>
  `;

  function openCreateStaff() {
    const suggestedId = suggestStaffId(staff);
    openModal({
      title: 'Create a staff account',
      subtitle: 'The account is created by the server so your session stays active.',
      body: `
        <form id="staff-form" novalidate>
          <div class="form-grid">
            <div class="field span-2">
              <label for="sf-name">Full name <span class="text-red">*</span></label>
              <input class="input" id="sf-name" name="fullName" required maxlength="100">
            </div>
            <div class="field">
              <label for="sf-email">School email <span class="text-red">*</span></label>
              <input class="input" id="sf-email" name="email" type="email" required maxlength="120" placeholder="name@tss.edu.gh">
            </div>
            <div class="field">
              <label for="sf-phone">Phone (optional)</label>
              <input class="input" id="sf-phone" name="phone" maxlength="30" placeholder="+233 …">
            </div>
            <div class="field">
              <label for="sf-staffid">Staff ID</label>
              <input class="input mono" id="sf-staffid" name="staffId" value="${esc(suggestedId)}" maxlength="20">
            </div>
            <div class="field">
              <label for="sf-role">Role <span class="text-red">*</span></label>
              <select class="select" id="sf-role" name="role" required>
                ${selectOptions(STAFF_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] })), 'library_staff', { placeholder: '' })}
              </select>
              <span class="hint" id="role-hint">${esc(ROLE_DESCRIPTIONS.library_staff)}</span>
            </div>
            <div class="field span-2">
              <label for="sf-password">Temporary password <span class="text-red">*</span></label>
              <input class="input" id="sf-password" name="password" type="text" required minlength="8" placeholder="At least 8 characters with letters and numbers">
              <span class="hint">Share this with the staff member in person. They can change it after signing in.</span>
            </div>
          </div>
          <div class="alert alert-info">${icon('info')}<div>Super Admin grants full control including library policy and staff accounts. Librarian manages the collection and circulation. Library Staff is limited to circulation.</div></div>
        </form>`,
      footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-save>${icon('shield')} Create account</button>`,
      onMount: ({ root, close }) => {
        const form = root.querySelector('#staff-form');
        const roleSelect = form.elements.role;
        roleSelect.addEventListener('change', () => {
          root.querySelector('#role-hint').textContent = ROLE_DESCRIPTIONS[roleSelect.value] || '';
        });
        root.querySelector('[data-cancel]').addEventListener('click', close);
        root.querySelector('[data-save]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const { valid, values } = validateForm(form, {
            fullName: { required: true, min: 3, label: 'Full name' },
            email: { required: true, validate: (v) => (isEmail(v) ? '' : 'Enter a valid email address.'), label: 'Email' },
            role: { required: true, label: 'Role' },
            password: { required: true, min: 8, label: 'Password' }
          });
          if (!valid) return;
          setButtonLoading(btn, true, 'Creating…');
          try {
            await createStaffAccount({
              fullName: values.fullName, email: values.email, phone: values.phone,
              role: values.role, staffId: values.staffId, password: values.password
            }, user);
            close();
            toast('Staff account created.', 'success');
            ctx.refresh();
          } catch (err) {
            toast(err.message, 'error');
            setButtonLoading(btn, false);
          }
        });
      }
    });
  }

  function openEditStaff(member) {
    openModal({
      title: 'Edit staff account',
      subtitle: member.email,
      body: `
        <form id="edit-staff" novalidate>
          <div class="form-grid">
            <div class="field span-2">
              <label for="es-name">Full name</label>
              <input class="input" id="es-name" name="fullName" value="${esc(member.fullName)}" required>
            </div>
            <div class="field">
              <label for="es-email">School email</label>
              <input class="input" id="es-email" name="email" type="email" value="${esc(member.email)}" required>
            </div>
            <div class="field">
              <label for="es-phone">Phone</label>
              <input class="input" id="es-phone" name="phone" value="${esc(member.phone || '')}">
            </div>
            <div class="field">
              <label for="es-staffid">Staff ID</label>
              <input class="input mono" id="es-staffid" name="staffId" value="${esc(member.staffId || '')}">
            </div>
            <div class="field">
              <label for="es-role">Role</label>
              <select class="select" id="es-role" name="role" ${member.id === user.uid ? 'disabled' : ''}>
                ${selectOptions(STAFF_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] })), member.role, { placeholder: '' })}
              </select>
              ${member.id === user.uid ? '<span class="hint">You cannot change your own role.</span>' : ''}
            </div>
          </div>
        </form>`,
      footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-save>${icon('save')} Save changes</button>`,
      onMount: ({ root, close }) => {
        const form = root.querySelector('#edit-staff');
        root.querySelector('[data-cancel]').addEventListener('click', close);
        root.querySelector('[data-save]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const { valid, values } = validateForm(form, {
            fullName: { required: true, min: 3, label: 'Full name' },
            email: { required: true, validate: (v) => (isEmail(v) ? '' : 'Enter a valid email address.'), label: 'Email' }
          });
          if (!valid) return;
          setButtonLoading(btn, true, 'Saving…');
          try {
            const patch = {
              fullName: values.fullName, email: values.email, phone: values.phone, staffId: values.staffId
            };
            if (member.id !== user.uid) patch.role = values.role;
            await updateStaffAccount(member.id, patch, user);
            close();
            toast('Staff account updated.', 'success');
            ctx.refresh();
          } catch (err) {
            toast(err.message, 'error');
            setButtonLoading(btn, false);
          }
        });
      }
    });
  }

  container.querySelector('#add-staff').addEventListener('click', openCreateStaff);
  container.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => {
    openEditStaff(staff.find((s) => s.id === btn.dataset.edit));
  }));
  container.querySelectorAll('[data-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
    const member = staff.find((s) => s.id === btn.dataset.toggle);
    const activating = member.active === false;
    const ok = await confirmDialog({
      title: activating ? 'Activate this account?' : 'Deactivate this account?',
      message: activating ? `${member.fullName} will be able to sign in again.` : `${member.fullName} will be signed out and cannot sign in until reactivated.`,
      confirmLabel: activating ? 'Activate' : 'Deactivate', danger: !activating
    });
    if (!ok) return;
    try { await setStaffActive(member.id, activating, user); toast('Account status updated.', 'success'); ctx.refresh(); }
    catch (err) { toast(err.message, 'error'); }
  }));
  container.querySelectorAll('[data-delete]').forEach((btn) => btn.addEventListener('click', async () => {
    const member = staff.find((s) => s.id === btn.dataset.delete);
    const ok = await confirmDialog({
      title: 'Remove this staff account?',
      message: `${member.fullName} (${member.email}) will lose access permanently. Their circulation history is kept for audit.`,
      confirmLabel: 'Remove account', danger: true,
      details: 'Deactivating is usually safer than removing an account.'
    });
    if (!ok) return;
    try { await deleteStaffAccount(member.id, user); toast('Staff account removed.', 'success'); ctx.refresh(); }
    catch (err) { toast(err.message, 'error'); }
  }));
  container.querySelector('#export-logs').addEventListener('click', () => {
    if (!logs.length) { toast('No audit entries to export.', 'warn'); return; }
    downloadCsv(logs.map((l) => ({
      When: formatDate(l.createdAt), Actor: l.actorName, Role: ROLE_LABELS[l.actorRole] || l.actorRole,
      Action: describeActivity(l.action), Entity: l.entityType, EntityId: l.entityId, Details: l.details
    })), `tss-audit-${new Date().toISOString().slice(0, 10)}.csv`);
    toast('Audit log exported.', 'success');
  });
}
