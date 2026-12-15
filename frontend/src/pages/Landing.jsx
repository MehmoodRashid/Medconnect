import { Link } from 'react-router-dom';
import { useAuth, homePath } from '../context/AuthContext.jsx';

export default function Landing() {
  const { user } = useAuth();
  return (
    <section className="hero">
      <h1>Find the right specialist, faster.</h1>
      <p>Answer a guided questionnaire about your symptoms and health history, and MedConnect suggests which type of doctor to consult.</p>
      <div className="notice">MedConnect is an advisory pre-assessment tool, not a diagnosis. In an emergency, call your local emergency number.</div>
      {user
        ? <Link className="btn" to={homePath(user.role)}>Go to my dashboard</Link>
        : <div className="row"><Link className="btn" to="/register">Create patient account</Link><Link className="btn btn-outline" to="/login">Log in</Link></div>}
      {!user && <p className="muted small">Are you a doctor? <Link to="/register/doctor">Register as a doctor</Link></p>}
    </section>
  );
}
