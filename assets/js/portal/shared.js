/**
 * Shared portal components: book covers, book detail dialog, reservation
 * actions, copy labels (QR + barcode) and the camera scanner dialog.
 */
import { repo } from '../core/db.js';
import { icon } from '../core/icons.js';
import {
  openModal, confirmDialog, toast, badge, statusBadge, loadingBlock,
  selectOptions, printWithHeader, emptyState
} from '../core/ui.js';
import { barcodeSvg, qrSvg, copyPayload, startScanner, isCameraSupported } from '../core/barcode.js';
import { labelMarkup } from '../core/barcode.js';
import { escapeHtml as esc, formatDate, formatNumber, num, truncate } from '../core/util.js';
import { can, isAdministrator } from '../core/permissions.js';
import { createReservation, checkEligibility } from '../services/reservations.js';
import { describeCopy, updateCopy, addCopies } from '../services/books.js';
import { setCopyCondition } from '../services/loans.js';
import { pageHref } from './links.js';

export const COVER_GRADIENTS = [
  'linear-gradient(150deg,#0b2545,#123a5f)',
  'linear-gradient(150deg,#0d737f,#0a5f68)',
  'linear-gradient(150deg,#14324f,#1e4570)',
  'linear-gradient(150deg,#0a5f68,#063e44)',
  'linear-gradient(150deg,#243b53,#102a43)'
];

export function coverGradient(book) {
  const text = String(book?.title || 'book');
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) % 9973;
  return COVER_GRADIENTS[hash % COVER_GRADIENTS.length];
}

/**
 * Book cover markup with a designed fallback (no broken images).
 * @param {object} book
 */
export function bookCover(book, { className = '' } = {}) {
  const title = esc(truncate(book?.title || 'Untitled', 70));
  const author = esc(truncate(book?.author || 'TSS Library', 40));
  if (book?.coverUrl) {
    return `<div class="book-cover ${className}"><img src="${esc(book.coverUrl)}" alt="Cover of ${title}" loading="lazy" onerror="this.parentElement.classList.add('cover-missing')"></div>`;
  }
  return `<div class="book-cover ${className}">
    <div class="cover-fallback" style="background:${coverGradient(book)}">
      <span class="cf-mark">TSS Library</span>
      <span class="cf-title">${title}</span>
      <span class="cf-author">${author}</span>
    </div>
  </div>`;
}

export function availabilityBadge(book) {
  const available = num(book?.availableCopies);
  if (available > 0) return `<span class="badge badge-green">${available} available</span>`;
  if (num(book?.reservedCopies) > 0) return '<span class="badge badge-blue">On hold</span>';
  return '<span class="badge badge-amber">All on loan</span>';
}

export function shelfLabel(shelf) {
  if (!shelf) return 'Unassigned';
  return `${shelf.name} (${shelf.code}) · ${shelf.location}`;
}

