/**
 * Administrator approval system.
 * ---------------------------------------------------------------------------
 * Staff with `approvals.submit` cannot write official book, shelf, digital or
 * settings records directly. Instead they submit a proposal that is stored as a
 * `changeRequests` document. An administrator (Super Admin, or a staff member
 * explicitly granted `approvals.review`) inspects the before/after data and
 * approves, rejects, or asks for more information.
 *
 * In demo mode the proposal is applied locally by `applyProposal` once approved.
 * In Firebase mode `submitChangeRequest` / `reviewChangeRequest` run the same
 * workflow in a Cloud Function with the Admin SDK, so the client can never skip
 * the gate (see firestore.rules — staff have no write access to `books`).
 *
 * Routine circulation (issue, return, renew, hold) is deliberately *not* part of
 * the approval flow: it is governed by the circulation permissions instead.
 */
import { repo, isDemoMode } from '../core/db.js';
import { can, isAdministrator } from '../core/permissions.js';
import { notify } from './notifications.js';
import { logActivity } from './activity.js';
import { now, sortBy, uid } from '../core/util.js';
import { escapeHtml as esc } from '../core/util.js';
import * as booksSvc from './books.js';
import * as shelvesSvc from './shelves.js';
import * as digitalSvc from './digital.js';
import * as settingsSvc from './settings.js';
import { callFunction } from './functions.js';

export const REQUEST_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  INFO: 'info_requested',
  CANCELLED: 'cancelled'
};

export const REQUEST_TYPES = {
  'book.create': { label: 'New book', entity: 'book', icon: 'bookPlus', tone: 'teal' },
  'book.update': { label: 'Book edit', entity: 'book', icon: 'edit', tone: 'blue' },
  'book.copies': { label: 'Add copies', entity: 'book', icon: 'copy', tone: 'teal' },
  'book.archive': { label: 'Archive book', entity: 'book', icon: 'archive', tone: 'red' },
  'book.restore': { label: 'Restore book', entity: 'book', icon: 'undo', tone: 'green' },
  'book.classify': { label: 'Change classification', entity: 'book', icon: 'filter', tone: 'purple' },
  'shelf.create': { label: 'New shelf', entity: 'shelf', icon: 'shelves', tone: 'teal' },
  'shelf.update': { label: 'Shelf edit', entity: 'shelf', icon: 'edit', tone: 'blue' },
  'shelf.archive': { label: 'Archive shelf', entity: 'shelf', icon: 'archive', tone: 'red' },
  'digital.create': { label: 'New digital resource', entity: 'digitalResource', icon: 'fileText', tone: 'purple' },
  'digital.update': { label: 'Digital resource edit', entity: 'digitalResource', icon: 'edit', tone: 'blue' },
  'digital.delete': { label: 'Remove digital resource', entity: 'digitalResource', icon: 'trash', tone: 'red' },
  'settings.update': { label: 'Library settings change', entity: 'settings', icon: 'settings', tone: 'amber' }
};

export function requestMeta(type) {
  return REQUEST_TYPES[type] || { label: type || 'Change', entity: 'record', icon: 'clipboard', tone: 'default' };
}

export function statusMeta(status) {
  return {
    pending: { label: 'Pending', tone: 'amber' },
    approved: { label: 'Approved', tone: 'green' },
    rejected: { label: 'Rejected', tone: 'red' },
    info_requested: { label: 'More information needed', tone: 'blue' },
    cancelled: { label: 'Withdrawn', tone: 'default' }
  }[status] || { label: status || 'Unknown', tone: 'default' };
}

/** True when this user must submit a request instead of writing directly. */
/**
 * Whether a specific protected action must go through approval, honouring the
 * administrator's switches in Settings → Approvals.
 * @param {object} user
 * @param {'bookAdd'|'bookEdit'|'copyCount'|'shelfMove'|'bookArchive'|'classification'|'digital'|'settings'} key
 */
export async function approvalNeeded(user, key) {
  if (!requiresApproval(user)) return false;
  const settings = await settingsSvc.getSettings();
  const flags = settings.approvalRequiredFor || settingsSvc.DEFAULT_SETTINGS.approvalRequiredFor || {};
  return flags[key] !== false;
}

