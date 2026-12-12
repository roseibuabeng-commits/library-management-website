/**
 * Digital Library (staff) — upload approved PDFs, publish, control downloads.
 */
import { icon } from '../../core/icons.js';
import {
  openModal, confirmDialog, toast, validateForm, setButtonLoading, badge, emptyState
} from '../../core/ui.js';
import { escapeHtml as esc, debounce, formatBytes, formatDate, num, now } from '../../core/util.js';
import { can } from '../../core/permissions.js';
import {
  listResources, filterResources, resourceFacets, createResource, updateResource,
  setPublished, deleteResource, openResource, DIGITAL_CATEGORIES
} from '../../services/digital.js';
import { getSettings, policyFromSettings } from '../../services/settings.js';
import { isPdf, uploadPdf, deleteStoredFile } from '../../services/storage.js';
import { runProtectedChange, askChangeReason } from '../../portal/approval.js';
import { approvalNeeded, submitChange } from '../../services/approvals.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Digital Library';
export const permission = 'digital.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const canManage = can(user, 'digital.manage');
  const settings = await getSettings();
  const policy = policyFromSettings(settings);
  const resources = await listResources();
  const facets = resourceFacets(resources);
  const state = { q: '', category: '', subject: '', access: '', published: 'all' };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Digital library</h1>
        <p>${resources.filter((r) => r.published).length} published resources · ${num(resources.reduce((s, r) => s + num(r.downloads), 0))} downloads · ${formatBytes(resources.reduce((s, r) => s + num(r.fileSize), 0))} stored.</p>
      </div>
      ${canManage ? `<div class="actions"><button type="button" class="btn btn-primary" id="upload-resource">${icon('upload')} Upload PDF</button></div>` : ''}
    </div>

    <div class="alert alert-info mb-3">
      ${icon('shield')}
      <div>PDFs are stored privately. Students only see <strong>published</strong> resources, and downloads can be disabled per resource. The limit per file is ${policy.digitalMaxFileSizeMb} MB.</div>
    </div>

    <div class="card mb-3">
      <div class="card-body">
        <div class="toolbar">
          <div class="search-input grow">
            ${icon('search')}
            <input class="input" id="dig-search" placeholder="Search digital resources…" aria-label="Search digital resources">
          </div>
          <div class="filters">
            <select class="select" id="dig-category" aria-label="Filter by category">
              <option value="">All categories</option>
              ${facets.categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
            </select>
            <select class="select" id="dig-subject" aria-label="Filter by subject">
              <option value="">All subjects</option>
              ${facets.subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
            </select>
            <select class="select" id="dig-access" aria-label="Filter by access">
              <option value="">Any access</option>
              <option value="downloadable">Download allowed</option>
              <option value="view-only">View only</option>
            </select>
            <select class="select" id="dig-published" aria-label="Filter by publication state">
              <option value="all">All resources</option>
              <option value="published">Published</option>
              <option value="draft">Drafts</option>
            </select>
          </div>
        </div>
      </div>
    </div>

    <div id="dig-grid" class="grid grid-3"></div>
  `;

  const grid = container.querySelector('#dig-grid');

  function currentRows() {
    let rows = filterResources(resources, state);
    if (state.published === 'published') rows = rows.filter((r) => r.published);
    if (state.published === 'draft') rows = rows.filter((r) => !r.published);
    return rows;
  }

  function renderGrid() {
    const rows = currentRows();
    if (!rows.length) {
      grid.className = '';
      grid.innerHTML = emptyState({
        iconName: 'fileText',
        title: resources.length ? 'No resources match these filters' : 'No digital resources yet',
        message: resources.length
          ? 'Clear the filters to see all uploaded material.'
          : 'Upload approved study guides, past questions and handbooks as PDF files.',
        action: canManage ? '<button type="button" class="btn btn-primary" id="upload-empty">Upload the first PDF</button>' : ''
      });
      grid.querySelector('#upload-empty')?.addEventListener('click', openUpload);
      return;
    }
    grid.className = 'grid grid-3';
    grid.innerHTML = rows.map((resource) => `
      <div class="resource-card" data-resource="${esc(resource.id)}">
        <div class="rc-top">
          <div class="pdf-icon">PDF</div>
          <div style="min-width:0;flex:1">
            <h3>${esc(resource.title)}</h3>
            <div class="rc-meta">${esc(resource.category)} · ${esc(resource.subject || 'General')}</div>
          </div>
          ${resource.published ? badge('Published', 'green') : badge('Draft', 'default')}
        </div>
        <p class="small clamp-2" style="color:var(--ink-600);margin:0">${esc(resource.description || 'No description provided.')}</p>
        <div class="row wrap small muted" style="gap:.6rem">
          <span>${icon('eye', { size: 14 })} ${num(resource.views)} views</span>
          <span>${icon('download', { size: 14 })} ${num(resource.downloads)} downloads</span>
          <span>${num(resource.fileSize) ? formatBytes(resource.fileSize) : 'file pending'}</span>
        </div>
        <div class="row-between" style="margin-top:auto;gap:.4rem;flex-wrap:wrap">
          <span class="xs muted">${esc(formatDate(resource.uploadedAt))} · ${esc(resource.uploadedByName || '')}</span>
          <div class="row" style="gap:.2rem">
            <button type="button" class="btn btn-secondary btn-sm" data-open="${esc(resource.id)}">${icon('eye')} Open</button>
            ${canManage ? `<button type="button" class="btn-icon" data-edit="${esc(resource.id)}" title="Edit resource" aria-label="Edit ${esc(resource.title)}">${icon('edit')}</button>` : ''}
          </div>
        </div>
        ${canManage ? `
          <div class="row wrap" style="gap:.35rem;border-top:1px solid var(--border);padding-top:.6rem">
            <button type="button" class="btn btn-ghost btn-sm" data-toggle="${esc(resource.id)}">${icon(resource.published ? 'eyeOff' : 'checkCircle')} ${resource.published ? 'Unpublish' : 'Publish'}</button>
            <button type="button" class="btn btn-ghost btn-sm" data-access="${esc(resource.id)}">${icon(resource.allowDownload ? 'lock' : 'unlock')} ${resource.allowDownload ? 'Downloads on' : 'Downloads off'}</button>
            <button type="button" class="btn btn-ghost btn-sm text-red" data-delete="${esc(resource.id)}">${icon('trash')} Delete</button>
          </div>` : ''}
      </div>`).join('');

    grid.querySelectorAll('[data-open]').forEach((btn) => btn.addEventListener('click', () => viewResource(rows.find((r) => r.id === btn.dataset.open), false)));
    grid.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => openUpload(rows.find((r) => r.id === btn.dataset.edit))));
    grid.querySelectorAll('[data-toggle]').forEach((btn) => btn.addEventListener('click', async (e) => {
      const resource = rows.find((r) => r.id === btn.dataset.toggle);
      setButtonLoading(e.currentTarget, true, 'Saving…');
      try {
        const run = await runProtectedChange({
          user, key: 'digital', type: 'digital.update', targetId: resource.id, targetLabel: resource.title,
          before: resource, proposed: { patch: { published: !resource.published } },
          direct: () => setPublished(resource.id, !resource.published, user),
          successMessage: resource.published ? 'Resource unpublished and hidden from students.' : 'Resource published to the student portal.'
        });
        if (run.status !== 'cancelled') ctx.refresh();
      } catch (err) { toast(err.message, 'error'); setButtonLoading(e.currentTarget, false); }
    }));
    grid.querySelectorAll('[data-access]').forEach((btn) => btn.addEventListener('click', async () => {
      const resource = rows.find((r) => r.id === btn.dataset.access);
      try {
        const run = await runProtectedChange({
          user, key: 'digital', type: 'digital.update', targetId: resource.id, targetLabel: resource.title,
          before: resource, proposed: { patch: { allowDownload: !resource.allowDownload } },
          direct: () => updateResource(resource.id, { allowDownload: !resource.allowDownload }, user),
          successMessage: resource.allowDownload ? 'Downloads disabled for this resource.' : 'Downloads enabled.'
        });
        if (run.status !== 'cancelled') ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
    }));
    grid.querySelectorAll('[data-delete]').forEach((btn) => btn.addEventListener('click', async () => {
      const resource = rows.find((r) => r.id === btn.dataset.delete);
      const ok = await confirmDialog({
        title: 'Delete this resource?',
        message: `“${resource.title}” and its PDF will be permanently removed. This cannot be undone.`,
        confirmLabel: 'Delete resource', danger: true
      });
      if (!ok) return;
      try {
        const run = await runProtectedChange({
          user, key: 'digital', type: 'digital.delete', targetId: resource.id, targetLabel: resource.title,
          before: resource, proposed: { delete: true },
          direct: () => deleteResource(resource.id, user), successMessage: 'Resource deleted.'
        });
        if (run.status !== 'cancelled') ctx.refresh();
      } catch (err) { toast(err.message, 'error'); }
    }));
  }

  /** Viewer with embedded PDF and a download button when permitted. */
  async function viewResource(resource, download) {
    if (!resource) return;
    const modal = openModal({
      title: resource.title,
      subtitle: `${resource.category} · ${resource.subject}`,
      size: 'xl',
      body: '<div class="loading-block"><span class="spinner spinner-dark"></span>Preparing document…</div>',
      footer: `<a class="btn btn-secondary" href="${pageHref('digital')}" data-close>Close</a>`
    });
    try {
      const url = await openResource(resource, { download });
      if (download) {
        const a = document.createElement('a');
        a.href = url;
        a.download = resource.fileName || `${resource.title}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        modal.close();
        toast('Download started.', 'success');
        return;
      }
      modal.body.innerHTML = `
        <div class="alert alert-info mb-2">${icon('fileText')}<div>${esc(resource.description || '')}</div></div>
        <iframe class="pdf-viewer" src="${esc(url)}" title="${esc(resource.title)}"></iframe>`;
      const footer = modal.root.querySelector('.modal-footer');
      if (footer) {
        footer.innerHTML = `
          <a class="btn btn-secondary" href="#" data-close>Close</a>
          ${resource.allowDownload ? `<button type="button" class="btn btn-primary" data-download>${icon('download')} Download PDF</button>` : '<span class="small muted">Downloads are disabled for this resource.</span>'}`;
        footer.querySelector('[data-download]')?.addEventListener('click', async () => {
          const blobUrl = await openResource(resource, { download: true });
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = resource.fileName || `${resource.title}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          toast('Download started.', 'success');
        });
        footer.querySelectorAll('[data-close], a[data-close]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); modal.close(); }));
      }
    } catch (err) {
      modal.body.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>${esc(err.message)}</div></div>`;
    }
  }

  function openUpload(existing = null) {
    const isEdit = Boolean(existing);
    openModal({
      title: isEdit ? 'Edit digital resource' : 'Upload a digital resource',
      subtitle: isEdit ? existing.title : `PDF only · up to ${policy.digitalMaxFileSizeMb} MB`,
      size: 'lg',
      body: `
        <form id="digital-form" novalidate>
          <div class="form-grid">
            <div class="field span-2">
              <label for="dig-title">Title <span class="text-red">*</span></label>
              <input class="input" id="dig-title" name="title" required maxlength="140" value="${esc(existing?.title || '')}">
            </div>
            <div class="field">
              <label for="dig-form-category">Category</label>
              <select class="select" id="dig-form-category" name="category">
                ${DIGITAL_CATEGORIES.map((c) => `<option value="${esc(c)}" ${existing?.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="dig-form-subject">Subject</label>
              <input class="input" id="dig-form-subject" name="subject" maxlength="80" value="${esc(existing?.subject || '')}" placeholder="e.g. Mathematics">
            </div>
            <div class="field span-2">
              <label for="dig-description">Description</label>
              <textarea class="textarea" id="dig-description" name="description" rows="3" maxlength="600">${esc(existing?.description || '')}</textarea>
            </div>
            ${isEdit ? '' : `
            <div class="field span-2">
              <label for="dig-file">PDF file <span class="text-red">*</span></label>
              <input class="input" id="dig-file" name="file" type="file" accept="application/pdf,.pdf" required>
              <span class="hint">Only PDF files up to ${policy.digitalMaxFileSizeMb} MB are accepted.</span>
            </div>`}
          </div>
          <label class="checkbox mb-1"><input type="checkbox" name="published" ${existing ? (existing.published ? 'checked' : '') : 'checked'}> <span>Publish to the student portal immediately</span></label>
          <label class="checkbox"><input type="checkbox" name="allowDownload" ${existing ? (existing.allowDownload ? 'checked' : '') : (policy.digitalAllowDownloadDefault ? 'checked' : '')}> <span>Allow students to download this PDF (otherwise view only)</span></label>
        </form>`,
      footer: `<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-save>${icon(isEdit ? 'save' : 'upload')} ${isEdit ? 'Save changes' : 'Upload & save'}</button>`,
      onMount: ({ root, close }) => {
        const form = root.querySelector('#digital-form');
        root.querySelector('[data-cancel]').addEventListener('click', close);
        root.querySelector('[data-save]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const { valid, values } = validateForm(form, {
            title: { required: true, min: 3, label: 'Title' },
            description: { max: 600, label: 'Description' }
          });
          if (!valid) return;
          const file = form.elements.file?.files?.[0] || null;
          if (!isEdit && !file) { toast('Choose a PDF file to upload.', 'error'); return; }
          if (file && !isPdf(file)) { toast('Digital resources must be PDF files.', 'error'); return; }
          setButtonLoading(btn, true, isEdit ? 'Saving…' : 'Uploading…');
          try {
            const patch = {
              title: values.title, description: values.description, category: values.category,
              subject: values.subject, published: Boolean(values.published), allowDownload: Boolean(values.allowDownload)
            };
            if (isEdit) {
              const run = await runProtectedChange({
                user, key: 'digital', type: 'digital.update', targetId: existing.id, targetLabel: values.title,
                before: existing, proposed: { patch },
                direct: () => updateResource(existing.id, patch, user), successMessage: 'Resource updated.'
              });
              if (run.status === 'cancelled') { setButtonLoading(btn, false); return; }
            } else if (await approvalNeeded(user, 'digital')) {
              // The PDF is uploaded first so the reviewer sees the real file; the
              // catalogue record waits for approval in the Approval Centre.
              const resourceId = `dig_${now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
              const uploaded = await uploadPdf(file, { maxMb: policy.digitalMaxFileSizeMb, resourceId });
              const reason = await askChangeReason({ title: 'Upload digital resource', message: 'The PDF is stored; an administrator must approve publishing the record.' });
              if (!reason) {
                await deleteStoredFile(uploaded.storagePath).catch(() => {});
                setButtonLoading(btn, false);
                return;
              }
              await submitChange({
                type: 'digital.create',
                targetLabel: values.title,
                proposed: {
                  resource: {
                    id: resourceId, ...patch, storagePath: uploaded.storagePath,
                    fileName: uploaded.fileName, fileSize: uploaded.fileSize
                  }
                },
                reason,
                actor: user
              });
              toast('Digital resource submitted for approval.', 'info');
            } else {
              await createResource({ ...patch, file }, user);
              toast('Resource uploaded.', 'success');
            }
            close();
            ctx.refresh();
          } catch (err) {
            toast(err.message, 'error');
            setButtonLoading(btn, false);
          }
        });
      }
    });
  }

  const bind = (sel, key, extra) => container.querySelector(sel).addEventListener(extra || 'change', (e) => {
    state[key] = e.target.value;
    renderGrid();
  });
  container.querySelector('#dig-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value;
    renderGrid();
  }, 200));
  bind('#dig-category', 'category');
  bind('#dig-subject', 'subject');
  bind('#dig-access', 'access');
  bind('#dig-published', 'published');
  container.querySelector('#upload-resource')?.addEventListener('click', () => openUpload());

  renderGrid();
}
