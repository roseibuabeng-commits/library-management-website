/**
 * Portal shell: authentication guard, responsive navigation, hash router,
 * notification menu, session menu and demo-mode banner. Shared by the staff
 * console and the student portal.
 */
import { auth } from '../core/auth.js';
import { initDb, isDemoMode } from '../core/db.js';
import { can, navFor, STAFF_NAV, STUDENT_NAV, ROLE_LABELS } from '../core/permissions.js';
import { listNotifications, unreadCount, markAllRead, markRead, notificationMeta, requestBrowserNotifications, browserNotificationPermission } from '../services/notifications.js';
import { expireStaleReservations } from '../services/reservations.js';
import { getSettings } from '../services/settings.js';
import { icon } from '../core/icons.js';
import { toast, errorBlock, loadingBlock, avatar } from '../core/ui.js';
import { debounce, escapeHtml as esc, relativeTime } from '../core/util.js';

const PORTAL_CONFIG = {
  staff: {
    nav: STAFF_NAV,
    home: '#/dashboard',
    loginPath: '/staff/login.html',
    label: 'Staff Console',
    eyebrow: 'Library staff portal'
  },
  student: {
    nav: STUDENT_NAV,
    home: '#/dashboard',
    loginPath: '/student/login.html',
    label: 'Student Portal',
    eyebrow: 'Student library portal'
  }
};

function matchPath(pattern, segments) {
  const parts = pattern.split('/').filter(Boolean);
  if (parts.length !== segments.length) return null;
  const params = {};
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(segments[i]);
    else if (part !== segments[i]) return null;
  }
  return params;
}

function parseHash() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [pathAndQuery] = raw.split('#');
  const [pathPart, queryPart] = pathAndQuery.split('?');
  return {
    segments: pathPart.split('/').filter(Boolean),
    query: new URLSearchParams(queryPart || '')
  };
}

/**
 * Mount a portal.
 * @param {'staff'|'student'} type
 * @param {Array<{path: string, title: string, permission?: string, render: Function}>} routes
 */
