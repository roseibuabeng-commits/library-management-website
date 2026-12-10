/**
 * UI kit: toasts, dialogs, tables, pagination, form helpers.
 * All output is escaped by default; callers pass plain data, not HTML, for
 * anything that could contain user input.
 */
import { escapeHtml as esc, titleCase, unique } from './util.js';
import { icon } from './icons.js';
import { ROLE_LABELS } from './permissions.js';

/* ---------------------------------------------------------------- toasts */
function toastStack() {
  let stack = document.querySelector('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    stack.setAttribute('role', 'status');
    stack.setAttribute('aria-live', 'polite');
    document.body.appendChild(stack);
  }
  return stack;
}

const TOAST_ICONS = { success: 'checkCircle', error: 'xCircle', warn: 'alert', info: 'info' };

/**
 * @param {string} message
 * @param {'success'|'error'|'warn'|'info'} [type]
 * @param {{title?: string, timeout?: number}} [options]
 */
export function toast(message, type = 'success', options = {}) {
  const stack = toastStack();
  const node = document.createElement('div');
  node.className = `toast toast-${type}`;
  node.innerHTML = `
    <span class="toast-icon">${icon(TOAST_ICONS[type] || 'info')}</span>
    <div class="toast-body">
      ${options.title ? `<div class="toast-title">${esc(options.title)}</div>` : ''}
      <div>${esc(message)}</div>
    </div>
    <button type="button" class="toast-close" aria-label="Dismiss">${icon('x')}</button>`;
  const remove = () => {
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 200);
  };
  node.querySelector('.toast-close').addEventListener('click', remove);
  stack.appendChild(node);
  const timeout = options.timeout ?? (type === 'error' ? 8000 : 4500);
  if (timeout) setTimeout(remove, timeout);
  return remove;
}

export const notifySuccess = (msg, title) => toast(msg, 'success', { title });
export const notifyError = (msg, title) => toast(msg, 'error', { title });
export const notifyInfo = (msg, title) => toast(msg, 'info', { title });
export const notifyWarn = (msg, title) => toast(msg, 'warn', { title });

/* ---------------------------------------------------------------- modals */
let openModalCount = 0;

/**
 * @param {{title: string, subtitle?: string, body: string, footer?: string, size?: 'md'|'lg'|'xl', onMount?: Function, className?: string}} config
 * @returns {{close: Function, root: HTMLElement, body: HTMLElement, footer: HTMLElement|null}}
 */
