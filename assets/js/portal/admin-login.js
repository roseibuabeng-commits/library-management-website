/**
 * Administrator sign-in. The same local accounts are used, but only an
 * administrator may enter the administrator portal.
 */
import { auth } from '../core/auth.js';
import { initDb } from '../core/db.js';
import { openModal } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { isAdministrator } from '../core/permissions.js';
import { administratorSetupStatus } from '../services/setup.js';
import { safeNextPath, setFormBusy, showFormError, wirePasswordToggles, wireRememberMe } from './auth-ui.js';

const params = new URLSearchParams(window.location.search);
const next = safeNextPath(params.get('next'), '/admin/dashboard.html');

async function boot() {
  await initDb();
  const status = await administratorSetupStatus().catch(() => ({ needsSetup: false }));
  if (status.needsSetup) {
    window.location.replace('/admin/setup.html');
    return;
  }

  const existing = await auth.init();
  if (existing && isAdministrator(existing)) {
    window.location.replace(next);
    return;
  }

  const form = document.getElementById('login-form');
  wirePasswordToggles(form);
  wireRememberMe(form, 'admin');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError(form, '');
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    if (!email || !password) {
      showFormError(form, 'Enter your administrator email address and password.');
      return;
    }
    setFormBusy(form, true, 'Signing in…');
    try {
      const user = await auth.signInStaff(email, password);
      if (!isAdministrator(user)) {
        await auth.signOut();
        showFormError(form, 'That account is library staff, not an administrator. Use the staff sign-in page.');
        setFormBusy(form, false);
        return;
      }
      window.location.replace(next);
    } catch (err) {
      showFormError(form, err.message || 'Sign-in failed. Please try again.');
      setFormBusy(form, false);
    }
  });

  document.getElementById('forgot-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    openModal({
      title: 'Forgotten password',
      body: `<div class="alert alert-info">${icon('info')}<div>This offline system cannot email reset links. Ask another administrator to reset your password from <strong>Staff Management</strong>. If no other administrator exists, restore a backup that contains an administrator account.</div></div>`,
      footer: '<button type="button" class="btn btn-primary" data-close>Got it</button>',
      onMount: ({ root, close }) => root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', close))
    });
  });
}

boot().catch((err) => {
  console.error('[tss] admin login failed to initialise', err);
  showFormError(document.getElementById('login-form'), 'The sign-in page could not start. Reload the page and try again.');
});
