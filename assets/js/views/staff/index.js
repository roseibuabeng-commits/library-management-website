/**
 * Staff console route table. Order matters: more specific paths first.
 */
import * as dashboard from './dashboard.js';
import * as books from './books.js';
import * as bookForm from './book-form.js';
import * as shelves from './shelves.js';
import * as circulation from './circulation.js';
import * as reservations from './reservations.js';
import * as students from './students.js';
import * as digital from './digital.js';
import * as classification from './classification.js';
import * as approvals from './approvals.js';
import * as reports from './reports.js';
import * as notifications from './notifications.js';
import * as staff from './staff.js';
import * as support from './support.js';
import * as settings from './settings.js';

export const staffRoutes = [
  { path: 'dashboard', title: 'Dashboard', permission: 'dashboard.view', render: dashboard.render },
  { path: 'books/new', title: 'Add New Book', permission: 'books.manage', render: bookForm.render },
  { path: 'books/:id/edit', title: 'Edit Book', permission: 'books.manage', render: bookForm.render },
  { path: 'books', title: 'Books Collection', permission: 'books.view', render: books.render },
  { path: 'shelves', title: 'Library Shelves', permission: 'shelves.manage', render: shelves.render },
  { path: 'circulation', title: 'Borrowing & Returns', permission: 'circulation.issue', render: circulation.render },
  { path: 'reservations', title: 'Reservations', permission: 'reservations.view', render: reservations.render },
  { path: 'students', title: 'Students', permission: 'students.view', render: students.render },
  { path: 'digital', title: 'Digital Library', permission: 'digital.view', render: digital.render },
  { path: 'classification', title: 'Book Classification', permission: 'classification.view', render: classification.render },
  { path: 'approvals', title: 'Approval Centre', permission: 'approvals.submit', render: approvals.render },
  { path: 'reports', title: 'Reports & Analytics', permission: 'reports.view', render: reports.render },
  { path: 'notifications', title: 'Notifications', permission: 'notifications.view', render: notifications.render },
  { path: 'staff', title: 'Staff Management', permission: 'staff.manage', render: staff.render },
  { path: 'support', title: 'Help & Support', permission: 'support.create', render: support.render },
  { path: 'settings', title: 'System Settings', permission: 'settings.view', render: settings.render }
];
