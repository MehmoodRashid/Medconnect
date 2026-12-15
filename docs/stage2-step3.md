# Stage 2 – Step 3: Doctor dashboard, appointments, availability and notifications

**No database changes. No migration needed. No new npm packages.** Everything uses the existing 15 tables
(`doctor_profiles`, `doctor_availability`, `appointments`, `notifications`, `questionnaire_*`, `users`,
`specialties`, `patient_profiles`) including the migration-001 columns (`license_number`,
`rescheduled_from_id`, `cancelled_by`, `cancellation_reason`, `notifications.link`, `users.display_name`).

## 1. What was found and what was built

**Already in place before this step:**
- Doctor login worked, but sent doctors to `/`.
- The schema had appointment statuses, the double-booking guard (`active_slot_id` + UNIQUE index), the
  reschedule/cancel columns and a notifications table.

**Missing before this step:** any doctor page or API, a way to create appointments, doctor registration, notifications.

To make the doctor dashboard real rather than a mock-up, this step adds:

- **Doctor self-registration** (`/register/doctor`). Accounts always start as `unverified`, as agreed earlier.
- **Doctor dashboard** (`/doctor/dashboard`):
  - welcome by name and a verification notice
  - counts: total, pending, upcoming, awaiting completion, completed, cancelled, free slots
  - tables of pending requests and upcoming appointments
  - profile summary, quick actions, and recent notifications with "mark as read"
- **Appointments** (`/doctor/appointments`): tabs for Requests, Upcoming, Awaiting completion, Completed,
  Cancelled/rescheduled, and All.
- **Appointment detail** (`/doctor/appointments/:id`):
  - date and time, type, the patient's note, and history links (moved from / moved to)
  - the patient information the doctor is allowed to see, and the attached assessment with its rule explanations
  - actions: **Accept**, **Decline/Cancel** (reason required), **Mark completed**, **Reschedule** (pick one of your own
    free slots)
  - video link: "Not configured yet". No fake links are generated.
- **Availability** (`/doctor/availability`):
  - add a single slot, or split a time range into 15/20/30/45/60-minute slots
  - list by day with Free/Requested/Booked/Past labels
  - edit or remove free slots; slots with appointment history keep their time
- **Doctor profile** (`/doctor/profile`): name, phone, specialty, qualifications, licence, experience, bio.
  Verification status is read-only.
- **Notifications** (`/notifications`, for patients and doctors), plus an unread count in the navigation.
- **Patient booking (minimum needed to create real appointments):**
  - **Request appointment** on each doctor card of the symptom-checker results, with the emergency notice
  - **My appointments** page (`/appointments`) with cancel
  - notification list on the patient dashboard
- **Login:** each role goes to its own dashboard. A session that expires or becomes invalid now sends the user to
  the login page with a message (before, pages just showed an error).

### Verification rules (enforced on the server in `services/appointmentRules.js`)

| Status | Shown to patients | Publish slots | Accept / reschedule | Cancel / complete | Change specialty & licence |
|---|---|---|---|---|---|
| `verified` | yes | yes | yes | yes | no (admin only) |
| `demo` | yes, labelled **DEMO ACCOUNT** | yes | yes | yes | no |
| `unverified` | **no** | yes (hidden until verified) | **no** (403) | yes | yes |
| `rejected` | **no** | **no** (403) | **no** (403) | yes | yes |

- A doctor can never change `verification_status`. Sending any verification field (`verificationStatus`,
  `verifiedAt`, `verifiedBy`, `role`, `isActive`) returns `403`.
- Specialty and licence lock once verified, because an administrator checked those values.
- **Verifying a doctor needs an administrator. The admin module is not built yet**, so for now an admin changes the status in MySQL:
  ```sql
  UPDATE medconnect.doctor_profiles SET verification_status = 'verified', verified_at = NOW(),
         verified_by = (SELECT id FROM medconnect.users WHERE email = 'demo.admin@medconnect.test')
   WHERE user_id = (SELECT id FROM medconnect.users WHERE email = 'the.doctor@example.com');
  ```

### Appointment workflow (existing statuses, no schema change)

```
Requested --accept--> Scheduled --complete (after start time)--> Completed
Requested / Scheduled --cancel (doctor: reason required; patient: optional)--> Cancelled
Requested / Scheduled --reschedule--> old row "Rescheduled" + NEW row "Scheduled" (rescheduled_from_id -> old)
```
- **History is kept:** a reschedule never edits the old appointment's time. The old row stays with status
  `Rescheduled` and links to the new one.