export function requiresApproval(user) {
  return !isAdministrator(user);
}

/** True when this user may review requests. */
export function canReview(user) {
  return can(user, 'approvals.review') && !user?.suspended;
}

/* --------------------------------------------------------------- queries */
export async function listRequests({ status = '', type = '', requesterUid = '', q = '', limit = 300 } = {}) {
  let rows = await repo.list('changeRequests', {});
  if (status === 'open') rows = rows.filter((r) => [REQUEST_STATUS.PENDING, REQUEST_STATUS.INFO].includes(r.status));
  else if (status) rows = rows.filter((r) => r.status === status);
  if (type) rows = rows.filter((r) => r.type === type);
  if (requesterUid) rows = rows.filter((r) => r.requestedByUid === requesterUid);
  const query = String(q || '').trim().toLowerCase();
  if (query) {
    rows = rows.filter((r) => [r.targetLabel, r.reason, r.requestedByName, r.summary, r.type]
      .join(' ').toLowerCase().includes(query));
  }
  return sortBy(rows, 'createdAt', 'desc').slice(0, limit);
}

export async function getRequest(id) {
  return repo.get('changeRequests', id);
}

export async function requestCounts() {
  const rows = await repo.list('changeRequests', {});
  const counts = { total: rows.length, pending: 0, info: 0, approved: 0, rejected: 0, cancelled: 0 };
  for (const row of rows) {
    if (counts[row.status] !== undefined) counts[row.status] += 1;
  }
  counts.open = counts.pending + counts.info;
  return counts;
}

export async function pendingRequestsForStaff(uidValue) {
  const rows = await listRequests({ requesterUid: uidValue, status: 'open' });
  return rows;
}

/* -------------------------------------------------------------- submission */
function buildSummary(type, targetLabel, proposed = {}) {
  const meta = requestMeta(type);
  const detail = [];
  if (type === 'book.create') {
    detail.push(proposed.book?.title || 'Untitled', `${proposed.copies || 1} copies`);
  } else if (type === 'book.copies') {
    detail.push(`+${proposed.count} copies`);
  } else if (type === 'book.update' || type === 'book.classify') {
    detail.push(Object.keys(proposed.patch || {}).slice(0, 4).join(', '));
  } else if (type === 'settings.update') {
    detail.push(Object.keys(proposed.patch || {}).slice(0, 5).join(', '));
  } else if (type === 'digital.create') {
    detail.push(proposed.resource?.title || 'Resource');
  }
  return `${meta.label}: ${targetLabel}${detail.filter(Boolean).length ? ` — ${detail.filter(Boolean).join(' · ')}` : ''}`;
}

async function notifyReviewers(request) {
  const staff = await repo.list('staff', {}).catch(() => []);
  const reviewers = staff.filter((member) => member.active !== false && member.suspended !== true
    && (member.role === 'super_admin' || (member.permissionOverrides && member.permissionOverrides['approvals.review'] === true)));
  await Promise.all(reviewers.map((member) => notify({
    userUid: member.id,
    type: 'announcement',
    title: 'New change request awaiting approval',
    message: `${request.requestedByName} submitted “${request.targetLabel}” for review: ${request.reason}`,
    link: '/staff/my-requests.html'
  })));
  return reviewers.length;
}

/**
 * Submit a change. Administrators apply it immediately; everybody else creates
 * a pending request that an administrator must review.
 *
 * @param {{type: string, targetId?: string, targetLabel: string, before?: object|null, proposed: object, reason: string, actor: object}} input
 * @returns {Promise<{applied: boolean, request?: object, result?: any}>}
 */
