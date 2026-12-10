/**
 * Notifications (staff) — personal inbox plus announcements to students/staff.
 */
import { icon } from '../../core/icons.js';
import { repo } from '../../core/db.js';
import {
  openModal, confirmDialog, toast, validateForm, setButtonLoading, badge, emptyState, paginate
} from '../../core/ui.js';
import { escapeHtml as esc, formatDateTime, relativeTime } from '../../core/util.js';
import { can } from '../../core/permissions.js';
import {
  listNotifications, markRead, markAllRead, deleteNotification, notificationMeta,
  sendAnnouncement, browserNotificationPermission, requestBrowserNotifications
} from '../../services/notifications.js';

export const title = 'Notifications';
export const permission = 'notifications.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const canSend = can(user, 'notifications.send');
  const state = { filter: 'all', page: 1 };
  let items = await listNotifications(user.uid, { limit: 200 });
  const classes = Array.from(new Set((await repo.list('students', {})).map((s) => s.class).filter(Boolean))).sort();
  const permission = browserNotificationPermission();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Notifications</h1>
        <p>${items.filter((n) => !n.read).length} unread of ${items.length} messages in your inbox.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-secondary" id="mark-all">${icon('check')} Mark all read</button>
        ${canSend ? `<button type="button" class="btn btn-primary" id="announce">${icon('bell')} Send announcement</button>` : ''}
      </div>
    </div>

    <div class="alert ${permission === 'granted' ? 'alert-success' : 'alert-info'} mb-3" id="browser-perm">
      ${icon(permission === 'granted' ? 'checkCircle' : 'info')}
      <div style="flex:1">
        ${permission === 'granted'
          ? 'Browser notifications are enabled on this device.'
          : permission === 'unsupported'
            ? 'This browser does not support desktop notifications. In-app notifications are always available.'
            : permission === 'denied'
              ? 'Desktop notifications are blocked in the browser settings. In-app notifications still work.'
              : 'Enable desktop notifications to be alerted about overdue items even when the portal is in a background tab.'}
      </div>
      ${permission === 'default' ? '<button type="button" class="btn btn-secondary btn-sm" id="enable-push">Enable</button>' : ''}
    </div>

    <div class="card">
      <div class="card-header">
        <div class="tabs" style="border:0;margin:-.4rem 0">
          <button class="tab ${state.filter === 'all' ? 'is-active' : ''}" data-filter="all">All</button>
          <button class="tab ${state.filter === 'unread' ? 'is-active' : ''}" data-filter="unread">Unread <span class="count">${items.filter((n) => !n.read).length}</span></button>
          <button class="tab ${state.filter === 'announcement' ? 'is-active' : ''}" data-filter="announcement">Announcements</button>
        </div>
        <span class="small muted" id="notif-total"></span>
      </div>
      <div class="card-body tight" id="notif-list"></div>
    </div>
  `;

  const list = container.querySelector('#notif-list');

  function renderList() {
    let rows = items;
    if (state.filter === 'unread') rows = rows.filter((n) => !n.read);
    if (state.filter === 'announcement') rows = rows.filter((n) => n.type === 'announcement');
    container.querySelector('#notif-total').textContent = `${rows.length} ${rows.length === 1 ? 'notification' : 'notifications'}`;
    if (!rows.length) {
      list.innerHTML = emptyState({
        iconName: 'bell',
        title: state.filter === 'unread' ? 'Nothing unread' : 'No notifications',
        message: 'Library notices, reservation updates and borrowing confirmations will appear here.'
      });
      return;
    }
    list.innerHTML = `
      <div class="notif-list">
        ${rows.map((n) => {
          const meta = notificationMeta(n.type);
          return `
            <div class="notif-item ${n.read ? '' : 'is-unread'}" data-id="${esc(n.id)}">
              <span class="notif-icon t-${meta.tone}">${icon(meta.icon)}</span>
              <div class="notif-body">
                <div class="n-title">${esc(n.title)}</div>
                <div class="n-text">${esc(n.message)}</div>
                <div class="n-time">${esc(meta.label)} · ${esc(formatDateTime(n.createdAt))} · ${esc(relativeTime(n.createdAt))}</div>
              </div>
              <div class="row" style="gap:.2rem;flex:none">
                ${n.read ? '' : '<span class="notif-dot" aria-label="Unread"></span>'}
                ${n.link ? `<a class="btn-icon" href="${esc(n.link)}" title="Open" aria-label="Open notification">${icon('arrowRight')}</a>` : ''}
                <button type="button" class="btn-icon" data-read="${esc(n.id)}" title="${n.read ? 'Mark as unread' : 'Mark as read'}" aria-label="${n.read ? 'Mark as unread' : 'Mark as read'}">${icon(n.read ? 'eyeOff' : 'check')}</button>
                <button type="button" class="btn-icon" data-delete="${esc(n.id)}" title="Delete" aria-label="Delete notification">${icon('trash')}</button>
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
      const ok = await confirmDialog({ title: 'Delete notification?', message: 'This message will be removed from your inbox.', confirmLabel: 'Delete', danger: true });
      if (!ok) return;
      try {
        await deleteNotification(btn.dataset.delete);
        items = items.filter((item) => item.id !== btn.dataset.delete);
        renderList();
        toast('Notification deleted.', 'success');
      } catch (err) { toast(err.message, 'error'); }
    }));
  }

  container.querySelectorAll('[data-filter]').forEach((btn) => btn.addEventListener('click', () => {
    state.filter = btn.dataset.filter;
    container.querySelectorAll('[data-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderList();
  }));

  container.querySelector('#mark-all').addEventListener('click', async () => {
    const count = await markAllRead(user.uid);
    items = items.map((n) => ({ ...n, read: true }));
    renderList();
    if (window.tssRefreshBadges) window.tssRefreshBadges();
    toast(count ? `${count} notifications marked as read.` : 'Everything was already read.', count ? 'success' : 'info');
  });

  container.querySelector('#enable-push')?.addEventListener('click', async () => {
    const result = await requestBrowserNotifications();
    toast(result.granted ? 'Desktop notifications enabled.' : result.reason, result.granted ? 'success' : 'warn');
    if (result.granted) ctx.refresh();
  });

  container.querySelector('#announce')?.addEventListener('click', () => {
    openModal({
      title: 'Send an announcement',
      subtitle: 'Delivered to every recipient’s notification inbox.',
      size: 'lg',
      body: `
        <form id="announce-form" novalidate>
          <div class="form-grid">
            <div class="field">
              <label for="audience">Audience</label>
              <select class="select" id="audience" name="audience">
                <option value="students">All active students</option>
                <option value="staff">All staff</option>
                <option value="all">Everyone (students and staff)</option>
                ${classes.map((c) => `<option value="class:${esc(c)}">Class: ${esc(c)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="ann-type">Type</label>
              <select class="select" id="ann-type" name="type">
                <option value="announcement">General announcement</option>
                <option value="digital">New digital resource</option>
                <option value="due">Return reminder</option>
              </select>
            </div>
            <div class="field span-2">
              <label for="ann-title">Title <span class="text-red">*</span></label>
              <input class="input" id="ann-title" name="title" required maxlength="120" placeholder="e.g. Library closes early on Friday">
            </div>
            <div class="field span-2">
              <label for="ann-message">Message <span class="text-red">*</span></label>
              <textarea class="textarea" id="ann-message" name="message" required maxlength="500" rows="4" placeholder="Keep it short and specific."></textarea>
              <span class="hint">Never include a student’s personal borrowing history in an announcement.</span>
            </div>
          </div>
        </form>`,
      footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-send>${icon('bell')} Send announcement</button>`,
      onMount: ({ root, close }) => {
        const form = root.querySelector('#announce-form');
        root.querySelector('[data-cancel]').addEventListener('click', close);
        root.querySelector('[data-send]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const { valid, values } = validateForm(form, {
            title: { required: true, min: 3, label: 'Title' },
            message: { required: true, min: 5, label: 'Message' }
          });
          if (!valid) return;
          setButtonLoading(btn, true, 'Sending…');
          try {
            const result = await sendAnnouncement({
              audience: values.audience,
              title: values.title,
              message: values.message,
              type: values.type,
              sentBy: user
            });
            close();
            toast(`Announcement sent to ${result.recipients} ${result.recipients === 1 ? 'person' : 'people'}.`, 'success');
            ctx.refresh();
          } catch (err) {
            toast(err.message, 'error');
            setButtonLoading(btn, false);
          }
        });
      }
    });
  });

  renderList();

  if (ctx.query.get('compose') && canSend) {
    setTimeout(() => container.querySelector('#announce')?.click(), 200);
  }
}
