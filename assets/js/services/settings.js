/**
 * Library policy settings (single Firestore document: settings/library).
 * Cached in memory; every workflow reads its limits from here so that changes
 * made in System Settings take effect immediately.
 */
import { repo } from '../core/db.js';
import { now } from '../core/util.js';

export const SETTINGS_ID = 'library';

export const DEFAULT_SETTINGS = {
  id: SETTINGS_ID,
  schoolName: 'Tema Secondary School',
  libraryName: 'TSS Library',
  motto: 'Knowledge, Discipline, Service',
  address: 'Community 11, Tema, Greater Accra Region, Ghana',
  phone: '+233 24 555 0100',
  email: 'tsslibrarymanagement@gmail.com',
  academicYear: '2025/2026',
  maxBooksPerStudent: 3,
  loanDurationDays: 14,
  maxRenewals: 1,
  renewalExtensionDays: 7,
  reservationLimit: 2,
  reservationHoldDays: 3,
  blockOverdueBorrowers: true,
  allowStudentSelfRegistration: true,
  requireStaffApprovalForStudents: false,
  notifyOnReservationReady: true,
  notifyOverdueDaysBefore: 2,
  digitalAllowDownloadDefault: true,
  digitalMaxFileSizeMb: 25,
  weeklyOpeningHours: 'Mon–Fri 8:00 am – 5:00 pm · Sat 9:00 am – 1:00 pm',
  // Library policies written out for readers and staff.
  returnPolicy: 'Return books to the circulation desk by the due date. Books may be returned during library hours; the desk scans the copy label and stamps the return.',
  overduePolicy: 'Overdue borrowers are notified and cannot borrow again until the book is returned. Repeated lateness is reported to the form tutor.',
  lostDamagedPolicy: 'A lost or damaged copy must be reported immediately. The borrower replaces the copy or pays its current value; the record is marked lost or damaged.',
  approvalRequiredFor: {
    bookAdd: true, bookEdit: true, copyCount: true, shelfMove: true,
    bookArchive: true, classification: true, digital: true, settings: true
  },
  approvalNotifyReviewers: true,
  // Public homepage controls (approved for publication by the school).
  publicStatistics: true,
  publicAnnouncement: 'Library open Monday to Friday 8:00 am – 5:00 pm and Saturday 9:00 am – 1:00 pm. Bring your student ID card to borrow.',
  updatedAt: null,
  updatedBy: null
};

/** Fields a Super Admin may change through System Settings. */
export const EDITABLE_SETTING_FIELDS = [
  'schoolName', 'libraryName', 'motto', 'address', 'phone', 'email', 'academicYear',
  'maxBooksPerStudent', 'loanDurationDays', 'maxRenewals', 'renewalExtensionDays',
  'reservationLimit', 'reservationHoldDays', 'blockOverdueBorrowers',
  'allowStudentSelfRegistration', 'requireStaffApprovalForStudents',
  'notifyOnReservationReady', 'notifyOverdueDaysBefore',
  'digitalAllowDownloadDefault', 'digitalMaxFileSizeMb', 'weeklyOpeningHours',
  'returnPolicy', 'overduePolicy', 'lostDamagedPolicy',
  'approvalRequiredFor', 'approvalNotifyReviewers',
  'publicStatistics', 'publicAnnouncement'
];

let cache = null;
let inFlight = null;

/** @returns {Promise<typeof DEFAULT_SETTINGS>} */
export async function getSettings(force = false) {
  if (cache && !force) return cache;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const doc = await repo.get('settings', SETTINGS_ID);
      cache = { ...DEFAULT_SETTINGS, ...(doc || {}) };
    } catch (err) {
      console.warn('[tss] could not load settings, using defaults', err);
      cache = { ...DEFAULT_SETTINGS };
    }
    return cache;
  })().finally(() => { inFlight = null; });
  return inFlight;
}

export function cachedSettings() {
  return cache || { ...DEFAULT_SETTINGS };
}

export async function saveSettings(patch, actor) {
  const clean = {};
  for (const key of EDITABLE_SETTING_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) clean[key] = patch[key];
  }
  clean.updatedAt = now();
  clean.updatedBy = actor ? actor.uid : null;
  const existing = await repo.get('settings', SETTINGS_ID);
  if (existing) {
    await repo.update('settings', SETTINGS_ID, clean);
  } else {
    await repo.create('settings', { ...DEFAULT_SETTINGS, ...clean }, SETTINGS_ID);
  }
  cache = { ...(cache || DEFAULT_SETTINGS), ...clean };
  return cache;
}

/** Policy object used by circulation and reservation rules. */
export function policyFromSettings(settings = cachedSettings()) {
  return {
    maxBooksPerStudent: Number(settings.maxBooksPerStudent) || 3,
    loanDurationDays: Number(settings.loanDurationDays) || 14,
    maxRenewals: Number(settings.maxRenewals) || 0,
    renewalExtensionDays: Number(settings.renewalExtensionDays) || 7,
    reservationLimit: Number(settings.reservationLimit) || 2,
    reservationHoldDays: Number(settings.reservationHoldDays) || 3,
    blockOverdueBorrowers: settings.blockOverdueBorrowers !== false,
    notifyOverdueDaysBefore: Number(settings.notifyOverdueDaysBefore) || 2,
    digitalAllowDownloadDefault: settings.digitalAllowDownloadDefault !== false,
    digitalMaxFileSizeMb: Number(settings.digitalMaxFileSizeMb) || 25
  };
}
