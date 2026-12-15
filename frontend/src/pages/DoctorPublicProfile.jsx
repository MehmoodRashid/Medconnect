import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import BookAppointment from '../components/BookAppointment.jsx';
import { formatDateTime } from '../utils/format.js';

const EMERGENCY_TEXT = 'Virtual appointments are not an emergency service. In an emergency call Rescue 1122 or Edhi 115, or go to the nearest emergency department.';

// A doctor's public profile (no email, phone or licence number) with appointment booking.
export default function DoctorPublicProfile() {
  const { id } = useParams();
  const [doctor, setDoctor] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/doctors/${id}`).then((d) => setDoctor(d.doctor)).catch((e) => setError(e.message)); }, [id]);

  if (error) return <div className="card narrow"><div className="alert alert-error" role="alert">{error}</div><Link to="/doctors">Back to doctors</Link></div>;
  if (!doctor) return <p className="center-note">Loading...</p>;
  return (
    <div className="card narrow-wide">
      <p className="small"><Link to="/doctors">&larr; All doctors</Link></p>
      <div className="doctor-head">
        <h2>{doctor.fullName}</h2>
        <span className={`badge ${doctor.isDemo ? 'badge-demo' : 'badge-verified'}`} title={doctor.verificationLabel}>{doctor.isDemo ? 'DEMO ACCOUNT' : 'Verified'}</span>
      </div>
      {doctor.isDemo && <p className="small demo-note">Sample doctor for testing, not a real person.</p>}
      <dl className="details">
        <dt>Specialty</dt><dd>{doctor.specialtyName}</dd>
        <dt>Qualifications</dt><dd>{doctor.qualifications}</dd>
        {doctor.experienceYears != null && (<><dt>Experience</dt><dd>{doctor.experienceYears} years</dd></>)}
        <dt>Consultations</dt><dd>Virtual</dd>
        <dt>Next free slot</dt><dd>{doctor.nextAvailable ? `${formatDateTime(doctor.nextAvailable)} (${doctor.openSlots} open)` : 'None at the moment'}</dd>
      </dl>
      {doctor.bio && <><h3>About</h3><p className="prewrap">{doctor.bio}</p></>}
      <BookAppointment doctor={doctor} submissionId={null} emergencyText={EMERGENCY_TEXT} />
      {doctor.openSlots === 0 && <p className="muted small">This doctor has no free time slots right now. Check again later, or <Link to="/support">ask support</Link> to help you find a doctor.</p>}
    </div>
  );
}
