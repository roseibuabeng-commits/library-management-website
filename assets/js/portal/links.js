/**
 * Address book for the two offline portals. Views ask for a logical route and
 * this module resolves it to a real HTML page.
 */
import { isAdministrator } from '../core/permissions.js';

export const PORTAL_BASE = {
  staff: '/staff/',
  admin: '/admin/'
};

export const PAGE_FILES = {
  staff: {
    dashboard: 'dashboard.html',
    books: 'books.html',
    'add-book': 'add-book.html',
    'edit-book': 'edit-book.html',
    shelves: 'shelves.html',
    classification: 'classification.html',
    'request-admin': 'request-admin.html',
    profile: 'profile.html'
  },
  admin: {
    dashboard: 'dashboard.html',
    'book-management': 'book-management.html',
    'add-book': 'add-book.html',
    'edit-book': 'edit-book.html',
    'shelf-management': 'shelf-management.html',
    classification: 'classification.html',
    'staff-management': 'staff-management.html',
    'admin-appointments': 'admin-appointments.html',
    'activity-logs': 'activity-logs.html',
    settings: 'settings.html',
    profile: 'profile.html'
  }
};

/** Short route names used by views, resolved to the page ID for each portal. */
const ROUTE_ALIASES = {
  staff: {
    'books.new': 'add-book',
    'books.edit': 'edit-book'
  },
  admin: {
    books: 'book-management',
    'books.new': 'add-book',
    'books.edit': 'edit-book',
    shelves: 'shelf-management',
    staff: 'staff-management',
    appointments: 'admin-appointments',
    logs: 'activity-logs'
  }
};

function resolveRoute(route, portal) {
  return (ROUTE_ALIASES[portal] && ROUTE_ALIASES[portal][route]) || route;
}

let session = { portal: 'staff', user: null };

export function setSession(next = {}) {
  session = {
    portal: next.portal || session.portal,
    user: next.user === undefined ? session.user : next.user
  };
}

export function currentPortal() {
  return session.portal;
}

function portalFor(portal) {
  return PORTAL_BASE[portal] ? portal : 'staff';
}

export function hasPage(route, portal = session.portal) {
  const target = portalFor(portal);
  return Boolean(PAGE_FILES[target] && PAGE_FILES[target][resolveRoute(route, target)]);
}

export function pageHref(route, params = {}, options = {}) {
  const portal = portalFor(options.portal || session.portal);
  const user = session.user;

  // An administrator working from the staff console is sent to the matching
  // administrator page for governance, staff and settings work.
  if (portal === 'staff' && user && isAdministrator(user)) {
    if (route === 'staff') return pageHref('staff', params, { portal: 'admin' });
    if (route === 'settings') return pageHref('settings', params, { portal: 'admin' });
    if (route === 'logs' || route === 'audit') return pageHref('logs', params, { portal: 'admin' });
    if (route === 'appointments') return pageHref('appointments', params, { portal: 'admin' });
  }

  const files = PAGE_FILES[portal];
  const pageId = resolveRoute(route, portal);
  const known = files[pageId];
  if (!known) {
    console.warn(`[tss] No page registered for route "${route}" in the ${portal} portal.`);
    return PORTAL_BASE[portal] + 'dashboard.html';
  }

  const search = params instanceof URLSearchParams ? params : new URLSearchParams();
  if (!(params instanceof URLSearchParams)) {
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
    });
  }
  const qs = search.toString();
  return `${PORTAL_BASE[portal]}${known}${qs ? `?${qs}` : ''}`;
}

export function loginHref(portal, next = '') {
  const base = PORTAL_BASE[portal] || PORTAL_BASE.staff;
  const target = `${base}login.html`;
  return next ? `${target}?next=${encodeURIComponent(next)}` : target;
}

export function legacyHref(path) {
  const raw = String(path || '').replace(/^#?\/?/, '');
  if (!raw) return pageHref('dashboard');
  const [pathname, queryString = ''] = raw.split('?');
  const segments = pathname.split('/').filter(Boolean);
  if (segments[0] === 'books' && segments[1] === 'new') return pageHref('books.new');
  if (segments[0] === 'books' && segments[2] === 'edit') return pageHref('books.edit', { id: segments[1] });
  const route = segments[0];
  if (!hasPage(route)) return pageHref('dashboard');
  const params = Object.fromEntries(new URLSearchParams(queryString).entries());
  return pageHref(route, params);
}

export const NAV_PARENT = {
  'add-book': 'books',
  'edit-book': 'books',
  'admin-appointments': 'staff-management'
};
