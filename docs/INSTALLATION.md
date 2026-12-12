# Installation and deployment

This guide covers running TSS Library locally in demo mode, connecting the real
Firebase project (`tss-library-management-s`), bootstrapping the first Super
Admin, and deploying rules, functions and hosting.

---

## 1. Requirements

| Tool | Version | Needed for |
| --- | --- | --- |
| Node.js | 20 or 22 LTS | dev server, tests, Cloud Functions |
| npm | 10+ | dependencies |
| Firebase CLI | 13+ (`npm i -g firebase-tools`) | deploy and emulators |
| A modern browser | Chrome, Edge, Firefox or Safari | the app itself |

No build step is required for the website: the browser loads the ES modules
directly.

---

## 2. Run the project locally (demo mode)

```bash
git clone <this repository>
cd library-management-website
npm install
npm start
```

* Website: <http://localhost:4173>
* Staff console: <http://localhost:4173/staff/>
* Student portal: <http://localhost:4173/student/>

`tools/serve.mjs` serves static files on port 4173 (override with
`PORT=5000 npm start`) and blocks path traversal. Use `npm run dev` for the same
server.

### Tests

```bash
npm test               # 90 tests: data layer, features, governance, views, pages
npm run test:views     # DOM smoke tests only
```

The suite runs against the real IndexedDB backend with the demo seed, so the
approval workflow, permissions, appointments and support tickets are exercised
end-to-end without a Firebase project. Rules and functions are not emulated.

### Demo mode

`assets/js/firebase-config.js` still contains placeholders, so the app runs on a
local backend:

* Data lives in IndexedDB (`tss-library` database) in the browser you use.
* Accounts are stored with PBKDF2-SHA256 hashes (120,000 iterations).
* The demo library is seeded on first load: 9 shelves, 30+ titles, 100+ copies,
  loans, reservations, notifications, digital resources, settings.
* A "Demo mode" pill is shown in the console/sidebar and on the sign-in screens.

Data is per-browser. To start again from a clean seed open **System Settings →
Data & environment → Reset demo data** (Super Admin), or clear site data.

### Tests

```bash
npm test
```

Expected: 39 passing tests (data layer + view smoke tests). See
[CHECKLIST.md](CHECKLIST.md) for what is and is not covered.

---

## 3. Create and connect the Firebase project

> The project ID used throughout this repository is `tss-library-management-s`.
> If the school's project has a different ID, update
> `assets/js/firebase-config.js`, `.firebaserc` and the instructions below.

