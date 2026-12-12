/**
 * Shared behaviour for the sign-in and registration screens.
 */
import { DEMO_CREDENTIALS } from '../core/seed.js';
import { isDemoMode } from '../core/db.js';
import { escapeHtml as esc } from '../core/util.js';
import { icon } from '../core/icons.js';

export function showFormError(container, message) {
  const slot = container.querySelector('[data-error-slot]');
  if (!slot) return;
  if (!message) {
    slot.innerHTML = '';
    slot.hidden = true;
    return;
  }
  slot.hidden = false;
  slot.innerHTML = `<div class="alert alert-error" role="alert">${icon('alert')}<div>${esc(message)}</div></div>`;
}

export function setFormBusy(form, busy, label = 'Please wait…') {
  const button = form.querySelector('button[type=submit]');
  if (!button) return;
  if (busy) {
    button.dataset.html = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner"></span> ${esc(label)}`;
  } else {
    button.disabled = false;
    if (button.dataset.html) button.innerHTML = button.dataset.html;
  }
}

export function wirePasswordToggles(root) {
  root.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = root.querySelector(`#${btn.dataset.togglePassword}`);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = icon(show ? 'eyeOff' : 'eye');
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });
}

/** Demo credentials panel, rendered only while the app runs without Firebase. */
export function demoCredentialsHtml(portal) {
  if (!isDemoMode) return '';
  const rows = portal === 'student'
    ? DEMO_CREDENTIALS.filter((c) => c.role === 'Student')
    : portal === 'admin'
      // Only an administrator can pass the administrator sign-in check.
      ? DEMO_CREDENTIALS.filter((c) => c.role === 'Super Admin')
      : DEMO_CREDENTIALS.filter((c) => c.role !== 'Student');
  if (!rows.length) return '';
  return `
    <div class="demo-note">
      <div style="margin-bottom:.45rem"><strong>Demo accounts</strong> — the app is running on local demo data.</div>
      ${rows.map((row) => `<div class="row-between" style="margin-bottom:.4rem;gap:.6rem">
        <span style="min-width:0">
          <span style="color:var(--ink-500)">${esc(row.role)}:</span>
          <code>${esc(row.login)}</code> · <code>${esc(row.password)}</code>
        </span>
        <button type="button" class="btn btn-secondary btn-sm" data-demo-fill="${esc(row.login)}">Use</button>
      </div>`).join('')}
      <div style="margin-top:.5rem;color:var(--ink-400)">Connect the Firebase project in <code>assets/js/firebase-config.js</code> to use real accounts.</div>
    </div>`;
}

/** Fill the fields from a demo credential button. */
export function wireDemoFill(root, portal) {
  void portal;
  root.querySelectorAll('[data-demo-fill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cred = DEMO_CREDENTIALS.find((c) => c.login === btn.dataset.demoFill);
      if (!cred) return;
      const identifier = root.querySelector('input[name=email],input[name=identifier]');
      const password = root.querySelector('input[name=password]');
      if (identifier) identifier.value = cred.login;
      if (password) password.value = cred.password;
      identifier?.focus();
    });
  });
}

/**
 * "Remember me" keeps only the email address on this device (never the
 * password) so the next sign-in is quicker. Clearing the box forgets it.
 */
export function wireRememberMe(form, scope) {
  const key = `tss.remember.${scope}`;
  const email = form.querySelector('input[name=email],input[name=identifier]');
  const box = form.querySelector('input[name=remember]');
  if (!email || !box) return;
  let saved = '';
  try { saved = localStorage.getItem(key) || ''; } catch { saved = ''; }
  if (saved && !email.value) {
    email.value = saved;
    box.checked = true;
  }
  form.addEventListener('submit', () => {
    try {
      if (box.checked && email.value.trim()) localStorage.setItem(key, email.value.trim());
      else localStorage.removeItem(key);
    } catch { /* storage disabled: sign-in still works */ }
  });
}

export function safeNextPath(next, fallback) {
  if (!next) return fallback;
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