/* ------------------------------------------------------- reservation flow */
/** Reserve a title for a signed-in student, with clear messages. */
export async function reserveBook({ bookId, user, onDone }) {
  const modal = openModal({
    title: 'Reserve this book',
    subtitle: 'Reservations are held for collection at the circulation desk.',
    body: loadingBlock('Checking availability…')
  });
  try {
    const eligibility = await checkEligibility({ bookId, studentUid: user.uid });
    const book = await repo.get('books', bookId);
    modal.body.innerHTML = `
      <div class="row" style="align-items:flex-start;gap:1rem">
        <div style="width:74px;flex:none">${bookCover(book)}</div>
        <div style="min-width:0">
          <h3 style="font-size:1rem">${esc(book.title)}</h3>
          <div class="small muted">${esc(book.author)}</div>
          <div class="mt-1">${availabilityBadge(book)}</div>
        </div>
      </div>
      <div class="divider"></div>
      ${eligibility.ok
        ? `<div class="alert ${num(book.availableCopies) > 0 ? 'alert-success' : 'alert-info'}">
            ${icon(num(book.availableCopies) > 0 ? 'checkCircle' : 'clock')}
            <div>${num(book.availableCopies) > 0
              ? 'A copy is on the shelf. It will be held for you at the circulation desk.'
              : `All ${num(book.totalCopies)} copies are on loan. You will join the waiting queue${eligibility.queueLength ? ` (${eligibility.queueLength} ahead of you)` : ''}.`}</div>
          </div>`
        : `<div class="alert alert-error">${icon('alert')}<div>${esc(eligibility.reason)}</div></div>`}
      <div class="small muted mt-2">Hold period: ${eligibility.policy?.reservationHoldDays || 3} days · Limit: ${eligibility.policy?.reservationLimit || 2} active reservations per student.</div>`;
    modal.root.querySelector('.modal-footer')?.remove();

    const footer = document.createElement('div');
    footer.className = 'modal-footer';
    footer.innerHTML = `
      <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
      <button type="button" class="btn btn-primary" data-confirm ${eligibility.ok ? '' : 'disabled'}>
        ${icon('bookmark')} Confirm reservation
      </button>`;
    modal.root.querySelector('.modal').appendChild(footer);
    footer.querySelector('[data-cancel]').addEventListener('click', modal.close);
    footer.querySelector('[data-confirm]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Reserving…';
      try {
        const reservation = await createReservation({ bookId, studentUid: user.uid });
        modal.close();
        toast(
          reservation.status === 'ready'
            ? 'Reserved. Collect your copy from the circulation desk.'
            : 'Reservation placed. You will be notified when a copy is ready.',
          'success',
          { title: 'Reservation confirmed' }
        );
        if (onDone) onDone(reservation);
      } catch (err) {
        btn.disabled = false;
        btn.innerHTML = `${icon('bookmark')} Confirm reservation`;
        toast(err.message || 'The reservation could not be placed.', 'error');
      }
    });
  } catch (err) {
    modal.body.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>${esc(err.message)}</div></div>`;
  }
}

/* --------------------------------------------------------- book details */
/**
 * Rich book detail dialog.
 * @param {{bookId: string, user: object, portal: 'staff'|'student', onChanged?: Function}} options
 */
export async function openBookDetail({ bookId, user, portal, onChanged }) {
  const modal = openModal({ title: 'Book details', size: 'lg', body: loadingBlock('Loading book…') });
  const isStaff = portal === 'staff';
  let book;
  try {
    [book] = await Promise.all([repo.get('books', bookId)]);
  } catch (err) {
    modal.body.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>${esc(err.message)}</div></div>`;
    return;
  }
  if (!book) {
    modal.body.innerHTML = emptyState({ title: 'Book not found', message: 'This record may have been removed.', iconName: 'books' });
    return;
  }
  const [shelf, copies, reservations] = await Promise.all([
    book.shelfId ? repo.get('shelves', book.shelfId) : null,
    repo.list('bookCopies', { where: [['bookId', '==', bookId]] }),
    repo.list('reservations', { where: [['bookId', '==', bookId]] })
  ]);
  const activeReservations = reservations.filter((r) => ['pending', 'ready'].includes(r.status));
  const available = copies.filter((c) => c.status === 'available');
  const showCopies = isStaff || can(user, 'copies.manage');

  modal.body.innerHTML = `
    <div class="row" style="align-items:flex-start;gap:1.25rem;flex-wrap:wrap">
      <div class="cover-thumb-lg">${bookCover(book)}</div>
      <div style="flex:1;min-width:220px">
        <div class="row wrap" style="gap:.4rem;margin-bottom:.4rem">
          ${statusBadge(book.status || 'active', 'book')}
          ${availabilityBadge(book)}
          ${book.category ? `<span class="badge badge-teal no-dot">${esc(book.category)}</span>` : ''}
        </div>
        <h3 style="font-size:1.2rem;line-height:1.25">${esc(book.title)}</h3>
        <div class="muted" style="margin-top:.15rem">${esc(book.author)}</div>
        <div class="row wrap mt-2" style="gap:.45rem">
          <span class="kv-pill">${icon('barcode')} ${esc(book.bookCode || '—')}</span>
          <span class="kv-pill">${icon('clipboard')} ISBN ${esc(book.isbn || '—')}</span>
          <span class="kv-pill">${icon('books')} ${formatNumber(book.totalCopies)} copies</span>
        </div>
        <p class="small mt-2 mb-0" style="color:var(--ink-600)">${esc(book.description || 'No description has been added for this title yet.')}</p>
      </div>
    </div>
    <div class="divider"></div>
    <dl class="detail-list">
      <dt>Shelf</dt><dd>${esc(shelf ? shelfLabel(shelf) : 'Unassigned')}</dd>
      <dt>Exact location</dt><dd>${esc(book.shelfLocation || (shelf ? shelf.location : 'Ask at the circulation desk'))}</dd>
      <dt>Subject</dt><dd>${esc(book.subject || '—')}</dd>
      <dt>Publisher</dt><dd>${esc(book.publisher || '—')}${book.publicationYear ? ` · ${esc(book.publicationYear)}` : ''}</dd>
      <dt>Availability</dt><dd>${formatNumber(book.availableCopies)} available · ${formatNumber(book.borrowedCopies)} on loan${num(book.reservedCopies) ? ` · ${formatNumber(book.reservedCopies)} on hold` : ''}</dd>
      ${activeReservations.length ? `<dt>Waiting list</dt><dd>${activeReservations.length} ${activeReservations.length === 1 ? 'student' : 'students'}</dd>` : ''}
      <dt>Times borrowed</dt><dd>${formatNumber(book.timesBorrowed)}</dd>
      ${book.periodical ? `<dt>Note</dt><dd>Current periodical — reading in the library only.</dd>` : ''}
    </dl>
    ${showCopies ? `
      <div class="divider"></div>
      <div class="row-between mb-1">
        <h4 style="font-size:.9rem">Physical copies (${copies.length})</h4>
        <span class="small muted">${available.length} available</span>
      </div>
      <div class="copy-grid" id="copy-grid">
        ${copies.map((copy) => `
          <button type="button" class="copy-chip is-${copy.status}" data-copy-id="${esc(copy.id)}" title="${esc(copy.barcode)} · ${esc(copy.condition)}">
            <span class="cc-code">${esc(copy.barcode.replace(/^TSS-[A-Z0-9]+-/, ''))}</span>
            <span class="cc-status">${esc(copy.status)}</span>
          </button>`).join('')}
      </div>
      <p class="hint mt-1">Tap a copy to view its QR code, barcode label or record a condition event.</p>` : ''}
  `;

  const footer = modal.root.querySelector('.modal-footer');
  if (footer) footer.remove();
  const actions = document.createElement('div');
  actions.className = 'modal-footer';
  const staffActions = isStaff ? `
    ${can(user, 'books.manage') ? `<button type="button" class="btn btn-secondary" data-edit>${icon('edit')} Edit title</button>` : ''}
    ${can(user, 'copies.manage') ? `<button type="button" class="btn btn-secondary" data-add-copies>${icon('plus')} Add copies</button>` : ''}
    ${can(user, 'copies.manage') ? `<button type="button" class="btn btn-secondary" data-labels>${icon('printer')} Print labels</button>` : ''}
  ` : '';
  const studentActions = portal === 'student'
    ? `<button type="button" class="btn btn-primary" data-reserve>${icon('bookmark')} Reserve this book</button>`
    : '';
  actions.innerHTML = `
    <button type="button" class="btn btn-ghost" data-close>Close</button>
    ${staffActions}${studentActions}`;
  modal.root.querySelector('.modal').appendChild(actions);
  actions.querySelector('[data-close]').addEventListener('click', modal.close);

  const editBtn = actions.querySelector('[data-edit]');
  if (editBtn) editBtn.addEventListener('click', () => {
    modal.close();
    window.location.href = pageHref('books.edit', { id: book.id }, { portal: isAdministrator(user) ? 'admin' : 'staff' });
  });
  const addCopiesBtn = actions.querySelector('[data-add-copies]');
  if (addCopiesBtn) addCopiesBtn.addEventListener('click', async () => {
    const result = await promptAddCopies(book, user);
    if (result) {
      modal.close();
      if (onChanged) onChanged();
    }
  });
  const labelsBtn = actions.querySelector('[data-labels]');
  if (labelsBtn) labelsBtn.addEventListener('click', () => openLabelSheet(book, copies));

  const reserveBtn = actions.querySelector('[data-reserve]');
  if (reserveBtn) reserveBtn.addEventListener('click', () => {
    modal.close();
    reserveBook({ bookId, user, onDone: onChanged });
  });

  modal.body.querySelectorAll('[data-copy-id]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const copy = copies.find((c) => c.id === chip.dataset.copyId);
      if (copy) openCopyPanel({ copy, book, shelf, user, portal, onChanged: () => { modal.close(); if (onChanged) onChanged(); } });
    });
  });
}

