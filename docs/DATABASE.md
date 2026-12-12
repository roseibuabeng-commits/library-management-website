# Local database structure

The application stores everything in one IndexedDB database on the computer running the browser.

* **Database name:** `tss-library-offline`
* **Version:** 1
* **Object stores:** `docs` (all records), `files` (unused by the current feature set), `accounts` (sign-in accounts), `meta` (seed marker)
* **Code:** `assets/js/core/idb.js` (schema), `assets/js/core/backends/local.js` (queries/transactions), `assets/js/core/db.js` (facade used by services)
* **Clearing the database:** Library Settings → Delete all local records, or browser site data.

A record in `docs` is `{ pk: "collection/id", coll, id, data }`. Services read and write through `repo.list`, `repo.get`, `repo.create`, `repo.update`, `repo.remove` and `repo.transaction`.

---

## Collections

### `settings` (`settings/library`)

| Field | Type | Notes |
| --- | --- | --- |
| `schoolName` | string | Blank until entered by the administrator |
| `libraryName` | string | Blank until entered |
| `librarianName` | string | Blank until entered |
| `email` | string | Defaults to tsslibrarymanagement@gmail.com; editable |
| `phone`, `address` | string | Blank until entered |
| `shelfCount` | number \| null | Manually entered display value |
| `academicYear`, `motto` | string | Optional |
| `weeklyOpeningHours`, `libraryNotes` | string | Optional free text |
| `updatedAt`, `updatedBy` | number/string | Audit of the last save |

### `staff`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | `stf_...`; equals the sign-in account UID |
| `fullName`, `email`, `phone` | string | Email is the sign-in name |
| `staffId` | string | Display ID, e.g. `TSS-LIB-001` or `TSS-ADM-001` |
| `role` | string | `super_admin` or `library_staff` |
| `active` | boolean | Inactive accounts cannot sign in |
| `suspended`, `suspendedReason`, `suspendedAt`, `suspendedBy` | mixed | Suspension record |
| `permissionOverrides` | object | Extra permissions for library staff |
| `createdAt`, `updatedAt`, `createdBy` | mixed | |
| `lastLoginAt` | number \| null | Updated on sign-in |

### `accounts` (separate store)

| Field | Type | Notes |
| --- | --- | --- |
| `uid` | string | Same as `staff.id` |
| `email` | string | Lower-case, unique |
| `role` | string | Mirrors the staff role |
| `salt` | base64 | Random per account |
| `hash` | base64 | PBKDF2-SHA-256 |
| `iterations` | number | 120000 |
| `disabled` | boolean | Set when the account is suspended/deactivated |
| `createdAt`, `updatedAt` | number | |

Plain passwords are never stored, logged or included in backups.

### `shelves`

`id`, `name`, `code` (2–5 letters), `location`, `description`, `capacity`, `archived`, `createdAt`, `updatedAt`, `createdBy`.

### `books`

`id`, `bookCode` (e.g. `MAT-0001`), `title`, `author`, `isbn`, `subject`, `category`, `description`, `publisher`, `publicationYear`, `shelfId`, `shelfLocation`, `academicLevel`, `readingPurpose`, `status` (`active`/`archived`), `tags`, cached counters:

* `totalCopies`
* `availableCopies`
* `unavailableCopies`
* `borrowedCopies` / `reservedCopies` (kept at 0; no borrowing workflow exists)
* `onShelfCopies`
* `timesBorrowed` (historical field, not used by this feature set)

Counters are rebuilt from the copy records, which are the single source of truth.

### `bookCopies`

`id` (`<bookId>_cNN`), `bookId`, `bookTitle`, `barcode` (`TSS-<SHELFCODE>-<book number>-<copy number>`), `shelfId`, `status` (`available`, `lost`, `damaged`, `repair`, `withdrawn`), `condition` (`new`/`good`/`fair`), `acquisitionDate`, `notes`, `createdAt`.

### `adminAppointments`

| Field | Notes |
| --- | --- |
| `staffUid`, `staffName`, `staffEmail`, `staffPhone`, `staffRole` | Applicant |
| `requestedByUid`, `requestedByName`, `selfRequested` | Who asked |
| `reason` | Required, at least 8 characters |
| `status` | `pending`, `approved`, `rejected` |
| `reviewedByUid`, `reviewedByName`, `reviewedAt`, `reviewComments` | Decision |
| `createdAt` | Submission time |

Approval is the only operation that changes `staff.role` to `super_admin`.

### `activityLogs`

`id`, `actorUid`, `actorName`, `actorRole`, `action`, `entityType`, `entityId`, `details`, `result`, `requestId`, `createdAt`.

---

## Backup format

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

Restore validates `application` and `collections`, clears the current records and accounts, then writes the backup. Importing a file from another application is refused.
