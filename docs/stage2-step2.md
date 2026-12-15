# Stage 2 – Step 2: Symptom questionnaire and specialty recommendations

Patients answer a short multi-step questionnaire. The backend matches the answers against the
81 rules already in `symptom_specialty_rules`, explains each suggestion, and lists eligible doctors
for the suggested specialties.

**No database changes. No migration is needed.** This step uses the existing tables
`questionnaire_submissions`, `questionnaire_responses`, `symptom_specialty_rules`, `specialties`,
`doctor_profiles`, `doctor_availability` and `appointments` (read-only), exactly as created in
`schema.sql` and migration 001. No new npm packages were added.

## 1. What was implemented

**Backend**
- `GET /api/questionnaire` serves the questions and options. The frontend draws the screens from this,
  so questions are defined in one place (`backend/src/questionnaire/definition.js`).
- Validation (`utils/questionnaireValidator.js`): only known option keys are accepted. Pain answers must be
  consistent, duration and severity are required, and follow-up safety questions are required *only*
  when triggered (e.g. chest pain). Text length limits are enforced.
- Rule engine (`services/recommendationEngine.js`): adds up the weights of matching **database rules**
  per specialty, keeps every matched rule's explanation, and returns the top specialty plus close
  alternatives (max 3).
  - Strength of match is described in words (`clear`, `mixed`, `low`, `none`). Internal scores are
    never sent to the browser, and no percentages are shown.
  - **Unmatched input is never turned into a made-up specialty.** If nothing matches (or the match is
    weak), a General Physician "starting point" is shown separately and labelled as a fallback, as in
    proposal risk #4.
  - Free text the patient types is stored for the doctor but not used for matching.
- Safety screening, separate from the rule weights:
  - Emergency guidance for stroke signs, and for "yes" to a red-flag question (severe chest pain,
    severe breathing difficulty, sudden severe headache, fever with stiff neck or rash, heavy bleeding,
    pregnancy warning signs).
  - Urgent guidance for "not sure" answers, severe symptoms, seizures, or blood in stool, urine or cough.
  - Crisis support text for self-harm thoughts.
  - Emergency results set `questionnaire_submissions.emergency_flagged = 1`.
- Saving: each submission and its answers are saved in **one transaction** (both or neither). The full
  explanation is stored in `recommendation_details` (JSON), so a past assessment always shows what was
  said at the time.
- Doctors: only active doctors with `verification_status` **`verified`** or **`demo`** are returned.
  - `unverified` and `rejected` doctors are excluded in SQL and filtered again in code.
  - Demo doctors carry `isDemo: true` and a "DEMO ACCOUNT" label.
  - Only public fields are returned: no email, phone or licence number.
  - Each doctor shows their next free slot (a slot without an active appointment).
- Privacy: every query filters by the logged-in patient's id taken from the token, so a patient asking
  for someone else's assessment gets `404` (no hint that it exists). Doctors, agents and admins get `403`.
- Room for the later AI work: the engine is a self-contained module with a version tag (`rules-v1`).
  The FYP-II Python model can be added as a separate service that reads the same stored submissions,
  without changing this one.

**Frontend**
- Dashboard: "Not sure which doctor to see?" card with **Start symptom checker**, plus a **Your recent
  assessments** list (emergency ones flagged).
- Navigation: **Symptom checker** link for patients.
- `/symptom-checker`: a 4-step questionnaire (Pain → Symptoms → Details → Review) with Back, Next and Submit.
  - Each step is checked before you can continue.
  - Follow-up questions appear only when relevant.
  - Stroke signs or self-harm thoughts show an immediate warning.
  - It handles loading and load errors (with Try again) and submit errors. Server-side errors jump back
    to the step that needs fixing.
- `/symptom-checker/results/:id` shows, in order:
  - the safety notice (if any) and the disclaimer
  - each suggested specialty with "Why this was suggested", plus eligible doctor cards with Verified or
    DEMO ACCOUNT badges
  - the fallback, "no doctors yet" and "could not match" messages, where they apply
  - a "What you told us" summary

  It works after a page refresh, and has **Start a new assessment** and **Back to dashboard** buttons.

## 2. Files

| File | Status |
|---|---|
| `backend/src/questionnaire/definition.js` | new – questions, options, safety questions, guidance text, disclaimer |
| `backend/src/utils/questionnaireValidator.js` | new |
| `backend/src/services/recommendationEngine.js` | new – pure rule engine + safety screening |
| `backend/src/services/questionnaireService.js` | new – database queries (parameterized) |
| `backend/src/routes/questionnaire.js` | new – Express routes, patient-only |
| `backend/src/app.js` | modified – one line mounts `/api/questionnaire` |
| `backend/recommendation.test.js` | new – 25 unit tests |
| `backend/testing/seedRules.js` | new – test helper that reads the real rules from `seed_stage2.sql` |
| `backend/scripts/api-smoke.js` | new – end-to-end API checks against your running backend |
| `backend/package.json` | modified – added script `smoke:api` (no new dependencies) |
| `frontend/src/pages/SymptomChecker.jsx` | new |
| `frontend/src/pages/AssessmentResult.jsx` | new |
| `frontend/src/components/DoctorCard.jsx` | new |
| `frontend/src/components/SafetyNotice.jsx` | new |
| `frontend/src/pages/Dashboard.jsx` | modified – checker card + recent assessments (profile summary unchanged) |
| `frontend/src/App.jsx` | modified – 2 patient-only routes |
| `frontend/src/components/Layout.jsx` | modified – "Symptom checker" nav link |
| `frontend/src/styles/global.css` | modified – styles appended at the end (existing rules untouched) |
| `docs/stage2-step2.md`, `README.md` | new / modified |

