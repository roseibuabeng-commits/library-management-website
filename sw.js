/*
 * TSS Library service worker.
 *
 * The whole application shell - every separate HTML page, stylesheet, module,
 * icon and local vendor script - is precached on install so the library can be
 * opened with no internet connection. Book records themselves live in
 * IndexedDB. There is no cloud API and no background data upload.
 */
const VERSION = 'v1';
const SHELL_CACHE = `tss-library-shell-${VERSION}`;
const RUNTIME_CACHE = `tss-library-runtime-${VERSION}`;
const OFFLINE_URL = '/offline.html';
const NAVIGATION_TIMEOUT = 4000;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.webmanifest',
  '/admin/activity-logs.html',
  '/admin/add-book.html',
  '/admin/admin-appointments.html',
  '/admin/book-management.html',
  '/admin/classification.html',
  '/admin/dashboard.html',
  '/admin/edit-book.html',
  '/admin/index.html',
  '/admin/login.html',
  '/admin/profile.html',
  '/admin/settings.html',
  '/admin/setup.html',
  '/admin/shelf-management.html',
  '/admin/staff-management.html',
  '/staff/add-book.html',
  '/staff/books.html',
  '/staff/classification.html',
  '/staff/dashboard.html',
  '/staff/edit-book.html',
  '/staff/index.html',
  '/staff/login.html',
  '/staff/profile.html',
  '/staff/request-admin.html',
  '/staff/shelves.html',
  '/assets/css/admin.css',
  '/assets/css/auth.css',
  '/assets/css/main.css',
  '/assets/css/staff.css',
  '/assets/img/logo.svg',
  '/assets/img/icons/apple-touch-icon.png',
  '/assets/img/icons/icon-192.png',
  '/assets/img/icons/icon-192-maskable.png',
  '/assets/img/icons/icon-512.png',
  '/assets/img/icons/icon-512-maskable.png',
  '/assets/js/pwa.js',
  '/assets/js/core/auth.js',
  '/assets/js/core/backends/local.js',
  '/assets/js/core/barcode.js',
  '/assets/js/core/charts.js',
  '/assets/js/core/db.js',
  '/assets/js/core/icons.js',
  '/assets/js/core/idb.js',
  '/assets/js/core/password.js',
  '/assets/js/core/permissions.js',
  '/assets/js/core/seed.js',
  '/assets/js/core/ui.js',
  '/assets/js/core/util.js',
  '/assets/js/portal/admin-login.js',
  '/assets/js/portal/admin-setup.js',
  '/assets/js/portal/auth-ui.js',
  '/assets/js/portal/links.js',
  '/assets/js/portal/page.js',
  '/assets/js/portal/pages.js',
  '/assets/js/portal/shared.js',
  '/assets/js/portal/staff-login.js',
  '/assets/js/services/accounts.js',
  '/assets/js/services/activity.js',
  '/assets/js/services/admin.js',
  '/assets/js/services/books.js',
  '/assets/js/services/settings.js',
  '/assets/js/services/setup.js',
  '/assets/js/services/shelves.js',
  '/assets/js/views/staff/book-form.js',
  '/assets/js/views/staff/books.js',
  '/assets/js/views/staff/classification.js',
  '/assets/js/views/staff/dashboard.js',
  '/assets/js/views/staff/profile.js',
  '/assets/js/views/staff/request-admin.js',
  '/assets/js/views/staff/settings.js',
  '/assets/js/views/staff/shelves.js',
  '/assets/js/views/staff/staff.js',
  '/assets/vendor/jsbarcode.min.js',
  '/assets/vendor/qrcode.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Fetch each file explicitly so an update cannot inherit a stale entry.
    await Promise.all(PRECACHE_URLS.map((url) =>
      cache.add(new Request(url, { cache: 'reload' }))
    ));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith('tss-library-') && key !== SHELL_CACHE && key !== RUNTIME_CACHE)
      .map((key) => caches.delete(key)));
    if (self.registration.navigationPreload) {
      await self.registration.navigationPreload.enable();
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: VERSION, cache: SHELL_CACHE });
  }
});

function isFontRequest(url) {
  return url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
}

function cacheable(response) {
  return response && (response.ok || response.type === 'opaque');
}

async function putInCache(cacheName, request, response) {
  if (!cacheable(response)) return;
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response.clone());
  } catch {
    // A full or unavailable cache must never break the page response.
  }
}

async function fetchWithTimeout(request, milliseconds) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function networkFirstNavigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    const response = preloaded || await fetchWithTimeout(event.request, NAVIGATION_TIMEOUT);
    if (response) {
      if (response.ok) event.waitUntil(putInCache(SHELL_CACHE, event.request, response));
      return response;
    }
  } catch {
    // Fall through to the cached document.
  }
  const cached = await caches.match(event.request, { ignoreSearch: false });
  if (cached) return cached;

  // Sign-in redirects and book detail links carry query strings. The HTML
  // shell itself is the same, so reuse the pathname's cached document.
  const url = new URL(event.request.url);
  const byPath = await caches.match(url.pathname);
  if (byPath) return byPath;
  if (url.pathname.endsWith('/')) {
    const directoryIndex = await caches.match(`${url.pathname}index.html`);
    if (directoryIndex) return directoryIndex;
  }

  const offline = await caches.match(OFFLINE_URL);
  if (offline) return offline;
  return new Response(
    '<!doctype html><meta charset="utf-8"><title>TSS Library offline</title><p style="font-family:sans-serif;padding:2rem">This page is not cached. <a href="/">Open the library home</a>.</p>',
    { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } }
  );
}

async function staleWhileRevalidate(event) {
  const cached = await caches.match(event.request);
  const network = fetch(event.request)
    .then((response) => {
      if (cacheable(response)) return putInCache(SHELL_CACHE, event.request, response).then(() => response);
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(network);
    return cached;
  }

  const response = await network;
  if (response) return response;
  return new Response('', { status: 504, statusText: 'Offline and not cached' });
}

async function cacheFirstFont(event) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(event.request);
  if (cached) return cached;
  try {
    const response = await fetch(event.request);
    if (cacheable(response)) await cache.put(event.request, response.clone());
    return response;
  } catch {
    return new Response('', { status: 504, statusText: 'Font unavailable offline' });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(networkFirstNavigation(event));
    return;
  }

  if (isFontRequest(url)) {
    event.respondWith(cacheFirstFont(event));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(event));
  }
});
