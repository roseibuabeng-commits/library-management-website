/**
 * Shared helpers: DOM, formatting, dates, CSV, files.
 * Kept dependency-free so every module (and the Node test suite) can import it.
 */

/* ------------------------------------------------------------------ 1. DOM */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/**
 * Create an element from an HTML string (first element node).
 * @param {string} html
 * @returns {Element}
 */
export function fromHTML(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Attribute-safe escaping (same rules, alias for intent). */
export const esc = escapeHtml;

export function debounce(fn, wait = 260) {
  let timer;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function on(root, event, selector, handler) {
  root.addEventListener(event, (e) => {
    const target = e.target.closest(selector);
    if (target && root.contains(target)) handler(e, target);
  });
}

/* -------------------------------------------------------------- 2. Numbers */
export function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}

export function plural(count, singular, pluralForm) {
  return count === 1 ? singular : pluralForm || `${singular}s`;
}

/** Percentage (0–100, integer) of part over total, safe for zero totals. */
export function percent(part, total) {
  if (!total) return 0;
  return Math.round((num(part) / num(total)) * 100);
}

export function formatNumber(value) {
  return new Intl.NumberFormat('en-GB').format(num(value));
}

export function initials(name = '') {
  return String(name)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';
}

/* ---------------------------------------------------------------- 3. Dates */
export const DAY_MS = 86400000;

export function now() {
  return Date.now();
}

export function toDate(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'object' && typeof value.toDate === 'function') return value.toDate();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toMillis(value) {
  const d = toDate(value);
  return d ? d.getTime() : null;
}

export function startOfDay(value = Date.now()) {
  const d = toDate(value) || new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function addDays(value, days) {
  const d = toDate(value) || new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12, 0, 0, 0).getTime();
}

/** Whole days from a to b (b - a), calendar based. */
export function daysBetween(a, b) {
  const da = startOfDay(a);
  const db = startOfDay(b);
  return Math.round((db - da) / DAY_MS);
}

export function formatDate(value, opts) {
  const d = toDate(value);
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-GB', opts || { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
}

export function formatDateTime(value) {
  const d = toDate(value);
  if (!d) return '—';
  return `${formatDate(d)} · ${new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d)}`;
}

export function formatTime(value) {
  const d = toDate(value);
  if (!d) return '—';
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

/** e.g. "3 days ago", "in 2 days", "today" */
export function relativeTime(value) {
  const ms = toMillis(value);
  if (ms == null) return '—';
  const diff = Date.now() - ms;
  const abs = Math.abs(diff);
  const minute = 60000;
  const hour = 3600000;
  if (abs < minute) return 'just now';
  if (abs < hour) {
    const m = Math.round(abs / minute);
    return diff > 0 ? `${m} min ago` : `in ${m} min`;
  }
  if (abs < DAY_MS) {
    const h = Math.round(abs / hour);
    return diff > 0 ? `${h} ${plural(h, 'hour')} ago` : `in ${h} ${plural(h, 'hour')}`;
  }
  const days = Math.round(abs / DAY_MS);
  if (days === 1) return diff > 0 ? 'yesterday' : 'tomorrow';
  if (days < 30) return diff > 0 ? `${days} days ago` : `in ${days} days`;
  const months = Math.round(days / 30);
  if (months < 12) return diff > 0 ? `${months} ${plural(months, 'month')} ago` : `in ${months} ${plural(months, 'month')}`;
  const years = Math.round(months / 12);
  return diff > 0 ? `${years} ${plural(years, 'year')} ago` : `in ${years} ${plural(years, 'year')}`;
}

export function toInputDate(value) {
  const d = toDate(value);
  if (!d) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function monthKey(value) {
  const d = toDate(value) || new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function monthLabel(key) {
  const [y, m] = String(key).split('-');
  const idx = Number(m) - 1;
  return `${MONTHS[idx] || '?'} ${String(y).slice(2)}`;
}

export function monthName(key) {
  const [y, m] = String(key).split('-');
  return `${MONTHS[Number(m) - 1] || '?'} ${y}`;
}

/** Last n month keys ending with the current month. */
export function recentMonthKeys(n = 6, from = Date.now()) {
  const d = toDate(from) || new Date();
  const keys = [];
  for (let i = n - 1; i >= 0; i--) {
    const cur = new Date(d.getFullYear(), d.getMonth() - i, 1);
    keys.push(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/* -------------------------------------------------------------- 4. Strings */
export function uid(prefix = '') {
  const rand = (globalThis.crypto && globalThis.crypto.randomUUID)
    ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  return `${prefix}${rand}`;
}

export function titleCase(value = '') {
  return String(value)
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function slugify(value = '') {
  return String(value).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function truncate(value, length = 80) {
  const s = String(value ?? '');
  return s.length > length ? `${s.slice(0, length - 1).trimEnd()}…` : s;
}

export function sortBy(list, key, dir = 'asc') {
  const factor = dir === 'desc' ? -1 : 1;
  return [...list].sort((a, b) => {
    const va = typeof key === 'function' ? key(a) : a?.[key];
    const vb = typeof key === 'function' ? key(b) : b?.[key];
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * factor;
    return String(va).localeCompare(String(vb), 'en', { numeric: true }) * factor;
  });
}

export function unique(list) {
  return Array.from(new Set(list.filter(Boolean)));
}

export function groupBy(list, keyFn) {
  const map = new Map();
  for (const item of list) {
    const key = typeof keyFn === 'function' ? keyFn(item) : item[keyFn];
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

export function formatBytes(bytes) {
  const n = num(bytes);
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

/** Human label for a copy barcode pieces etc. */
export function pad(n, width = 3) {
  return String(n).padStart(width, '0');
}

/* ------------------------------------------------------------------ 5. CSV */
export function toCsv(rows, columns) {
  const cols = columns || Object.keys(rows[0] || {});
  const escapeCell = (value) => {
    if (value == null) return '';
    if (typeof value === 'number') return String(value);
    if (value instanceof Date) return value.toISOString();
    const s = String(value);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = cols.map((c) => escapeCell(typeof c === 'object' ? c.label : titleCase(c))).join(',');
  const body = rows.map((row) => cols.map((c) => {
    const key = typeof c === 'object' ? c.key : c;
    const raw = typeof key === 'function' ? key(row) : row?.[key];
    return escapeCell(raw);
  }).join(','));
  return [header, ...body].join('\r\n');
}

export function downloadBlob(content, filename, type = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadCsv(rows, filename, columns) {
  // BOM keeps Excel happy with UTF-8 characters used in Ghanaian names/titles.
  downloadBlob(`\uFEFF${toCsv(rows, columns)}`, filename.endsWith('.csv') ? filename : `${filename}.csv`, 'text/csv;charset=utf-8');
}

/* ---------------------------------------------------------------- 6. Files */
export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export function readFileAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Could not read file'));
    reader.readAsArrayBuffer(file);
  });
}

export function fileExtension(name = '') {
  const m = String(name).match(/\.([a-z0-9]+)$/i);
  return m ? m[1].toLowerCase() : '';
}

/** Simple client-side CSV parser (handles quoted fields, CRLF). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch === '\r') { /* ignore */ }
    else field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

export function isEmail(value = '') {
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(value).trim());
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
