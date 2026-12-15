import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import NotificationList from '../components/NotificationList.jsx';

// All notifications of the logged-in user (patients and doctors).
export default function Notifications() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = () => {
    setError('');
    api('/notifications?limit=100').then(setData).catch((e) => setError(e.message));
  };
  useEffect(load, []);

  const markRead = async (id) => { await api(`/notifications/${id}/read`, { method: 'POST' }).catch(() => {}); load(); };
  const markAll = async () => { await api('/notifications/read-all', { method: 'POST' }).catch(() => {}); load(); };

  return (
    <div className="card narrow-wide">
      <div className="card-head">
        <h2>Notifications</h2>
        {data && data.unreadCount > 0 && <button className="btn btn-outline btn-sm" onClick={markAll}>Mark all as read</button>}
      </div>
      {error && <div className="alert alert-error" role="alert">{error} <button className="link-btn" onClick={load}>Try again</button></div>}
      {!data && !error && <p>Loading...</p>}
      {data && <NotificationList notifications={data.notifications} onRead={markRead} />}
    </div>
  );
}
