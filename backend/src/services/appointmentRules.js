// Business rules for doctor verification and appointment status changes, as plain functions
// (no database), so they can be tested directly and explained in the report.
//
// Appointment statuses (schema): Requested, Scheduled, Completed, Cancelled, Rescheduled.
//   Requested  --accept-->      Scheduled            (doctor; slot still in the future)
//   Requested  --cancel-->      Cancelled            (doctor "decline" with reason, or patient)
//   Scheduled  --cancel-->      Cancelled            (doctor with reason, or patient)
//   Scheduled  --complete-->    Completed            (doctor; only after the start time)
//   Requested/Scheduled --reschedule--> Rescheduled  + a NEW row (Scheduled) pointing back to it
// Completed, Cancelled and Rescheduled are final. Only Requested/Scheduled hold the time slot
// (appointments.active_slot_id + its UNIQUE index = no double booking, enforced by MySQL).

const ACTIVE = ['Requested', 'Scheduled'];
const FINAL = ['Completed', 'Cancelled', 'Rescheduled'];
const VISIBLE_TO_PATIENTS = ['verified', 'demo'];

// What a doctor may do, by verification status.
// - verified / demo: full use. demo = synthetic test account, always labelled DEMO.
// - unverified: may complete their profile and prepare time slots; slots stay hidden from
//   patients and no appointment can be accepted until an administrator verifies them.
// - rejected: profile only (to correct details); no new slots, no accepting.
// Cancelling/completing existing appointments is always allowed so nothing gets stuck.
function doctorPermissions(status) {
  const active = VISIBLE_TO_PATIENTS.includes(status);
  return {
    visibleToPatients: active,
    canAcceptAppointments: active,
    canReschedule: active,
    canPublishSlots: active || status === 'unverified',
    canEditSpecialtyAndLicense: status === 'unverified' || status === 'rejected',
  };
}

// Returns null when allowed, or { status, message } describing why not.
// appt: { status, isPast } where isPast = slot start time <= now (from the database clock).
function checkDoctorAction(action, appt, doctorStatus) {
  const perms = doctorPermissions(doctorStatus);
  switch (action) {
    case 'accept':
      if (!perms.canAcceptAppointments) return { status: 403, message: 'Your account must be verified by an administrator before you can accept appointments.' };
      if (appt.status !== 'Requested') return { status: 409, message: `Only requested appointments can be accepted (this one is ${appt.status}).` };
      if (appt.isPast) return { status: 409, message: 'The requested time has already passed. Decline it or reschedule.' };
      return null;
    case 'cancel':
      if (!ACTIVE.includes(appt.status)) return { status: 409, message: `This appointment is already ${appt.status}.` };
      return null;
    case 'complete':
      if (appt.status !== 'Scheduled') return { status: 409, message: 'Only scheduled appointments can be marked as completed.' };
      if (!appt.isPast) return { status: 409, message: 'An appointment can be marked completed only after its start time.' };
      return null;
    case 'reschedule':
      if (!perms.canReschedule) return { status: 403, message: 'Your account must be verified by an administrator before you can reschedule appointments.' };
      if (!ACTIVE.includes(appt.status)) return { status: 409, message: `This appointment is already ${appt.status} and cannot be rescheduled.` };
      return null;
    default:
      return { status: 400, message: 'Unknown action.' };
  }
}

// Doctors see a patient's details and attached assessment only through one of their own
// appointments that is requested, scheduled or completed.
const doctorMaySeePatient = (apptStatus) => ['Requested', 'Scheduled', 'Completed'].includes(apptStatus);

module.exports = { ACTIVE, FINAL, VISIBLE_TO_PATIENTS, doctorPermissions, checkDoctorAction, doctorMaySeePatient };
