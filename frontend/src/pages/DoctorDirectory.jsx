import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { formatDateTime } from '../utils/format.js';

// Patient doctor directory: verified doctors (and clearly labelled demo doctors) by specialty.
// Unverified and rejected doctors are never returned by the backend.
export default function DoctorDirectory() {
  const [specialties, setSpecialties] = useState([]);
  const [specialtyId, setSpecialtyId] = useState('');
  const [q, setQ] = useState('');
  const [doctors, setDoctors] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => { api('/specialties').then((d) => setSpecialties(d.specialties)).catch(() => {}); }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      const params = new URLSearchParams();
      if (specialtyId) params.set('specialtyId', specialtyId);
      if (q.trim()) params.set('q', q.trim());
      setError('');
      api(`/doctors?${params}`).then((d) => setDoctors(d.doctors)).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [specialtyId, q]);

  return (
    <>
      <h1>Find a doctor</h1>
      <p className="muted">Browse verified doctors by specialty. Not sure who to see? Try the <Link to="/symptom-checker">symptom checker</Link> first.</p>
      <div className="card filters">
        <div className="grid2">
          <div className="field"><label htmlFor="dir-q">Search by name or specialty</label><input id="dir-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Cardiology" /></div>
          <div className="field"><label htmlFor="dir-specialty">Specialty</label>
            <select id="dir-specialty" value={specialtyId} onChange={(e) => setSpecialtyId(e.target.value)}>
              <option value="">All specialties</option>
              {specialties.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!doctors && !error && <p>Loading...</p>}
      {doctors && doctors.length === 0 && <div className="card"><p className="muted">No doctors match your search.</p></div>}
      {doctors && doctors.length > 0 && (
        <ul className="doctor-list directory">
          {doctors.map((d) => (
            <li key={d.id} className="doctor-card">
              <div className="doctor-head">
                <Link to={`/doctors/${d.id}`}><strong>{d.fullName}</strong></Link>
                <span className={`badge ${d.isDemo ? 'badge-demo' : 'badge-verified'}`} title={d.verificationLabel}>{d.isDemo ? 'DEMO ACCOUNT' : 'Verified'}</span>
              </div>
              <div>{d.specialtyName}</div>
              <div className="muted small">{d.qualifications}</div>
              {d.experienceYears != null && <div className="small">{d.experienceYears} years of experience</div>}
              <div className="small">{d.nextAvailable ? <>Next free slot: <strong>{formatDateTime(d.nextAvailable)}</strong> ({d.openSlots} open)</> : 'No free time slots at the moment.'}</div>
              <Link className="btn btn-outline btn-sm" to={`/doctors/${d.id}`}>View profile</Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
