/**
 * Page registry for the offline TSS Library inventory.
 *
 * Every entry is a real HTML document. The module is loaded only for that page.
 * There are two portals only: library staff and administrator.
 */
const staffViews = {
  dashboard: () => import('../views/staff/dashboard.js'),
  books: () => import('../views/staff/books.js'),
  bookForm: () => import('../views/staff/book-form.js'),
  shelves: () => import('../views/staff/shelves.js'),
  classification: () => import('../views/staff/classification.js'),
  staff: () => import('../views/staff/staff.js'),
  settings: () => import('../views/staff/settings.js'),
  profile: () => import('../views/staff/profile.js'),
  requestAdmin: () => import('../views/staff/request-admin.js')
};

export const PAGES = {
  staff: {
    dashboard: { title: 'Dashboard', permission: 'dashboard.view', module: staffViews.dashboard },
    books: { title: 'Books Collection', permission: 'books.view', module: staffViews.books },
    'add-book': { title: 'Add New Book', permission: 'books.manage', module: staffViews.bookForm },
    'edit-book': { title: 'Edit Book', permission: 'books.edit', module: staffViews.bookForm },
    shelves: { title: 'Library Shelves', permission: 'shelves.view', module: staffViews.shelves },
    classification: { title: 'Categories & Classification', permission: 'classification.view', module: staffViews.classification },
    'request-admin': { title: 'Request Administrator Access', permission: 'dashboard.view', module: staffViews.requestAdmin },
    profile: { title: 'My Profile', permission: 'profile.edit', module: staffViews.profile }
  },

  admin: {
    dashboard: { title: 'Administrator Dashboard', permission: 'dashboard.view', module: staffViews.dashboard },
    'book-management': { title: 'Book Management', permission: 'books.view', module: staffViews.books },
    'add-book': { title: 'Add New Book', permission: 'books.manage', module: staffViews.bookForm, nav: false },
    'edit-book': { title: 'Edit Book', permission: 'books.edit', module: staffViews.bookForm, nav: false },
    'shelf-management': { title: 'Shelf Management', permission: 'shelves.view', module: staffViews.shelves },
    classification: { title: 'Categories & Classification', permission: 'classification.view', module: staffViews.classification },
    'staff-management': { title: 'Staff Management', permission: 'staff.manage', module: staffViews.staff, defaults: { tab: 'accounts' } },
    'admin-appointments': { title: 'Administrator Requests', permission: 'admin.appoint', module: staffViews.staff, defaults: { tab: 'appointments' } },
    'activity-logs': { title: 'Activity Log', permission: 'logs.view', module: staffViews.staff, defaults: { tab: 'audit' } },
    settings: { title: 'Library Settings', permission: 'settings.view', module: staffViews.settings },
    profile: { title: 'My Profile', permission: 'profile.edit', module: staffViews.profile }
  }
};

export const NAV = {
  staff: [
    { label: 'Overview', items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', file: 'dashboard.html', permission: 'dashboard.view' }
    ] },
    { label: 'Library inventory', items: [
      { id: 'books', label: 'Books Collection', icon: 'books', file: 'books.html', permission: 'books.view' },
      { id: 'add-book', label: 'Add New Book', icon: 'bookPlus', file: 'add-book.html', permission: 'books.manage' },
      { id: 'shelves', label: 'Library Shelves', icon: 'shelves', file: 'shelves.html', permission: 'shelves.view' },
      { id: 'classification', label: 'Categories & Classification', icon: 'filter', file: 'classification.html', permission: 'classification.view' }
    ] },
    { label: 'Account', items: [
      { id: 'request-admin', label: 'Request Admin Access', icon: 'shield', file: 'request-admin.html', permission: 'dashboard.view' },
      { id: 'profile', label: 'My Profile', icon: 'user', file: 'profile.html', permission: 'profile.edit' }
    ] }
  ],

  admin: [
    { label: 'Overview', items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', file: 'dashboard.html', permission: 'dashboard.view' }
    ] },
    { label: 'Library inventory', items: [
      { id: 'book-management', label: 'Book Management', icon: 'books', file: 'book-management.html', permission: 'books.view' },
      { id: 'shelf-management', label: 'Shelf Management', icon: 'shelves', file: 'shelf-management.html', permission: 'shelves.view' },
      { id: 'classification', label: 'Categories & Classification', icon: 'filter', file: 'classification.html', permission: 'classification.view' }
    ] },
    { label: 'Administration', items: [
      { id: 'staff-management', label: 'Staff Management', icon: 'users', file: 'staff-management.html', permission: 'staff.manage' },
      { id: 'admin-appointments', label: 'Administrator Requests', icon: 'shield', file: 'admin-appointments.html', permission: 'admin.appoint' },
      { id: 'activity-logs', label: 'Activity Log', icon: 'activity', file: 'activity-logs.html', permission: 'logs.view' }
    ] },
    { label: 'System', items: [
      { id: 'settings', label: 'Library Settings', icon: 'settings', file: 'settings.html', permission: 'settings.view' },
      { id: 'profile', label: 'My Profile', icon: 'user', file: 'profile.html', permission: 'profile.edit' }
    ] }
  ]
};

export const PORTAL_HOME = {
  staff: '/staff/dashboard.html',
  admin: '/admin/dashboard.html'
};

export function getPage(portal, pageId) {
  const table = PAGES[portal];
  if (!table) return null;
  return table[pageId] || null;
}
