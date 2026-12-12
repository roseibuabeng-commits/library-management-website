/**
 * My borrowing — current loans, due dates and personal history.
 */
import { repo } from '../../core/db.js';
import { icon } from '../../core/icons.js';
import { badge, emptyState } from '../../core/ui.js';
import { computeLoanStatus, daysOverdue } from '../../domain/circulation.js';
import { bookCover } from '../../portal/shared.js';
import { daysBetween, escapeHtml as esc, formatDate, num, truncate } from '../../core/util.js';
import { getSettings, policyFromSettings } from '../../services/settings.js';
import { pageHref } from '../../portal/links.js';

export const title = 'My Borrowing';
export const permission = 'loans.viewOwn';

export async function render(container, ctx) {
  const user = ctx.user;
  const [loans, books, settings] = await Promise.all([
    repo.list('loans', { where: [['studentUid', '==', user.uid]] }),
    repo.list('books', {}),
    getSettings()
  ]);
  const policy = policyFromSettings(settings);
  const bookMap = new Map(books.map((b) => [b.id, b]));
  const current = loans.filter((l) => computeLoanStatus(l) !== 'returned').sort((a, b) => a.dueDate - b.dueDate);
  const history = loans.filter((l) => computeLoanStatus(l) === 'returned').sort((a, b) => b.returnedAt - a.returnedAt);
  let tab = ctx.query.get('tab') || 'current';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>My borrowing</h1>
        <p>${current.length} of ${policy.maxBooksPerStudent} books on loan · loan period ${policy.loanDurationDays} days.</p>
      </div>
      <div class="actions">
        <a class="btn btn-secondary" href="${pageHref('catalogue')}">${icon('search')} Find another book</a>
      </div>
    </div>

    <div class="tabs mb-3">
      <button class="tab ${tab === 'current' ? 'is-active' : ''}" data-tab="current">On loan <span class="count">${current.length}</span></button>
      <button class="tab ${tab === 'history' ? 'is-active' : ''}" data-tab="history">History <span class="count">${history.length}</span></button>
    </div>

    <div id="loans-body"></div>
  `;

  const body = container.querySelector('#loans-body');

  function renderCurrent() {
    if (!current.length) {
      body.innerHTML = `<div class="card"><div class="card-body">${emptyState({
        iconName: 'books',
        title: 'No books on loan',
        message: 'When you borrow a book it will appear here with its due date.',
        action: '<a class="btn btn-primary" href="' + pageHref('catalogue') + '">Browse the catalogue</a>'
      })}</div></div>`;
      return;
    }
    body.innerHTML = `
      <div class="stack">
        ${current.map((loan) => {
          const book = bookMap.get(loan.bookId);
          const status = computeLoanStatus(loan);
          const overdue = status === 'overdue';
          const daysLeft = daysBetween(Date.now(), loan.dueDate);
          const progress = Math.min(100, Math.max(4, Math.round((1 - daysLeft / policy.loanDurationDays) * 100)));
          return `
            <div class="card">
              <div class="card-body">
                <div class="row" style="align-items:flex-start;gap:1rem;flex-wrap:wrap">
                  <div style="width:64px;flex:none">${bookCover(book)}</div>
                  <div style="flex:1;min-width:200px">
                    <div class="row-between" style="align-items:flex-start">
                      <div>
                        <h3 style="font-size:1rem">${esc(loan.bookTitle)}</h3>
                        <div class="small muted">${esc(book?.author || '')} · <span class="mono">${esc(loan.barcode)}</span></div>
                      </div>
                      ${overdue ? badge(`${daysOverdue(loan)} days overdue`, 'red') : daysLeft <= 3 ? badge('Due soon', 'amber') : badge('On loan', 'blue')}
                    </div>
                    <dl class="detail-list compact mt-2">
                      <dt>Borrowed</dt><dd>${formatDate(loan.borrowDate)}</dd>
                      <dt>Due date</dt><dd>${formatDate(loan.dueDate)}</dd>
                      <dt>Renewals used</dt><dd>${num(loan.renewals)} of ${policy.maxRenewals}</dd>
                      ${book?.shelfId ? `<dt>Return to</dt><dd>Circulation desk</dd>` : ''}
                    </dl>
                    <div class="progress ${overdue ? 'is-danger' : daysLeft <= 3 ? 'is-warn' : ''}" style="margin-top:.75rem">
                      <span style="width:${overdue ? 100 : progress}%"></span>
                    </div>
                    <div class="small ${overdue ? 'text-red' : 'muted'}" style="margin-top:.3rem">
                      ${overdue ? `Please return this book — it is ${daysOverdue(loan)} days late.` : `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left. Ask at the desk to renew (up to ${policy.maxRenewals} time${policy.maxRenewals === 1 ? '' : 's'}).`}
                    </div>
                  </div>
                </div>
              </div>
            </div>`;
        }).join('')}
      </div>`;
  }

  function renderHistory() {
    if (!history.length) {
      body.innerHTML = `<div class="card"><div class="card-body">${emptyState({
        iconName: 'archive', title: 'No borrowing history yet', message: 'Books you return will be recorded here.'
      })}</div></div>`;
      return;
    }
    body.innerHTML = `
      <div class="card">
        <div class="card-header"><h2>Returned books</h2><span class="small muted">${history.length} records</span></div>
        <div class="card-body tight">
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Book</th><th>Borrowed</th><th>Returned</th><th>Condition</th></tr></thead>
              <tbody>
                ${history.map((loan) => `
                  <tr>
                    <td><span class="row-title">${esc(truncate(loan.bookTitle, 46))}</span><span class="row-sub mono">${esc(loan.barcode)}</span></td>
                    <td class="small">${formatDate(loan.borrowDate)}</td>
                    <td class="small">${formatDate(loan.returnedAt)}</td>
                    <td>${badge(loan.returnCondition || 'good', loan.returnCondition === 'damaged' ? 'red' : 'green')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
  }

  function renderTab() {
    if (tab === 'current') renderCurrent();
    else renderHistory();
  }

  container.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    tab = btn.dataset.tab;
    container.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('is-active', b === btn));
    renderTab();
  }));

  renderTab();
}
