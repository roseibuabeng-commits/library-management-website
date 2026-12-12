/**
 * Student profile — permitted personal details, reading interests, password and
 * a preview of recommendations driven by those interests.
 */
import { auth } from '../../core/auth.js';
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { toast, validateForm, setButtonLoading, badge } from '../../core/ui.js';
import { bookCover, openBookDetail } from '../../portal/shared.js';
import { escapeHtml as esc, formatDate, isEmail } from '../../core/util.js';
import { updateOwnProfile } from '../../services/students.js';
import { interestOptionsFromBooks, recommendBooks } from '../../domain/recommendations.js';
import { getSettings } from '../../services/settings.js';
import { pageHref } from '../../portal/links.js';

export const title = 'My Profile';
export const permission = 'profile.edit';

export async function render(container, ctx) {
  const user = ctx.user;
  const student = user.profile;
  const [books, loans, settings] = await Promise.all([
    repo.list('books', {}),
    repo.list('loans', { where: [['studentUid', '==', user.uid]] }),
    getSettings()
  ]);
  const options = interestOptionsFromBooks(books);
  const interests = new Set(student.interests || []);
  const recommendations = recommendBooks({ student, books, loans, limit: 3 });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>My profile</h1>
        <p>Manage the details the library uses to contact you and recommend books.</p>
      </div>
    </div>

    <div class="dashboard-grid equal">
      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>Library account</h2><span class="badge badge-green">${student.active === false ? 'Inactive' : 'Active'}</span></div>
          <div class="card-body">
            <dl class="detail-list">
              <dt>Full name</dt><dd>${esc(student.fullName)}</dd>
              <dt>Student ID</dt><dd class="mono">${esc(student.studentId)}</dd>
              <dt>Class</dt><dd>${esc(student.class)}</dd>
              <dt>Sign-in</dt><dd>${esc(user.email)}</dd>
              <dt>Registered</dt><dd>${formatDate(student.createdAt)}</dd>
            </dl>
            <p class="hint mt-2">Name, class and student ID are maintained by the school. Ask at the library desk if any of these need correcting.</p>
          </div>
        </div>

        <form class="card" id="profile-form">
          <div class="card-header"><h2>Contact &amp; reading interests</h2></div>
          <div class="card-body">
            <div class="field">
              <label for="profile-email">Email address</label>
              <input class="input" id="profile-email" name="email" type="email" value="${esc(student.email || '')}" placeholder="you@example.com">
              <span class="hint">Used for library notices. Your sign-in ID does not change.</span>
            </div>
            <div class="field">
              <span class="label">Reading interests</span>
              <div class="interest-toggle" id="interests">
                ${options.map((option) => `
                  <label><input type="checkbox" name="interests[]" value="${esc(option)}" ${interests.has(option) ? 'checked' : ''}><span>${esc(option)}</span></label>
                `).join('')}
              </div>
              <span class="hint">Choose up to 8. Recommendations update immediately.</span>
            </div>
            <div class="field">
              <span class="label">Library policy</span>
              <div class="small muted">${settings.maxBooksPerStudent} books at a time · ${settings.loanDurationDays}-day loans · ${settings.reservationLimit} reservations.</div>
            </div>
            <button type="submit" class="btn btn-primary btn-block">${icon('save')} Save profile</button>
          </div>
        </form>
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-header"><h2>Recommended for you</h2><a href="${pageHref('catalogue')}" class="small">Catalogue</a></div>
          <div class="card-body">
            ${recommendations.length ? recommendations.map(({ book, reasons }) => `
              <button type="button" class="queue-item" data-book="${esc(book.id)}" style="width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--border);cursor:pointer">
                <div style="width:34px;flex:none">${bookCover(book)}</div>
                <div style="flex:1;min-width:0">
                  <div class="strong" style="font-size:.83rem">${esc(book.title)}</div>
                  <div class="xs muted">${esc(reasons[0] || '')}</div>
                </div>
                ${badge(String(book.availableCopies) + ' avail.', book.availableCopies > 0 ? 'green' : 'amber')}
              </button>`).join('') : '<p class="small muted mb-0">Pick some interests above to see recommendations.</p>'}
          </div>
        </div>

        <form class="card" id="password-form">
          <div class="card-header"><h2>Change password</h2></div>
          <div class="card-body">
            <div class="field">
              <label for="current-password">Current password</label>
              <input class="input" id="current-password" name="currentPassword" type="password" autocomplete="current-password">
            </div>
            <div class="field">
              <label for="new-password">New password</label>
              <input class="input" id="new-password" name="newPassword" type="password" autocomplete="new-password">
            </div>
            <div class="field">
              <label for="confirm-password">Confirm new password</label>
              <input class="input" id="confirm-password" name="confirmPassword" type="password" autocomplete="new-password">
            </div>
            <button type="submit" class="btn btn-secondary btn-block">${icon('key')} Update password</button>
          </div>
        </form>

        <div class="card">
          <div class="card-body">
            <button type="button" class="btn btn-secondary btn-block" id="sign-out">${icon('logout')} Sign out of the student portal</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const form = container.querySelector('#profile-form');
  const interestsWrap = container.querySelector('#interests');
  interestsWrap.addEventListener('change', () => {
    const checked = interestsWrap.querySelectorAll('input:checked');
    if (checked.length > 8) {
      checked[checked.length - 1].checked = false;
      toast('Choose up to 8 interests.', 'warn');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const { valid, values } = validateForm(form, {
      email: { validate: (v) => (v && !isEmail(v) ? 'Enter a valid email address or leave it empty.' : '') }
    });
    if (!valid) return;
    setButtonLoading(btn, true, 'Saving…');
    try {
      await updateOwnProfile(user.uid, {
        email: values.email,
        interests: values['interests[]'] || []
      }, user);
      await auth.refreshUser();
      toast('Your profile has been updated.', 'success');
      ctx.refresh();
    } catch (err) {
      toast(err.message, 'error');
      setButtonLoading(btn, false);
    }
  });

  container.querySelector('#password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pf = e.currentTarget;
    const { valid, values } = validateForm(pf, {
      currentPassword: { required: true, label: 'Current password' },
      newPassword: { required: true, min: 8, label: 'New password' },
      confirmPassword: { required: true, validate: (v, all) => (v !== all.newPassword ? 'The two passwords do not match.' : '') }
    });
    if (!valid) return;
    const btn = pf.querySelector('button[type=submit]');
    setButtonLoading(btn, true, 'Updating…');
    try {
      await auth.changePassword(values.currentPassword, values.newPassword);
      pf.reset();
      toast('Password updated.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
    setButtonLoading(btn, false);
  });

  container.querySelector('#sign-out').addEventListener('click', async () => {
    await auth.signOut();
    window.location.href = '/student/login.html';
  });

  container.querySelectorAll('[data-book]').forEach((btn) => btn.addEventListener('click', () => {
    openBookDetail({ bookId: btn.dataset.book, user, portal: 'student', onChanged: () => ctx.refresh() });
  }));
}
