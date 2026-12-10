# Development and testing checklist

Updated as the build progressed. **Statuses are honest**: "Pass (automated)"
means a test in this repository exercises the behaviour; "Rendered" means the
view was mounted with real demo data in jsdom; "Not exercised" means the code
exists but has not been run in the relevant environment (browser, camera,
Firebase project).

Run everything with:

```bash
npm test          # 56 tests, all passing
```

---

## A. Build checklist

| # | Deliverable | Status | Notes |
| --- | --- | --- | --- |
| 1 | Design system and responsive shell (`assets/css/main.css`) | Done | Navy/teal palette, cards, tables, charts, print styles, mobile drawer |
| 2 | Core layer (router shell, auth, permissions, db, backends, UI kit) | Done | IndexedDB demo backend + Firestore backend behind one contract |
| 3 | Domain rules (circulation, reservations, recommendations, reports) | Done | Pure functions, unit-tested |
| 4 | Services (settings, books, copies, shelves, loans, reservations, students, accounts, digital, notifications, activity, storage, functions) | Done | 19 data-layer tests + 10 feature tests |
| 5 | Staff console: 12 modules | Done | Dashboard, Books, Add/Edit Book, Shelves, Circulation, Reservations, Students, Digital, Reports, Notifications, Staff, Settings |
| 6 | Student portal: 7 modules | Done | Dashboard, Catalogue, Loans, Reservations, Digital, Notifications, Profile |
| 7 | Public pages (landing, staff login, student login, student register) | Done | All internal links resolve; demo credentials shown only in demo mode |
| 8 | QR / barcode generation and camera scanning | Done | Vendored qrcode, jsQR, JsBarcode; manual entry fallback |
| 9 | Firestore rules and indexes | Written, not deployed | Static review only — no Firebase project available here |
| 10 | Storage rules | Written, not deployed | Published-PDF gating via `firestore.get` in Storage rules |
| 11 | Cloud Functions (accounts, reservations, student-ID lookup) | Written, not deployed | `node --check` passes; needs a Blaze project to deploy |
| 12 | `firebase.json`, `.firebaserc` | Done | Hosting ignore list, security headers, emulator ports |
| 13 | Tests (data layer, features, views, interactions) | Done | 56 passing |
| 14 | README, installation guide, security notes, this checklist | Done | |

---

## B. The 15 feature checks

| # | Check | Status | Evidence / remark |
| --- | --- | :-: | --- |
| 1 | Staff sign-in by role; wrong password rejected; a student cannot use the staff portal (and vice versa) | **Pass (automated)** | `staff and student authentication with role resolution` |
| 2 | Student self-registration validates the ID, blocks duplicates, and the student can sign in with their ID | **Pass (automated)** | `student self-registration validates and prevents duplicate IDs` — demo backend. Firebase path goes through `createUserWithEmailAndPassword` + `studentIds` transaction and is **not exercised** (no project). |
| 3 | Role restrictions hold in the menu, the route guard and Security Rules | **Partly verified** | Menu + guard matrix automated (`role permissions and navigation differ by role`). Rules are written and reviewed, but **not run** in the emulator or a live project. |
| 4 | Adding a book creates copies with unique barcodes and updates shelf/title counts | **Pass (automated)** | `book creation generates copies with unique barcodes` |
| 5 | Catalogue search, filters, sort and pagination behave | **Pass (automated)** | `catalogue search matches titles, authors and ISBNs; filters and sorting work`, `pagination maths used by every table`, plus DOM interaction tests that type in the staff search box and change the student availability filter |
| 6 | Issuing a copy blocks double loans, borrowing limits and overdue borrowers | **Pass (automated)** | `issues a copy, blocks duplicates, enforces limits and returns safely`, `borrowing limit and overdue block are enforced`, `issue guard rejects unavailable copies` |
| 7 | Returning a copy blocks double returns and frees the copy | **Pass (automated)** | Covered by the issue/return test (second return rejects, copy returns to `available`) |
| 8 | Renewals follow the configured policy and stop at the limit | **Pass (automated)** | `renewal rules respect the configured policy` |
| 9 | Overdue status and days-late are computed correctly | **Pass (automated)** | `due date helper and policy defaults`, `borrowing limit and overdue block are enforced` |
| 10 | Reservations: queue position, reservation limit, hold, expiry and promotion | **Pass (automated)** | `reservation queue: positions, limits, holds and expiry` |
| 11 | Notifications: per-recipient fan-out, unread count, mark all read, targeted announcements | **Pass (automated)** | `notifications: unread counts and mark-all-read`, `announcements reach the right audience only`; 9 notification types defined |
| 12 | Digital library: PDF-only, size limit, students see published only, viewer opens | **Partly verified** | Validation + publishing automated (`digital upload accepts PDFs only…`, `digital library: published resources only for students`); student view renders the embedded `iframe.pdf-viewer`. **Actual PDF playback in a browser was not exercised.** |
| 13 | Reports reflect real data, charts render, CSV exports are valid | **Partly verified** | `reports are derived from real data`, `CSV export quotes separators, quotes and newlines`, reports view renders with charts. **Printing and the browser download were not exercised.** |
| 14 | QR/barcode labels: payload round-trips and label markup builds | **Partly verified** | `QR payloads and barcode labels round-trip`, `barcode parsing accepts QR payloads and bare barcodes`. **Label printing, camera scanning and Code 128 rendering were not exercised** (vendor scripts need a browser; camera needs HTTPS + hardware). |
| 15 | Settings save and immediately change circulation/reservation policy | **Pass (automated)** | `saving settings changes the policy used by circulation` |

### Additional checks run

| Check | Status |
| --- | --- |
| The real portal shell boots: sidebar, topbar, dashboard, then routes to Books | Pass (automated, jsdom) |
| All 12 staff views render with the demo dataset | Pass (automated, jsdom) |
| All 7 student views render with the demo dataset | Pass (automated, jsdom) |
| Book edit form loads an existing book | Pass (automated) |
| Every HTTP route and static asset returns 200 from the dev server | Pass (`/`, `/staff/`, `/staff/login.html`, `/student/`, `/student/login.html`, `/student/register.html`, CSS, JS, vendor libs, images) |
| Every internal link in the HTML pages resolves to a file | Pass |
| Every `navigate()` / `#/…` target in JS maps to a declared route | Pass |
| ES module graph bundles cleanly (no missing exports) | Pass (esbuild, all five entry points) |
| Demo mode never enables open Security Rules | Pass (no `allow read, write: if true` in any rules file) |

### Known gaps (deliberately not claimed)

* The app has **not** been deployed to Firebase: no credentials were available.
* Firestore/Storage rules and Cloud Functions have **not** been executed against
  the emulator or a live project.
* Browser-only interactions (printing, CSV download dialogue, camera scanning,
  PDF playback, desktop notifications) are implemented but were **not** driven
  through a real browser in this environment.
* Demo data lives in the browser's IndexedDB; it is per-browser and is not shared
  between devices.
