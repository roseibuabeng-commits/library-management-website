/**
 * Progressive Web App tests.
 *
 * These checks cover the installable manifest, icon dimensions, the complete
 * precache list, registration on every page, and a small service-worker
 * simulation for cached navigation and offline fallback. They do not replace a
 * real browser install test, which is recorded as manual in docs/CHECKLIST.md.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { JSDOM } from 'jsdom';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exactHtmlFiles = [
  'index.html',
  'offline.html',
  ...fs.readdirSync('admin').filter((name) => name.endsWith('.html')).map((name) => `admin/${name}`),
  ...fs.readdirSync('staff').filter((name) => name.endsWith('.html')).map((name) => `staff/${name}`)
];

const manifest = JSON.parse(read('manifest.webmanifest'));
const swSource = read('sw.js');
const pwaSource = read('assets/js/pwa.js');
const precacheMatch = swSource.match(/const PRECACHE_URLS = (\[[\s\S]*?\]);/);
assert.ok(precacheMatch, 'sw.js must declare PRECACHE_URLS');
const precache = vm.runInNewContext(`(${precacheMatch[1]})`);

function fileForUrl(url) {
  if (url === '/') return 'index.html';
  return url.replace(/^\//, '');
}

function pngSize(file) {
  const buffer = fs.readFileSync(path.join(root, file));
  assert.deepEqual([...buffer.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${file} is not a PNG`);
  return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
}

test('the web app manifest is installable and points at real PNG icons', () => {
  assert.equal(manifest.id, '/');
  assert.match(manifest.name, /TSS Library Management System/);
  assert.equal(manifest.short_name, 'TSS Library');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color.toLowerCase(), '#0b2545');
  assert.equal(manifest.background_color.toLowerCase(), '#f4f7fb');

  const required = [
    ['/assets/img/icons/icon-192.png', '192x192', 'any'],
    ['/assets/img/icons/icon-512.png', '512x512', 'any'],
    ['/assets/img/icons/icon-192-maskable.png', '192x192', 'maskable'],
    ['/assets/img/icons/icon-512-maskable.png', '512x512', 'maskable']
  ];
  for (const [src, sizes, purpose] of required) {
    const icon = manifest.icons.find((entry) => entry.src === src);
    assert.ok(icon, `manifest is missing ${src}`);
    assert.equal(icon.sizes, sizes);
    assert.equal(icon.type, 'image/png');
    assert.ok(icon.purpose.split(/\s+/).includes(purpose));
    assert.equal(fs.existsSync(path.join(root, fileForUrl(src))), true, `${src} is missing on disk`);
  }
  assert.deepEqual(pngSize('assets/img/icons/icon-192.png'), [192, 192]);
  assert.deepEqual(pngSize('assets/img/icons/icon-512.png'), [512, 512]);
  assert.deepEqual(pngSize('assets/img/icons/icon-192-maskable.png'), [192, 192]);
  assert.deepEqual(pngSize('assets/img/icons/icon-512-maskable.png'), [512, 512]);
  assert.deepEqual(pngSize('assets/img/icons/apple-touch-icon.png'), [180, 180]);
});

test('the service worker precaches every page, stylesheet, script and icon', () => {
  assert.equal(new Set(precache).size, precache.length, 'precache URLs contain duplicates');
  for (const url of precache) {
    assert.match(url, /^\//, `${url} must be an absolute same-origin path`);
    assert.equal(fs.existsSync(path.join(root, fileForUrl(url))), true, `precache target ${url} is missing`);
  }
  assert.ok(precache.includes('/'), 'the start URL must be cached');
  assert.ok(precache.includes('/offline.html'), 'the offline fallback must be cached');
  assert.ok(precache.includes('/manifest.webmanifest'), 'the manifest must be cached');
  for (const file of exactHtmlFiles) {
    assert.ok(precache.includes(`/${file}`), `${file} is not precached`);
  }

  const staticAssets = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(css|js|svg|png)$/.test(entry.name) && full !== 'sw.js') {
        staticAssets.push(`/${full.split(path.sep).join('/')}`);
      }
    }
  };
  walk('assets');
  for (const asset of staticAssets) {
    assert.ok(precache.includes(asset), `${asset} is not precached`);
  }

  assert.match(swSource, /self\.addEventListener\('install'/);
  assert.match(swSource, /self\.addEventListener\('activate'/);
  assert.match(swSource, /self\.addEventListener\('fetch'/);
  assert.match(swSource, /networkFirstNavigation/);
  assert.match(swSource, /staleWhileRevalidate/);
  assert.match(swSource, /SKIP_WAITING/);
  assert.match(swSource, /caches\.delete/);
  assert.doesNotMatch(swSource, /https?:\/\/(?!fonts\.googleapis\.com|fonts\.gstatic\.com)[a-z]/i, 'precache must stay same-origin');
});

test('every document registers the PWA and carries install metadata', () => {
  for (const file of exactHtmlFiles) {
    const html = read(file);
    assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/, `${file} has no manifest`);
    assert.match(html, /apple-touch-icon/, `${file} has no Apple touch icon`);
    assert.match(html, /<script src="\/assets\/js\/pwa\.js" defer><\/script>/, `${file} does not load pwa.js`);
    assert.match(html, /theme-color/, `${file} has no theme colour`);
  }
  const offline = read('offline.html');
  assert.match(offline, /not in the offline cache/i);
  assert.match(offline, /Library home/);
  assert.match(read('index.html'), /<body data-pwa-silent>/, 'the landing page must keep only the title, welcome line and two sign-in options');
});

test('the status panel reports connectivity and local-only storage honestly', () => {
  assert.match(pwaSource, /navigator\.onLine/);
  assert.match(pwaSource, /addEventListener\('online'/);
  assert.match(pwaSource, /addEventListener\('offline'/);
  assert.match(pwaSource, /navigator\.serviceWorker\.register\('\/sw\.js'/);
  assert.match(pwaSource, /Pending cloud changes/);
  assert.match(pwaSource, /cloud sync is not configured/);
  assert.match(pwaSource, /Local-only/);
  assert.match(pwaSource, /Saved in IndexedDB on this device/);
  assert.match(pwaSource, /beforeinstallprompt/);
  assert.match(pwaSource, /Add to Home Screen/);
  assert.match(pwaSource, /data-pwa-update-btn/);
  assert.doesNotMatch(pwaSource, /successfully synced|all changes synced|synced successfully/i);
  assert.doesNotMatch(pwaSource, /sendBeacon|WebSocket|XMLHttpRequest/);
  assert.match(read('assets/js/portal/page.js'), /data-pwa-slot/);
  assert.match(read('assets/js/portal/page.js'), /data-pwa-install/);
  assert.match(read('assets/css/main.css'), /\.pwa-panel/);
});

test('the status widget boots, reports connectivity and opens its panel', () => {
  const dom = new JSDOM(read('staff/login.html'), { url: 'https://library.test/staff/login.html', runScripts: 'outside-only' });
  const { window } = dom;
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.eval(pwaSource);
  if (window.document.readyState === 'loading') {
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  }

  const trigger = window.document.querySelector('[data-pwa-fallback]');
  assert.ok(trigger, 'a status trigger should be added to the sign-in page');
  assert.match(trigger.textContent, /Online/);
  assert.match(trigger.textContent, /saved locally/);

  trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const panel = window.document.querySelector('#tss-pwa-panel');
  assert.equal(panel.hidden, false, 'clicking the status should open the details panel');
  assert.match(panel.textContent, /Saved in IndexedDB on this device/);
  assert.match(panel.textContent, /cloud sync is not configured/);

  window.dispatchEvent(new window.Event('offline'));
  assert.match(trigger.textContent, /Offline/);
  assert.match(trigger.textContent, /local data/);
  assert.match(pwaSource, /Offline - cached app/);

  panel.querySelector('[data-pwa-close]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.equal(panel.hidden, true);
  assert.equal(window.TSSPwa.state.online, false);
  dom.window.close();
});

test('the static server serves the manifest and service worker correctly', async () => {
  assert.match(read('tools/serve.mjs'), /\.webmanifest': 'application\/manifest\+json/);
  assert.match(read('tools/serve.mjs'), /service-worker-allowed/);

  const port = 46000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['tools/serve.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('dev server did not start')), 8000);
      child.stdout.on('data', (chunk) => {
        if (String(chunk).includes('TSS Library dev server')) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.once('error', reject);
      child.once('exit', (code) => reject(new Error(`dev server exited with ${code}`)));
    });

    for (const url of precache) {
      const response = await fetch(`http://127.0.0.1:${port}${url}`);
      assert.equal(response.status, 200, `${url} did not return 200`);
      await response.arrayBuffer();
    }
    const manifestResponse = await fetch(`http://127.0.0.1:${port}/manifest.webmanifest`);
    assert.match(manifestResponse.headers.get('content-type') || '', /application\/manifest\+json/);
    const swResponse = await fetch(`http://127.0.0.1:${port}/sw.js`);
    assert.equal(swResponse.status, 200);
    assert.match(swResponse.headers.get('service-worker-allowed') || '', /^\//);
  } finally {
    child.kill('SIGTERM');
  }
});

test('the service worker serves cached pages and the fallback with no network', async () => {
  const origin = 'https://library.test';
  const listeners = {};
  const stores = new Map();
  let offline = false;
  let fetchCount = 0;

  const normalize = (resource) => {
    const value = typeof resource === 'string' ? resource : resource.url;
    return new URL(value, origin).href;
  };

  class FakeRequest {
    constructor(input, init = {}) {
      this.url = normalize(input);
      this.method = init.method || 'GET';
      this.mode = init.mode || 'cors';
    }
  }

  const fakeFetch = async (resource) => {
    if (offline) throw new TypeError('offline');
    fetchCount += 1;
    const url = normalize(resource);
    if (url.includes('/not-a-real')) return new Response('not found', { status: 404 });
    return new Response(`network:${url}`, {
      status: 200,
      headers: { 'content-type': url.endsWith('.html') ? 'text/html' : 'text/plain' }
    });
  };

  const storeFor = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };

  const cachesApi = {
    async open(name) {
      const store = storeFor(name);
      return {
        async add(request) {
          const response = await fakeFetch(request);
          if (!response.ok) throw new Error(`failed to cache ${normalize(request)}`);
          store.set(normalize(request), response.clone());
        },
        async put(request, response) {
          store.set(normalize(request), response.clone());
        },
        async match(request) {
          return store.get(normalize(request));
        }
      };
    },
    async match(request) {
      for (const store of stores.values()) {
        const hit = store.get(normalize(request));
        if (hit) return hit;
      }
      return undefined;
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    }
  };

  const self = {
    location: { origin },
    registration: {
      navigationPreload: { async enable() {} },
      scope: `${origin}/`
    },
    clients: { async claim() {} },
    skipWaiting() {},
    addEventListener(type, handler) {
      (listeners[type] ||= []).push(handler);
    }
  };

  const context = {
    self,
    caches: cachesApi,
    fetch: fakeFetch,
    Request: FakeRequest,
    Response,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    console
  };
  vm.runInNewContext(swSource, context, { filename: 'sw.js' });

  const installEvent = { waitUntil(promise) { this.promise = promise; } };
  listeners.install[0](installEvent);
  await installEvent.promise;
  const totalCached = [...stores.values()].reduce((count, store) => count + store.size, 0);
  assert.equal(totalCached, precache.length, 'install did not cache the complete app shell');

  const dispatchFetch = (url, mode = 'cors') => {
    const event = {
      request: { url: `${origin}${url}`, method: 'GET', mode },
      preloadResponse: undefined,
      waitUntil(promise) { (this.waits ||= []).push(promise); },
      respondWith(promise) { this.response = promise; }
    };
    listeners.fetch[0](event);
    return event;
  };

  offline = true;
  const cachedPage = dispatchFetch('/staff/dashboard.html', 'navigate');
  const cachedResponse = await cachedPage.response;
  assert.equal(cachedResponse.status, 200);
  assert.match(await cachedResponse.text(), /staff\/dashboard\.html/);

  const queryPage = dispatchFetch('/admin/login.html?next=%2Fadmin%2Fdashboard.html', 'navigate');
  assert.match(await (await queryPage.response).text(), /admin\/login\.html/, 'query-string navigation should reuse the cached shell');

  const directoryPage = dispatchFetch('/staff/', 'navigate');
  assert.match(await (await directoryPage.response).text(), /staff\/index\.html/, 'directory navigation should use its cached index');

  const missingPage = dispatchFetch('/admin/not-a-real-page.html', 'navigate');
  const fallback = await missingPage.response;
  assert.equal(fallback.status, 200);
  assert.match(fallback.headers.get('content-type') || '', /text\/html/);
  assert.match(await fallback.text(), /offline\.html/);

  const cachedCss = dispatchFetch('/assets/css/main.css');
  assert.match(await (await cachedCss.response).text(), /main\.css/);

  offline = false;
  const onlinePage = dispatchFetch('/staff/books.html', 'navigate');
  const onlineResponse = await onlinePage.response;
  assert.match(await onlineResponse.text(), /network:/);
  assert.ok(fetchCount > 0, 'an online navigation should use the network');

  const onlineMissing = dispatchFetch('/admin/not-a-real-page.html', 'navigate');
  assert.equal((await onlineMissing.response).status, 404, 'a real online 404 must not be disguised as the offline page');
});
