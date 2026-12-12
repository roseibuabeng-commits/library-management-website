/**
 * Public library information.
 *
 * The administrator types the library's own details in System Settings. This
 * script copies the saved values onto the public pages; when a value has not
 * been recorded yet it shows a neutral placeholder instead of inventing one.
 */
import { initDb } from '../core/db.js';
import { getSettings } from '../services/settings.js';

function apply(settings) {
  document.querySelectorAll('[data-library]').forEach((el) => {
    const field = el.dataset.library;
    let value = settings[field];
    if (field === 'shelves') value = settings.shelfCount ? `${settings.shelfCount} shelves` : '';
    if (value === null || value === undefined) value = '';
    value = String(value).trim();
    if (!value && field === 'email') value = 'tsslibrarymanagement@gmail.com';
    if (!value) value = el.dataset.empty || 'Not recorded yet';
    if (el.tagName === 'A' && field === 'email') {
      el.textContent = value;
      el.href = `mailto:${value}`;
    } else if (el.tagName === 'A' && field === 'phone') {
      el.textContent = value;
      if (el.dataset.empty && !String(settings.phone || '').trim()) el.removeAttribute('href');
      else el.href = `tel:${value.replace(/[^+0-9]/g, '')}`;
    } else {
      el.textContent = value;
    }
  });
  document.querySelectorAll('[data-library-if]').forEach((el) => {
    const value = String(settings[el.dataset.libraryIf] || '').trim();
    el.hidden = !value;
    if (value) el.textContent = value;
  });
}

(async () => {
  try {
    await initDb();
    apply(await getSettings());
  } catch (err) {
    console.warn('[tss] library information could not be loaded', err);
  }
})();
