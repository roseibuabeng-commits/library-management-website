# Security model

TSS Library assumes the browser is hostile. Anything the interface hides is also
refused by the server.

---

## 1. Where authority lives

| Layer | Responsibility |
| --- | --- |
| Firebase Authentication | Credentials, email/password sign-in, account disable, password resets |
| Firestore / Storage Security Rules | Every read and write from a browser, checked against the caller's staff/student document |
| Cloud Functions (Admin SDK) | Account creation, role changes, password setting, student reservations, student-ID lookup |
| Client (`core/permissions.js`) | Navigation, route guards and button visibility **only** — never the security boundary |

The role that matters is the one stored in `staff/{uid}.role` or the fact that
`students/{uid}` exists with `role: "student"`. A user cannot change either from
the browser: the `staff` collection is read-only to clients and student updates
are limited to their own contact fields.

---

## 2. Firestore rules in brief

`firestore.rules` defines:

* `isStaff()` — signed in **and** a `staff` document exists with `active == true`.
* `isSuperAdmin()` / `isLibrarian()` / `isManager()` — derived from that document.
* `isStudent()` — signed in **and** an active `students` document exists.
* `hasOverride(permission)` — the per-account `permissionOverrides` map on the
  staff document; `isReviewer()` and `isSupportTeam()` build on it.

| Collection | Read | Write |
| --- | --- | --- |
| `staff` | any active staff | nobody (Cloud Functions only) |
| `students` | staff, or the student themself | students: `email`, `interests`, `updatedAt`, `phone`, `photoUrl`; staff: full; create only via self-registration pattern or Cloud Functions |
| `studentIds` | staff only | create once by the registering student, matching their own Auth email |
| `books` | signed in | Super Admin only; desk staff may only touch availability counters |
| `bookCopies` | signed in | Super Admin create/delete; staff update (circulation) |
| `shelves` | signed in | Super Admin only |
| `loans` | staff, or the owning student | staff create/update; managers delete |
| `reservations` | staff, or the owning student | staff; **students go through Cloud Functions** |
| `notifications` | staff, or the recipient | staff; recipients may only flip `read`/`readAt`, and delete their own |
| `digitalResources` | staff; students only when `published == true` | Super Admin; students may bump `views`/`downloads` |
| `activityLogs` | managers | append-only, `actorUid` must be the caller |
| `settings` | signed in | Super Admin only |
| `changeRequests` | the requester and reviewers | **nobody** — Cloud Functions only |
| `adminAppointments` | the requester and administrators | **nobody** — Cloud Functions only |
| `supportTickets` | the reporter, or the support team | **nobody** — Cloud Functions only |

There is **no** `allow read, write: if true` anywhere, and unmatched paths are
denied by default. Because catalogue, shelf, digital and policy writes are closed
to everyone except the Super Admin, granting a librarian `books.manage` in the UI
cannot turn into a direct Firestore write: the change must go through
`submitChangeRequest` and an administrator's approval.

### Why reservations are server-side

Issuing a hold moves four documents at once (reservation, copy, book counters,
student counter) and can promote the next student in the queue — writing another
student's record. Allowing that from a student's browser would require rules
that let one student write another's data. Instead:

* `createReservation` and `cancelReservation` re-check eligibility, race-safety
  and limits with the Admin SDK and a transaction.
* Students can read their own reservations but cannot write them.

Staff keep the client-side path because their rules already allow the full
write set.

---

### Why approvals are server-side in Firebase mode

The Approval Centre is a *workflow*, so its integrity cannot depend on the
browser:

* `submitChangeRequest` re-reads the caller's staff document, checks
  `approvals.submit`, honours the administrator's per-action switches and stores
  the request with the Admin SDK. A staff client cannot write `books` directly.
* `reviewChangeRequest` re-checks `approvals.review`, refuses self-review,
  applies the proposal server-side, and records the reviewer, comment and result.
  If applying fails, the request is rejected with the failure — an approval never
  reports success for a change that did not happen.
* `adminAppointments` follow the same shape: a staff member requests access (or
  an administrator nominates them), a **different** administrator approves, and
  the role change happens in the function with an updated custom claim.
  `requestAdministratorAccess` refuses an existing administrator, an inactive
  account or a duplicate pending request; ordinary staff cannot approve.
  Firestore rules let a staff member read only their own request, so a browser
  cannot approve itself or rewrite the status.
