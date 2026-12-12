/**
 * Settings — the administrative information centre.
 *
 * Tabs: School · System · Policies · Accounts · Approvals · Support.
 * Sensitive configuration (keys, credentials, service accounts) is never shown
 * here: the page reports status only.
 */
import { icon } from '../../core/icons.js';
import { auth } from '../../core/auth.js';
import { isDemoMode, resetDemoData, exportSnapshot, repo } from '../../core/db.js';
import { toast, validateForm, setButtonLoading, confirmDialog, badge, openModal } from '../../core/ui.js';
import { escapeHtml as esc, downloadBlob, formatDateTime, num, formatNumber } from '../../core/util.js';
import { can, isAdministrator, PERMISSION_KEYS, PERMISSION_CATALOG, ROLE_LABELS } from '../../core/permissions.js';
import { getSettings, saveSettings, policyFromSettings, DEFAULT_SETTINGS } from '../../services/settings.js';
import { submitChange } from '../../services/approvals.js';
import { listTickets, ticketCounts } from '../../services/support.js';
import { requestBrowserNotifications, browserNotificationPermission } from '../../services/notifications.js';
import { listAppointments } from '../../services/admin.js';
import { ticketFormHtml, wireTicketForm, ticketsTable, openTicketDetail } from '../../portal/support.js';
import { hasFirebaseConfig } from '../../firebase-config.js';
import { pageHref } from '../../portal/links.js';

export const title = 'System Settings';
export const permission = 'settings.view';

const APP_VERSION = '2.0.0';
const BACKUP_KEY = 'tss.lastBackupAt';

const TABS = [
  { id: 'school', label: 'School information', icon: 'building' },
  { id: 'system', label: 'System status', icon: 'activity' },
  { id: 'policies', label: 'Library policies', icon: 'clipboard' },
  { id: 'accounts', label: 'Accounts & security', icon: 'lock' },
  { id: 'approvals', label: 'Approvals', icon: 'checkCircle' },
  { id: 'support', label: 'Help & support', icon: 'help' }
];

