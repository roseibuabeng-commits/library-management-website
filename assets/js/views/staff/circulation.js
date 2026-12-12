/**
 * Borrowing & Returns — the circulation desk.
 * Issue by scanning/typing a copy barcode, return by scanning a copy or picking
 * an active loan, plus active, overdue and history views.
 */
import { icon } from '../../core/icons.js';
import { repo } from '../../core/db.js';
import {
  openModal, confirmDialog, toast, badge, statusBadge, emptyState, paginate, paginationHtml,
  setButtonLoading, selectOptions
} from '../../core/ui.js';
import { openScanner, bookCover } from '../../portal/shared.js';
import {
  escapeHtml as esc, addDays, daysBetween, debounce, downloadCsv, formatDate, formatNumber,
  num, toInputDate, truncate
} from '../../core/util.js';
import { can } from '../../core/permissions.js';
import { getSettings, policyFromSettings } from '../../services/settings.js';
import {
  issueLoan, returnLoan, renewLoan, listLoans, splitLoans, sendDueReminders, lookupCopyForCirculation
} from '../../services/loans.js';
import { listBooks } from '../../services/books.js';
import { pageHref } from '../../portal/links.js';

export const title = 'Borrowing & Returns';
export const permission = 'circulation.issue';

export async function render(container, ctx) {
  const user = ctx.user;
  const canReturn = can(user, 'circulation.return');
  const settings = await getSettings();
  const policy = policyFromSettings(settings);
  const [books, copies, students, loans] = await Promise.all([
    listBooks(),
    repo.list('bookCopies', {}),
    repo.list('students', {}),
    listLoans()
  ]);
  const bookMap = new Map(books.map((b) => [b.id, b]));
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const split = splitLoans(loans);
  const tab = ctx.query.get('tab') || 'issue';
  const preselectBarcode = ctx.query.get('barcode') || '';

  const issueState = { copy: null, student: null };
  const historyState = { q: '', page: 1 };
  const activeState = { page: 1, q: '' };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Borrowing &amp; returns</h1>
        <p>Loan period ${policy.loanDurationDays} days · up to ${policy.maxBooksPerStudent} books per student${policy.blockOverdueBorrowers ? ' · overdue borrowers are blocked' : ''}.</p>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-secondary" id="send-reminders">${icon('bell')} Send due &amp; overdue reminders</button>
        <button type="button" class="btn btn-primary" id="quick-scan">${icon('qr')} Scan copy</button>
      </div>
    </div>

    <div class="tabs mb-3" role="tablist">
      <button class="tab ${tab === 'issue' ? 'is-active' : ''}" data-tab="issue" role="tab">${icon('swap')} Issue a book</button>
      <button class="tab ${tab === 'return' ? 'is-active' : ''}" data-tab="return" role="tab">${icon('undo')} Process return</button>
      <button class="tab ${tab === 'active' ? 'is-active' : ''}" data-tab="active" role="tab">Active loans <span class="count">${split.active.filter((l) => l.effectiveStatus === 'active').length}</span></button>
      <button class="tab ${tab === 'overdue' ? 'is-active' : ''}" data-tab="overdue" role="tab">Overdue <span class="count">${split.overdue.length}</span></button>
      <button class="tab ${tab === 'history' ? 'is-active' : ''}" data-tab="history" role="tab">History</button>
    </div>

    <div id="circ-body"></div>
  `;

  const body = container.querySelector('#circ-body');

  container.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    ctx.navigate(`circulation?tab=${btn.dataset.tab}`);
  }));

  const availableCopies = copies.filter((c) => c.status === 'available');

  /* ------------------------------------------------------------- issue */
  function renderIssue() {
    body.innerHTML = `
      <div class="dashboard-grid">
        <div class="stack">
          <div class="card">
            <div class="card-header">
              <h2><span class="badge badge-navy no-dot">1</span> Identify the physical copy</h2>
            </div>
            <div class="card-body">
              <div class="field">
                <label for="issue-barcode">Barcode</label>
                <div class="row" style="gap:.5rem;flex-wrap:wrap">
                  <input class="input grow mono" id="issue-barcode" placeholder="TSS-FIC-0001-02" autocomplete="off" style="min-width:180px" value="${esc(preselectBarcode)}">
                  <button type="button" class="btn btn-secondary" id="issue-scan">${icon('camera')} Scan</button>
                  <button type="button" class="btn btn-secondary" id="issue-find">${icon('search')} Find</button>
                </div>
                <span class="hint">Or choose from the ${availableCopies.length} copies currently available.</span>
              </div>
              <div class="field mb-0">
                <label for="issue-copy-select">Available copies</label>
                <select class="select" id="issue-copy-select">
                  ${selectOptions(
                    availableCopies.slice(0, 400).map((c) => ({
                      value: c.id,
                      label: `${c.barcode} — ${bookMap.get(c.bookId)?.title?.slice(0, 48) || c.bookTitle}`
                    })),
                    '', { placeholder: 'Select a copy' }
                  )}
                </select>
              </div>
              <div id="issue-copy-panel" class="mt-2"></div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h2><span class="badge badge-navy no-dot">2</span> Choose the student</h2></div>
            <div class="card-body">
              <div class="search-input mb-2">
                ${icon('search')}
                <input class="input" id="student-search" placeholder="Search by student ID, name or class…" autocomplete="off">
              </div>
              <div id="student-results" class="stack" style="gap:.25rem;max-height:260px;overflow:auto"></div>
              <div id="issue-student-panel" class="mt-2"></div>
            </div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-header"><h2><span class="badge badge-navy no-dot">3</span> Confirm the loan</h2></div>
            <div class="card-body">
              <div class="field">
                <label for="issue-due">Return date</label>
                <input class="input" id="issue-due" type="date" value="${toInputDate(addDays(Date.now(), policy.loanDurationDays))}" min="${toInputDate(Date.now())}">
                <span class="hint">Default: ${policy.loanDurationDays} days from today.</span>
              </div>
              <div id="issue-summary" class="mb-2"></div>
              <button type="button" class="btn btn-primary btn-lg btn-block" id="issue-confirm" disabled>${icon('check')} Issue book</button>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h2>Policy reminder</h2></div>
            <div class="card-body stack small" style="gap:.5rem;color:var(--ink-600)">
              <div class="row">${icon('books')} Maximum <strong>${policy.maxBooksPerStudent}</strong> books per student</div>
              <div class="row">${icon('calendar')} Loan period <strong>${policy.loanDurationDays} days</strong></div>
              <div class="row">${icon('refresh')} Renewals allowed: <strong>${policy.maxRenewals}</strong> (${policy.renewalExtensionDays} days each)</div>
              <div class="row">${icon('clock')} Overdue borrowers ${policy.blockOverdueBorrowers ? '<strong>cannot borrow</strong>' : 'may still borrow'}</div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h2>Issued today</h2></div>
            <div class="card-body" style="max-height:260px;overflow:auto">
              ${split.active.filter((l) => formatDate(l.borrowDate) === formatDate(Date.now())).length
                ? split.active.filter((l) => formatDate(l.borrowDate) === formatDate(Date.now())).map((loan) => `
                  <div class="activity-item">
                    <span class="dot"></span>
                    <div class="a-text"><strong>${esc(truncate(loan.bookTitle, 34))}</strong><div>${esc(loan.studentName)} · ${esc(loan.barcode)}</div></div>
                  </div>`).join('')
                : '<p class="small muted mb-0">No books have been issued today yet.</p>'}
            </div>
          </div>
        </div>
      </div>
    `;

    const barcodeInput = body.querySelector('#issue-barcode');
    const copySelect = body.querySelector('#issue-copy-select');
    const studentSearch = body.querySelector('#student-search');
    const studentResults = body.querySelector('#student-results');
    const summary = body.querySelector('#issue-summary');
    const confirmBtn = body.querySelector('#issue-confirm');
    const dueInput = body.querySelector('#issue-due');

    function renderCopyPanel() {
      const panel = body.querySelector('#issue-copy-panel');
      if (!issueState.copy) { panel.innerHTML = ''; updateSummary(); return; }
      const { copy } = issueState;
      const book = bookMap.get(copy.bookId);
      panel.innerHTML = `
        <div class="alert ${copy.status === 'available' ? 'alert-success' : 'alert-warn'}" style="align-items:flex-start">
          <div style="width:34px;flex:none">${bookCover(book)}</div>
          <div style="min-width:0">
            <div class="strong">${esc(book?.title || copy.bookTitle)}</div>
            <div class="small">${esc(book?.author || '')} · <span class="mono">${esc(copy.barcode)}</span></div>
            <div class="mt-1">${statusBadge(copy.status, 'copy')} <span class="small muted">condition: ${esc(copy.condition)}</span></div>
          </div>
        </div>`;
      updateSummary();
    }

    function renderStudentPanel() {
      const panel = body.querySelector('#issue-student-panel');
      if (!issueState.student) { panel.innerHTML = ''; updateSummary(); return; }
      const s = issueState.student;
      const theirLoans = split.active.filter((l) => l.studentUid === s.id && l.effectiveStatus === 'active');
      const theirOverdue = split.overdue.filter((l) => l.studentUid === s.id);
      panel.innerHTML = `
        <div class="alert ${theirOverdue.length ? 'alert-error' : 'alert-success'}" style="align-items:flex-start">
          ${icon(theirOverdue.length ? 'alert' : 'checkCircle')}
          <div>
            <div class="strong">${esc(s.fullName)}</div>
            <div class="small">${esc(s.studentId)} · ${esc(s.class)}</div>
            <div class="small mt-1">${theirLoans.length} of ${policy.maxBooksPerStudent} books on loan${theirOverdue.length ? ` · <strong>${theirOverdue.length} overdue</strong>` : ''}</div>
          </div>
        </div>`;
      updateSummary();
    }

    function updateSummary() {
      if (!issueState.copy || !issueState.student) {
        confirmBtn.disabled = true;
        summary.innerHTML = `<div class="alert alert-info">${icon('info')}<div>Select a copy and a student to continue.</div></div>`;
        return;
      }
      const book = bookMap.get(issueState.copy.bookId);
      const due = dueInput.value ? new Date(`${dueInput.value}T12:00:00`).getTime() : addDays(Date.now(), policy.loanDurationDays);
      summary.innerHTML = `
        <div class="alert alert-info" style="align-items:flex-start">
          ${icon('info')}
          <div>
            <div class="strong">${esc(book?.title || issueState.copy.bookTitle)}</div>
            <div class="small">to ${esc(issueState.student.fullName)} (${esc(issueState.student.studentId)})</div>
            <div class="small mt-1">Due ${formatDate(due)} · ${daysBetween(Date.now(), due)} days</div>
          </div>
        </div>`;
      confirmBtn.disabled = false;
    }

    function findCopy(value) {
      const clean = String(value || '').trim().toUpperCase();
      const copy = copies.find((c) => c.barcode === clean) || copies.find((c) => c.id === value);
      if (!copy) {
        toast('No copy matches that barcode. Check the label or use the shelf list.', 'error');
        return;
      }
      if (copy.status !== 'available') {
        toast(`That copy is currently ${copy.status} and cannot be issued.`, 'warn');
        return;
      }
      issueState.copy = copy;
      barcodeInput.value = copy.barcode;
      copySelect.value = copy.id;
      renderCopyPanel();
    }

    let searchTimer = null;
    function renderStudents(term = '') {
      const q = term.trim().toLowerCase();
      const matched = students
        .filter((s) => s.active !== false)
        .filter((s) => !q || `${s.fullName} ${s.studentId} ${s.class}`.toLowerCase().includes(q))
        .slice(0, 30);
      studentResults.innerHTML = matched.length ? matched.map((s) => {
        const activeCount = split.active.filter((l) => l.studentUid === s.id && l.effectiveStatus === 'active').length;
        const overdueCount = split.overdue.filter((l) => l.studentUid === s.id).length;
        return `
          <button type="button" class="queue-item" data-student="${esc(s.id)}" style="width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--border);cursor:pointer">
            <span class="avatar" style="width:30px;height:30px;font-size:.7rem">${esc(s.fullName.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span>
            <span style="flex:1;min-width:0">
              <span class="strong" style="display:block;font-size:.82rem">${esc(s.fullName)}</span>
              <span class="small muted">${esc(s.studentId)} · ${esc(s.class)}</span>
            </span>
            ${overdueCount ? badge(`${overdueCount} overdue`, 'red') : badge(`${activeCount}/${policy.maxBooksPerStudent}`, activeCount >= policy.maxBooksPerStudent ? 'amber' : 'green')}
          </button>`;
      }).join('') : '<p class="small muted">No students match that search.</p>';
      studentResults.querySelectorAll('[data-student]').forEach((btn) => btn.addEventListener('click', () => {
        issueState.student = students.find((s) => s.id === btn.dataset.student);
        renderStudentPanel();
      }));
    }

    copySelect.addEventListener('change', () => {
      if (copySelect.value) findCopy(copySelect.value);
    });
    body.querySelector('#issue-find').addEventListener('click', () => findCopy(barcodeInput.value));
    barcodeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findCopy(barcodeInput.value); } });
    dueInput.addEventListener('change', updateSummary);
    body.querySelector('#issue-scan').addEventListener('click', () => {
      openScanner({
        title: 'Scan the copy to issue',
        onDetect: (result) => findCopy(result.barcode)
      });
    });
    studentSearch.addEventListener('input', debounce(() => renderStudents(studentSearch.value), 160));
    renderStudents('');

    if (preselectBarcode) findCopy(preselectBarcode);

    confirmBtn.addEventListener('click', async () => {
      if (!issueState.copy || !issueState.student) return;
      setButtonLoading(confirmBtn, true, 'Issuing…');
      const due = dueInput.value ? new Date(`${dueInput.value}T12:00:00`).getTime() : null;
      try {
        await issueLoan({
          copyId: issueState.copy.id,
          studentUid: issueState.student.id,
          actor: user,
          dueDate: due && due > Date.now() ? due : null
        });
        toast(`Issued to ${issueState.student.fullName}. Due ${formatDate(due || addDays(Date.now(), policy.loanDurationDays))}.`, 'success', { title: 'Book issued' });
        if (window.tssRefreshBadges) window.tssRefreshBadges();
        ctx.navigate('circulation?tab=issue&done=1');
      } catch (err) {
        toast(err.message || 'The book could not be issued.', 'error');
        setButtonLoading(confirmBtn, false);
      }
    });
  }

  /* ------------------------------------------------------------ return */
  function renderReturn() {
    const active = split.active;
    body.innerHTML = `
      <div class="dashboard-grid">
        <div class="stack">
          <div class="card">
            <div class="card-header"><h2>Scan or search the copy being returned</h2></div>
            <div class="card-body">
              <div class="field">
                <label for="return-barcode">Barcode</label>
                <div class="row" style="gap:.5rem;flex-wrap:wrap">
                  <input class="input grow mono" id="return-barcode" placeholder="TSS-SCI-0014-02" autocomplete="off" style="min-width:180px">
                  <button type="button" class="btn btn-secondary" id="return-scan">${icon('camera')} Scan</button>
                  <button type="button" class="btn btn-secondary" id="return-find">${icon('search')} Find</button>
                </div>
                <span class="hint">Scanning the QR code or typing the barcode works. ${active.length} loans are currently active.</span>
              </div>
              <div id="return-result"></div>
            </div>
          </div>
          <div class="card">
            <div class="card-header"><h2>Or pick from active loans</h2></div>
            <div class="card-body tight" style="max-height:420px;overflow:auto">
              ${active.length ? `<div class="table-wrap"><table class="table table-compact">
                <thead><tr><th>Book</th><th>Student</th><th>Due</th><th class="actions"></th></tr></thead>
                <tbody>${active.slice(0, 40).map((loan) => `
                  <tr>
                    <td><span class="row-title">${esc(truncate(loan.bookTitle, 32))}</span><span class="row-sub mono">${esc(loan.barcode)}</span></td>
                    <td class="small">${esc(loan.studentName)}<br><span class="row-sub">${esc(loan.studentId)}</span></td>
                    <td class="small">${formatDate(loan.dueDate)}${loan.effectiveStatus === 'overdue' ? `<br>${badge(`${loan.overdueDays} d late`, 'red')}` : ''}</td>
                    <td class="actions"><button type="button" class="btn btn-secondary btn-sm" data-select-loan="${esc(loan.id)}">Select</button></td>
                  </tr>`).join('')}</tbody>
              </table></div>` : emptyState({ iconName: 'checkCircle', title: 'No active loans', message: 'Every book has been returned.' })}
            </div>
          </div>
        </div>
        <div class="stack">
          <div class="card">
            <div class="card-header"><h2>Return details</h2></div>
            <div class="card-body" id="return-panel">
              <p class="small muted">Select a loan to record its return.</p>
            </div>
          </div>
        </div>
      </div>
    `;

    const result = body.querySelector('#return-result');
    const panel = body.querySelector('#return-panel');
    let selectedLoan = null;

    function showLoan(loan) {
      selectedLoan = loan;
      const book = bookMap.get(loan.bookId);
      const student = studentMap.get(loan.studentUid);
      const overdue = loan.effectiveStatus === 'overdue';
      result.innerHTML = '';
      panel.innerHTML = `
        <div class="row" style="align-items:flex-start;gap:.9rem">
          <div style="width:56px;flex:none">${bookCover(book)}</div>
          <div style="min-width:0">
            <div class="strong">${esc(loan.bookTitle)}</div>
            <div class="small muted mono">${esc(loan.barcode)}</div>
            <div class="mt-1">${overdue ? badge(`${loan.overdueDays} days overdue`, 'red') : badge('On time', 'green')}</div>
          </div>
        </div>
        <dl class="detail-list compact mt-2">
          <dt>Student</dt><dd>${esc(loan.studentName)}<br><span class="small muted">${esc(loan.studentId)} · ${esc(loan.class)}</span></dd>
          <dt>Borrowed</dt><dd>${formatDate(loan.borrowDate)}</dd>
          <dt>Due</dt><dd>${formatDate(loan.dueDate)}</dd>
          <dt>Issued by</dt><dd>${esc(loan.issuedByName || '—')}</dd>
        </dl>
        <div class="field mt-2">
          <label for="return-condition">Condition on return</label>
          <select class="select" id="return-condition">
            <option value="good">Good — back to the shelf</option>
            <option value="fair">Fair — minor wear</option>
            <option value="poor">Poor — needs repair</option>
            <option value="damaged">Damaged — remove from circulation</option>
          </select>
        </div>
        <div class="field">
          <label for="return-note">Note (optional)</label>
          <input class="input" id="return-note" maxlength="140" placeholder="e.g. Cover torn at the spine">
        </div>
        <button type="button" class="btn btn-primary btn-block" id="return-confirm">${icon('check')} Confirm return</button>
        ${student ? `<a class="btn btn-ghost btn-block mt-1" href="${pageHref('students', { student: student.id })}">View student record</a>` : ''}
      `;
      panel.querySelector('#return-confirm').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const condition = panel.querySelector('#return-condition').value;
        const note = panel.querySelector('#return-note').value;
        setButtonLoading(btn, true, 'Returning…');
        try {
          await returnLoan({ loanId: selectedLoan.id, actor: user, condition, note });
          toast(`“${selectedLoan.bookTitle}” returned${condition === 'damaged' ? ' and marked damaged' : ''}.`, 'success');
          if (window.tssRefreshBadges) window.tssRefreshBadges();
          ctx.navigate('circulation?tab=return&done=1');
        } catch (err) {
          toast(err.message, 'error');
          setButtonLoading(btn, false);
        }
      });
    }

    function findLoan(value) {
      const clean = String(value || '').trim().toUpperCase();
      const loan = active.find((l) => l.barcode === clean) || active.find((l) => l.id === value);
      if (!loan) {
        toast('No active loan matches that barcode. Check the label, or the book may already be returned.', 'error');
        return;
      }
      showLoan(loan);
    }

    const input = body.querySelector('#return-barcode');
    body.querySelector('#return-find').addEventListener('click', () => findLoan(input.value));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findLoan(input.value); } });
    body.querySelector('#return-scan').addEventListener('click', () => {
      openScanner({ title: 'Scan the copy being returned', onDetect: (r) => findLoan(r.barcode) });
    });
    body.querySelectorAll('[data-select-loan]').forEach((btn) => btn.addEventListener('click', () => {
      showLoan(active.find((l) => l.id === btn.dataset.selectLoan));
      panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));

    if (preselectBarcode) findLoan(preselectBarcode);
  }

  /* ------------------------------------------------------ active loans */
  function renderActive() {
    const rows = split.active.filter((l) => l.effectiveStatus === 'active');
    const filtered = activeState.q
      ? rows.filter((l) => `${l.bookTitle} ${l.studentName} ${l.studentId} ${l.barcode}`.toLowerCase().includes(activeState.q.toLowerCase()))
      : rows;
    const pageData = paginate(filtered, activeState.page, 10);
    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="toolbar grow">
            <div class="search-input grow">
              ${icon('search')}
              <input class="input" id="active-search" placeholder="Search active loans…" value="${esc(activeState.q)}">
            </div>
            <span class="small muted">${rows.length} active ${rows.length === 1 ? 'loan' : 'loans'}</span>
          </div>
        </div>
        <div class="card-body tight">
          ${rows.length ? `
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Book</th><th>Student</th><th>Borrowed</th><th>Due</th><th>Renewals</th><th class="actions">Actions</th></tr></thead>
              <tbody>
                ${pageData.items.map((loan) => `
                  <tr>
                    <td><span class="row-title">${esc(truncate(loan.bookTitle, 40))}</span><span class="row-sub mono">${esc(loan.barcode)}</span></td>
                    <td><span class="row-title">${esc(loan.studentName)}</span><span class="row-sub">${esc(loan.studentId)} · ${esc(loan.class)}</span></td>
                    <td class="small">${formatDate(loan.borrowDate)}</td>
                    <td class="small">${formatDate(loan.dueDate)}<br><span class="row-sub">${daysBetween(Date.now(), loan.dueDate)} days left</span></td>
                    <td class="num">${num(loan.renewals)}</td>
                    <td class="actions">
                      <div class="row" style="justify-content:flex-end;gap:.25rem">
                        <button type="button" class="btn btn-secondary btn-sm" data-renew="${esc(loan.id)}">${icon('refresh')} Renew</button>
                        ${canReturn ? `<button type="button" class="btn btn-teal btn-sm" data-return="${esc(loan.id)}">${icon('undo')} Return</button>` : ''}
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
          ${paginationHtml({ ...pageData, total: filtered.length })}` : emptyState({ iconName: 'books', title: 'No active loans', message: 'Issued books will appear here until they are returned.' })}
        </div>
      </div>`;

    body.querySelector('#active-search')?.addEventListener('input', debounce((e) => {
      activeState.q = e.target.value;
      activeState.page = 1;
      renderActive();
    }, 200));
    body.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      activeState.page = Number(btn.dataset.page);
      renderActive();
    }));
    body.querySelectorAll('[data-renew]').forEach((btn) => btn.addEventListener('click', async () => {
      const loan = rows.find((l) => l.id === btn.dataset.renew);
      const ok = await confirmDialog({
        title: 'Renew this loan?',
        message: `“${loan.bookTitle}” will be extended by ${policy.renewalExtensionDays} days. Renewal ${num(loan.renewals) + 1} of ${policy.maxRenewals}.`,
        confirmLabel: 'Renew loan',
        details: 'Renewals are refused when another student is waiting for the title.'
      });
      if (!ok) return;
      try { await renewLoan({ loanId: loan.id, actor: user }); toast('Loan renewed.', 'success'); ctx.navigate('circulation?tab=active'); }
      catch (err) { toast(err.message, 'error'); }
    }));
    body.querySelectorAll('[data-return]').forEach((btn) => btn.addEventListener('click', () => {
      ctx.navigate(`circulation?tab=return&barcode=${encodeURIComponent(rows.find((l) => l.id === btn.dataset.return)?.barcode || '')}`);
    }));
  }

  /* ---------------------------------------------------------- overdue */
  function renderOverdue() {
    const rows = split.overdue;
    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2>Overdue loans</h2>
            <div class="small muted">${rows.length} ${rows.length === 1 ? 'loan is' : 'loans are'} past the due date.</div>
          </div>
          ${rows.length ? `<button type="button" class="btn btn-secondary" id="overdue-remind">${icon('bell')} Notify all borrowers</button>` : ''}
        </div>
        <div class="card-body tight">
          ${rows.length ? `
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Book</th><th>Student</th><th>Due</th><th class="num">Days late</th><th class="actions">Actions</th></tr></thead>
              <tbody>
                ${rows.map((loan) => `
                  <tr class="overdue-row">
                    <td><span class="row-title">${esc(truncate(loan.bookTitle, 40))}</span><span class="row-sub mono">${esc(loan.barcode)}</span></td>
                    <td><span class="row-title">${esc(loan.studentName)}</span><span class="row-sub">${esc(loan.studentId)} · ${esc(loan.class)}</span></td>
                    <td class="small">${formatDate(loan.dueDate)}</td>
                    <td class="num">${badge(`${loan.overdueDays} days`, loan.overdueDays > 14 ? 'red' : 'amber')}</td>
                    <td class="actions"><button type="button" class="btn btn-teal btn-sm" data-return="${esc(loan.id)}">${icon('undo')} Process return</button></td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : emptyState({ iconName: 'checkCircle', title: 'No overdue books', message: 'Every borrowed book is within its loan period.' })}
        </div>
      </div>`;
    body.querySelector('#overdue-remind')?.addEventListener('click', async (e) => {
      setButtonLoading(e.currentTarget, true, 'Sending…');
      const count = await sendDueReminders({ actor: user });
      setButtonLoading(e.currentTarget, false);
      toast(count ? `${count} reminder${count === 1 ? '' : 's'} sent.` : 'No reminders needed right now.', count ? 'success' : 'info');
    });
    body.querySelectorAll('[data-return]').forEach((btn) => btn.addEventListener('click', () => {
      ctx.navigate(`circulation?tab=return&barcode=${encodeURIComponent(rows.find((l) => l.id === btn.dataset.return)?.barcode || '')}`);
    }));
  }

  /* ---------------------------------------------------------- history */
  function renderHistory() {
    const all = split.returned;
    const filtered = historyState.q
      ? all.filter((l) => `${l.bookTitle} ${l.studentName} ${l.studentId} ${l.barcode}`.toLowerCase().includes(historyState.q.toLowerCase()))
      : all;
    const pageData = paginate(filtered, historyState.page, 12);
    body.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div class="toolbar grow">
            <div class="search-input grow">
              ${icon('search')}
              <input class="input" id="history-search" placeholder="Search returned loans…" value="${esc(historyState.q)}">
            </div>
            <button type="button" class="btn btn-secondary" id="history-export">${icon('download')} Export CSV</button>
          </div>
        </div>
        <div class="card-body tight">
          ${filtered.length ? `
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Book</th><th>Student</th><th>Borrowed</th><th>Returned</th><th>Condition</th><th>Handled by</th></tr></thead>
              <tbody>
                ${pageData.items.map((loan) => `
                  <tr>
                    <td><span class="row-title">${esc(truncate(loan.bookTitle, 40))}</span><span class="row-sub mono">${esc(loan.barcode)}</span></td>
                    <td><span class="row-title">${esc(loan.studentName)}</span><span class="row-sub">${esc(loan.studentId)}</span></td>
                    <td class="small">${formatDate(loan.borrowDate)}</td>
                    <td class="small">${formatDate(loan.returnedAt)}</td>
                    <td>${badge(loan.returnCondition || 'good', loan.returnCondition === 'damaged' ? 'red' : 'green')}</td>
                    <td class="small muted">${esc(loan.returnedTo === user.uid ? 'You' : (loan.issuedByName || '—'))}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
          ${paginationHtml({ ...pageData, total: filtered.length })}` : emptyState({ iconName: 'archive', title: 'No returns recorded yet', message: 'Returns will be listed here with their condition and handler.' })}
        </div>
      </div>`;
    body.querySelector('#history-search')?.addEventListener('input', debounce((e) => {
      historyState.q = e.target.value;
      historyState.page = 1;
      renderHistory();
    }, 200));
    body.querySelectorAll('[data-page]').forEach((btn) => btn.addEventListener('click', () => {
      historyState.page = Number(btn.dataset.page);
      renderHistory();
    }));
    body.querySelector('#history-export')?.addEventListener('click', () => {
      if (!filtered.length) { toast('Nothing to export.', 'warn'); return; }
      downloadCsv(filtered.map((l) => ({
        Book: l.bookTitle,
        Barcode: l.barcode,
        Student: l.studentName,
        StudentID: l.studentId,
        Class: l.class,
        Borrowed: formatDate(l.borrowDate),
        Due: formatDate(l.dueDate),
        Returned: formatDate(l.returnedAt),
        Condition: l.returnCondition || '',
        IssuedBy: l.issuedByName || ''
      })), `tss-returns-${new Date().toISOString().slice(0, 10)}.csv`);
      toast('Return history exported.', 'success');
    });
  }

  /* -------------------------------------------------------------- tabs */
  function renderTab() {
    if (tab === 'issue') renderIssue();
    else if (tab === 'return') renderReturn();
    else if (tab === 'active') renderActive();
    else if (tab === 'overdue') renderOverdue();
    else renderHistory();
  }

  container.querySelector('#send-reminders').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setButtonLoading(btn, true, 'Sending…');
    try {
      const count = await sendDueReminders({ actor: user });
      toast(count ? `${count} reminder${count === 1 ? '' : 's'} sent to borrowers.` : 'No reminders were needed — no books are due or overdue.', count ? 'success' : 'info');
    } catch (err) { toast(err.message, 'error'); }
    setButtonLoading(btn, false);
  });
  container.querySelector('#quick-scan').addEventListener('click', () => {
    openScanner({
      title: 'Scan a copy',
      hint: 'Scan the QR label, then choose issue or return.',
      onDetect: (result) => {
        const loan = split.active.find((l) => l.barcode === result.barcode);
        if (loan) ctx.navigate(`circulation?tab=return&barcode=${encodeURIComponent(result.barcode)}`);
        else ctx.navigate(`circulation?tab=issue&barcode=${encodeURIComponent(result.barcode)}`);
      }
    });
  });

  renderTab();
}
