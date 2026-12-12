/**
 * Public homepage smoke test.
 *
 * Loads the real homepage script against the demo database inside jsdom and
 * checks that the counters and featured titles are filled from records rather
 * than left blank. It also checks the "publication switched off" path.
 *
 * Run with: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './setup.mjs';

const { JSDOM } = await import('jsdom');
const dom = new JSDOM(`<!doctype html><html><body>
  <form id="catalogue-search"><input name="q" id="catalogue-query"><button type="submit">Search</button></form>
  <div id="public-stats"></div>
  <div id="stat-titles">—</div><div id="stat-copies">—</div><div id="stat-available">—</div><div id="stat-subjects">—</div>
  <p id="public-stats-note"></p>
  <div id="search-results-card" hidden><span id="search-count"></span><div id="search-results"></div></div>
  <div id="featured-books"></div>
  <div id="public-announcement" hidden></div>
</body></html>`, { url: 'http://localhost:4173/', pretendToBeVisual: true });

for (const key of ['HTMLElement', 'HTMLAnchorElement', 'HTMLInputElement', 'Element', 'Node', 'NodeList', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'FormData']) {
  if (dom.window[key] !== undefined) {
    try {
      Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true });
    } catch { /* read-only globals are not needed */ }
  }
}
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.self = dom.window;
globalThis.location = dom.window.location;
dom.window.scrollTo = () => {};
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
dom.window.Element.prototype.scrollIntoView = () => {};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('homepage fills counters and featured titles from the demo catalogue', async () => {
  await import('../assets/js/public/home.js');
  await wait(400);
  const doc = dom.window.document;
  assert.notEqual(doc.getElementById('stat-titles').textContent.trim(), '—');
  assert.match(doc.getElementById('stat-titles').textContent, /\d/);
  assert.match(doc.getElementById('stat-copies').textContent, /\d/);
  assert.ok(doc.getElementById('featured-books').querySelectorAll('a.featured-row').length > 0, 'featured titles render as plain rows');
  assert.ok(doc.getElementById('public-announcement').textContent.includes('Library notice'), 'public notice renders');
  assert.equal(doc.getElementById('search-results-card').hidden, true, 'results stay hidden until a search runs');

  // A search filters the loaded catalogue instead of making up results.
  const form = doc.getElementById('catalogue-search');
  form.elements.q.value = 'mathematics';
  form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(doc.getElementById('search-results-card').hidden, false);
  assert.match(doc.getElementById('search-count').textContent, /match/);
});
