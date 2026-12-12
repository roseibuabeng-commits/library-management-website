/**
 * Public homepage: catalogue preview, live stock counters, featured titles and
 * the school's public announcement. Everything is read from the database; if the
 * deployment has not opened the catalogue for public reading yet, the page says
 * so instead of inventing numbers.
 */
import { initDb, repo } from '../core/db.js';
import { getSettings } from '../services/settings.js';
import { escapeHtml as esc, formatNumber, num } from '../core/util.js';

const el = (id) => document.getElementById(id);

function loginForBook(id) {
  return `/student/login.html?next=${encodeURIComponent(`/student/book-details.html?id=${id}`)}`;
}

function coverFallback(book) {
  const title = esc(book.title || 'Book');
  return `<div class="cover-thumb" aria-hidden="true" style="display:grid;place-items:center;background:linear-gradient(150deg,#102f46,#16a085);color:#fff;font-weight:700;font-size:.8rem;text-align:center;padding:.5rem;min-height:150px">${title.slice(0, 42)}</div>`;
}

function renderFeatured(books) {
  const host = el('featured-books');
  if (!host) return;
  const featured = books.filter((book) => book.featured && book.status !== 'archived');
  const picks = (featured.length ? featured : [...books]
    .filter((book) => book.status !== 'archived')
    .sort((a, b) => num(b.timesBorrowed) - num(a.timesBorrowed))).slice(0, 4);

  if (!picks.length) {
    host.innerHTML = '<p class="small muted">The catalogue is being prepared. Please check back soon.</p>';
    return;
  }

  host.innerHTML = picks.map((book) => `
    <a class="book-card" href="${loginForBook(book.id)}" style="text-decoration:none;color:inherit">
      ${coverFallback(book)}
      <div class="book-card-body">
        <h3 class="book-title">${esc(book.title)}</h3>
        <p class="book-author">${esc(book.author || 'Author not recorded')}</p>
        <div class="row wrap" style="gap:.3rem;margin-top:.35rem">
          <span class="badge ${num(book.availableCopies) > 0 ? 'badge-green' : 'badge-amber'}">${num(book.availableCopies) > 0 ? `${num(book.availableCopies)} on shelf` : 'All copies on loan'}</span>
          <span class="badge badge-teal no-dot">${esc(book.category || 'General')}</span>
        </div>
      </div>
    </a>`).join('');
}

function renderStats(books) {
  const active = books.filter((book) => book.status !== 'archived');
  const titles = active.length;
  const copies = active.reduce((sum, book) => sum + num(book.totalCopies), 0);
  const available = active.reduce((sum, book) => sum + num(book.availableCopies), 0);
  const subjects = new Set(active.map((book) => book.subject || book.category).filter(Boolean));
  if (el('stat-titles')) el('stat-titles').textContent = formatNumber(titles);
  if (el('stat-copies')) el('stat-copies').textContent = formatNumber(copies);
  if (el('stat-available')) el('stat-available').textContent = formatNumber(available);
  if (el('stat-subjects')) el('stat-subjects').textContent = formatNumber(subjects.size);
  const note = el('public-stats-note');
  if (note) note.textContent = `Updated ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} from the library catalogue. Damaged and lost copies are excluded from availability.`;
}

function renderResults(books, query) {
  const card = el('search-results-card');
  const host = el('search-results');
  const count = el('search-count');
  if (!card || !host) return;
  const q = query.trim().toLowerCase();
  card.hidden = false;
  if (!q) {
    card.hidden = true;
    return;
  }
  const matches = books.filter((book) => book.status !== 'archived' && [
    book.title, book.author, book.subject, book.category, book.isbn, book.bookCode
  ].filter(Boolean).some((value) => String(value).toLowerCase().includes(q))).slice(0, 8);

  count.textContent = `${matches.length} match${matches.length === 1 ? '' : 'es'} for “${query.trim()}”`;
  if (!matches.length) {
    host.innerHTML = `<p class="small muted" style="padding:1rem">No title matches that search. Try an author surname, a subject or the ISBN. Staff can add the book to the catalogue if the school needs it.</p>`;
    return;
  }
  host.innerHTML = `<div class="table-wrap"><table class="table">
    <thead><tr><th>Title</th><th>Author</th><th>Subject</th><th>On shelf</th><th></th></tr></thead>
    <tbody>${matches.map((book) => `<tr>
      <td><span class="row-title">${esc(book.title)}</span><span class="row-sub mono">${esc(book.bookCode || '')}</span></td>
      <td class="small">${esc(book.author || '—')}</td>
      <td class="small">${esc(book.subject || book.category || '—')}</td>
      <td class="small">${num(book.availableCopies)} of ${num(book.totalCopies)}</td>
      <td class="actions"><a class="btn btn-secondary btn-sm" href="${loginForBook(book.id)}">Details</a></td>
    </tr>`).join('')}</tbody></table></div>`;
}

async function boot() {
  await initDb();
  let settings = null;
  try { settings = await getSettings(); } catch { settings = null; }

  const announcement = el('public-announcement');
  if (announcement && settings?.publicAnnouncement) {
    announcement.hidden = false;
    announcement.innerHTML = `<strong>Library notice</strong><div class="small" style="margin-top:.2rem">${esc(settings.publicAnnouncement)}</div>`;
  }

  let books = null;
  try {
    books = await repo.list('books', {});
  } catch {
    books = null;
  }

  if (!books) {
    const note = el('public-stats-note');
    if (note) note.textContent = 'Live stock figures are not published on the public site yet. Sign in to the student portal to search the full catalogue.';
    ['stat-titles', 'stat-copies', 'stat-available', 'stat-subjects'].forEach((id) => {
      if (el(id)) el(id).textContent = '—';
    });
    const featured = el('featured-books');
    if (featured) featured.innerHTML = '<p class="small muted">Featured titles are shown after you sign in. <a href="/student/login.html">Open the student portal</a>.</p>';
    return;
  }

  if (settings && settings.publicStatistics === false) {
    const section = el('public-stats');
    if (section) section.hidden = true;
    const note = el('public-stats-note');
    if (note) note.textContent = 'The school has chosen not to publish live stock figures. The catalogue search remains available.';
  } else {
    renderStats(books);
  }

  renderFeatured(books);

  const form = el('catalogue-search');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      renderResults(books, form.elements.q.value);
      el('search-results-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    let timer = null;
    form.elements.q.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => renderResults(books, form.elements.q.value), 220);
    });
  }
}

boot().catch((err) => {
  console.error('[tss] public homepage failed', err);
  const note = el('public-stats-note');
  if (note) note.textContent = 'Live figures could not be loaded. The library contact page has current opening hours.';
});
