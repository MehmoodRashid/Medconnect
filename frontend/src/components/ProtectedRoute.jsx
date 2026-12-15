import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

// Route guard for the UI only. role may be one role or a list of roles. The real security check is done by the backend on every request.
export default function ProtectedRoute({ role, children }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="center-note">Loading...</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (role && ![].concat(role).includes(user.role)) return <Navigate to="/" replace />;
  return children;
}