Not touched: authentication (`auth.js`, `middleware/auth.js`), `patients.js`, `Login.jsx`, `Register.jsx`,
`Profile.jsx`, all SQL files, `.env`.

## 3. API

All endpoints need a logged-in **patient** (cookie). Otherwise they return `401` (not logged in) or `403` (other roles).

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/api/questionnaire` | `200 { questionnaire }` | 401, 403 |
| POST | `/api/questionnaire/submissions` | `201 { assessment }` | 400 `{ message, errors }`, 401, 403 |
| GET | `/api/questionnaire/submissions` | `200 { assessments: [...] }` (latest 20) | 401, 403 |
| GET | `/api/questionnaire/submissions/:id` | `200 { assessment }` | 404 (not yours / not found), 401, 403 |

**Request** (`POST /api/questionnaire/submissions`):
```json
{
  "hasPain": true,
  "painAreas": ["chest"],
  "symptoms": ["palpitations"],
  "otherSymptoms": "",
  "duration": "1_to_7_days",
  "severity": "moderate",
  "redFlags": { "rf_chest_pain": "no" },
  "history": [],
  "mainConcern": ""
}
```

**Response** `201` (shortened; produced by the actual code):
```json
{
  "assessment": {
    "id": 15,
    "createdAt": "2026-10-23 10:15:00",
    "mainComplaint": "Pain: Chest, Racing, pounding or irregular heartbeat",
    "engineVersion": "rules-v1",
    "confidence": "clear",
    "safety": { "level": null, "crisis": false, "reasons": [], "guidance": null, "crisisGuidance": null },
    "recommendations": [{
      "specialty": { "id": 2, "name": "Cardiology", "description": "Heart and blood vessel conditions" },
      "reasons": [
        { "finding": "Pain: Chest", "explanation": "Chest pain is usually assessed by a cardiologist (heart specialist) to check for heart-related causes." },
        { "finding": "Racing, pounding or irregular heartbeat", "explanation": "A racing or irregular heartbeat is commonly assessed by a cardiologist." }
      ],
      "doctors": [{
        "id": 6, "fullName": "Dr. Demo Cardio", "qualifications": "DEMO ACCOUNT - MBBS, FCPS (sample)",
        "experienceYears": 12, "verificationStatus": "demo",
        "verificationLabel": "DEMO ACCOUNT - sample doctor for testing, not a real person",
        "isDemo": true, "nextAvailable": "2026-10-24 10:00:00", "openSlots": 10
      }]
    }],
    "fallback": null,
    "unmatched": [],
    "otherSymptomsNote": null,
    "answers": { "painAreas": ["Chest"], "symptoms": ["Racing, pounding or irregular heartbeat"], "duration": "1 to 7 days", "...": "..." },
    "disclaimer": "This is a rule-based pre-assessment, not a diagnosis. ..."
  }
}
```

**Validation error** `400`:
```json
{ "message": "Please fix the highlighted answers.",
  "errors": { "redFlags": "Please answer all follow-up questions.", "redFlagKeys": ["rf_chest_pain"] } }
