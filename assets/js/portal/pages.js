/**
 * Page registry for the TSS Library multi-page portals.
 *
 * Each entry is one HTML document. `module` is imported only when that page is
 * actually opened, so a page loads the JavaScript it needs and nothing else.
 * `defaults` seeds query parameters for pages that reuse a shared workspace
 * (for example `returns.html` opens the circulation view on its return tab).
 */

const staffViews = {
  dashboard: () => import('../views/staff/dashboard.js'),
  books: () => import('../views/staff/books.js'),
  bookForm: () => import('../views/staff/book-form.js'),
  shelves: () => import('../views/staff/shelves.js'),
  circulation: () => import('../views/staff/circulation.js'),
  reservations: () => import('../views/staff/reservations.js'),
  students: () => import('../views/staff/students.js'),
  digital: () => import('../views/staff/digital.js'),
  classification: () => import('../views/staff/classification.js'),
  approvals: () => import('../views/staff/approvals.js'),
  reports: () => import('../views/staff/reports.js'),
  notifications: () => import('../views/staff/notifications.js'),
  staff: () => import('../views/staff/staff.js'),
  support: () => import('../views/staff/support.js'),
  settings: () => import('../views/staff/settings.js'),
  profile: () => import('../views/staff/profile.js'),
  requestAdmin: () => import('../views/staff/request-admin.js')
};

const studentViews = {
  dashboard: () => import('../views/student/dashboard.js'),
  catalogue: () => import('../views/student/catalogue.js'),
  bookDetails: () => import('../views/student/book-details.js'),
  loans: () => import('../views/student/loans.js'),
  reservations: () => import('../views/student/reservations.js'),
  digital: () => import('../views/student/digital.js'),
  recommendations: () => import('../views/student/recommendations.js'),
  notifications: () => import('../views/student/notifications.js'),
  profile: () => import('../views/student/profile.js'),
  support: () => import('../views/student/support.js')
};

const adminViews = {
  ...staffViews,
  permissions: () => import('../views/admin/permissions.js'),
  analytics: () => import('../views/admin/analytics.js')
};

/** @typedef {{title: string, module: () => Promise<any>, permission: string}} PageEntry */

