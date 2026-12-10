/**
 * Student records and self-service profile updates.
 */
import { isDemoMode, repo } from '../core/db.js';
import { now, sortBy, unique } from '../core/util.js';
import { computeLoanStatus } from '../domain/circulation.js';
import { logActivity } from './activity.js';
import { updateStudentAccount } from './accounts.js';

export const CLASS_OPTIONS = [
  '1 Science 1', '1 Science 2', '1 Science 3', '1 Arts 1', '1 Arts 2', '1 Business 1', '1 Business 2',
  '2 Science 1', '2 Science 2', '2 Science 3', '2 Arts 1', '2 Arts 2', '2 Business 1', '2 Business 2',
  '3 Science 1', '3 Science 2', '3 Science 3', '3 Arts 1', '3 Arts 2', '3 Arts 3', '3 Business 1', '3 Business 2'
];

export async function listStudents() {
  return sortBy(await repo.list('students', {}), 'fullName', 'asc');
}

export async function getStudent(studentUid) {
  return repo.get('students', studentUid);
}

export async function findStudentByStudentId(studentId) {
  const rows = await repo.list('students', { where: [['studentId', '==', String(studentId || '').trim().toUpperCase()]] });
  return rows[0] || null;
}

/** Free-text + class + status filter, applied in memory (school-scale data). */
export function filterStudents(students, { q = '', klass = '', status = 'active' } = {}) {
  const term = String(q).trim().toLowerCase();
  return students.filter((student) => {
    if (status === 'active' && student.active === false) return false;
    if (status === 'inactive' && student.active !== false) return false;
    if (klass && student.class !== klass) return false;
    if (term) {
      const haystack = [student.fullName, student.studentId, student.class, student.email].join(' ').toLowerCase();
      if (!haystack.includes(term)) return false;
    }
    return true;
  });
}

export function classList(students = []) {
  return unique([...CLASS_OPTIONS, ...students.map((s) => s.class)]).filter(Boolean);
}

/**
 * Everything a staff member needs on one student: current loans, history,
 * reservations and account state.
 */
export async function studentOverview(studentUid) {
  const student = await repo.get('students', studentUid);
  if (!student) throw new Error('Student not found.');
  const [loans, reservations] = await Promise.all([
    repo.list('loans', { where: [['studentUid', '==', studentUid]] }),
    repo.list('reservations', { where: [['studentUid', '==', studentUid]] })
  ]);
  const activeLoans = loans.filter((l) => computeLoanStatus(l) !== 'returned');
  const overdue = activeLoans.filter((l) => computeLoanStatus(l) === 'overdue');
  return {
    student,
    loans: sortBy(loans, 'borrowDate', 'desc'),
    activeLoans: sortBy(activeLoans, 'dueDate', 'asc'),
    overdue,
    reservations: sortBy(reservations, 'createdAt', 'desc'),
    stats: {
      totalBorrowed: loans.length,
      active: activeLoans.length,
      overdue: overdue.length,
      reservations: reservations.filter((r) => ['pending', 'ready'].includes(r.status)).length
    }
  };
}

/** Fields a student may change on their own record. */
export const SELF_EDITABLE_FIELDS = ['email', 'interests'];

/**
 * Student self-service update. Name and class changes need library staff so
 * that records stay consistent with the school register.
 */
export async function updateOwnProfile(studentUid, patch, actor) {
  const student = await repo.get('students', studentUid);
  if (!student) throw new Error('Student record not found.');
  const clean = {};
  if (patch.interests !== undefined) {
    clean.interests = Array.isArray(patch.interests) ? unique(patch.interests).slice(0, 12) : [];
  }
  if (patch.email !== undefined) {
    clean.email = String(patch.email || '').trim().toLowerCase();
  }
  clean.updatedAt = now();
  await repo.update('students', studentUid, clean);
  await logActivity({
    actor, action: 'student.update', entityType: 'student', entityId: studentUid,
    details: `Updated own profile${clean.interests ? ` · ${clean.interests.length} interests` : ''}`
  });
  return { ...student, ...clean };
}

/** Re-apply staff-maintained fields (used by the staff student editor). */
export async function updateStudentRecord(studentUid, patch, actor) {
  return updateStudentAccount(studentUid, patch, actor);
}

export function studentDisplay(student) {
  if (!student) return 'Unknown student';
  return `${student.fullName} · ${student.studentId}`;
}

export function isStudentActive(student) {
  return Boolean(student) && student.active !== false;
}

export { isDemoMode };