export async function startPortal(type, routes) {
  const config = PORTAL_CONFIG[type];
  if (!config) throw new Error(`Unknown portal: ${type}`);

  await initDb();
  const user = await auth.init();
  if (!user) {
    const next = encodeURIComponent(window.location.pathname + window.location.hash);
    window.location.replace(`${config.loginPath}?next=${next}`);
    return;
  }
  if (type === 'staff' && user.portal !== 'staff') {
    window.location.replace('/student/');
    return;
  }
  if (type === 'student' && user.portal !== 'student') {
    window.location.replace('/staff/');
    return;
  }

  auth.onChange((nextUser) => {
    if (!nextUser) window.location.replace(config.loginPath);
  });

  document.body.innerHTML = renderShell(type, config, user);

  const main = document.getElementById('main-content');
  const navList = document.getElementById('sidebar-nav');
  const topTitle = document.getElementById('page-title');
  const topCrumb = document.getElementById('page-crumb');

  let currentCleanup = null;
  let renderToken = 0;

  async function renderRoute() {
    const { segments, query } = parseHash();
    let matched = null;
    for (const route of routes) {
      const params = matchPath(route.path, segments);
      if (params) { matched = { route, params }; break; }
    }
    if (!matched) {
      const home = routes.find((r) => r.path === 'dashboard' || r.path === '');
      if (segments.length === 0 && home) matched = { route: home, params: {} };
    }
    if (!matched) {
      main.innerHTML = errorBlock('That page does not exist in this portal.', '<a class="btn btn-primary" href="' + config.home + '">Back to dashboard</a>');
      return;
    }
    const { route, params } = matched;
    if (route.permission && !can(user, route.permission)) {
      topTitle.textContent = 'Access restricted';
      topCrumb.textContent = config.label;
      main.innerHTML = `
        <div class="card"><div class="card-body">
          ${errorBlock(`Your role (${ROLE_LABELS[user.role] || user.role}) does not include access to this area.`, `<a class="btn btn-primary" href="${config.home}">Return to dashboard</a>`)}
        </div></div>`;
      return;
    }

    topTitle.textContent = route.title;
    topCrumb.textContent = `${config.label} · ${ROLE_LABELS[user.role] || ''}`;
    document.title = `${route.title} · TSS Library`;
    updateActiveNav();

    const token = ++renderToken;
    if (typeof currentCleanup === 'function') {
      try { currentCleanup(); } catch { /* ignore */ }
      currentCleanup = null;
    }
    main.innerHTML = loadingBlock();
    main.scrollTop = 0;

    const ctx = {
      user,
      params,
      query,
      portal: type,
      navigate: (path) => { window.location.hash = path.startsWith('#') ? path : `#/${String(path).replace(/^\//, '')}`; },
      refresh: debounce(() => { if (token === renderToken) renderRoute(); }, 80),
      setTitle: (text) => { topTitle.textContent = text; },
      setCleanup: (fn) => { currentCleanup = fn; }
    };

    try {
      const result = await route.render(main, ctx);
      if (token !== renderToken) return;
      if (typeof result === 'function') currentCleanup = result;
    } catch (err) {
      console.error('[tss] view failed', err);
      if (token !== renderToken) return;
      main.innerHTML = errorBlock(
        err && err.message ? err.message : 'An unexpected error stopped this page from loading.',
        '<button type="button" class="btn btn-primary" id="retry-view">Try again</button>'
      );
      const retry = document.getElementById('retry-view');
      if (retry) retry.addEventListener('click', () => renderRoute());
    }
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  function updateActiveNav() {
    const { segments } = parseHash();
    const first = segments[0] || 'dashboard';
    navList.querySelectorAll('.nav-link').forEach((link) => {
      const linkPath = link.getAttribute('href').replace(/^#\/?/, '');
      const linkFirst = linkPath.split('/')[0] || 'dashboard';
      const isActive = linkPath === 'books/new'
        ? segments[0] === 'books' && segments[1] === 'new'
        : linkFirst === first && !(segments[0] === 'books' && segments[1] === 'new');
      link.classList.toggle('is-active', isActive);
      if (isActive) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  /* ------------------------------------------------------------ chrome */
  const sidebar = document.getElementById('sidebar');
  const toggle = document.getElementById('sidebar-toggle');
  const scrim = document.getElementById('sidebar-scrim');
  const closeSidebar = () => { document.body.classList.remove('sidebar-open'); sidebar.classList.remove('is-open'); };
  if (toggle) toggle.addEventListener('click', () => {
    const open = !sidebar.classList.contains('is-open');
    sidebar.classList.toggle('is-open', open);
    document.body.classList.toggle('sidebar-open', open);
  });
  if (scrim) scrim.addEventListener('click', closeSidebar);
  navList.querySelectorAll('.nav-link').forEach((link) => link.addEventListener('click', () => {
    if (window.innerWidth <= 900) closeSidebar();
  }));

  setupNotifications();
  setupUserMenu();
  updateBadges();

  window.addEventListener('hashchange', renderRoute);
  if (!window.location.hash) window.location.hash = '#/dashboard';
  await renderRoute();

  // Housekeeping: expire stale holds, load library settings into cache.
  getSettings().catch(() => {});
  if (type === 'staff' && can(user, 'reservations.manage')) {
    expireStaleReservations(user).then((count) => {
      if (count) toast(`${count} expired reservation ${count === 1 ? 'hold was' : 'holds were'} released.`, 'info');
    }).catch(() => {});
  }

  /** Re-render when the hash stays the same but data changed elsewhere. */
  function updateBadges() {
    refreshNotificationBadge();
  }

  async function refreshNotificationBadge() {
    const badge = document.getElementById('notif-badge');
    if (!badge) return;
    const count = await unreadCount(user.uid).catch(() => 0);
    if (count > 0) {
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  function setupNotifications() {
    const btn = document.getElementById('notif-btn');
    const menu = document.getElementById('notif-menu');
    if (!btn || !menu) return;
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      closeMenus(menu);
      const open = menu.classList.contains('is-open');
      menu.classList.toggle('is-open', !open);
      if (!open) {
        menu.innerHTML = `<div class="menu-head">Notifications</div>${loadingBlock('Loading…')}`;
        const items = await listNotifications(user.uid, { limit: 6 }).catch(() => []);
        menu.innerHTML = `
          <div class="menu-head">Notifications</div>
          ${items.length ? items.map((n) => {
            const meta = notificationMeta(n.type);
            return `<a href="${n.link || config.home}" data-notif-id="${n.id}" class="notif-mini" style="${n.read ? '' : 'background:var(--teal-50)'}">
              <span class="notif-icon t-${meta.tone}">${icon(meta.icon)}</span>
              <span style="min-width:0;flex:1">
                <span class="strong" style="display:block;font-size:.8rem;line-height:1.2">${esc(n.title)}</span>
                <span class="small muted" style="display:block;line-height:1.3;margin-top:.1rem">${esc(n.message.length > 80 ? `${n.message.slice(0, 79)}…` : n.message)}</span>
                <span class="xs muted">${esc(relativeTime(n.createdAt))}</span>
              </span>
            </a>`;
          }).join('') : '<div class="empty-state" style="padding:1.5rem 1rem"><p class="small">You have no notifications yet.</p></div>'}
          <div class="sep"></div>
          <a href="#/notifications" id="notif-see-all">${icon('bell')} See all notifications</a>
          <button type="button" id="notif-mark-read">${icon('check')} Mark all as read</button>`;
        menu.querySelectorAll('[data-notif-id]').forEach((link) => link.addEventListener('click', async () => {
          await markRead(link.dataset.notifId).catch(() => {});
          menu.classList.remove('is-open');
          refreshNotificationBadge();
        }));
        const markAll = menu.querySelector('#notif-mark-read');
        if (markAll) markAll.addEventListener('click', async () => {
          await markAllRead(user.uid);
          refreshNotificationBadge();
          menu.classList.remove('is-open');
          toast('All notifications marked as read.');
        });
        const seeAll = menu.querySelector('#notif-see-all');
        if (seeAll) seeAll.addEventListener('click', () => menu.classList.remove('is-open'));
      }
    });
    document.addEventListener('click', (e) => {
      if (!menu.contains(e.target)) menu.classList.remove('is-open');
    });
  }

  function setupUserMenu() {
    const btn = document.getElementById('user-btn');
    const menu = document.getElementById('user-menu');
    if (!btn || !menu) return;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMenus(menu);
      menu.classList.toggle('is-open');
    });
    document.addEventListener('click', (e) => {
      if (!menu.contains(e.target) && e.target !== btn) menu.classList.remove('is-open');
    });
    const logout = menu.querySelector('#logout-btn');
    if (logout) logout.addEventListener('click', async () => {
      await auth.signOut();
      window.location.replace(config.loginPath);
    });
  }

  function closeMenus(except) {
    document.querySelectorAll('.dropdown-menu.is-open').forEach((menu) => {
      if (menu !== except) menu.classList.remove('is-open');
    });
  }

  // Expose a tiny bridge for view modules that need the badge refreshed.
  window.tssRefreshBadges = refreshNotificationBadge;
  window.tssNotify = toast;
}

function renderShell(type, config, user) {
  const navItems = navFor(user, config.nav);
  const navGroups = type === 'staff'
    ? [
        { label: 'Overview', ids: ['dashboard'] },
        { label: 'Collection', ids: ['books', 'add-book', 'classification', 'shelves', 'digital'] },
        { label: 'Circulation', ids: ['circulation', 'reservations'] },
        { label: 'People', ids: ['students'] },
        { label: 'Administration', ids: ['approvals', 'staff'] },
        { label: 'Insight', ids: ['reports', 'notifications'] },
        { label: 'Help', ids: ['support', 'settings'] }
      ]
    : [
        { label: 'Library', ids: ['dashboard', 'catalogue', 'loans', 'reservations', 'digital'] },
        { label: 'Account', ids: ['notifications', 'profile'] },
        { label: 'Help', ids: ['support'] }
      ];

  const navHtml = navGroups.map((group) => {
    const links = group.ids
      .map((id) => navItems.find((item) => item.id === id))
      .filter(Boolean)
      .map((item) => `
        <a class="nav-link" href="${item.route}" data-nav="${item.id}">
          ${icon(item.icon)}<span>${esc(item.label)}</span>
          ${item.id === 'notifications' ? '<span class="nav-count" data-nav-badge="notifications" hidden>0</span>' : ''}
          ${item.id === 'reservations' ? '<span class="nav-count" data-nav-badge="reservations" hidden>0</span>' : ''}
        </a>`).join('');
    return links ? `<div class="nav-section">${esc(group.label)}</div>${links}` : '';
  }).join('');

  const demoBanner = isDemoMode
    ? `<div class="mode-banner no-print">
        ${icon('info')}
        <span><strong>Demo mode.</strong> Data is stored in this browser only. Connect the Firebase project to go live.</span>
        <a href="/docs/INSTALLATION.md" target="_blank" rel="noopener">Setup guide</a>
      </div>`
    : '';

  return `
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <div class="app-shell">
    <aside class="sidebar" id="sidebar" aria-label="Primary navigation">
      <div class="sidebar-brand">
        <img class="logo-mark" src="/assets/img/logo.svg" alt="" width="36" height="36">
        <div class="brand-text">
          <div class="brand-name">TSS Library</div>
          <div class="brand-sub">${esc(config.label)}</div>
        </div>
      </div>
      <nav class="sidebar-nav" id="sidebar-nav">${navHtml}</nav>
      <div class="sidebar-footer">
        <div class="mode-pill"><span class="dot ${isDemoMode ? '' : 'live'}"></span>${isDemoMode ? 'Demo data' : 'Live · Firebase'}</div>
        <div>Tema Secondary School</div>
        <div style="opacity:.75">v1.0 · ${new Date().getFullYear()}</div>
      </div>
    </aside>
    <div class="sidebar-scrim" id="sidebar-scrim" aria-hidden="true"></div>
    <div class="main-area">
      <header class="topbar">
        <button type="button" class="icon-btn sidebar-toggle" id="sidebar-toggle" aria-label="Open navigation menu">${icon('menu')}</button>
        <div class="page-heading">
          <h1 id="page-title">Dashboard</h1>
          <div class="crumb" id="page-crumb">${esc(config.label)}</div>
        </div>
        <div class="topbar-actions">
          <div class="dropdown">
            <button type="button" class="icon-btn" id="notif-btn" aria-label="Notifications" aria-haspopup="true">
              ${icon('bell')}<span class="dot-badge" id="notif-badge" hidden>0</span>
            </button>
            <div class="dropdown-menu" id="notif-menu" style="min-width:320px;max-width:min(92vw,380px)"></div>
          </div>
          <div class="dropdown">
            <button type="button" class="user-menu-btn" id="user-btn" aria-haspopup="true">
              ${avatar(user.name, 'avatar-navy')}
              <span class="who"><span class="name">${esc(user.name)}</span><span class="role">${esc(ROLE_LABELS[user.role] || user.role)}</span></span>
              ${icon('chevronDown', { size: 15 })}
            </button>
            <div class="dropdown-menu" id="user-menu">
              <div class="menu-head">${esc(user.email || '')}</div>
              ${type === 'staff'
                ? `<a href="#/settings">${icon('settings')} System settings</a>`
                : `<a href="#/profile">${icon('user')} My profile</a>`}
              <a href="${type === 'staff' ? '/student/' : '/staff/'}">${icon('swap')} Switch portal</a>
              <div class="sep"></div>
              <button type="button" id="logout-btn">${icon('logout')} Sign out</button>
            </div>
          </div>
        </div>
      </header>
      ${demoBanner}
      <main class="page" id="main-content" tabindex="-1"></main>
    </div>
  </div>`;
}

/** Redirect helpers used by the login pages. */
export function safeNextPath(next, fallback) {
  if (!next) return fallback;
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin) return fallback;
    return url.pathname + url.hash;
  } catch {
    return fallback;
  }
}

export { icon };
