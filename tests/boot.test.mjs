/**
 * Portal bootstrap smoke test: loading page.js for a real document must restore
 * the local session, draw the shell and render the dashboard without errors.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDatabase, createFirstAdmin } from './setup.mjs';

const { JSDOM } = await import('jsdom');
const dom = new JSDOM('<!doctype html><html><body data-portal="admin" data-page="dashboard"><div id="portal-shell"></div></body></html>', {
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
    try { Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true }); } catch { /* Node read-only */ }
  }
}
globalThis.window = window;
globalThis.document = window.document;
globalThis.self = window;
window.scrollTo = () => {};
window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
window.Element.prototype.scrollIntoView = window.Element.prototype.scrollIntoView || (() => {});

await resetDatabase();
const admin = await createFirstAdmin();
localStorage.setItem('tss.session.uid', admin.uid);

await import('../assets/js/portal/page.js');
await new Promise((resolve) => setTimeout(resolve, 700));

test('the administrator dashboard boots through the portal shell', async () => {
  const html = document.body.innerHTML;
  assert.match(html, /app-shell/);
  assert.match(html, /sidebar/);
  assert.match(html, /Administrator/);
  assert.match(html, /Offline system/);
  assert.match(html, /Akosua Boateng/);
  assert.match(html, /Book titles/);
  assert.ok(!/page could not start/i.test(html), 'no boot error screen');
  assert.ok(!/This page could not be loaded/.test(html), 'no page render error');
});

test('the shell exposes a sign-out control and working page title', () => {
  assert.equal(document.getElementById('page-title').textContent, 'Administrator Dashboard');
  assert.ok(document.getElementById('logout-btn'));
  assert.match(document.title, /TSS Library/);
});