```

**Unmatched input** (e.g. only free text): `confidence: "none"`, `recommendations: []`, and
`fallback: { specialty: General Physician, explanation: "None of your answers matched our reference rules...", doctors: [...] }`.

## 4. Install and run (Windows PowerShell)

1. Stop the backend and frontend (`Ctrl + C`).
2. Extract the ZIP to `C:\Temp\medconnect-step2`. Copy it over your project (no files are deleted, and your
   `.env` and `node_modules` are kept). Replace the second path with your project folder:

```powershell
robocopy C:\Temp\medconnect-step2\medconnect "$HOME\Downloads\medconnect" /E
```

**Backend** (PowerShell window 1, **backend folder**):
```powershell
cd "$HOME\Downloads\medconnect\backend"
npm test             # expect: tests 43, pass 43, fail 0
npm run check-db     # expect "Stage 2 migration 001: APPLIED", rules 81
npm run dev          # API on http://localhost:5000
```

**Automated API check** (PowerShell window 2, **backend folder**, while `npm run dev` is running):
```powershell
cd "$HOME\Downloads\medconnect\backend"
npm run smoke:api    # expect "All checks passed"
```
`smoke:api` saves a few sample assessments for the demo patient. On its first run it also creates one test
patient, `api.smoke.patient2@medconnect.test`, to prove that patients can't see each other's assessments.
It deletes nothing. Login is rate-limited to 20 attempts per 15 minutes, so if you rerun it many times in a row
and see `429`, wait 15 minutes.

**Frontend** (PowerShell window 3, **frontend folder**):
```powershell
cd "$HOME\Downloads\medconnect\frontend"
npm run dev          # http://localhost:5173
```

## 5. Test in the browser

1. Log in as `demo.patient@medconnect.test` / `Demo@12345` (or your own patient account).
2. **Dashboard**: you see **Start symptom checker** and "Your recent assessments".
3. **Validation**: click Start symptom checker → click **Next** without answering → "Please answer yes or no."
4. **Happy path**:
   - Choose **Yes** → **Chest** → Next.
   - Tick **Racing, pounding or irregular heartbeat** → Next.
   - Click Next without answering → three errors appear.
   - Choose **1 to 7 days**, **Moderate**, and **No** for the chest pain question → Next.
   - Press **Back** once and check your answers are kept → Next → **Submit**.
   - Expect **Suggested: Cardiology** with two "Why this was suggested" reasons, and **Dr. Demo Cardio**
     with a **DEMO ACCOUNT** badge.
5. **Refresh** the results page → it reloads the same assessment.
6. **Unmatched**: start again → **No** → leave everything unticked and type "strange feeling in my toe" → Next →
   Less than a day, Mild → Submit. Expect "We could not match your answers…" and a separate
   **Starting point: General Physician**. **Dr. Pending Verification (sample)** must **not** appear.
7. **Emergency**: start again → No → tick **Sudden weakness on one side…** → a red stroke warning appears at once →
   finish and submit → red "This may be an emergency" box at the top of the results.
8. **No doctors (optional)**: every specialty has a demo doctor in your database, so this message only appears if you
   switch one off. In MySQL run
   `UPDATE medconnect.users SET is_active = 0 WHERE email = 'demo.doctor.derma@medconnect.test';`,
   then do an assessment with **Skin rash** only. Expect "No doctors are available for this specialty on MedConnect
   yet". Switch the doctor back on afterwards with the same command using `is_active = 1`.
9. **API error state**: on the questionnaire page, stop the backend (`Ctrl + C`) and reload → "Could not load the
   questionnaire: Cannot reach the server…" with **Try again**. Start the backend again and click **Try again**.
10. **Access**:
    - Log out → open http://localhost:5173/symptom-checker → you're sent to Log in.
    - Log in as `demo.doctor.cardio@medconnect.test` and open the same address → you're sent to the home page.
11. **Stage 1 regression**: edit and save your profile; log out and back in; register a new patient.
12. Open the browser DevTools (F12) → Console: there should be no red errors. Failed-request lines from steps 3
    and 9 are expected.

**Check in MySQL** that data was saved (MySQL command line):
```sql
USE medconnect;
SELECT id, patient_id, main_complaint, emergency_flagged, recommended_specialty_id, created_at
  FROM questionnaire_submissions ORDER BY id DESC LIMIT 5;
SELECT submission_id, question_key, answer_value
  FROM questionnaire_responses ORDER BY id DESC LIMIT 9;
```

## 6. Test results

Run in my workspace:

| Test | Result |
|---|---|
| `npm test` – 18 Step 1 tests + 25 new tests (definition ↔ rules consistency, validation incl. injection-style input, engine on the **real 81 seed rules**, safety screening, service with a fake database: transaction, rollback, ownership filter, parameterized SQL, no private fields) | **43 / 43 pass** |
| Route handlers through the real `authenticate`/`requireRole` middleware with a stand-in Express and fake DB: 401 logged-out, 401 bad token, 403 doctor, 400 empty/unknown/missing follow-up, 201 valid, 201 unmatched + fallback, 200 own, 404 other patient's, 404 bad id, list isolation | **14 / 14 pass** |
| Real React app bundled with esbuild, run in headless Chromium against a mock API that uses the real backend validator/engine/service: dashboard, every validation message, Back/Next/Submit, conditional follow-ups, Cardiology result, refresh, unmatched fallback, unverified doctor hidden, no-doctors message, stroke and crisis warnings, emergency banner, dashboard history, load error + retry, submit 500, server 400 → correct step, not-found id, mobile 375 px without sideways scrolling, profile save, logout redirect, register page, no JavaScript console errors | **42 / 42 pass** |

**Not verified yet (needs your machine):** the SQL queries against real MySQL, the real Express and Vite
setup (the packages can't be installed in my workspace), and the real `react-router-dom` (my browser test used
a small stand-in with the same API). `npm run smoke:api` and the browser steps above cover these.
No frontend test runner is configured in the project, so there are no frontend unit tests to run.

## 7. Known limitations

- The rules and red-flag questions are a prototype reference written for this project and have not been clinically
  validated. Have them reviewed with your supervisor.
- The emergency numbers (Rescue 1122, Edhi 115) and the Umang helpline name were checked online in October 2026.
  Re-check them before submission. They live in one place: `GUIDANCE` in `backend/src/questionnaire/definition.js`.
- "Next free slot" is informational. Booking is Step 4, so doctor cards have no Book button yet.
- Women's health options are shown to everyone (no filtering by gender). Patients simply skip what doesn't apply.
- Free text is saved but not analysed.
