import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import NotificationList from '../components/NotificationList.jsx';

// Patient dashboard: symptom checker entry, recent assessments and profile summary.
export default function Dashboard() {
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [assessments, setAssessments] = useState(null);
  const [assessmentError, setAssessmentError] = useState('');
  const [notes, setNotes] = useState(null);

  const loadNotes = () => api('/notifications?limit=5').then(setNotes).catch(() => setNotes({ notifications: [], unreadCount: 0 }));
  useEffect(() => { loadNotes(); }, []);
  const markRead = async (id) => { await api(`/notifications/${id}/read`, { method: 'POST' }).catch(() => {}); loadNotes(); };

  useEffect(() => { api('/patients/me').then((d) => setProfile(d.profile)).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    api('/questionnaire/submissions').then((d) => setAssessments(d.assessments)).catch((e) => setAssessmentError(e.message));
  }, []);

  return (
    <>
      <h1>Welcome, {user.fullName}</h1>

      <div className="card card-highlight">
        <h3>Not sure which doctor to see?</h3>
        <p>Answer a short symptom questionnaire and we will suggest which type of specialist to consult. This is guidance, not a diagnosis.</p>
        <Link to="/symptom-checker" className="btn">Start symptom checker</Link>
      </div>

      <div className="quick-links">
        <Link to="/doctors" className="card quick-link"><strong>Find a doctor</strong><span className="small muted">Browse verified doctors and book a time</span></Link>
        <Link to="/medicines" className="card quick-link"><strong>Compare medicine prices</strong><span className="small muted">See listed prices from pharmacies</span></Link>
        <Link to="/support" className="card quick-link"><strong>Get support</strong><span className="small muted">Help with doctors, appointments or your account</span></Link>
      </div>

      <div className="card">
        <h3>Your recent assessments</h3>
        {assessmentError && <div className="alert alert-error">{assessmentError}</div>}
        {!assessments && !assessmentError && <p>Loading...</p>}
        {assessments && assessments.length === 0 && <p className="muted">You have not completed a symptom assessment yet.</p>}
        {assessments && assessments.length > 0 && (
          <ul className="assessment-list">
            {assessments.slice(0, 5).map((a) => (
              <li key={a.id}>
                <Link to={`/symptom-checker/results/${a.id}`}>
                  <span>{new Date(a.createdAt.replace(' ', 'T')).toLocaleDateString()}</span>
                  <span className="assessment-main">{a.recommendedSpecialty || 'No specialty matched'}</span>
                  {a.emergencyFlagged && <span className="badge badge-danger">Emergency warning</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <div className="card-head"><h3>Notifications</h3><span><Link to="/appointments">My appointments</Link> &middot; <Link to="/notifications">All notifications</Link></span></div>
        {!notes ? <p>Loading...</p> : <NotificationList notifications={notes.notifications} onRead={markRead} emptyText="No notifications yet. Appointment updates will appear here." />}
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {!profile && !error && <p>Loading your profile...</p>}
      {profile && (
        <div className="card">
          <h3>Profile summary</h3>
          <dl className="details">
            <dt>Email</dt><dd>{profile.email}</dd>
            <dt>Date of birth</dt><dd>{profile.dateOfBirth}</dd>
            <dt>Gender</dt><dd>{profile.gender.replaceAll('_', ' ')}</dd>
            <dt>Phone</dt><dd>{profile.phone}</dd>
          </dl>
          <Link to="/profile" className="btn btn-outline btn-sm">Edit profile</Link>
        </div>
      )}
    </>
  );
}