/** Add physical copies to an existing title. */
export function promptAddCopies(book, user) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
    const modal = openModal({
      title: 'Add copies',
      subtitle: `${book.title} · currently ${num(book.totalCopies)} copies`,
      body: `
        <div class="form-grid">
          <div class="field">
            <label for="add-count">Number of copies</label>
            <input class="input" id="add-count" name="count" type="number" min="1" max="200" value="1" required>
          </div>
          <div class="field">
            <label for="add-condition">Condition</label>
            <select class="select" id="add-condition" name="condition">
              <option value="new">New</option>
              <option value="good" selected>Good</option>
              <option value="fair">Fair</option>
            </select>
          </div>
        </div>
        <div class="alert alert-info">${icon('info')}<div>Each copy receives its own barcode (<span class="mono">TSS-${esc(book.bookCode)}-nn</span>) and QR label.</div></div>`,
      footer: `
        <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-confirm>${icon('plus')} Add copies</button>`,
      onMount: ({ root, close }) => {
        root.querySelector('[data-cancel]').addEventListener('click', () => { finish(null); close(); });
        root.querySelector('[data-confirm]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const count = num(root.querySelector('#add-count').value, 1);
          const condition = root.querySelector('#add-condition').value;
          if (count < 1 || count > 200) { toast('Choose between 1 and 200 copies.', 'error'); return; }
          btn.disabled = true;
          btn.innerHTML = '<span class="spinner"></span> Adding…';
          try {
            const created = await addCopies(book.id, count, user, { condition });
            toast(`${created.length} ${created.length === 1 ? 'copy' : 'copies'} added to “${book.title}”.`, 'success');
            finish(created);
            close();
          } catch (err) {
            btn.disabled = false;
            btn.innerHTML = `${icon('plus')} Add copies`;
            toast(err.message, 'error');
          }
        });
      },
      onClose: () => finish(null)
    });
    return modal;
  });
}

