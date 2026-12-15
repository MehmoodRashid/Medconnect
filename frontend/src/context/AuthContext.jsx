import { createContext, useContext, useEffect, useState } from 'react';
import { api, refreshSession, setUnauthorizedHandler } from '../api/client.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

// Where each role lands after logging in.
export const homePath = (role) => ({ patient: '/dashboard', doctor: '/doctor/dashboard', support_agent: '/agent', admin: '/admin' }[role] || '/');

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // Shown on the login page after a session expires.
  const [sessionMessage, setSessionMessage] = useState('');

  // On first load (or refresh) restore the session: access token, or else the refresh token.
  useEffect(() => {
    api('/auth/me')
      .then((d) => setUser(d.user))
      .catch(async () => setUser(await refreshSession()))
      .finally(() => setLoading(false));
  }, []);

  // A protected request that still fails with 401 logs the user out in the UI too.
  useEffect(() => {
    setUnauthorizedHandler((message) => {
      setUser((current) => {
        if (current) setSessionMessage(message || 'Your session has ended. Please log in again.');
        return null;
      });
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Step 1 of login / sign-up: returns the email-code challenge (no session yet).
  const login = (email, password) => api('/auth/login', { method: 'POST', body: { email, password } });
  const registerPatient = (form) => api('/auth/register/patient', { method: 'POST', body: form });
  const registerDoctor = (form) => api('/auth/register/doctor', { method: 'POST', body: form });

  // Step 2: the emailed code. Starts the session.
  const verifyOtp = async (challengeId, code) => {
    const d = await api('/auth/otp/verify', { method: 'POST', body: { challengeId, code } });
    setSessionMessage('');
    setUser(d.user);
    return d.user;
  };

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setSessionMessage('');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, registerPatient, registerDoctor, verifyOtp, logout, sessionMessage }}>
      {children}
    </AuthContext.Provider>
  );
}
