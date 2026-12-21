/** Shared behaviour for the two sign-in screens and first-administrator setup. */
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

/**
 * "Remember me" keeps only the email address on this device (never the
 * password). Clearing the box forgets it.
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