export async function submitChange(input) {
  const type = String(input.type || '');
  if (!REQUEST_TYPES[type]) throw new Error('Unknown change type.');
  const reason = String(input.reason || '').trim();
  if (reason.length < 8) throw new Error('Give a short reason for the change (at least 8 characters).');
  const actor = input.actor || {};
  if (!actor.uid) throw new Error('Sign in to submit a change.');

  // Administrators keep a direct path — and it is still audited.
  if (!requiresApproval(actor)) {
    const result = await applyProposal({ type, targetId: input.targetId, proposed: input.proposed, actor });
    await logActivity({
      actor, action: 'change.direct', entityType: requestMeta(type).entity,
      entityId: input.targetId || null,
      details: `Applied directly (administrator): ${input.targetLabel}`,
      result: 'success'
    });
    return { applied: true, result };
  }

  if (!can(actor, 'approvals.submit')) {
    throw new Error('You do not have permission to submit changes for approval.');
  }

  const request = {
    id: uid('req_'),
    type,
    entityType: requestMeta(type).entity,
    targetId: input.targetId || null,
    targetLabel: String(input.targetLabel || 'Untitled').slice(0, 160),
    before: sanitize(input.before),
    proposed: sanitize(input.proposed),
    reason,
    summary: buildSummary(type, input.targetLabel, input.proposed),
    status: REQUEST_STATUS.PENDING,
    requestedByUid: actor.uid,
    requestedByName: actor.name || actor.profile?.fullName || 'Staff member',
    requestedByRole: actor.role || 'library_staff',
    createdAt: now(),
    reviewedByUid: null,
    reviewedByName: null,
    reviewedAt: null,
    reviewComments: '',
    infoMessage: '',
    appliedAt: null
  };

  if (!isDemoMode) {
    // Server-side path: the function repeats every permission check and writes
    // the request with the Admin SDK.
    return callFunction('submitChangeRequest', {
      type, targetId: request.targetId, targetLabel: request.targetLabel,
      before: request.before, proposed: request.proposed, reason
    });
  }

  await repo.create('changeRequests', request, request.id);
  await notifyReviewers(request);
  await logActivity({
    actor, action: 'request.create', entityType: 'changeRequest', entityId: request.id,
    details: `Submitted ${requestMeta(type).label.toLowerCase()} for “${request.targetLabel}”`,
    result: 'pending', requestId: request.id
  });
  return { applied: false, request };
}

function sanitize(value) {
  if (value == null) return null;
  return JSON.parse(JSON.stringify(value, (key, val) => {
    if (typeof val === 'function' || val instanceof Blob) return undefined;
    return val;
  }));
}

/* ------------------------------------------------------------- application */
/**
 * Apply an approved proposal to the official records. Runs as the reviewing
 * administrator, so downstream services log the right actor.
 */
async function applyProposal(request, reviewer = null) {
  const actor = reviewer || request.actor || { uid: 'system', name: 'Approval system', role: 'super_admin' };
  const proposed = request.proposed || {};
  const targetId = request.targetId;
  switch (request.type) {
    case 'book.create': {
      const out = await booksSvc.createBook(proposed.book || {}, actor, { copies: proposed.copies || 1, condition: proposed.condition });
      return out;
    }
    case 'book.update': {
      return booksSvc.updateBook(targetId, proposed.patch || {}, actor);
    }
    case 'book.classify': {
      return booksSvc.updateBook(targetId, proposed.patch || {}, actor);
    }
    case 'book.copies': {
      return booksSvc.addCopies(targetId, proposed.count || 1, actor, { condition: proposed.condition || 'good', shelfId: proposed.shelfId || null });
    }
    case 'book.archive':
      return booksSvc.archiveBook(targetId, actor);
    case 'book.restore':
      return booksSvc.restoreBook(targetId, actor);
    case 'shelf.create':
      return shelvesSvc.createShelf(proposed.shelf || {}, actor);
    case 'shelf.update':
      return shelvesSvc.updateShelf(targetId, proposed.patch || {}, actor);
    case 'shelf.archive':
      return shelvesSvc.archiveShelf(targetId, actor);
    case 'digital.create':
      return digitalSvc.createResourceFromUpload(proposed.resource || {}, actor);
    case 'digital.update':
      return digitalSvc.updateResource(targetId, proposed.patch || {}, actor);
    case 'digital.delete':
      return digitalSvc.deleteResource(targetId, actor);
    case 'settings.update':
      return settingsSvc.saveSettings(proposed.patch || {}, actor);
    default:
      throw new Error(`No handler for request type ${request.type}.`);
  }
}

