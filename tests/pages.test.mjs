/**
 * Multi-page structure tests: every registry entry has a real document, every
 * document loads the guard, every internal link and asset resolves, and the two
 * portals contain no student or online references.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const PORTALS = ['staff', 'admin'];
const htmlFiles = [
  'index.html',
  ...PORTALS.flatMap((portal) => fs.readdirSync(path.join(root, portal))
    .filter((name) => name.endsWith('.html'))
    .map((name) => `${portal}/${name}`))
];

const { PAGES, NAV, PORTAL_HOME } = await import('../assets/js/portal/pages.js');
const { PAGE_FILES, pageHref, loginHref } = await import('../assets/js/portal/links.js');

test('only the staff and administrator portals exist', () => {
  assert.deepEqual(Object.keys(PAGES).sort(), ['admin', 'staff']);
  assert.equal(fs.existsSync(path.join(root, 'student')), false);
  for (const page of htmlFiles) {
    const html = read(page);
    assert.ok(!/\/student\//.test(html), `${page} still links to the student portal`);
    assert.ok(!/about\.html|contact\.html/.test(html), `${page} links to a deleted public page`);
  }
});

test('every registered page has a real HTML document and module', () => {
  for (const portal of PORTALS) {
    for (const [id, entry] of Object.entries(PAGES[portal])) {
      assert.equal(typeof entry.permission, 'string', `${portal}/${id} has no permission`);
      assert.equal(typeof entry.module, 'function', `${portal}/${id} has no module loader`);
      const file = PAGE_FILES[portal][id];
      assert.ok(file, `${portal}/${id} has no file in PAGE_FILES`);
      assert.ok(fs.existsSync(path.join(root, portal, file)), `missing ${portal}/${file}`);
    }
    assert.equal(typeof PORTAL_HOME[portal], 'string');
  }
});

test('every protected document declares a registered page and loads the guard', () => {
  for (const file of htmlFiles) {
    const html = read(file);
    const portal = html.match(/data-portal="(\w+)"/)?.[1];
    const pageId = html.match(/data-page="([\w-]+)"/)?.[1];
    if (!portal || !pageId) {
      assert.ok(file === 'index.html' || file.endsWith('/login.html') || file.endsWith('/setup.html') || file.endsWith('/index.html'), `${file} has no data-portal/data-page`);
      continue;
    }
    assert.ok(PAGES[portal], `${file} declares unknown portal ${portal}`);
    assert.ok(PAGES[portal][pageId], `${file} declares unregistered page ${pageId}`);
    assert.match(html, /<script type="module" src="\/assets\/js\/portal\/page\.js">/, `${file} does not load the guard`);
    assert.match(html, /id="portal-shell"/, `${file} has no mount point`);
    assert.match(html, /<link rel="stylesheet" href="\/assets\/css\/main\.css">/, `${file} does not load main.css`);
  }
});

test('every internal link and asset reference resolves on disk', () => {
  const missing = [];
  for (const file of htmlFiles) {
    const html = read(file);
    for (const match of html.matchAll(/(?:href|src)="(\/[^"#?]+)"/g)) {
      const target = match[1].slice(1);
      if (!/\.(html|js|css|svg|jpe?g|png|webp|ico)$/.test(target)) continue;
      if (!fs.existsSync(path.join(root, target))) missing.push(`${file} -> ${match[1]}`);
    }
    for (const match of html.matchAll(/href="(mailto:[^"]+)"/g)) {
      assert.ok(match[1].includes('@'), `${file} has a malformed mailto link`);
    }
  }
  assert.deepEqual(missing, []);
});

test('navigation items point at registered, permission-checked pages', () => {
  const catalog = new Set([
    ...Object.values(PAGES.staff), ...Object.values(PAGES.admin)
  ].map((entry) => entry.permission));
  for (const portal of PORTALS) {
    const links = NAV[portal].flatMap((group) => group.items);
    assert.ok(links.length > 0, `${portal} navigation is empty`);
    for (const item of links) {
      assert.ok(catalog.has(item.permission), `${portal} nav ${item.id} has an unknown permission`);
      assert.ok(fs.existsSync(path.join(root, portal, item.file)), `${portal} nav ${item.id} points at missing ${item.file}`);
      assert.ok(PAGES[portal][item.id], `${portal} nav ${item.id} is not a registered page`);
    }
  }
});

test('page URLs are built from the registry', () => {
  assert.equal(pageHref('books', {}, { portal: 'staff' }), '/staff/books.html');
  assert.equal(pageHref('books', {}, { portal: 'admin' }), '/admin/book-management.html');
  assert.equal(pageHref('books.edit', { id: 'bk_1' }, { portal: 'staff' }), '/staff/edit-book.html?id=bk_1');
  assert.equal(pageHref('settings', {}, { portal: 'admin' }), '/admin/settings.html');
  assert.match(loginHref('staff'), /^\/staff\/login\.html/);
  assert.match(loginHref('admin', '/admin/books.html'), /^\/admin\/login\.html\?next=/);
});

test('sign-in screens carry the required title, email/password, show-password and remember controls', () => {
  const staff = read('staff/login.html');
  assert.match(staff, /Library Staff Login/i);
  assert.match(staff, /Tema Secondary School/i);
  assert.match(staff, /name="email"[^>]*type="email"/);
  assert.match(staff, /name="password"[^>]*type="password"/);
  assert.match(staff, /data-toggle-password="password"/);
  assert.match(staff, /name="remember"/);
  assert.match(staff, /forgot-link/);
  assert.match(staff, /\/assets\/js\/portal\/staff-login\.js/);

  const admin = read('admin/login.html');
  assert.match(admin, /Administrator/i);
  assert.match(admin, /data-toggle-password="password"/);
  assert.match(admin, /name="remember"/);
  assert.match(admin, /\/assets\/js\/portal\/admin-login\.js/);
});

test('first-administrator setup exists and no HTML or JS hardcodes credentials', () => {
  const setup = read('admin/setup.html');
  assert.match(setup, /full name/i);
  assert.match(setup, /name="email"/);
  assert.match(setup, /name="password"/);
  assert.match(setup, /name="confirm"/);
  assert.match(setup, /authorised/);
  assert.match(setup, /\/assets\/js\/portal\/admin-setup\.js/);

  const suspicious = [];
  for (const file of [...htmlFiles, 'assets/js/core/auth.js', 'assets/js/core/seed.js', 'assets/js/services/setup.js']) {
    const source = read(file);
    if (/password['"]?\s*[:=]\s*['"][^'"]{6,}['"]/i.test(source) && !/placeholder|autocomplete|name="/.test(source)) suspicious.push(file);
    if (/admin@|administrator@|admin2026|student2026/.test(source)) suspicious.push(file);
  }
  assert.deepEqual(suspicious, []);
});

test('the offline system has no Firebase files or SDK references', () => {
  for (const target of ['firebase.json', '.firebaserc', 'firestore.rules', 'firestore.indexes.json', 'functions', 'assets/js/firebase-config.js']) {
    assert.equal(fs.existsSync(path.join(root, target)), false, `${target} should not exist`);
  }
  for (const file of htmlFiles) {
    const html = read(file);
    assert.ok(!/firebase|firestore|gstatic\/firebasejs/i.test(html), `${file} references Firebase`);
  }
});

test('the administrator portal exposes every required management page', () => {
  for (const id of ['dashboard', 'book-management', 'add-book', 'shelf-management', 'classification', 'staff-management', 'admin-appointments', 'activity-logs', 'settings', 'profile']) {
    assert.ok(PAGES.admin[id], `administrator page ${id} is missing`);
  }
  assert.equal(PAGES.admin['staff-management'].permission, 'staff.manage');
  assert.equal(PAGES.admin['admin-appointments'].permission, 'admin.appoint');
  assert.equal(PAGES.admin.settings.permission, 'settings.view');
});

test('the staff portal is read-only by default and has no administrative pages', () => {
  for (const id of ['staff-management', 'admin-appointments', 'activity-logs', 'settings']) {
    assert.equal(PAGES.staff[id], undefined, `staff portal must not expose ${id}`);
  }
  assert.equal(PAGES.staff.books.permission, 'books.view');
  assert.equal(PAGES.staff['add-book'].permission, 'books.manage');
});
