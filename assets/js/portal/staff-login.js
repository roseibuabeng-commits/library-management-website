/** Library staff / administrator sign-in for the offline system. */
import { auth } from '../core/auth.js';
import { initDb } from '../core/db.js';
import { openModal } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { isAdministrator } from '../core/permissions.js';
import { safeNextPath, setFormBusy, showFormError, wirePasswordToggles, wireRememberMe } from './auth-ui.js';

const params = new URLSearchParams(window.location.search);
const requestedNext = safeNextPath(params.get('next'), '');
const next = requestedNext || '/staff/dashboard.html';

async function boot() {
  await initDb();
  const user = await auth.init();
  if (user) {
    window.location.replace(isAdministrator(user) ? '/admin/dashboard.html' : next);
    return;
  }

  const form = document.getElementById('login-form');
  wirePasswordToggles(form);
  wireRememberMe(form, 'staff');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError(form, '');
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    if (!email || !password) {
      showFormError(form, 'Enter your email address and password.');
      return;
    }
    setFormBusy(form, true, 'Signing in…');
    try {
      const signedIn = await auth.signInStaff(email, password);
      window.location.replace(isAdministrator(signedIn) && !requestedNext
        ? '/admin/dashboard.html'
        : requestedNext || '/staff/dashboard.html');
    } catch (err) {
      showFormError(form, err.message || 'Sign-in failed. Please try again.');
      setFormBusy(form, false);
    }
  });

  document.getElementById('forgot-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    openModal({
      title: 'Forgotten password',
      body: `<div class="alert alert-info">${icon('info')}<div>This is an offline system, so password reset links cannot be emailed. Ask an administrator to reset your password from <strong>Staff Management</strong> and give you the new temporary password.</div></div>`,
      footer: '<button type="button" class="btn btn-primary" data-close>Got it</button>',
      onMount: ({ root, close }) => root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', close))
    });
  });
}

boot().catch((err) => {
  console.error('[tss] staff login failed to initialise', err);
  showFormError(document.getElementById('login-form'), 'The sign-in page could not start. Reload the page and try again.');
});
