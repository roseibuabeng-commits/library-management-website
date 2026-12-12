/**
 * My Profile — the signed-in member of staff maintains their own name, phone
 * number and password. Role, permissions and activation are shown read-only:
 * only an administrator can change them.
 */
import { icon } from '../../core/icons.js';
import { auth } from '../../core/auth.js';
import { repo } from '../../core/db.js';
import { avatar, toast, setButtonLoading, openModal } from '../../core/ui.js';
import { escapeHtml as esc, formatDateTime, now } from '../../core/util.js';
import { can, PERMISSION_KEYS, PERMISSION_CATALOG, ROLE_DESCRIPTIONS, ROLE_LABELS } from '../../core/permissions.js';
import { pageHref } from '../../portal/links.js';
import { logActivity } from '../../services/activity.js';

export const title = 'My Profile';
export const permission = 'profile.edit';

export async function render(container, ctx) {
  const user = ctx.user;
  const isAdmin = user.role === 'super_admin';
  let record = null;
  try {
    record = await repo.get('staff', user.uid);
  } catch {
    record = null;
  }
  const profile = record || {
    fullName: user.fullName || user.name || '', email: user.email || '', phone: user.phone || '',
    staffId: user.staffId || '', role: user.role, active: user.active !== false,
    createdAt: user.createdAt || null, lastLoginAt: user.lastLoginAt || null
  };
  const granted = PERMISSION_CATALOG.filter((entry) => can(user, entry.key));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>My profile</h1>
        <p>Your account details, sign-in security and the permissions attached to your role.</p>
      </div>
      <div class="actions">
        ${isAdmin ? `<a class="btn btn-secondary" href="${pageHref('settings')}">${icon('settings')} System settings</a>` : ''}
      </div>
    </div>

    <div class="profile-grid">
      <div class="card">
        <div class="card-header"><h2>Account details</h2><span class="badge ${isAdmin ? 'badge-teal' : 'badge-blue'} no-dot">${esc(ROLE_LABELS[profile.role] || profile.role)}</span></div>
        <div class="card-body">
          <div class="profile-head">
            ${avatar(profile.fullName || user.email || 'TSS', 'lg')}
            <div style="min-width:0">
              <div class="profile-name">${esc(profile.fullName || 'Unnamed account')}</div>
              <div class="small muted">${esc(profile.email || '')}</div>
              <div class="small muted">${esc(profile.staffId || 'Staff ID not recorded')}</div>
            </div>
          </div>
          <dl class="detail-list compact mt-2">
            <dt>Role</dt><dd>${esc(ROLE_LABELS[profile.role] || profile.role)} — ${esc(ROLE_DESCRIPTIONS[profile.role] || '')}</dd>
            <dt>Account status</dt><dd>${profile.active === false ? '<span class="badge badge-red">Deactivated</span>' : '<span class="badge badge-green">Active</span>'}</dd>
            <dt>Account created</dt><dd>${profile.createdAt ? esc(formatDateTime(profile.createdAt)) : 'Not recorded'}</dd>
            <dt>Last sign-in</dt><dd>${profile.lastLoginAt ? esc(formatDateTime(profile.lastLoginAt)) : 'This session'}</dd>
          </dl>
          <p class="hint mt-2">Your role and permissions are managed by an administrator. If something is wrong, speak to an administrator rather than creating another account.</p>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Contact details</h2><span class="small muted">Visible to library staff</span></div>
        <div class="card-body">
          <form id="profile-form" novalidate>
            <div class="field">
              <label for="profile-name">Full name</label>
              <input class="input" id="profile-name" name="fullName" value="${esc(profile.fullName || '')}" required minlength="3" maxlength="120" autocomplete="name">
            </div>
            <div class="field">
              <label for="profile-phone">Phone number</label>
              <input class="input" id="profile-phone" name="phone" type="tel" value="${esc(profile.phone || '')}" autocomplete="tel" placeholder="+233 …">
              <span class="hint">Optional. Used by the library if it needs to reach you.</span>
            </div>
            <div class="field">
              <label for="profile-email">Email address</label>
              <input class="input" id="profile-email" value="${esc(profile.email || '')}" disabled>
              <span class="hint">The sign-in address can only be changed by an administrator.</span>
            </div>
            <div data-error-slot hidden></div>
            <button type="submit" class="btn btn-primary" id="profile-save">${icon('save')} Save my details</button>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2>Password &amp; security</h2></div>
        <div class="card-body">
          <p class="small muted" style="margin-top:0">Change the password you use to sign in. You will need your current password.</p>
          <form id="password-form" novalidate>
            <div class="field">
              <label for="current-password">Current password</label>
              <input class="input" id="current-password" name="current" type="password" autocomplete="current-password" required>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="new-password">New password</label>
                <input class="input" id="new-password" name="next" type="password" autocomplete="new-password" required minlength="8">
                <span class="hint">At least 8 characters.</span>
              </div>
              <div class="field">
                <label for="confirm-password">Confirm new password</label>
                <input class="input" id="confirm-password" name="confirm" type="password" autocomplete="new-password" required>
              </div>
            </div>
            <div data-error-slot hidden></div>
            <button type="submit" class="btn btn-secondary" id="password-save">${icon('key')} Change password</button>
          </form>
          <div class="divider"></div>
          <p class="hint" style="margin:0">This offline system keeps your password in this computer's local database. If you forget it, ask an administrator to reset it from Staff Management. Your own password can be changed above.</p>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2>My permissions</h2><span class="small muted">${granted.length} of ${PERMISSION_KEYS.length}</span></div>
        <div class="card-body tight">
          ${granted.length ? `<ul class="permission-list">${granted.map((entry) => `<li>${icon('checkCircle')}<div><strong>${esc(entry.label)}</strong><span>${esc(entry.description)}</span></div></li>`).join('')}</ul>`
            : '<p class="small muted" style="padding:1rem">No extra permissions are attached to this account.</p>'}
        </div>
      </div>
    </div>`;

  const showError = (form, message) => {
    const slot = form.querySelector('[data-error-slot]');
    if (!slot) return;
    slot.hidden = !message;
    slot.innerHTML = message ? `<div class="alert alert-error">${icon('alert')}<div>${esc(message)}</div></div>` : '';
  };

  container.querySelector('#profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    showError(form, '');
    const fullName = form.elements.fullName.value.trim();
    const phone = form.elements.phone.value.trim();
    if (fullName.length < 3) return showError(form, 'Enter your full name.');
    if (phone && !/^[+0-9 ()-]{7,20}$/.test(phone)) return showError(form, 'Enter a valid phone number, or leave it blank.');
    const button = container.querySelector('#profile-save');
    setButtonLoading(button, true, 'Saving…');
    try {
      await repo.update('staff', user.uid, { fullName, phone, updatedAt: now() });
      await logActivity({ actor: user, action: 'staff.update', entityType: 'staff', entityId: user.uid, details: 'Updated own profile details' }).catch(() => {});
      await auth.refreshUser();
      toast('Your details were saved.', 'success');
      ctx.refresh();
    } catch (err) {
      showError(form, err.message || 'Your details could not be saved.');
      setButtonLoading(button, false);
    }
  });

  container.querySelector('#password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    showError(form, '');
    const current = form.elements.current.value;
    const next = form.elements.next.value;
    const confirm = form.elements.confirm.value;
    if (!current) return showError(form, 'Enter your current password.');
    if (next.length < 8) return showError(form, 'Choose a new password with at least 8 characters.');
    if (next === current) return showError(form, 'Choose a password you have not used before.');
    if (next !== confirm) return showError(form, 'The two new passwords do not match.');
    const button = container.querySelector('#password-save');
    setButtonLoading(button, true, 'Updating…');
    try {
      await auth.changePassword(current, next);
      form.reset();
      openModal({
        title: 'Password changed',
        body: '<div class="alert alert-success">Your password has been updated. Use it the next time you sign in. Other devices stay signed in until their session ends.</div>',
        footer: '<button type="button" class="btn btn-primary" data-close>Done</button>',
        onMount: ({ root, close }) => {
          root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', close));
        }
      });
    } catch (err) {
      showError(form, err.message || 'The password could not be changed.');
    }
    setButtonLoading(button, false);
  });
}
