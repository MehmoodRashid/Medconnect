// Explains what the doctor's verification status means for them. Status is set by an administrator only.
export default function VerificationNotice({ status }) {
  if (status === 'verified') return null;
  if (status === 'demo') {
    return (
      <div className="notice notice-left">
        <strong>Demo account.</strong> This is a sample doctor account for testing. Patients see it labelled as DEMO, and it is not a real healthcare professional.
      </div>
    );
  }
  if (status === 'unverified') {
    return (
      <div className="alert alert-warn">
        <strong>Awaiting verification.</strong> An administrator must check your licence before patients can see you.
        Until then you can complete your profile and prepare time slots, but you cannot accept appointments.
      </div>
    );
  }
  if (status === 'rejected') {
    return (
      <div className="alert alert-error">
        <strong>Not approved.</strong> Your account was not approved by an administrator. You can correct your licence number or specialty in your profile.
        You cannot publish time slots or accept appointments. Please contact MedConnect support.
      </div>
    );
  }
  return null;
}
