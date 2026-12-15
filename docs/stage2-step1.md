# Stage 2 – Step 1: Database migration and seed data

This step changes **only the database and the helper scripts**. No API route or React page
was changed, so your running app behaves exactly as before.

| File | Status | Purpose |
|---|---|---|
| `database/migrations/001_stage2.sql` | new | Adds 11 columns and 4 foreign keys and extends one ENUM. Safe to run again. |
| `database/seed_stage2.sql` | new | 81 symptom→specialty rules, 4 fictional vendors, 14 sample medicines, 35 sample prices. Safe to run again. |
| `database/verify_stage2.sql` | new | Read-only checks (SELECT only). |
| `backend/scripts/seed-demo.js` | changed | Adds demo doctors for all 12 specialties, 1 unverified doctor, 1 support agent and 1 admin. Stage 1 behaviour kept. |
| `backend/scripts/check-db.js` | changed | Also reports migration status and data counts (counts only, no personal data). |
| `backend/database.test.js` | new | 12 offline tests of the SQL files (no database needed). |
| `docs/stage2-step1.md` | new | This guide. |
| `README.md` | changed | Status table updated; links here. |

`database/schema.sql` and `database/seed.sql` are **unchanged**. For a brand-new install,
the order is: `schema.sql` → `seed.sql` → `migrations/001_stage2.sql` → `seed_stage2.sql` → `npm run seed-demo`.

### What the migration changes

| Table | Change | Why |
|---|---|---|
| `users` | `display_name` | Names for support agents and admins, who have no profile table |
| `doctor_profiles` | `verification_status` gains `verified`, `rejected`; new `license_number`, `verified_at`, `verified_by` | Doctor self-registration plus admin verification (decision 1) |
| `appointments` | `rescheduled_from_id`, `cancelled_by`, `cancellation_reason` | Reschedule/cancel history (FR-V5, FR-V6, FR-S4) |
| `notifications` | `link` | A notification can open the related page |
| `medicines` | `pack_quantity` | Unit price when pack sizes differ (proposal 7.4) |
| `support_requests` | `appointment_id` | A request can be about a specific appointment |
| `support_messages` | `is_system_note` | Records agent actions in the thread (FR-S4) |

No tables are added, dropped or emptied, and no existing row is updated. The database still has **15 tables**.
Existing doctors keep their current status (`demo` or `unverified`). New ENUM values are added at the end,
which leaves stored values unchanged.

---

All commands below assume your project is in `C:\Projects\medconnect`. **Replace that path with yours.**
In SQL `SOURCE` commands, use **forward slashes** (`C:/Projects/...`).

## 0. Copy the new files into your project

1. Stop the backend and frontend if they are running (press `Ctrl + C` in their windows).
2. Extract the ZIP to a temporary folder, for example `C:\Temp\medconnect-step1`.
3. Copy it over your project in **PowerShell**. `/E` copies subfolders and overwrites changed files. It does **not** delete
   anything, so your `.env` and `node_modules` stay as they are (the ZIP contains neither):

```powershell
robocopy C:\Temp\medconnect-step1\medconnect C:\Projects\medconnect /E
```

Robocopy exit codes 0–3 mean success. You should now have `C:\Projects\medconnect\database\migrations\001_stage2.sql`.

## 1. Back up your existing database

Run these in **PowerShell** (any folder):

```powershell
New-Item -ItemType Directory -Force C:\medconnect-backups
mysqldump -u root -p --single-transaction --routines --triggers --databases medconnect --result-file="C:\medconnect-backups\medconnect_before_stage2.sql"
```

- Use `--result-file` rather than `>`. In Windows PowerShell 5, `>` writes UTF-16, which MySQL can't restore.
- If `mysqldump` is "not recognized", use the full path:
  `& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe" -u root -p ...` (same options).

Check the backup:

```powershell
Get-Item C:\medconnect-backups\medconnect_before_stage2.sql | Select-Object Name, Length
(Select-String -Path C:\medconnect-backups\medconnect_before_stage2.sql -Pattern "CREATE TABLE").Count   # expect 15
```

This file contains patient data and password hashes. Keep it private and never put it in Git or the project folder.

**Write down your current numbers** so you can compare them afterwards. Run in **PowerShell**:

```powershell
mysql -u root -p
```

Then at the `mysql>` prompt:

```sql
SELECT role, COUNT(*) FROM medconnect.users GROUP BY role;
SELECT COUNT(*) FROM medconnect.patient_profiles;
SELECT COUNT(*) FROM medconnect.doctor_profiles;
```

Stay at the `mysql>` prompt for the next step.

## 2. Apply the migration (MySQL command line, as root)

```sql
SOURCE C:/Projects/medconnect/database/migrations/001_stage2.sql;
```

Expected output: a series of `ADDED ...` lines and then four summary results:
- `tables_in_medconnect` = **15**
- `new_columns_present_expect_11` = **11**
- `new_foreign_keys_present_expect_4` = **4**
- `doctor_verification_values` = `enum('unverified','demo','verified','rejected')`

If you run it a second time, every line says `SKIPPED ... (already exists)` and the summary is identical. That shows it's safe to rerun.

If you get an error, **stop and send me the full output**. Each step is a separate statement, so anything
that succeeded before the error stays applied, and running the file again skips those parts.

