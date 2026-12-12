# Installation and running guide

**System:** TSS Library — offline library book-record system
**School:** Tema Secondary School, Community 11, Tema, Greater Accra Region, Ghana
**Official library email:** tsslibrarymanagement@gmail.com
**Platform:** any modern browser (Chrome, Edge or Firefox). No server, database service, online account or subscription is required.

---

## 1. What you need

* A Windows 11 computer with a current Chrome, Edge or Firefox browser.
* Node.js 18 or later **only** for the optional development server and the test suite. The application itself is static files.
* A USB drive or school network folder for backup files.
* A printer (optional) for copy labels.

## 2. Get the files

Copy the project folder to the computer, for example:

```
C:\TSS-Library\
```

The folder must contain `index.html`, the `staff\`, `admin\`, `assets\` and `docs\` folders.

## 3. Open the app (simplest, no Node.js)

Because the app uses ES modules, open it through a local web server rather than by double-clicking the HTML file.

### Option A — VS Code Live Server (recommended for school computers)

1. Install **Visual Studio Code**.
2. Open the `C:\TSS-Library` folder (`File → Open Folder`).
3. Install the **Live Server** extension.
4. Right-click `index.html` → **Open with Live Server**.
5. The browser opens at an address such as `http://127.0.0.1:5500/`.

### Option B — Node.js development server

```powershell
cd C:\TSS-Library
npm install
npm start
```

Open <http://localhost:4173>.

### Option C — any static host

Copy the folder to IIS, Apache, nginx or a shared school drive served over HTTP. **No server-side code is needed.** Do not open the files with `file://` — modules and IndexedDB behave inconsistently there.

## 4. First-administrator setup (required once)

1. Open `/admin/setup.html` (or the "Create the first administrator" link on the landing page).
2. Enter:
   * the administrator's full name,
   * the email address used to sign in,
   * an optional telephone number,
   * a password of at least 8 characters containing a letter and a number,
   * the same password again,
   * tick the statement that you are the authorised person setting up the system.
3. Select **Create administrator account**.
4. Sign in at `/admin/login.html`.

Rules enforced by the code:

* Setup is available only while **no active administrator exists**.
* A second "first administrator" cannot be created.
* Administrator rights are never granted by registration or by editing the page.
* No password is stored in the repository, the HTML or the seed data.

**Write down the administrator email and password and keep them in the school's safe.** There is no email reset: if the only administrator forgets the password, another administrator must reset it, or a backup containing a working account must be restored.

## 5. Enter the library information manually

Sign in as administrator → **Library Settings**.

Enter the school's own details. The official contact email is already supplied; every other field starts blank:

* School name
* Library name
* Librarian's name
* Contact email (the school's official library address is tsslibrarymanagement@gmail.com)
* Telephone
* Location / address
* Number of shelves (a manual figure; the page also shows how many shelf records exist)
* Academic year
* Library motto
* Opening hours
* Other library information

Select **Save library information**. These details are stored locally and shown on the settings page.

## 6. Create shelves

**Shelf Management → New shelf**:

* Name (for example `Mathematics`)
* Code: 2–5 letters (for example `MAT`) — used in book codes and barcodes
* Location (for example `Bay C, Shelf 5`)
* Description and capacity

Or use **Create the standard shelves** to add Atlas, Fiction, Dictionaries, Newspapers, Science, Mathematics, English and Literature, Reference Materials and General Reading.

## 7. Record books

**Book Management → Add New Book**:

* Title, author, ISBN, category, subject, publisher, year, description.
* Shelf and **exact shelf location** (for example `Bay C, Shelf 5, Row 2`).
* Number of physical copies and their condition.

Saving creates one record per physical copy with its own barcode, for example `TSS-MAT-0001-01`. Print labels from the book details panel if needed. The dashboard and collection counters update immediately.

## 8. Create staff accounts

**Staff Management → Create staff account**:

* Full name, email (the sign-in name), staff ID, optional phone.
* A temporary password — generated automatically or typed by the administrator.
* The role is always **Library Staff**.
* Give the password to the staff member in person; they change it under **My Profile**.

Administrator rights are separate: use **Administrator Requests → Propose a staff member**, or let the staff member use **Request Admin Access** in their portal. A *different* administrator must approve the request.

## 9. Backups (do this weekly)

**Library Settings → Export backup (.json)** downloads a file such as `tss-library-backup-2026-12-10.json`.

* Copy it to a USB drive or a school network folder that is itself backed up.
* **Restore from backup** replaces every current record and account after confirmation. Sign in again afterwards.
* **Delete all local records** is a full reset for a new school year or a new computer; export first.

Browsers can clear local data when history/cookies are deleted, when the browser profile is reset, or when the computer is reinstalled. The backup file is the only recovery path.

## 10. Hosting on a small school network

If the library computer can run a static server, other computers on the same network can use the app at `http://<library-pc-ip>:4173`. Each browser keeps its **own IndexedDB copy**, so this is not a shared database — the main records stay on the library computer. For a single shared record set, use one computer and export backups.

### IIS quick notes

1. Copy the folder to `C:\inetpub\wwwroot\tss-library`.
2. Add a site or application pointing at that folder.
3. Ensure `.js` is served as `text/javascript` (default in IIS 10).
4. Open `http://localhost/tss-library/`.

## 11. Running the tests (optional)

```powershell
npm install
npm test
```

You should see **64 passing checks**. See [CHECKLIST.md](CHECKLIST.md) for what is and is not covered.

## 12. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Blank page | Opened with `file://`. Use Live Server, `npm start` or IIS. |
| "First administrator" setup closed | An administrator already exists. Use `/admin/login.html`, or restore a backup. |
| Cannot sign in | Check the email spelling, Caps Lock and whether the account was suspended. An administrator can reset the password. |
| Records disappeared | Browser data was cleared or another browser/profile is being used. Restore the latest backup. |
| Backup will not restore | The file must be a JSON backup exported by this app (`"application": "TSS Library Inventory"`). |
| "The local database is not ready yet" | The page was opened before IndexedDB finished opening; reload. |
| Labels do not print | Use the print dialog's "background graphics" option and A4/label paper. |
