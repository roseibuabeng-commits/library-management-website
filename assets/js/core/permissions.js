/**
 * Role based access control.
 * These checks drive navigation and UI affordances only — the same rules are
 * enforced independently by Firestore/Storage Security Rules and Cloud
 * Functions. Never treat this file as the security boundary.
 */
export const ROLES = {
  SUPER_ADMIN: 'super_admin',
  LIBRARIAN: 'librarian',
  LIBRARY_STAFF: 'library_staff',
  STUDENT: 'student'
};

export const STAFF_ROLES = [ROLES.SUPER_ADMIN, ROLES.LIBRARIAN, ROLES.LIBRARY_STAFF];

export const ROLE_LABELS = {
  super_admin: 'Super Admin',
  librarian: 'Librarian',
  library_staff: 'Library Staff',
  student: 'Student'
};

export const ROLE_DESCRIPTIONS = {
  super_admin: 'Full access: staff accounts, library policy, all records and reports.',
  librarian: 'Manages the collection, circulation, students, reservations and reports.',
  library_staff: 'Handles day-to-day circulation at the desk. No administrative settings.',
  student: 'Browses the catalogue, reserves books and manages personal records only.'
};

const ALL_STAFF = ['dashboard.view'];

export const PERMISSIONS = {
  super_admin: ['*'],
  librarian: [
    ...ALL_STAFF,
    'books.view', 'books.manage', 'copies.manage', 'shelves.manage',
    'circulation.issue', 'circulation.return',
    'reservations.view', 'reservations.manage',
    'students.view', 'students.manage',
    'digital.view', 'digital.manage',
    'reports.view', 'notifications.send', 'notifications.view',
    'settings.view', 'logs.view'
  ],
  library_staff: [
    ...ALL_STAFF,
    'books.view',
    'circulation.issue', 'circulation.return',
    'reservations.view', 'reservations.manage',
    'students.view',
    'digital.view', 'notifications.view'
  ],
  student: [
    'catalogue.view', 'loans.viewOwn', 'reservations.create', 'digital.view', 'profile.edit'
  ]
};

/**
 * @param {{role?: string}|null} user
 * @param {string} permission
 * @returns {boolean}
 */
export function can(user, permission) {
  if (!user || !user.role) return false;
  const granted = PERMISSIONS[user.role] || [];
  return granted.includes('*') || granted.includes(permission);
}

export function canAny(user, list = []) {
  return list.some((p) => can(user, p));
}

export function isStaffRole(role) {
  return STAFF_ROLES.includes(role);
}

export function isStaff(user) {
  return Boolean(user && isStaffRole(user.role));
}

export function isStudent(user) {
  return Boolean(user && user.role === ROLES.STUDENT);
}

/** Navigation for the staff console. Order follows the school's workflow. */
export const STAFF_NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', route: '#/dashboard', permission: 'dashboard.view' },
  { id: 'books', label: 'Books Collection', icon: 'books', route: '#/books', permission: 'books.view' },
  { id: 'add-book', label: 'Add New Book', icon: 'bookPlus', route: '#/books/new', permission: 'books.manage' },
  { id: 'shelves', label: 'Library Shelves', icon: 'shelves', route: '#/shelves', permission: 'shelves.manage' },
  { id: 'circulation', label: 'Borrowing & Returns', icon: 'swap', route: '#/circulation', permission: 'circulation.issue' },
  { id: 'reservations', label: 'Reservations', icon: 'bookmark', route: '#/reservations', permission: 'reservations.view' },
  { id: 'students', label: 'Students', icon: 'users', route: '#/students', permission: 'students.view' },
  { id: 'digital', label: 'Digital Library', icon: 'fileText', route: '#/digital', permission: 'digital.view' },
  { id: 'reports', label: 'Reports & Analytics', icon: 'chart', route: '#/reports', permission: 'reports.view' },
  { id: 'notifications', label: 'Notifications', icon: 'bell', route: '#/notifications', permission: 'notifications.view' },
  { id: 'staff', label: 'Staff Management', icon: 'shield', route: '#/staff', permission: 'staff.manage' },
  { id: 'settings', label: 'System Settings', icon: 'settings', route: '#/settings', permission: 'settings.view' }
];

/** Navigation for the student portal. */
export const STUDENT_NAV = [
  { id: 'dashboard', label: 'My Dashboard', icon: 'dashboard', route: '#/dashboard', permission: 'loans.viewOwn' },
  { id: 'catalogue', label: 'Browse Catalogue', icon: 'books', route: '#/catalogue', permission: 'catalogue.view' },
  { id: 'loans', label: 'My Borrowing', icon: 'swap', route: '#/loans', permission: 'loans.viewOwn' },
  { id: 'reservations', label: 'My Reservations', icon: 'bookmark', route: '#/reservations', permission: 'reservations.create' },
  { id: 'digital', label: 'Digital Library', icon: 'fileText', route: '#/digital', permission: 'digital.view' },
  { id: 'notifications', label: 'Notifications', icon: 'bell', route: '#/notifications', permission: 'profile.edit' },
  { id: 'profile', label: 'My Profile', icon: 'user', route: '#/profile', permission: 'profile.edit' }
];

export function navFor(user, nav) {
  return nav.filter((item) => can(user, item.permission));
}

/** Permission required to see each staff view (router guard). */
export const STAFF_ROUTE_GUARD = {
  '': 'dashboard.view',
  dashboard: 'dashboard.view',
  books: 'books.view',
  'books/new': 'books.manage',
  'books/:id': 'books.view',
  shelves: 'shelves.manage',
  circulation: 'circulation.issue',
  reservations: 'reservations.view',
  students: 'students.view',
  digital: 'digital.view',
  reports: 'reports.view',
  notifications: 'notifications.view',
  staff: 'staff.manage',
  settings: 'settings.view'
};