export async function render(container, ctx) {
  const user = ctx.user;
  const canManage = can(user, 'settings.manage');
  const settings = await getSettings(true);
  const state = { tab: ctx.query.get('tab') || 'school' };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Settings</h1>
        <p>School identity, library policy, accounts, approvals and support — everything the administrator needs in one place.</p>
      </div>
      <div class="actions">
        ${canManage
          ? badge('Administrator access', 'green')
          : badge('Read only · request changes', 'amber')}
      </div>
    </div>

    <div class="tabs mb-3" id="settings-tabs" style="flex-wrap:wrap">
      ${TABS.map((tab) => `<button type="button" class="tab ${tab.id === state.tab ? 'is-active' : ''}" data-tab="${tab.id}">${icon(tab.icon)} ${esc(tab.label)}</button>`).join('')}
    </div>
    <div id="settings-panel"></div>
  `;

  const panel = container.querySelector('#settings-panel');

  async function applySettings(patch, message) {
    if (canManage) {
      await saveSettings(patch, user);
      toast(message, 'success');
      ctx.refresh();
      return;
    }
    if (!can(user, 'approvals.submit')) throw new Error('You do not have permission to change settings.');
    const reason = await askReason();
    if (!reason) return;
    const outcome = await submitChange({
      type: 'settings.update',
      targetLabel: 'Library settings',
      before: Object.fromEntries(Object.keys(patch).map((key) => [key, settings[key]])),
      proposed: { patch },
      reason,
      actor: user
    });
    toast(outcome.applied
      ? message
      : 'Settings change submitted for administrator approval.', outcome.applied ? 'success' : 'info');
    if (outcome.applied) ctx.refresh();
  }

  function askReason() {
    return new Promise((resolve) => {
      const modal = openModal({
        title: 'Why is this change needed?',
        body: `<div class="field"><label for="settings-reason">Reason *</label>
          <textarea class="textarea" id="settings-reason" rows="3" placeholder="An administrator will review this before it takes effect."></textarea></div>`,
        footer: '<button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" id="reason-send">Submit for approval</button>'
      });
      modal.root.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { modal.close(); resolve(''); }));
      modal.root.querySelector('#reason-send').addEventListener('click', () => {
        const value = modal.root.querySelector('#settings-reason').value.trim();
        modal.close();
        resolve(value);
      });
    });
  }

  /* --------------------------------------------------------------- SCHOOL */
  async function renderSchool() {
    const shelves = await repo.list('shelves', {}).catch(() => []);
    const f = (name, label, value, opts = {}) => `
      <div class="field ${opts.span ? 'span-2' : ''}">
        <label for="set-${name}">${esc(label)}</label>
        <input class="input" id="set-${name}" name="${name}" type="${opts.type || 'text'}" value="${esc(value ?? '')}" ${opts.placeholder ? `placeholder="${esc(opts.placeholder)}"` : ''} ${canManage ? '' : 'disabled'}>
        ${opts.hint ? `<span class="hint">${esc(opts.hint)}</span>` : ''}
      </div>`;

    panel.innerHTML = `
      <form class="card" id="school-form">
        <div class="card-header"><h2>School &amp; library identity</h2><span class="small muted">Shown on both portals, printed reports and receipts</span></div>
        <div class="card-body">
          ${!settings.librarianName && !settings.address && !settings.weeklyOpeningHours ? `
            <div class="alert alert-info" style="margin-bottom:1rem">${icon('info')}<div><strong>Library information has not been entered yet.</strong> Complete the school, library and contact details below and save them. Nothing is filled in for you.</div></div>` : ''}
          <div class="form-grid">
            ${f('schoolName', 'School name', settings.schoolName)}
            ${f('libraryName', 'Library name', settings.libraryName)}
            ${f('librarianName', 'Librarian’s name', settings.librarianName, { hint: 'Entered by the school; leave blank if the post is vacant.' })}
            ${f('shelfCount', 'Number of shelves', settings.shelfCount ?? '', { type: 'number', hint: 'The manual count. The Shelves page shows the shelves actually recorded.' })}
            ${f('motto', 'School motto', settings.motto, { span: true })}
            ${f('address', 'Library location / address', settings.address, { span: true })}
            ${f('phone', 'Library contact number', settings.phone)}
            ${f('email', 'Official library email', settings.email, { type: 'email', placeholder: 'tsslibrarymanagement@gmail.com' })}
            ${f('academicYear', 'Academic year', settings.academicYear)}
            ${f('weeklyOpeningHours', 'Library opening hours', settings.weeklyOpeningHours, { hint: 'e.g. Monday – Friday 8:00 am – 5:00 pm.' })}
            <div class="field span-2">
              <label for="set-libraryNotes">Other library information</label>
              <textarea class="textarea" id="set-libraryNotes" name="libraryNotes" rows="3" ${canManage ? '' : 'disabled'} placeholder="Reading-room rules, membership notes, holiday arrangements…">${esc(settings.libraryNotes || '')}</textarea>
              <span class="hint">Free text shown in the staff and student portals. Shelf names and descriptions are edited on the <a href="${pageHref('shelves')}">Library Shelves</a> page.</span>
            </div>
          </div>
          <div class="row-between mt-2" style="gap:.5rem;flex-wrap:wrap">
            <span class="hint">Contact details appear on the public site footer and printed reports.</span>
            <button type="submit" class="btn btn-primary" ${canManage ? '' : 'disabled'}>${icon('save')} ${canManage ? 'Save school information' : 'Administrator only'}</button>
          </div>
          <div class="divider"></div>
          <h3 class="small" style="font-weight:700;margin:0 0 .5rem">Public homepage</h3>
          <p class="hint" style="margin:0 0 .75rem">These appear on the open website (no sign-in). Do not put personal data here.</p>
          <label class="checkbox"><input type="checkbox" name="publicStatistics" ${settings.publicStatistics !== false ? 'checked' : ''} ${canManage ? '' : 'disabled'}> <span>Publish live catalogue counters (titles, copies, copies on shelf, subjects)</span></label>
          <div class="field mt-1">
            <label for="set-publicAnnouncement">Public announcement</label>
            <textarea class="textarea" id="set-publicAnnouncement" name="publicAnnouncement" rows="3" ${canManage ? '' : 'disabled'} placeholder="Opening-hours notice, holiday closure, exam-week arrangements…">${esc(settings.publicAnnouncement || '')}</textarea>
            <span class="hint">Shown as a notice on the homepage. Leave blank to hide the notice.</span>
          </div>
        </div>
      </form>

      <div class="card mt-3">
        <div class="card-header">
          <h2>Shelf names &amp; descriptions</h2>
          <a class="link small" href="${pageHref('shelves')}">Manage shelves</a>
        </div>
        <div class="card-body tight">
          <p class="hint" style="padding:.75rem 1rem 0">These are the shelves recorded in the catalogue. Rename a shelf or change its description and exact location on the Library Shelves page; the count above is the administrator's manual figure.</p>
          ${shelves.length ? `<div class="table-wrap"><table class="table table-compact">
            <thead><tr><th>Shelf</th><th>Code</th><th>Description</th><th>Exact location</th></tr></thead>
            <tbody>${shelves.map((shelf) => `<tr>
              <td class="strong">${esc(shelf.name)}</td>
              <td class="mono small">${esc(shelf.code || '')}</td>
              <td class="small">${esc(shelf.description || 'No description')}</td>
              <td class="small">${esc(shelf.location || 'Not recorded')}</td>
            </tr>`).join('')}</tbody>
          </table></div>` : `<p class="small muted" style="padding:.5rem 1rem 1rem">No shelves have been recorded yet. Add them on the Library Shelves page.</p>`}
        </div>
      </div>

      <div class="card mt-3">
        <div class="card-header"><h2>Library policies at a glance</h2><a class="link" href="#" data-tab-link="policies">Edit policies</a></div>
        <div class="card-body">
          <dl class="detail-list">
            <dt>Borrowing limit</dt><dd>${settings.maxBooksPerStudent} books per student</dd>
            <dt>Loan period</dt><dd>${settings.loanDurationDays} days, ${settings.maxRenewals} renewal${Number(settings.maxRenewals) === 1 ? '' : 's'} of ${settings.renewalExtensionDays} days</dd>
            <dt>Reservations</dt><dd>${settings.reservationLimit} at a time, held for ${settings.reservationHoldDays} days</dd>
            <dt>Overdue borrowers</dt><dd>${settings.blockOverdueBorrowers ? 'Blocked from borrowing until cleared' : 'Allowed to borrow with a warning'}</dd>
            <dt>Self-registration</dt><dd>${settings.allowStudentSelfRegistration ? 'Open to students' : 'Closed — staff create accounts'}</dd>
          </dl>
        </div>
      </div>`;

    panel.querySelector('#school-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const values = Object.fromEntries(new FormData(form).entries());
      const shelfCount = values.shelfCount === '' ? null : num(values.shelfCount);
      if (shelfCount !== null && (!Number.isFinite(shelfCount) || shelfCount < 0)) {
        toast('Enter the number of shelves as a whole number, or leave it blank.', 'error');
        return;
      }
      try {
        await applySettings({
          schoolName: values.schoolName,
          libraryName: values.libraryName,
          librarianName: (values.librarianName || '').trim(),
          shelfCount,
          libraryNotes: (values.libraryNotes || '').trim(),
          motto: values.motto,
          address: values.address,
          phone: values.phone,
          email: values.email,
          academicYear: values.academicYear,
          weeklyOpeningHours: values.weeklyOpeningHours,
          publicStatistics: form.elements.publicStatistics.checked,
          publicAnnouncement: (values.publicAnnouncement || '').trim()
        }, 'School information saved.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    panel.querySelector('[data-tab-link]')?.addEventListener('click', (e) => {
      e.preventDefault();
      state.tab = 'policies';
      syncTabs();
      renderPanel();
    });
  }

  /* --------------------------------------------------------------- SYSTEM */
  async function renderSystem() {
    // A staff member without governance permissions cannot read every
    // collection; show what is visible rather than failing the whole panel.
    const safeList = (collection) => repo.list(collection, {}).catch(() => []);
    const [counts, appointments] = await Promise.all([
      Promise.all([
        safeList('books'), safeList('bookCopies'), safeList('students'),
        safeList('staff'), safeList('loans'), safeList('changeRequests'),
        safeList('supportTickets')
      ]),
      listAppointments({ status: 'pending' }).catch(() => [])
    ]);
    const [books, copies, students, staff, loans, requests, tickets] = counts;
    const lastBackup = (() => {
      try { return localStorage.getItem(BACKUP_KEY); } catch { return null; }
    })();
    const push = browserNotificationPermission();
    const healthy = books.length > 0 && copies.length > 0;

    const row = (label, value, note = '') => `
      <tr><td class="small">${esc(label)}</td><td class="small strong">${value}</td><td class="small muted">${esc(note)}</td></tr>`;

    panel.innerHTML = `
      <div class="grid grid-2">
        <div class="card">
          <div class="card-header"><h2>Application</h2></div>
          <div class="card-body tight">
            <table class="table table-compact"><tbody>
              ${row('Application name', 'TSS Library')}
              ${row('Version', APP_VERSION, 'School release')}
              ${row('Environment', isDemoMode ? badge('Demo · IndexedDB', 'amber') : badge('Firebase · live', 'green'))}
              ${row('Project', 'tss-library-management-s', hasFirebaseConfig() ? 'Web config present' : 'Placeholder config — see README')}
              ${row('Region', 'europe-west1', 'Functions and database')}
              ${row('Service worker / offline', 'Not enabled', 'Data layer falls back to demo mode offline')}
            </tbody></table>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Connections</h2></div>
          <div class="card-body tight">
            <table class="table table-compact"><tbody>
              ${row('Database', isDemoMode ? 'IndexedDB (this browser)' : 'Cloud Firestore', isDemoMode ? 'Local demo data' : 'Connected')}
              ${row('Authentication', isDemoMode ? 'Local demo accounts' : 'Firebase Authentication', 'Email / password')}
              ${row('Storage', isDemoMode ? 'IndexedDB blobs' : 'Cloud Storage', 'PDFs and covers')}
              ${row('Cloud Functions', isDemoMode ? 'Not used in demo' : 'europe-west1', 'Account and approval operations')}
              ${row('Security rules', isDemoMode ? 'Not applicable in demo' : 'Deployed with firebase deploy', 'See docs/SECURITY.md')}
              ${row('Desktop notifications', push === 'granted' ? badge('Allowed', 'green') : push === 'denied' ? badge('Blocked', 'red') : badge('Not requested', 'default'))}
            </tbody></table>
            ${push === 'default' ? '<button type="button" class="btn btn-secondary btn-sm mt-1" id="enable-push">Enable desktop notifications</button>' : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Data health</h2><span class="badge ${healthy ? 'badge-green' : 'badge-amber'}">${healthy ? 'Healthy' : 'Needs seeding'}</span></div>
          <div class="card-body tight">
            <table class="table table-compact"><tbody>
              ${row('Book titles', formatNumber(books.length))}
              ${row('Physical copies', formatNumber(copies.length))}
              ${row('Students', formatNumber(students.length))}
              ${row('Staff accounts', formatNumber(staff.length))}
              ${row('Loans recorded', formatNumber(loans.length))}
              ${row('Change requests', formatNumber(requests.length), `${requests.filter((r) => r.status === 'pending').length} pending`)}
              ${row('Support tickets', formatNumber(tickets.length), `${tickets.filter((t) => ['pending', 'review', 'progress'].includes(t.status)).length} open`)}
              ${row('Pending appointments', formatNumber(appointments.length))}
              ${row('Permission catalogue', `${PERMISSION_KEYS.length} permissions`, `${PERMISSION_CATALOG.length} described`)}
            </tbody></table>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Backup</h2></div>
          <div class="card-body">
            <dl class="detail-list compact">
              <dt>Last snapshot</dt><dd>${lastBackup ? esc(formatDateTime(Number(lastBackup))) : 'No snapshot taken from this browser'}</dd>
              <dt>Automatic backups</dt><dd>${isDemoMode ? 'Not applicable in demo mode' : 'Firestore scheduled backups (enable in Google Cloud console)'}</dd>
              <dt>Recommended</dt><dd>Weekly JSON snapshot, plus termly CSV exports of students and loans.</dd>
            </dl>
            <div class="row wrap mt-2" style="gap:.4rem">
              <button type="button" class="btn btn-secondary btn-sm" id="export-snapshot">${icon('download')} Download JSON snapshot</button>
              ${isDemoMode ? `<button type="button" class="btn btn-danger-soft btn-sm" id="reset-demo">${icon('refresh')} Reset demo data</button>` : ''}
            </div>
            <p class="hint mt-2">${isDemoMode
              ? 'Demo data lives in this browser only. Resetting replaces it with the original demo library and signs you out.'
              : 'Snapshots include book, copy, student, staff, loan and reservation records. Store them outside Firebase.'}</p>
          </div>
        </div>
      </div>`;

    panel.querySelector('#enable-push')?.addEventListener('click', async () => {
      const result = await requestBrowserNotifications();
      toast(result.granted ? 'Desktop notifications enabled.' : result.reason, result.granted ? 'success' : 'warn');
      if (result.granted) renderPanel();
    });

    panel.querySelector('#export-snapshot')?.addEventListener('click', async () => {
      try {
        const snapshot = await exportSnapshot();
        downloadBlob(JSON.stringify(snapshot, null, 2), `tss-library-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
        try { localStorage.setItem(BACKUP_KEY, String(Date.now())); } catch { /* ignore */ }
        toast('Snapshot downloaded. Store it somewhere safe.', 'success');
        renderPanel();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    panel.querySelector('#reset-demo')?.addEventListener('click', async () => {
      const first = await confirmDialog({
        title: 'Reset all demo data?',
        message: 'Every book, loan, reservation and account created in this browser will be replaced with the original demo dataset.',
        confirmLabel: 'Continue', danger: true
      });
      if (!first) return;
      const second = await confirmDialog({
        title: 'This cannot be undone',
        message: 'Click “Reset demo data” to confirm. You will be signed out and the demo accounts restored.',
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

  /* -------------------------------------------------------------- POLICIES */
  function renderPolicies() {
    const numberField = (name, label, value, min, max, hint) => `
      <div class="field">
        <label for="pol-${name}">${esc(label)}</label>
        <input class="input" id="pol-${name}" name="${name}" type="number" min="${min}" max="${max}" value="${num(value)}" ${canManage ? '' : 'disabled'}>
        ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
      </div>`;
    const textField = (name, label, value, hint = '') => `
      <div class="field span-2">
        <label for="pol-${name}">${esc(label)}</label>
        <textarea class="textarea" id="pol-${name}" name="${name}" rows="3" ${canManage ? '' : 'disabled'}>${esc(value || '')}</textarea>
        ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
      </div>`;

    panel.innerHTML = `
      <form class="card" id="policy-form">
        <div class="card-header"><h2>Borrowing, returns and reservations</h2><span class="small muted">Applied to every new loan and reservation</span></div>
        <div class="card-body">
          ${!settings.librarianName && !settings.address && !settings.weeklyOpeningHours ? `
            <div class="alert alert-info" style="margin-bottom:1rem">${icon('info')}<div><strong>Library information has not been entered yet.</strong> Complete the school, library and contact details below and save them. Nothing is filled in for you.</div></div>` : ''}
          <div class="form-grid">
            ${numberField('maxBooksPerStudent', 'Maximum books per student', settings.maxBooksPerStudent, 1, 20, 'Enforced when issuing, inside the loan transaction.')}
            ${numberField('loanDurationDays', 'Borrowing duration (days)', settings.loanDurationDays, 1, 90)}
            ${numberField('maxRenewals', 'Renewals allowed', settings.maxRenewals, 0, 5)}
            ${numberField('renewalExtensionDays', 'Renewal extension (days)', settings.renewalExtensionDays, 1, 30)}
            ${numberField('reservationLimit', 'Reservations per student', settings.reservationLimit, 0, 10)}
            ${numberField('reservationHoldDays', 'Hold a reserved copy for (days)', settings.reservationHoldDays, 1, 14)}
            ${numberField('notifyOverdueDaysBefore', 'Remind readers (days before due)', settings.notifyOverdueDaysBefore, 0, 14)}
          </div>
          <div class="form-grid mt-2">
            ${textField('returnPolicy', 'Return policy', settings.returnPolicy)}
            ${textField('overduePolicy', 'Overdue policy', settings.overduePolicy)}
            ${textField('lostDamagedPolicy', 'Lost and damaged book procedure', settings.lostDamagedPolicy)}
          </div>
          <div class="row wrap mt-2" style="gap:1rem">
            <label class="checkbox"><input type="checkbox" name="blockOverdueBorrowers" ${settings.blockOverdueBorrowers ? 'checked' : ''} ${canManage ? '' : 'disabled'}> <span>Block borrowing while a reader has an overdue book</span></label>
            <label class="checkbox"><input type="checkbox" name="notifyOnReservationReady" ${settings.notifyOnReservationReady ? 'checked' : ''} ${canManage ? '' : 'disabled'}> <span>Notify readers when a reservation is ready</span></label>
          </div>
          <div class="row-between mt-2">
            <span class="hint">Policy changes are logged in the activity trail.</span>
            <button type="submit" class="btn btn-primary" ${canManage ? '' : 'disabled'}>${icon('save')} Save policies</button>
          </div>
        </div>
      </form>

      <div class="card mt-3">
        <div class="card-header"><h2>Effective policy</h2><span class="small muted">What the circulation desk is enforcing right now</span></div>
        <div class="card-body">
          <div class="grid grid-3">
            ${[
              ['Books per student', policyFromSettings(settings).maxBooksPerStudent],
              ['Loan length', `${policyFromSettings(settings).loanDurationDays} days`],
              ['Renewals', `${policyFromSettings(settings).maxRenewals} × ${policyFromSettings(settings).renewalExtensionDays} days`],
              ['Reservations', policyFromSettings(settings).reservationLimit],
              ['Hold length', `${policyFromSettings(settings).reservationHoldDays} days`],
              ['Overdue block', policyFromSettings(settings).blockOverdueBorrowers ? 'On' : 'Off']
            ].map(([label, value]) => `<div class="card card-flat" style="padding:.8rem"><div class="stat-label">${esc(label)}</div><div class="strong" style="font-size:1.1rem">${esc(String(value))}</div></div>`).join('')}
          </div>
        </div>
      </div>`;

    panel.querySelector('#policy-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      try {
        await applySettings({
          maxBooksPerStudent: num(form.elements.maxBooksPerStudent.value, 3),
          loanDurationDays: num(form.elements.loanDurationDays.value, 14),
          maxRenewals: num(form.elements.maxRenewals.value, 1),
          renewalExtensionDays: num(form.elements.renewalExtensionDays.value, 7),
          reservationLimit: num(form.elements.reservationLimit.value, 2),
          reservationHoldDays: num(form.elements.reservationHoldDays.value, 3),
          notifyOverdueDaysBefore: num(form.elements.notifyOverdueDaysBefore.value, 2),
          blockOverdueBorrowers: form.elements.blockOverdueBorrowers.checked,
          notifyOnReservationReady: form.elements.notifyOnReservationReady.checked,
          returnPolicy: form.elements.returnPolicy.value.trim(),
          overduePolicy: form.elements.overduePolicy.value.trim(),
          lostDamagedPolicy: form.elements.lostDamagedPolicy.value.trim()
        }, 'Library policies saved.');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  /* -------------------------------------------------------------- ACCOUNTS */
  function renderAccounts() {
    panel.innerHTML = `
      <div class="grid grid-2">
        <div class="card">
          <div class="card-header"><h2>Student accounts</h2></div>
          <div class="card-body">
            <label class="switch" style="margin-bottom:.75rem">
              <input type="checkbox" id="self-reg" ${settings.allowStudentSelfRegistration ? 'checked' : ''} ${canManage ? '' : 'disabled'}>
              <span class="track"></span>
              <span><span class="strong" style="font-size:.85rem">Allow student self-registration</span><span class="row-sub">Students create their own account with their student ID.</span></span>
            </label>
            <label class="switch">
              <input type="checkbox" id="staff-approve-students" ${settings.requireStaffApprovalForStudents ? 'checked' : ''} ${canManage ? '' : 'disabled'}>
              <span class="track"></span>
              <span><span class="strong" style="font-size:.85rem">Require staff approval for new students</span><span class="row-sub">New accounts stay inactive until a librarian activates them.</span></span>
            </label>
            <p class="hint mt-2">Self-registration is public: a determined student could claim an unregistered ID. Pre-registering the school at the start of the year removes that risk.</p>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Staff &amp; administrator accounts</h2>${isAdministrator(user) ? `<a class="link" href="${pageHref('staff')}">Open staff management</a>` : ''}</div>
          <div class="card-body">
            <dl class="detail-list compact">
              <dt>Who can create staff</dt><dd>Administrators only</dd>
              <dt>Password handling</dt><dd>Set on the Firebase Auth user by a Cloud Function; never stored in Firestore.</dd>
              <dt>Individual permissions</dt><dd>${PERMISSION_KEYS.length} toggles per staff member, on top of role defaults.</dd>
              <dt>Administrator appointments</dt><dd>Nominated by an administrator and approved by a different administrator.</dd>
              <dt>Last administrator</dt><dd>Cannot be demoted, suspended or deleted.</dd>
            </dl>
            ${isAdministrator(user) ? `<a class="btn btn-secondary btn-sm mt-2" href="${pageHref('staff', { tab: 'accounts' })}">${icon('shield')} Manage staff &amp; permissions</a>` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Password &amp; security</h2></div>
          <div class="card-body">
            <form id="password-form">
              <div class="field"><label for="current-password">Current password</label><input class="input" id="current-password" name="currentPassword" type="password" autocomplete="current-password"></div>
              <div class="field"><label for="new-password">New password</label><input class="input" id="new-password" name="newPassword" type="password" autocomplete="new-password"></div>
              <div class="field"><label for="confirm-password">Confirm new password</label><input class="input" id="confirm-password" name="confirmPassword" type="password" autocomplete="new-password"></div>
              <button type="submit" class="btn btn-secondary">${icon('key')} Change my password</button>
            </form>
            <p class="hint mt-2">Staff password resets are issued by an administrator from Staff Management. Students ask at the library desk.</p>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2>Session</h2></div>
          <div class="card-body">
            <dl class="detail-list compact">
              <dt>Signed in as</dt><dd>${esc(user.name)}</dd>
              <dt>Role</dt><dd>${esc(ROLE_LABELS[user.role] || user.role)}</dd>
              <dt>Permissions</dt><dd>${PERMISSION_CATALOG.filter((p) => can(user, p.key)).length} of ${PERMISSION_CATALOG.length}</dd>
              <dt>Sign-in</dt><dd>${esc(user.email || '')}</dd>
            </dl>
            <button type="button" class="btn btn-secondary btn-block mt-2" id="sign-out">${icon('logout')} Sign out</button>
          </div>
        </div>
      </div>`;

    panel.querySelector('#self-reg')?.addEventListener('change', async (e) => {
      try {
        await applySettings({ allowStudentSelfRegistration: e.target.checked }, 'Student registration setting saved.');
      } catch (err) { toast(err.message, 'error'); renderPanel(); }
    });
    panel.querySelector('#staff-approve-students')?.addEventListener('change', async (e) => {
      try {
        await applySettings({ requireStaffApprovalForStudents: e.target.checked }, 'Student approval setting saved.');
      } catch (err) { toast(err.message, 'error'); renderPanel(); }
    });

    panel.querySelector('#password-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const { valid, values } = validateForm(form, {
        currentPassword: { required: true, label: 'Current password' },
        newPassword: { required: true, min: 8, label: 'New password' },
        confirmPassword: { required: true, validate: (v, all) => (v !== all.newPassword ? 'The two passwords do not match.' : '') }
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

    panel.querySelector('#sign-out').addEventListener('click', async () => {
      await auth.signOut();
      window.location.replace('/staff/login.html');
    });
  }

  /* ------------------------------------------------------------- APPROVALS */
  function renderApprovals() {
    const required = settings.approvalRequiredFor || DEFAULT_SETTINGS.approvalRequiredFor;
    const items = [
      ['bookAdd', 'Adding a new book', 'New titles and their first copies.'],
      ['bookEdit', 'Editing book information', 'Title, author, ISBN, publisher, description.'],
      ['copyCount', 'Changing copy counts', 'Adding copies or recording lost/damaged stock.'],
      ['shelfMove', 'Moving books to another shelf', 'Shelf assignment and exact location.'],
      ['bookArchive', 'Deleting or archiving books', 'Removing titles from the active catalogue.'],
      ['classification', 'Changing classifications', 'Subject, category, academic level and reading purpose.'],
      ['digital', 'Adding or changing digital resources', 'PDF uploads, publishing and download rules.'],
      ['settings', 'Changing library settings', 'Identity, policy and account settings.']
    ];

    panel.innerHTML = `
      <div class="alert alert-info mb-3">${icon('shield')}<div><strong>Administrators apply changes immediately</strong> (and every change is still logged). Staff and librarians submit requests that an administrator must approve. Routine circulation — issuing, returning, renewing and holding a copy — is never gated.</div></div>

      <div class="card">
        <div class="card-header"><h2>Changes that require approval</h2><span class="small muted">Defaults are on for every protected action</span></div>
        <div class="card-body">
          <div class="stack" style="gap:.15rem">
            ${items.map(([key, label, description]) => `
              <label class="row-between" style="padding:.6rem 0;border-bottom:1px solid var(--border);gap:1rem">
                <span style="min-width:0">
                  <span class="strong" style="font-size:.85rem">${esc(label)}</span>
                  <span class="row-sub">${esc(description)}</span>
                </span>
                <span class="switch" style="flex:none">
                  <input type="checkbox" data-approval="${key}" ${required[key] !== false ? 'checked' : ''} ${canManage ? '' : 'disabled'}>
                  <span class="track"></span>
                </span>
              </label>`).join('')}
          </div>
          <div class="row-between mt-2">
            <label class="checkbox"><input type="checkbox" id="notify-reviewers" ${settings.approvalNotifyReviewers !== false ? 'checked' : ''} ${canManage ? '' : 'disabled'}> <span>Notify administrators when a request is submitted</span></label>
            <button type="button" class="btn btn-primary" id="save-approvals" ${canManage ? '' : 'disabled'}>${icon('save')} Save approval rules</button>
          </div>
        </div>
      </div>

      <div class="grid grid-2 mt-3">
        <div class="card">
          <div class="card-header"><h2>Staff permissions</h2></div>
          <div class="card-body">
            <p class="small muted">Individual permissions are set per staff member in Staff Management. ${PERMISSION_KEYS.length} permissions are available, grouped as books, circulation, people, digital, insight and governance.</p>
            ${isAdministrator(user) ? `<a class="btn btn-secondary btn-sm" href="${pageHref('permissions')}">${icon('key')} Configure staff permissions</a>` : ''}
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h2>Administrator appointments</h2></div>
          <div class="card-body">
            <dl class="detail-list compact">
              <dt>Who may nominate</dt><dd>Staff with the <span class="mono">admin.appoint</span> permission (administrators).</dd>
              <dt>Who may approve</dt><dd>A different administrator — self-approval is refused.</dd>
              <dt>Effect</dt><dd>Full administrator access, recorded with approver and timestamp.</dd>
              <dt>Protection</dt><dd>The final active administrator cannot be demoted, suspended or deleted.</dd>
            </dl>
            ${isAdministrator(user) ? `<a class="btn btn-secondary btn-sm mt-1" href="${pageHref('appointments')}">${icon('shield')} View appointments</a>` : ''}
          </div>
        </div>
      </div>`;

    panel.querySelector('#save-approvals').addEventListener('click', async () => {
      const next = {};
      panel.querySelectorAll('[data-approval]').forEach((box) => { next[box.dataset.approval] = box.checked; });
      try {
        await applySettings({
          approvalRequiredFor: next,
          approvalNotifyReviewers: panel.querySelector('#notify-reviewers').checked
        }, 'Approval rules saved.');
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  /* --------------------------------------------------------------- SUPPORT */
  async function renderSupport() {
    const [tickets, counts] = await Promise.all([listTickets({ mineUid: ctx.user.uid }), ticketCounts(ctx.user.uid)]);
    panel.innerHTML = `
      <div class="card mb-3">
        <div class="card-header"><h2>Report a problem</h2><span class="small muted">Ticket goes to the support team immediately</span></div>
        <div class="card-body">
          ${ticketFormHtml(ctx.user)}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2>My tickets</h2><span class="small muted">${counts.open} open · ${counts.resolved} resolved</span></div>
        <div class="card-body ${tickets.length ? '' : 'tight'}" id="my-ticket-list">
          ${tickets.length
            ? ticketsTable(tickets, ctx.user, {})
            : `<p class="small muted" style="padding:1rem">No tickets yet. Use the form above if anything is not working.</p>`}
        </div>
      </div>`;

    wireTicketForm(panel, ctx.user, { onCreated: () => renderSupport() });
    panel.querySelectorAll('[data-ticket]').forEach((btn) => btn.addEventListener('click', async () => {
      await openTicketDetail(btn.dataset.ticket, ctx.user, { onChanged: () => renderSupport() });
    }));
  }

  /* --------------------------------------------------------------- wiring */
  function syncTabs() {
    container.querySelectorAll('#settings-tabs .tab').forEach((tab) => tab.classList.toggle('is-active', tab.dataset.tab === state.tab));
  }

  function renderPanel() {
    if (state.tab === 'school') renderSchool();
    else if (state.tab === 'system') renderSystem();
    else if (state.tab === 'policies') renderPolicies();
    else if (state.tab === 'accounts') renderAccounts();
    else if (state.tab === 'approvals') renderApprovals();
    else renderSupport();
  }

  container.querySelector('#settings-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (!tab) return;
    state.tab = tab.dataset.tab;
    syncTabs();
    renderPanel();
  });

  renderPanel();
}
