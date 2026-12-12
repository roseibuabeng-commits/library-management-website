# TSS Library

A complete library management system for **Tema Secondary School**, Community 11, Tema, Greater Accra Region, Ghana.

Two portals — one for library staff, one for students — share a single catalogue, circulation record and policy set, plus an **administrator approval workflow** for every change that is not routine circulation. The staff console runs the day-to-day library (copies, shelves, issues, returns, reservations, students, digital resources, reports, accounts, settings); the student portal lets a student search the catalogue, see exactly where a book sits, reserve a title and follow their queue position, track due dates and read approved PDFs.

Built with plain HTML5, CSS3 and modern JavaScript ES modules, backed by Firebase (Authentication, Cloud Firestore, Cloud Storage, Cloud Functions). **No build step, no framework, no bundler required to run it.**

---

## Quick start

```bash
npm install          # only needed for the dev server and the test suite
npm start            # http://localhost:4173
```

Open <http://localhost:4173>. The first load seeds a realistic demo library (30 titles, 9 shelves, 100+ individual copies, loans, reservations and notifications) into the browser's IndexedDB.

Because `assets/js/firebase-config.js` ships with **clearly marked placeholders**, the app starts in **demo mode**: everything works locally, and the interface labels that mode. Add a real Firebase configuration to switch to the live backend — see [docs/INSTALLATION.md](docs/INSTALLATION.md).

### Demo accounts (demo dataset only)

These accounts belong to the **bundled sample dataset** in this browser. They are not created on a Firebase deployment and are not a back door: the live app starts with no accounts and the first administrator is created by the school at `/admin/setup.html`.

| Role | Sign in | Password |
| --- | --- | --- |
| Super Admin | `akosua.boateng@tss.edu.gh` | `admin2026` |
| Librarian | `kwame.asare@tss.edu.gh` | `librarian2026` |
| Library Staff | `efua.danso@tss.edu.gh` | `staff2026` |
| Student | `TSS2024001` | `student2026` |

Staff sign in at `/staff/login.html`, administrators at `/admin/login.html`; students at `/student/login.html`. Students can register themselves at `/student/register.html` (when self-registration is enabled in Settings).

---

## What's new in version 2.0

The school's upgrade request (15 points) is implemented across both portals:

| Area | Where |
| --- | --- |
| Richer book records (academic level, reading purpose, keywords, exact shelf location, copies) | Add / Edit Book, classification workspace |
| Advanced statistics from live records — 18 administrator counters, issue/return trend, shelves, subjects, categories, top titles, overdue and attention lists | Dashboard, Reports |
| Book classification and reading-preference workspace | `/staff/classification.html` |
| Administrator Approval Centre (before → proposed diff, approve, reject, ask for information, withdraw) | `/admin/approvals.html` |
| Multiple administrators through a two-person appointment workflow | Staff Management → Appointments |
| Request Administrator Access — staff apply, a different administrator approves or rejects | `/staff/request-admin.html` |
| Manual library information — librarian, shelf count, location, hours and notes, entered by the administrator | Settings → School & library identity |
| Per-account permissions on top of role defaults (29 permissions, 9 groups) | Staff Management → Accounts → Permissions |
| Staff dashboard with own requests, activity, permissions and notifications | `/staff/dashboard.html` |
| Settings information centre (school, system status, policies, accounts, approvals, support) | `/admin/settings.html` |
| Contact / report-a-problem tickets, 11 categories, five statuses, printable receipt, private conversation | `/student/support.html`, `/staff/support.html` |
| Activity monitoring and audit export | Staff Management → Activity & audit, Reports |
| Security rules, indexes, storage rules and Cloud Functions for the new collections | `firestore.rules`, `firestore.indexes.json`, `storage.rules`, `functions/index.js` |

Routine circulation — issuing, returning, renewing and holding a copy — is **not** routed through approvals. Everything that changes the catalogue, shelves, classifications, digital library or policy is.

> Honesty note: the demo backend runs entirely in the browser and is fully exercised by the automated tests. Firestore rules, Storage rules and Cloud Functions are written and syntax-checked but have **not** been run against a Firebase project (none was available here). See [docs/CHECKLIST.md](docs/CHECKLIST.md) for the exact verification status of every item.