1. Open the [Firebase console](https://console.firebase.google.com/) and select
   (or create) the project `tss-library-management-s`. A **Blaze** (pay-as-you-go)
   plan is required for Cloud Functions; usage at school scale stays within the
   free allowances in practice, but the plan must be enabled.
2. **Authentication → Sign-in method**: enable **Email/Password**. Leave
   anonymous sign-in disabled.
3. **Firestore Database**: create the database in production mode. Recommended
   location: `europe-west1` (close to Ghana, same region as the functions).
4. **Storage**: create the default bucket (same region).
5. **Project settings → General → Your apps → Web app**: register an app and copy
   the `firebaseConfig` object.
6. Paste the real values into `assets/js/firebase-config.js`:

```js
export const firebaseConfig = {
  apiKey: '…',                       // public web API key
  authDomain: 'tss-library-management-s.firebaseapp.com',
  projectId: 'tss-library-management-s',
  storageBucket: 'tss-library-management-s.appspot.com',
  messagingSenderId: '…',
  appId: '…'
};
```

These are public identifiers, not secrets. Access is controlled by the rules in
this repository. **Never** put a service-account JSON key or admin SDK private
key in this file or anywhere else in `assets/`.

Reload the site: the demo-mode label disappears and the app now talks to
Firebase Authentication, Firestore and Storage. The dataset starts empty (no
seeding is performed on the real backend).

---

## 4. Deploy rules, indexes and functions

```bash
npm install -g firebase-tools      # once
firebase login
firebase use tss-library-management-s

npm --prefix functions install     # installs firebase-admin + firebase-functions
firebase deploy --only firestore:rules,firestore:indexes,storage,functions
```

What each part does:

| File | Purpose |
| --- | --- |
| `firestore.rules` | Role-based access for every collection (see [SECURITY.md](SECURITY.md)) |
| `firestore.indexes.json` | Composite indexes used by notifications, activity, reservations, loans, books, digital resources, change requests, administrator appointments, support tickets and contact messages |
| `storage.rules` | Private PDFs (published only for students) and support attachments |
| `functions/index.js` | `createStaffAccount`, `updateStaffAccount`, `deleteStaffAccount`, `createStudentAccount`, `updateStudentAccount`, `createReservation`, `cancelReservation`, `resolveStudentLogin`, `updateStaffPermissions`, `appointAdministrator`, `reviewAdministratorAppointment`, `submitChangeRequest`, `reviewChangeRequest`, `createSupportTicket`, `updateSupportTicket`, `sendContactMessage`, `administratorSetupStatus`, `initialiseAdministrator` |

All functions are deployed to **europe-west1**, matching `functionsRegion` in
`assets/js/firebase-config.js`. If you change the region, change both.

---

## 5. Create the first administrator

There are **no built-in administrator credentials**. The first administrator is
created once, by the school, from the website itself:

1. Deploy the functions first (`firebase deploy --only functions`).
2. Optional second factor: set a setup code that only the installer knows.
   ```bash
   firebase functions:secrets:set ADMIN_SETUP_CODE
   firebase deploy --only functions
   ```
   If the secret is set, `initialiseAdministrator` rejects any request that does
   not present the same code. If it is not set, the one-time lock below is the
   only requirement.
3. Open `https://<your-site>/admin/setup.html`:
   * administrator's full name;
   * the email address the school controls (this becomes the sign-in address);
   * phone number (optional);
   * password (at least 8 characters, with a letter and a number) and confirmation;
   * the setup code, if one was configured;
   * tick the authorisation box.
4. `initialiseAdministrator` creates the Firebase Authentication user and the
   `staff/{uid}` document with `role: "super_admin"`. It refuses to run if any
   administrator already exists and writes a `system/initialSetup` lock first, so
   two installers cannot both become the first administrator. If account
   creation fails, the lock and Auth user are rolled back.
5. Sign in at `/admin/login.html`. Create all other staff in **Staff Management**
   (they receive a Firebase account through `createStaffAccount`; passwords are
   never stored in Firestore).
6. Open **System Settings → School information** and save the school identity
   and borrowing policy; then check **Settings → Approvals**.
7. Add a second administrator from **Staff Management → Appointments** once the
   second person has an account. Every appointment needs a *different*
   administrator to approve it, so do not leave the school with only one.

Passwords are handled by Firebase Authentication only. The setup page is
`noindex`, displays nothing once setup is complete, and the server checks the
lock again on every call — a stale browser tab cannot create a second
administrator.

## 6. Seed real shelves

The nine shelves (Atlas, Fiction, Dictionaries, Newspapers, Science,
Mathematics, English & Literature, Reference, General Reading) are part of the
demo seed. On a live project, add them from **Library Shelves** before adding
books — each needs a name, code, location, capacity and description. Book codes
and copy barcodes derive from the shelf code (`FIC` → `TSS-FIC-0001-01`).

---

## 7. Deploy the website

```bash
firebase deploy --only hosting
```

`firebase.json` serves the repository root, excluding `functions/`, `tests/`,
`tools/`, `docs/`, rules files, `package*.json` and markdown. Long-lived caching
is applied to CSS and images, no-cache to JavaScript so updates are picked up,
and basic security headers (`nosniff`, `SAMEORIGIN`, referrer policy, camera-only
permissions policy) are set.

Custom domain: **Hosting → Add custom domain** in the console (for example
`library.tss.edu.gh`), then add the DNS records Firebase provides.

### HTTPS and the camera

The QR scanner uses `getUserMedia`, which browsers only allow on HTTPS or
`localhost`. Hosting is HTTPS by default; `npm start` on `localhost` also works.
The scanner always offers manual barcode entry as a fallback.

---

## 8. Emulators (optional, for development)

```bash
firebase emulators:start
```

Ports: Auth 9099, Firestore 8080, Storage 9199, Functions 5001, Hosting 5000, UI 4000.
The client SDK loads from the gstatic CDN and connects to the production project
unless you add `connectAuthEmulator` / `connectFirestoreEmulator` calls in
`assets/js/core/backends/firestore.js`; the emulator flow is intended for rules
and function testing rather than for the school's day-to-day use.

---

## 9. Operational notes

* **Backups**: Firestore has scheduled backups on Blaze; additionally use
  **System Settings → Download JSON snapshot** for an on-demand export, and
  export the Students and Loans CSVs from Reports each term.
* **Stale holds**: when a staff member opens the console, expired reservations
  are released automatically (`expireStaleReservations`). No cron job is needed.
* **Password resets**: Super Admin can set a new password for any staff or
  student from the account editors (functions update the Auth user). Students who
  forget their password should ask at the desk.
* **Adding a new school year**: archive reports, then update classes and
  student IDs in Students; book codes and barcodes do not change.

---

## 10. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| The demo-mode pill is still visible after editing config | A placeholder token is still present. Check `assets/js/firebase-config.js` — every `PASTE_…` must be replaced. |
| "Missing or insufficient permissions" | Rules not deployed, or the signed-in user has no `staff`/`students` document. Deploy `firestore.rules` and check the user's document. |
| Sign-in says "No student account matches that ID" | The `studentIds` registry has no entry, or `resolveStudentLogin` is not deployed / in another region. |
| Reservation functions fail with `internal` | Composite indexes may still be building. Check the Firestore indexes tab and the function logs. |
| Storage upload returns 403 | Storage rules not deployed, file too large (25 MB PDF / 4 MB image), or wrong content type. |
| Blank portal page | Open the browser console; a module failed to load. Confirm the site is served over HTTP(S) rather than `file://`. |
| Camera does not open in the scanner | The page is not on HTTPS, permission was denied, or the device has no camera. Use manual entry. |

---

## 11. What still needs the owner

1. Paste the real `firebaseConfig` values (web API key, messaging sender ID, app ID).
2. Create the first Super Admin document as described in section 5.
3. Run the deploy commands in sections 4 and 7.
4. Replace the placeholder contact details on the landing page and in System Settings
   (phone number, email address, postal address) with the school's real details.
5. Decide the real borrowing policy (books per student, loan length, renewals,
   reservation limit, hold days) in **System Settings**.
