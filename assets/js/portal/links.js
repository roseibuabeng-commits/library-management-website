/**
 * Page address book for the multi-page portals.
 *
 * Every module lives in its own HTML document. Views never hard-code file
 * names: they ask for a logical route (`books`, `approvals`, `profile`) and this
 * module resolves it against the portal the page was opened in — and against
 * the signed-in role, so an administrator working in the staff console is sent
 * to the administrator pages for governance work.
 */
import { can, isAdministrator } from '../core/permissions.js';

export const PORTAL_BASE = {
  staff: '/staff/',
  admin: '/admin/',
  student: '/student/'
};

/** Logical route → file per portal. `books.edit` carries an `id` query value. */
export const PAGE_FILES = {
  staff: {
    dashboard: 'dashboard.html',
    books: 'books.html',
    'books.new': 'add-book.html',
    'books.edit': 'edit-book.html',
    'borrowed-books': 'borrowed-books.html',
    'returned-books': 'returned-books.html',
    shelves: 'shelves.html',
    circulation: 'borrowing.html',
    returns: 'returns.html',
    students: 'students.html',
    reservations: 'reservations.html',
    digital: 'digital-library.html',
    classification: 'classification.html',
    approvals: 'my-requests.html',
    reports: 'reports.html',
    notifications: 'notifications.html',
    support: 'support.html',
    settings: 'settings.html',
    profile: 'profile.html',
    'request-admin': 'request-admin.html'
  },
  admin: {
    dashboard: 'dashboard.html',
    books: 'book-management.html',
    'books.new': 'add-book.html',
    'books.edit': 'edit-book.html',
    shelves: 'shelf-management.html',
    circulation: 'borrowing-management.html',
    returns: 'borrowing-management.html',
    students: 'student-management.html',
    reservations: 'reservations.html',
    'borrowed-books': 'borrowed-books.html',
    'returned-books': 'returned-books.html',
    digital: 'digital-library.html',
    classification: 'classification.html',
    approvals: 'approvals.html',
    reports: 'reports.html',
    analytics: 'analytics.html',
    notifications: 'notifications.html',
    staff: 'staff-management.html',
    permissions: 'permissions.html',
    appointments: 'admin-appointments.html',
    logs: 'activity-logs.html',
    support: 'support-tickets.html',
    settings: 'settings.html',
    profile: 'profile.html'
  },
  student: {
    dashboard: 'dashboard.html',
    catalogue: 'catalogue.html',
    book: 'book-details.html',
    loans: 'my-borrowings.html',
    reservations: 'reservations.html',
    digital: 'digital-library.html',
    recommendations: 'recommendations.html',
    notifications: 'notifications.html',
    profile: 'profile.html',
    support: 'support.html'
  }
};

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

/**
 * Check whether a route exists in a portal before advertising it in the UI.
 * @param {string} route
 * @param {'staff'|'admin'|'student'} [portal]
 */
export function hasPage(route, portal = session.portal) {
  return Boolean(PAGE_FILES[portalFor(portal)] && PAGE_FILES[portalFor(portal)][route]);
}

/**
 * Resolve a logical route to a real page URL.
 * @param {string} route
 * @param {Record<string, string|number|null|undefined>|URLSearchParams} [params]
 * @param {{portal?: string}} [options]
 * @returns {string}
 */
export function pageHref(route, params = {}, options = {}) {
  const portal = portalFor(options.portal || session.portal);
  const user = session.user;

  // Administrators get their own portal for governance and catalogue pages even
  // when they happen to be working inside /staff/.
  if (portal === 'staff' && user && isAdministrator(user)) {
    if (route === 'staff') return pageHref('staff', params, { portal: 'admin' });
    if (route === 'settings') return pageHref('settings', params, { portal: 'admin' });
    if (route === 'support') return pageHref('support', params, { portal: 'admin' });
    if (route === 'logs' || route === 'audit') return pageHref('logs', params, { portal: 'admin' });
    if (route === 'permissions') return pageHref('permissions', params, { portal: 'admin' });
    if (route === 'appointments') return pageHref('appointments', params, { portal: 'admin' });
    if (route === 'analytics') return pageHref('analytics', params, { portal: 'admin' });
    if (route === 'approvals' && can(user, 'approvals.review')) return pageHref('approvals', params, { portal: 'admin' });
  }

  const files = PAGE_FILES[portal];
  const known = files[route];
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

/** Login page for the portal a protected page belongs to. */
export function loginHref(portal, next = '') {
  const base = PORTAL_BASE[portal] || PORTAL_BASE.staff;
  const target = `${base}login.html`;
  return next ? `${target}?next=${encodeURIComponent(next)}` : target;
}

/**
 * Translate a legacy in-app path (`books/123/edit`, `circulation?tab=return`)
 * into a page URL. Kept so older service/domain code and deep links continue to
 * work after the move away from a hash router.
 */
export function legacyHref(path) {
  const raw = String(path || '').replace(/^#?\/?/, '');
  if (!raw) return pageHref('dashboard');
  const [pathname, queryString = ''] = raw.split('?');
  let segments = pathname.split('/').filter(Boolean);
  const swap = { books: 'books.new', classification: 'classification' };
  if (segments[0] === 'books' && segments[1] === 'new') return pageHref('books.new');
  if (segments[0] === 'books' && segments[2] === 'edit') {
    return pageHref('books.edit', { id: segments[1] });
  }
  if (segments[0] === 'circulation' && queryString.includes('tab=return')) return pageHref('returns');
  const route = swap[segments[0]] || segments[0];
  if (!hasPage(route)) return pageHref('dashboard');
  const search = new URLSearchParams(queryString);
  const params = Object.fromEntries(search.entries());
  return pageHref(route, params);
}

/** Active navigation state: edit/add pages highlight their parent module. */
export const NAV_PARENT = {
  'add-book': 'books',
  'edit-book': 'books',
  'returns': 'borrowing',
  'my-requests': 'my-requests',
  'staff-details': 'staff-management',
  'admin-appointments': 'staff-management'
};