---

## Design

The interface is deliberately minimal: navy `#102f46`, teal `#16a085`, white and light grey, DM Sans, plain backgrounds and flat cards. There are **no photographs, book-cover artwork, decorative banners or large illustrations** — only a small logo mark and small functional icons (navigation, actions, status). Loading spinners and dialogs are the only motion. `bookCover()` renders a flat text tile purely to identify a title where a thumbnail would otherwise sit.

## Portals and modules

The site is **multi-page**: every module below is its own HTML document in its own folder, linked by ordinary `<a href>` navigation. No module is a hidden section of another page, and there is no single-page router. A shared module, `assets/js/portal/page.js`, restores the session, runs the authentication/role guard, draws the sidebar and imports only that page's view. Page addresses and navigation come from `assets/js/portal/pages.js`; cross-page links come from `assets/js/portal/links.js`.

Public pages: `/index.html` (search preview, live stock counters, featured titles, announcement), `/about.html` (mission, services, rules, hours), `/contact.html` (contact details plus a form that writes a `contactMessages` record through the `sendContactMessage` Cloud Function).

**Staff console** (`/staff/`)

| Module | What it does |
| --- | --- |
| Dashboard | Administrators: 18 live counters, pending approvals, issue/return trend, staff activity, shelf and subject charts, most-borrowed titles and a "needs attention" list. Staff: collection snapshot, own requests, borrowing chart, permissions and notices |
| Books Collection | Searchable catalogue of titles, filters, availability, copy panels |
| Add / Edit Book | Title details, exact location, initial copies, shelf assignment, barcode generation |
| Shelves | The nine school shelves, capacity, location and the copies assigned to each |
| Borrowing & Returns | Issue by copy, return, renew, mark lost/damaged, per-loan history |
| Reservations | Queue with positions, hold a copy, release a hold, cancel, expire stale holds |
| Students | Student register, create/edit accounts, activate/deactivate, borrowing summary |
| Digital Library | Upload PDFs, publish/unpublish, allow/deny downloads, embedded viewer (staff uploads go to approval) |
| Book Classification | Subject, purpose, level and category charts; per-title and bulk classification through the approval workflow |
| Approval Centre | Every pending, approved, rejected and information-requested change with a before → proposed diff; approve, reject, ask for information, withdraw |
| Help & Support | Report a problem (11 categories, 5 MB attachment), follow replies, print a receipt, support-desk triage and assignment |
| Reports & Analytics | Date-range reports, monthly/annual charts, top books and readers, CSV exports |
| Notifications | Inbox, announcement composer (students / staff / all / one class) |
| Staff Management | Accounts (role, status, override count, last sign-in), 29-permission matrix per person, administrator appointments, activity and audit with CSV export |
| System Settings | Information centre: school identity, system status and data health, library policies, accounts and security, approval switches, embedded support form and backup tools |

**Administrator portal** (`/admin/`)

Separate sign-in at `/admin/login.html`; 20 management pages including book management (edit and permanently delete titles), staff management, permissions, approvals, appointments, activity logs, analytics, reports, support tickets and settings. The first administrator is created once at `/admin/setup.html`; see *First administrator* below.

**Student portal** (`/student/`)

Dashboard with current loans and due dates · catalogue search and filters · book detail with shelf location and copy availability · reservations with queue position · borrowing history · digital library with embedded PDF reader · notifications · profile with permitted edits and reading interests · **Help & Support** with private tickets, replies and a printable receipt.

---

## Roles and permissions

Enforced in three places: navigation/route guards in the browser, Firestore and Storage Security Rules on the server, and Cloud Functions for privileged account operations.

