# TSS Library

A **fully offline, installable** library book-record system for **Tema Secondary School**, Community 11, Tema, Greater Accra Region, Ghana.

The system records and monitors the physical library inventory: book titles, physical copies, quantities, shelf numbers and exact shelf locations, categories and subjects. It has exactly **two account types — Administrator and Library Staff** — and no student portal, borrowing workflow, reservations, digital library or online service of any kind.

Everything is stored in the browser's **IndexedDB** on the device running the app. There is no Firebase, no Firestore, no cloud database, no external API and no internet authentication. Records persist when the browser is closed and reopened. A manual JSON backup exports every record and sign-in account; restoring a backup replaces the local database.

The site is also a **Progressive Web App**. A service worker caches every HTML page, stylesheet, module and icon, so the app can be installed and reopened with no internet connection. The status control shows **Online** or **Offline**, the state of the offline cache, and an explicit statement that cloud sync is not configured. It never claims that a record was uploaded.

Built with plain HTML5, CSS3 and ES modules. No build step, framework or bundler is required to run it.

---

## Quick start (first run)

```bash
npm install          # dev server + test dependencies only
npm start            # http://localhost:4173
```

1. Open <http://localhost:4173>. On that `localhost` address (or any HTTPS address) the browser can install the app. After opening a sign-in page, the status control at the bottom-right explains installation and offline caching.
2. If the database is empty, open `/admin/setup.html` directly, or use the **Create the first administrator** link on the administrator sign-in page.
3. Enter the administrator's own full name, email, optional phone and a password. No credentials are built into the code or shipped with the repository.
4. Sign in at `/admin/login.html` (administrator) or `/staff/login.html` (library staff).
5. As administrator, open **Library Settings** and type the school and library details manually: school name, library name, librarian, contact email, location, telephone, number of shelves, opening hours and any other information.
6. Create shelves (**Shelf Management**) and record books (**Book Management → Add New Book**).

### Install as an app

The app can be installed on Windows, macOS, Linux, Android, iPadOS and iOS from a supported browser. Installation requires a **secure context** — HTTPS or `localhost`. A plain `http://192.168.x.x` network address will run the site but browsers will not enable the service worker or install prompt.

* **Chrome / Edge (computer or Android):** use the install icon in the address bar, the browser menu → **Install app**, or the **Install app** action in the app's status panel.
* **iPhone / iPad (Safari):** open the site, tap **Share** → **Add to Home Screen**.
* Once installed, the app opens in its own window and uses the same local IndexedDB records.
* When an update is ready, the status panel offers **Reload to update**.
* No record is cached as HTML. The service worker stores only the static application shell; book records and accounts stay in IndexedDB and are read after the page loads.

If the status panel says **Open through HTTPS or localhost to install**, the page is being served over plain HTTP or opened as a file. It will still work locally, but installation and offline page caching are unavailable.

### Accounts on a fresh install

There are **no pre-made accounts**. The database starts empty:

* The first administrator is created once at `/admin/setup.html`; that page refuses to create a second "first" administrator.
* Library-staff accounts are created by an administrator in **Staff Management**.
* Administrator rights are granted only through the **Administrator Requests** process, approved by a *different* administrator.
* Passwords are stored as salted PBKDF2-SHA-256 hashes, never as plain text.

---

## What the system does

### Books and inventory
* Record a title with book code, ISBN, author, category, subject, publisher, year and description.
* Record the number of physical copies; each copy gets its own barcode (for example `TSS-MAT-0001-01`) and printable QR label.
* Store the **shelf** and the **exact shelf location** (for example "Bay C, Shelf 5, Row 2") on every title.
* Cached counters (total, available, unavailable, on-shelf) are rebuilt from the physical copy records after every change.
* Search by title, author, ISBN or book code; filter by category, subject, shelf and availability; paginate; open a details view with the physical-copy grid.
* Administrators can edit, archive, restore or permanently delete a title; staff see records according to the permissions the administrator grants.
* Every copy can be marked available, lost, damaged, sent for repair or withdrawn from stock.

### Shelves
* Create shelves with a name, 2–5 letter code, location, description and capacity.
* Standard templates for Atlas, Fiction, Dictionaries, Newspapers, Science, Mathematics, English and Literature, Reference Materials and General Reading.
* Shelf pages show titles, copies, available copies and exact locations; a shelf that still holds copies cannot be archived.

