/**
 * Page bootstrap for the two offline portals.
 *
 * It restores the local session, enforces the role/permission guard for the
 * current HTML document, draws the shared sidebar and top bar, and imports the
 * one view module that page needs. Every navigation item is a real HTML link.
 */
import { initDb } from '../core/db.js';
import { auth } from '../core/auth.js';
import { icon } from '../core/icons.js';
import { can, isAdministrator, isStaff, ROLE_LABELS } from '../core/permissions.js';
import { avatar } from '../core/ui.js';
import { escapeHtml as esc } from '../core/util.js';
import { getPage, NAV, PORTAL_HOME } from './pages.js';
import { loginHref, pageHref, legacyHref, setSession } from './links.js';

const portal = document.body.dataset.portal || 'staff';
const pageId = document.body.dataset.page || 'dashboard';
const root = document.getElementById('portal-shell') || document.body;
document.body.classList.add(`portal-${portal}`);

const PORTAL_LABEL = { staff: 'Library Staff', admin: 'Administrator' };

function loadingScreen(message = 'Opening the local library database…') {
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
        <div class="alert alert-${tone} mt-2" style="text-align:left">${icon('lock')}<div>${esc(PORTAL_LABEL[portal] || 'Library')} · Tema Secondary School Library</div></div>
      </div>
    </div>`;
}

function allowedInPortal(user, target) {
  if (!user) return false;
  if (target === 'admin') return isAdministrator(user);
  return isStaff(user);
}

function guardAndRedirect(user) {
  if (!allowedInPortal(user, portal)) {
    const fallback = isAdministrator(user) ? 'admin' : 'staff';
    window.location.replace(loginHref(fallback, window.location.pathname + window.location.search));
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
        </a>`;
      }).join('');
    return links ? `<div class="nav-section">${esc(group.label)}</div>${links}` : '';
  }).join('');
}

function shellHtml(user, entry) {
  const offlineBanner = `
    <div class="mode-banner no-print">
      ${icon('lock')}
      <span><strong>Offline system.</strong> Records are saved in this browser on this computer. There is no cloud copy or automatic transfer between devices. Back up regularly from Library Settings.</span>
    </div>`;
  const settingsLink = can(user, 'settings.view')
    ? `<a href="${pageHref('settings')}">${icon('settings')} Library settings</a>` : '';
  const otherPortal = isAdministrator(user) && portal === 'admin'
    ? `<a href="/staff/dashboard.html">${icon('swap')} Staff console</a>` : '';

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
        <button type="button" class="mode-pill" data-pwa-slot aria-haspopup="dialog" aria-controls="tss-pwa-panel" aria-expanded="false">
          <span class="pwa-dot" aria-hidden="true"></span><span data-pwa-label>Checking connection…</span>
        </button>
        <div>Tema Secondary School</div>
        <div style="opacity:.75">Inventory v3.1 · ${new Date().getFullYear()}</div>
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
            <button type="button" class="user-menu-btn" id="user-btn" aria-haspopup="true">
              ${avatar(user.name, 'avatar-navy')}
              <span class="who"><span class="name">${esc(user.name)}</span><span class="role">${esc(ROLE_LABELS[user.role] || user.role)}</span></span>
              ${icon('chevronDown', { size: 15 })}
            </button>
            <div class="dropdown-menu" id="user-menu">
              <div class="menu-head">${esc(user.email || '')}</div>
              <a href="${pageHref('profile')}">${icon('user')} My profile</a>
              ${settingsLink}
              <button type="button" data-pwa-install hidden>${icon('download')}<span data-pwa-install-label>Install app</span></button>
              ${otherPortal}
              <div class="sep"></div>
              <button type="button" id="logout-btn">${icon('logout')} Sign out</button>
            </div>
          </div>
        </div>
      </header>
      ${offlineBanner}
      <main class="page" id="page-content" tabindex="-1">
        <div class="loading-block" style="margin:2rem auto">Loading ${esc(entry.title.toLowerCase())}…</div>
      </main>
    </div>
  </div>`;
}

function wireShell() {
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
}

async function mount(ctx, entry) {
  const host = document.getElementById('page-content');
  if (!host) return;
  if (typeof ctx.cleanup === 'function') {
    try { ctx.cleanup(); } catch { /* cleanup must not block the next render */ }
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

function makeContext(user, entry) {
  const params = new URLSearchParams(window.location.search);
  Object.entries(entry.defaults || {}).forEach(([key, value]) => {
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
    cleanup: null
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
      actions: `<a class="btn btn-primary" href="${PORTAL_HOME[portal]}">Back to dashboard</a>`,
      tone: 'warn'
    });
    return;
  }

  root.innerHTML = shellHtml(user, entry);
  wireShell();
  document.dispatchEvent(new CustomEvent('tss:shell-ready'));

  const ctx = makeContext(user, entry);
  await mount(ctx, entry);

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#/"]');
    if (!link) return;
    e.preventDefault();
    window.location.href = legacyHref(link.getAttribute('href'));
  });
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
