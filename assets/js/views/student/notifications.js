/**
 * Student notifications inbox.
 */
import { icon } from '../../core/icons.js';
import { toast, emptyState, confirmDialog } from '../../core/ui.js';
import { escapeHtml as esc, formatDateTime, relativeTime } from '../../core/util.js';
import {
  listNotifications, markRead, markAllRead, deleteNotification, notificationMeta,
  requestBrowserNotifications, browserNotificationPermission
} from '../../services/notifications.js';

export const title = 'Notifications';
export const permission = 'profile.edit';

export async function render(container, ctx) {
  const user = ctx.user;
  let items = await listNotifications(user.uid, { limit: 200 });
  let filter = 'all';
  const permission = browserNotificationPermission();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Notifications</h1>
        <p>${items.filter((n) => !n.read).length} unread of ${items.length} messages.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-secondary" id="mark-all">${icon('check')} Mark all read</button>
      </div>
    </div>

    ${permission === 'default' ? `
      <div class="alert alert-info mb-3">
        ${icon('bell')}
        <div style="flex:1">Turn on desktop notifications to be reminded about due dates and reservations.</div>
        <button type="button" class="btn btn-secondary btn-sm" id="enable-push">Enable</button>
      </div>` : ''}

    <div class="card">
      <div class="card-header">
        <div class="tabs" style="border:0;margin:-.4rem 0">
          <button class="tab is-active" data-filter="all">All</button>
          <button class="tab" data-filter="unread">Unread <span class="count">${items.filter((n) => !n.read).length}</span></button>
        </div>
        <span class="small muted" id="notif-count"></span>
      </div>
      <div class="card-body tight" id="notif-list"></div>
    </div>
  `;

  const list = container.querySelector('#notif-list');

  function renderList() {
    const rows = filter === 'unread' ? items.filter((n) => !n.read) : items;
    container.querySelector('#notif-count').textContent = `${rows.length} ${rows.length === 1 ? 'message' : 'messages'}`;
    if (!rows.length) {
      list.innerHTML = emptyState({
        iconName: 'bell',
        title: filter === 'unread' ? 'Nothing unread' : 'No notifications yet',
        message: 'Notices about borrowing, reservations and new digital resources will appear here.'
      });
      return;
    }
    list.innerHTML = `<div class="notif-list">
      ${rows.map((n) => {
        const meta = notificationMeta(n.type);
        return `
          <div class="notif-item ${n.read ? '' : 'is-unread'}">
            <span class="notif-icon t-${meta.tone}">${icon(meta.icon)}</span>
            <div class="notif-body">
              <div class="n-title">${esc(n.title)}</div>
              <div class="n-text">${esc(n.message)}</div>
              <div class="n-time">${esc(meta.label)} · ${esc(formatDateTime(n.createdAt))} · ${esc(relativeTime(n.createdAt))}</div>
            </div>
            <div class="row" style="gap:.2rem;flex:none">
              ${n.read ? '' : '<span class="notif-dot" aria-label="Unread"></span>'}
              ${n.link ? `<a class="btn-icon" href="${esc(n.link)}" title="Open">${icon('arrowRight')}</a>` : ''}
              <button type="button" class="btn-icon" data-read="${esc(n.id)}" title="${n.read ? 'Mark unread' : 'Mark read'}">${icon(n.read ? 'eyeOff' : 'check')}</button>
              <button type="button" class="btn-icon" data-delete="${esc(n.id)}" title="Delete">${icon('trash')}</button>
            </div>
          </div>`;
      }).join('')}
    </div>`;
    list.querySelectorAll('[data-read]').forEach((btn) => btn.addEventListener('click', async () => {
      const n = items.find((item) => item.id === btn.dataset.read);
      await markRead(n.id, !n.read).catch(() => {});
      items = items.map((item) => (item.id === n.id ? { ...item, read: !item.read } : item));
      renderList();
      if (window.tssRefreshBadges) window.tssRefreshBadges();
    }));
    list.querySelectorAll('[data-delete]').forEach((btn) => btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Delete notification?', message: 'This message will be removed.', confirmLabel: 'Delete', danger: true });
      if (!ok) return;
      await deleteNotification(btn.dataset.delete);
      items = items.filter((item) => item.id !== btn.dataset.delete);
      renderList();
      if (window.tssRefreshBadges) window.tssRefreshBadges();
      toast('Notification deleted.', 'success');
    }));
  }

  container.querySelectorAll('[data-filter]').forEach((btn) => btn.addEventListener('click', () => {
    filter = btn.dataset.filter;
    container.querySelectorAll('[data-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderList();
  }));

  container.querySelector('#mark-all').addEventListener('click', async () => {
    const count = await markAllRead(user.uid);
    items = items.map((n) => ({ ...n, read: true }));
    renderList();
    if (window.tssRefreshBadges) window.tssRefreshBadges();
    toast(count ? `${count} marked as read.` : 'Everything was already read.', count ? 'success' : 'info');
  });

  container.querySelector('#enable-push')?.addEventListener('click', async () => {
    const result = await requestBrowserNotifications();
    toast(result.granted ? 'Desktop notifications enabled.' : result.reason, result.granted ? 'success' : 'warn');
    if (result.granted) ctx.refresh();
  });

  renderList();
}
