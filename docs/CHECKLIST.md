# Development and testing checklist

Updated for the version 2.0 upgrade. **Statuses are honest**: "Pass (automated)"
means a test in this repository exercises the behaviour; "Rendered" means the
view was mounted with real demo data in jsdom; "Written, not run" means the code
exists and is syntax-checked but has not been executed in a Firebase project or
emulator; "Not exercised" means it needs a real browser, camera or printer.

```bash
npm test          # 90 tests, all passing
npm run test:views
```

---

## A. Build checklist

| # | Deliverable | Status | Notes |
| --- | --- | --- | --- |
| 1 | Design system and responsive shell (`assets/css/main.css`) | Done | Navy/teal palette, cards, tables, charts, tabs, switches, permission matrix, ticket and print styles, mobile drawer |
| 2 | Core layer (router shell, auth, permissions, db, backends, UI kit) | Done | IndexedDB demo backend + Firestore backend behind one contract |
| 3 | Domain rules (circulation, reservations, recommendations, reports) | Done | Pure functions, unit-tested |
| 4 | Services (14 existing + approvals, admin, support) | Done | 19 data-layer tests + 10 feature tests + 12 governance tests |
| 5 | Staff console | Done | 15 views: dashboard, books, add/edit book, classification, shelves, circulation, reservations, students, digital, approvals, reports, notifications, staff management, support, settings |
| 6 | Student portal | Done | 8 views: dashboard, catalogue, loans, reservations, digital, notifications, profile, support |
| 7 | Public pages (landing, staff login, student login, student register) | Done | All internal links resolve; demo credentials shown only in demo mode |
| 8 | QR / barcode generation and camera scanning | Done | Vendored qrcode, jsQR, JsBarcode; manual entry fallback |
| 9 | Firestore rules and indexes | Written, not run | Static review only — no Firebase project, no emulator run |
| 10 | Storage rules | Written, not run | Published-PDF gating and support attachments |
| 11 | Cloud Functions (18 callables) | Written, not run | `node --check` passes; needs a Blaze project to deploy |
| 12 | `firebase.json`, `.firebaserc` | Done | Hosting ignore list, security headers, emulator ports |
| 13 | Tests (data layer, features, governance, views, interactions) | Done | 85 passing |
| 14 | README, installation guide, security notes, this checklist | Done | Updated for approvals, appointments, permissions, tickets, classification |

---

## B. The 15 original feature checks

| # | Check | Status | Evidence / remark |
| --- | --- | :-: | --- |
| 1 | Staff sign-in by role; wrong password rejected; each portal rejects the other's accounts | **Pass (automated)** | `staff and student authentication with role resolution` |
| 2 | Student self-registration validates the ID, blocks duplicates, and the student can sign in with their ID | **Pass (automated)** | `student self-registration validates and prevents duplicate IDs` — demo backend. The Firebase path is **not exercised**. |
| 3 | Role restrictions hold in the menu, the route guard and Security Rules | **Partly verified** | Menu + guard matrix automated (`role permissions and navigation differ by role`); per-account overrides automated. Rules are written and reviewed but **not run**. |
| 4 | Adding a book creates copies with unique barcodes and updates shelf/title counts | **Pass (automated)** | `book creation generates copies with unique barcodes`, `book creation still produces copies and counters after the schema upgrade` |
| 5 | Catalogue search, filters, sort and pagination behave | **Pass (automated)** | `catalogue search matches titles, authors and ISBNs…`, `pagination maths used by every table`, plus DOM interaction tests |
| 6 | Issuing a copy blocks double loans, borrowing limits and overdue borrowers | **Pass (automated)** | `issues a copy, blocks duplicates, enforces limits…`, `borrowing limit and overdue block are enforced` |
| 7 | Returning a copy blocks double returns and frees the copy | **Pass (automated)** | Covered by the issue/return test |
| 8 | Renewals follow the configured policy and stop at the limit | **Pass (automated)** | `renewal rules respect the configured policy` |
| 9 | Overdue status and days-late are computed correctly | **Pass (automated)** | `due date helper and policy defaults` |
| 10 | Reservations: queue position, limit, hold, expiry and promotion | **Pass (automated)** | `reservation queue: positions, limits, holds and expiry` |
| 11 | Notifications: per-recipient fan-out, unread count, targeted announcements | **Pass (automated)** | `notifications: unread counts and mark-all-read`, `announcements reach the right audience only` |
| 12 | Digital library: PDF-only, size limit, students see published only, viewer opens | **Partly verified** | Validation and publishing automated; the student view renders the embedded viewer. **Actual PDF playback was not exercised.** Staff uploads now queue for approval. |
| 13 | Reports reflect real data, charts render, CSV exports are valid | **Partly verified** | Reports tests pass; reports view renders with charts. **Printing and the browser download dialogue were not exercised.** |
| 14 | QR/barcode labels: payload round-trips and label markup builds | **Partly verified** | Payload + parsing automated. **Label printing, camera scanning and Code 128 rendering were not exercised.** |
| 15 | Settings save and immediately change circulation/reservation policy | **Pass (automated)** | `saving settings changes the policy used by circulation`; `approval rules can be switched off per action` |

