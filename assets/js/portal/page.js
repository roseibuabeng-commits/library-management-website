/**
 * Page bootstrap for the multi-page portals.
 *
 * One shared module, loaded by every protected HTML document. It:
 *   1. restores the Firebase (or demo) session,
 *   2. enforces the authentication and role guard for that page,
 *   3. draws the shared sidebar/topbar for the portal,
 *   4. imports the single view module that page needs and renders it,
 *   5. signs the user out when they ask.
 *
 * Pages are real documents: every navigation link is an <a href="…html">, so the
 * browser performs a normal page load and the address bar stays shareable.
 */
import { initDb, isDemoMode } from '../core/db.js';
import { auth } from '../core/auth.js';
import { icon } from '../core/icons.js';
import { can, isAdministrator, isStaff, ROLE_LABELS } from '../core/permissions.js';
import { avatar, toast } from '../core/ui.js';
import { escapeHtml as esc } from '../core/util.js';
import { listNotifications } from '../services/notifications.js';
import { getPage, NAV, PORTAL_HOME } from './pages.js';
import { loginHref, pageHref, legacyHref, setSession } from './links.js';

const portal = document.body.dataset.portal || 'staff';
const pageId = document.body.dataset.page || 'dashboard';
const root = document.getElementById('portal-shell') || document.body;

const PORTAL_LABEL = { staff: 'Staff Console', admin: 'Administration', student: 'Student Portal' };

function loadingScreen(message = 'Checking your session…') {
  root.innerHTML = `
    <div style="min-height:100vh;display:grid;place-items:center;background:var(--gray-50,#f4f7fb)">
      <div style="text-align:center;max-width:420px;padding:2rem">
        <img src="/assets/img/logo.svg" alt="" width="56" height="56" style="margin:0 auto 1rem">
        <div style="font-weight:700;color:#102f46">TSS Library</div>
        <div style="font-size:.85rem;color:#667085;margin-top:.35rem">${esc(message)}</div>
        <div style="width:28px;height:28px;border:3px solid #e4e7ec;border-top-color:#16a085;border-radius:50%;margin:1.1rem auto 0;animation:spin .8s linear infinite"></div>
      </div>
    </div>`;
}

function messageScreen({ title, message, actions = '', tone = 'info' }) {
  root.innerHTML = `
    <div style="min-height:100vh;display:grid;place-items:center;background:var(--gray-50,#f4f7fb);padding:1.5rem">
      <div class="card" style="max-width:520px;width:100%;padding:2rem;text-align:center">
        <img src="/assets/img/logo.svg" alt="" width="48" height="48" style="margin:0 auto 1rem">
        <h1 style="font-size:1.25rem;margin-bottom:.5rem">${esc(title)}</h1>
        <p class="small muted" style="margin-bottom:1.25rem">${message}</p>
        <div class="row" style="justify-content:center;gap:.5rem;flex-wrap:wrap">${actions}</div>
        <div class="alert alert-${tone} mt-2" style="text-align:left">${icon('shield')}<div>${esc(PORTAL_LABEL[portal])} · Tema Secondary School Library</div></div>
      </div>
    </div>`;
}

function allowedInPortal(user, target) {
  if (!user) return false;
  if (target === 'student') return user.role === 'student';
  if (target === 'admin') return isAdministrator(user);
  return isStaff(user);
}

function guardAndRedirect(user) {
  const here = window.location.pathname + window.location.search;
  if (!allowedInPortal(user, portal)) {
    const fallback = user && user.role === 'student' ? 'student' : isAdministrator(user) ? 'admin' : 'staff';
    window.location.replace(loginHref(fallback, here));
    return true;
  }
  return false;
}

function buildNav(user) {
  return (NAV[portal] || []).map((group) => {
    const links = group.items
      .filter((item) => can(user, item.permission))
      .map((item) => {
        const active = item.id === pageId;
        return `<a class="nav-link ${active ? 'is-active' : ''}" href="/${portal}/${item.file}" ${active ? 'aria-current="page"' : ''} data-nav="${item.id}">
          ${icon(item.icon)}<span>${esc(item.label)}</span>
          ${item.id === 'notifications' ? '<span class="nav-count" data-nav-badge="notifications" hidden>0</span>' : ''}
          ${item.id === 'reservations' ? '<span class="nav-count" data-nav-badge="reservations" hidden>0</span>' : ''}
        </a>`;
      }).join('');
    return links ? `<div class="nav-section">${esc(group.label)}</div>${links}` : '';
  }).join('');
}

