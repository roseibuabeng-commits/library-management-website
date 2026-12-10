/**
 * Student digital library — approved, published PDF material only.
 */
import { icon } from '../../core/icons.js';
import { openModal, emptyState, badge, toast } from '../../core/ui.js';
import { debounce, escapeHtml as esc, formatBytes, formatDate, num } from '../../core/util.js';
import { listResources, filterResources, resourceFacets, openResource } from '../../services/digital.js';

export const title = 'Digital Library';
export const permission = 'digital.view';

export async function render(container, ctx) {
  const resources = await listResources({ publishedOnly: true });
  const facets = resourceFacets(resources);
  const state = { q: '', category: '', subject: '' };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Digital library</h1>
        <p>${resources.length} approved study resources. Open a document to read it in the browser${resources.some((r) => r.allowDownload) ? ' or download it where permitted' : ''}.</p>
      </div>
    </div>

    <div class="card mb-3">
      <div class="card-body">
        <div class="toolbar">
          <div class="search-input grow">
            ${icon('search')}
            <input class="input" id="dig-search" placeholder="Search by title or subject…" aria-label="Search digital resources">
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
          </div>
        </div>
      </div>
    </div>

    <div id="dig-grid" class="grid grid-3"></div>
  `;

  const grid = container.querySelector('#dig-grid');

  function renderGrid() {
    const rows = filterResources(resources, state);
    if (!rows.length) {
      grid.className = '';
      grid.innerHTML = emptyState({
        iconName: 'fileText',
        title: resources.length ? 'No resources match your search' : 'No digital resources yet',
        message: resources.length
          ? 'Try a different subject or clear the filters.'
          : 'Approved study material will appear here once the library publishes it.'
      });
      return;
    }
    grid.className = 'grid grid-3';
    grid.innerHTML = rows.map((resource) => `
      <div class="resource-card">
        <div class="rc-top">
          <div class="pdf-icon">PDF</div>
          <div style="min-width:0;flex:1">
            <h3>${esc(resource.title)}</h3>
            <div class="rc-meta">${esc(resource.category)} · ${esc(resource.subject || 'General')}</div>
          </div>
        </div>
        <p class="small clamp-3" style="color:var(--ink-600);margin:0">${esc(resource.description || '')}</p>
        <div class="row wrap xs muted" style="gap:.6rem">
          <span>${num(resource.fileSize) ? formatBytes(resource.fileSize) : 'PDF'}</span>
          <span>${esc(formatDate(resource.uploadedAt))}</span>
          <span>${resource.allowDownload ? badge('Download allowed', 'teal') : badge('View only', 'default')}</span>
        </div>
        <button type="button" class="btn btn-teal btn-block" data-open="${esc(resource.id)}">${icon('bookOpen')} Read document</button>
      </div>`).join('');

    grid.querySelectorAll('[data-open]').forEach((btn) => btn.addEventListener('click', () => {
      viewResource(rows.find((r) => r.id === btn.dataset.open));
    }));
  }

  async function viewResource(resource) {
    if (!resource) return;
    const modal = openModal({
      title: resource.title,
      subtitle: `${resource.category} · ${resource.subject}`,
      size: 'xl',
      body: '<div class="loading-block"><span class="spinner spinner-dark"></span>Opening document…</div>',
      footer: '<button type="button" class="btn btn-secondary" data-close>Close</button>'
    });
    const footer = modal.root.querySelector('.modal-footer');
    const closeBtn = footer.querySelector('[data-close]');
    if (closeBtn) closeBtn.addEventListener('click', modal.close);
    try {
      const url = await openResource(resource);
      modal.body.innerHTML = `
        ${resource.description ? `<p class="small muted">${esc(resource.description)}</p>` : ''}
        <iframe class="pdf-viewer" src="${esc(url)}" title="${esc(resource.title)}"></iframe>
        ${!resource.allowDownload ? '<p class="hint mt-1">This document is view-only. Downloads are disabled by the library.</p>' : ''}`;
      if (resource.allowDownload) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-primary';
        btn.innerHTML = `${icon('download')} Download PDF`;
        btn.addEventListener('click', async () => {
          try {
            const blobUrl = await openResource(resource, { download: true });
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = resource.fileName || `${resource.title}.pdf`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            toast('Download started.', 'success');
          } catch (err) { toast(err.message, 'error'); }
        });
        footer.insertBefore(btn, closeBtn);
      }
    } catch (err) {
      modal.body.innerHTML = `<div class="alert alert-error">${icon('alert')}<div>${esc(err.message)}</div></div>`;
    }
  }

  container.querySelector('#dig-search').addEventListener('input', debounce((e) => {
    state.q = e.target.value;
    renderGrid();
  }, 200));
  container.querySelector('#dig-category').addEventListener('change', (e) => {
    state.category = e.target.value;
    renderGrid();
  });
  container.querySelector('#dig-subject').addEventListener('change', (e) => {
    state.subject = e.target.value;
    renderGrid();
  });

  renderGrid();
}
