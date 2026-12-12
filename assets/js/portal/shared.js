/**
 * Shared book components for the offline inventory: plain catalogue tile,
 * book-detail dialog, physical-copy panel and printable labels.
 */
import { repo } from '../core/db.js';
import { icon } from '../core/icons.js';
import {
  openModal, confirmDialog, toast, statusBadge, loadingBlock, avatar,
  selectOptions, printWithHeader
} from '../core/ui.js';
import { barcodeSvg, qrSvg, copyPayload, labelMarkup } from '../core/barcode.js';
import { escapeHtml as esc, formatDate, formatNumber, num, truncate } from '../core/util.js';
import { can, isAdministrator } from '../core/permissions.js';
import { addCopies, updateCopy } from '../services/books.js';
import { pageHref } from './links.js';

/** Flat text tile — the design uses no cover images. */
export function bookCover(book, { className = '' } = {}) {
  const title = esc(truncate(book?.title || 'Untitled', 70));
  return `<div class="book-cover is-plain ${className}">
    <span class="cf-mark">TSS Library</span>
    <span class="cf-title">${title}</span>
  </div>`;
}

export function shelfLabel(shelf) {
  if (!shelf) return 'Unassigned';
  return `${shelf.name} (${shelf.code}) · ${shelf.location}`;
}

function copyStatusTone(status) {
  return { available: 'green', lost: 'red', damaged: 'amber', repair: 'amber', withdrawn: 'default' }[status] || 'default';
}