export const PAGES = {
  staff: {
    dashboard: { title: 'Staff Dashboard', permission: 'dashboard.view', module: staffViews.dashboard },
    books: { title: 'Books Collection', permission: 'books.view', module: staffViews.books },
    'add-book': { title: 'Add New Book', permission: 'books.manage', module: staffViews.bookForm },
    'edit-book': { title: 'Edit Book', permission: 'books.manage', module: staffViews.bookForm },
    shelves: { title: 'Library Shelves', permission: 'shelves.manage', module: staffViews.shelves },
    borrowing: { title: 'Borrowing', permission: 'circulation.issue', module: staffViews.circulation, defaults: { tab: 'issue' } },
    returns: { title: 'Returns', permission: 'circulation.return', module: staffViews.circulation, defaults: { tab: 'return' } },
    'borrowed-books': { title: 'Borrowed Books', permission: 'circulation.issue', module: staffViews.circulation, defaults: { tab: 'active' } },
    'returned-books': { title: 'Returned Books', permission: 'circulation.return', module: staffViews.circulation, defaults: { tab: 'history' } },
    students: { title: 'Students', permission: 'students.view', module: staffViews.students },
    reservations: { title: 'Reservations', permission: 'reservations.view', module: staffViews.reservations },
    'digital-library': { title: 'Digital Library', permission: 'digital.view', module: staffViews.digital },
    classification: { title: 'Book Preferences & Categories', permission: 'classification.view', module: staffViews.classification },
    'my-requests': { title: 'My Approval Requests', permission: 'approvals.submit', module: staffViews.approvals },
    reports: { title: 'Reports', permission: 'reports.view', module: staffViews.reports },
    notifications: { title: 'Notifications', permission: 'notifications.view', module: staffViews.notifications },
    support: { title: 'Help & Support', permission: 'support.create', module: staffViews.support },
    settings: { title: 'Settings', permission: 'settings.view', module: staffViews.settings },
    profile: { title: 'My Profile', permission: 'profile.edit', module: staffViews.profile },
    'request-admin': { title: 'Request Administrator Access', permission: 'dashboard.view', module: staffViews.requestAdmin }
  },

  admin: {
    dashboard: { title: 'Administrator Dashboard', permission: 'dashboard.view', module: adminViews.dashboard },
    'book-management': { title: 'Book Management', permission: 'books.view', module: adminViews.books },
    'add-book': { title: 'Add New Book', permission: 'books.manage', module: adminViews.bookForm, nav: false },
    'edit-book': { title: 'Edit Book', permission: 'books.manage', module: adminViews.bookForm, nav: false },
    'shelf-management': { title: 'Shelf Management', permission: 'shelves.manage', module: adminViews.shelves },
    'borrowing-management': { title: 'Borrowing Management', permission: 'circulation.issue', module: adminViews.circulation, defaults: { tab: 'issue' } },
    'borrowed-books': { title: 'Borrowed Books', permission: 'circulation.issue', module: adminViews.circulation, defaults: { tab: 'active' } },
    'returned-books': { title: 'Returned Books', permission: 'circulation.return', module: adminViews.circulation, defaults: { tab: 'history' } },
    returns: { title: 'Returns', permission: 'circulation.return', module: adminViews.circulation, defaults: { tab: 'return' }, nav: false },
    'student-management': { title: 'Student Management', permission: 'students.view', module: adminViews.students },
    reservations: { title: 'Reservations', permission: 'reservations.view', module: adminViews.reservations },
    'digital-library': { title: 'Digital Library', permission: 'digital.view', module: adminViews.digital },
    classification: { title: 'Book Preferences & Categories', permission: 'classification.view', module: adminViews.classification },
    'staff-management': { title: 'Staff Management', permission: 'staff.manage', module: adminViews.staff },
    'staff-details': { title: 'Staff Details', permission: 'staff.manage', module: adminViews.staff, defaults: { tab: 'accounts' }, nav: false },
    permissions: { title: 'Staff Permissions', permission: 'staff.manage', module: adminViews.permissions },
    approvals: { title: 'Approval Centre', permission: 'approvals.submit', module: adminViews.approvals },
    'admin-appointments': { title: 'Administrator Appointments', permission: 'admin.appoint', module: adminViews.staff, defaults: { tab: 'appointments' } },
    'activity-logs': { title: 'Activity Logs', permission: 'logs.view', module: adminViews.staff, defaults: { tab: 'audit' } },
    reports: { title: 'Reports', permission: 'reports.view', module: adminViews.reports },
    analytics: { title: 'Analytics', permission: 'reports.view', module: adminViews.analytics },
    notifications: { title: 'Notifications', permission: 'notifications.view', module: adminViews.notifications },
    'support-tickets': { title: 'Support Tickets', permission: 'support.manage', module: adminViews.support },
    settings: { title: 'System Settings', permission: 'settings.view', module: adminViews.settings },
    profile: { title: 'My Profile', permission: 'profile.edit', module: adminViews.profile }
  },

  student: {
    dashboard: { title: 'My Dashboard', permission: 'loans.viewOwn', module: studentViews.dashboard },
    catalogue: { title: 'Book Catalogue', permission: 'catalogue.view', module: studentViews.catalogue },
    'book-details': { title: 'Book Details', permission: 'catalogue.view', module: studentViews.bookDetails, nav: false },
    'my-borrowings': { title: 'My Borrowed Books', permission: 'loans.viewOwn', module: studentViews.loans },
    reservations: { title: 'Book Reservations', permission: 'reservations.create', module: studentViews.reservations },
    'digital-library': { title: 'Digital Library', permission: 'digital.view', module: studentViews.digital },
    recommendations: { title: 'Reading Recommendations', permission: 'catalogue.view', module: studentViews.recommendations },
    notifications: { title: 'Notifications', permission: 'profile.edit', module: studentViews.notifications },
    profile: { title: 'My Profile', permission: 'profile.edit', module: studentViews.profile },
    support: { title: 'Help & Support', permission: 'support.create', module: studentViews.support }
  }
};