## 3. Run the SQL seed (same MySQL prompt)

```sql
SOURCE C:/Projects/medconnect/database/seed_stage2.sql;
```

The final line should show `rules_expect_81 = 81`, `vendors_expect_4 = 4`, `medicines_expect_14 = 14`, `prices_expect_35 = 35`.
(These numbers assume those four tables were empty before. If you had added rows yourself, your counts will be higher.)

**Check that it can be rerun:** run the same `SOURCE` line again. All four numbers must stay the same.

## 4. Verify the changes and your existing data (same MySQL prompt)

```sql
SOURCE C:/Projects/medconnect/database/verify_stage2.sql;
EXIT;
```

Check:
1. `tables_expect_15` = 15
2. 11 rows of new columns
3. The `verification_status` type includes `verified` and `rejected`
4. 4 foreign-key rows
5. **Users per role, `patient_profiles` and doctor counts match the numbers you wrote down in step 1.**
   `patients_without_profile_expect_0` = 0 and `non_bcrypt_hashes_expect_0` = 0
6. specialties 12, rules 81, vendors 4, medicines 14, prices 35
7. Every one of the 12 specialties has at least 1 rule
8. Paracetamol comparison preview: 4 rows, including one with `NULL` price (unavailable) and one `out_of_stock`
9. Demo accounts (section 9 is empty until you run step 5's `seed-demo`)

## 5. Backend: tests, check, demo accounts, start (PowerShell, **backend folder**)

```powershell
cd C:\Projects\medconnect\backend
npm install          # no new packages in this step; this only confirms node_modules is complete
npm test             # expect: tests 18, pass 18, fail 0
npm run check-db     # expect "Stage 2 migration 001: APPLIED (11/11 ...)"
npm run seed-demo    # creates only the demo accounts that don't exist yet
npm run check-db     # doctors by status should now include demo=12, unverified=1
npm run dev          # API on http://localhost:5000
```

`seed-demo` on your existing database should print something like
`Created: Dr. Demo Pulmo, Dr. Demo Ortho, ..., Dr. Pending Verification (sample), Demo Support Agent (sample), Demo Admin (sample)`.
Your 4 original demo doctors and the demo patient already exist, so they're skipped. Run `npm run seed-demo` a
second time: it should print `All demo accounts already existed - nothing created.`

Open http://localhost:5000/api/health in a browser → `{"status":"ok","database":"connected"}`.

## 6. Frontend and regression check (PowerShell, **frontend folder**, second window)

```powershell
cd C:\Projects\medconnect\frontend
npm run dev          # http://localhost:5173
```

Confirm nothing from Stage 1 broke:
1. Log in with **your existing patient account** (one created before this step) → dashboard shows your profile.
2. Edit your profile, save, refresh → the change persists.
3. Register a brand-new patient → lands on the dashboard.
4. Log in as `demo.patient@medconnect.test` / `Demo@12345` → works.

The new demo accounts (support agent, admin, new doctors) can log in through the API, but they have **no pages yet**.
After login they land on the home page. That's expected; their screens come in later steps.

## 7. If something goes wrong: restore the backup

Only do this if you need to undo everything. It returns the database to the exact state at the time of the backup
(it replaces the tables, so anything created after the backup is lost).

```powershell
mysql -u root -p
```
```sql
SOURCE C:/medconnect-backups/medconnect_before_stage2.sql;
EXIT;
```

## 8. What to send me

Please paste:
1. The summary lines from step 2 (or any error message in full)
2. The final line of step 3, from both runs
3. Sections 1, 5 and 6 of `verify_stage2.sql`
4. The output of `npm test` (last ~10 lines) and the second `npm run check-db`
5. Pass/fail for the 4 checks in step 6

## Demo accounts (synthetic, password `Demo@12345`)

| Role | Email | Notes |
|---|---|---|
| Patient | demo.patient@medconnect.test | from Stage 1 |
| Doctor (demo) | demo.doctor.general / cardio / neuro / gastro / pulmo / ortho / derma / ent / psych / gyne / uro / endo `@medconnect.test` | 1 per specialty, with slots for the next 5 days |
| Doctor (unverified) | demo.doctor.pending@medconnect.test | No slots. Used to test that unverified doctors aren't shown as verified |
| Support agent | demo.support@medconnect.test | |
| Admin | demo.admin@medconnect.test | |

These accounts use a shared, published password. Delete or deactivate them (`is_active = 0`) before any public deployment.

## Notes and limitations

- The symptom→specialty rules are a prototype reference I wrote for this project. They map symptoms to the
  *type* of specialist commonly consulted and aren't diagnoses. Review them with your supervisor against a
  medical reference (proposal risk #1). Emergency red flags will be handled separately in code in Step 2.
- All vendors, brands, manufacturers and prices are **fictional sample data** (`data_source = 'sample_data'`,
  `example.com` websites). Prescription flags are conservative sample values. No dosage information is stored.
- The price-freshness threshold for "possibly outdated" will be a backend setting (`PRICE_STALE_DAYS`, default 30)
  added with the medicine module. Two sample prices are 120 days old so this can be tested.
- These SQL files were checked with the offline tests in `backend/database.test.js` and reviewed by hand. They
  have **not yet been run on a real MySQL server**; your run in steps 2–4 is the first real test.