/* ---------------------------------------------------------------- review */
async function loadForReview(id, reviewer) {
  const request = await getRequest(id);
  if (!request) throw new Error('That request no longer exists.');
  if (!canReview(reviewer)) throw new Error('Only an administrator can review change requests.');
  if (request.requestedByUid === reviewer.uid) {
    throw new Error('You cannot review your own request. Ask another administrator.');
  }
  if (![REQUEST_STATUS.PENDING, REQUEST_STATUS.INFO].includes(request.status)) {
    throw new Error('This request has already been decided.');
  }
  return request;
}

const REVIEW_ACTIONS = {
  approve: 'approved',
  reject: 'rejected',
  info: 'info_requested'
};

async function forwardReview(action, id, reviewer, comment) {
  const payload = { action, requestId: id, comment: String(comment || '').trim() };
  const result = await callFunction('reviewChangeRequest', payload);
  return result;
}

export async function approveRequest(id, reviewer, comment = '') {
  const request = await loadForReview(id, reviewer);
  if (!isDemoMode) {
    await forwardReview('approve', id, reviewer, comment);
    await logActivity({
      actor: reviewer, action: 'request.approve', entityType: 'changeRequest', entityId: id,
      details: `Approved “${request.targetLabel}”`, result: 'success', requestId: id
    });
    return { request: { ...request, status: REQUEST_STATUS.APPROVED } };
  }

  let result;
  try {
    result = await applyProposal(request, reviewer);
  } catch (err) {
    await repo.update('changeRequests', id, {
      status: REQUEST_STATUS.REJECTED,
      reviewedByUid: reviewer.uid,
      reviewedByName: reviewer.name,
      reviewedAt: now(),
      reviewComments: `Could not apply the change: ${err.message}`,
      applyError: err.message
    });
    await notify({
      userUid: request.requestedByUid,
      type: 'announcement',
      title: 'Change request could not be applied',
      message: `“${request.targetLabel}” was approved but could not be applied: ${err.message}`,
      link: '/staff/my-requests.html'
    });
    throw new Error(`The change could not be applied: ${err.message}`);
  }

  const patch = {
    status: REQUEST_STATUS.APPROVED,
    reviewedByUid: reviewer.uid,
    reviewedByName: reviewer.name,
    reviewedAt: now(),
    reviewComments: String(comment || '').trim(),
    appliedAt: now()
  };
  await repo.update('changeRequests', id, patch);
  await notify({
    userUid: request.requestedByUid,
    type: 'announcement',
    title: 'Your change request was approved',
    message: `“${request.targetLabel}” was approved by ${reviewer.name} and applied to the library records.${comment ? ` Note: ${comment}` : ''}`,
    link: '/staff/my-requests.html'
  });
  await logActivity({
    actor: reviewer, action: 'request.approve', entityType: 'changeRequest', entityId: id,
    details: `Approved ${requestMeta(request.type).label.toLowerCase()} “${request.targetLabel}”`,
    result: 'success', requestId: id
  });
  return { request: { ...request, ...patch }, result };
}

export async function rejectRequest(id, reviewer, comment, reason = '') {
  const request = await loadForReview(id, reviewer);
  const rejectionReason = String(reason || comment || '').trim();
  if (rejectionReason.length < 4) throw new Error('Give the staff member a reason for the rejection.');

  if (!isDemoMode) {
    await forwardReview('reject', id, reviewer, rejectionReason);
    await logActivity({
      actor: reviewer, action: 'request.reject', entityType: 'changeRequest', entityId: id,
      details: `Rejected “${request.targetLabel}”`, result: 'success', requestId: id
    });
    return { request: { ...request, status: REQUEST_STATUS.REJECTED } };
  }

  const patch = {
    status: REQUEST_STATUS.REJECTED,
    reviewedByUid: reviewer.uid,
    reviewedByName: reviewer.name,
    reviewedAt: now(),
    reviewComments: rejectionReason
  };
  await repo.update('changeRequests', id, patch);
  await notify({
    userUid: request.requestedByUid,
    type: 'announcement',
    title: 'Your change request was rejected',
    message: `“${request.targetLabel}” was rejected by ${reviewer.name}: ${rejectionReason}`,
    link: '/staff/my-requests.html'
  });
  await logActivity({
    actor: reviewer, action: 'request.reject', entityType: 'changeRequest', entityId: id,
    details: `Rejected “${request.targetLabel}” — ${rejectionReason}`, result: 'success', requestId: id
  });
  return { request: { ...request, ...patch } };
}

