# TSS Library

A complete library management system for **Tema Secondary School**, Community 11, Tema, Greater Accra Region, Ghana.

Two portals — one for library staff, one for students — share a single catalogue, circulation record and policy set. The staff console runs the day-to-day library (copies, shelves, issues, returns, reservations, students, digital resources, reports, accounts, settings); the student portal lets a student search the catalogue, see exactly where a book sits, reserve a title and follow their queue position, track due dates and read approved PDFs.

Built with plain HTML5, CSS3 and modern JavaScript ES modules, backed by Firebase (Authentication, Cloud Firestore, Cloud Storage, Cloud Functions). **No build step, no framework, no bundler required to run it.**

---

## Quick start

```bash
npm install          # only needed for the dev server and the test suite
npm start            # http://localhost:4173
```

Open <http://localhost:4173>. The first load seeds a realistic demo library (30 titles, 9 shelves, 100+ individual copies, loans, reservations and notifications) into the browser's IndexedDB.

Because `assets/js/firebase-config.js` ships with **clearly marked placeholders**, the app starts in **demo mode**: everything works locally, and the interface labels that mode. Add a real Firebase configuration to switch to the live backend — see [docs/INSTALLATION.md](docs/INSTALLATION.md).

### Demo accounts

| Role | Sign in | Password |
| --- | --- | --- |
| Super Admin | `akosua.boateng@tss.edu.gh` | `admin2026` |
| Librarian | `kwame.asare@tss.edu.gh` | `librarian2026` |
| Library Staff | `efua.danso@tss.edu.gh` | `staff2026` |
| Student | `TSS2024001` | `student2026` |

Staff sign in at `/staff/login.html`; students at `/student/login.html`. Students can register themselves at `/student/register.html` (when self-registration is enabled in Settings).

---

## Portals and modules

**Staff console** (`/staff/`)

| Module | What it does |
| --- | --- |
| Dashboard | Stock, circulation and overdue snapshot, quick actions, recent activity |
| Books Collection | Searchable catalogue of titles, filters, covers, availability, copy panels |
| Add / Edit Book | Title details, cover upload, initial copies, shelf assignment, barcode generation |
| Shelves | The nine school shelves, capacity, location and the copies assigned to each |
| Borrowing & Returns | Issue by copy, return, renew, mark lost/damaged, per-loan history |
| Reservations | Queue with positions, hold a copy, release a hold, cancel, expire stale holds |
| Students | Student register, create/edit accounts, activate/deactivate, borrowing summary |
| Digital Library | Upload PDFs, publish/unpublish, allow/deny downloads, embedded viewer |
| Reports & Analytics | Date-range reports, monthly/annual charts, top books and readers, CSV exports |
| Notifications | Inbox, announcement composer (students / staff / all / one class) |
| Staff Management | Staff accounts, roles, activation, role-permission matrix, audit feed |
| System Settings | School identity, borrowing policy, digital defaults, data and backup tools |

**Student portal** (`/student/`)

Dashboard with current loans and due dates · catalogue search and filters · book detail with shelf location and copy availability · reservations with queue position · borrowing history · digital library with embedded PDF reader · notifications · profile with permitted edits and reading interests.

---

## Roles and permissions

Enforced in three places: navigation/route guards in the browser, Firestore and Storage Security Rules on the server, and Cloud Functions for privileged account operations.

| Capability | Super Admin | Librarian | Library Staff | Student |
| --- | :-: | :-: | :-: | :-: |
| Dashboard | ✓ | ✓ | ✓ | own |
| Books: view | ✓ | ✓ | ✓ | ✓ |
| Books: add / edit / delete | ✓ | ✓ | — | — |
| Copies and shelves | ✓ | ✓ | — | — |
| Issue / return / renew | ✓ | ✓ | ✓ | — |
| Reservations | ✓ | ✓ | ✓ | own, create/cancel |
| Students | ✓ | ✓ | view | own profile fields |
| Digital library | ✓ | ✓ | view | published only |
| Reports | ✓ | ✓ | — | — |
| Notifications | ✓ | ✓ | view | own |
| Staff accounts and roles | ✓ | — | — | — |
| System settings | ✓ | view | — | — |

A staff record's `role` and `active` flag are the single source of truth; the client never decides them.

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
| `settings` | Single `library` document with school identity and policy |

A **book** is a title; a **copy** is the thing on the shelf. `TSS-FIC-0001-02` is copy 2 of book code `FIC-0001`. Every copy carries a QR payload (`TSSLIB:COPY:<barcode>`) and a Code 128 barcode printed from the same value, so a phone camera or a USB scanner both work.

---

## Project structure

```
├── index.html                  Public landing page
├── staff/                      Staff portal + sign-in
├── student/                    Student portal, sign-in, registration
├── assets/
│   ├── css/main.css            Design system, layout, components, print styles
│   ├── img/                    Logo and hero photograph
│   ├── js/
│   │   ├── firebase-config.js  Backend switch and placeholders
│   │   ├── core/               Icons, DOM/date utils, db + backends, auth,
│   │   │                       permissions, UI kit, charts, barcode, seed
│   │   ├── services/           Settings, books, copies, shelves, loans,
│   │   │                       reservations, students, accounts, digital,
│   │   │                       notifications, activity, storage, functions
│   │   ├── domain/             Pure business rules: circulation, reservations,
│   │   │                       recommendations, reports
│   │   ├── portal/             Shell, router, shared components, entry points
│   │   └── views/staff|student 12 staff views + 7 student views
│   └── vendor/                 qrcode, jsQR, JsBarcode (MIT, vendored)
├── functions/                  Cloud Functions (account admin, reservations)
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
npm test                  # 56 tests: data layer, features, views and interactions
npm run test:views        # DOM smoke tests only (jsdom)
```

The data-layer suite exercises the real services against the real IndexedDB backend: demo data consistency, password hashing, both sign-in flows, limits, overdue blocks, renewals, reservation queues and holds, account creation, notifications, digital publishing, reports, recommendations, barcode parsing and student profile whitelisting. A feature suite adds catalogue search and pagination, the permission matrix, announcement targeting, PDF validation, CSV quoting, settings propagation, label payloads and lost-copy handling.

The view suite renders all 12 staff views and all 7 student views with the demo dataset inside jsdom, catching import errors, template crashes and empty output, then drives the real search, filter and tab controls.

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

## Security

The security model, what the rules enforce and the known limitations are documented in [docs/SECURITY.md](docs/SECURITY.md). Key points:

- No `allow read, write: if true` anywhere; unknown paths are closed.
- Roles and account status are re-read server-side for every request.
- Password hashes never touch Firestore — Firebase Authentication holds credentials; demo mode uses PBKDF2 (120k iterations) in IndexedDB.
- PDFs are private objects; students can only read published resources.
- No service-account keys, admin credentials or real API keys exist in the frontend.

---

## Status

Working and tested in demo mode. Live Firebase deployment is pending the school's project credentials (see INSTALLATION).

"Recommended for You" is deliberately **not** presented as AI: it is a deterministic, explainable rule set (chosen interests, category popularity, the student's class and borrowing history), and every suggestion shows the reason it was picked.

## License

MIT — built for Tema Secondary School.
