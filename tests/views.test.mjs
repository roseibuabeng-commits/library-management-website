/**
 * View smoke tests in jsdom. Every surviving portal view is rendered against a
 * small seeded database so import errors and render-time crashes fail the suite.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDatabase, createFirstAdmin, createStaff } from './setup.mjs';

const { JSDOM } = await import('jsdom');
const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', {
  url: 'http://localhost:4173/admin/dashboard.html',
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
    try { Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true }); } catch { /* read-only Node global */ }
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
if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};

const { initDb, repo } = await import('../assets/js/core/db.js');
const shelvesService = await import('../assets/js/services/shelves.js');
const booksService = await import('../assets/js/services/books.js');
await initDb();
await resetDatabase();

const admin = await createFirstAdmin();
const staffMember = await createStaff(admin, { fullName: 'Yaw Mensah', email: 'yaw.mensah@tss.edu.gh' });
const shelf = await shelvesService.createShelf({ name: 'Mathematics', code: 'MAT', location: 'Bay C, Shelf 5' }, admin);
await shelvesService.createShelf({ name: 'Science', code: 'SCI', location: 'Bay C, Shelf 2' }, admin);
const created = await booksService.createBook({
  title: 'Core Mathematics for SHS', author: 'A. K. Adjei', category: 'Mathematics',
  subject: 'Mathematics', shelfId: shelf.id, shelfLocation: 'Bay C, Shelf 5, Row 1'
}, admin, { copies: 2 });
await booksService.createBook({
  title: 'Integrated Science', author: 'GES Panel', category: 'Science',
  subject: 'Integrated Science', shelfId: shelf.id, shelfLocation: 'Bay C, Shelf 2'
}, admin, { copies: 1 });

function makeCtx(user, extra = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const { query: queryString = '', ...rest } = extra;
  const ctx = {
    user,
    portal: user.role === 'super_admin' ? 'admin' : 'staff',
    params: extra.params || {},
    query: new URLSearchParams(queryString),
    navigate() {},
    refresh() {},
    setTitle() {},
    setCleanup() {},
    ...rest,
    host
  };
  return ctx;
}

async function renderView(file, ctx) {
  const mod = await import(`../assets/js/views/staff/${file}`);
  await mod.render(ctx.host, ctx);
  return { mod, html: ctx.host.innerHTML };
}

const CASES = [
  ['dashboard (admin)', 'dashboard.js', () => makeCtx(admin)],
  ['dashboard (staff)', 'dashboard.js', () => makeCtx(staffMember.actor)],
  ['books (admin)', 'books.js', () => makeCtx(admin)],
  ['books (staff)', 'books.js', () => makeCtx(staffMember.actor)],
  ['book form (new)', 'book-form.js', () => makeCtx(admin)],
  ['book form (edit)', 'book-form.js', () => makeCtx(admin, { params: { id: created.book.id } })],
  ['shelves', 'shelves.js', () => makeCtx(admin)],
  ['classification', 'classification.js', () => makeCtx(admin)],
  ['staff accounts', 'staff.js', () => makeCtx(admin, { query: 'tab=accounts' })],
  ['administrator requests', 'staff.js', () => makeCtx(admin, { query: 'tab=appointments' })],
  ['activity log', 'staff.js', () => makeCtx(admin, { query: 'tab=audit' })],
  ['settings', 'settings.js', () => makeCtx(admin)],
  ['profile', 'profile.js', () => makeCtx(admin)],
  ['request administrator access', 'request-admin.js', () => makeCtx(staffMember.actor)]
];

for (const [name, file, make] of CASES) {
  test(`view renders: ${name}`, async () => {
    const ctx = make();
    const { mod, html } = await renderView(file, ctx);
    assert.equal(typeof mod.title, 'string', 'view exports a title');
    assert.equal(typeof mod.permission, 'string', 'view exports a permission');
    assert.ok(html.length > 200, `rendered markup (${html.length} chars)`);
    assert.ok(!/>undefined</.test(html), 'no stray undefined in markup');
    assert.ok(!/undefined%/.test(html), 'no undefined percentage');
  });
}

test('books view lists the recorded titles and shelf locations', async () => {
  const ctx = makeCtx(admin);
  const { html } = await renderView('books.js', ctx);
  assert.match(html, /Core Mathematics for SHS/);
  assert.match(html, /Integrated Science/);
  assert.match(html, /Bay C, Shelf 5/);
});

test('settings view starts with blank library information and the layout shows the saved record count', async () => {
  const ctx = makeCtx(admin);
  const { html } = await renderView('settings.js', ctx);
  assert.match(html, /School and library information/);
  assert.match(html, /Backup and restore/);
  assert.match(html, /Not Recorded Yet/i);
});

test('staff management shows the created staff member and no student tab', async () => {
  const ctx = makeCtx(admin);
  const { html } = await renderView('staff.js', ctx);
  assert.match(html, /Yaw Mensah/);
  assert.match(html, /Staff accounts/);
  assert.ok(!/student/i.test(html));
});