| Capability | Super Admin | Librarian | Library Staff | Student |
| --- | :-: | :-: | :-: | :-: |
| Dashboard | ✓ | ✓ | ✓ | own |
| Books: view | ✓ | ✓ | ✓ | ✓ |
| Books: add / edit / delete | ✓ direct | request → approval | request if granted | — |
| Copies, shelves, classification | ✓ direct | request → approval | request if granted | — |
| Issue / return / renew | ✓ | ✓ | ✓ | — |
| Reservations | ✓ | ✓ | ✓ | own, create/cancel |
| Students | ✓ | ✓ | view | own profile fields |
| Digital library | ✓ | ✓ | view | published only |
| Reports | ✓ | ✓ | — | — |
| Notifications | ✓ | ✓ | view | own |
| Staff accounts and roles | ✓ | — | — | — |
| Per-account permission overrides | ✓ | — | — | — |
| Review change requests | ✓ | if granted | if granted | — |
| Nominate / approve administrators | ✓ | — | — | — |
| System settings | ✓ direct | request → approval | — | — |
| Support tickets | all | all | own (+ all if granted) | own |

A staff record's `role`, `active` flag and `permissionOverrides` are the single source of truth; the client never decides them. Permission overrides are written only by an administrator (Cloud Function in Firebase mode), and administrators always hold the full set.

### Requesting administrator access

A member of staff opens **Request Admin Access** in their portal, confirms the full name and email on their account, optionally adds a phone number and writes a reason. The request is saved to `adminAppointments` as **pending**; the staff member's role is unchanged and registration never grants administrator rights.

An existing administrator reviews it under **Staff management → Administrator appointments** and approves or rejects it with a comment. The reviewer must be a *different* administrator — neither the applicant nor the person who nominated them can decide the request. Approval runs in the `reviewAdministratorAppointment` Cloud Function in Firebase mode, sets the custom claim, notifies the applicant and writes an audit record. The same screen lists every administrator and lets an authorised administrator assign permissions, suspend access, restore it or revoke administrator rights (the last active administrator cannot be removed). Ordinary staff cannot approve requests, and the Firestore rules let a staff member read only their own request.

### The approval workflow

1. A staff member (librarian or desk staff) fills in an ordinary form — add a book, edit a title, move a shelf, classify, upload a PDF, change policy.
2. Instead of writing the record, the client submits a **change request** (`changeRequests`) with the before and proposed values and a written reason.
3. Any *other* administrator opens **Approval Centre**, compares the diff, and approves, rejects, or asks for more information. Self-review is refused; a request that fails to apply is automatically rejected with the error.
4. Approval applies the change through the same service layer, notifies the requester and writes to the activity log.

Administrators apply changes directly (still audited). Settings → Approvals can switch the gate off per action, and every switch is itself audited. In Firebase mode `submitChangeRequest` and `reviewChangeRequest` repeat the permission checks with the Admin SDK, and Security Rules deny direct client writes to books, shelves, digital resources and settings — so editing frontend code cannot bypass the gate.

---

## Data model

Firestore collections (all timestamps are numeric epoch milliseconds, which keeps sorting and CSV export portable):

| Collection | Purpose |
| --- | --- |
| `staff` | Staff profile, `role`, `active`, `staffId` |
| `students` | Student profile, `studentId`, `class`, `active`, `interests`, counters |
| `studentIds` | Student ID → sign-in email registry (not readable by clients) |
| `books` | Titles: bibliographic data, `totalCopies`, `availableCopies`, `borrowedCopies` |
| `bookCopies` | One document per physical copy: `barcode`, `shelfId`, `status`, `condition` |
| `shelves` | Nine library shelves with code, location, capacity |
| `loans` | Issue/return record, due date, renewals, issuing staff, condition events |
| `reservations` | Queue entry: `status`, `copyId`, `expiresAt` |
| `notifications` | One document per recipient, read state per person |
| `digitalResources` | PDF metadata, `published`, `allowDownload`, storage path |
| `activityLogs` | Append-only audit trail |
| `changeRequests` | Approval Centre: type, target, `before`, `proposed`, reason, status, reviewer, comments |
| `adminAppointments` | Administrator requests: a staff member's self-request or an administrator's nomination, the reason, phone, status and the second administrator's decision |
| `supportTickets` | Ticket number, category, reporter, conversation, status, assignee, attachment |
| `settings` | `library` document (identity, policy, approval switches) and `supportCounter` (ticket numbers) |

A **book** is a title; a **copy** is the thing on the shelf. `TSS-FIC-0001-02` is copy 2 of book code `FIC-0001`. Every copy carries a QR payload (`TSSLIB:COPY:<barcode>`) and a Code 128 barcode printed from the same value, so a phone camera or a USB scanner both work.