### Categories and classification
The seven reading categories requested by the school are always offered:

1. Mathematics
2. Science
3. English & Literature
4. Dictionaries & Reference
5. Atlas & Geography
6. Newspapers & General Knowledge
7. Other

Each title also carries a subject, academic level and reading purpose. The classification workspace shows counts, charts and a filterable table, and administrators (or staff granted the permission) can reclassify a title.

### Staff and administrators
* Create staff accounts with name, email, staff ID, phone and a temporary password.
* Activate, suspend, restore, reset passwords and remove accounts.
* Assign extra permissions on top of the read-only Library Staff defaults (add books, edit books, manage copies, manage shelves, reclassify titles).
* Administrator requests: a staff member applies with a reason (and optional phone), or an administrator proposes a colleague. The request stays **pending** until a **different** administrator approves or rejects it. Approval is the only code path that grants the administrator role.
* Suspend, restore or demote existing administrators; the last active administrator cannot be suspended or demoted.
* An append-only activity log records sign-ins, inventory changes, account changes and every administrator decision, and can be exported as CSV.

### Settings and backups
* Manual library information only — nothing is pre-filled or invented.
* Export a complete JSON backup (records **and** sign-in accounts) at any time.
* Restore a backup, which replaces the current local database after confirmation.
* Reset all local records, returning the app to first-administrator setup.

---

## Pages

Every page is a separate HTML document with its own address; navigation uses ordinary links and a shared sidebar. There is no single-page router.

**Library staff portal** (`/staff/`)

| Page | File | Purpose |
| --- | --- | --- |
| Sign in | `login.html` | Library Staff Login / Tema Secondary School, email, password, show/hide, remember email, offline help |
| Dashboard | `dashboard.html` | Inventory totals, recently added books, copies per shelf, category mix, recent activity |
| Books Collection | `books.html` | Search, filters, availability, details, copies |
| Add New Book | `add-book.html` | New title and first copies (permission `books.manage`) |
| Edit Book | `edit-book.html` | Update title, shelf and exact location (permission `books.edit`) |
| Library Shelves | `shelves.html` | Shelf arrangement and exact locations |
| Categories & Classification | `classification.html` | Seven categories, subject/level/purpose, filtering |
| Request Admin Access | `request-admin.html` | Submit a request and follow its status |
| My Profile | `profile.html` | Own name, phone, password and permissions |

**Administrator portal** (`/admin/`)

| Page | File | Purpose |
| --- | --- | --- |
| Sign in | `login.html` | Administrator sign-in (administrators only) |
| First administrator setup | `setup.html` | One-time first-admin creation; closes after setup |
| Dashboard | `dashboard.html` | Inventory, staff, administrators, pending requests and activity |
| Book Management | `book-management.html` | Full catalogue with edit, archive, restore and delete |
| Add / Edit Book | `add-book.html`, `edit-book.html` | Record and update titles |
| Shelf Management | `shelf-management.html` | Create, edit, archive and restore shelves |
| Categories & Classification | `classification.html` | Category and subject management |
| Staff Management | `staff-management.html` | Create, suspend, restore, reset and remove staff accounts; assign permissions |
| Administrator Requests | `admin-appointments.html` | Approve/reject requests, manage administrators |
| Activity Log | `activity-logs.html` | Audit trail and CSV export |
| Library Settings | `settings.html` | Library information, backup/restore, record summary, reset |
| My Profile | `profile.html` | Own details and password |

`/index.html` is a plain landing page with links to the two sign-in pages. First-time administrator setup is linked from `/admin/login.html` and available directly at `/admin/setup.html`.

---

## Offline storage, PWA and backup

* Database: IndexedDB database `tss-library-offline`, stores `docs`, `files`, `accounts` and `meta`.
* Offline shell: `sw.js` precaches every page, stylesheet, script, icon and the manifest. Navigation is network-first with an offline fallback; static assets are cache-first with a background refresh.
* Connection status: a status control is present on every sign-in and portal page and opens the **Connection and storage** panel. (The landing page deliberately keeps only the title, welcome line and two sign-in options.) It reports the real browser connection state, whether the app shell is cached, and that there is no cloud queue.
* There is **no cloud synchronisation** in this build. Book changes are written straight to IndexedDB on this device. The panel therefore reports **Pending cloud changes: 0 — cloud sync is not configured** and **Local-only**, rather than pretending a remote copy exists.
* Multiple devices do not share records. To move records, export a backup on one device and restore it on another. Do not restore that backup while the original is still being edited, because the two copies will diverge.
* Passwords: WebCrypto PBKDF2-SHA-256 with a random salt per account.
* Installability and installation are only available over HTTPS or `localhost`. The app remains usable over plain HTTP, but without service-worker caching.
* Backup shape:

