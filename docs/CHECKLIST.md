# Verification checklist

Status is reported honestly: **Pass (automated)** means a test exercises it in this repository; **Pass (code review)** means the code path exists and was inspected but has no automated test; **Manual** means it needs a real browser or printer.

Test command:

```bash
npm test
```

Current result: **71 passing, 0 failing**.

---

## First administrator and sign-in

| Requirement | Status | How verified |
| --- | --- | --- |
| No hardcoded administrator name, email or password | Pass (automated) | `tests/pages.test.mjs` scans HTML/JS; `tests/services.test.mjs` starts from an empty database |
| First administrator setup page with name, email, optional phone, password, confirm, authorisation checkbox | Pass (automated) | `tests/pages.test.mjs` checks fields; `tests/services.test.mjs` creates the admin |
| Setup closes after one administrator exists | Pass (automated) | `adminSetupStatus` and duplicate setup rejection |
| Staff login titled Library Staff Login / Tema Secondary School | Pass (automated) | `tests/pages.test.mjs` |
| Email, password, show/hide, remember email, forgot-password help | Pass (automated) | HTML assertions; toggles and remember logic code review |
| Password stored hashed, never plain | Pass (automated) | Sign-in compares hashes; no plain password in records (`tests/services.test.mjs`) |
| Administrators and Library Staff are the only roles | Pass (automated) | `tests/features.test.mjs` |
| Administrator sign-in refuses staff accounts | Pass (code review) | `admin-login.js` signs out and shows an error for non-admins |

## Books, copies, shelves and categories

| Requirement | Status | How verified |
| --- | --- | --- |
| Record books manually with code, ISBN, category, subject, shelf, exact location, copies | Pass (automated) | `createBook`, `updateBook`, view render tests |
| Search, filters and pagination | Pass (automated) | `filterBooks` tests; pagination code review |
| Quantity counters update automatically | Pass (automated) | Cached counters rebuilt after copy status change and copy additions |
| Copy records with unique barcodes | Pass (automated) | Barcode uniqueness and format assertions |
| Shelves with name, code, location, description, capacity | Pass (automated) | Create/update/duplicate-code tests |
| Seven required categories | Pass (automated) | Exact vocabulary test |
| Category stats and filtering | Pass (code review) | Classification view renders; filtering handlers inspected |
| Exact shelf location displayed in details | Pass (automated) | Book view render test matches `Bay C, Shelf 5` |
| Archive, restore, permanent delete | Pass (automated) | Admin delete test, staff delete refusal |

## Staff and administrator governance

| Requirement | Status | How verified |
| --- | --- | --- |
| Create staff accounts with role assignment | Pass (automated) | New accounts are always Library Staff; test asserts role |
| Activate, suspend and restore accounts | Pass (automated) | Suspension blocks sign-in; restoration allows it |
| Password reset by administrator | Pass (automated) | Old password rejected, new password works |
| Extra permissions for staff | Pass (automated) | Overrides stored and unknown keys ignored |
| Administrator rights never auto-granted | Pass (automated) | Pending request leaves role unchanged |
| Only a different administrator approves | Pass (automated) | Self-review and own-proposal refusals |
| Reject leaves the applicant as staff | Pass (automated) | Rejection test |
| View administrators, demote, suspend | Pass (automated) | Demotion and last-admin guards |
| Last active administrator protection | Pass (automated) | Suspend/demote refusal tests |
| Activity log with administrator decisions | Pass (automated) | Audit action assertions |
| Activity CSV export | Pass (code review) | Uses the tested `downloadCsv` helper; no browser download test |

## Library settings and backup

| Requirement | Status | How verified |
| --- | --- | --- |
| Library information starts blank apart from the official contact email | Pass (automated) | Default settings test; view renders "Not Recorded Yet" |
| School name, library name, librarian, email, location, phone, shelves, hours, notes | Pass (automated) | Save and reload settings test |
| Official email tsslibrarymanagement@gmail.com shown | Pass (automated) | Settings source and view |
| Backup includes records and accounts | Pass (automated) | Snapshot assertions |
| Restore replaces the database | Pass (automated) | Removed and post-backup records disappear after restore |
| Invalid backup rejected | Pass (automated) | Application/format checks |
| Backup file download / upload in a real browser | Manual | No headless browser; service layer tested |
| Full reset returns to setup | Pass (code review) | `resetLocalData` tested (`resetDatabase` uses it); redirect manual |

## Structure, offline and design