export function openModal(config) {
  const sizeClass = config.size === 'lg' ? 'modal-lg' : config.size === 'xl' ? 'modal-xl' : '';
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal ${sizeClass} ${config.className || ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal-header">
        <div>
          <h2 id="modal-title">${esc(config.title)}</h2>
          ${config.subtitle ? `<div class="sub">${esc(config.subtitle)}</div>` : ''}
        </div>
        <button type="button" class="modal-close" data-modal-close aria-label="Close dialog">${icon('x')}</button>
      </div>
      <div class="modal-body"></div>
      ${config.footer ? '<div class="modal-footer"></div>' : ''}
    </div>`;
  const body = backdrop.querySelector('.modal-body');
  body.innerHTML = config.body || '';
  const footer = backdrop.querySelector('.modal-footer');
  if (footer && config.footer) footer.innerHTML = config.footer;

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    openModalCount = Math.max(0, openModalCount - 1);
    if (!openModalCount) document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    if (typeof config.onClose === 'function') config.onClose();
  }
  function onKey(e) {
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') {
      const focusables = backdrop.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelectorAll('[data-modal-close]').forEach((btn) => btn.addEventListener('click', close));
  document.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);
  document.body.classList.add('modal-open');
  openModalCount += 1;

  setTimeout(() => {
    const target = body.querySelector('input:not([type=hidden]):not([disabled]), select, textarea, button');
    if (target) target.focus();
  }, 60);

  if (typeof config.onMount === 'function') config.onMount({ body, footer, close, root: backdrop });
  return { close, root: backdrop, body, footer };
}

/** Promise based confirmation dialog. */
export function confirmDialog({ title = 'Are you sure?', message = '', confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, details = '' }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const modal = openModal({
      title,
      body: `
        <p style="margin:0;color:var(--ink-600)">${esc(message)}</p>
        ${details ? `<div class="alert alert-info mt-2">${icon('info')}<div>${esc(details)}</div></div>` : ''}`,
      footer: `
        <button type="button" class="btn btn-secondary" data-cancel>${esc(cancelLabel)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmLabel)}</button>`,
      onMount: ({ root, close }) => {
        root.querySelector('[data-cancel]').addEventListener('click', () => { finish(false); close(); });
        root.querySelector('[data-confirm]').addEventListener('click', () => { finish(true); close(); });
        root.querySelector('[data-confirm]').focus();
      },
      onClose: () => finish(false)
    });
    return modal;
  });
}

/* --------------------------------------------------------------- snippets */
export function badge(text, tone = 'default', withDot = true) {
  const toneClass = tone && tone !== 'default' ? `badge-${tone}` : '';
  return `<span class="badge ${toneClass} ${withDot ? '' : 'no-dot'}">${esc(titleCase(String(text || '—')))}</span>`;
}

const BOOK_STATUS_TONES = { active: 'green', archived: 'default' };
const COPY_STATUS_TONES = { available: 'green', borrowed: 'amber', reserved: 'blue', lost: 'red', damaged: 'red', repair: 'amber', withdrawn: 'default' };
const LOAN_STATUS_TONES = { active: 'blue', returned: 'green', overdue: 'red', lost: 'red', damaged: 'amber' };
const RESERVATION_STATUS_TONES = { pending: 'amber', ready: 'teal', fulfilled: 'green', cancelled: 'default', expired: 'default' };

export function statusBadge(status, kind = 'loan') {
  const map = kind === 'copy' ? COPY_STATUS_TONES : kind === 'book' ? BOOK_STATUS_TONES : kind === 'reservation' ? RESERVATION_STATUS_TONES : LOAN_STATUS_TONES;
  return badge(status, map[status] || 'default');
}

export function roleBadge(role) {
  const tones = { super_admin: 'navy', librarian: 'teal', library_staff: 'blue', student: 'default' };
  return badge(ROLE_LABELS[role] || role, tones[role] || 'default');
}

export function avatar(name, variant = '') {
  const clean = String(name || '?').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  const letters = (parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '');
  return `<span class="avatar ${variant}" aria-hidden="true">${esc(letters.toUpperCase())}</span>`;
}

export function emptyState({ iconName = 'archive', title = 'Nothing here yet', message = '', action = '' } = {}) {
  return `
    <div class="empty-state">
      <div class="empty-icon">${icon(iconName)}</div>
      <h3>${esc(title)}</h3>
      ${message ? `<p>${esc(message)}</p>` : ''}
      ${action}
    </div>`;
}

export function loadingBlock(message = 'Loading…') {
  return `<div class="loading-block"><span class="spinner spinner-dark spinner-lg"></span><span>${esc(message)}</span></div>`;
}

export function errorBlock(message = 'Something went wrong.', retry = '') {
  return `
    <div class="empty-state">
      <div class="empty-icon" style="background:var(--red-50);color:var(--red-600)">${icon('alert')}</div>
      <h3>We could not load this view</h3>
      <p>${esc(message)}</p>
      ${retry}
    </div>`;
}

export function setButtonLoading(button, loading, loadingLabel = 'Working…') {
  if (!button) return;
  if (loading) {
    button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner"></span><span>${esc(loadingLabel)}</span>`;
  } else {
    button.disabled = false;
    if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
  }
}

