# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

MedConnect is a final-year-project prototype: a medical pre-assessment and doctor-booking system. It does not diagnose. Stack: React 18 + Vite (`frontend/`), Node + Express with CommonJS (`backend/`), MySQL 8 (`database/`). No TypeScript, no ORM, no lint setup. Development happens on Windows/PowerShell.

## Commands

Backend (`cd backend`):
- `npm run dev`: API on http://localhost:5000 (`node --watch`). Health check: `/api/health`.
- `npm test`: Node's built-in runner (`node --test`) over `backend/*.test.js`. Needs no database or email.
- Single test file: `node --test doctor.test.js`. Single test by name: `node --test --test-name-pattern="verified and demo" doctor.test.js`.
- `npm run check-db`: checks the DB connection and counts tables (expects 17).
- `npm run seed-demo`: demo accounts (password `Demo@12345`), doctors and slots.
- `npm run smoke:api | smoke:doctor | smoke:roles`: end-to-end API checks against a running backend. Login needs emailed OTP codes, so first run `npm run demo-emails -- you@gmail.com` or set `DEMO_EMAIL_BASE` (see `scripts/lib/smoke.js`).
- `npm run mail:test -- you@example.com`: sends one test email over SMTP.

Frontend (`cd frontend`): `npm run dev` (http://localhost:5173), `npm run build`. The frontend has no tests.

Database: there is no migration runner. A fresh install applies these in order with `SOURCE` in the mysql prompt: `schema.sql`, `seed.sql`, `migrations/001_stage2.sql`, `seed_stage2.sql`, `migrations/002_auth_otp.sql`. Schema changes go in a new numbered file under `database/migrations/`. Append new ENUM values at the end of the list so existing rows keep their values. `database.test.js` statically checks the SQL files.

Config: `backend/.env` (copy it from `.env.example`). It holds the DB credentials, `JWT_SECRET`, token lifetimes and SMTP settings.

## Architecture

**Request path.** The Vite dev server proxies `/api` to Express on port 5000, so the browser sees one origin and the auth cookies need no CORS. `backend/src/app.js` mounts one router per area under `/api/*`. Note the split between `/api/doctor` (the logged-in doctor's own data) and `/api/doctors` (patient-facing doctor info).

**Route conventions.**
- Wrap every handler in `route()` from `src/utils/route.js`.
- Services throw `HttpError(status, message, errors)`, defined in `services/doctorService.js`. `route()` turns it into a `{ message, errors }` response. Any other error goes to `middleware/errorHandler.js` and becomes a generic 500.
- `badRequest(res, errors)` returns field-level validation errors.
- Services take the DB as their first argument (`fn(pool, ...)`) and use only parameterized `?` SQL through the shared `mysql2` pool in `config/db.js`. The pool uses `dateStrings: true`, so DATE values come back as `'YYYY-MM-DD'` strings.
- Compare times with SQL `NOW()` (for example `TIMESTAMP(slot_date, start_time)`). Do not use the JS clock.

**Auth.**
- Every role logs in with a password and then an emailed 6-digit OTP (`otpService`, `mailService`). Sign-up works the same way.
- After the OTP step, the server issues a 15-minute access JWT and a rotating refresh token (`sessionService`). Both are httpOnly cookies.
- `middleware/auth.js`: `authenticate` checks the token, then re-reads the user from the DB on every request, so deactivating a user or changing a role takes effect at once. `requireRole(...)` gates each router.
- Roles: `patient`, `doctor`, `support_agent`, `admin`.
- The user id always comes from `req.user`, never from the URL.

**Frontend auth.** `src/api/client.js` `api()` is the only fetch wrapper. On a 401 it refreshes the session once (one shared refresh at a time), retries the request, and then calls the unauthorized handler that `context/AuthContext` registers. `homePath(role)` gives each role's landing route. `ProtectedRoute` gates pages by role, but the server is what enforces authorization.

**Pure-logic modules.** The unit tests cover these:
- `services/recommendationEngine.js`: rule-based specialty recommendation from questionnaire answers. Pure functions. Safety/emergency checks are kept separate from the rule weights.
- `services/appointmentRules.js`: appointment status transitions, plus `doctorPermissions(verificationStatus)`. Statuses: `unverified`, `demo`, `verified`, `rejected`.
- `questionnaire/definition.js`: the questionnaire definition.
- Validators: `utils/validators.js`, `doctorValidators.js`, `phoneRules.js`.

The tests read the real rule and specialty data from the SQL seed files through `testing/seedRules.js`.

**Shared rules between frontend and backend.** The password policy, the name rule and the phone rules (libphonenumber-js, stored as E.164) exist in both `frontend/src/utils/` and `backend/src/utils/`. `auth-ui.test.js` imports the frontend copies and checks they match the backend. If you change one side, change the other too.

## Docs

`docs/stage2-step*.md` and `docs/fyp-update.md` describe each delivered stage, its upgrade steps and the demo accounts. The README has the full Windows/MySQL setup.
