import BookAppointment from './BookAppointment.jsx';

// One doctor in a recommendation list. Only verified and demo doctors ever reach the
// frontend (the backend filters out unverified/rejected ones); demo accounts are labelled.
const formatSlot = (value) => {
  if (!value) return null;
  const d = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export default function DoctorCard({ doctor, submissionId, emergencyText }) {
  const next = formatSlot(doctor.nextAvailable);
  return (
    <li className="doctor-card">
      <div className="doctor-head">
        <strong>{doctor.fullName}</strong>
        <span className={`badge ${doctor.isDemo ? 'badge-demo' : 'badge-verified'}`} title={doctor.verificationLabel}>
          {doctor.isDemo ? 'DEMO ACCOUNT' : 'Verified'}
        </span>
      </div>
      <div className="muted small">{doctor.qualifications}</div>
      {doctor.experienceYears != null && <div className="small">{doctor.experienceYears} years of experience</div>}
      {doctor.isDemo && <div className="small demo-note">Sample doctor for testing, not a real person.</div>}
      <div className="small">
        {next ? <>Next free time slot: <strong>{next}</strong> ({doctor.openSlots} open)</> : 'No free time slots at the moment.'}
      </div>
      <BookAppointment doctor={doctor} submissionId={submissionId} emergencyText={emergencyText} />
    </li>
  );
}