/** Copy actions: label, QR, condition changes. */
export function openCopyPanel({ copy, book, shelf, user, portal, onChanged }) {
  const isStaff = portal === 'staff';
  const modal = openModal({
    title: 'Copy details',
    subtitle: `${book.title} · ${copy.barcode}`,
    body: `
      <div class="row" style="align-items:flex-start;gap:1.25rem;flex-wrap:wrap">
        <div style="flex:none;text-align:center">
          <div class="qr-canvas" style="width:152px;height:152px">${qrSvg(copyPayload(copy.barcode), { size: 140 }) || '<div class="small muted">QR unavailable</div>'}</div>
          <div class="xs muted mt-1">Scan to identify this copy</div>
        </div>
        <div style="flex:1;min-width:200px">
          <dl class="detail-list compact">
            <dt>Barcode</dt><dd class="mono">${esc(copy.barcode)}</dd>
            <dt>Status</dt><dd>${statusBadge(copy.status, 'copy')}</dd>
            <dt>Condition</dt><dd>${esc(copy.condition || '—')}</dd>
            <dt>Shelf</dt><dd>${esc(shelf ? shelfLabel(shelf) : 'Unassigned')}</dd>
            <dt>Acquired</dt><dd>${formatDate(copy.acquisitionDate)}</dd>
            <dt>Notes</dt><dd>${esc(copy.notes || '—')}</dd>
          </dl>
          <div class="barcode-slot mt-2" style="overflow:hidden">${barcodeSvg(copy.barcode, { height: 44, width: 1.5 })}</div>
        </div>
      </div>
      ${isStaff && can(user, 'copies.manage') ? `
        <div class="divider"></div>
        <div class="row wrap" style="gap:.5rem">
          <button type="button" class="btn btn-secondary btn-sm" data-move>${icon('shelves')} Move shelf</button>
          <button type="button" class="btn btn-secondary btn-sm" data-condition>${icon('edit')} Record condition</button>
          <button type="button" class="btn btn-danger-soft btn-sm" data-lost ${copy.status === 'lost' ? 'disabled' : ''}>${icon('alert')} Mark lost</button>
        </div>` : ''}
    `,
    footer: `<button type="button" class="btn btn-ghost" data-close>Close</button>
      <button type="button" class="btn btn-primary" data-print>${icon('printer')} Print label</button>`,
    onMount: ({ root, close }) => {
      root.querySelector('[data-close]').addEventListener('click', close);
      root.querySelector('[data-print]').addEventListener('click', () => {
        openLabelSheet(book, [copy]);
      });
      const lostBtn = root.querySelector('[data-lost]');
      if (lostBtn) lostBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Mark copy as lost?',
          message: `Copy ${copy.barcode} will be removed from circulation and the borrower’s loan closed.`,
          confirmLabel: 'Mark as lost', danger: true
        });
        if (!ok) return;
        try {
          await setCopyCondition({ copyId: copy.id, status: 'lost', note: 'Reported lost by staff.', actor: user });
          toast('Copy recorded as lost.', 'success');
          close();
          if (onChanged) onChanged();
        } catch (err) { toast(err.message, 'error'); }
      });
      const condBtn = root.querySelector('[data-condition]');
      if (condBtn) condBtn.addEventListener('click', () => {
        openConditionDialog({ copy, user, onDone: () => { close(); if (onChanged) onChanged(); } });
      });
      const moveBtn = root.querySelector('[data-move]');
      if (moveBtn) moveBtn.addEventListener('click', () => {
        openMoveShelfDialog({ copy, user, onDone: () => { close(); if (onChanged) onChanged(); } });
      });
    }
  });
  return modal;
}

