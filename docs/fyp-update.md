# MedConnect FYP update: email OTP, all four roles, medicines and support

This update modifies the existing project in place. It keeps the architecture (React + Vite, Express, MySQL 8, mysql2,
JWT cookies, bcrypt), all existing pages and endpoints, and all existing data. Database changes are additive only
(migration 002).

## 1. What changed

| Area | Change |
|---|---|
| Login and sign-up (all roles) | Password first, then a 6-digit code emailed to the account's registered address. No session cookie is issued until the code is correct. |
| Codes | 5-minute expiry, single use, 5 wrong attempts max, 60-second resend cooldown, max 5 emails per code request, stored only as an HMAC-SHA256 hash, never returned by the API or written to logs, rate-limited. |
| Sessions | 15-minute access token (`medconnect_token`) and a 7-day refresh token (`medconnect_refresh`, stored hashed, rotated on every use; re-using an old one ends all of that user's sessions). Logout revokes it. Deactivating a user ends their sessions immediately. |
| Sender | `bscs2380227@szabist.pk` (`MAIL_FROM`). It is the sender only; codes go to each user's own email. |
| Sign-up forms | Name rule (letters, spaces, digits with letters; not digits-only), email normalised, searchable country list with flags (Pakistan +92 default), `libphonenumber-js` validation, E.164 storage, red/yellow/green strength with a green outline when strong, independent show/hide toggles, mismatch error. Doctors must now give a mobile number at sign-up. DOB and gender kept. |
| Patient | Doctor directory (`/doctors`) and doctor profiles with booking (`/doctors/:id`), medicines and price comparison (`/medicines`), support requests (`/support`), profile phone with the country picker. Dashboard quick links. |
| Doctor | Unchanged features; login now uses the emailed code. Gets a notification when support escalates a request or an admin verifies/rejects them. |
| Support agent | Queue (`/agent`) with views, request thread: assign to me, reply, resolve/close, escalate to a verified doctor. Sees patient name and email only, never medical records, assessments or appointment notes. |
| Admin | Overview (`/admin`), users (search, activate/deactivate, create support agents; no public admin sign-up), doctor verification, appointments (no medical details), support requests with assignment, medicine catalogue (medicines, vendors, prices). |

## 2. Why new files were needed

Existing files were extended wherever possible (auth routes, middleware, validators, phone rules, layout, routes, profile
pages, sign-up pages, smoke scripts, seed/check scripts, CSS). New files exist only where nothing equivalent existed:

| New file | Reason |
|---|---|
| `database/migrations/002_auth_otp.sql` | Email-verified flag, OTP table, refresh-token table (earlier migrations must not be rewritten). |
| `backend/src/services/mailService.js`, `otpService.js`, `sessionService.js` | Email sending, code rules and token handling did not exist; kept out of the route file so they can be unit tested. |
| `backend/src/routes/admin.js`, `support.js`, `medicines.js`, `backend/src/services/supportService.js` | No admin, support or medicine API existed (the tables did). |
| `backend/scripts/lib/smoke.js` | The three smoke scripts all need the two-step login; one shared helper instead of three copies. |
| `backend/scripts/send-test-email.js`, `use-real-demo-emails.js` | Check SMTP settings; let demo accounts receive codes. |
| `frontend/src/components/OtpVerification.jsx` | Shared code step for login, patient and doctor sign-up. |
| `frontend/src/pages/DoctorDirectory.jsx`, `DoctorPublicProfile.jsx`, `Medicines.jsx`, `MedicineDetail.jsx` | New patient pages. Booking reuses the existing `BookAppointment` component. |
| `frontend/src/pages/support/*` | One request list (patient), one queue (agent + admin), one thread page (all three roles), not separate copies per role. |
| `frontend/src/pages/admin/*` | New admin pages. |
| `frontend/src/utils/nameRules.js`, `money.js`, `support.js` | Shared rules and labels. |

## 3. Upgrade an existing installation (Windows / PowerShell)

1. **Keep your current copy.** Unzip this update into a new folder, e.g. `C:\Projects\medconnect-fyp`. Copy your
   existing `backend\.env` into the new `backend` folder.
2. **Back up the database** (keep the file somewhere safe):
   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe" -u root -p --routines medconnect > C:\Backups\medconnect-before-002.sql
   ```
3. **Run migration 002 as root** (safe to run again; adds 1 column and 2 tables; existing accounts are marked
   email-verified so everyone can still log in):
   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p
   ```
   ```sql
   SOURCE C:/Projects/medconnect-fyp/database/migrations/002_auth_otp.sql;
   ```
   The last line should show `tables_expect_17 = 17`.
4. **Install packages** (adds `nodemailer` and `libphonenumber-js`):
   ```powershell
   cd C:\Projects\medconnect-fyp\backend;  npm install
   cd ..\frontend;  npm install
   ```
5. **Email settings** in `backend\.env` (see `.env.example`). Never commit `.env` or paste the password anywhere else.
   ```
   MAIL_PROVIDER=smtp
   MAIL_FROM=bscs2380227@szabist.pk
   SMTP_HOST=smtp.office365.com      # if szabist.pk is on Microsoft 365 - confirm with SZABIST IT
   SMTP_PORT=587
   SMTP_USERNAME=bscs2380227@szabist.pk
   SMTP_PASSWORD=...                 # mailbox or app password
   SMTP_AUTH=true
   SMTP_STARTTLS=true
   ```
   Then send yourself a test email:
   ```powershell
   cd C:\Projects\medconnect-fyp\backend
   npm run mail:test -- you@gmail.com
   ```
   If it fails, the script prints the reason. Common causes for a university Microsoft 365 mailbox: SMTP AUTH is
   disabled for the mailbox (only the university's admin can enable it), MFA needs an app password, or the university
   blocks external SMTP. Microsoft is also retiring password-based SMTP AUTH for Exchange Online by default at the end
   of December 2026. If SZABIST cannot allow SMTP for this mailbox, ask IT for an approved relay or sending service;
   the sender address can stay the same if they authorise it.
6. **Check and start:**
   ```powershell
   npm run check-db     # Tables found: 17, migration 002 applied
   npm test             # unit tests, no database needed
   npm run dev
   ```
   In another window: `cd ..\frontend; npm run dev`, then open http://localhost:5173.

## 4. Demo accounts and smoke tests

Demo accounts use `@medconnect.test`, which cannot receive email, so they cannot finish logging in until you point
them at an inbox you own (Gmail and Outlook deliver `you+anything@` to `you@`):

```powershell
npm run demo-emails -- you@gmail.com      # demo.patient@medconnect.test -> you+demo.patient@gmail.com, etc.
npm run demo-emails -- --revert           # change them back
```

Only `demo.*` and `api.smoke.*` accounts are changed, and only their email address.

The smoke scripts ask you to type each code from your inbox:

```powershell
$env:DEMO_EMAIL_BASE="you@gmail.com"
npm run smoke:api
npm run smoke:doctor
npm run smoke:roles      # OTP rules, refresh tokens, sign-up rules, directory, medicines, support, admin
```

`smoke:roles` creates one test support agent (`api.smoke.agent`) and has the admin verify and then reject the test
doctor (`api.smoke.doctor`). Both are labelled as samples.

## 5. Tests in this delivery, and how they were run

All of the following were run **in my build environment, not on your computer**, and **not against MySQL or a real
mail server**. npm downloads were blocked there, so:

- the backend ran unchanged on top of a **SQLite stand-in** for mysql2 (built from the real `schema.sql`, `seed.sql`,
  the rules and catalogue sections of `seed_stage2.sql`, and equivalents of migrations 001 and 002);
- **`nodemailer` was replaced by a stand-in** that wrote each email to a folder instead of sending it;
- **`libphonenumber-js` was replaced by a stand-in** covering about 16 countries (PK, IN, AF, GB, US, AE, ...),
  so the country list and number rules were not tested against the real library's metadata;
- Express, React Router and the Vite build were also stand-ins; the frontend was bundled with esbuild.

| Test | Result (stand-ins as above) |
|---|---|
| `npm test` (unit tests) | 69 passed |
| `smoke:api` / `smoke:doctor` / `smoke:roles` on a fresh database, then all three again | 37 / 84 / 82, then 36 / 84 / 80 checks; all passed |
| Extra checks needing a moved clock or failing mail server (expired code, resend after 60 s, 5-email limit, 7-day refresh expiry, mail failure -> 503, codes absent from logs, hashed storage, sender and STARTTLS settings) | 33 passed |
| Production start with `MAIL_PROVIDER=console` or without SMTP settings | refused to start (as intended) |
| Browser test (Playwright) of sign-up with code, country picker, password colours, profile phone, directory, booking, medicines, support, agent queue, admin pages, doctor login, phone width | 48 passed, no console errors |

**Not tested anywhere yet:** real email delivery from `bscs2380227@szabist.pk`, migration 002 on real MySQL, the real
`libphonenumber-js` and `nodemailer` packages, and `vite build`. Please run section 3 and the smoke scripts on your
machine; email delivery should only be considered working after `npm run mail:test` succeeds and a code arrives.

## 6. Limitations

- No "forgot password" (it never existed; it can be added on top of the same OTP service).
- Video consultation links are still "not configured"; medicine ordering/payment is not part of this update.
- AI diagnostic-test suggestions and dietary recommendations remain deferred.
- Prices are sample data and are entered by an admin; there is no live pharmacy feed.
- If email stops working, nobody can log in (by design: codes are never shown on screen). Keep a working SMTP setup
  before a demo.
