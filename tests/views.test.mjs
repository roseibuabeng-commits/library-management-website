/**
 * View smoke tests. Every portal view is rendered into a real DOM (jsdom) with
 * the demo dataset, so syntax errors, bad imports and render-time crashes are
 * caught here instead of in the browser.
 *
 * Run with: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

/* ------------------------------------------------------------ browser env */
const { JSDOM } = await import('jsdom');
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="main-content"></div></body></html>', {
  url: 'http://localhost:4173/staff/',
  pretendToBeVisual: true
});
const { window } = dom;

for (const key of [
  'HTMLElement', 'HTMLAnchorElement', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement',
  'HTMLCanvasElement', 'Element', 'Node', 'NodeList', 'Event', 'CustomEvent', 'MouseEvent',
  'KeyboardEvent', 'FormData', 'DOMParser', 'getComputedStyle', 'FileReader', 'Blob', 'File',
  'location', 'navigator', 'history', 'CSS'
]) {
  if (window[key] !== undefined) {
    try {
      Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
    } catch {
      /* some Node globals are read-only; the jsdom value is not needed */
    }
  }
}
globalThis.window = window;
globalThis.document = window.document;
globalThis.self = window;
window.scrollTo = () => {};
window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
window.URL.createObjectURL = window.URL.createObjectURL || (() => 'blob:mock');
window.URL.revokeObjectURL = window.URL.revokeObjectURL || (() => {});
globalThis.URL.createObjectURL = window.URL.createObjectURL;
globalThis.URL.revokeObjectURL = window.URL.revokeObjectURL;
if (!window.requestAnimationFrame) window.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);

/* --------------------------------------------------------------- fixtures */
const { initDb, repo } = await import('../assets/js/core/db.js');
const { auth } = await import('../assets/js/core/auth.js');
await initDb();

const admin = await auth.signInStaff('akosua.boateng@tss.edu.gh', 'admin2026');
const staffUser = admin;

const student = await auth.signInStudent('TSS2024001', 'student2026');

function makeCtx(user, portal, extra = {}) {
  const host = document.createElement('div');
  document.getElementById('main-content').appendChild(host);
  return {
    user,
    portal,
    params: {},
    query: new URLSearchParams(),
    navigate() {},
    refresh() {},
    setTitle() {},
    setCleanup() {},
    host,
    ...extra
  };
}

async function renderView(modulePath, ctx) {
  const mod = await import(modulePath);
  await mod.render(ctx.host, ctx);
  return { mod, html: ctx.host.innerHTML };
}

/* ------------------------------------------------------------------ staff */
const STAFF_VIEWS = [
  ['dashboard', './views/staff/dashboard.js', {}],
  ['books', './views/staff/books.js', {}],
  ['book-form (new)', './views/staff/book-form.js', {}],
  ['shelves', './views/staff/shelves.js', {}],
  ['circulation', './views/staff/circulation.js', {}],
  ['reservations', './views/staff/reservations.js', {}],
  ['students', './views/staff/students.js', {}],
  ['digital', './views/staff/digital.js', {}],
  ['classification', './views/staff/classification.js', {}],
  ['approvals', './views/staff/approvals.js', {}],
  ['reports', './views/staff/reports.js', {}],
  ['notifications', './views/staff/notifications.js', {}],
  ['staff', './views/staff/staff.js', {}],
  ['support', './views/staff/support.js', {}],
  ['settings', './views/staff/settings.js', {}],
  ['profile', './views/staff/profile.js', {}],
  ['request-admin', './views/staff/request-admin.js', {}]
];

for (const [name, file, extra] of STAFF_VIEWS) {
  test(`staff view renders: ${name}`, async () => {
    const ctx = makeCtx(staffUser, 'staff', extra);
    const { mod, html } = await renderView(`../assets/js/${file.slice(2)}`, ctx);
    assert.equal(typeof mod.title, 'string', 'view exports a title');
    assert.ok(html.length > 200, `view rendered markup (got ${html.length} chars)`);
    assert.ok(!/undefined<\/|>undefined</.test(html), 'no stray "undefined" text in markup');
  });
}

/* ---------------------------------------------------------------- student */
const STUDENT_VIEWS = [
  ['dashboard', './views/student/dashboard.js'],
  ['catalogue', './views/student/catalogue.js'],
  ['loans', './views/student/loans.js'],
  ['reservations', './views/student/reservations.js'],
  ['digital', './views/student/digital.js'],
  ['notifications', './views/student/notifications.js'],
  ['profile', './views/student/profile.js'],
  ['support', './views/student/support.js'],
  ['recommendations', './views/student/recommendations.js'],
  ['book-details', './views/student/book-details.js', { bookDetails: true }]
];

for (const [name, file, extra] of STUDENT_VIEWS) {
  test(`student view renders: ${name}`, async () => {
    const ctx = makeCtx(student, 'student', extra?.bookDetails
      ? { query: new URLSearchParams(`id=${(await repo.list('books', {}))[0].id}`) }
      : {});
    const { mod, html } = await renderView(`../assets/js/${file.slice(2)}`, ctx);
    assert.equal(typeof mod.title, 'string', 'view exports a title');
    assert.ok(html.length > 200, `view rendered markup (got ${html.length} chars)`);
    assert.ok(!/undefined<\/|>undefined</.test(html), 'no stray "undefined" text in markup');
  });
}