async function openConditionDialog({ copy, user, onDone }) {
  const shelves = [];
  openModal({
    title: 'Record copy condition',
    body: `
      <div class="field">
        <label for="cond-status">New status</label>
        <select class="select" id="cond-status">
          <option value="available" ${copy.status === 'available' ? 'selected' : ''}>Available</option>
          <option value="damaged" ${copy.status === 'damaged' ? 'selected' : ''}>Damaged</option>
          <option value="repair">Sent for repair</option>
          <option value="lost">Lost</option>
          <option value="withdrawn">Withdrawn from stock</option>
        </select>
      </div>
      <div class="field">
        <label for="cond-note">Note (optional)</label>
        <textarea class="textarea" id="cond-note" rows="3" placeholder="e.g. Water damage to pages 40–72"></textarea>
      </div>
      <div class="alert alert-warn">${icon('alert')}<div>Copies that are lost or damaged are excluded from the available count. Borrowers are notified when their loan is closed by a loss report.</div></div>
      <div class="hidden">${shelves.length}</div>`,
    footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
      <button type="button" class="btn btn-primary" data-save>Save condition</button>`,
    onMount: ({ root, close }) => {
      root.querySelector('[data-cancel]').addEventListener('click', close);
      root.querySelector('[data-save]').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const status = root.querySelector('#cond-status').value;
        const note = root.querySelector('#cond-note').value;
        btn.disabled = true;
        try {
          if (status === 'lost' || (status !== copy.status && status !== 'available' && status !== 'repair' && status !== 'withdrawn')) {
            await setCopyCondition({ copyId: copy.id, status, note, actor: user });
          } else {
            await setCopyCondition({ copyId: copy.id, status, note, actor: user });
          }
          toast('Copy status updated.', 'success');
          close();
          if (onDone) onDone();
        } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
      });
    }
  });
}

async function openMoveShelfDialog({ copy, user, onDone }) {
  const shelves = (await repo.list('shelves', {})).filter((s) => !s.archived);
  openModal({
    title: 'Move copy to another shelf',
    body: `
      <div class="field">
        <label for="move-shelf">Shelf</label>
        <select class="select" id="move-shelf">
          ${selectOptions(shelves.map((s) => ({ value: s.id, label: `${s.name} (${s.code}) · ${s.location}` })), copy.shelfId, { placeholder: 'Choose a shelf' })}
        </select>
      </div>`,
    footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
      <button type="button" class="btn btn-primary" data-save>Move copy</button>`,
    onMount: ({ root, close }) => {
      root.querySelector('[data-cancel]').addEventListener('click', close);
      root.querySelector('[data-save]').addEventListener('click', async (e) => {
        const shelfId = root.querySelector('#move-shelf').value;
        if (!shelfId) { toast('Choose a shelf.', 'error'); return; }
        e.currentTarget.disabled = true;
        try {
          await updateCopy(copy.id, { shelfId }, user);
          toast('Copy moved.', 'success');
          close();
          if (onDone) onDone();
        } catch (err) { toast(err.message, 'error'); e.currentTarget.disabled = false; }
      });
    }
  });
}