* `updateStaffPermissions` accepts only the 29 known permission keys and refuses
  to edit the caller's own account or an existing administrator.

## 3. Storage rules

* `digital/{resourceId}/original.pdf` — read by staff, or by a signed-in student
  **only while** `digitalResources/{resourceId}.published == true` (checked with
  `firestore.get` inside the Storage rule). Writes require a manager role, a PDF
  content type and a size under 25 MB.
* `covers/{file}` — read by signed-in users, written by managers only, images
  under 4 MB.
* Everything else: `allow read, write: if false`.

No public download URLs are stored. The client requests a URL per view/session
for an authenticated user, and the object itself is not world-readable.

> Operational note: Firebase Storage download URLs are bearer tokens. Rotating
> tokens (Storage → object → "Revoke tokens") invalidates any URL that leaked.

---

## 4. Passwords and personal data

* Live accounts use **Firebase Authentication**. Passwords never reach Firestore,
  Cloud Functions logs or the client after submission.
* Demo mode hashes passwords with **PBKDF2-SHA-256, 120,000 iterations**, a
  per-account random salt, stored in IndexedDB. Plain passwords are never stored.
* Account creation and password setting run in Cloud Functions; the Admin SDK
  creates the Auth user first and rolls it back if the Firestore write fails.
* Student ID → email mapping is resolved by `resolveStudentLogin`, which returns
  only the sign-in address for a well-formed ID. The registry itself is not
  readable by clients, so one student cannot enumerate others.
* Personal data kept is deliberately small: name, class, student ID, optional
  email/phone, interests, borrowing records.

---

* `support/{ticketId}/{file}` — ticket attachments: any signed-in account may
  upload a PDF or image under 5 MB; reads need a signed-in session, and the
  object is only reachable through an unguessable download token.

## 5. Guardrails

* A Super Admin cannot demote, deactivate or delete **the last active Super
  Admin**, and cannot change their own role or deactivate themselves.
* Nobody can review their own change request or approve an administrator
  appointment they nominated.
* Administrators hold every permission through their role; overrides are refused
  for them, so there is no way to partially disable an administrator silently.
* A staff or student account that is deactivated is also disabled in Firebase
  Authentication, and its refresh tokens are revoked.
* Returning a book twice, issuing a copy that is not available, exceeding the
  borrowing limit, reserving past the limit, or reserving a title you already
  have on loan are all rejected inside transactions.
* Activity logs are append-only; no rule permits updating or deleting history.

---

## 6. Frontend handling

* All user-supplied text is escaped before being inserted as HTML (`escapeHtml`
  in `core/util.js`); views use it consistently.
* No `eval`, no dynamic `innerHTML` from URLs alone, no third-party trackers.
* Vendored libraries (`qrcode`, `jsQR`, `JsBarcode`) are MIT-licensed copies in
  `assets/vendor/`, not CDN scripts, so a compromised CDN cannot execute code.
* The Firebase SDK is loaded from the official gstatic CDN and only when a real
  configuration is present.
* Content Security: the app avoids inline event handlers; the landing page has
  one small inline script for the footer year.

---

## 7. Known limitations (be aware)

1. **Rules are untested against the emulator** in this environment. Before going
   live, run `firebase emulators:start --only firestore,storage` and walk the
   checklist with each role.
2. **Self-registration can claim an unregistered student ID.** The registry
   prevents duplicates and ties the entry to the caller's own email, but a
   student who knows an unused ID could register it first. Mitigation: disable
   self-registration in Settings and let staff issue accounts, or pre-register
   the whole school at the start of the year.
3. **Activity log writes are client-originated.** `actorUid` must match the
   caller, but a determined user could write a misleading `details` string about
   their own action. Logs are an operational aid, not a legal audit trail.
4. **Storage URL tokens** are revocable but, while valid, work for anyone holding
   them. Do not share links to digital resources.
5. **Demo mode is not production security** — everything lives in the browser and
   can be edited by the person using it. In demo mode the approval gate is
   enforced by the service layer, not by rules; Firebase mode is the security
   boundary.
6. **Support attachments are token-protected, not per-user authorised in
   Storage.** Firebase download URLs carry an unguessable token; anyone given the
   link can open the file. Do not forward ticket attachments.
7. **Settings switches are convenience, not security.** Turning an approval rule
   off stops the UI from submitting a request, but rules and functions still
   require an administrator for direct writes. Administrators are trusted.
