/**
 * Student portal route table.
 */
import * as dashboard from './dashboard.js';
import * as catalogue from './catalogue.js';
import * as loans from './loans.js';
import * as reservations from './reservations.js';
import * as digital from './digital.js';
import * as notifications from './notifications.js';
import * as profile from './profile.js';
import * as support from './support.js';

export const studentRoutes = [
  { path: 'dashboard', title: 'My Dashboard', permission: 'loans.viewOwn', render: dashboard.render },
  { path: 'catalogue', title: 'Browse Catalogue', permission: 'catalogue.view', render: catalogue.render },
  { path: 'loans', title: 'My Borrowing', permission: 'loans.viewOwn', render: loans.render },
  { path: 'reservations', title: 'My Reservations', permission: 'reservations.create', render: reservations.render },
  { path: 'digital', title: 'Digital Library', permission: 'digital.view', render: digital.render },
  { path: 'notifications', title: 'Notifications', permission: 'profile.edit', render: notifications.render },
  { path: 'profile', title: 'My Profile', permission: 'profile.edit', render: profile.render },
  { path: 'support', title: 'Help & Support', permission: 'support.create', render: support.render }
];
