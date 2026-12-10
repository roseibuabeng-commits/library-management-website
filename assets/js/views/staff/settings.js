/**
 * System settings — school identity, borrowing policy, notifications, digital
 * library defaults, account security and backup/recovery guidance.
 */
import { icon } from '../../core/icons.js';
import { auth } from '../../core/auth.js';
import { isDemoMode, resetDemoData, exportSnapshot, repo, getBackend } from '../../core/db.js';
import { toast, validateForm, setButtonLoading, confirmDialog, badge } from '../../core/ui.js';
import { escapeHtml as esc, downloadBlob, formatDate, num } from '../../core/util.js';
import { can } from '../../core/permissions.js';
import { getSettings, saveSettings, policyFromSettings } from '../../services/settings.js';
import { logActivity } from '../../services/activity.js';
import { requestBrowserNotifications, browserNotificationPermission } from '../../services/notifications.js';

export const title = 'System Settings';
export const permission = 'settings.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const canManage = can(user, 'settings.manage');
  const settings = await getSettings(true);
  const policy = policyFromSettings(settings);
  const disabled = canManage ? '' : 'disabled';
  const permission = browserNotificationPermission();

  const field = (name, label, value, opts = {}) => `
    <div class="field ${opts.span ? 'span-2' : ''}">
      <label for="set-${name}">${esc(label)}</label>
      <input class="input" id="set-${name}" name="${name}" type="${opts.type || 'text'}" value="${esc(value ?? '')}"
        ${opts.min != null ? `min="${opts.min}"` : ''} ${opts.max != null ? `max="${opts.max}"` : ''} ${disabled}>
      ${opts.hint ? `<span class="hint">${esc(opts.hint)}</span>` : ''}
    </div>`;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>System settings</h1>
        <p>Library policy and school information. ${canManage ? 'Changes take effect immediately.' : 'Only a Super Admin can change these values.'}</p>
      </div>
      <div class="actions">
        ${canManage ? '' : `<span class="badge badge-amber">Read only · ${esc('Super Admin required')}</span>`}
      </div>
    </div>

    <div class="dashboard-grid equal">
      <div class="stack">
        <form class="card" id="identity-form">
          <div class="card-header"><h2>School &amp; library identity</h2><span class="small muted">Shown on portals and printed reports</span></div>
          <div class="card-body">
            <div class="form-grid">
              ${field('schoolName', 'School name', settings.schoolName)}
              ${field('libraryName', 'Library name', settings.libraryName)}
              ${field('motto', 'School motto', settings.motto, { span: true })}
              ${field('address', 'Address', settings.address, { span: true })}
              ${field('phone', 'Phone', settings.phone)}
              ${field('email', 'Library email', settings.email)}
              ${field('academicYear', 'Academic year', settings.academicYear)}
              ${field('weeklyOpeningHours', 'Opening hours', settings.weeklyOpeningHours, { span: true })}
            </div>
            <button type="submit" class="btn btn-primary" ${disabled}>${icon('save')} Save school information</button>
          </div>
        </form>

        <form class="card" id="policy-form">
          <div class="card-header"><h2>Borrowing &amp; reservation policy</h2><span class="small muted">Applied to every new loan</span></div>
          <div class="card-body">
            <div class="form-grid">
              ${field('maxBooksPerStudent', 'Maximum books per student', settings.maxBooksPerStudent, { type: 'number', min: 1, max: 10 })}
              ${field('loanDurationDays', 'Loan duration (days)', settings.loanDurationDays, { type: 'number', min: 1, max: 90 })}
              ${field('maxRenewals', 'Renewals allowed', settings.maxRenewals, { type: 'number', min: 0, max: 5 })}
              ${field('renewalExtensionDays', 'Renewal extension (days)', settings.renewalExtensionDays, { type: 'number', min: 1, max: 60 })}
              ${field('reservationLimit', 'Reservations per student', settings.reservationLimit, { type: 'number', min: 1, max: 10 })}
              ${field('reservationHoldDays', 'Hold period (days)', settings.reservationHoldDays, { type: 'number', min: 1, max: 14 })}
            </div>
            <label class="checkbox mb-2">
              <input type="checkbox" name="blockOverdueBorrowers" ${settings.blockOverdueBorrowers ? 'checked' : ''} ${disabled}>
              <span>Block borrowing while a student has overdue books</span>
            </label>
            <label class="checkbox mb-2">
              <input type="checkbox" name="allowStudentSelfRegistration" ${settings.allowStudentSelfRegistration ? 'checked' : ''} ${disabled}>
              <span>Allow students to register themselves in the student portal</span>
            </label>
            <label class="checkbox mb-3">
              <input type="checkbox" name="requireStaffApprovalForStudents" ${settings.requireStaffApprovalForStudents ? 'checked' : ''} ${disabled}>
              <span>Require staff approval before a self-registered student can borrow</span>
            </label>
            <div class="alert alert-info mb-3">${icon('info')}<div>Current policy: <strong>${policy.maxBooksPerStudent} books</strong> for <strong>${policy.loanDurationDays} days</strong>, ${policy.maxRenewals} renewal(s) of ${policy.renewalExtensionDays} days, ${policy.reservationLimit} reservations per student with a ${policy.reservationHoldDays}-day hold.</div></div>
            <button type="submit" class="btn btn-primary" ${disabled}>${icon('save')} Save policy</button>
          </div>
        </form>

        <form class="card" id="digital-form">
          <div class="card-header"><h2>Digital library defaults</h2></div>
          <div class="card-body">
            <div class="form-grid">
              ${field('digitalMaxFileSizeMb', 'Maximum PDF size (MB)', settings.digitalMaxFileSizeMb, { type: 'number', min: 1, max: 100 })}
            </div>
            <label class="checkbox mb-3">
              <input type="checkbox" name="digitalAllowDownloadDefault" ${settings.digitalAllowDownloadDefault ? 'checked' : ''} ${disabled}>
              <span>Allow downloads by default for new resources</span>
            </label>
            <button type="submit" class="btn btn-primary" ${disabled}>${icon('save')} Save digital defaults</button>
          </div>
        </form>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>Data &amp; environment</h2></div>
          <div class="card-body stack" style="gap:.9rem">
            <div class="row-between">
              <span class="small muted">Storage mode</span>
              ${isDemoMode ? badge('Offline demo (IndexedDB)', 'amber') : badge('Firebase · live', 'green')}
            </div>
            <div class="row-between">
              <span class="small muted">Firebase project</span>
              <span class="mono small">tss-library-management-s</span>
            </div>
            <div class="row-between">
              <span class="small muted">Settings last updated</span>
              <span class="small">${esc(settings.updatedAt ? formatDate(settings.updatedAt) : 'not yet')}</span>
            </div>
            ${isDemoMode ? `
              <div class="divider" style="margin:.2rem 0"></div>
              <p class="small muted" style="margin:0">Demo data lives in this browser. Connect the Firebase project in <span class="mono">assets/js/firebase-config.js</span> to switch to a live, shared database.</p>
              <button type="button" class="btn btn-secondary btn-block" id="export-snapshot">${icon('download')} Export data snapshot (JSON)</button>
              <button type="button" class="btn btn-danger-soft btn-block" id="reset-demo">${icon('refresh')} Reset demo data</button>
            ` : `
              <div class="alert alert-info">${icon('shield')}<div>Production data is protected by Firestore and Storage Security Rules. Use scheduled Firestore exports for backup (see the deployment guide).</div></div>
            `}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Notifications &amp; alerts</h2></div>
          <div class="card-body">
            <div class="row-between mb-2">
              <div>
                <div class="strong small">Desktop notifications</div>
                <div class="xs muted">${permission === 'granted' ? 'Enabled on this device' : permission === 'denied' ? 'Blocked by the browser' : 'Not enabled yet'}</div>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="enable-push" ${permission === 'granted' ? 'disabled' : ''}>${icon('bell')} ${permission === 'granted' ? 'Enabled' : 'Enable'}</button>
            </div>
            <div class="divider" style="margin:.6rem 0"></div>
            <div class="row-between">
              <div>
                <div class="strong small">Overdue reminder window</div>
                <div class="xs muted">Remind students this many days before the due date</div>
              </div>
              <span class="strong">${num(settings.notifyOverdueDaysBefore)} days</span>
            </div>
            <p class="hint mt-2 mb-0">Reminders are sent from the circulation desk with “Send due &amp; overdue reminders”. Each loan receives at most one reminder per day.</p>
          </div>
        </div>

        <form class="card" id="password-form">
          <div class="card-header"><h2>Your account</h2></div>
          <div class="card-body">
            <dl class="detail-list compact mb-2">
              <dt>Name</dt><dd>${esc(user.name)}</dd>
              <dt>Email</dt><dd>${esc(user.email)}</dd>
              <dt>Role</dt><dd>${esc(user.role.replace('_', ' '))}</dd>
            </dl>
            <div class="field">
              <label for="current-password">Current password</label>
              <input class="input" id="current-password" name="currentPassword" type="password" autocomplete="current-password">
            </div>
            <div class="field">
              <label for="new-password">New password</label>
              <input class="input" id="new-password" name="newPassword" type="password" autocomplete="new-password" minlength="8">
              <span class="hint">At least 8 characters with letters and numbers.</span>
            </div>
            <div class="field">
              <label for="confirm-password">Confirm new password</label>
              <input class="input" id="confirm-password" name="confirmPassword" type="password" autocomplete="new-password">
            </div>
            <button type="submit" class="btn btn-secondary btn-block">${icon('key')} Change password</button>
          </div>
        </form>

        <div class="card">
          <div class="card-header"><h2>Backup &amp; recovery guidance</h2></div>
          <div class="card-body">
            <ol class="small" style="padding-left:1.1rem;color:var(--ink-600);line-height:1.7;margin:0">
              <li><strong>Automatic:</strong> enable daily Firestore exports with Cloud Scheduler (<span class="mono">gcloud firestore export</span>).</li>
              <li><strong>Before stock-taking:</strong> export a JSON/CSV snapshot from Reports for reconciliation.</li>
              <li><strong>Recovery:</strong> import a Firestore export into a clean project, then point <span class="mono">firebase-config.js</span> at it.</li>
              <li><strong>Never</strong> store the service-account key in this repository; keep it in a secret manager.</li>
            </ol>
            <a class="btn btn-secondary btn-block mt-2" href="/docs/DEPLOYMENT.md" target="_blank" rel="noopener">${icon('fileText')} Open deployment guide</a>
          </div>
        </div>
      </div>
    </div>
  `;

  /* ------------------------------------------------------------ handlers */
  async function saveSection(form, values, message) {
    const btn = form.querySelector('button[type=submit]');
    setButtonLoading(btn, true, 'Saving…');
    try {
      const patch = {};
      for (const [key, value] of Object.entries(values)) {
        if (value === undefined) continue;
        patch[key] = typeof value === 'string' ? value.trim() : value;
      }
      await saveSettings(patch, user);
      await logActivity({
        actor: user, action: 'settings.update', entityType: 'settings', entityId: 'library',
        details: `Updated ${message.toLowerCase()}`
      });
      toast(message, 'success');
      ctx.refresh();
    } catch (err) {
      toast(err.message, 'error');
      setButtonLoading(btn, false);
    }
  }

  container.querySelector('#identity-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const { valid, values } = validateForm(form, {
      schoolName: { required: true, label: 'School name' },
      libraryName: { required: true, label: 'Library name' }
    });
    if (!valid) return;
    saveSection(form, values, 'School information saved.');
  });

  container.querySelector('#policy-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const { valid, values } = validateForm(form, {
      maxBooksPerStudent: { required: true, validate: (v) => (num(v) >= 1 && num(v) <= 10 ? '' : 'Choose between 1 and 10 books.'), label: 'Maximum books' },
      loanDurationDays: { required: true, validate: (v) => (num(v) >= 1 && num(v) <= 90 ? '' : 'Choose between 1 and 90 days.'), label: 'Loan duration' },
      reservationLimit: { required: true, validate: (v) => (num(v) >= 1 && num(v) <= 10 ? '' : 'Choose between 1 and 10 reservations.'), label: 'Reservation limit' }
    });
    if (!valid) return;
    saveSection(form, {
      ...values,
      maxBooksPerStudent: num(values.maxBooksPerStudent),
      loanDurationDays: num(values.loanDurationDays),
      maxRenewals: num(values.maxRenewals),
      renewalExtensionDays: num(values.renewalExtensionDays),
      reservationLimit: num(values.reservationLimit),
      reservationHoldDays: num(values.reservationHoldDays)
    }, 'Borrowing policy saved.');
  });

  container.querySelector('#digital-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    saveSection(form, {
      digitalMaxFileSizeMb: num(form.elements.digitalMaxFileSizeMb.value, 25),
      digitalAllowDownloadDefault: form.elements.digitalAllowDownloadDefault.checked
    }, 'Digital library defaults saved.');
  });

  container.querySelector('#password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const { valid, values } = validateForm(form, {
      currentPassword: { required: true, label: 'Current password' },
      newPassword: { required: true, min: 8, label: 'New password' },
      confirmPassword: {
        required: true,
        validate: (v, all) => (v !== all.newPassword ? 'The two passwords do not match.' : '')
      }
    });
    if (!valid) return;
    const btn = form.querySelector('button[type=submit]');
    setButtonLoading(btn, true, 'Updating…');
    try {
      await auth.changePassword(values.currentPassword, values.newPassword);
      form.reset();
      toast('Your password has been changed.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
    setButtonLoading(btn, false);
  });

  container.querySelector('#enable-push')?.addEventListener('click', async () => {
    const result = await requestBrowserNotifications();
    toast(result.granted ? 'Desktop notifications enabled.' : result.reason, result.granted ? 'success' : 'warn');
    if (result.granted) ctx.refresh();
  });

  container.querySelector('#export-snapshot')?.addEventListener('click', async () => {
    try {
      const snapshot = await exportSnapshot();
      downloadBlob(JSON.stringify(snapshot, null, 2), `tss-library-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
      toast('Snapshot downloaded. Store it somewhere safe.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  container.querySelector('#reset-demo')?.addEventListener('click', async () => {
    const first = await confirmDialog({
      title: 'Reset all demo data?',
      message: 'Every book, loan, reservation and account created in this browser will be replaced with the original demo dataset.',
      confirmLabel: 'Continue', danger: true
    });
    if (!first) return;
    const second = await confirmDialog({
      title: 'This cannot be undone',
      message: 'Click “Reset demo data” to confirm. You will be signed out and the demo accounts will be restored.',
      confirmLabel: 'Reset demo data', danger: true
    });
    if (!second) return;
    try {
      await resetDemoData();
      await auth.signOut();
      window.location.href = '/staff/login.html';
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
