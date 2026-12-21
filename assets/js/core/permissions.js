/**
 * Role and permission rules for the offline library inventory.
 *
 * There are exactly two account types:
 *   super_admin   — Administrator, full control of the system
 *   library_staff — Library Staff, view records and perform only the tasks an
 *                   administrator explicitly allows
 *
 * These checks drive navigation and buttons. The services repeat the important
 * checks before writing, so editing the interface cannot grant extra rights.
 */
export const ROLES = {
  ADMIN: 'super_admin',
  STAFF: 'library_staff'
};

export const STAFF_ROLES = [ROLES.ADMIN, ROLES.STAFF];

export const ROLE_LABELS = {
  super_admin: 'Administrator',
  library_staff: 'Library Staff'
};

export const ROLE_DESCRIPTIONS = {
  super_admin: 'Full control: library information, shelves, categories, books, staff accounts, administrator requests and backups.',
  library_staff: 'Views the catalogue and shelves. Adding or updating records depends on the permissions the administrator grants.'
};

const ALL_STAFF = ['dashboard.view', 'profile.edit'];

export const PERMISSIONS = {
  super_admin: ['*'],
  library_staff: [
    ...ALL_STAFF,
    'books.view',
    'shelves.view',
    'classification.view'
  ]
};

export const PERMISSION_CATALOG = [
  { group: 'Books', key: 'books.view', label: 'View books', description: 'Search and view the catalogue, quantities and shelf locations.' },
  { group: 'Books', key: 'books.manage', label: 'Add books', description: 'Record new titles and physical copies.' },
  { group: 'Books', key: 'books.edit', label: 'Edit books', description: 'Update bibliographic details and shelf assignment.' },
  { group: 'Books', key: 'books.archive', label: 'Archive books', description: 'Archive or restore titles without deleting their record.' },
  { group: 'Books', key: 'copies.manage', label: 'Manage copies', description: 'Add copies and update condition or inventory status.' },
  { group: 'Shelves & categories', key: 'shelves.view', label: 'View shelves', description: 'See the shelf arrangement and exact locations.' },
  { group: 'Shelves & categories', key: 'shelves.manage', label: 'Manage shelves', description: 'Create and edit shelves, codes, descriptions and locations.' },
  { group: 'Shelves & categories', key: 'classification.view', label: 'View categories', description: 'Open the category and classification summary.' },
  { group: 'Shelves & categories', key: 'classification.manage', label: 'Reclassify books', description: 'Change the category, subject, level or reading purpose of a title.' },
  { group: 'Administration', key: 'staff.manage', label: 'Manage staff accounts', description: 'Create staff accounts, suspend access, reset passwords and assign permissions. High risk.', risky: true },
  { group: 'Administration', key: 'admin.appoint', label: 'Manage administrators', description: 'Review administrator access requests, approve or reject them and manage existing administrators. High risk.', risky: true },
  { group: 'Administration', key: 'settings.view', label: 'View library settings', description: 'Open library information and backup tools.' },
  { group: 'Administration', key: 'settings.manage', label: 'Change library settings', description: 'Edit library information and restore backups. High risk.', risky: true },
  { group: 'Administration', key: 'logs.view', label: 'View activity log', description: 'Read the audit trail of records and administrator decisions.' }
];

export const PERMISSION_KEYS = PERMISSION_CATALOG.map((entry) => entry.key);

export function defaultPermissions(role) {
  const granted = PERMISSIONS[role] || [];
  if (granted.includes('*')) return PERMISSION_KEYS.slice();
  return granted.slice();
}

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
  return list.some((permission) => can(user, permission));
}

export function isAdministrator(user) {
  return Boolean(user && user.role === ROLES.ADMIN);
}

export function isStaffRole(role) {
  return STAFF_ROLES.includes(role);
}

export function isStaff(user) {
  return Boolean(user && isStaffRole(user.role));
}
