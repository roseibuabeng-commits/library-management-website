# Security, roles and audit

This is a single-computer, offline system. Its security model is:
**local accounts + hashed passwords + role checks + explicit approval for administrator rights + audit trail + physical control of the computer**.

No book records or account data are sent over a network by the application. No cloud account, API key or external authentication service is used. The service worker requests only static same-origin files; the optional Google Fonts request is the only third-party request and can be removed if the school wants a strictly same-origin deployment.

---

## 1. Accounts and passwords

* Accounts live in the browser's IndexedDB (`accounts` store) on this computer.
* Each password is hashed with **PBKDF2-SHA-256**, a random 16-byte salt and 120,000 iterations (WebCrypto). The plain password is never stored.
* Sign-in compares hashes; a wrong password and an unknown email produce different messages only for usability, not for security auditing.
* The first administrator is created once at `/admin/setup.html` with a password chosen by the school.
* Administrator-created staff accounts receive a temporary password that the staff member changes under **My Profile**.
* An administrator can reset any staff password from **Staff Management**. A new password replaces the old hash immediately.
* There is **no "forgot password" email** because the system is offline. The sign-in page explains that an administrator must reset the password.

### What is not protected against

A person with full access to the computer and the browser's developer tools can read IndexedDB (though not recover passwords from the hashes) and could modify local records. Offline systems cannot defend against a local administrator of the machine. Use a Windows account with a password, lock the screen, and keep backups in a controlled location.

## 2. Roles

| Role | Code | Rights |
| --- | --- | --- |
| Administrator | `super_admin` | Every permission: books, copies, shelves, categories, staff, administrator requests, settings, activity log |
| Library Staff | `library_staff` | Dashboard, catalogue, shelves, categories, own profile. Extra work permissions only if granted |

Library Staff defaults:

* View dashboard
* View books
* View shelves / exact locations
* View categories
* Edit own profile and password

An administrator may grant individual extra permissions such as **Add books**, **Edit books**, **Manage copies**, **Manage shelves** or **Reclassify books**. Administrative permissions (`staff.manage`, `admin.appoint`, `settings.manage`) are never available to Library Staff accounts.

Permission checks happen in the UI (navigation and buttons) and again in the service layer before writes.

## 3. Administrator rights are never self-granted

The only path to `super_admin` is:

1. A staff member submits **Request Admin Access** with a reason, **or** an administrator proposes a staff member.
2. The request is stored as `pending` in the `adminAppointments` collection.
3. A **different** administrator approves it.
4. Approval updates the staff record to `super_admin` and writes an audit record.

Guards in `assets/js/services/admin.js`:

* A pending request never changes the role.
* The reviewer cannot be the applicant (`staffUid === actor.uid`).
* The reviewer cannot be the person who nominated the applicant.
* Only an account with `admin.appoint` may review.
* Rejected requests leave the account as Library Staff.
* The last active administrator cannot be demoted or suspended.

## 4. Staff-account safeguards

* New accounts are always created as `library_staff`.
* Email addresses must be unique across staff records and sign-in accounts.
* Staff ID collisions are refused.
* Suspended or deactivated accounts cannot sign in; active sessions are re-checked on page load.
* Removing an account deletes its local sign-in record but leaves the actor's name in the activity log.
* The last administrator cannot be removed, suspended or demoted.

## 5. Audit trail

`activityLogs` records:

* Sign-in, sign-out
* Book create / update / archive / restore / delete
* Copies added and copy status changes
* Shelf create / update / archive
* Staff account create / update / activate / deactivate / suspend / restore / delete
* Password resets and permission changes
* Administrator access requests, approvals, rejections, appointments and demotions
* Library information updates and first-administrator setup

Each entry stores the actor UID, actor name, role, action, entity, details, result and timestamp. The activity log is visible to administrators with `logs.view`, filterable, and exportable to CSV. Logging failures never block the operation being logged.

## 6. Backup security

The backup JSON contains **all library records and the sign-in account hashes**. It does not contain plain passwords, but it is still sensitive: anyone with the file can restore it into a browser and attempt to use the accounts.

* Store backups on a controlled USB drive or school folder.
* Do not email backups or put them in public cloud folders.
* Restoring replaces the entire local database, including accounts. Sign in again afterwards.
* Keep at least two generations of backup (for example, this week and last week).

## 7. Service worker and installed app

* `sw.js` caches the **static application shell** only: HTML documents, CSS, JavaScript modules, icons and the manifest. It never caches IndexedDB records, account rows, password hashes or backup files.
* Pages are still protected by the client-side route guard and the permission checks in `assets/js/portal/page.js` and the service layer. Caching a page does not grant access: an unauthenticated browser is redirected to the appropriate sign-in page, and a wrong role gets the permission message.
* Service workers require a secure context. Use HTTPS in production or `localhost` for development; do not use `file://`.
* After changing application files, bump `VERSION` in `sw.js` and test the update path. The status panel shows **Reload to update** instead of silently serving mixed old and new files.
* Clearing site data can remove both the offline cache and the records. The JSON backup remains the recovery path.
* There is no cloud sync, so there are no pending uploads and no server to verify privileged actions. Administrator approvals and permission changes are local operations protected by the existing role and four-eyes checks. Do **not** add an online approval endpoint without server-side authentication and authorisation; the local code cannot provide that guarantee.
* Installation on a shared computer does not separate users. Use separate operating-system accounts where records must be isolated.

## 8. Deployment hygiene

* Do not add analytics, tracking scripts, CDN libraries or online fonts if the library must work without internet. The UI font is requested from Google Fonts with the system's sans-serif fallback; the app works if that request fails.
* Keep the repository free of `.env` files, credentials, Firebase service-account keys and personal data.
* Serve over HTTPS, or HTTP on `localhost`; do not use `file://`.
* If deploying to a static host, set `sw.js` and `manifest.webmanifest` to the correct content types and keep the site at the origin root so the service-worker scope covers every page.
* Restrict Windows login access to library staff; use a screen lock.

## 9. Security checklist before going live

- [ ] The first administrator was created by the school, not from sample credentials.
- [ ] The administrator password is at least 8 characters with letters and numbers and is stored in the school safe.
- [ ] Library staff accounts were created individually; no shared logins.
- [ ] Administrator requests require approval by a different administrator.
- [ ] Staff permissions were reviewed in Staff Management.
- [ ] The first backup was exported and restored once as a test.
- [ ] The backup location is controlled and not public.
- [ ] Windows account and screen lock are enabled on the library computer.
- [ ] The installed app was tested offline on a real phone/tablet, and the status panel showed **Offline / Cached for offline use**.
- [ ] A new backup was exported from the installed app and restored successfully.