export function showFieldError(input, message) {
  const field = input.closest('.field') || input.parentElement;
  if (!field) return;
  field.classList.add('has-error');
  let msg = field.querySelector('.error-msg');
  if (!msg) {
    msg = document.createElement('div');
    msg.className = 'error-msg';
    field.appendChild(msg);
  }
  msg.textContent = message;
  input.setAttribute('aria-invalid', 'true');
}

export function clearFieldError(input) {
  const field = input.closest('.field') || input.parentElement;
  if (!field) return;
  field.classList.remove('has-error');
  const msg = field.querySelector('.error-msg');
  if (msg) msg.textContent = '';
  input.removeAttribute('aria-invalid');
}

export function clearFormErrors(form) {
  form.querySelectorAll('.has-error').forEach((el) => el.classList.remove('has-error'));
  form.querySelectorAll('.error-msg').forEach((el) => { el.textContent = ''; });
  form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
}

/**
 * Validate a form.
 * @param {HTMLFormElement} form
 * @param {Record<string, {label?: string, required?: boolean, min?: number, max?: number, pattern?: RegExp, message?: string, validate?: Function}>} rules
 * @returns {{valid: boolean, values: Record<string, any>, errors: Record<string, string>}}
 */
export function validateForm(form, rules = {}) {
  clearFormErrors(form);
  const values = formValues(form);
  const errors = {};
  for (const [name, rule] of Object.entries(rules)) {
    const value = values[name];
    const isBlank = value == null || String(value).trim() === '';
    let error = '';
    if (rule.required && isBlank) error = `${rule.label || titleCase(name)} is required.`;
    else if (!isBlank) {
      if (rule.min != null && String(value).trim().length < rule.min) {
        error = `${rule.label || titleCase(name)} must be at least ${rule.min} characters.`;
      } else if (rule.max != null && String(value).trim().length > rule.max) {
        error = `${rule.label || titleCase(name)} must be ${rule.max} characters or fewer.`;
      } else if (rule.pattern && !rule.pattern.test(String(value).trim())) {
        error = rule.message || `${rule.label || titleCase(name)} is not in the expected format.`;
      } else if (typeof rule.validate === 'function') {
        const result = rule.validate(value, values);
        if (result) error = result;
      }
    }
    if (error) {
      errors[name] = error;
      const input = form.elements[name];
      if (input) {
        if (input instanceof RadioNodeList) {
          if (input[0]) showFieldError(input[0], error);
        } else {
          showFieldError(input, error);
        }
      }
    }
  }
  if (Object.keys(errors).length) {
    const first = form.elements[Object.keys(errors)[0]];
    const node = first instanceof RadioNodeList ? first[0] : first;
    if (node && node.focus) node.focus();
  }
  return { valid: Object.keys(errors).length === 0, values, errors };
}

export function formValues(form) {
  const values = {};
  const data = new FormData(form);
  for (const [key, value] of data.entries()) {
    if (values[key] === undefined) values[key] = value;
    else if (Array.isArray(values[key])) values[key].push(value);
    else values[key] = [values[key], value];
  }
  form.querySelectorAll('input[type=checkbox]').forEach((cb) => {
    if (cb.name) values[cb.name] = cb.checked;
  });
  form.querySelectorAll('input[type=checkbox][name$="[]"]').forEach((cb) => {
    const base = cb.name.replace('[]', '');
    if (!Array.isArray(values[base])) values[base] = [];
    if (cb.checked && !values[base].includes(cb.value)) values[base].push(cb.value);
  });
  return values;
}

/* ------------------------------------------------------------- pagination */
export function paginate(items, page = 1, perPage = 10) {
  const safePerPage = Math.max(1, Number(perPage) || 10);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safePerPage));
  const current = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const start = (current - 1) * safePerPage;
  return {
    items: items.slice(start, start + safePerPage),
    page: current,
    perPage: safePerPage,
    total,
    totalPages,
    from: total === 0 ? 0 : start + 1,
    to: Math.min(start + safePerPage, total)
  };
}

