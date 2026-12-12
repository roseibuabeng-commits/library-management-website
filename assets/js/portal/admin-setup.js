/**
 * First administrator setup screen.
 *
 * The form is shown only when the server (or, in demo mode, the local dataset)
 * reports that no administrator exists. The same rule is enforced again by the
 * create call, so a stale page cannot create a second "first" administrator.
 */
import { initDb, isDemoMode } from '../core/db.js';
import { auth } from '../core/auth.js';
import { showFormError, setFormBusy, wirePasswordToggles } from './auth-ui.js';
import { administratorSetupStatus, createInitialAdministrator } from '../services/setup.js';

const form = document.getElementById('setup-form');
const stateHost = document.getElementById('setup-state');

function setState(html, tone = '') {
  if (!stateHost) return;
  stateHost.innerHTML = html ? `<div class="alert alert-${tone || 'info'}" style="margin-bottom:1rem">${html}</div>` : '';
}

async function boot() {
  await initDb();
  if (isDemoMode) {
    const note = document.getElementById('demo-note');
    if (note) note.innerHTML = '<div class="alert alert-info small" style="margin-top:1rem"><strong>Demo mode.</strong> The bundled sample dataset already contains a sample administrator, so this page reports setup as complete. On a real Firebase deployment with an empty database this page creates the first administrator.</div>';
  }
  wirePasswordToggles(form);

  let status;
  try {
    status = await administratorSetupStatus();
  } catch (err) {
    setState(`Setup status could not be checked. ${err.message || ''} If functions have not been deployed yet, deploy them and reload.`, 'error');
    return;
  }

  if (!status.needsSetup) {
    form.hidden = true;
    document.getElementById('setup-closed').hidden = false;
    document.getElementById('setup-intro').textContent = 'The first administrator has already been created, so this page is closed.';
    setState('');
    return;
  }

  form.hidden = false;
  setState('No administrator exists yet. The account you create here is the first one and receives full administrator rights.');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError(form, '');
    const values = Object.fromEntries(new FormData(form).entries());
    const fullName = String(values.fullName || '').trim();
    const email = String(values.email || '').trim();
    const password = String(values.password || '');
    const confirm = String(values.confirm || '');

    if (fullName.length < 3) return showFormError(form, 'Enter the administrator’s full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showFormError(form, 'Enter a valid email address.');
    if (password.length < 8) return showFormError(form, 'Choose a password with at least 8 characters.');
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return showFormError(form, 'Use at least one letter and one number in the password.');
    if (password !== confirm) return showFormError(form, 'The two passwords do not match.');
    if (!values.authorised) return showFormError(form, 'Confirm that you are authorised to set up this system.');

    setFormBusy(form, true, 'Creating administrator…');
    try {
      await createInitialAdministrator({
        fullName, email, phone: values.phone || '', password, setupCode: values.setupCode || ''
      });
      setState('Administrator account created. Signing you in…', 'success');
      await auth.signInStaff(email, password);
      window.location.replace('/admin/dashboard.html');
    } catch (err) {
      showFormError(form, err.message || 'The account could not be created.');
      setFormBusy(form, false);
      administratorSetupStatus().then((next) => {
        if (!next.needsSetup) {
          form.hidden = true;
          document.getElementById('setup-closed').hidden = false;
        }
      }).catch(() => {});
    }
  });
}

boot().catch((err) => {
  console.error('[tss] administrator setup failed', err);
  setState('The setup page could not start. Reload the page, or contact the school IT coordinator.', 'error');
});