function shellHtml(user, entry) {
  const demoBanner = isDemoMode
    ? `<div class="mode-banner no-print">
        ${icon('info')}
        <span><strong>Demo mode.</strong> Data is stored in this browser only. Connect the Firebase project to go live.</span>
        <a href="/docs/INSTALLATION.md" target="_blank" rel="noopener">Setup guide</a>
      </div>`
    : '';
  const profileRoute = 'profile';
  const settingsRoute = 'settings';
  const switchTarget = portal === 'student' ? '/staff/login.html' : '/student/login.html';
  const switchLabel = portal === 'student' ? 'Staff sign-in' : 'Student portal';

  return `
  <a class="skip-link" href="#page-content">Skip to main content</a>
  <div class="app-shell">
    <aside class="sidebar" id="sidebar" aria-label="Primary navigation">
      <div class="sidebar-brand">
        <img class="logo-mark" src="/assets/img/logo.svg" alt="" width="36" height="36">
        <div class="brand-text">
          <div class="brand-name">TSS Library</div>
          <div class="brand-sub">${esc(PORTAL_LABEL[portal])}</div>
        </div>
      </div>
      <nav class="sidebar-nav" id="sidebar-nav">${buildNav(user)}</nav>
      <div class="sidebar-footer">
        <div class="mode-pill"><span class="dot ${isDemoMode ? '' : 'live'}"></span>${isDemoMode ? 'Demo data' : 'Live · Firebase'}</div>
        <div>Tema Secondary School</div>
        <div style="opacity:.75">v2.0 · ${new Date().getFullYear()}</div>
      </div>
    </aside>
    <div class="sidebar-scrim" id="sidebar-scrim" aria-hidden="true"></div>
    <div class="main-area">
      <header class="topbar">
        <button type="button" class="icon-btn sidebar-toggle" id="sidebar-toggle" aria-label="Open navigation menu">${icon('menu')}</button>
        <div class="page-heading">
          <h1 id="page-title">${esc(entry.title)}</h1>
          <div class="crumb" id="page-crumb">${esc(PORTAL_LABEL[portal])}</div>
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
              <a href="${pageHref(profileRoute)}">${icon('user')} My profile</a>
              ${portal !== 'student' && can(user, 'settings.view') ? `<a href="${pageHref(settingsRoute)}">${icon('settings')} ${isAdministrator(user) ? 'System settings' : 'Library settings'}</a>` : ''}
              <a href="${switchTarget}">${icon('swap')} ${esc(switchLabel)}</a>
              <div class="sep"></div>
              <button type="button" id="logout-btn">${icon('logout')} Sign out</button>
            </div>
          </div>
        </div>
      </header>
      ${demoBanner}
      <main class="page" id="page-content" tabindex="-1">
        <div class="loading-block" style="margin:2rem auto">Loading ${esc(entry.title.toLowerCase())}…</div>
      </main>
    </div>
  </div>`;
}

function wireShell(user) {
  const body = document.body;
  const sidebar = document.getElementById('sidebar');
  const scrim = document.getElementById('sidebar-scrim');
  const toggle = document.getElementById('sidebar-toggle');
  const closeSidebar = () => body.classList.remove('sidebar-open');
  toggle?.addEventListener('click', () => body.classList.toggle('sidebar-open'));
  scrim?.addEventListener('click', closeSidebar);
  sidebar?.addEventListener('click', (e) => {
    if (e.target.closest('.nav-link')) closeSidebar();
  });

  document.querySelectorAll('.dropdown').forEach((dropdown) => {
    const button = dropdown.querySelector('button[aria-haspopup="true"]');
    const menu = dropdown.querySelector('.dropdown-menu');
    if (!button || !menu) return;
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.dropdown-menu.is-open').forEach((open) => {
        if (open !== menu) open.classList.remove('is-open');
      });
      menu.classList.toggle('is-open');
      button.setAttribute('aria-expanded', menu.classList.contains('is-open') ? 'true' : 'false');
    });
  });
  document.addEventListener('click', () => {
    document.querySelectorAll('.dropdown-menu.is-open').forEach((menu) => menu.classList.remove('is-open'));
  });

  const logout = () => {
    auth.signOut().finally(() => window.location.replace(loginHref(portal)));
  };
  document.getElementById('logout-btn')?.addEventListener('click', logout);
  document.getElementById('logout-inline')?.addEventListener('click', logout);

  wireNotifications(user);
}

async function wireNotifications(user) {
  const menu = document.getElementById('notif-menu');
  const badge = document.getElementById('notif-badge');
  if (!menu) return;
  try {
    const items = await listNotifications(user.uid, { limit: 8 });
    const unread = items.filter((n) => !n.read).length;
    if (badge) {
      badge.textContent = String(unread);
      badge.hidden = unread === 0;
    }
    if (!items.length) {
      menu.innerHTML = '<div class="menu-head">Notifications</div><p class="small muted" style="padding:.75rem">Nothing yet.</p>';
      return;
    }
    menu.innerHTML = `<div class="menu-head">${unread} unread</div>
      ${items.map((n) => `<a href="${pageHref('notifications')}" class="notif-menu-item ${n.read ? '' : 'is-unread'}">
        <span class="strong small">${esc(n.title || 'Notice')}</span>
        <span class="xs muted">${esc(String(n.message || '').slice(0, 90))}</span>
      </a>`).join('')}
      <a class="link" href="${pageHref('notifications')}" style="padding:.6rem .9rem;display:block">Open notifications</a>`;
  } catch {
    menu.innerHTML = '<div class="menu-head">Notifications</div><p class="small muted" style="padding:.75rem">Unable to load notifications.</p>';
  }
}