| Requirement | Status | How verified |
| --- | --- | --- |
| Multi-page HTML, one file per module | Pass (automated) | Registry/document/link tests |
| Every internal link and asset exists | Pass (automated) | Disk resolution test |
| No student portal, registration or accounts | Pass (automated) | Deleted paths and source scan |
| No Firebase, Firestore, external API or online auth | Pass (automated) | Source scan and absence of Firebase files |
| Records persist across close/reopen | Pass (code review) | IndexedDB persistence; no browser restart test |
| Responsive sidebar/top bar | Manual | CSS inspection |
| Navy/teal/white, no images or cover art | Pass (code review) | Plain text cover tiles, logo only |
| Loading, empty and error states | Pass (code review) | Shared UI helpers used by views |
| Barcode/QR label printing | Manual | Print dialog required |
| Sign-in show/hide and remember-me behaviour | Manual | DOM handlers present; no browser interaction test |

## Progressive Web App

| Requirement | Status | How verified |
| --- | --- | --- |
| Valid installable web app manifest | Pass (automated) | `tests/pwa.test.mjs` parses the manifest and checks name, start URL, scope, display mode, colours and shortcuts |
| PNG app icons at 192 and 512, including maskable and Apple touch | Pass (automated) | PNG signature and width/height assertions |
| Service worker caches every HTML page, CSS, JS, icon and the manifest | Pass (automated) | Every precache URL is checked against disk; every asset is required to appear in `PRECACHE_URLS` |
| Service worker is served from the site root with a root scope | Pass (automated) | Live-server test checks `200`, JavaScript MIME and `Service-Worker-Allowed: /` |
| Every page declares the manifest, Apple icon and PWA script | Pass (automated) | All 26 HTML documents scanned |
| Offline navigation returns a cached page | Pass (automated simulation) | Service-worker VM with a failing network returns the cached dashboard |
| Query-string and directory navigations reuse cached shells | Pass (automated simulation) | Sign-in redirect URL and `/staff/` fallback tests |
| Unknown uncached page shows the offline fallback | Pass (automated simulation) | `offline.html` returned without network |
| Online/Offline indicator and status panel | Pass (automated) | jsdom boots the widget, opens the panel, dispatches `offline`, checks labels |
| No false synchronisation claim | Pass (automated) | Panel states local-only, zero pending cloud changes and no cloud sync; source rejects "synced" claims |
| Installation prompt / iOS Add to Home Screen instructions | Pass (code review) | `beforeinstallprompt`, install button and iOS guidance inspected; no real device available |
| Actual installation on phone/tablet/computer | Manual | Must be run on a real HTTPS deployment; not performed in this workspace |
| Actual offline relaunch after closing the browser | Manual | Service-worker simulation passed; no real browser was available |
| Update available / reload flow | Pass (code review) | Waiting-worker detection, `SKIP_WAITING` and controller-change reload inspected; manual browser test still required |
| Responsive layout on phone, tablet and desktop | Manual | Existing CSS breakpoints retained; visual device inspection still required |
| Public HTTPS link | Not delivered | No hosting account, project ID or deployment credentials exist in this workspace. See README's hosting note. |
| Cloud sync / Firestore offline cache | Not implemented by design | The selected local-PWA option preserves the fully-offline architecture. No cloud queue or remote copy exists. |
| Pending changes and duplicate prevention during sync | Not applicable | There is no sync queue. Local book, copy and shelf uniqueness checks still run before every write. |
| Privileged administrator actions while offline | Not applicable (local-only) | There is no server-backed approval endpoint to verify against. Existing local role and four-eyes checks remain in force, and must not be treated as server security. |
| Separate administrator/staff authentication | Pass (automated) | Existing role guards and separate sign-in pages unchanged; PWA caches no account rows |

## Known limitations

1. **Single browser, single device.** Data is not shared between computers or phones. Each browser/device keeps its own IndexedDB record set. Installation does not create a shared database.
2. **No cloud sync or Firestore.** This build is deliberately local-only, so there are no pending uploads, no multi-device conflict handling and no server verification for administrator approvals.
3. **No email.** Password reset is done by an administrator in person; there is no reset email.
4. **No automated browser tests.** Installation, offline relaunch, backup download/upload, printing and remember-me were not exercised in a real browser. The service-worker tests use a VM simulation, not Chromium.
5. **Local administrator risk.** A Windows administrator can inspect or alter local browser data. Physical/Windows security is part of the system's security.
6. **The Google Fonts request is optional.** Without internet the browser falls back to the system sans-serif font; no functionality is affected.
7. **Secure context required.** Service-worker caching and installation need HTTPS or `localhost`. Plain HTTP LAN access runs the pages but does not install or cache them.
