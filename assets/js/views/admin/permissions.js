/**
 * Staff permissions — the administrator page for granting or revoking individual
 * capabilities on top of a staff member's role defaults.
 *
 * The matrix is a UI affordance only: overrides are written by
 * `updateStaffPermissions` (a Cloud Function in Firebase mode), and Security
 * Rules still decide what the account may actually read or write.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { avatar, badge, confirmDialog, emptyState, openModal, setButtonLoading, toast } from '../../core/ui.js';
import { escapeHtml as esc, debounce } from '../../core/util.js';
import {
  can, PERMISSIONS, PERMISSION_CATALOG, PERMISSION_KEYS, ROLE_LABELS, defaultPermissions
} from '../../core/permissions.js';
import { updateStaffPermissions } from '../../services/admin.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Staff Permissions';
export const permission = 'staff.manage';

export async function render(container, ctx) {
  const user = ctx.user;
  if (!can(user, 'staff.manage')) {
    container.innerHTML = emptyState({
      iconName: 'shield',
      title: 'Administrators only',
      message: 'Only an administrator can change staff permissions.',
      action: `<a class="btn btn-primary" href="${pageHref('dashboard')}">Back to dashboard</a>`
    });
    return;
  }

  const staff = (await repo.list('staff', {}))
    .filter((member) => member.role !== 'student')
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
  const groups = [...new Set(PERMISSION_CATALOG.map((entry) => entry.group))];
  const state = { q: '' };

  const effectiveFor = (member, key) => {
    const overrides = member.permissionOverrides || {};
    if (Object.prototype.hasOwnProperty.call(overrides, key)) return overrides[key] === true;
    return defaultPermissions(member.role).includes(key);
  };
  const overrideCount = (member) => Object.keys(member.permissionOverrides || {}).length;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Staff permissions</h1>
        <p>Role defaults plus individual overrides. Administrator accounts always hold the full set.</p>
      </div>
      <div class="actions">
        <a class="btn btn-secondary" href="${pageHref('staff')}">${icon('users')} Staff accounts</a>
        <a class="btn btn-secondary" href="${pageHref('logs')}">${icon('activity')} Audit trail</a>
      </div>
    </div>

    <div class="alert alert-info mb-3">${icon('shield')}<div><strong>${PERMISSION_KEYS.length} permissions across ${groups.length} groups.</strong> A tick here changes what the console offers that person; Firestore rules and Cloud Functions independently re-check every request, so a permission alone never bypasses the approval workflow.</div></div>

    <div class="dashboard-grid">
      <div class="card">
        <div class="card-header">
          <h2>Staff accounts</h2>
          <div class="search-box" style="max-width:240px">
            ${icon('search')}
            <input class="input" id="perm-search" type="search" placeholder="Search staff…" aria-label="Search staff accounts">
          </div>
        </div>
        <div class="card-body tight" id="perm-list"></div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Permission catalogue</h2><span class="small muted">Grouped by area</span></div>
        <div class="card-body" style="max-height:640px;overflow:auto">
          ${groups.map((group) => `
            <div class="perm-group">
              <div class="perm-group-head"><h4>${esc(group)}</h4></div>
              ${PERMISSION_CATALOG.filter((entry) => entry.group === group).map((entry) => `
                <div class="perm-row">
                  <div>
                    <div class="strong" style="font-size:.82rem">${esc(entry.label)} ${entry.risky ? '<span class="perm-risky">high risk</span>' : ''}</div>
                    <span class="perm-desc">${esc(entry.description)}</span>
                  </div>
                </div>`).join('')}
            </div>`).join('')}
        </div>
      </div>
    </div>`;

  const list = container.querySelector('#perm-list');

  function renderList() {
    const query = state.q.toLowerCase();
    const rows = staff.filter((member) => !query
      || [member.fullName, member.email, member.staffId, ROLE_LABELS[member.role]]
        .filter(Boolean).some((value) => String(value).toLowerCase().includes(query)));

    if (!rows.length) {
      list.innerHTML = `<p class="small muted" style="padding:1rem">No staff account matches “${esc(state.q)}”.</p>`;
      return;
    }

    list.innerHTML = `
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Staff member</th><th>Role</th><th>Overrides</th><th>Effective</th><th class="actions"></th></tr></thead>
          <tbody>
            ${rows.map((member) => {
              const isAdmin = member.role === 'super_admin';
              const granted = PERMISSION_KEYS.filter((key) => effectiveFor(member, key)).length;
              const overrides = overrideCount(member);
              return `
                <tr>
                  <td>
                    <div class="row" style="gap:.6rem;align-items:center">
                      ${avatar(member.fullName, 'sm')}
                      <div style="min-width:0">
                        <span class="row-title">${esc(member.fullName)}${member.id === user.uid ? ' <span class="xs muted">(you)</span>' : ''}</span>
                        <span class="row-sub">${esc(member.staffId || '')} · ${esc(member.email || '')}</span>
                      </div>
                    </div>
                  </td>
                  <td>${badge(ROLE_LABELS[member.role] || member.role, member.role === 'super_admin' ? 'navy' : member.role === 'librarian' ? 'blue' : 'teal')}</td>
                  <td class="small">${isAdmin ? '—' : overrides ? `${overrides}` : '<span class="muted">None</span>'}</td>
                  <td class="small">${isAdmin ? 'All permissions' : `${granted} of ${PERMISSION_KEYS.length}`}</td>
                  <td class="actions">
                    ${isAdmin
                      ? '<span class="xs muted">Administrator</span>'
                      : `<button type="button" class="btn btn-secondary btn-sm" data-perms="${esc(member.id)}">${icon('key')} Manage</button>
                         ${overrides ? `<button type="button" class="btn btn-ghost btn-sm" data-reset="${esc(member.id)}">Reset</button>` : ''}`}
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;

    list.querySelectorAll('[data-perms]').forEach((btn) => {
      btn.addEventListener('click', () => openPermissions(staff.find((member) => member.id === btn.dataset.perms)));
    });
    list.querySelectorAll('[data-reset]').forEach((btn) => {
      btn.addEventListener('click', () => resetOverrides(staff.find((member) => member.id === btn.dataset.reset)));
    });
  }

  function openPermissions(member) {
    if (!member) return;
    const defaults = new Set(defaultPermissions(member.role));
    const overrides = member.permissionOverrides || {};
    const effective = (key) => (Object.prototype.hasOwnProperty.call(overrides, key)
      ? overrides[key] === true
      : defaults.has(key));

    const modal = openModal({
      title: `Permissions · ${member.fullName}`,
      subtitle: `${ROLE_LABELS[member.role] || member.role} · overrides apply immediately`,
      size: 'lg',
      body: `
        <div class="alert alert-warn">${icon('shield')}<div>Unticking a role default revokes it for this person only. High-risk permissions (approvals, appointments, settings) should be granted deliberately.</div></div>
        ${groups.map((group) => `
          <div class="perm-group">
            <div class="perm-group-head"><h4>${esc(group)}</h4></div>
            ${PERMISSION_CATALOG.filter((entry) => entry.group === group).map((entry) => `
              <div class="perm-row">
                <label>
                  <input type="checkbox" data-perm="${esc(entry.key)}" ${effective(entry.key) ? 'checked' : ''}>
                  <span>
                    <span class="strong">${esc(entry.label)} ${entry.risky ? '<span class="perm-risky">high risk</span>' : ''}</span>
                    <span class="perm-desc">${esc(entry.description)}</span>
                  </span>
                </label>
              </div>`).join('')}
          </div>`).join('')}
        <div class="row-between mt-2">
          <button type="button" class="btn btn-ghost btn-sm" id="perm-defaults">Reset to role defaults</button>
          <span class="small muted" id="perm-count"></span>
        </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="perm-save">Save permissions</button>`
    });
    modal.root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', modal.close));

    const boxes = Array.from(modal.root.querySelectorAll('[data-perm]'));
    const counter = modal.root.querySelector('#perm-count');
    const updateCount = () => {
      counter.textContent = `${boxes.filter((box) => box.checked).length} of ${boxes.length} granted`;
    };
    boxes.forEach((box) => box.addEventListener('change', updateCount));
    updateCount();

    modal.root.querySelector('#perm-defaults').addEventListener('click', () => {
      boxes.forEach((box) => { box.checked = defaults.has(box.dataset.perm); });
      updateCount();
    });

    modal.root.querySelector('#perm-save').addEventListener('click', async (e) => {
      const button = e.currentTarget;
      const map = {};
      for (const box of boxes) {
        const key = box.dataset.perm;
        if (box.checked !== defaults.has(key)) map[key] = box.checked;
      }
      setButtonLoading(button, true, 'Saving…');
      try {
        await updateStaffPermissions(member.id, map, user);
        modal.close();
        toast(`Permissions updated for ${member.fullName}.`, 'success');
        ctx.refresh();
      } catch (err) {
        toast(err.message, 'error');
        setButtonLoading(button, false);
      }
    });
  }

  async function resetOverrides(member) {
    if (!member) return;
    const ok = await confirmDialog({
      title: `Reset ${member.fullName} to role defaults?`,
      message: `All ${overrideCount(member)} individual permissions will be removed. They keep the ${ROLE_LABELS[member.role]} defaults.`,
      confirmLabel: 'Reset permissions'
    });
    if (!ok) return;
    try {
      await updateStaffPermissions(member.id, {}, user);
      toast('Permissions reset to role defaults.', 'success');
      ctx.refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  container.querySelector('#perm-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value.trim();
    renderList();
  }, 180));

  renderList();
  void PERMISSIONS;
}
