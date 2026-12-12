/**
 * Administrator sign-in screen.
 *
 * Uses the same Firebase Authentication as the staff console, then verifies the
 * resolved profile is an active administrator before opening `/admin/`. A
 * librarian or desk account that signs in here is sent back to the staff
 * portal instead of being left on a blank page.
 */
import { auth } from '../core/auth.js';
import { initDb, isDemoMode } from '../core/db.js';
import { openModal, toast } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { isAdministrator } from '../core/permissions.js';
import { demoCredentialsHtml, safeNextPath, setFormBusy, showFormError, wirePasswordToggles, wireDemoFill, wireRememberMe } from './auth-ui.js';

const params = new URLSearchParams(window.location.search);
const next = safeNextPath(params.get('next'), '/admin/dashboard.html');

async function boot() {
  await initDb();
  const existing = await auth.init();
  if (existing && isAdministrator(existing)) {
    window.location.replace(next);
    return;
  }
  if (isDemoMode) {
    const note = document.getElementById('demo-note');
    if (note) note.innerHTML = demoCredentialsHtml('admin');
    document.getElementById('mode-pill')?.classList.remove('hidden');
  }

  const form = document.getElementById('login-form');
  wirePasswordToggles(form);
  wireRememberMe(form, 'admin');
  wireDemoFill(document, 'admin');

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
        showFormError(form, 'That account is not an administrator. Use the staff console at /staff/login.html.');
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
      title: 'Reset your password',
      body: isDemoMode
        ? `<div class="alert alert-info">${icon('info')}<div>Password reset emails are sent by Firebase Authentication. In demo mode, sign in with the demo administrator account shown on this page.</div></div>`
        : `<p class="small" style="margin-top:0">Enter the email address issued by the school. A reset link will be emailed to you.</p>
           <div class="field"><label for="reset-email">Administrator email</label><input class="input" id="reset-email" type="email" placeholder="name@tss.edu.gh"></div>`,
      footer: isDemoMode
        ? '<button type="button" class="btn btn-primary" data-close>Got it</button>'
        : '<button type="button" class="btn btn-secondary" data-close>Cancel</button><button type="button" class="btn btn-primary" id="send-reset">Send reset link</button>',
      onMount: ({ root, close }) => {
        root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', close));
        const send = root.querySelector('#send-reset');
        if (send) send.addEventListener('click', async () => {
          const email = root.querySelector('#reset-email').value.trim();
          send.disabled = true;
          try {
            await auth.sendPasswordReset(email);
            close();
            toast('If that address belongs to an administrator, a reset link has been sent.', 'success');
          } catch (err) {
            toast(err.message, 'error');
            send.disabled = false;
          }
        });
      }
    });
  });
}

boot().catch((err) => {
  console.error('[tss] admin login failed to initialise', err);
  showFormError(document.getElementById('login-form'), 'The sign-in page could not start. Reload the page and try again.');
});
