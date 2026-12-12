# Security, roles and audit

This is a single-computer, offline system. Its security model is:
**local accounts + hashed passwords + role checks + explicit approval for administrator rights + audit trail + physical control of the computer**.

No data is sent over a network by the application. No cloud account, API key or external authentication service is used.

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

## 7. Deployment hygiene

* Do not add analytics, tracking scripts, CDN libraries or online fonts if the library must work without internet. The UI font is requested from Google Fonts with the system's sans-serif fallback; the app works if that request fails.
* Do not add a service worker that caches stale account pages after a restore.
* Keep the repository free of `.env` files, credentials and personal data.
* Serve over HTTP(S) from a local server; do not use `file://`.
* Restrict Windows login access to library staff; use a screen lock.

## 8. Security checklist before going live

- [ ] The first administrator was created by the school, not from sample credentials.
- [ ] The administrator password is at least 8 characters with letters and numbers and is stored in the school safe.
- [ ] Library staff accounts were created individually; no shared logins.
- [ ] Administrator requests require approval by a different administrator.
- [ ] Staff permissions were reviewed in Staff Management.
- [ ] The first backup was exported and restored once as a test.
- [ ] The backup location is controlled and not public.
- [ ] Windows account and screen lock are enabled on the library computer.