/**
 * Sidebar definition. Every item is a separate HTML page with its own
 * permission, so a staff member only sees what they may open.
 */
export const NAV = {
  staff: [
    { label: 'Overview', items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', file: 'dashboard.html', permission: 'dashboard.view' }
    ] },
    { label: 'Collection', items: [
      { id: 'books', label: 'Books Collection', icon: 'books', file: 'books.html', permission: 'books.view' },
      { id: 'add-book', label: 'Add New Book', icon: 'bookPlus', file: 'add-book.html', permission: 'books.manage' },
      { id: 'shelves', label: 'Library Shelves', icon: 'shelves', file: 'shelves.html', permission: 'shelves.manage' },
      { id: 'classification', label: 'Book Preferences & Categories', icon: 'filter', file: 'classification.html', permission: 'classification.view' },
      { id: 'digital-library', label: 'Digital Library', icon: 'fileText', file: 'digital-library.html', permission: 'digital.view' }
    ] },
    { label: 'Circulation', items: [
      { id: 'borrowing', label: 'Issue a Book', icon: 'swap', file: 'borrowing.html', permission: 'circulation.issue' },
      { id: 'returns', label: 'Process Return', icon: 'undo', file: 'returns.html', permission: 'circulation.return' },
      { id: 'borrowed-books', label: 'Borrowed Books', icon: 'clock', file: 'borrowed-books.html', permission: 'circulation.issue' },
      { id: 'returned-books', label: 'Returned Books', icon: 'checkCircle', file: 'returned-books.html', permission: 'circulation.return' },
      { id: 'reservations', label: 'Reservations', icon: 'bookmark', file: 'reservations.html', permission: 'reservations.view' }
    ] },
    { label: 'People', items: [
      { id: 'students', label: 'Students', icon: 'users', file: 'students.html', permission: 'students.view' }
    ] },
    { label: 'Approvals', items: [
      { id: 'my-requests', label: 'My Approval Requests', icon: 'checkCircle', file: 'my-requests.html', permission: 'approvals.submit' }
    ] },
    { label: 'Insight', items: [
      { id: 'reports', label: 'Reports', icon: 'chart', file: 'reports.html', permission: 'reports.view' },
      { id: 'notifications', label: 'Notifications', icon: 'bell', file: 'notifications.html', permission: 'notifications.view' }
    ] },
    { label: 'Support', items: [
      { id: 'support', label: 'Help & Support', icon: 'help', file: 'support.html', permission: 'support.create' }
    ] },
    { label: 'Account', items: [
      { id: 'profile', label: 'My Profile', icon: 'user', file: 'profile.html', permission: 'profile.edit' },
      { id: 'request-admin', label: 'Request Admin Access', icon: 'shield', file: 'request-admin.html', permission: 'dashboard.view' }
    ] }
  ],

  admin: [
    { label: 'Overview', items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', file: 'dashboard.html', permission: 'dashboard.view' }
    ] },
    { label: 'Catalogue', items: [
      { id: 'book-management', label: 'Book Management', icon: 'books', file: 'book-management.html', permission: 'books.view' },
      { id: 'classification', label: 'Book Preferences & Categories', icon: 'filter', file: 'classification.html', permission: 'classification.view' },
      { id: 'shelf-management', label: 'Shelf Management', icon: 'shelves', file: 'shelf-management.html', permission: 'shelves.manage' },
      { id: 'digital-library', label: 'Digital Library', icon: 'fileText', file: 'digital-library.html', permission: 'digital.view' }
    ] },
    { label: 'Circulation', items: [
      { id: 'borrowing-management', label: 'Borrowing Management', icon: 'swap', file: 'borrowing-management.html', permission: 'circulation.issue' },
      { id: 'borrowed-books', label: 'Borrowed Books', icon: 'clock', file: 'borrowed-books.html', permission: 'circulation.issue' },
      { id: 'returned-books', label: 'Returned Books', icon: 'checkCircle', file: 'returned-books.html', permission: 'circulation.return' },
      { id: 'reservations', label: 'Reservations', icon: 'bookmark', file: 'reservations.html', permission: 'reservations.view' }
    ] },
    { label: 'People', items: [
      { id: 'student-management', label: 'Student Management', icon: 'users', file: 'student-management.html', permission: 'students.view' },
      { id: 'staff-management', label: 'Staff Management', icon: 'shield', file: 'staff-management.html', permission: 'staff.manage' },
      { id: 'permissions', label: 'Staff Permissions', icon: 'key', file: 'permissions.html', permission: 'staff.manage' }
    ] },
    { label: 'Governance', items: [
      { id: 'approvals', label: 'Approval Centre', icon: 'checkCircle', file: 'approvals.html', permission: 'approvals.submit' },
      { id: 'admin-appointments', label: 'Administrator Appointments', icon: 'shield', file: 'admin-appointments.html', permission: 'admin.appoint' },
      { id: 'activity-logs', label: 'Activity Logs', icon: 'activity', file: 'activity-logs.html', permission: 'logs.view' }
    ] },
    { label: 'Insight', items: [
      { id: 'reports', label: 'Reports', icon: 'chart', file: 'reports.html', permission: 'reports.view' },
      { id: 'analytics', label: 'Analytics', icon: 'trending', file: 'analytics.html', permission: 'reports.view' },
      { id: 'notifications', label: 'Notifications', icon: 'bell', file: 'notifications.html', permission: 'notifications.view' }
    ] },
    { label: 'System', items: [
      { id: 'support-tickets', label: 'Support Tickets', icon: 'help', file: 'support-tickets.html', permission: 'support.manage' },
      { id: 'settings', label: 'System Settings', icon: 'settings', file: 'settings.html', permission: 'settings.view' },
      { id: 'profile', label: 'My Profile', icon: 'user', file: 'profile.html', permission: 'profile.edit' }
    ] }
  ],

  student: [
    { label: 'Library', items: [
      { id: 'dashboard', label: 'My Dashboard', icon: 'dashboard', file: 'dashboard.html', permission: 'loans.viewOwn' },
      { id: 'catalogue', label: 'Book Catalogue', icon: 'books', file: 'catalogue.html', permission: 'catalogue.view' },
      { id: 'my-borrowings', label: 'My Borrowed Books', icon: 'swap', file: 'my-borrowings.html', permission: 'loans.viewOwn' },
      { id: 'reservations', label: 'Reservations', icon: 'bookmark', file: 'reservations.html', permission: 'reservations.create' },
      { id: 'digital-library', label: 'Digital Library', icon: 'fileText', file: 'digital-library.html', permission: 'digital.view' },
      { id: 'recommendations', label: 'Reading Recommendations', icon: 'sparkles', file: 'recommendations.html', permission: 'catalogue.view' }
    ] },
    { label: 'Account', items: [
      { id: 'notifications', label: 'Notifications', icon: 'bell', file: 'notifications.html', permission: 'profile.edit' },
      { id: 'profile', label: 'My Profile', icon: 'user', file: 'profile.html', permission: 'profile.edit' }
    ] },
    { label: 'Help', items: [
      { id: 'support', label: 'Help & Support', icon: 'help', file: 'support.html', permission: 'support.create' }
    ] }
  ]
};

export const PORTAL_HOME = {
  staff: '/staff/dashboard.html',
  admin: '/admin/dashboard.html',
  student: '/student/dashboard.html'
};

/**
 * @param {'staff'|'admin'|'student'} portal
 * @param {string} pageId
 * @returns {PageEntry|null}
 */
export function getPage(portal, pageId) {
  const table = PAGES[portal];
  if (!table) return null;
  return table[pageId] || null;
}
