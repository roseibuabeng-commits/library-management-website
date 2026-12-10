/**
 * Student management — registration, profiles, borrowing history and account
 * state. Staff never see or store student passwords.
 */
import { icon } from '../../core/icons.js';
import {
  openModal, confirmDialog, toast, validateForm, setButtonLoading, badge, statusBadge, avatar,
  emptyState, paginate, paginationHtml, selectOptions
} from '../../core/ui.js';
import {
  escapeHtml as esc, debounce, downloadCsv, formatDate, isEmail, num, relativeTime, truncate
} from '../../core/util.js';
import { can } from '../../core/permissions.js';
import {
  listStudents, filterStudents, classList, studentOverview, CLASS_OPTIONS
} from '../../services/students.js';
import { createStudentAccount, updateStudentAccount, setStudentActive, suggestStudentId, suggestTempPassword, resetDemoPassword } from '../../services/accounts.js';
import { isDemoMode } from '../../core/db.js';

export const title = 'Students';
export const permission = 'students.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const canManage = can(user, 'students.manage');
  const students = await listStudents();
  const classes = classList(students);
  const state = { q: '', klass: '', status: 'active', page: 1 };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Students</h1>
        <p>${students.filter((s) => s.active !== false).length} active students of ${students.length} registered accounts.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-secondary" id="export-students">${icon('download')} Export CSV</button>
        ${canManage ? `<button type="button" class="btn btn-primary" id="add-student">${icon('user')} Register student</button>` : ''}
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="toolbar grow">
          <div class="search-input grow">
            ${icon('search')}
            <input class="input" id="student-search" type="search" placeholder="Search by name, student ID, class or email…">
          </div>
          <div class="filters">
            <select class="select" id="filter-class" aria-label="Filter by class">
              <option value="">All classes</option>
              ${classes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
            </select>
            <select class="select" id="filter-state" aria-label="Filter by account status">
              <option value="active">Active accounts</option>
              <option value="inactive">Deactivated</option>
              <option value="all">All accounts</option>
            </select>
          </div>
        </div>
      </div>
      <div class="card-body tight" id="student-results"></div>
    </div>
  `;

  const results = container.querySelector('#student-results');

  function rows() {
    const base = filterStudents(students, { q: state.q, klass: state.klass, status: state.status === 'all' ? '' : state.status });
    return base;
  }

  async function renderRows() {
    const list = rows();
    const pageData = paginate(list, state.page, 12);
    if (!list.length) {
      results.innerHTML = emptyState({
        iconName: 'users',
        title: 'No students found',
        message: state.q || state.klass ? 'Try a different search or clear the filters.' : 'Register the first student to get started.',
        action: canManage ? '<button type="button" class="btn btn-primary" id="add-student-empty">Register a student</button>' : ''
      });
      results.querySelector('#add-student-empty')?.addEventListener('click', openAddStudent);
      return;
    }
    // Load loan counts in one pass.
    const loans = await import('../../services/loans.js').then((m) => m.listLoans());
    const byStudent = new Map();
    for (const loan of loans) {
      if (!byStudent.has(loan.studentUid)) byStudent.set(loan.studentUid, { active: 0, overdue: 0, total: 0 });
      const entry = byStudent.get(loan.studentUid);
      entry.total += 1;
      const isReturned = loan.status === 'returned' || loan.returnedAt;
      if (!isReturned) {
        entry.active += 1;
        if (new Date(loan.dueDate).setHours(0, 0, 0, 0) < new Date().setHours(0, 0, 0, 0)) entry.overdue += 1;
      }
    }

    results.innerHTML = `
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr><th>Student</th><th>Class</th><th>Contact</th><th class="num">Loans</th><th>Status</th><th>Registered</th><th class="actions">Actions</th></tr>
          </thead>
          <tbody>
            ${pageData.items.map((student) => {
              const stats = byStudent.get(student.id) || { active: 0, overdue: 0, total: 0 };
              return `
                <tr>
                  <td>
                    <div class="cell-user">
                      ${avatar(student.fullName, 'avatar-navy')}
                      <div style="min-width:0">
                        <span class="row-title">${esc(student.fullName)}</span>
                        <span class="row-sub mono">${esc(student.studentId)}</span>
                      </div>
                    </div>
                  </td>
                  <td class="small">${esc(student.class)}</td>
                  <td class="small">${student.email ? esc(student.email) : '<span class="muted">—</span>'}</td>
                  <td class="num">
                    ${stats.active ? `<span class="strong">${stats.active}</span> active` : '<span class="muted small">None</span>'}
                    ${stats.overdue ? `<br>${badge(`${stats.overdue} overdue`, 'red')}` : ''}
                  </td>
                  <td>${student.active === false ? badge('Deactivated', 'default') : badge('Active', 'green')}</td>
                  <td class="small muted">${formatDate(student.createdAt)}</td>
                  <td class="actions">
                    <div class="row" style="justify-content:flex-end;gap:.25rem">
                      <button type="button" class="btn-icon" data-view="${esc(student.id)}" title="View record" aria-label="View ${esc(student.fullName)}">${icon('eye')}</button>
                      ${canManage ? `<button type="button" class="btn-icon" data-edit="${esc(student.id)}" title="Edit student" aria-label="Edit ${esc(student.fullName)}">${icon('edit')}</button>` : ''}
                      ${canManage ? `<button type="button" class="btn-icon" data-toggle="${esc(student.id)}" title="${student.active === false ? 'Reactivate' : 'Deactivate'}" aria-label="${student.active === false ? 'Reactivate' : 'Deactivate'} ${esc(student.fullName)}">${icon(student.active === false ? 'unlock' : 'lock')}</button>` : ''}
                    </div>
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      ${paginationHtml({ ...pageData, total: list.length })}`;

    results.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      state.page = Number(btn.dataset.page);
      renderRows();
    }));
    results.querySelectorAll('[data-view]').forEach((btn) => btn.addEventListener('click', () => openStudentRecord(btn.dataset.view)));
    results.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => openEditStudent(students.find((s) => s.id === btn.dataset.edit))));
    results.querySelectorAll('[data-toggle]').forEach((btn) => btn.addEventListener('click', async () => {
      const student = students.find((s) => s.id === btn.dataset.toggle);
      const activating = student.active === false;
      const ok = await confirmDialog({
        title: activating ? 'Reactivate this student?' : 'Deactivate this student?',
        message: activating
          ? `${student.fullName} will be able to sign in, borrow and reserve books again.`
          : `${student.fullName} will not be able to sign in or borrow books. Existing loans stay on record.`,
        confirmLabel: activating ? 'Reactivate account' : 'Deactivate account',
        danger: !activating
      });
      if (!ok) return;
      try {
        await setStudentActive(student.id, activating, user);
        toast(activating ? 'Student account reactivated.' : 'Student account deactivated.', 'success');
        ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
    }));
  }

  /* ------------------------------------------------------------- forms */
  function openAddStudent() {
    const suggestedId = suggestStudentId(students);
    const tempPassword = suggestTempPassword();
    const modal = openModal({
      title: 'Register a new student',
      subtitle: 'A library account is created immediately. Share the temporary password with the student.',
      body: `
        <form id="student-form" novalidate>
          <div class="form-grid">
            <div class="field span-2">
              <label for="st-name">Full name <span class="text-red">*</span></label>
              <input class="input" id="st-name" name="fullName" required maxlength="100" placeholder="As it appears on the school register">
            </div>
            <div class="field">
              <label for="st-id">Student ID <span class="text-red">*</span></label>
              <input class="input mono" id="st-id" name="studentId" required value="${esc(suggestedId)}" maxlength="20" style="text-transform:uppercase">
              <span class="hint">Used to sign in to the student portal.</span>
            </div>
            <div class="field">
              <label for="st-class">Class <span class="text-red">*</span></label>
              <select class="select" id="st-class" name="klass" required>
                ${selectOptions((classes.length ? classes : CLASS_OPTIONS), '', { placeholder: 'Choose a class' })}
              </select>
            </div>
            <div class="field span-2">
              <label for="st-email">Email address (optional)</label>
              <input class="input" id="st-email" name="email" type="email" maxlength="120" placeholder="student@example.com">
              <span class="hint">If left blank the student signs in with their student ID.</span>
            </div>
            <div class="field span-2">
              <label for="st-password">Temporary password <span class="text-red">*</span></label>
              <div class="row" style="gap:.5rem">
                <input class="input grow mono" id="st-password" name="password" required value="${esc(tempPassword)}" minlength="8">
                <button type="button" class="btn btn-secondary" id="regen-password">${icon('refresh')} New</button>
              </div>
              <span class="hint">At least 8 characters with letters and numbers. The student can change it after signing in.</span>
            </div>
          </div>
        </form>`,
      footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-save>${icon('user')} Create account</button>`,
      onMount: ({ root, close }) => {
        const form = root.querySelector('#student-form');
        root.querySelector('[data-cancel]').addEventListener('click', close);
        root.querySelector('#regen-password').addEventListener('click', () => {
          form.elements.password.value = suggestTempPassword();
        });
        root.querySelector('[data-save]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const { valid, values } = validateForm(form, {
            fullName: { required: true, min: 3, label: 'Full name' },
            studentId: { required: true, pattern: /^[A-Za-z0-9-]{4,20}$/, message: 'Student ID must be 4–20 letters, numbers or dashes.', label: 'Student ID' },
            klass: { required: true, label: 'Class' },
            email: { validate: (v) => (v && !isEmail(v) ? 'Enter a valid email address or leave it blank.' : '') },
            password: { required: true, min: 8, label: 'Password' }
          });
          if (!valid) return;
          setButtonLoading(btn, true, 'Creating…');
          try {
            const result = await createStudentAccount({
              fullName: values.fullName,
              studentId: String(values.studentId).toUpperCase(),
              klass: values.klass,
              email: values.email,
              password: values.password
            }, user);
            close();
            openModal({
              title: 'Student account created',
              body: `
                <div class="alert alert-success">${icon('checkCircle')}<div>${esc(values.fullName)} can now sign in to the student portal.</div></div>
                <dl class="detail-list mt-2">
                  <dt>Student ID</dt><dd class="mono">${esc(result.student.studentId)}</dd>
                  <dt>Class</dt><dd>${esc(result.student.class)}</dd>
                  <dt>Sign-in</dt><dd>${esc(result.loginEmail || result.student.studentId)}</dd>
                  <dt>Temporary password</dt><dd class="mono">${esc(values.password)}</dd>
                </dl>
                <p class="small muted mt-2">Write the sign-in details down and give them to the student. The password is not stored and cannot be shown again.</p>`,
              footer: `<button type="button" class="btn btn-primary" data-close>Done</button>`,
              onMount: ({ root: r2, close: c2 }) => r2.querySelector('[data-close]').addEventListener('click', c2)
            });
            ctx.refresh();
          } catch (err) {
            toast(err.message, 'error');
            setButtonLoading(btn, false);
          }
        });
      }
    });
    return modal;
  }

  function openEditStudent(student) {
    if (!student) return;
    openModal({
      title: 'Edit student record',
      subtitle: `${student.studentId} · ${student.fullName}`,
      body: `
        <form id="edit-student" novalidate>
          <div class="form-grid">
            <div class="field span-2">
              <label for="edit-name">Full name</label>
              <input class="input" id="edit-name" name="fullName" value="${esc(student.fullName)}" required>
            </div>
            <div class="field">
              <label for="edit-class">Class</label>
              <select class="select" id="edit-class" name="klass">
                ${selectOptions(classes, student.class, { placeholder: 'Choose a class' })}
              </select>
            </div>
            <div class="field">
              <label for="edit-email">Email address</label>
              <input class="input" id="edit-email" name="email" type="email" value="${esc(student.email || '')}">
            </div>
          </div>
          <p class="hint">The student ID cannot be changed. Profile interests are managed by the student.</p>
        </form>`,
      footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-save>${icon('save')} Save changes</button>`,
      onMount: ({ root, close }) => {
        const form = root.querySelector('#edit-student');
        root.querySelector('[data-cancel]').addEventListener('click', close);
        root.querySelector('[data-save]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const { valid, values } = validateForm(form, {
            fullName: { required: true, min: 3, label: 'Full name' },
            klass: { required: true, label: 'Class' },
            email: { validate: (v) => (v && !isEmail(v) ? 'Enter a valid email address or leave it blank.' : '') }
          });
          if (!valid) return;
          setButtonLoading(btn, true, 'Saving…');
          try {
            await updateStudentAccount(student.id, { fullName: values.fullName, class: values.klass, email: values.email }, user);
            toast('Student record updated.', 'success');
            close();
            ctx.refresh();
          } catch (err) { toast(err.message, 'error'); setButtonLoading(btn, false); }
        });
      }
    });
  }

  async function openStudentRecord(studentId) {
    const modal = openModal({ title: 'Student record', size: 'lg', body: '<div class="loading-block"><span class="spinner spinner-dark"></span>Loading record…</div>' });
    try {
      const overview = await studentOverview(studentId);
      const { student, loans, activeLoans, overdue, reservations, stats } = overview;
      modal.body.innerHTML = `
        <div class="row" style="align-items:flex-start;gap:1rem;flex-wrap:wrap">
          ${avatar(student.fullName, 'avatar-navy')}
          <div style="flex:1;min-width:200px">
            <h3 style="font-size:1.15rem">${esc(student.fullName)}</h3>
            <div class="small muted">${esc(student.studentId)} · ${esc(student.class)}</div>
            <div class="row wrap mt-1" style="gap:.4rem">
              ${student.active === false ? badge('Deactivated', 'default') : badge('Active', 'green')}
              <span class="kv-pill">${icon('mail')} ${esc(student.email || 'no email on file')}</span>
              <span class="kv-pill">${icon('calendar')} joined ${formatDate(student.createdAt)}</span>
            </div>
          </div>
        </div>
        <div class="stat-grid mt-3" style="grid-template-columns:repeat(4,minmax(0,1fr))">
          <div class="stat is-navy"><div class="stat-meta"><div class="stat-label">Borrowed</div><div class="stat-value">${stats.totalBorrowed}</div></div></div>
          <div class="stat"><div class="stat-meta"><div class="stat-label">On loan</div><div class="stat-value">${stats.active}</div></div></div>
          <div class="stat is-red"><div class="stat-meta"><div class="stat-label">Overdue</div><div class="stat-value">${stats.overdue}</div></div></div>
          <div class="stat is-purple"><div class="stat-meta"><div class="stat-label">Reservations</div><div class="stat-value">${stats.reservations}</div></div></div>
        </div>
        <div class="divider"></div>
        <h4 style="font-size:.92rem;margin-bottom:.5rem">Current loans</h4>
        ${activeLoans.length ? `
          <div class="table-wrap"><table class="table table-compact">
            <thead><tr><th>Book</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>${activeLoans.map((loan) => `
              <tr>
                <td>${esc(truncate(loan.bookTitle, 40))}<br><span class="row-sub mono">${esc(loan.barcode)}</span></td>
                <td class="small">${formatDate(loan.dueDate)}</td>
                <td>${overdue.some((o) => o.id === loan.id) ? badge('Overdue', 'red') : badge('Active', 'blue')}</td>
              </tr>`).join('')}</tbody>
          </table></div>` : '<p class="small muted">No books currently on loan.</p>'}
        <h4 style="font-size:.92rem;margin:1.2rem 0 .5rem">Reservations</h4>
        ${reservations.length ? `
          <div class="table-wrap"><table class="table table-compact">
            <thead><tr><th>Book</th><th>Requested</th><th>Status</th></tr></thead>
            <tbody>${reservations.slice(0, 8).map((r) => `
              <tr><td>${esc(truncate(r.bookTitle, 40))}</td><td class="small">${formatDate(r.createdAt)}</td><td>${statusBadge(r.status, 'reservation')}</td></tr>`).join('')}</tbody>
          </table></div>` : '<p class="small muted">No reservations on record.</p>'}
        <h4 style="font-size:.92rem;margin:1.2rem 0 .5rem">Borrowing history <span class="muted small">(${loans.length})</span></h4>
        ${loans.length ? `
          <div class="table-wrap" style="max-height:260px;overflow:auto"><table class="table table-compact">
            <thead><tr><th>Book</th><th>Borrowed</th><th>Returned</th></tr></thead>
            <tbody>${loans.slice(0, 30).map((l) => `
              <tr><td>${esc(truncate(l.bookTitle, 38))}</td><td class="small">${formatDate(l.borrowDate)}</td><td class="small">${l.returnedAt ? formatDate(l.returnedAt) : '<span class="text-amber">on loan</span>'}</td></tr>`).join('')}</tbody>
          </table></div>` : '<p class="small muted">No borrowing history yet.</p>'}
        <p class="hint mt-2">Last activity: ${esc(student.lastLoginAt ? relativeTime(student.lastLoginAt) : 'no portal sign-in yet')}</p>`;
      modal.root.querySelector('.modal-footer')?.remove();
      const footer = document.createElement('div');
      footer.className = 'modal-footer';
      footer.innerHTML = `
        <button type="button" class="btn btn-ghost" data-close>Close</button>
        ${canManage && isDemoMode ? `<button type="button" class="btn btn-secondary" data-reset>${icon('key')} Reset password</button>` : ''}
        ${canManage ? `<button type="button" class="btn btn-secondary" data-edit>${icon('edit')} Edit record</button>` : ''}
        ${canManage ? `<button type="button" class="btn ${student.active === false ? 'btn-primary' : 'btn-danger-soft'}" data-toggle>${icon(student.active === false ? 'unlock' : 'lock')} ${student.active === false ? 'Reactivate' : 'Deactivate'}</button>` : ''}`;
      modal.root.querySelector('.modal').appendChild(footer);
      footer.querySelector('[data-close]').addEventListener('click', modal.close);
      footer.querySelector('[data-edit]')?.addEventListener('click', () => { modal.close(); openEditStudent(student); });
      footer.querySelector('[data-toggle]')?.addEventListener('click', async () => {
        const activating = student.active === false;
        const ok = await confirmDialog({
          title: activating ? 'Reactivate student?' : 'Deactivate student?',
          message: activating ? `${student.fullName} will regain access to the student portal.` : `${student.fullName} will lose access to the student portal.`,
          confirmLabel: activating ? 'Reactivate' : 'Deactivate', danger: !activating
        });
        if (!ok) return;
        try { await setStudentActive(student.id, activating, user); modal.close(); toast('Student status updated.', 'success'); ctx.refresh(); }
        catch (err) { toast(err.message, 'error'); }
      });
      footer.querySelector('[data-reset]')?.addEventListener('click', async () => {
        const pwd = suggestTempPassword();
        const ok = await confirmDialog({
          title: 'Reset the student password?',
          message: `A new temporary password (${pwd}) will be set for ${student.fullName}. Share it with the student in person.`,
          confirmLabel: 'Reset password'
        });
        if (!ok) return;
        try { await resetDemoPassword(student.id, pwd, user); toast(`Password reset to ${pwd}.`, 'success'); }
        catch (err) { toast(err.message, 'error'); }
      });
    } catch (err) {
      modal.body.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>${esc(err.message)}</div></div>`;
    }
  }

  /* ------------------------------------------------------------ events */
  const search = container.querySelector('#student-search');
  search.addEventListener('input', debounce(() => {
    state.q = search.value;
    state.page = 1;
    renderRows();
  }, 220));
  container.querySelector('#filter-class').addEventListener('change', (e) => {
    state.klass = e.target.value;
    state.page = 1;
    renderRows();
  });
  container.querySelector('#filter-state').addEventListener('change', (e) => {
    state.status = e.target.value;
    state.page = 1;
    renderRows();
  });
  container.querySelector('#add-student')?.addEventListener('click', openAddStudent);
  container.querySelector('#export-students').addEventListener('click', async () => {
    const list = rows();
    if (!list.length) { toast('Nothing to export.', 'warn'); return; }
    const loans = await import('../../services/loans.js').then((m) => m.listLoans());
    downloadCsv(list.map((s) => {
      const own = loans.filter((l) => l.studentUid === s.id);
      return {
        StudentID: s.studentId, Name: s.fullName, Class: s.class, Email: s.email || '',
        Status: s.active === false ? 'Deactivated' : 'Active',
        Registered: formatDate(s.createdAt),
        TotalLoans: own.length,
        ActiveLoans: own.filter((l) => l.status !== 'returned' && !l.returnedAt).length,
        Interests: (s.interests || []).join('; ')
      };
    }), `tss-students-${new Date().toISOString().slice(0, 10)}.csv`);
    toast('Student list exported.', 'success');
  });

  await renderRows();

  const focusId = ctx.query.get('student');
  if (focusId) openStudentRecord(focusId);
}