/** Book details with quantities, shelf location and physical copies. */
export async function openBookDetail({ bookId, user, portal, onChanged }) {
  const modal = openModal({ title: 'Book details', size: 'lg', body: loadingBlock('Loading book…') });
  const isStaff = portal === 'staff';
  let book;
  try {
    book = await repo.get('books', bookId);
  } catch (err) {
    modal.body.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>${esc(err.message)}</div></div>`;
    return;
  }
  if (!book) {
    modal.body.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>This record may have been removed.</div></div>`;
    return;
  }
  const [shelf, copies] = await Promise.all([
    book.shelfId ? repo.get('shelves', book.shelfId) : null,
    repo.list('bookCopies', { where: [['bookId', '==', bookId]] })
  ]);
  const available = copies.filter((copy) => copy.status === 'available');
  const showCopies = isStaff || can(user, 'copies.manage');

  modal.body.innerHTML = `
    <div class="row" style="align-items:flex-start;gap:1.25rem;flex-wrap:wrap">
      <div class="cover-thumb-lg">${bookCover(book)}</div>
      <div style="flex:1;min-width:220px">
        <div class="row wrap" style="gap:.4rem;margin-bottom:.4rem">
          ${statusBadge(book.status || 'active', 'book')}
          <span class="badge ${available.length ? 'badge-green' : 'badge-amber'}">${available.length} available</span>
          ${book.category ? `<span class="badge badge-teal no-dot">${esc(book.category)}</span>` : ''}
        </div>
        <h3 style="font-size:1.2rem;line-height:1.25">${esc(book.title)}</h3>
        <div class="muted" style="margin-top:.15rem">${esc(book.author)}</div>
        <div class="row wrap mt-2" style="gap:.45rem">
          <span class="kv-pill">${icon('barcode')} ${esc(book.bookCode || '—')}</span>
          <span class="kv-pill">${icon('clipboard')} ISBN ${esc(book.isbn || '—')}</span>
          <span class="kv-pill">${icon('books')} ${formatNumber(book.totalCopies)} copies</span>
        </div>
        <p class="small mt-2 mb-0" style="color:var(--ink-600)">${esc(book.description || 'No description has been recorded for this title.')}</p>
      </div>
    </div>
    <div class="divider"></div>
    <dl class="detail-list">
      <dt>Shelf</dt><dd>${esc(shelf ? shelfLabel(shelf) : 'Unassigned')}</dd>
      <dt>Exact location</dt><dd>${esc(book.shelfLocation || (shelf ? shelf.location : 'Not recorded'))}</dd>
      <dt>Subject</dt><dd>${esc(book.subject || '—')}</dd>
      <dt>Category</dt><dd>${esc(book.category || '—')}</dd>
      <dt>Publisher</dt><dd>${esc(book.publisher || '—')}${book.publicationYear ? ` · ${esc(book.publicationYear)}` : ''}</dd>
      <dt>Copies</dt><dd>${formatNumber(book.totalCopies)} total · ${formatNumber(book.availableCopies)} available · ${formatNumber(book.unavailableCopies ?? 0)} unavailable</dd>
    </dl>
    ${showCopies ? `
      <div class="divider"></div>
      <div class="row-between mb-1">
        <h4 style="font-size:.9rem">Physical copies (${copies.length})</h4>
        <span class="small muted">${available.length} available</span>
      </div>
      <div class="copy-grid" id="copy-grid">
        ${copies.map((copy) => `
          <button type="button" class="copy-chip is-${esc(copy.status)}" data-copy-id="${esc(copy.id)}" title="${esc(copy.barcode)} · ${esc(copy.condition)}">
            <span class="cc-code">${esc(copy.barcode.replace(/^TSS-[A-Z0-9]+-/, ''))}</span>
            <span class="cc-status">${esc(copy.status)}</span>
          </button>`).join('') || '<p class="small muted">No copies recorded.</p>'}
      </div>
      <p class="hint mt-1">Select a copy to view its QR label, change its condition or record it as lost.</p>` : ''}
  `;

  modal.root.querySelector('.modal-footer')?.remove();
  const actions = document.createElement('div');
  actions.className = 'modal-footer';
  actions.innerHTML = `
    <button type="button" class="btn btn-ghost" data-close>Close</button>
    ${isStaff && can(user, 'books.edit') ? `<button type="button" class="btn btn-secondary" data-edit>${icon('edit')} Edit title</button>` : ''}
    ${can(user, 'copies.manage') ? `<button type="button" class="btn btn-secondary" data-add-copies>${icon('plus')} Add copies</button>` : ''}
    ${can(user, 'copies.manage') ? `<button type="button" class="btn btn-secondary" data-labels>${icon('printer')} Print labels</button>` : ''}`;
  modal.root.querySelector('.modal').appendChild(actions);
  actions.querySelector('[data-close]').addEventListener('click', modal.close);

  actions.querySelector('[data-edit]')?.addEventListener('click', () => {
    modal.close();
    window.location.href = pageHref('books.edit', { id: book.id }, { portal: isAdministrator(user) ? 'admin' : 'staff' });
  });
  actions.querySelector('[data-add-copies]')?.addEventListener('click', async () => {
    const result = await promptAddCopies(book, user);
    if (result) {
      modal.close();
      if (onChanged) onChanged();
    }
  });
  actions.querySelector('[data-labels]')?.addEventListener('click', () => openLabelSheet(book, copies));

  modal.body.querySelectorAll('[data-copy-id]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const copy = copies.find((item) => item.id === chip.dataset.copyId);
      if (copy) openCopyPanel({ copy, book, shelf, user, onChanged: () => { modal.close(); if (onChanged) onChanged(); } });
    });
  });
}

/** Add physical copies to an existing title. */
export function promptAddCopies(book, user) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
    openModal({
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
  });
}

