/**
 * Student self-registration.
 */
import { auth } from '../core/auth.js';
import { initDb, isDemoMode } from '../core/db.js';
import { icon } from '../core/icons.js';
import { showFormError, setFormBusy, wirePasswordToggles } from './auth-ui.js';
import { CLASS_OPTIONS } from '../services/students.js';
import { getSettings } from '../services/settings.js';
import { validateForm } from '../core/ui.js';

async function boot() {
  await initDb();
  const user = await auth.init();
  if (user) {
    window.location.replace(user.portal === 'staff' ? '/staff/' : '/student/');
    return;
  }
  const settings = await getSettings();
  const form = document.getElementById('register-form');
  if (settings.allowStudentSelfRegistration === false) {
    form.innerHTML = `<div class="alert alert-warn">${icon('lock')}<div>Self-registration is currently closed. Please ask at the library desk to be registered.</div></div>`;
    return;
  }

  const classSelect = form.elements.klass;
  classSelect.innerHTML = `<option value="">Choose your class</option>${CLASS_OPTIONS.map((c) => `<option value="${c}">${c}</option>`).join('')}`;
  wirePasswordToggles(form);

  if (isDemoMode) {
    const note = document.getElementById('demo-note');
    if (note) {
      note.className = 'demo-note';
      note.innerHTML = '<strong>Demo mode:</strong> accounts you create are stored in this browser only. Any student ID works (for example <code>TSS2025099</code>), and you will be signed in immediately.';
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError(form, '');
    const { valid, values } = validateForm(form, {
      studentId: {
        required: true,
        pattern: /^[A-Za-z0-9-]{4,20}$/,
        message: 'Use the student ID on your school ID card (4–20 letters, numbers or dashes).',
        label: 'Student ID'
      },
      fullName: { required: true, min: 3, label: 'Full name' },
      klass: { required: true, label: 'Class' },
      password: { required: true, min: 8, label: 'Password' },
      confirmPassword: {
        required: true,
        validate: (value, all) => (value !== all.password ? 'The two passwords do not match.' : '')
      }
    });
    if (!valid) {
      showFormError(form, 'Please correct the highlighted fields.');
      return;
    }
    setFormBusy(form, true, 'Creating your account…');
    try {
      await auth.registerStudent({
        studentId: values.studentId,
        fullName: values.fullName,
        klass: values.klass,
        email: values.email,
        password: values.password
      });
      window.location.replace('/student/');
    } catch (err) {
      showFormError(form, err.message || 'Registration failed. Please try again.');
      setFormBusy(form, false);
    }
  });
}

boot().catch((err) => {
  console.error('[tss] registration failed to initialise', err);
  showFormError(document.getElementById('register-form'), 'The registration page could not start. Reload and try again.');
});