---

## C. The upgrade checks (points 1–15 of the new specification)

| # | Requirement | Status | Evidence / remark |
| --- | --- | :-: | --- |
| 1 | Add-book fields: academic level, reading purpose, language, keywords, shelf location, cover, copies | **Rendered + automated (validation)** | Book form and schema; publication-year and copy-count validation |
| 2 | Advanced statistics from **real** records | **Rendered + automated** | Dashboard/Reports read `libraryStatistics`, loans, requests and tickets; `reports are derived from real data` |
| 3 | Book classification workspace (subject, purpose, level, category; per-title and bulk) | **Rendered** | `#/classification`; saves go through `book.classify` requests |
| 4 | Administrator portal and Approval Centre | **Pass (automated)** | `staff change request is queued, then applied on administrator approval`, `rejection requires a comment…`, `nobody can review their own request` |
| 5 | Staff management with per-account permissions | **Pass (automated)** | `per-account permissions are stored as overrides`; accounts/permissions/appointments/audit tabs render |
| 6 | Multiple administrators via appointment workflow | **Pass (automated)** | `administrator appointment needs a second administrator`; last-administrator protection automated |
| 7 | Staff dashboard (own requests, activity, permissions, notices) | **Rendered** | `#/dashboard` staff branch; async requests load through `listRequests({requesterUid})` |
| 8 | Settings information centre (school, system, policies, accounts, approvals, support) | **Rendered** | Six tabs; system panel reads live counts and backend status |
| 9 | Contact / report a problem: 11 categories, statuses, printable receipt, privacy | **Pass (automated) + rendered** | `a student ticket is numbered, private and resolvable`, `support tickets reject invalid input`. **Printing was not exercised.** |
| 10 | Activity monitoring (who did what, exportable) | **Rendered + automated** | `activity log records operations`; staff management audit tab with CSV export. **Browser download not exercised.** |
| 11 | Database architecture for the new records | **Done** | `changeRequests`, `adminAppointments`, `supportTickets`, `settings/supportCounter`; indexes and rules written |
| 12 | Rules updated for the new collections and tighter catalogue writes | **Written, not run** | `changeRequests`/`adminAppointments`/`supportTickets` are read-only to clients; a staff member may read only their own administrator request; books/shelves/digital/settings writes are Super Admin only |
| 12a | Manual library information | **Done** | Librarian name, shelf count, location, opening hours and notes start blank and are saved by the administrator in Settings |
| 12b | Request Administrator Access | **Done (demo)** | Staff request form, pending status, administrator-only approval/rejection, permissions, suspension, restoration and revocation, audited; Cloud Function and rules written |
| 13 | Cloud Functions for the new operations | **Written, not run** | 7 new callables (15 total); `node --check` passes |
| 14 | Tests for the new workflows | **Done** | 12 governance tests added; 85 total |
| 15 | Documentation of deployment steps and limits | **Done** | README, INSTALLATION, SECURITY, this file |

---

## D. Additional checks run

| Check | Status |
| --- | --- |
| The real portal shell boots: sidebar, topbar, dashboard, then routes to Books | Pass (automated, jsdom) |
| All 15 staff views render with the demo dataset | Pass (automated, jsdom) |
| All 8 student views render with the demo dataset | Pass (automated, jsdom) |
| Both route tables expose approvals, classification, support, staff and settings | Pass (automated) |
| Book edit form loads an existing book | Pass (automated) |
| Every HTTP route and static asset returns 200 from the dev server | Pass (spot-checked routes, CSS, JS, vendor libs, images) |
| ES module graph bundles cleanly (no missing exports, no duplicate keys) | Pass (esbuild, new views and shared modules) |
| Demo mode never enables open Security Rules | Pass (no `allow read, write: if true` in any rules file) |

### Known gaps (deliberately not claimed)

* The app has **not** been deployed to Firebase: no credentials were available.
* Firestore/Storage rules and Cloud Functions have **not** been executed against
  the emulator or a live project; the new functions mirror the demo services but
  are unproven server-side.
* Browser-only interactions (printing, CSV download, camera scanning, PDF
  playback, desktop notifications) are implemented but were **not** driven
  through a real browser here.
* Demo data lives in the browser's IndexedDB; it is per-browser and is not shared
  between devices.
* In demo mode the approval gate is enforced by the service layer; only Firebase
  mode backs it with rules and functions.
* "Recommended for You" is a deterministic rule set, not machine learning.
