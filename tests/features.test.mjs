/**
 * Feature-level checks that do not need a browser: validation helpers, category
 * vocabulary, role permissions, offline guarantees and the absence of any
 * student/circulation/online code path.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { resetDatabase, createFirstAdmin } from './setup.mjs';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const runtimeFiles = () => {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith('.js')) out.push(rel);
    }
  };
  walk('assets/js');
  return out;
};

const util = await import('../assets/js/core/util.js');
const permissions = await import('../assets/js/core/permissions.js');
const books = await import('../assets/js/services/books.js');
const settings = await import('../assets/js/services/settings.js');
await resetDatabase();

test('email validation accepts real addresses and rejects malformed ones', () => {
  assert.equal(util.isEmail('librarian@tss.edu.gh'), true);
  assert.equal(util.isEmail('tsslibrarymanagement@gmail.com'), true);
  assert.equal(util.isEmail('not-an-email'), false);
  assert.equal(util.isEmail(''), false);
});

test('there are exactly two roles: Administrator and Library Staff', () => {
  assert.deepEqual(Object.keys(permissions.ROLE_LABELS).sort(), ['library_staff', 'super_admin']);
  assert.equal(permissions.ROLE_LABELS.super_admin, 'Administrator');
  assert.equal(permissions.ROLE_LABELS.library_staff, 'Library Staff');
  assert.deepEqual(permissions.STAFF_ROLES.sort(), ['library_staff', 'super_admin']);
});

test('library staff defaults are read-only and administrators hold every permission', () => {
  const staffDefaults = permissions.defaultPermissions('library_staff');
  assert.deepEqual(staffDefaults.sort(), ['books.view', 'classification.view', 'dashboard.view', 'profile.edit', 'shelves.view'].sort());
  assert.ok(!staffDefaults.includes('staff.manage'));
  assert.ok(!staffDefaults.includes('admin.appoint'));
  assert.ok(!staffDefaults.includes('settings.manage'));
  assert.deepEqual(permissions.defaultPermissions('super_admin').sort(), permissions.PERMISSION_KEYS.slice().sort());

  const staff = { role: 'library_staff' };
  assert.equal(permissions.can(staff, 'books.view'), true);
  assert.equal(permissions.can(staff, 'books.manage'), false);
  assert.equal(permissions.can({ role: 'library_staff', permissionOverrides: { 'books.manage': true } }, 'books.manage'), true);
  assert.equal(permissions.isAdministrator({ role: 'super_admin' }), true);
  assert.equal(permissions.isStaff({ role: 'library_staff' }), true);
});

test('the required category vocabulary is offered by the catalogue', () => {
  assert.deepEqual(books.DEFAULT_CATEGORIES, [
    'Mathematics', 'Science', 'English & Literature', 'Dictionaries & Reference',
    'Atlas & Geography', 'Newspapers & General Knowledge', 'Other'
  ]);
  const options = books.bookCategoryOptions([]);
  for (const category of books.DEFAULT_CATEGORIES) assert.ok(options.includes(category));
});

test('library information has no invented defaults', () => {
  for (const key of ['schoolName', 'libraryName', 'librarianName', 'address', 'phone', 'weeklyOpeningHours', 'libraryNotes']) {
    assert.equal(settings.DEFAULT_SETTINGS[key], '', `${key} must start blank`);
  }
  assert.equal(settings.DEFAULT_SETTINGS.email, 'tsslibrarymanagement@gmail.com', 'the school contact email is the one supplied');
  assert.equal(settings.DEFAULT_SETTINGS.shelfCount, null);
  assert.ok(settings.EDITABLE_SETTING_FIELDS.includes('shelfCount'));
  assert.ok(settings.EDITABLE_SETTING_FIELDS.includes('weeklyOpeningHours'));
});

test('runtime code contains no online backend, student portal or circulation workflow', () => {
  const banned = [
    /callFunction\s*\(/, /firebase/i, /firestore/i, /from ['"].*\/skills\//,
    /studentUid/, /loans?\b.*repo\.(list|create)/i, /reservation/i
  ];
  for (const file of runtimeFiles()) {
    const source = read(file);
    for (const pattern of banned) {
      assert.ok(!pattern.test(source), `${file} matches banned pattern ${pattern}`);
    }
  }
});

test('the student portal and public marketing pages are gone', () => {
  for (const target of ['student', 'about.html', 'contact.html', 'assets/js/views/student', 'assets/js/views/admin', 'firebase.json', 'firestore.rules']) {
    assert.equal(fs.existsSync(path.join(root, target)), false, `${target} should not exist`);
  }
});

test('first-administrator setup refuses weak passwords and duplicate email addresses', async () => {
  await resetDatabase();
  const setup = await import('../assets/js/services/setup.js');
  await assert.rejects(setup.createInitialAdministrator({ fullName: 'A', email: 'bad', password: 'admin2026' }), /full name/i);
  await assert.rejects(setup.createInitialAdministrator({ fullName: 'Test Admin', email: 'bad', password: 'admin2026' }), /valid email/i);
  await assert.rejects(setup.createInitialAdministrator({ fullName: 'Test Admin', email: 'test@tss.edu.gh', password: 'short' }), /at least 8/);
  await assert.rejects(setup.createInitialAdministrator({ fullName: 'Test Admin', email: 'test@tss.edu.gh', password: 'onlyletters' }), /letter and one number/);
  const admin = await createFirstAdmin();
  assert.equal(admin.role, 'super_admin');
});
