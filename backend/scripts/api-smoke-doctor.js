// Run: npm run smoke:doctor   (with the backend running: npm run dev in another window)
// End-to-end checks of the doctor module, patient booking and notifications against your
// REAL backend and MySQL. Needs: npm run seed-demo. Node 18+.
//
// What it writes (nothing is deleted except time slots this script created and removes again):
//   * time slots for Dr. Demo Cardio 60-175 days in the future (06:00-07:00), one test slot
//     for Dr. Demo Neuro, and slots for the test doctor below
//   * appointments between the demo patient / test patient and Dr. Demo Cardio, plus notifications
//   * one questionnaire submission for the demo patient
//   * ONE test doctor account (first run only): api.smoke.doctor@medconnect.test  (unverified)
//   * reuses the test patient api.smoke.patient2@medconnect.test from smoke:api (created if missing)
// Dr. Demo Cardio's bio is changed during the test and restored at the end.
// Logging in needs the emailed code: see scripts/lib/smoke.js (DEMO_EMAIL_BASE / npm run demo-emails).
const { BASE, DEMO_PASSWORD: PW, demoEmail, client: makeClient, check, failed, fail, closePrompt } = require('./lib/smoke');

// Same client as the other smoke scripts; .login() returns the HTTP status of the final step.
function client(initialCookie = '') {
  const [k, v] = initialCookie ? initialCookie.split('=') : [];
  const call = makeClient(k ? { [k]: v } : {});
  const fullLogin = call.login;
  call.login = async (email, password = PW) => (await fullLogin(email, password)).status;
  return call;
}

const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

