/**
 * Reservations — queue management, holds, fulfilment and cancellation.
 */
import { icon } from '../../core/icons.js';
import { repo } from '../../core/db.js';
import {
  openModal, confirmDialog, toast, badge, statusBadge, emptyState, paginate, paginationHtml,
  setButtonLoading, selectOptions
} from '../../core/ui.js';
import { escapeHtml as esc, debounce, formatDate, formatNumber, now, num, sortBy, truncate } from '../../core/util.js';
import { can } from '../../core/permissions.js';
import {
  listReservations, markReady, cancelReservation, releaseHold, createReservation, withPositions
} from '../../services/reservations.js';
import { listBooks } from '../../services/books.js';
import { getSettings, policyFromSettings } from '../../services/settings.js';

export const title = 'Reservations';
export const permission = 'reservations.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const canManage = can(user, 'reservations.manage');
  const [reservations, books, students, settings] = await Promise.all([
    listReservations(),
    listBooks(),
    repo.list('students', {}),
    getSettings()
  ]);
  const policy = policyFromSettings(settings);
  const bookMap = new Map(books.map((b) => [b.id, b]));
  const withPos = withPositions(reservations);
  const active = withPos.filter((r) => ['pending', 'ready'].includes(r.status));
  const history = withPos.filter((r) => !['pending', 'ready'].includes(r.status));

  const state = { tab: ctx.query.get('tab') || 'active', q: '', page: 1 };

  const counts = {
    pending: active.filter((r) => r.status === 'pending').length,
    ready: active.filter((r) => r.status === 'ready').length
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Reservations</h1>
        <p>${counts.pending} waiting · ${counts.ready} ready for collection · holds last ${policy.reservationHoldDays} days.</p>
      </div>
      <div class="actions">
        ${can(user, 'reservations.manage') ? `<button type="button" class="btn btn-primary" id="new-reservation">${icon('plus')} Place reservation</button>` : ''}
      </div>
    </div>

    <div class="tabs mb-3">
      <button class="tab ${state.tab === 'active' ? 'is-active' : ''}" data-tab="active">Active queue <span class="count">${active.length}</span></button>
      <button class="tab ${state.tab === 'history' ? 'is-active' : ''}" data-tab="history">History <span class="count">${history.length}</span></button>
    </div>

    <div class="card">
      <div class="card-header">
        <div class="toolbar grow">
          <div class="search-input grow">
            ${icon('search')}
            <input class="input" id="res-search" placeholder="Search by title, student or ID…" value="${esc(state.q)}">
          </div>
          <span class="small muted" id="res-count"></span>
        </div>
      </div>
      <div class="card-body tight" id="res-body"></div>
    </div>
  `;

  const body = container.querySelector('#res-body');

  function currentRows() {
    const rows = state.tab === 'active' ? active : history;
    const q = state.q.trim().toLowerCase();
    return q
      ? rows.filter((r) => `${r.bookTitle} ${r.studentName} ${r.studentId} ${r.class}`.toLowerCase().includes(q))
      : rows;
  }

  function renderTable() {
    const rows = currentRows();
    const pageData = paginate(rows, state.page, 12);
    container.querySelector('#res-count').textContent = `${rows.length} ${rows.length === 1 ? 'reservation' : 'reservations'}`;
    if (!rows.length) {
      body.innerHTML = emptyState({
        iconName: 'bookmark',
        title: state.tab === 'active' ? 'No active reservations' : 'No reservation history',
        message: state.tab === 'active'
          ? 'Students can reserve titles from the student portal; holds will appear here.'
          : 'Completed, cancelled and expired reservations are listed here.'
      });
      return;
    }
    body.innerHTML = `
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Book</th><th>Student</th><th>Requested</th><th>Queue</th><th>Status</th><th>Hold until</th>
              <th class="actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${pageData.items.map((r) => {
              const book = bookMap.get(r.bookId);
              return `
                <tr>
                  <td>
                    <span class="row-title">${esc(truncate(r.bookTitle, 40))}</span>
                    <span class="row-sub">${book ? `${formatNumber(book.availableCopies)} of ${formatNumber(book.totalCopies)} available` : ''}</span>
                  </td>
                  <td><span class="row-title">${esc(r.studentName)}</span><span class="row-sub">${esc(r.studentId)} · ${esc(r.class)}</span></td>
                  <td class="small">${formatDate(r.createdAt)}</td>
                  <td>${['pending', 'ready'].includes(r.status) && r.position ? `<span class="queue-pos ${r.position === 1 ? 'is-first' : ''}">${r.position}</span>` : '<span class="muted small">—</span>'}</td>
                  <td>${statusBadge(r.status, 'reservation')}</td>
                  <td class="small">${r.expiresAt ? formatDate(r.expiresAt) : '<span class="muted">—</span>'}</td>
                  <td class="actions">
                    <div class="row" style="justify-content:flex-end;gap:.3rem">
                      ${r.status === 'pending' && canManage ? `<button type="button" class="btn btn-secondary btn-sm" data-ready="${esc(r.id)}">${icon('bookmark')} Hold copy</button>` : ''}
                      ${r.status === 'ready' ? `<button type="button" class="btn btn-teal btn-sm" data-issue="${esc(r.id)}" ${r.copyId ? '' : 'disabled title="No copy is attached to this hold"'}>${icon('swap')} Issue</button>` : ''}
                      ${r.status === 'ready' && canManage ? `<button type="button" class="btn btn-ghost btn-sm" data-release="${esc(r.id)}">${icon('undo')} Release</button>` : ''}
                      ${['pending', 'ready'].includes(r.status) && canManage ? `<button type="button" class="btn-icon" data-cancel="${esc(r.id)}" title="Cancel reservation" aria-label="Cancel reservation">${icon('x')}</button>` : ''}
                    </div>
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      ${paginationHtml({ ...pageData, total: rows.length })}`;

    body.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      state.page = Number(btn.dataset.page);
      renderTable();
    }));

    body.querySelectorAll('[data-ready]').forEach((btn) => btn.addEventListener('click', async (e) => {
      setButtonLoading(e.currentTarget, true, 'Holding…');
      try {
        const updated = await markReady(btn.dataset.ready, user);
        toast(`Copy held until ${formatDate(updated.expiresAt)}. The student has been notified.`, 'success');
        ctx.navigate('reservations?tab=active');
      } catch (err) {
        toast(err.message, 'error');
        setButtonLoading(e.currentTarget, false);
      }
    }));

    body.querySelectorAll('[data-release]').forEach((btn) => btn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Release this hold?',
        message: 'The copy returns to the shelf and the reservation goes back into the queue.',
        confirmLabel: 'Release hold'
      });
      if (!ok) return;
      try { await releaseHold(btn.dataset.release, user); toast('Hold released.', 'success'); ctx.navigate('reservations?tab=active'); }
      catch (err) { toast(err.message, 'error'); }
    }));

    body.querySelectorAll('[data-cancel]').forEach((btn) => btn.addEventListener('click', async () => {
      const reservation = rows.find((r) => r.id === btn.dataset.cancel);
      const ok = await confirmDialog({
        title: 'Cancel this reservation?',
        message: `${reservation.studentName} will lose their place in the queue for “${reservation.bookTitle}”.`,
        confirmLabel: 'Cancel reservation', danger: true
      });
      if (!ok) return;
      try { await cancelReservation(reservation.id, user, 'Cancelled at the circulation desk.'); toast('Reservation cancelled.', 'success'); ctx.refresh(); }
      catch (err) { toast(err.message, 'error'); }
    }));

    // "Issue" buttons open the circulation desk with the held copy's barcode prefilled.
    body.querySelectorAll('[data-issue]').forEach((btn) => btn.addEventListener('click', async () => {
      const reservation = rows.find((r) => r.id === btn.dataset.issue);
      if (!reservation || !reservation.copyId) {
        toast('No copy is attached to this hold yet. Release it and hold a copy again.', 'warn');
        return;
      }
      try {
        const copy = await repo.get('bookCopies', reservation.copyId);
        ctx.navigate(`circulation?tab=issue&barcode=${encodeURIComponent(copy ? copy.barcode : '')}`);
      } catch (err) {
        toast(err.message, 'error');
      }
    }));
  }

  container.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab;
    state.page = 1;
    container.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderTable();
  }));

  container.querySelector('#res-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value;
    state.page = 1;
    renderTable();
  }, 200));

  /* --------------------------------------------------- staff placement */
  const newBtn = container.querySelector('#new-reservation');
  if (newBtn) newBtn.addEventListener('click', () => {
    openModal({
      title: 'Place a reservation for a student',
      subtitle: 'Useful when a student asks for a book at the desk.',
      body: `
        <div class="field">
          <label for="res-book">Book</label>
          <select class="select" id="res-book">
            ${selectOptions(
              sortBy(books.filter((b) => b.status !== 'archived'), 'title').map((b) => ({ value: b.id, label: `${b.title} — ${b.author}` })),
              '', { placeholder: 'Choose a title' }
            )}
          </select>
        </div>
        <div class="field">
          <label for="res-student">Student</label>
          <select class="select" id="res-student">
            ${selectOptions(
              sortBy(students.filter((s) => s.active !== false), 'fullName').map((s) => ({ value: s.id, label: `${s.fullName} — ${s.studentId} (${s.class})` })),
              '', { placeholder: 'Choose a student' }
            )}
          </select>
        </div>
        <div class="alert alert-info">${icon('info')}<div>Limits still apply: ${policy.reservationLimit} active reservations per student, ${policy.reservationHoldDays}-day hold.</div></div>`,
      footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-save>${icon('bookmark')} Place reservation</button>`,
      onMount: ({ root, close }) => {
        root.querySelector('[data-cancel]').addEventListener('click', close);
        root.querySelector('[data-save]').addEventListener('click', async (e) => {
          const bookId = root.querySelector('#res-book').value;
          const studentUid = root.querySelector('#res-student').value;
          if (!bookId || !studentUid) { toast('Choose both a book and a student.', 'error'); return; }
          setButtonLoading(e.currentTarget, true, 'Placing…');
          try {
            const created = await createReservation({ bookId, studentUid, actor: user });
            toast(`Reservation placed${created.status === 'ready' ? ' and a copy held' : ''}.`, 'success');
            close();
            ctx.refresh();
          } catch (err) {
            toast(err.message, 'error');
            setButtonLoading(e.currentTarget, false);
          }
        });
      }
    });
  });

  renderTable();
}
