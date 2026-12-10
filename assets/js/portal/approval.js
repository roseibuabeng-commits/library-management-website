/**
 * Approval gate for ordinary staff forms.
 *
 * Administrators keep their direct path. Everybody else is asked for a reason
 * and the change becomes a pending request in the Approval Centre. The helper
 * returns whether the action was applied, queued or cancelled so callers can
 * decide whether to navigate away or refresh.
 */
import { openModal, toast } from '../core/ui.js';
import { approvalNeeded, submitChange } from '../services/approvals.js';

/** Ask for a short justification (8+ characters, matching the service rule). */
export function askChangeReason({
  title = 'Reason for this change',
  message = 'An administrator will review the change before it takes effect.',
  confirmLabel = 'Submit for approval'
} = {}) {
  return new Promise((resolve) => {
    const modal = openModal({
      title,
      body: `
        <p class="small muted mb-2">${message}</p>
        <div class="field">
          <label for="change-reason">Reason *</label>
          <textarea class="textarea" id="change-reason" rows="3" placeholder="e.g. The Geography department needs this title for Form 2."></textarea>
          <span class="hint">At least 8 characters. The reviewer sees this with your name.</span>
        </div>`,
      footer: `<button type="button" class="btn btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn btn-primary" id="reason-confirm">${confirmLabel}</button>`
    });
    let done = false;
    modal.root.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => {
      modal.close();
      if (!done) { done = true; resolve(''); }
    }));
    modal.root.querySelector('#reason-confirm').addEventListener('click', () => {
      const value = modal.root.querySelector('#change-reason').value.trim();
      if (value.length < 8) {
        modal.root.querySelector('#change-reason').focus();
        toast('Give a reason of at least 8 characters.', 'warn');
        return;
      }
      done = true;
      modal.close();
      resolve(value);
    });
  });
}

/**
 * @param {object} opts
 * @param {object} opts.user signed-in staff member
 * @param {string} opts.key settings approval key
 * @param {string} opts.type change request type (e.g. 'book.create')
 * @param {string} [opts.targetId]
 * @param {string} opts.targetLabel human label used in the table
 * @param {object} [opts.before]
 * @param {object} opts.proposed
 * @param {Function} opts.direct applies the change directly (administrators / approval switched off)
 * @param {string} opts.successMessage shown after a direct apply
 * @returns {Promise<{status: 'applied'|'queued'|'cancelled', outcome?: object}>}
 */
export async function runProtectedChange({
  user, key, type, targetId = null, targetLabel, before = null, proposed,
  direct, successMessage = 'Saved.'
}) {
  if (!(await approvalNeeded(user, key))) {
    const result = await direct();
    toast(successMessage, 'success');
    return { status: 'applied', outcome: result };
  }
  const reason = await askChangeReason();
  if (!reason) return { status: 'cancelled' };
  const outcome = await submitChange({ type, targetId, targetLabel, before, proposed, reason, actor: user });
  if (outcome.applied) {
    toast(successMessage, 'success');
    return { status: 'applied', outcome };
  }
  toast('Request submitted. An administrator will review it in the Approval Centre.', 'info');
  return { status: 'queued', outcome };
}
