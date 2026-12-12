/**
 * Reading recommendations — deterministic suggestions from the student's chosen
 * interests, their borrowing history and what is actually on the shelf. Every
 * card shows *why* it was suggested; nothing here claims to be AI.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { badge, emptyState } from '../../core/ui.js';
import { escapeHtml as esc } from '../../core/util.js';
import { recommendBooks, INTEREST_OPTIONS } from '../../domain/recommendations.js';
import { bookCover, availabilityBadge, reserveBook } from '../../portal/shared.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Reading Recommendations';
export const permission = 'catalogue.view';

export async function render(container, ctx) {
  const user = ctx.user;
  const student = user.profile;
  const [books, loans, reservations] = await Promise.all([
    repo.list('books', {}),
    repo.list('loans', { where: [['studentUid', '==', user.uid]] }),
    repo.list('reservations', { where: [['studentUid', '==', user.uid]] })
  ]);

  const suggestions = recommendBooks({ student, books, loans, reservations, limit: 12 });
  const interests = (student.interests || []).map((value) => String(value));
  const reservedIds = new Set(reservations.filter((r) => ['pending', 'ready'].includes(r.status)).map((r) => r.bookId));
  const borrowedIds = new Set(loans.filter((l) => !l.returnedAt).map((l) => l.bookId));

  const card = (item) => {
    const book = item.book;
    const blocked = reservedIds.has(book.id) || borrowedIds.has(book.id);
    return `
      <article class="book-card">
        <a href="${pageHref('book', { id: book.id })}" style="display:block">${bookCover(book)}</a>
        <div class="book-card-body">
          <h3 class="book-title"><a href="${pageHref('book', { id: book.id })}">${esc(book.title)}</a></h3>
          <p class="book-author">${esc(book.author || 'Author not recorded')}</p>
          <div class="row wrap mt-1" style="gap:.3rem">
            ${availabilityBadge(book)}
            ${badge(book.category || 'General', 'teal')}
          </div>
          <ul class="reason-list mt-1">
            ${(item.reasons || []).slice(0, 3).map((reason) => `<li>${icon('check')} ${esc(reason)}</li>`).join('')}
          </ul>
          <div class="row mt-2" style="gap:.4rem">
            <button type="button" class="btn btn-primary btn-sm grow" data-reserve="${esc(book.id)}" ${blocked ? 'disabled' : ''}>
              ${icon('bookmark')} ${reservedIds.has(book.id) ? 'Reserved' : borrowedIds.has(book.id) ? 'On loan' : 'Reserve'}
            </button>
            <a class="btn btn-secondary btn-sm" href="${pageHref('book', { id: book.id })}">Details</a>
          </div>
        </div>
      </article>`;
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Reading recommendations</h1>
        <p>Chosen from the titles currently in the catalogue, using your interests and what you have borrowed.</p>
      </div>
      <div class="actions">
        <a class="btn btn-secondary" href="${pageHref('profile')}">${icon('user')} Edit interests</a>
      </div>
    </div>

    <div class="card mb-3">
      <div class="card-body">
        <div class="row-between" style="flex-wrap:wrap;gap:.6rem">
          <div>
            <div class="stat-label">Your reading interests</div>
            <div class="chip-row mt-1">
              ${interests.length
                ? interests.map((value) => `<span class="chip is-granted">${esc(value)}</span>`).join('')
                : `<span class="chip">No interests chosen yet</span>`}
            </div>
          </div>
          <div class="small muted" style="max-width:36ch">
            Suggestions are a fixed rule set — interest match, category history, availability and popularity. There is no machine learning involved.
          </div>
        </div>
      </div>
    </div>

    ${suggestions.length
      ? `<div class="book-grid">${suggestions.map(card).join('')}</div>`
      : emptyState({
          iconName: 'sparkles',
          title: 'No suggestions right now',
          message: interests.length
            ? 'Everything matching your interests is already on loan to you or reserved. Check back after your next return.'
            : `Choose a few interests — ${INTEREST_OPTIONS.slice(0, 4).join(', ')} — and suggestions will appear here.`,
          action: `<a class="btn btn-primary" href="${pageHref('profile')}">Choose interests</a>
            <a class="btn btn-secondary" href="${pageHref('catalogue')}">Browse the catalogue</a>`
        })}

    <div class="card mt-3">
      <div class="card-header"><h2>How this list is built</h2></div>
      <div class="card-body">
        <div class="grid grid-3">
          <div><div class="strong small">1 · Interests</div><p class="small muted" style="margin:.2rem 0 0">A title in a category you chose scores highest.</p></div>
          <div><div class="strong small">2 · Your history</div><p class="small muted" style="margin:.2rem 0 0">Categories you have borrowed before get a smaller boost.</p></div>
          <div><div class="strong small">3 · Availability</div><p class="small muted" style="margin:.2rem 0 0">Copies on the shelf rank above titles that are all on loan.</p></div>
        </div>
      </div>
    </div>`;

  container.querySelectorAll('[data-reserve]').forEach((btn) => btn.addEventListener('click', () => {
    reserveBook({ bookId: btn.dataset.reserve, user, onDone: () => ctx.refresh() });
  }));
}