---

## Project structure

```
├── index.html                  Public landing page (search, stats, featured, notice)
├── about.html                  Public: mission, services, rules, opening hours
├── contact.html                Public: contact details and contact form
├── staff/                      22 documents: sign-in, dashboard, catalogue, shelves,
│                               issue/return, borrowed and returned books, students,
│                               reservations, requests, reports, notifications, support,
│                               settings, my profile, book forms
├── admin/                      27 documents: first-administrator setup, sign-in,
│                               dashboard, book/shelf/borrowing management, borrowed and
│                               returned books, staff, permissions, approvals,
│                               appointments, students, digital library, reports,
│                               analytics, logs, support tickets, notifications, profile,
│                               settings
├── student/                    13 documents: sign-in, register, dashboard, catalogue,
│                               book details, borrowings, reservations, digital library,
│                               recommendations, notifications, profile, support
├── assets/
│   ├── css/main.css            Design system, layout, components, print styles
│   ├── css/auth.css            Sign-in and registration screens
│   ├── css/public.css          Landing, About and Contact pages
│   ├── css/staff.css           Staff console components
│   ├── css/admin.css           Administrator console components
│   ├── css/student.css         Student portal components
│   ├── img/                    Small logo mark only (no photographs)
│   ├── js/
│   │   ├── firebase-config.js  Backend switch and placeholders
│   │   ├── core/               Icons, DOM/date utils, db + backends, auth,
│   │   │                       permissions, UI kit, charts, barcode, seed
│   │   ├── services/           Settings, books, copies, shelves, loans,
│   │   │                       reservations, students, accounts, digital,
│   │   │                       notifications, activity, storage, functions,
│   │   │                       approvals, admin, support
│   │   ├── domain/             Pure business rules: circulation, reservations,
│   │   │                       recommendations, reports
│   │   ├── public/             Homepage catalogue preview and contact form
│   │   ├── portal/             Page registry + guard + shell (page.js), links,
│   │   │                       sign-in screens, scanner, support components
│   │   └── views/              18 staff (incl. profile and admin requests), 10 student and 2 admin-only views
│   │                           (shared staff views serve the admin pages too)
│   └── vendor/                 qrcode, jsQR, JsBarcode (MIT, vendored)
├── functions/                  Cloud Functions (accounts, reservations,
│                               approvals, appointments, permissions, support)
├── firestore.rules             Role-based Firestore security rules
├── firestore.indexes.json      Composite indexes
├── storage.rules               Storage security rules
├── firebase.json               Hosting, rules, functions, emulators
├── tests/                      Data-layer and view smoke tests (node:test)
├── tools/serve.mjs             Static dev server
└── docs/                       Installation, security, testing checklist
```

---

## Testing

```bash
npm test                  # 90 tests: data layer, features, governance, views, pages
npm run test:views        # DOM smoke tests only (jsdom)
```

The data-layer suite exercises the real services against the real IndexedDB backend: demo data consistency, password hashing, both sign-in flows, limits, overdue blocks, renewals, reservation queues and holds, account creation, notifications, digital publishing, reports, recommendations, barcode parsing and student profile whitelisting. A feature suite adds catalogue search and pagination, the permission matrix, announcement targeting, PDF validation, CSV quoting, settings propagation, label payloads and lost-copy handling.

The governance suite drives the real approval workflow (queue → approve → applied, reject, self-review refusal, permission overrides, two-person appointments, last-administrator protection) and the support ticket lifecycle (numbering, privacy, replies, status changes, printable receipt data).

The view suite renders all 18 staff views, all 10 student views and both administrator-only views with the demo dataset inside jsdom, catching import errors, template crashes and empty output, then drives the real search, filter and tab controls. The pages suite checks the multi-page structure itself: every registered page has an HTML document, every `data-page` is in the registry, every internal link and asset resolves on disk, every navigation item points at a real file, no page still uses the retired hash router, and the contact service validates before writing.

The 15-point manual/automated checklist and its *actual* verified status is in [docs/CHECKLIST.md](docs/CHECKLIST.md) — no feature is claimed as verified just because it exists.

---

## Firebase deployment

