/**
 * Library settings: manual library information, a record summary and the local
 * backup / restore tools. Nothing is pre-filled except blank placeholders; the
 * administrator enters the school's own details.
 */
import { repo, exportBackup, importBackup, resetLocalData, isOffline } from '../../core/db.js';
import { auth } from '../../core/auth.js';
import { icon } from '../../core/icons.js';
import { badge, confirmDialog, openModal, setButtonLoading, toast, validateForm } from '../../core/ui.js';
import { escapeHtml as esc, downloadBlob, formatDateTime, formatNumber, num } from '../../core/util.js';
import { can } from '../../core/permissions.js';
import { logActivity } from '../../services/activity.js';
import { getSettings, saveSettings } from '../../services/settings.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Library Settings';
export const permission = 'settings.view';

const OFFICIAL_EMAIL = 'tsslibrarymanagement@gmail.com';

export async function render(container, ctx) {
  const user = ctx.user;
  const canManage = can(user, 'settings.manage');
  const [settings, books, copies, shelves, staff, logs] = await Promise.all([
    getSettings(true),
    repo.list('books', {}),
    repo.list('bookCopies', {}),
    repo.list('shelves', {}),
    repo.list('staff', {}),
    repo.list('activityLogs', {})
  ]);
  const activeShelves = shelves.filter((shelf) => !shelf.archived);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Library settings</h1>
        <p>School and library information, record summary and local backups for this computer.</p>
      </div>
      <div class="actions">
        ${canManage ? badge('Editable', 'green') : badge('Read only', 'amber')}
      </div>
    </div>

    ${!canManage ? `<div class="alert alert-info mb-3">${icon('lock')}<div>Only an administrator can edit the library information or restore a backup. You can read the saved details below.</div></div>` : ''}

    <form id="library-form" novalidate>
      <div class="dashboard-grid">
        <div class="stack">
          <div class="card">
            <div class="card-header">
              <h2>School and library information</h2>
              <span class="small muted">Entered manually by the administrator</span>
            </div>
            <div class="card-body">
              <div class="form-grid">
                <div class="field">
                  <label for="schoolName">School name</label>
                  <input class="input" id="schoolName" name="schoolName" maxlength="120" value="${esc(settings.schoolName)}" placeholder="e.g. Tema Secondary School" ${canManage ? '' : 'disabled'}>
                </div>
                <div class="field">
                  <label for="libraryName">Library name</label>
                  <input class="input" id="libraryName" name="libraryName" maxlength="120" value="${esc(settings.libraryName)}" placeholder="e.g. TSS Main Library" ${canManage ? '' : 'disabled'}>
                </div>
                <div class="field">
                  <label for="librarianName">Librarian's name</label>
                  <input class="input" id="librarianName" name="librarianName" maxlength="120" value="${esc(settings.librarianName)}" placeholder="Name of the librarian in charge" ${canManage ? '' : 'disabled'}>
                </div>
                <div class="field">
                  <label for="email">Contact email</label>
                  <input class="input" id="email" name="email" type="email" maxlength="140" value="${esc(settings.email)}" placeholder="${OFFICIAL_EMAIL}" ${canManage ? '' : 'disabled'}>
                  <span class="hint">Official library email: ${OFFICIAL_EMAIL}</span>
                </div>
                <div class="field">
                  <label for="phone">Telephone</label>
                  <input class="input" id="phone" name="phone" maxlength="40" value="${esc(settings.phone)}" placeholder="School or library telephone" ${canManage ? '' : 'disabled'}>
                </div>
                <div class="field">
                  <label for="address">Location / address</label>
                  <input class="input" id="address" name="address" maxlength="160" value="${esc(settings.address)}" placeholder="e.g. Tema Community 1, Greater Accra" ${canManage ? '' : 'disabled'}>
                </div>
                <div class="field">
                  <label for="shelfCount">Number of shelves</label>
                  <input class="input" id="shelfCount" name="shelfCount" type="number" min="0" max="500" value="${settings.shelfCount ?? ''}" placeholder="${activeShelves.length ? activeShelves.length : 'Not recorded yet'}" ${canManage ? '' : 'disabled'}>
                  <span class="hint">${activeShelves.length} shelf record(s) currently exist. <a href="${pageHref('shelves')}">Manage shelves and exact locations</a>.</span>
                </div>
                <div class="field">
                  <label for="academicYear">Academic year</label>
                  <input class="input" id="academicYear" name="academicYear" maxlength="40" value="${esc(settings.academicYear)}" placeholder="e.g. 2026/2027" ${canManage ? '' : 'disabled'}>
                </div>
                <div class="field">
                  <label for="motto">Library motto</label>
                  <input class="input" id="motto" name="motto" maxlength="120" value="${esc(settings.motto)}" placeholder="Optional short motto" ${canManage ? '' : 'disabled'}>
                </div>
                <div class="field span-2">
                  <label for="weeklyOpeningHours">Opening hours</label>
                  <textarea class="textarea" id="weeklyOpeningHours" name="weeklyOpeningHours" rows="3" placeholder="e.g. Monday to Friday, 7:30 am – 5:00 pm&#10;Saturday, 9:00 am – 1:00 pm" ${canManage ? '' : 'disabled'}>${esc(settings.weeklyOpeningHours)}</textarea>
                </div>
                <div class="field span-2">
                  <label for="libraryNotes">Other library information</label>
                  <textarea class="textarea" id="libraryNotes" name="libraryNotes" rows="4" placeholder="Shelf arrangement, borrowing notes, rules or anything else staff should know." ${canManage ? '' : 'disabled'}>${esc(settings.libraryNotes)}</textarea>
                </div>
              </div>
              ${canManage ? `
                <div class="row-between mt-2">
                  <span class="small muted">${settings.updatedAt ? `Last saved ${esc(formatDateTime(settings.updatedAt))}` : 'Not saved yet.'}</span>
                  <button type="submit" class="btn btn-primary" id="save-settings">${icon('save')} Save library information</button>
                </div>` : ''}
            </div>
          </div>

          ${canManage ? `
          <div class="card">
            <div class="card-header"><h2>Backup and restore</h2><span class="small muted">Keep a copy outside this computer</span></div>
            <div class="card-body stack">
              <div class="alert alert-info">${icon('info')}<div>All records are stored in this browser's IndexedDB on this computer. Clearing browser data, changing computers or reinstalling the browser removes them. Export a backup regularly and keep it on a USB drive or in a safe school folder.</div></div>
              <div class="row wrap" style="gap:.5rem">
                <button type="button" class="btn btn-primary" id="export-backup">${icon('download')} Export backup (.json)</button>
                <label class="btn btn-secondary" for="import-file">${icon('upload')} Restore from backup</label>
                <input type="file" id="import-file" accept="application/json,.json" class="hidden">
              </div>
              <div class="divider"></div>
              <div>
                <h3 class="small strong">Backup contents</h3>
                <p class="small muted mb-2">Books, physical copies, shelves, staff accounts, administrator requests, activity log and library information. Sign-in accounts are included so a restore keeps working credentials.</p>
                <span class="hint">Restoring replaces every current record and account with the backup.</span>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h2 style="color:var(--red-600,#b42318)">Reset all local records</h2></div>
            <div class="card-body">
              <p class="small mb-2">Permanently removes every book, copy, shelf, staff account, administrator request and library detail from this browser. The first-administrator setup page will appear again. Export a backup first.</p>
              <button type="button" class="btn btn-danger-soft" id="reset-data">${icon('trash')} Delete all local records</button>
            </div>
          </div>` : ''}
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-header"><h2>Record summary</h2></div>
            <div class="card-body">
              <dl class="detail-list compact">
                <dt>Storage</dt><dd>${badge(isOffline ? 'IndexedDB on this computer' : 'Local browser storage', 'green')}</dd>
                <dt>Book titles</dt><dd>${formatNumber(books.length)} <span class="muted small">(${formatNumber(books.filter((book) => book.status !== 'archived').length)} active)</span></dd>
                <dt>Physical copies</dt><dd>${formatNumber(copies.length)}</dd>
                <dt>Available copies</dt><dd>${formatNumber(copies.filter((copy) => copy.status === 'available').length)}</dd>
                <dt>Shelves</dt><dd>${formatNumber(activeShelves.length)} active / ${formatNumber(shelves.length)} total</dd>
                <dt>Staff accounts</dt><dd>${formatNumber(staff.length)}</dd>
                <dt>Administrators</dt><dd>${formatNumber(staff.filter((member) => member.role === 'super_admin' && member.active !== false).length)}</dd>
                <dt>Activity records</dt><dd>${formatNumber(logs.length)}</dd>
              </dl>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h2>Library information checklist</h2></div>
            <div class="card-body">
              <div class="stack" style="gap:.4rem">
                ${[
                  ['School name', settings.schoolName],
                  ['Library name', settings.libraryName],
                  ['Librarian’s name', settings.librarianName],
                  ['Contact email', settings.email],
                  ['Location', settings.address],
                  ['Number of shelves', settings.shelfCount],
                  ['Opening hours', settings.weeklyOpeningHours]
                ].map(([label, value]) => `<div class="row-between small">
                  <span class="muted">${esc(label)}</span>
                  ${value !== null && value !== undefined && String(value).trim() ? badge('Recorded', 'green') : badge('Not recorded yet', 'amber')}
                </div>`).join('')}
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-body stack">
              <h3 class="small strong">Account</h3>
              <p class="small muted mb-0">Signed in as ${esc(user.name)} · ${esc(user.email)}. Change your own password from <a href="${pageHref('profile')}">My Profile</a>.</p>
            </div>
          </div>
        </div>
      </div>
    </form>
  `;

  const form = container.querySelector('#library-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!canManage) return;
    const { valid, values } = validateForm(form, {
      email: {
        validate: (value) => (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim())
          ? 'Enter a valid contact email address or leave it empty.' : '')
      },
      shelfCount: {
        validate: (value) => (value && (num(value) < 0 || num(value) > 500) ? 'Enter a number between 0 and 500.' : '')
      }
    });
    if (!valid) { toast('Please correct the highlighted fields.', 'error'); return; }
    const btn = container.querySelector('#save-settings');
    setButtonLoading(btn, true, 'Saving…');
    try {
      await saveSettings({
        schoolName: values.schoolName,
        libraryName: values.libraryName,
        librarianName: values.librarianName,
        email: String(values.email || '').trim().toLowerCase(),
        phone: values.phone,
        address: values.address,
        shelfCount: values.shelfCount === '' ? null : num(values.shelfCount, null),
        academicYear: values.academicYear,
        motto: values.motto,
        weeklyOpeningHours: values.weeklyOpeningHours,
        libraryNotes: values.libraryNotes
      }, user);
      toast('Library information saved.', 'success');
      ctx.refresh();
    } catch (err) {
      toast(err.message, 'error');
      setButtonLoading(btn, false);
    }
  });

  container.querySelector('#export-backup')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setButtonLoading(btn, true, 'Preparing…');
    try {
      const snapshot = await exportBackup();
      downloadBlob(JSON.stringify(snapshot, null, 2),
        `tss-library-backup-${new Date().toISOString().slice(0, 10)}.json`,
        'application/json;charset=utf-8');
      await logActivity({ actor: user, action: 'backup.export', entityType: 'settings', entityId: 'backup', details: 'Exported a local backup file' }).catch(() => {});
      toast('Backup downloaded. Keep it somewhere safe.', 'success');
    } catch (err) {
      toast(err.message || 'The backup could not be created.', 'error');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  container.querySelector('#import-file')?.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    let snapshot;
    try {
      snapshot = JSON.parse(await file.text());
    } catch {
      toast('That file is not valid JSON. Choose a TSS Library backup file.', 'error');
      e.target.value = '';
      return;
    }
    const ok = await confirmDialog({
      title: 'Restore this backup?',
      message: 'Every current book, copy, shelf, staff account and library detail on this computer will be replaced by the backup. This cannot be undone.',
      confirmLabel: 'Restore backup',
      danger: true
    });
    e.target.value = '';
    if (!ok) return;
    try {
      await importBackup(snapshot);
      await logActivity({ actor: user, action: 'backup.import', entityType: 'settings', entityId: 'backup', details: 'Restored the local database from a backup file' }).catch(() => {});
      toast('Backup restored. Sign in again with an account from the backup.', 'success');
      await auth.signOut();
      window.location.replace('/staff/login.html');
    } catch (err) {
      toast(err.message || 'The backup could not be restored.', 'error');
    }
  });

  container.querySelector('#reset-data')?.addEventListener('click', () => {
    openModal({
      title: 'Delete all local records?',
      body: `<div class="alert alert-error">${icon('alert')}<div>This permanently removes every book, copy, shelf, staff account, administrator request and library detail stored in this browser. There is no undo unless you have a backup file. The first-administrator setup page will appear again.</div></div>
        <div class="field mt-2"><label for="reset-confirm">Type <strong>RESET</strong> to confirm</label><input class="input" id="reset-confirm" autocomplete="off" placeholder="RESET"></div>`,
      footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-danger-soft" data-confirm disabled>${icon('trash')} Delete everything</button>`,
      onMount: ({ root, close }) => {
        const input = root.querySelector('#reset-confirm');
        const confirmBtn = root.querySelector('[data-confirm]');
        input.addEventListener('input', () => { confirmBtn.disabled = input.value.trim().toUpperCase() !== 'RESET'; });
        root.querySelector('[data-cancel]').addEventListener('click', close);
        confirmBtn.addEventListener('click', async () => {
          if (input.value.trim().toUpperCase() !== 'RESET') return;
          try {
            await resetLocalData();
            await auth.signOut();
            toast('All local records were deleted.', 'success');
            window.location.replace('/admin/setup.html');
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }
    });
  });
}
