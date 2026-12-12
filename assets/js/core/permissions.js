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

const ALL_STAFF = ['dashboard.view', 'profile.edit'];

/**
 * Default permissions per role. Individual staff accounts can override any
 * entry (`staff.permissionOverrides`) — an administrator may grant or revoke a
 * permission per person from Staff Management.
 *
 * `super_admin` is the administrator role: the wildcard covers governance
 * permissions (approvals, appointments, settings, staff administration).
 */
export const PERMISSIONS = {
  super_admin: ['*'],
  librarian: [
    ...ALL_STAFF,
    'books.view', 'books.manage', 'books.edit', 'copies.manage', 'shelves.manage', 'classification.view',
    'circulation.issue', 'circulation.return',
    'reservations.view', 'reservations.manage',
    'students.view', 'students.manage', 'students.register',
    'digital.view', 'digital.manage',
    'reports.view', 'reports.export',
    'notifications.view', 'notifications.send',
    'approvals.submit', 'approvals.viewOwn',
    'support.create', 'support.manage',
    'logs.view', 'settings.view'
  ],
  library_staff: [
    ...ALL_STAFF,
    'books.view', 'classification.view',
    'circulation.issue', 'circulation.return',
    'reservations.view', 'reservations.manage',
    'students.view', 'students.register',
    'digital.view', 'notifications.view',
    'approvals.submit', 'approvals.viewOwn',
    'support.create'
  ],
  student: [
    'catalogue.view', 'loans.viewOwn', 'reservations.create',
    'digital.view', 'profile.edit', 'support.create'
  ]
};

/**
 * Every permission an administrator can toggle per staff account, grouped for
 * the management interface. `risky` marks governance rights.
 */
export const PERMISSION_CATALOG = [
  { group: 'Books', key: 'books.view', label: 'View books', description: 'See the catalogue, copies and shelf contents.' },
  { group: 'Books', key: 'books.manage', label: 'Add books', description: 'Submit new titles (administrators apply them directly).' },
  { group: 'Books', key: 'books.edit', label: 'Edit books', description: 'Submit edits to bibliographic details.' },
  { group: 'Books', key: 'books.delete', label: 'Delete or archive books', description: 'Archive or remove titles from the catalogue.' },
  { group: 'Books', key: 'copies.manage', label: 'Manage copies', description: 'Add copies, change condition or move a copy to another shelf.' },
  { group: 'Books', key: 'shelves.manage', label: 'Manage shelves', description: 'Create and edit shelves, capacity and location.' },
  { group: 'Books', key: 'classification.view', label: 'Book classification', description: 'Open the classification and preference workspace.' },
  { group: 'Circulation', key: 'circulation.issue', label: 'Process borrowing', description: 'Issue books at the desk.' },
  { group: 'Circulation', key: 'circulation.return', label: 'Process returns', description: 'Return, renew and record condition.' },
  { group: 'Circulation', key: 'reservations.view', label: 'View reservations', description: 'See the reservation queue.' },
  { group: 'Circulation', key: 'reservations.manage', label: 'Manage reservations', description: 'Hold copies, release holds and cancel requests.' },
  { group: 'People', key: 'students.view', label: 'View students', description: 'Open the student register and borrowing history.' },
  { group: 'People', key: 'students.register', label: 'Register students', description: 'Create student accounts.' },
  { group: 'People', key: 'students.manage', label: 'Manage students', description: 'Edit student records and activation.' },
  { group: 'Digital & notices', key: 'digital.view', label: 'Digital library', description: 'Open the digital library.' },
  { group: 'Digital & notices', key: 'digital.manage', label: 'Upload digital resources', description: 'Upload PDFs and publish them.' },
  { group: 'Digital & notices', key: 'notifications.view', label: 'View notifications', description: 'Read library notices.' },
  { group: 'Digital & notices', key: 'notifications.send', label: 'Manage notifications', description: 'Send announcements to students and staff.' },
  { group: 'Insight', key: 'reports.view', label: 'View reports', description: 'Open reports and analytics.' },
  { group: 'Insight', key: 'reports.export', label: 'Export reports', description: 'Download CSV exports and print reports.' },
  { group: 'Insight', key: 'logs.view', label: 'View activity log', description: 'Read the full audit trail.' },
  { group: 'Governance', key: 'approvals.submit', label: 'Submit change requests', description: 'Propose book, shelf, digital and settings changes.' },
  { group: 'Governance', key: 'approvals.review', label: 'Review change requests', description: 'Approve or reject staff change requests. High risk.', risky: true },
  { group: 'Governance', key: 'staff.manage', label: 'Manage staff accounts', description: 'Create staff, suspend, reset access and set permissions.', risky: true },
  { group: 'Governance', key: 'admin.appoint', label: 'Appoint administrators', description: 'Request or approve administrator privileges.', risky: true },
  { group: 'Governance', key: 'settings.view', label: 'View settings', description: 'Open the settings information centre.' },
  { group: 'Governance', key: 'settings.manage', label: 'Change settings', description: 'Edit library policy, school details and approval rules.', risky: true },
  { group: 'Governance', key: 'support.create', label: 'Report problems', description: 'Submit support tickets.' },
  { group: 'Governance', key: 'support.manage', label: 'Support desk', description: 'Review and resolve all support tickets.', risky: true }
];

export const PERMISSION_KEYS = PERMISSION_CATALOG.map((entry) => entry.key);

/** Default permission list for a role (no overrides applied). */
export function defaultPermissions(role) {
  const granted = PERMISSIONS[role] || [];
  if (granted.includes('*')) return PERMISSION_KEYS.slice();
  return granted.slice();
}

/**
 * Effective permission check. Per-account overrides win over role defaults so
 * an administrator can revoke a specific capability from one person.
 * @param {{role?: string, permissionOverrides?: object, profile?: {permissionOverrides?: object}}|null} user
 * @param {string} permission
 */
export function can(user, permission) {
  if (!user || !user.role) return false;
  const overrides = user.permissionOverrides || (user.profile && user.profile.permissionOverrides) || null;
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, permission)) {
    return overrides[permission] === true;
  }
  const granted = PERMISSIONS[user.role] || [];
  return granted.includes('*') || granted.includes(permission);
}

export function canAny(user, list = []) {
  return list.some((p) => can(user, p));
}

export function isAdministrator(user) {
  return Boolean(user && user.role === ROLES.SUPER_ADMIN);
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
  { id: 'classification', label: 'Book Classification', icon: 'filter', route: '#/classification', permission: 'classification.view' },
  { id: 'approvals', label: 'Approval Centre', icon: 'checkCircle', route: '#/approvals', permission: 'approvals.submit' },
  { id: 'reports', label: 'Reports & Analytics', icon: 'chart', route: '#/reports', permission: 'reports.view' },
  { id: 'notifications', label: 'Notifications', icon: 'bell', route: '#/notifications', permission: 'notifications.view' },
  { id: 'staff', label: 'Staff Management', icon: 'shield', route: '#/staff', permission: 'staff.manage' },
  { id: 'support', label: 'Help & Support', icon: 'help', route: '#/support', permission: 'support.create' },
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
  { id: 'profile', label: 'My Profile', icon: 'user', route: '#/profile', permission: 'profile.edit' },
  { id: 'support', label: 'Help & Support', icon: 'help', route: '#/support', permission: 'support.create' }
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
  classification: 'classification.view',
  approvals: 'approvals.submit',
  reports: 'reports.view',
  notifications: 'notifications.view',
  staff: 'staff.manage',
  support: 'support.create',
  settings: 'settings.view'
};