/* --------------------------------------------------------- label sheets */
/**
 * Printable label sheet with QR + CODE128 barcode for one or more copies.
 */
export function openLabelSheet(book, copies) {
  if (!copies.length) {
    toast('This title has no copies to label.', 'warn');
    return;
  }
  const modal = openModal({
    title: 'Copy labels',
    subtitle: `${book.title} · ${copies.length} ${copies.length === 1 ? 'label' : 'labels'}`,
    size: 'lg',
    body: `
      <div class="alert alert-info no-print">${icon('printer')}<div>Print on adhesive label sheets. Each label carries the barcode and a QR code that opens the copy record when scanned in the circulation desk.</div></div>
      <div id="label-sheet" class="grid grid-2 mt-2" style="gap:.75rem">
        ${copies.map((copy) => labelMarkup(
          copy,
          book,
          qrSvg(copyPayload(copy.barcode), { size: 96 }),
          barcodeSvg(copy.barcode, { height: 34, width: 1.15, fontSize: 11 })
        )).join('')}
      </div>`,
    footer: `<button type="button" class="btn btn-secondary" data-close>Close</button>
      <button type="button" class="btn btn-primary" data-print>${icon('printer')} Print labels</button>`,
    onMount: ({ root, close }) => {
      root.querySelector('[data-close]').addEventListener('click', close);
      root.querySelector('[data-print]').addEventListener('click', () => {
        printWithHeader(`Copy labels — ${book.title}`, root.querySelector('#label-sheet'));
      });
    }
  });
  return modal;
}

/* ------------------------------------------------------------- scanning */
/**
 * Camera scanner dialog with a manual entry fallback.
 * @param {{onDetect: (result: {barcode: string, raw: string, type: string}) => void, title?: string, hint?: string}} options
 */