export async function requestMoreInformation(id, reviewer, message) {
  const request = await loadForReview(id, reviewer);
  const text = String(message || '').trim();
  if (text.length < 4) throw new Error('Explain what information you need.');
  if (!isDemoMode) {
    await forwardReview('info', id, reviewer, text);
    return { request: { ...request, status: REQUEST_STATUS.INFO } };
  }
  const patch = {
    status: REQUEST_STATUS.INFO,
    reviewedByUid: reviewer.uid,
    reviewedByName: reviewer.name,
    reviewedAt: now(),
    infoMessage: text
  };
  await repo.update('changeRequests', id, patch);
  await notify({
    userUid: request.requestedByUid,
    type: 'announcement',
    title: 'More information needed on your request',
    message: `${reviewer.name} needs more detail about “${request.targetLabel}”: ${text}`,
    link: '/staff/my-requests.html'
  });
  await logActivity({
    actor: reviewer, action: 'request.info', entityType: 'changeRequest', entityId: id,
    details: `Requested more information on “${request.targetLabel}”`, result: 'success', requestId: id
  });
  return { request: { ...request, ...patch } };
}

export async function cancelRequest(id, actor) {
  const request = await getRequest(id);
  if (!request) throw new Error('That request no longer exists.');
  if (request.requestedByUid !== actor.uid && !canReview(actor)) {
    throw new Error('You can only withdraw your own requests.');
  }
  if (![REQUEST_STATUS.PENDING, REQUEST_STATUS.INFO].includes(request.status)) {
    throw new Error('Only an undecided request can be withdrawn.');
  }
  if (!isDemoMode) {
    await callFunction('reviewChangeRequest', { action: 'cancel', requestId: id, comment: 'Withdrawn' });
    return;
  }
  await repo.update('changeRequests', id, {
    status: REQUEST_STATUS.CANCELLED,
    reviewedByUid: actor.uid,
    reviewedByName: actor.name,
    reviewedAt: now(),
    reviewComments: 'Withdrawn by the requester.'
  });
  await logActivity({
    actor, action: 'request.cancel', entityType: 'changeRequest', entityId: id,
    details: `Withdrew “${request.targetLabel}”`, result: 'success', requestId: id
  });
}

/** Fields an administrator can compare in the review dialog. */
export function diffRows(before, proposed) {
  const rows = [];
  const seen = new Set();
  const push = (field, oldValue, newValue) => {
    if (seen.has(field)) return;
    seen.add(field);
    const a = formatValue(oldValue);
    const b = formatValue(newValue);
    if (a === b) return;
    rows.push({ field, from: a, to: b });
  };
  const flatBefore = flatten(before);
  const flatAfter = flatten(proposed);
  for (const key of Object.keys(flatAfter)) push(key, flatBefore[key], flatAfter[key]);
  for (const key of Object.keys(flatBefore)) push(key, flatBefore[key], flatAfter[key]);
  return rows;
}

function flatten(value, prefix = '') {
  const out = {};
  if (value == null) return out;
  if (typeof value !== 'object' || Array.isArray(value)) {
    out[prefix || 'value'] = value;
    return out;
  }
  for (const [key, val] of Object.entries(value)) {
    const label = prefix ? `${prefix}.${key}` : key;
    if (val && typeof val === 'object' && !Array.isArray(val)) Object.assign(out, flatten(val, label));
    else out[label] = val;
  }
  return out;
}

function formatValue(value) {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) return value.join(', ') || '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export { applyProposal, esc };
