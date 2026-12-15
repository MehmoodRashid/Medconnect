# MedConnect (FYP-I) - Medical Assistance & Doctor Support System

A pre-assessment and decision-support prototype. It does not diagnose and does not replace a doctor.

**Stack:** React + Vite (frontend), Node.js + Express (backend), MySQL 8 (database), REST API.

## Status

| Item | Status |
|---|---|
| Database schema (15 tables; 17 after migration 002) | Applied on the developer's MySQL 8 |
| Backend: register/login/logout/me, patient profile GET/PUT, role middleware | Working (Stage 1) |
| Frontend: landing, register, login, dashboard, profile | Working (Stage 1) |
| **Stage 2 Step 1:** migration 001, symptom rules, sample medicine/vendor/price data, extra demo accounts | Delivered, see [docs/stage2-step1.md](docs/stage2-step1.md) |
| **Stage 2 Step 2:** symptom questionnaire, rule-based specialty recommendations, eligible doctors | Delivered, see [docs/stage2-step2.md](docs/stage2-step2.md) |
| **Stage 2 Step 3:** doctor registration + dashboard, appointments (accept/cancel/complete/reschedule), availability, notifications, patient booking | Delivered, see [docs/stage2-step3.md](docs/stage2-step3.md) |
| **Auth UI update:** Show/Hide password on login + sign-up, live password requirements and strength meter, Pakistan-first country-code mobile input (patient and doctor sign-up) | Delivered, see "Sign-up rules" below |
| **FYP update (revamp):** email OTP for every role (sign-up + login), access + refresh tokens, migration 002, searchable country picker (libphonenumber-js), name rules, doctor directory + profiles, medicine price comparison, patient support, support agent queue, admin module (users, doctor verification, appointments, support, medicine catalogue) | Delivered, see [docs/fyp-update.md](docs/fyp-update.md) |
| Video consultation links, medicine ordering/payment | Not started (out of scope for this update) |
| AI diagnostic-test suggestion, dietary recommendation | Deferred to a later phase (Python model, per proposal) |

> **Upgrading from Stage 2 Step 3?** Back up, then run `migrations/002_auth_otp.sql` and set up email: [docs/fyp-update.md](docs/fyp-update.md).
>
> **Upgrading an existing Stage 1 database?** Follow [docs/stage2-step1.md](docs/stage2-step1.md) (backup → migration → seed → verify).
> For a **fresh install**, run `schema.sql`, `seed.sql`, `migrations/001_stage2.sql`, `seed_stage2.sql` in that order in section 3 below, then `migrations/002_auth_otp.sql`, then `npm run seed-demo`.

## 1. Check your Windows environment

Open **PowerShell** and run each command:

```powershell
node -v          # need v18 or newer (v20/v22 recommended)
npm -v
git --version    # optional but recommended
mysql --version  # if "not recognized", MySQL is not installed or not on PATH
Get-Service -Name "MySQL*"   # shows the MySQL service and whether it is Running
```

- If `node` is missing, install the LTS version from https://nodejs.org and reopen PowerShell.
- If `mysql --version` fails but MySQL is installed, it is probably just not on PATH. Try
  `& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" --version` (the folder name matches your version).
- If `Get-Service` shows `Stopped`, start it: `Start-Service MySQL80` (use the exact name shown), in an Administrator PowerShell.

## 2. Install MySQL (only if you do not have it)

1. Download **MySQL Installer for Windows** from https://dev.mysql.com/downloads/installer/ (the larger offline installer is the easiest).
2. Choose **Custom** and select **MySQL Server 8.x** and **MySQL Shell** or the command-line client. MySQL Workbench is optional but helpful for viewing tables.
3. Keep the defaults (port 3306, "Development Computer", Windows service enabled, start at boot).
4. Set a **root password** and remember it. Do not reuse an important password.
5. Reopen PowerShell and run `mysql --version`. If it is still not recognized, add
   `C:\Program Files\MySQL\MySQL Server 8.0\bin` to your PATH (Windows search -> "Edit the system environment variables" -> Environment Variables -> Path).

## 3. Create the database and a dedicated app user

PowerShell does not support the `<` redirect, so use the MySQL prompt and `SOURCE`. Replace the path with where you put the project (use forward slashes):