(async () => {
  try {
    const health = await fetch(`${BASE}/health`).then((r) => r.json()).catch(() => null);
    if (!health || health.database !== 'connected') {
      console.error(`Backend not reachable at ${BASE}. Start it first: cd backend; npm run dev`);
      process.exit(1);
    }

    // ------------------------------------------------------------ access control
    const anon = client();
    check('logged out: GET /doctor/dashboard -> 401', (await anon('/doctor/dashboard')).status === 401);
    check('invalid token: GET /doctor/dashboard -> 401', (await client('medconnect_token=not-a-real-token')('/doctor/dashboard')).status === 401);
    check('logged out: GET /notifications -> 401', (await anon('/notifications')).status === 401);

    const patient = client();
    check('demo patient logs in', (await patient.login(demoEmail('demo.patient'))) === 200);
    check('patient: GET /doctor/dashboard -> 403', (await patient('/doctor/dashboard')).status === 403);
    check('patient: GET /doctor/appointments -> 403', (await patient('/doctor/appointments')).status === 403);

    const cardio = client();
    check('demo cardiologist logs in', (await cardio.login(demoEmail('demo.doctor.cardio'))) === 200);
    const me = await cardio('/auth/me');
    check('doctor session has role doctor and a name', me.data.user && me.data.user.role === 'doctor' && me.data.user.fullName === 'Dr. Demo Cardio');
    const dash = await cardio('/doctor/dashboard');
    check('doctor: GET /doctor/dashboard -> 200', dash.status === 200, dash.status);
    const d = dash.data.dashboard || {};
    check('dashboard: own profile, Cardiology, demo status', d.profile && d.profile.specialtyName === 'Cardiology' && d.profile.verificationStatus === 'demo');
    check('dashboard: counts are numbers', d.counts && ['total', 'requested', 'upcoming', 'completed', 'cancelled', 'openSlots'].every((k) => Number.isInteger(d.counts[k])), d.counts);
    check('doctor: patient-only questionnaire API -> 403', (await cardio('/questionnaire')).status === 403);
    const cardioId = d.profile && d.profile.id;

    const neuro = client();
    check('demo neurologist logs in', (await neuro.login(demoEmail('demo.doctor.neuro'))) === 200);

    // ------------------------------------------------------------ registration + verification rules
    const specs = await anon('/specialties');
    check('public: GET /specialties -> 12', specs.status === 200 && specs.data.specialties.length === 12);
    const general = specs.data.specialties.find((s) => s.name === 'General Physician');
    const derma = specs.data.specialties.find((s) => s.name === 'Dermatology');

    const bad = await anon('/auth/register/doctor', { method: 'POST', body: { email: 'x@medconnect.test', password: 'Passw0rd!OK', fullName: 'Test', qualifications: 'MBBS', specialtyId: general.id } });
    check('doctor registration without licence -> 400', bad.status === 400 && bad.data.errors && bad.data.errors.licenseNumber, bad.data);

    const newDoc = client();
    const reg = { email: demoEmail('api.smoke.doctor'), password: 'SmokeDoc@123', fullName: 'API Smoke Test Doctor (sample)', qualifications: 'MBBS (sample)', licenseNumber: 'SMOKE-0001', specialtyId: general.id, phone: '+923000000002' };
    let r = await anon('/auth/register/doctor', { method: 'POST', body: { ...reg, email: 'weak.doctor@medconnect.test', password: 'SmokeDoc123' } });
    check('doctor sign-up: password without special character -> 400', r.status === 400 && r.data.errors && r.data.errors.password, r.status);
    r = await anon('/auth/register/doctor', { method: 'POST', body: { ...reg, email: 'weak.doctor@medconnect.test', phone: '+92300' } });
    check('doctor sign-up: invalid mobile -> 400', r.status === 400 && r.data.errors && r.data.errors.phone, r.status);
    // ('SmokeDoc123' = password used by earlier versions of this script)
    r = await newDoc.registerOrLogin('/auth/register/doctor', reg, ['SmokeDoc123']);
    check('test doctor registered (email verified) / logged in', r.status === 200, r.status);
    const np = await newDoc('/doctor/profile');
    // smoke:roles has the admin verify and then reject this test doctor, so on later runs it is 'rejected'.
    const startStatus = np.data.profile && np.data.profile.verificationStatus;
    check('self-registered doctor starts unverified (or rejected after smoke:roles)', r.created ? startStatus === 'unverified' : ['unverified', 'rejected'].includes(startStatus), startStatus);
    check('not-verified doctor cannot accept appointments (permissions)', np.data.profile && np.data.profile.permissions.canAcceptAppointments === false);
    const newDocId = np.data.profile && np.data.profile.id;
    const base = np.data.profile;
    const profileBody = (p, over = {}) => ({ fullName: p.fullName, phone: p.phone, specialtyId: p.specialtyId, qualifications: p.qualifications, licenseNumber: p.licenseNumber, experienceYears: p.experienceYears, bio: p.bio, ...over });

    r = await newDoc('/doctor/profile', { method: 'PUT', body: { ...profileBody(base), verificationStatus: 'verified' } });
    check('doctor cannot set own verification status -> 403', r.status === 403, r.status);
    check('status is unchanged', (await newDoc('/doctor/profile')).data.profile.verificationStatus === startStatus);
    r = await newDoc('/doctor/profile', { method: 'PUT', body: profileBody(base, { specialtyId: derma.id, bio: 'Smoke test bio' }) });
    check('unverified doctor may change specialty', r.status === 200 && r.data.profile.specialtyName === 'Dermatology', r.status);
    await newDoc('/doctor/profile', { method: 'PUT', body: profileBody(base) });
    r = await newDoc('/doctor/profile', { method: 'PUT', body: profileBody(base, { fullName: '' }) });
    check('profile validation: empty name -> 400', r.status === 400 && r.data.errors.fullName);
    check('not-verified doctor hidden from patients (slots -> 404)', (await patient(`/doctors/${newDocId}/slots`)).status === 404);

    const cp = (await cardio('/doctor/profile')).data.profile;
    r = await cardio('/doctor/profile', { method: 'PUT', body: profileBody(cp, { specialtyId: general.id }) });
    check('demo/verified doctor cannot change specialty -> 403', r.status === 403 && r.data.errors && r.data.errors.specialtyId, r.status);
    r = await cardio('/doctor/profile', { method: 'PUT', body: profileBody(cp, { bio: 'Temporary bio set by smoke:doctor' }) });
    check('doctor can update own bio', r.status === 200 && r.data.profile.bio === 'Temporary bio set by smoke:doctor');

    // ------------------------------------------------------------ availability
    const av = await cardio('/doctor/availability');
    check('GET /doctor/availability -> 200', av.status === 200 && Array.isArray(av.data.slots), av.status);
    const today = av.data.from;
    let day = null;
    for (let n = 60; n <= 175 && !day; n++) {
      const tryDay = addDays(today, n);
      const c = await cardio('/doctor/availability', { method: 'POST', body: { date: tryDay, startTime: '06:00', endTime: '07:00', slotMinutes: 30 } });
      if (c.status === 201) { day = tryDay; check('create 2 x 30-minute slots -> 201', c.data.created === 2, c.data); }
      else if (c.status !== 409) { check('create slots', false, c.data); break; }
    }
    if (!day) throw new Error('could not find a free test day for Dr. Demo Cardio');
    r = await cardio('/doctor/availability', { method: 'POST', body: { date: day, startTime: '06:15', endTime: '06:45' } });
    check('overlapping slot -> 409', r.status === 409, r.status);
    r = await cardio('/doctor/availability', { method: 'POST', body: { date: day, startTime: '09:00', endTime: '08:00' } });
    check('end before start -> 400', r.status === 400 && r.data.errors.endTime);
    r = await cardio('/doctor/availability', { method: 'POST', body: { date: 'not-a-date', startTime: '09:00', endTime: '09:30' } });
    check('invalid date -> 400', r.status === 400 && r.data.errors.date);
    r = await cardio('/doctor/availability', { method: 'POST', body: { date: addDays(today, -1), startTime: '09:00', endTime: '09:30' } });
    check('past date -> 400', r.status === 400);
    r = await cardio('/doctor/availability', { method: 'POST', body: { date: day, startTime: '09:00', endTime: '10:00', slotMinutes: 7 } });
    check('invalid slot length -> 400', r.status === 400 && r.data.errors.slotMinutes);
    const day2 = addDays(day, 1);
    r = await cardio('/doctor/availability', { method: 'POST', body: { date: day2, startTime: '06:00', endTime: '06:30' } });
    if (r.status === 409) r = { status: 201, data: {} }; // left over from an earlier run - reused below
    check('create reschedule target slot', r.status === 201, r.data);

    const list = (await cardio(`/doctor/availability?from=${day}&days=2`)).data.slots || [];
    const slotA = list.find((s) => s.slotDate === day && s.startTime.startsWith('06:00'));
    const slotB = list.find((s) => s.slotDate === day && s.startTime.startsWith('06:30'));
    const slotC = list.find((s) => s.slotDate === day2 && s.startTime.startsWith('06:00') && s.state === 'free');
    check('new slots listed as free and editable', slotA && slotA.state === 'free' && slotA.editable && slotB, list.length);

    const tmp = await cardio('/doctor/availability', { method: 'POST', body: { date: day, startTime: '08:00', endTime: '08:30' } });
    const tmpId = tmp.data.ids && tmp.data.ids[0];
    r = await cardio(`/doctor/availability/${tmpId}`, { method: 'PUT', body: { date: day, startTime: '08:15', endTime: '08:45' } });
    check('edit a free slot -> 200', r.status === 200, r.data);
    r = await neuro(`/doctor/availability/${tmpId}`, { method: 'PUT', body: { date: day, startTime: '08:15', endTime: '08:45' } });
    check("another doctor cannot edit this slot -> 404", r.status === 404, r.status);
    check("another doctor cannot delete this slot -> 404", (await neuro(`/doctor/availability/${tmpId}`, { method: 'DELETE' })).status === 404);
    check('delete own free slot -> 200', (await cardio(`/doctor/availability/${tmpId}`, { method: 'DELETE' })).status === 200);
    check('delete it again -> 404', (await cardio(`/doctor/availability/${tmpId}`, { method: 'DELETE' })).status === 404);

    // ------------------------------------------------------------ booking (patient side)
    const sub = await patient('/questionnaire/submissions', { method: 'POST', body: { hasPain: true, painAreas: ['chest'], symptoms: ['palpitations'], duration: '1_to_7_days', severity: 'moderate', redFlags: { rf_chest_pain: 'no' }, mainConcern: 'smoke:doctor sample assessment' } });
    const submissionId = sub.data.assessment && sub.data.assessment.id;
    check('patient creates an assessment', sub.status === 201, sub.status);
    const open = await patient(`/doctors/${cardioId}/slots`);
    check('patient sees the free slot', open.status === 200 && open.data.slots.some((s) => s.id === slotA.id));

    const patient2 = client();
    const p2 = await patient2.registerOrLogin('/auth/register/patient', { email: demoEmail('api.smoke.patient2'), password: 'SmokeTest@123', fullName: 'API Smoke Test Patient (sample)', dateOfBirth: '1995-01-01', gender: 'prefer_not_to_say', phone: '+923000000001' }, ['SmokeTest123']);
    check('second test patient available', p2.status === 200, p2.status);
    r = await patient2('/appointments', { method: 'POST', body: { availabilityId: slotA.id, submissionId } });
    check("cannot attach another patient's assessment -> 400", r.status === 400 && r.data.errors && r.data.errors.submissionId, r.status);

    const booked = await patient('/appointments', { method: 'POST', body: { availabilityId: slotA.id, submissionId, reason: 'smoke:doctor booking' } });
    const apptId = booked.data.appointment && booked.data.appointment.id;
    check('patient requests appointment -> 201 Requested', booked.status === 201 && booked.data.appointment.status === 'Requested', booked.data);
    check('meeting link shown as not configured', booked.data.appointment && booked.data.appointment.meeting.configured === false);
    r = await patient2('/appointments', { method: 'POST', body: { availabilityId: slotA.id } });
    check('double booking the same slot -> 409', r.status === 409, r.status);

    // ------------------------------------------------------------ doctor appointment management
    const notes = await cardio('/notifications');
    const reqNote = notes.data.notifications && notes.data.notifications.find((n) => n.type === 'appointment_requested' && n.link === `/doctor/appointments/${apptId}`);
    check('doctor got a "new appointment request" notification', Boolean(reqNote));
    const reqs = await cardio('/doctor/appointments?view=requests');
    check('request appears in doctor\'s requests list', reqs.status === 200 && reqs.data.appointments.some((a) => a.id === apptId));
    check('invalid view -> 400', (await cardio('/doctor/appointments?view=everything')).status === 400);

    const detail = await cardio(`/doctor/appointments/${apptId}`);
    check('doctor opens appointment -> 200 with patient access', detail.status === 200 && detail.data.access.allowed === true, detail.status);
    check('patient summary has name/age but no email, phone or address', detail.data.patient && detail.data.patient.fullName && !/@|0300-|address|phone|emergency/i.test(JSON.stringify(detail.data.patient)), detail.data.patient);
    check('attached assessment is shown with explanations', detail.data.assessment && detail.data.assessment.recommendations[0].specialty.name === 'Cardiology' && detail.data.assessment.recommendations[0].reasons.length > 0);
    check('assessment is labelled as not a diagnosis', detail.data.assessment && /not a diagnosis/i.test(detail.data.assessment.note));
    check('response contains no password hash or token', !/\$2[ab]\$|password|medconnect_token/i.test(detail.text));
    check("other doctor cannot open it -> 404", (await neuro(`/doctor/appointments/${apptId}`)).status === 404);
    check("other doctor cannot accept it -> 404", (await neuro(`/doctor/appointments/${apptId}/accept`, { method: 'POST' })).status === 404);
    check('patient cannot use doctor actions -> 403', (await patient(`/doctor/appointments/${apptId}/accept`, { method: 'POST' })).status === 403);

    r = await cardio(`/doctor/appointments/${apptId}/accept`, { method: 'POST' });
    check('accept -> Scheduled', r.status === 200 && r.data.appointment.status === 'Scheduled', r.data);
    check('accept twice -> 409', (await cardio(`/doctor/appointments/${apptId}/accept`, { method: 'POST' })).status === 409);
    r = await cardio(`/doctor/appointments/${apptId}/complete`, { method: 'POST' });
    check('complete before the appointment time -> 409', r.status === 409, r.status);
    const slotNow = ((await cardio(`/doctor/availability?from=${day}&days=1`)).data.slots || []).find((s) => s.id === slotA.id);
    check('booked slot shows as booked and not editable', slotNow && slotNow.state === 'booked' && !slotNow.editable, slotNow);
    check('booked slot cannot be deleted -> 409', (await cardio(`/doctor/availability/${slotA.id}`, { method: 'DELETE' })).status === 409);

    const neuroSlots = await neuro('/doctor/availability');
    let neuroSlot = (neuroSlots.data.slots || []).find((s) => s.state === 'free' && !s.isPast);
    if (!neuroSlot) {
      const c = await neuro('/doctor/availability', { method: 'POST', body: { date: addDays(today, 59), startTime: '05:00', endTime: '05:30' } });
      neuroSlot = { id: c.data.ids && c.data.ids[0] };
    }
    r = await cardio(`/doctor/appointments/${apptId}/reschedule`, { method: 'POST', body: { availabilityId: neuroSlot.id } });
    check("reschedule into another doctor's slot -> 404", r.status === 404, r.status);
    r = await cardio(`/doctor/appointments/${apptId}/reschedule`, { method: 'POST', body: { availabilityId: slotA.id } });
    check('reschedule into the same slot -> 400', r.status === 400, r.status);
    r = await cardio(`/doctor/appointments/${apptId}/reschedule`, { method: 'POST', body: { availabilityId: slotC.id } });
    const newId = r.data.appointment && r.data.appointment.id;
    check('reschedule -> new Scheduled appointment linked to the old one', r.status === 200 && newId !== apptId && r.data.appointment.status === 'Scheduled' && r.data.appointment.rescheduledFromId === apptId, r.data);
    const old = await cardio(`/doctor/appointments/${apptId}`);
    check('old appointment kept as Rescheduled (history preserved)', old.data.appointment.status === 'Rescheduled' && old.data.appointment.rescheduledToId === newId);
    check('patient details hidden on the old (rescheduled) row', old.data.access.allowed === false && old.data.patient === null);

    r = await cardio(`/doctor/appointments/${newId}/cancel`, { method: 'POST', body: {} });
    check('cancel without a reason -> 400', r.status === 400 && r.data.errors.reason, r.status);
    r = await cardio(`/doctor/appointments/${newId}/cancel`, { method: 'POST', body: { reason: 'Doctor unavailable (smoke test)' } });
    check('cancel with reason -> Cancelled', r.status === 200 && r.data.appointment.status === 'Cancelled' && r.data.appointment.cancellationReason === 'Doctor unavailable (smoke test)', r.data);
    check('cancel again -> 409', (await cardio(`/doctor/appointments/${newId}/cancel`, { method: 'POST', body: { reason: 'again please' } })).status === 409);

    // ------------------------------------------------------------ patient view + notifications
    const mine = await patient('/appointments');
    const cancelled = mine.data.appointments && mine.data.appointments.find((a) => a.id === newId);
    check('patient sees the cancellation and reason', cancelled && cancelled.status === 'Cancelled' && cancelled.cancelledByRole === 'doctor');
    const pn = await patient('/notifications');
    const types = new Set((pn.data.notifications || []).map((n) => n.type));
    check('patient notified: confirmed, rescheduled, cancelled', ['appointment_confirmed', 'appointment_rescheduled', 'appointment_cancelled'].every((t) => types.has(t)), [...types]);
    const someNote = pn.data.notifications[0];
    check("doctor cannot mark the patient's notification read -> 404", (await cardio(`/notifications/${someNote.id}/read`, { method: 'POST' })).status === 404);
    check('patient marks own notification read -> 200', (await patient(`/notifications/${someNote.id}/read`, { method: 'POST' })).status === 200);
    const ra = await patient('/notifications/read-all', { method: 'POST' });
    check('mark all read -> unread count 0', ra.status === 200 && (await patient('/notifications')).data.unreadCount === 0);

    // slot A was freed by the reschedule and can be booked again
    r = await patient2('/appointments', { method: 'POST', body: { availabilityId: slotA.id, reason: 'smoke:doctor second booking' } });
    const p2Appt = r.data.appointment && r.data.appointment.id;
    check('freed slot can be booked again -> 201', r.status === 201, r.data);
    check("patient cannot cancel another patient's appointment -> 404", (await patient(`/appointments/${p2Appt}/cancel`, { method: 'POST', body: {} })).status === 404);
    r = await patient2(`/appointments/${p2Appt}/cancel`, { method: 'POST', body: { reason: 'smoke test' } });
    check('patient cancels own request -> Cancelled', r.status === 200 && r.data.appointment.status === 'Cancelled', r.data);
    const cn = await cardio('/notifications');
    check('doctor notified of the patient cancellation', (cn.data.notifications || []).some((n) => n.type === 'appointment_cancelled' && n.link === `/doctor/appointments/${p2Appt}`));

    const after = (await cardio('/doctor/dashboard')).data.dashboard;
    check('dashboard counts include cancelled and rescheduled', after.counts.cancelled >= 2 && after.counts.rescheduled >= 1, after.counts);

    // ------------------------------------------------------------ tidy up + session end
    await cardio('/doctor/profile', { method: 'PUT', body: profileBody(cp) });
    check("Dr. Demo Cardio's bio restored", (await cardio('/doctor/profile')).data.profile.bio === cp.bio);
    await cardio('/auth/logout', { method: 'POST' });
    check('after logout -> 401', (await cardio('/doctor/dashboard')).status === 401);
  } catch (err) {
    fail();
    console.error('Smoke test stopped:', err.message);
  }
  closePrompt();
  console.log(failed() ? `\n${failed()} check(s) FAILED` : '\nAll checks passed');
  process.exit(failed() ? 1 : 0);
})();