export function openScanner({ onDetect, title = 'Scan a book', hint = 'Point the camera at the QR code on the copy label.' }) {
  let stopCamera = null;
  let handled = false;

  const modal = openModal({
    title,
    subtitle: hint,
    body: `
      <div id="scanner-error" class="hidden"></div>
      <div class="scanner-stage" id="scanner-stage">
        <video id="scanner-video" playsinline muted></video>
        <div class="scanner-frame" aria-hidden="true"></div>
        <div class="small" id="scanner-placeholder" style="position:absolute;padding:1rem;text-align:center">
          Starting camera…
        </div>
      </div>
      <div class="row-between mt-2" style="gap:.5rem">
        <span class="small muted" id="scanner-status">Requesting camera permission…</span>
        <button type="button" class="btn btn-secondary btn-sm" id="scanner-stop">Stop camera</button>
      </div>
      <div class="divider"></div>
      <div class="field mb-0">
        <label for="manual-barcode">Or type the barcode manually</label>
        <div class="row" style="gap:.5rem">
          <input class="input grow" id="manual-barcode" placeholder="TSS-FIC-0001-03" autocomplete="off" spellcheck="false">
          <button type="button" class="btn btn-primary" id="manual-submit">Find copy</button>
        </div>
        <div class="hint">The barcode is printed under the QR code on every copy label.</div>
      </div>`,
    footer: `<button type="button" class="btn btn-ghost" data-close>Cancel</button>`,
    onMount: ({ root, close }) => {
      const video = root.querySelector('#scanner-video');
      const placeholder = root.querySelector('#scanner-placeholder');
      const statusEl = root.querySelector('#scanner-status');
      const errorSlot = root.querySelector('#scanner-error');
      const stopBtn = root.querySelector('#scanner-stop');
      const manual = root.querySelector('#manual-barcode');
      const stopAndClose = () => {
        if (stopCamera) { try { stopCamera.stop(); } catch { /* ignore */ } stopCamera = null; }
        close();
      };
      const submitManual = () => {
        const value = manual.value.trim();
        if (!value) { manual.focus(); return; }
        handled = true;
        if (stopCamera) stopCamera.stop();
        close();
        onDetect({ barcode: value.toUpperCase(), raw: value, type: 'manual' });
      };
      manual.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitManual(); } });
      root.querySelector('#manual-submit').addEventListener('click', submitManual);
      root.querySelector('[data-close]').addEventListener('click', stopAndClose);
      stopBtn.addEventListener('click', () => {
        if (stopCamera) { stopCamera.stop(); stopCamera = null; }
        video.style.display = 'none';
        placeholder.style.display = '';
        placeholder.textContent = 'Camera stopped. Use manual entry below.';
        statusEl.textContent = 'Camera stopped.';
        stopBtn.disabled = true;
      });

      if (!isCameraSupported()) {
        placeholder.textContent = 'Camera access is not available in this browser. Type the barcode below.';
        statusEl.textContent = 'Manual entry only.';
        stopBtn.disabled = true;
        return;
      }
      startScanner(video, {
        onStatus: (msg) => { statusEl.textContent = msg; if (placeholder) placeholder.style.display = 'none'; },
        onError: (msg) => {
          placeholder.textContent = 'Camera unavailable — type the barcode instead.';
          placeholder.style.display = '';
          errorSlot.className = 'alert alert-warn mb-2';
          errorSlot.innerHTML = `${icon('alert')}<div>${esc(msg)}</div>`;
          statusEl.textContent = 'Manual entry only.';
          stopBtn.disabled = true;
        },
        onResult: (result) => {
          if (handled) return;
          handled = true;
          if (stopCamera) stopCamera.stop();
          close();
          onDetect(result);
        }
      }).then((handle) => {
        stopCamera = handle;
        if (handled) handle.stop();
      }).catch(() => { /* onError already reported */ });

      modal.onCleanup = stopAndClose;
    },
    onClose: () => {
      if (stopCamera) { try { stopCamera.stop(); } catch { /* ignore */ } stopCamera = null; }
    }
  });
  return modal;
}

/**
 * Look up a copy by barcode and run a callback with the result.
 * Shows a helpful message when the barcode is unknown.
 */
export async function resolveBarcode(barcode) {
  const clean = String(barcode || '').trim().toUpperCase();
  if (!clean) return null;
  const rows = await repo.list('bookCopies', { where: [['barcode', '==', clean]] });
  const copy = rows[0] || null;
  if (!copy) return null;
  const book = await repo.get('books', copy.bookId);
  return { copy, book };
}

/** Small helper for rendering a QR image block inside tables. */
export function qrBlock(text, size = 120) {
  const svg = qrSvg(text, { size });
  return `<div class="qr-canvas" style="width:${size + 16}px;height:${size + 16}px">${svg || '<span class="small muted">QR unavailable</span>'}</div>`;
}
