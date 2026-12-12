/**
 * Multi-page structure tests.
 *
 * The site is a set of real HTML documents, so the things most likely to break
 * are links between them: a page that points at a file that does not exist, a
 * document whose `data-page` is not in the registry, or a registry entry whose
 * JavaScript module was renamed. These tests fail loudly when that happens.
 *
 * Run with: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const PORTALS = ['staff', 'admin', 'student'];
const htmlFiles = [
  'index.html', 'about.html', 'contact.html',
  ...PORTALS.flatMap((portal) => fs.readdirSync(path.join(root, portal))
    .filter((name) => name.endsWith('.html'))
    .map((name) => `${portal}/${name}`))
];

function registryBlock(portal) {
  const src = read('assets/js/portal/pages.js');
  const start = src.indexOf(`\n  ${portal}: {`);
  assert.ok(start > -1, `PAGES.${portal} is missing`);
  const end = src.indexOf('\n  }', start);
  return src.slice(start, end);
}

function pageFilesBlock(portal) {
  const src = read('assets/js/portal/links.js');
  const start = src.indexOf(`\n  ${portal}: {`);
  assert.ok(start > -1, `PAGE_FILES.${portal} is missing`);
  const end = src.indexOf('\n  }', start);
  return src.slice(start, end);
}

test('every registered page is backed by a real HTML document', () => {
  for (const portal of PORTALS) {
    const block = pageFilesBlock(portal);
    const files = [...block.matchAll(/(?:'[\w.]+'|\b[\w]+):\s*'([^']+\.html)'/g)].map((m) => m[1]);
    assert.ok(files.length > 0, `no page files for ${portal}`);
    for (const file of files) {
      assert.ok(fs.existsSync(path.join(root, portal, file)), `missing ${portal}/${file}`);
    }
  }
});

test('every protected document declares a registered page and loads the guard', () => {
  for (const file of htmlFiles) {
    const html = read(file);
    const portal = html.match(/data-portal="(\w+)"/)?.[1];
    const page = html.match(/data-page="([\w-]+)"/)?.[1];
    if (!portal || !page) continue;
    assert.equal(typeof portal, 'string');
    const block = registryBlock(portal);
    assert.ok(
      block.includes(`'${page}':`) || new RegExp(`\\n\\s{4}${page}:`).test(block),
      `${file} declares data-page="${page}" which is not registered in PAGES.${portal}`
    );
    assert.match(html, /<script type="module" src="\/assets\/js\/portal\/page\.js">/, `${file} does not load the auth guard`);
    assert.match(html, /<div id="portal-shell">|id="portal-shell"/, `${file} has no mount point`);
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
      if (!fs.existsSync(path.join(root, target))) missing.push(`${file} → ${match[1]}`);
    }
  }
  assert.deepEqual(missing, [], `broken references:\n${missing.join('\n')}`);
});

test('each portal navigation item points at an existing page', () => {
  const src = read('assets/js/portal/pages.js');
  const nav = src.slice(src.indexOf('export const NAV'), src.indexOf('export function getPage'));
  for (const portal of PORTALS) {
    const start = nav.indexOf(`\n  ${portal}: [`);
    assert.ok(start > -1, `NAV.${portal} is missing`);
    const block = nav.slice(start, nav.indexOf('\n  ]', start));
    const files = [...block.matchAll(/file:\s*'([^']+\.html)'/g)].map((m) => m[1]);
    assert.ok(files.length > 0, `NAV.${portal} has no links`);
    for (const file of files) {
      assert.ok(fs.existsSync(path.join(root, portal, file)), `NAV.${portal} → missing ${portal}/${file}`);
    }
  }
});

test('no page still relies on the retired hash router', () => {
  for (const file of htmlFiles) {
    const html = read(file);
    assert.doesNotMatch(html, /href="#\/(staff|student|admin)\//, `${file} contains a legacy hash link`);
    assert.doesNotMatch(html, /shell\.js|staff-app\.js|student-app\.js/, `${file} loads a deleted SPA entry point`);
  }
  for (const file of ['assets/js/portal/shell.js', 'assets/js/portal/staff-app.js', 'assets/js/portal/student-app.js']) {
    assert.equal(fs.existsSync(path.join(root, file)), false, `${file} should have been deleted`);
  }
});

test('public site pages exist and are linked from the landing page', () => {
  for (const file of ['index.html', 'about.html', 'contact.html']) {
    assert.ok(fs.existsSync(path.join(root, file)), `${file} is missing`);
  }
  const home = read('index.html');
  assert.match(home, /href="\/about\.html"/);
  assert.match(home, /href="\/contact\.html"/);
  assert.match(home, /src="\/assets\/js\/public\/home\.js"/);
  const contact = read('contact.html');
  assert.match(contact, /id="contact-form"/);
  assert.match(contact, /src="\/assets\/js\/public\/contact\.js"/);
});

test('contact service validates before writing', async () => {
  const { initDb } = await import('../assets/js/core/db.js');
  await initDb();
  const { sendContactMessage } = await import('../assets/js/services/contact.js');
  await assert.rejects(() => sendContactMessage({ name: 'A', email: 'a@b.co', topic: 'Other', message: 'x'.repeat(30) }), /name/i);
  await assert.rejects(() => sendContactMessage({ name: 'Akosua', email: 'not-an-email', topic: 'Other', message: 'x'.repeat(30) }), /valid email/i);
  await assert.rejects(() => sendContactMessage({ name: 'Akosua', email: 'a@b.co', topic: 'Other', message: 'too short' }), /20 characters/i);
  const record = await sendContactMessage({
    name: 'Akosua Boateng', email: 'akosua@example.com', topic: 'Library membership',
    message: 'Please confirm the loan period for core mathematics textbooks this term.'
  });
  assert.equal(record.topic, 'Library membership');
  assert.equal(record.status, 'new');
});
