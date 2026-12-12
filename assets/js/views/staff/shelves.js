/**
 * Library shelves — physical locations, capacity and copy counts.
 */
import { icon } from '../../core/icons.js';
import { repo } from '../../core/db.js';
import {
  openModal, confirmDialog, toast, validateForm, setButtonLoading, statusBadge, emptyState
} from '../../core/ui.js';
import { escapeHtml as esc, formatNumber, num, percent } from '../../core/util.js';
import { can } from '../../core/permissions.js';
import { listShelves, createShelf, updateShelf, archiveShelf, restoreShelf, DEFAULT_SHELF_TEMPLATES } from '../../services/shelves.js';
import { runProtectedChange, askChangeReason } from '../../portal/approval.js';
import { approvalNeeded, submitChange } from '../../services/approvals.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Library Shelves';
export const permission = 'shelves.manage';

export async function render(container, ctx) {
  const user = ctx.user;
  const canManage = can(user, 'shelves.manage');
  const [shelves, copies, books] = await Promise.all([
    listShelves(),
    repo.list('bookCopies', {}),
    repo.list('books', {})
  ]);

  const usage = new Map();
  for (const copy of copies) usage.set(copy.shelfId, (usage.get(copy.shelfId) || 0) + 1);
  const titleCounts = new Map();
  for (const book of books) {
    if (book.status === 'archived') continue;
    titleCounts.set(book.shelfId, (titleCounts.get(book.shelfId) || 0) + 1);
  }
  const active = shelves.filter((s) => !s.archived);
  const archived = shelves.filter((s) => s.archived);
  const totalCapacity = active.reduce((sum, s) => sum + num(s.capacity), 0);
  const totalCopies = active.reduce((sum, s) => sum + (usage.get(s.id) || 0), 0);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Library shelves</h1>
        <p>${active.length} active ${active.length === 1 ? 'shelf' : 'shelves'} · ${formatNumber(totalCopies)} of ${formatNumber(totalCapacity)} shelf spaces used (${percent(totalCopies, totalCapacity)}%).</p>
      </div>
      <div class="actions">
        ${canManage ? `<button type="button" class="btn btn-primary" id="add-shelf">${icon('plus')} New shelf</button>` : ''}
      </div>
    </div>

    <div class="alert alert-info mb-3">
      ${icon('info')}
      <div>The shelf location shown here is displayed to students when they search the catalogue, so keep the location text specific: <strong>Bay C · Shelves 1–4</strong>.</div>
    </div>

    <div class="card section">
      <div class="card-header">
        <h2>Active shelves</h2>
        <span class="small muted">${active.length} shelves</span>
      </div>
      <div class="card-body tight">
        ${active.length ? `
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Shelf</th><th>Code</th><th>Location</th><th>Titles</th>
                <th style="min-width:170px">Copies / capacity</th><th class="actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${active.map((shelf) => {
                const used = usage.get(shelf.id) || 0;
                const pct = percent(used, shelf.capacity);
                return `
                  <tr>
                    <td>
                      <span class="row-title">${esc(shelf.name)}</span>
                      <span class="row-sub">${esc(shelf.description || '—')}</span>
                    </td>
                    <td><span class="badge badge-teal no-dot mono">${esc(shelf.code)}</span></td>
                    <td class="small">${esc(shelf.location)}</td>
                    <td class="num">${formatNumber(titleCounts.get(shelf.id) || 0)}</td>
                    <td>
                      <div class="row-between small" style="margin-bottom:.2rem">
                        <span>${formatNumber(used)} / ${formatNumber(shelf.capacity)}</span>
                        <span class="${pct > 90 ? 'text-red' : pct > 75 ? 'text-amber' : 'muted'}">${pct}%</span>
                      </div>
                      <div class="progress ${pct > 90 ? 'is-danger' : pct > 75 ? 'is-warn' : ''}"><span style="width:${Math.min(100, pct)}%"></span></div>
                    </td>
                    <td class="actions">
                      <div class="row" style="justify-content:flex-end;gap:.25rem">
                        <button type="button" class="btn-icon" data-view="${esc(shelf.id)}" title="View copies on this shelf" aria-label="View copies on ${esc(shelf.name)}">${icon('eye')}</button>
                        ${canManage ? `<button type="button" class="btn-icon" data-edit="${esc(shelf.id)}" title="Edit shelf" aria-label="Edit ${esc(shelf.name)}">${icon('edit')}</button>` : ''}
                        ${canManage ? `<button type="button" class="btn-icon" data-archive="${esc(shelf.id)}" title="Archive shelf" aria-label="Archive ${esc(shelf.name)}">${icon('archive')}</button>` : ''}
                      </div>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : emptyState({
          iconName: 'shelves', title: 'No shelves yet',
          message: 'Create the shelves used in the library so copies can be located quickly.',
          action: canManage ? '<button type="button" class="btn btn-primary" id="add-shelf-empty">Create the standard shelves</button>' : ''
        })}
      </div>
    </div>

    ${archived.length ? `
      <div class="card">
        <div class="card-header"><h2>Archived shelves</h2><span class="small muted">${archived.length}</span></div>
        <div class="card-body tight">
          <div class="table-wrap">
            <table class="table table-compact">
              <thead><tr><th>Shelf</th><th>Code</th><th>Location</th><th>Status</th><th class="actions">Actions</th></tr></thead>
              <tbody>
                ${archived.map((shelf) => `
                  <tr>
                    <td class="strong">${esc(shelf.name)}</td>
                    <td class="mono small">${esc(shelf.code)}</td>
                    <td class="small muted">${esc(shelf.location)}</td>
                    <td>${statusBadge('archived', 'book')}</td>
                    <td class="actions"><button type="button" class="btn btn-secondary btn-sm" data-restore="${esc(shelf.id)}">${icon('undo')} Restore</button></td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>` : ''}
  `;

  function openShelfForm(shelf = null) {
    const modal = openModal({
      title: shelf ? 'Edit shelf' : 'New shelf',
      subtitle: shelf ? `${shelf.name} (${shelf.code})` : 'Shelves group copies by collection area.',
      body: `
        <form id="shelf-form" novalidate>
          <div class="form-grid">
            <div class="field">
              <label for="shelf-name">Shelf name <span class="text-red">*</span></label>
              <input class="input" id="shelf-name" name="name" required maxlength="60" value="${esc(shelf?.name || '')}" placeholder="e.g. Fiction">
            </div>
            <div class="field">
              <label for="shelf-code">Shelf code <span class="text-red">*</span></label>
              <input class="input mono" id="shelf-code" name="code" required maxlength="5" value="${esc(shelf?.code || '')}" placeholder="e.g. FIC" style="text-transform:uppercase">
              <span class="hint">2–5 letters. Used in book codes and barcodes.</span>
            </div>
            <div class="field span-2">
              <label for="shelf-location">Location in the library <span class="text-red">*</span></label>
              <input class="input" id="shelf-location" name="location" required maxlength="90" value="${esc(shelf?.location || '')}" placeholder="e.g. Bay B · Shelves 1–6">
            </div>
            <div class="field">
              <label for="shelf-capacity">Capacity (copies)</label>
              <input class="input" id="shelf-capacity" name="capacity" type="number" min="1" max="5000" value="${shelf?.capacity || 200}">
            </div>
            <div class="field span-2">
              <label for="shelf-description">Description</label>
              <textarea class="textarea" id="shelf-description" name="description" rows="2" maxlength="240">${esc(shelf?.description || '')}</textarea>
            </div>
          </div>
        </form>`,
      footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-save>${icon('save')} ${shelf ? 'Save changes' : 'Create shelf'}</button>`,
      onMount: ({ root, close }) => {
        const form = root.querySelector('#shelf-form');
        root.querySelector('[data-cancel]').addEventListener('click', close);
        root.querySelector('[data-save]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const { valid, values } = validateForm(form, {
            name: { required: true, min: 2, label: 'Shelf name' },
            code: { required: true, pattern: /^[A-Za-z]{2,5}$/, message: 'Shelf code must be 2–5 letters.', label: 'Shelf code' },
            location: { required: true, label: 'Location' }
          });
          if (!valid) return;
          setButtonLoading(btn, true, 'Saving…');
          try {
            const run = shelf
              ? await runProtectedChange({
                  user: ctx.user, key: 'shelfMove', type: 'shelf.update', targetId: shelf.id,
                  targetLabel: values.name, before: shelf, proposed: { patch: values },
                  direct: () => updateShelf(shelf.id, values, ctx.user), successMessage: 'Shelf updated.'
                })
              : await runProtectedChange({
                  user: ctx.user, key: 'shelfMove', type: 'shelf.create',
                  targetLabel: values.name, proposed: { shelf: values },
                  direct: () => createShelf(values, ctx.user), successMessage: 'Shelf created.'
                });
            if (run.status !== 'cancelled') { close(); ctx.refresh(); }
          } catch (err) {
            toast(err.message, 'error');
            setButtonLoading(btn, false);
          }
        });
      }
    });
    return modal;
  }

  container.querySelector('#add-shelf')?.addEventListener('click', () => openShelfForm());
  container.querySelector('#add-shelf-empty')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Create the standard shelves?',
      message: 'This adds the nine shelves used at TSS: Atlas, Fiction, Dictionaries, Newspapers, Science, Mathematics, English and Literature, Reference Materials and General Reading.',
      confirmLabel: 'Create shelves'
    });
    if (!ok) return;
    try {
      const gated = await approvalNeeded(ctx.user, 'shelfMove');
      const reason = gated ? await askChangeReason({ title: 'Create the standard shelves', message: 'One request per shelf will be sent to the Approval Centre.' }) : '';
      if (gated && !reason) return;
      for (const shelf of DEFAULT_SHELF_TEMPLATES) {
        const payload = { ...shelf, capacity: 200, description: '' };
        if (gated) {
          await submitChange({
            type: 'shelf.create', targetLabel: payload.name, proposed: { shelf: payload },
            reason, actor: ctx.user
          });
        } else {
          await createShelf(payload, ctx.user);
        }
      }
      toast(gated ? 'Shelves submitted for approval.' : 'Standard shelves created.', gated ? 'info' : 'success');
      ctx.refresh();
    } catch (err) { toast(err.message, 'error'); }
  });

  container.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => {
    openShelfForm(shelves.find((s) => s.id === btn.dataset.edit));
  }));

  container.querySelectorAll('[data-archive]').forEach((btn) => btn.addEventListener('click', async () => {
    const shelf = shelves.find((s) => s.id === btn.dataset.archive);
    const ok = await confirmDialog({
      title: 'Archive this shelf?',
      message: `“${shelf.name}” will be hidden from new assignments. Shelves that still hold copies cannot be archived.`,
      confirmLabel: 'Archive shelf'
    });
    if (!ok) return;
    try {
      const run = await runProtectedChange({
        user: ctx.user, key: 'shelfMove', type: 'shelf.archive', targetId: shelf.id,
        targetLabel: shelf.name, before: shelf, proposed: { status: 'archived' },
        direct: () => archiveShelf(shelf.id, ctx.user), successMessage: 'Shelf archived.'
      });
      if (run.status !== 'cancelled') ctx.refresh();
    } catch (err) { toast(err.message, 'error'); }
  }));

  container.querySelectorAll('[data-restore]').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      const shelf = shelves.find((s) => s.id === btn.dataset.restore);
      const run = await runProtectedChange({
        user: ctx.user, key: 'shelfMove', type: 'shelf.update', targetId: btn.dataset.restore,
        targetLabel: shelf ? shelf.name : 'Shelf', before: shelf, proposed: { status: 'active' },
        direct: () => restoreShelf(btn.dataset.restore, ctx.user), successMessage: 'Shelf restored.'
      });
      if (run.status !== 'cancelled') ctx.refresh();
    } catch (err) { toast(err.message, 'error'); }
  }));

  container.querySelectorAll('[data-view]').forEach((btn) => btn.addEventListener('click', async () => {
    const shelf = shelves.find((s) => s.id === btn.dataset.view);
    const shelfCopies = copies.filter((c) => c.shelfId === shelf.id);
    const byBook = new Map();
    for (const copy of shelfCopies) {
      if (!byBook.has(copy.bookId)) {
        byBook.set(copy.bookId, { title: copy.bookTitle, total: 0, available: 0 });
      }
      const entry = byBook.get(copy.bookId);
      entry.total += 1;
      if (copy.status === 'available') entry.available += 1;
    }
    openModal({
      title: shelf.name,
      subtitle: `${shelf.code} · ${shelf.location}`,
      size: 'lg',
      body: byBook.size ? `
        <div class="table-wrap">
          <table class="table table-compact">
            <thead><tr><th>Title</th><th class="num">Copies</th><th class="num">Available</th></tr></thead>
            <tbody>
              ${Array.from(byBook.entries()).map(([bookId, entry]) => `
                <tr>
                  <td><a href="${pageHref('books')}">${esc(entry.title)}</a></td>
                  <td class="num">${entry.total}</td>
                  <td class="num">${entry.available}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <p class="hint mt-2">${shelfCopies.length} copies on this shelf · ${titleCounts.get(shelf.id) || 0} titles catalogued there.</p>`
        : emptyState({ iconName: 'shelves', title: 'No copies on this shelf', message: 'Assign copies to this shelf when adding books.' }),
      footer: `<a class="btn btn-secondary" href="${pageHref('books')}">Open collection</a>
        <button type="button" class="btn btn-primary" data-close>Close</button>`,
      onMount: ({ root, close }) => root.querySelector('[data-close]').addEventListener('click', close)
    });
  }));
}