/**
 * Render the current view module into the page. Re-used by ctx.refresh().
 */
async function mount(ctx, entry) {
  const host = document.getElementById('page-content');
  if (!host) return;
  if (typeof ctx.cleanup === 'function') {
    try { ctx.cleanup(); } catch { /* cleanup must not block the next page state */ }
  }
  host.innerHTML = '';
  ctx.cleanup = null;
  try {
    const module = await entry.module();
    if (typeof module.render !== 'function') throw new Error('This page module has no render function.');
    await module.render(host, ctx);
  } catch (err) {
    console.error(`[tss] ${portal}/${pageId} failed`, err);
    host.innerHTML = `
      <div class="page-header"><div><h1>${esc(entry.title)}</h1><p>This page could not be loaded.</p></div></div>
      <div class="card"><div class="card-body">
        <div class="alert alert-error">${icon('alert')}<div><strong>Something went wrong.</strong><div class="small">${esc(err && err.message ? err.message : String(err))}</div></div></div>
        <div class="row mt-2" style="gap:.5rem;flex-wrap:wrap">
          <button type="button" class="btn btn-primary" id="page-retry">Try again</button>
          <a class="btn btn-secondary" href="${PORTAL_HOME[portal]}">Back to dashboard</a>
        </div>
      </div></div>`;
    host.querySelector('#page-retry')?.addEventListener('click', () => mount(ctx, entry));
  }
}

function makeContext(user, entry, extra = {}) {
  const params = new URLSearchParams(window.location.search);
  const defaults = entry.defaults || {};
  Object.entries(defaults).forEach(([key, value]) => {
    if (!params.has(key)) params.set(key, value);
  });

  const ctx = {
    user,
    portal,
    params: { id: params.get('id') || params.get('book') || params.get('staff') || '' },
    query: params,
    navigate(path) {
      window.location.href = legacyHref(path);
    },
    refresh() {
      mount(ctx, entry);
    },
    setTitle(title) {
      const heading = document.getElementById('page-title');
      if (heading) heading.textContent = title;
      if (title) document.title = `${title} · TSS Library`;
    },
    setCleanup(fn) {
      ctx.cleanup = typeof fn === 'function' ? fn : null;
    },
    cleanup: null,
    ...extra
  };
  return ctx;
}

async function boot() {
  loadingScreen();
  await initDb();
  const user = await auth.init();
  setSession({ portal, user });

  if (!user) {
    window.location.replace(loginHref(portal, window.location.pathname + window.location.search));
    return;
  }
  if (guardAndRedirect(user)) return;

  const entry = getPage(portal, pageId);
  if (!entry) {
    messageScreen({
      title: 'Page not found',
      message: `The <strong>${esc(pageId)}</strong> page is not part of the ${esc(portal)} portal.`,
      actions: `<a class="btn btn-primary" href="${PORTAL_HOME[portal]}">Go to dashboard</a>`
    });
    return;
  }

  document.title = `${entry.title} · TSS Library`;

  if (!can(user, entry.permission)) {
    messageScreen({
      title: 'You do not have access to this page',
      message: `Your account (${esc(ROLE_LABELS[user.role] || user.role)}) does not include the <span class="mono">${esc(entry.permission)}</span> permission. Ask an administrator if you need it.`,
      actions: `<a class="btn btn-primary" href="${PORTAL_HOME[portal]}">Back to dashboard</a>
        <a class="btn btn-secondary" href="${pageHref('support')}">Report a problem</a>`,
      tone: 'warn'
    });
    return;
  }

  root.innerHTML = shellHtml(user, entry);
  wireShell(user);

  const ctx = makeContext(user, entry);
  await mount(ctx, entry);

  // Any legacy hash link that survived a template edit still opens a real page.
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#/"]');
    if (!link) return;
    e.preventDefault();
    window.location.href = legacyHref(link.getAttribute('href'));
  });

  // Deep links such as ?book=<id> or ?staff=<id> handled by the view itself via
  // ctx.query; nothing else to do here.
  void toast;
}

boot().catch((err) => {
  console.error('[tss] page boot failed', err);
  messageScreen({
    title: 'The page could not start',
    message: esc(err && err.message ? err.message : 'Unknown error'),
    actions: '<button type="button" class="btn btn-primary" onclick="location.reload()">Reload</button>',
    tone: 'error'
  });
});