Full instructions, including bootstrapping the first Super Admin and using the emulators, are in [docs/INSTALLATION.md](docs/INSTALLATION.md). In short:

```bash
firebase login
firebase use tss-library-management-s
firebase deploy --only firestore:rules,firestore:indexes,storage,functions
firebase deploy --only hosting
```

**This repository has not been deployed**: no Firebase project credentials, API key or service account were available in the build environment. The configuration file contains placeholders and the owner must paste the real web-app config before going live.

## First administrator (live deployment)

No administrator name, email or password is built into this project. On a new Firebase project the first administrator creates their own account:

1. Deploy hosting and functions (see [docs/INSTALLATION.md](docs/INSTALLATION.md)).
2. Optionally set a second-factor setup code: `firebase functions:secrets:set ADMIN_SETUP_CODE`. The school/installer keeps this code; it is checked on the server, never in the browser.
3. Open `https://<your-site>/admin/setup.html`, enter the administrator's own name, email, phone (optional), password, the setup code if one was set, tick the authorisation box, and submit.
4. The `initialiseAdministrator` Cloud Function creates the Firebase Authentication user and the `staff/{uid}` record with the administrator role. It refuses to run if an administrator already exists, and a Firestore lock (`system/initialSetup`) stops two installers racing.
5. Sign in at `/admin/login.html`. Later administrators are appointed through the two-person appointment workflow — never self-appointed.

The page closes automatically once setup is complete. Passwords are held by Firebase Authentication only and are never written to Firestore or logs. Demo mode keeps a clearly labelled sample administrator so the portal can be explored without a Firebase project; a live deployment ignores the demo dataset entirely.

---

## Public pages and the contact inbox

**Library information is entered manually.** The school name, library name, official contact email, librarian's name, shelf count, library location, opening hours and other library information all start **blank** — in a fresh installation and in the demo data. An administrator completes them in **System Settings → School & library identity** and saves. Nothing is invented or filled in automatically; until it is saved the portal shows "Not recorded yet" and the settings screen shows a first-run reminder. The public contact page keeps the school's official address `tsslibrarymanagement@gmail.com` as a last-resort fallback. Shelf names and descriptions are maintained on the Library Shelves page and summarised in Settings.

The landing page reads `books` and `settings/library` without signing in, so the catalogue preview, stock counters, featured titles and the school's public notice are real database values rather than typed-in copy. Copy records, loans, students and staff remain private. An administrator controls the notice and can switch the live counters off in **System Settings → School & library identity**; when the setting is off the homepage hides the counters and says so.

Messages from `/contact.html` go through the `sendContactMessage` Cloud Function (rate-limited to three per email address per hour, validation on the server) into `contactMessages`. The support team reads and marks them in **Administrator → Support Tickets → Website messages**. The public form never claims success unless the write succeeded, and it never writes directly to Firestore.

---

## Security

The security model, what the rules enforce and the known limitations are documented in [docs/SECURITY.md](docs/SECURITY.md). Key points:

- No `allow read, write: if true` anywhere; unknown paths are closed.
- Roles and account status are re-read server-side for every request.
- Password hashes never touch Firestore — Firebase Authentication holds credentials; demo mode uses PBKDF2 (120k iterations) in IndexedDB.
- PDFs are private objects; students can only read published resources; support attachments are capped at 5 MB and reachable only through unguessable download tokens.
- Staff cannot write catalogue, shelf, digital or settings records directly: those writes happen in Cloud Functions after an administrator approves the request. Client-side permission overrides only shape the interface.
- No service-account keys, admin credentials or real API keys exist in the frontend.

---

## Status

Working and tested in demo mode (90 automated tests). The approval workflow, staff permissions, administrator appointments, support tickets, classification and settings information centre are implemented and exercised against the real demo services. Live Firebase deployment is pending the school's project credentials (see INSTALLATION); rules, indexes and the 19 Cloud Functions are written and syntax-checked but not yet deployed or emulator-tested.

"Recommended for You" is deliberately **not** presented as AI: it is a deterministic, explainable rule set (chosen interests, category popularity, the student's class and borrowing history), and every suggestion shows the reason it was picked.

## License

MIT — built for Tema Secondary School.