export function paginationHtml({ page, totalPages, from, to, total }) {
  if (!total) return '';
  const numbers = [];
  const push = (n) => numbers.push(n);
  const windowSize = 5;
  let start = Math.max(1, page - Math.floor(windowSize / 2));
  let end = Math.min(totalPages, start + windowSize - 1);
  start = Math.max(1, Math.min(start, end - windowSize + 1));
  if (start > 1) { push(1); if (start > 2) push('…'); }
  for (let i = start; i <= end; i++) push(i);
  if (end < totalPages) { if (end < totalPages - 1) push('…'); push(totalPages); }
  return `
    <div class="pagination">
      <div class="small muted">Showing <strong>${from}–${to}</strong> of <strong>${total}</strong></div>
      <div class="pages">
        <button type="button" class="page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Previous page">${icon('chevronLeft')}</button>
        ${numbers.map((n) => (n === '…'
          ? '<span class="page-btn" style="pointer-events:none;border-color:transparent;background:none">…</span>'
          : `<button type="button" class="page-btn ${n === page ? 'is-current' : ''}" data-page="${n}" ${n === page ? 'aria-current="page"' : ''}>${n}</button>`)).join('')}
        <button type="button" class="page-btn" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''} aria-label="Next page">${icon('chevronRight')}</button>
      </div>
    </div>`;
}

/** Attach pagination click handling to a container. */
export function bindPagination(container, onPage) {
  if (!container) return;
  container.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-page]');
    if (!btn || btn.disabled || btn.dataset.page === '…') return;
    const page = Number(btn.dataset.page);
    if (Number.isFinite(page)) onPage(page);
  });
}

/* ----------------------------------------------------------------- misc */
export function selectOptions(values, selected, { placeholder = 'All', escape = true } = {}) {
  const opts = values.map((v) => {
    const value = typeof v === 'object' ? v.value : v;
    const label = typeof v === 'object' ? v.label : v;
    return `<option value="${escape ? esc(value) : value}" ${String(value) === String(selected) ? 'selected' : ''}>${escape ? esc(label) : label}</option>`;
  });
  return [placeholder ? `<option value="">${esc(placeholder)}</option>` : '', ...opts].join('');
}

export function uniqueOptions(list, field) {
  return unique(list.map((item) => item[field])).sort((a, b) => String(a).localeCompare(String(b)));
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text));
    toast('Copied to clipboard', 'success');
  } catch {
    toast('Copy not available in this browser. Select the text manually.', 'warn');
  }
}

/** Trigger a printable region using the browser print dialog. */
export function printWithHeader(title, node) {
  const existing = document.getElementById('print-region');
  if (existing) existing.remove();
  const region = node || document.getElementById('main-content');
  if (!region) return;
  const wrapper = document.createElement('div');
  wrapper.id = 'print-region';
  const header = document.createElement('div');
  header.className = 'print-header';
  header.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px">
      <div>
        <div style="font-size:15pt;font-weight:700;color:#0b2545">TSS Library</div>
        <div style="font-size:9pt;color:#475467">Tema Secondary School · Community 11, Tema, Ghana</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:11pt;font-weight:600">${title}</div>
        <div style="font-size:8.5pt;color:#475467">Printed ${new Date().toLocaleString('en-GB')}</div>
      </div>
    </div>`;
  wrapper.appendChild(header);
  wrapper.appendChild(region.cloneNode(true));
  document.body.appendChild(wrapper);
  document.body.classList.add('printing-region');
  const cleanup = () => {
    wrapper.remove();
    document.body.classList.remove('printing-region');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 1500);
}

export function sparkline(values, color = 'var(--teal-500)') {
  if (!values.length) return '';
  const max = Math.max(...values, 1);
  const w = 120;
  const h = 32;
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 4) - 2).toFixed(1)}`).join(' ');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${points}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