- **Double booking:** MySQL's existing UNIQUE index on `active_slot_id` refuses a second active appointment in the
  same slot, even if two requests arrive at the same moment (answered with `409`).
- **Locking:** status changes lock the appointment row (`FOR UPDATE`), and the UPDATE repeats the expected status,
  so two clicks can't both succeed.
- **Overlap checks:**
  - a doctor's slots may not overlap (checked inside a transaction that locks the doctor row)
  - a patient may not hold two active appointments at overlapping times
- "Past" and "future" always use the **MySQL clock** (`TIMESTAMP(slot_date, start_time)` vs `NOW()`).

### Patient data access (explicit authorization rule)

A doctor sees a patient's details **only through one of their own appointments** with status Requested,
Scheduled or Completed. Even then they see only:
- name, age, gender, known conditions and allergies
- the **one assessment the patient chose to attach** when requesting the appointment ("Share this symptom
  assessment with the doctor", ticked by default)

The doctor never sees:
- email, phone, address or emergency contact
- the patient's other assessments
- anything for cancelled or rescheduled rows

Another doctor's appointment returns `404`, as if it didn't exist. The assessment is labelled
"Patient-reported answers and a rule-based specialty suggestion. This is not a diagnosis."

## 2. Files

**Backend — new**

| File | Purpose |
|---|---|
| `src/routes/doctor.js` | `/api/doctor/*` (doctor role only) |
| `src/routes/appointments.js` | `/api/appointments/*` (patient role only) |
| `src/routes/doctors.js` | `/api/doctors/:id/slots` (patient role; verified/demo doctors only) |
| `src/routes/notifications.js` | `/api/notifications/*` (any logged-in user, own rows only) |
| `src/routes/specialties.js` | `GET /api/specialties` (public list) |
| `src/services/appointmentRules.js` | verification permissions + status transition rules (pure functions) |
| `src/services/appointmentService.js` | booking, patient list/cancel, doctor list/detail/actions |
| `src/services/doctorService.js` | profile, dashboard, availability |
| `src/services/notificationService.js` | create/list/mark read |
| `src/utils/doctorValidators.js` | validation for registration, profile, availability, booking, reasons |
| `src/utils/route.js` | small async-route wrapper (consistent `{ message, errors }` responses) |
| `doctor.test.js` | 14 unit tests |
| `scripts/api-smoke-doctor.js` | 82 end-to-end API checks (`npm run smoke:doctor`) |

**Backend — modified**

| File | Change |
|---|---|
| `src/app.js` | 5 route mounts added |
| `src/routes/auth.js` | **added** `POST /register/doctor` (rate-limited 10/hour per IP); staff accounts get their `display_name` in the session. Patient registration, login and logout unchanged |
| `src/services/questionnaireService.js` | **added** `getAssessmentForDoctor`; the answer summary now includes safety follow-up answers |
| `src/utils/validators.js` | exports `PHONE_RE` (one word) |
| `package.json` | script `smoke:doctor` (no dependency changes) |

**Frontend — new**

| File | Purpose |
|---|---|
| `src/pages/doctor/DoctorDashboard.jsx` | dashboard |
| `src/pages/doctor/DoctorAppointments.jsx` | appointment tabs |
| `src/pages/doctor/DoctorAppointmentDetail.jsx` | detail + actions |
| `src/pages/doctor/DoctorAvailability.jsx` | slots |
| `src/pages/doctor/DoctorProfile.jsx` | profile |
| `src/pages/RegisterDoctor.jsx` | doctor sign-up |
| `src/pages/PatientAppointments.jsx` | patient's appointments |
| `src/pages/Notifications.jsx` | all notifications |
| `src/components/BookAppointment.jsx` | request-appointment panel |
| `src/components/NotificationList.jsx` | notification list |
| `src/components/StatusBadge.jsx` | status labels |
| `src/components/VerificationNotice.jsx` | verification banner |
| `src/utils/format.js` | date/time display |

**Frontend — modified**

| File | Change |
|---|---|
| `src/App.jsx` | new routes |
| `src/components/Layout.jsx` | doctor nav, patient Appointments/Notifications, unread count |
| `src/context/AuthContext.jsx` | `registerDoctor`, `homePath`, session-expiry handling |
| `src/api/client.js` | 401 hook |
| `src/pages/Login.jsx` | role redirect + session message + doctor sign-up link |
| `src/pages/Landing.jsx` | role redirect + doctor sign-up link |
| `src/pages/Dashboard.jsx` | notifications card |
| `src/pages/AssessmentResult.jsx`, `src/components/DoctorCard.jsx` | Request appointment |
| `src/styles/global.css` | styles appended |

**Docs:** `docs/stage2-step3.md` (this file), `README.md`.

**Not touched:** `schema.sql`, all seed and migration files, `middleware/auth.js`, `patients.js`, `questionnaire.js`
routes, `Register.jsx`, `Profile.jsx`, `SymptomChecker.jsx`, `.env`.

## 3. API endpoints (all new)

Responses follow the existing format: data on success, `{ message, errors? }` on failure.
`401` = not logged in or session invalid, `403` = wrong role or not allowed, `404` = not found *or not yours*,
`409` = conflict (slot taken, wrong status, overlap).

| Method & path | Who | Body / query | Success |
|---|---|---|---|
| `GET /api/specialties` | public | – | `{ specialties }` |
| `POST /api/auth/register/doctor` | public | `email, password, fullName, specialtyId, qualifications, licenseNumber, experienceYears?, phone?, bio?` | `201 { user }` (status unverified) |
| `GET /api/doctor/dashboard` | doctor | – | `{ dashboard: { profile, counts, upcoming, pendingRequests, notifications, unreadNotifications } }` |
| `GET /api/doctor/profile` | doctor | – | `{ profile }` (includes `permissions`) |
| `PUT /api/doctor/profile` | doctor | `fullName, phone, specialtyId, qualifications, licenseNumber, experienceYears, bio` | `{ profile }` |
| `GET /api/doctor/appointments` | doctor | `?view=requests\|upcoming\|awaiting\|completed\|cancelled\|all` | `{ appointments }` |
| `GET /api/doctor/appointments/:id` | doctor | – | `{ appointment, patient, assessment, access }` |
| `POST /api/doctor/appointments/:id/accept` | doctor | – | same shape as detail |
| `POST /api/doctor/appointments/:id/cancel` | doctor | `{ reason }` (5-255 chars, required) | same |
| `POST /api/doctor/appointments/:id/complete` | doctor | – | same |
| `POST /api/doctor/appointments/:id/reschedule` | doctor | `{ availabilityId }` | detail of the **new** appointment |
| `GET /api/doctor/availability` | doctor | `?from=YYYY-MM-DD&days=1-180` | `{ from, to, slots }` |
| `POST /api/doctor/availability` | doctor | `{ date, startTime, endTime, slotMinutes? }` | `201 { created, ids, visibleToPatients }` |
| `PUT /api/doctor/availability/:id` | doctor | `{ date, startTime, endTime }` | `{ id }` |
| `DELETE /api/doctor/availability/:id` | doctor | – | `{ id }` |
| `GET /api/doctors/:id/slots` | patient | – | `{ doctor, slots }` (free future slots) |
| `GET /api/appointments` | patient | – | `{ appointments }` |
| `POST /api/appointments` | patient | `{ availabilityId, submissionId?, reason? }` | `201 { appointment }` |
| `POST /api/appointments/:id/cancel` | patient | `{ reason? }` | `{ appointment }` |
| `GET /api/notifications` | any user | `?limit=1-100` | `{ notifications, unreadCount }` |
| `POST /api/notifications/:id/read` | any user | – | `{ id, isRead }` |
| `POST /api/notifications/read-all` | any user | – | `{ updated }` |

Example: `POST /api/doctor/availability` with `{ "date": "2026-11-20", "startTime": "09:00", "endTime": "10:00", "slotMinutes": 30 }`
→ `201 { "created": 2, "ids": [41, 42], "visibleToPatients": true }`.
An overlapping request → `409 { "message": "This overlaps your existing slot 09:00-09:30 on 2026-11-20.", "errors": { "startTime": "Overlaps an existing slot." } }`.

Example: `GET /api/doctor/appointments/13` →
```json
{ "appointment": { "id": 13, "status": "Requested", "slotDate": "2026-10-24", "startTime": "10:00:00", "endTime": "10:30:00",
                   "patientName": "Demo Patient (sample)", "reason": "...", "hasAssessment": true, "isPast": false,
                   "meeting": { "configured": false, "message": "Video consultation link: not configured yet." }, "...": "..." },
  "patient": { "fullName": "Demo Patient (sample)", "age": 28, "gender": "prefer_not_to_say", "knownConditions": null, "allergies": null },
  "assessment": { "mainComplaint": "...", "answers": { "...": "..." }, "recommendations": [ { "specialty": { "name": "Cardiology" }, "reasons": [ ... ] } ],
                  "note": "Patient-reported answers and a rule-based specialty suggestion. This is not a diagnosis." },
  "access": { "allowed": true, "reason": null } }
```

## 4. Install, test and run (Windows PowerShell)

1. Stop the backend and frontend (`Ctrl + C`).
2. Extract the ZIP to `C:\Temp\medconnect-step3`.
3. Copy it over your project. Nothing is deleted, and `.env` and `node_modules` are kept. Use your own project path:

```powershell
robocopy C:\Temp\medconnect-step3\medconnect "$HOME\Downloads\medconnect-stage2-step2\medconnect" /E
```

**Backend** (window 1, **backend folder**):
```powershell
cd "$HOME\Downloads\medconnect-stage2-step2\medconnect\backend"
npm install          # no new packages; just confirms node_modules is complete
npm test             # expect: tests 57, pass 57, fail 0
npm run check-db     # expect "Stage 2 migration 001: APPLIED"
npm run seed-demo    # safe to rerun; makes sure demo doctors have slots for the next 5 days
npm run dev          # API on http://localhost:5000
```

**Automated API checks** (window 2, **backend folder**, while the backend runs):
```powershell
cd "$HOME\Downloads\medconnect-stage2-step2\medconnect\backend"
npm run smoke:api      # Step 2 checks  - expect "All checks passed"
npm run smoke:doctor   # Step 3 checks  - expect "All checks passed"
```

`smoke:doctor` creates the following, and deletes only the extra slot it creates for itself:
- time slots for Dr. Demo Cardio 60-175 days ahead (06:00-07:00)
- test appointments and notifications
- one test doctor account, `api.smoke.doctor@medconnect.test` (first run only)

It restores the cardiologist's bio at the end.

The login limit is 20 attempts per 15 minutes per computer. One run of both scripts stays well under it, but
running them several times in a row can return `429`; then wait 15 minutes.

**Frontend** (window 3, **frontend folder**):
```powershell
cd "$HOME\Downloads\medconnect-stage2-step2\medconnect\frontend"
npm run dev            # http://localhost:5173
```

## 5. Manual test checklist

Demo password for every demo account: `Demo@12345`.

**As the patient** (`demo.patient@medconnect.test`):
1. Run the Symptom checker: Yes → Chest → Racing heartbeat → 1 to 7 days, Moderate, "No" → Submit.
2. On **Dr. Demo Cardio** click **Request appointment**. Check the emergency notice, pick a time, add a note,
   leave "Share this symptom assessment" ticked → **Send request** → "Request sent".
3. **Appointments** in the top bar → the appointment shows as *Requested* with "Video consultation link: not configured yet".
4. Open http://localhost:5173/doctor/dashboard → you are sent to the home page (patients can't open doctor pages).
5. Log out.

**As the doctor** (`demo.doctor.cardio@medconnect.test`):
6. Log in → you land on **/doctor/dashboard**. Check:
   - "Welcome, Dr. Demo Cardio" and the yellow **Demo account** notice
   - counts, with Pending requests ≥ 1
   - the request in the table, and a "New appointment request from Demo Patient…" notification
7. Click **Open** on the request. Check:
   - patient name, age, gender, conditions and allergies, but **no** phone or email
   - the assessment with "This is not a diagnosis", the follow-up answer and the Cardiology explanations
   - Video link "Not configured yet"
8. **Accept request** → status *Scheduled*. Click Accept again: the button is gone.
9. **Reschedule** → pick a time → **Move appointment**. You're taken to a new appointment number with a
   "Moved from Appointment #…" link, and the old one shows *Rescheduled*.
10. **Cancel appointment** → click the red button with an empty reason → "Please give a reason…". Type a reason →
    *Cancelled*, the reason is shown, and the patient details are hidden.
11. **Appointments** → try every tab. *Cancelled / rescheduled* shows both rows.
12. **Availability**:
    - add a date about 2 weeks ahead, 13:00 to 14:00, "Split into 30-minute slots" → "2 time slots added"
    - add 13:15-13:45 on the same date → overlap message
    - **Edit** one free slot to another time → "Time slot updated"; **Remove** it → "Time slot removed"
    - booked slots have no Edit/Remove; free slots used before show "time locked (has history)"
13. **My profile**: Specialty and Licence are greyed out (demo/verified). Change "About you", save, refresh → kept.
14. **Notifications** → **Mark all as read** → the red counter disappears.
15. Open http://localhost:5173/dashboard → you are sent to the home page (doctors can't open patient pages).
16. **Session expiry:** in DevTools (F12) → Application → Cookies, delete `medconnect_token`, then click
    **Appointments** → you're sent to Log in with "Please log in to continue."

**Back as the patient:**
17. The dashboard and the top-bar counter show the doctor's confirmed / moved / cancelled notifications.
    **Appointments** shows the reason "(cancelled by the doctor)".
18. **Cancel** an upcoming request of your own → "The doctor has been notified".

**New doctor:**
19. Log out → **Register as a doctor** (link on the login page).
    - Submit empty → errors.
    - Fill in the form (any specialty, licence e.g. `TEST-001`) → you land on the dashboard with
      **Awaiting verification**.
    - Add a slot → "…visible to patients after your account is verified".
    - In **My profile**, Specialty and Licence are editable.
20. **Verify in MySQL** (see the SQL in section 1), reload → the notice is gone and patients can now book this doctor.

**Check MySQL** (MySQL command line):
```sql
USE medconnect;
SELECT id, patient_id, doctor_id, availability_id, status, rescheduled_from_id, cancellation_reason
  FROM appointments ORDER BY id DESC LIMIT 10;
SELECT user_id, type, message, is_read FROM notifications ORDER BY id DESC LIMIT 10;
SELECT id, doctor_id, slot_date, start_time, end_time FROM doctor_availability ORDER BY id DESC LIMIT 10;
```

## 6. Test results (run in my workspace)

MySQL, Express and Vite can't be installed in my workspace (package downloads are blocked), so I built a test
harness. It runs **your real backend code** (`server.js`, `app.js`, all routes, services, the auth middleware and
`seed-demo.js`):
- on a small Express-compatible HTTP layer
- on SQLite (built into Node 22), with tables generated from **your real `schema.sql`** plus the migration-001 columns
  and the real seed data

The double-booking UNIQUE index and the generated `active_slot_id` column behave the same in SQLite.

| Suite | Result |
|---|---|
| `npm test` (Stage 1 + Step 2 + 14 new: verification permissions, every status transition, validation incl. injection-style input) | **57 / 57 pass** |
| `npm run smoke:doctor`, real backend on the harness, run 3 times (rerunnable) | **82 / 82 pass** |
| `npm run smoke:api` (Step 2) on the same backend, rerun after all changes | **33 / 33 pass** |
| Extra harness checks (clock moved forward): complete after the time, "awaiting completion", patient can't cancel a past appointment, no slots in the past, unverified doctor can prepare slots but can't accept (403) and isn't bookable (404), rejected doctor can't publish (403) but can fix their licence, sending `verifiedAt` refused, deactivated doctor gets 401 at once, malformed JSON 400 | **20 / 20 pass** |
| Browser (headless Chromium), real React app + real backend: patient booking, doctor dashboard, detail, accept/reschedule/cancel, tabs, availability add/overlap/edit/remove, profile locks, notifications, role redirects both ways, invalid session → login, doctor registration → unverified dashboard, mobile 375 px without sideways scroll, no console errors (run 4 times in a row) | **54 / 54 pass** |
| Step 2 patient browser tests rerun with the new code (regression) | **42 / 42 pass** |

**Problems the tests found and I fixed:**
- After a reschedule, the page briefly showed "Loading…" and reloaded data it already had. Fixed.
- The main concern was shown twice on the detail page. Fixed.
- Free slots locked by earlier appointment history gave no explanation. They now say "time locked (has history)".

**Not verified yet (needs your machine):**
- the SQL on **real MySQL 8**. I wrote it for MySQL; the harness only translates `NOW()`, `CURDATE()`, `TIMESTAMP()`
  and `FOR UPDATE`, and SQLite locks the whole database instead of rows.
- real Express, `jsonwebtoken`, `bcryptjs` and `react-router-dom` (the harness uses compatible stand-ins)
- the Vite dev server

Running `npm test`, `npm run smoke:api`, `npm run smoke:doctor` and the checklist above covers all of these.
There is no frontend test runner in the project, so no frontend unit tests exist.

## 7. Limitations and external integration

- **Video consultations:** not integrated. No meeting links are created or stored, and every screen says
  "not configured yet". The planned Jitsi integration will fill `appointments.meeting_link`.
- **Administrator verification:** there's no admin screen yet. Verify with the SQL above until the admin module exists.
- **Email reminders:** not implemented (optional in the proposal). In-app notifications only.
- **Patient-side reschedule:** not built. Patients can cancel and book again; doctors can reschedule.
- **Unanswered requests:** a request whose time passes without an answer stays "Requested". The doctor can still
  decline it, and the list marks it "Time has passed". There's no automatic expiry.
- **Demo doctors** can accept appointments so the workflow can be tested. They're always labelled DEMO, and patients
  see that label before booking.
- **Times:** everything uses the MySQL server's local time; there's no per-user time zone.
- **AI test suggestion and dietary features:** deferred, as agreed.