/** Copy actions: QR label, condition, shelf move and loss. */
export function openCopyPanel({ copy, book, shelf, user, onChanged }) {
  const canManage = can(user, 'copies.manage');
  openModal({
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
            <dt>Status</dt><dd><span class="badge badge-${copyStatusTone(copy.status)}">${esc(copy.status)}</span></dd>
            <dt>Condition</dt><dd>${esc(copy.condition || '—')}</dd>
            <dt>Shelf</dt><dd>${esc(shelf ? shelfLabel(shelf) : 'Unassigned')}</dd>
            <dt>Acquired</dt><dd>${formatDate(copy.acquisitionDate)}</dd>
            <dt>Notes</dt><dd>${esc(copy.notes || '—')}</dd>
          </dl>
          <div class="barcode-slot mt-2" style="overflow:hidden">${barcodeSvg(copy.barcode, { height: 44, width: 1.5 })}</div>
        </div>
      </div>
      ${canManage ? `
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
      root.querySelector('[data-print]').addEventListener('click', () => openLabelSheet(book, [copy]));
      root.querySelector('[data-lost]')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Mark copy as lost?',
          message: `Copy ${copy.barcode} will be recorded as lost and removed from the available count.`,
          confirmLabel: 'Mark as lost', danger: true
        });
        if (!ok) return;
        try {
          await updateCopy(copy.id, { status: 'lost', notes: 'Recorded as lost.' }, user);
          toast('Copy recorded as lost.', 'success');
          close();
          if (onChanged) onChanged();
        } catch (err) { toast(err.message, 'error'); }
      });
      root.querySelector('[data-condition]')?.addEventListener('click', () => {
        openConditionDialog({ copy, user, onDone: () => { close(); if (onChanged) onChanged(); } });
      });
      root.querySelector('[data-move]')?.addEventListener('click', () => {
        openMoveShelfDialog({ copy, user, onDone: () => { close(); if (onChanged) onChanged(); } });
      });
    }
  });
}

function openConditionDialog({ copy, user, onDone }) {
  openModal({
    title: 'Record copy condition',
    body: `
      <div class="field">
        <label for="cond-status">Inventory status</label>
        <select class="select" id="cond-status">
          <option value="available" ${copy.status === 'available' ? 'selected' : ''}>Available</option>
          <option value="damaged" ${copy.status === 'damaged' ? 'selected' : ''}>Damaged</option>
          <option value="repair" ${copy.status === 'repair' ? 'selected' : ''}>Sent for repair</option>
          <option value="lost" ${copy.status === 'lost' ? 'selected' : ''}>Lost</option>
          <option value="withdrawn" ${copy.status === 'withdrawn' ? 'selected' : ''}>Withdrawn from stock</option>
        </select>
      </div>
      <div class="field">
        <label for="cond-note">Note (optional)</label>
        <textarea class="textarea" id="cond-note" rows="3" placeholder="e.g. Water damage to pages 40–72"></textarea>
      </div>
      <div class="alert alert-warn">${icon('alert')}<div>Copies marked lost, damaged, in repair or withdrawn are excluded from the available count.</div></div>`,
    footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
      <button type="button" class="btn btn-primary" data-save>Save condition</button>`,
    onMount: ({ root, close }) => {
      root.querySelector('[data-cancel]').addEventListener('click', close);
      root.querySelector('[data-save]').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const status = root.querySelector('#cond-status').value;
        const notes = root.querySelector('#cond-note').value.trim();
        btn.disabled = true;
        try {
          await updateCopy(copy.id, { status, ...(notes ? { notes } : {}) }, user);
          toast('Copy status updated.', 'success');
          close();
          if (onDone) onDone();
        } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
      });
    }
  });
}

async function openMoveShelfDialog({ copy, user, onDone }) {
  const shelves = (await repo.list('shelves', {})).filter((shelf) => !shelf.archived);
  openModal({
    title: 'Move copy to another shelf',
    body: `
      <div class="field">
        <label for="move-shelf">Shelf</label>
        <select class="select" id="move-shelf">
          ${selectOptions(shelves.map((shelf) => ({ value: shelf.id, label: `${shelf.name} (${shelf.code}) · ${shelf.location}` })), copy.shelfId, { placeholder: 'Choose a shelf' })}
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

/** Printable label sheet with QR + CODE128 barcode for one or more copies. */
export function openLabelSheet(book, copies) {
  if (!copies.length) {
    toast('This title has no copies to label.', 'warn');
    return;
  }
  openModal({
    title: 'Copy labels',
    subtitle: `${book.title} · ${copies.length} ${copies.length === 1 ? 'label' : 'labels'}`,
    size: 'lg',
    body: `
      <div class="alert alert-info no-print">${icon('printer')}<div>Print on adhesive label sheets. Each label carries the barcode and a QR code for identifying the physical copy.</div></div>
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
}

/* Keep the avatar helper available to shared consumers. */
export { avatar };