/* ---------------------------------------------------------- admin-only views */
const ADMIN_VIEWS = [
  ['permissions', './views/admin/permissions.js'],
  ['analytics', './views/admin/analytics.js']
];

for (const [name, file] of ADMIN_VIEWS) {
  test(`admin view renders: ${name}`, async () => {
    const ctx = makeCtx(staffUser, 'admin');
    const { mod, html } = await renderView(`../assets/js/${file.slice(2)}`, ctx);
    assert.equal(typeof mod.title, 'string', 'view exports a title');
    assert.ok(html.length > 200, `view rendered markup (got ${html.length} chars)`);
    assert.ok(!/undefined<\/|>undefined</.test(html), 'no stray "undefined" text in markup');
  });
}

/* ------------------------------------------------------------ edit route */
test('staff book edit form renders for an existing book', async () => {
  const books = await repo.list('books', {});
  const ctx = makeCtx(staffUser, 'staff', { params: { id: books[0].id } });
  const { html } = await renderView('../assets/js/views/staff/book-form.js', ctx);
  assert.ok(html.includes(books[0].title), 'edit form is populated with the book title');
});

/* ------------------------------------------------------------ interaction */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('staff books search and category filter narrow the table', async () => {
  const ctx = makeCtx(staffUser, 'staff');
  await renderView('../assets/js/views/staff/books.js', ctx);
  const before = ctx.host.querySelectorAll('tbody tr').length;
  assert.ok(before > 1, 'table starts with rows');

  const search = ctx.host.querySelector('#book-search');
  assert.ok(search, 'search input exists');
  search.value = 'mathematics';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  await wait(400);

  const rows = Array.from(ctx.host.querySelectorAll('tbody tr'));
  assert.ok(rows.length > 0, 'search returns matches');
  assert.ok(rows.length < before, 'search removes non-matching rows');
  for (const row of rows) {
    assert.match(row.textContent.toLowerCase(), /mathemat/, 'every visible row matches the query');
  }

  search.value = '';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  await wait(400);
  assert.equal(ctx.host.querySelectorAll('tbody tr').length, before, 'clearing the search restores the list');
});

test('student catalogue filters by availability', async () => {
  const ctx = makeCtx(student, 'student');
  await renderView('../assets/js/views/student/catalogue.js', ctx);
  const total = ctx.host.querySelectorAll('.book-card').length;
  assert.ok(total > 0, 'catalogue renders book cards');

  const select = ctx.host.querySelector('select');
  assert.ok(select, 'filter select exists');
  select.value = 'available';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  await wait(120);
  const after = ctx.host.querySelectorAll('.book-card').length;
  assert.ok(after <= total, 'availability filter narrows or keeps the result set');
});

test('staff notifications tab switches between all and unread', async () => {
  const ctx = makeCtx(staffUser, 'staff');
  await renderView('../assets/js/views/staff/notifications.js', ctx);
  const tabs = ctx.host.querySelectorAll('[data-filter]');
  if (!tabs.length) return; // view uses a different tab mechanism
  const unread = Array.from(tabs).find((t) => t.dataset.filter === 'unread');
  if (!unread) return;
  unread.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(80);
  assert.ok(unread.classList.contains('is-active'), 'unread tab becomes active');
});

test('settings information centre switches between its sections', async () => {
  const ctx = makeCtx(staffUser, 'staff');
  await renderView('../assets/js/views/staff/settings.js', ctx);
  assert.ok(ctx.host.querySelector('#school-form'), 'school section renders first');
  const policies = ctx.host.querySelector('#settings-tabs [data-tab="policies"]');
  assert.ok(policies, 'policy tab exists');
  policies.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(80);
  assert.ok(ctx.host.querySelector('#policy-form'), 'policy form replaces the panel');
  const approvalsTab = ctx.host.querySelector('#settings-tabs [data-tab="approvals"]');
  approvalsTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(80);
  assert.ok(ctx.host.querySelector('[data-approval]'), 'approval switches render');
});

test('approval centre lists requests and switches tabs', async () => {
  const ctx = makeCtx(staffUser, 'staff');
  await renderView('../assets/js/views/staff/approvals.js', ctx);
  await wait(150);
  const tabs = ctx.host.querySelectorAll('#approval-tabs [data-tab]');
  assert.ok(tabs.length >= 4, 'pending, approved, rejected and all tabs exist');
  const approved = Array.from(tabs).find((t) => t.dataset.tab === 'approved');
  approved.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await wait(150);
  assert.ok(approved.classList.contains('is-active'), 'clicked tab becomes active');
});

test('request-admin page shows the access request form to ordinary staff', async () => {
  const { auth } = await import('../assets/js/core/auth.js');
  const desk = await auth.signInStaff('efua.danso@tss.edu.gh', 'staff2026');
  const ctx = makeCtx(desk, 'staff');
  const { html } = await renderView('../assets/js/views/staff/request-admin.js', ctx);
  assert.match(html, /Request administrator access/i);
  assert.match(html, /id="admin-request-form"/);
  assert.match(html, /Full name/);
  assert.match(html, /Phone number \(optional\)/);
  assert.match(html, /Reason for requesting administrator access/);
  assert.match(html, /never grants administrator rights/i);
});