```powershell
mysql -u root -p
```
```sql
SOURCE C:/Projects/medconnect/database/schema.sql;
SOURCE C:/Projects/medconnect/database/seed.sql;
SOURCE C:/Projects/medconnect/database/migrations/001_stage2.sql;
SOURCE C:/Projects/medconnect/database/seed_stage2.sql;
SOURCE C:/Projects/medconnect/database/migrations/002_auth_otp.sql;

CREATE USER 'medconnect_app'@'localhost' IDENTIFIED BY 'choose_a_strong_password';
GRANT SELECT, INSERT, UPDATE, DELETE ON medconnect.* TO 'medconnect_app'@'localhost';
FLUSH PRIVILEGES;

USE medconnect;
SHOW TABLES;      -- expect 15 tables
SELECT name FROM specialties;   -- expect 12 rows
EXIT;
```

The app uses `medconnect_app`, not `root`, so a bug cannot drop tables.

## 4. Configure and run the backend

```powershell
cd C:\Projects\medconnect\backend
copy .env.example .env
notepad .env       # fill DB_PASSWORD, and the SMTP_* email settings (docs/fyp-update.md)
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # paste the output as JWT_SECRET in .env

npm install
npm test                 # unit tests (validators, SQL files, recommendations, doctor rules), no database needed
npm run check-db         # should print the MySQL version and "Tables found: 17"
npm run mail:test -- you@gmail.com   # sends one test email; login codes need working email
npm run seed-demo        # demo patient, 12 demo doctors + 1 unverified, support agent, admin, slots
npm run dev              # API on http://localhost:5000
```

Check it: open http://localhost:5000/api/health - you should see `{"status":"ok","database":"connected"}`.

Demo accounts (synthetic, password `Demo@12345`): see the table in [docs/stage2-step1.md](docs/stage2-step1.md).
Logging in now also needs the code emailed to the account, and `@medconnect.test` addresses cannot receive mail -
run `npm run demo-emails -- you@gmail.com` once to point the demo accounts at your own inbox (see docs/fyp-update.md).

## 5. Run the frontend

In a second PowerShell window:

```powershell
cd C:\Projects\medconnect\frontend
npm install
npm run dev        # http://localhost:5173
```

## 6. Stage 1 test checklist

1. Register a new patient at /register -> you land on the dashboard.
2. Refresh the page -> still logged in.
3. Log out, then log in again.
4. Register again with the same email -> "already registered" message.
5. Submit the form with empty fields / weak password / mismatched passwords -> clear error messages.
6. Edit profile at /profile, save, refresh -> changes persist.
7. Log in as a demo doctor, then open http://localhost:5173/dashboard -> redirected away (doctors cannot use the patient dashboard).
8. In MySQL: `SELECT email, password_hash FROM users;` -> hashes start with `$2a$` and no plain passwords.
9. While logged out, open http://localhost:5000/api/patients/me -> `401`.

## Structure

```
medconnect/
  database/   schema.sql  seed.sql  seed_stage2.sql  verify_stage2.sql  migrations/001_stage2.sql  migrations/002_auth_otp.sql
  backend/    src/{config,middleware,routes,services,utils}  scripts/  *.test.js
  frontend/   src/{api,context,components,pages,styles}
  docs/       stage2-step1.md  stage2-step2.md  stage2-step3.md  fyp-update.md
```

## Security notes

bcrypt password hashing, parameterized SQL, email one-time codes before any session is issued (hashed, 5 minutes, single use, 5 attempts), a 15-minute access JWT plus a rotating refresh token in httpOnly cookies, role check on each protected route, login rate limiting, helmet headers, secrets only in `.env`, generic error messages, and the user's id always taken from the token (never from the URL).


## Sign-up rules (password and mobile number)

- **Password for new accounts:** at least 10 characters with an uppercase letter, a lowercase letter, a number and a
  special character (max 72). It is checked live in the form and again by the backend (`backend/src/utils/validators.js`).
  Login is unchanged, so existing accounts keep their current passwords. Passwords are still stored only as bcrypt hashes.
- **Mobile number:** the country code is chosen from a searchable list of all countries with flags (Pakistan +92 first
  and default) and the number is typed as digits only. A retyped country code or leading 0 is removed automatically.
  Numbers are checked with `libphonenumber-js` (mobile numbers only) in both the frontend and backend and stored in
  E.164 format, e.g. `+923041542526`, in the existing `phone` column. Required for patients and for doctor sign-up.
- **Name:** letters (any language), spaces, and digits mixed with letters; digits-only names and other symbols are rejected.