```json
{
  "application": "TSS Library Inventory",
  "formatVersion": 1,
  "exportedAt": 1760000000000,
  "storage": "IndexedDB (offline)",
  "mode": "local",
  "collections": {
    "staff": [], "books": [], "bookCopies": [], "shelves": [],
    "activityLogs": [], "adminAppointments": [], "settings": []
  },
  "accounts": []
}
```

Store backups on a USB drive or in a school folder. Clearing browser data, changing computers or reinstalling the browser removes local records. See [docs/SECURITY.md](docs/SECURITY.md).

---

## Development and tests

```bash
npm start            # static dev server on port 4173
npm test             # 71 automated checks (Node + fake IndexedDB + jsdom + service-worker simulation)
npm run test:views   # view smoke tests only
```

The test suite covers first-administrator setup, local sign-in and password hashing, shelves, books and copies, cached counters, categories, manual library information, staff accounts, suspension, governance rules (including the four-eyes administrator approval), activity logging, backup/restore and every surviving view rendered in jsdom.

**Verified:** all 71 automated checks pass; every JavaScript file passes `node --check`; every internal link and asset reference in every HTML page resolves on disk. The PWA suite checks the manifest, PNG icon sizes, the complete precache list, live-server MIME types, registration on every page, a jsdom boot of the status panel, and offline navigation/fallback in a simulated service-worker cache.


**Not verified here:** no headless or physical browser was available in this workspace, so installation on a real phone/tablet, an actual offline relaunch, downloading a backup file, printing labels and browser-only password generation were exercised by code review, jsdom and service-worker simulation rather than a real device. Run the manual checks in [docs/CHECKLIST.md](docs/CHECKLIST.md) before declaring a deployment complete.

---

## Project structure

```
index.html                 Landing page (two sign-in links)
offline.html               Offline navigation fallback
manifest.webmanifest       Installable app manifest
sw.js                      Service worker and precache list
staff/                     Library staff documents
admin/                     Administrator documents
assets/css/                main.css, auth.css, staff.css, admin.css
assets/img/logo.svg        Logo mark
assets/img/icons/          Installable PNG and Apple touch icons
assets/js/pwa.js           Service-worker registration, status and install UI
assets/js/core/            auth, db, IndexedDB backend, password hashing, permissions,
                           seed, UI helpers, icons, charts, barcode/QR
assets/js/portal/          page bootstrap/guard, page registry, links, sign-in screens
assets/js/services/        books, shelves, settings, accounts, admin, activity, setup
assets/js/views/staff/     dashboard, books, book-form, shelves, classification,
                           staff, settings, profile, request-admin
tests/                     node:test suites
tools/serve.mjs            Static development server
docs/                      INSTALLATION, DATABASE, SECURITY, CHECKLIST
```

## Design

Navy blue `#102f46`, teal `#16a085`, white and light grey, DM Sans. No photographs, book-cover images, decorative banners or unnecessary graphics — only the logo mark and small functional icons. Simple cards, tables and forms; responsive sidebar and top bar.

## Hosting and the public link

The application is static: every HTML file can be served by any HTTPS static host (including a Firebase Hosting project, IIS, nginx or Apache). Service-worker scope and installation require HTTPS at the site root, or `localhost` for development.

This repository does **not** contain Firebase project configuration, a project ID or deployment credentials, and no public URL is created by the code. The school can deploy these static files with its own hosting account. Doing so does not add cloud accounts or data sync: records remain local to each browser unless a separate authenticated backend is added. That backend is intentionally outside this fully-offline build.

## Further documentation

* [docs/INSTALLATION.md](docs/INSTALLATION.md) — Windows 11 setup, running, hosting, backup and first-admin steps
* [docs/DATABASE.md](docs/DATABASE.md) — IndexedDB collections, fields and backup format
* [docs/SECURITY.md](docs/SECURITY.md) — local accounts, hashing, permissions, audit and physical security
* [docs/CHECKLIST.md](docs/CHECKLIST.md) — requirement-by-requirement verification status
