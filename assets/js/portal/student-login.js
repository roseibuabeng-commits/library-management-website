/**
 * Student sign-in screen.
 */
import { auth } from '../core/auth.js';
import { initDb, isDemoMode, repo } from '../core/db.js';
import { openModal, toast } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { demoCredentialsHtml, safeNextPath, setFormBusy, showFormError, wirePasswordToggles, wireDemoFill, wireRememberMe } from './auth-ui.js';
import { getSettings } from '../services/settings.js';

const params = new URLSearchParams(window.location.search);
const next = safeNextPath(params.get('next'), '/student/dashboard.html');

async function boot() {
  await initDb();
  const user = await auth.init();
  if (user && user.portal === 'student') {
    window.location.replace(next);
    return;
  }
  if (isDemoMode) {
    const note = document.getElementById('demo-note');
    if (note) note.innerHTML = demoCredentialsHtml('student');
  }

  // Hide self-registration when the library has switched it off.
  try {
    const settings = await getSettings();
    if (settings.allowStudentSelfRegistration === false) {
      document.getElementById('register-link')?.classList.add('hidden');
    }
  } catch { /* defaults apply */ }

  const form = document.getElementById('login-form');
  wirePasswordToggles(form);
  wireRememberMe(form, 'student');
  wireDemoFill(document, 'student');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError(form, '');
    const identifier = form.elements.identifier.value.trim();
    const password = form.elements.password.value;
    if (!identifier || !password) {
      showFormError(form, 'Enter your student ID (or email) and password.');
      return;
    }
    setFormBusy(form, true, 'Signing in…');
    try {
      await auth.signInStudent(identifier, password);
      window.location.replace(next);
    } catch (err) {
      showFormError(form, err.message || 'Sign-in failed. Please try again.');
      setFormBusy(form, false);
    }
  });

  document.getElementById('forgot-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    openModal({
      title: 'Forgot your password?',
      body: `
        <p class="small" style="margin-top:0">Library staff can set a new temporary password for you at the circulation desk. Bring your student ID card.</p>
        ${isDemoMode ? `<div class="alert alert-info">${icon('info')}<div>In demo mode you can sign in with the demo student account shown on the login page.</div></div>` : ''}`,
      footer: '<button type="button" class="btn btn-primary" data-close>Got it</button>',
      onMount: ({ root, close }) => root.querySelector('[data-close]').addEventListener('click', close)
    });
  });
}

boot().catch((err) => {
  console.error('[tss] student login failed to initialise', err);
  showFormError(document.getElementById('login-form'), 'The sign-in page could not start. Reload the page and try again.');
});
