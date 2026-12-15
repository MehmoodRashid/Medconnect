import { Link } from 'react-router-dom';
import { formatDateTime } from '../utils/format.js';

// List of in-app notifications with "mark as read". Used on dashboards and the notifications page.
export default function NotificationList({ notifications, onRead, emptyText = 'No notifications yet.' }) {
  if (!notifications.length) return <p className="muted">{emptyText}</p>;
  return (
    <ul className="notification-list">
      {notifications.map((n) => (
        <li key={n.id} className={n.isRead ? 'read' : 'unread'}>
          <div className="notification-text">
            {!n.isRead && <span className="dot" aria-label="Unread" />}
            {n.link ? <Link to={n.link} onClick={() => !n.isRead && onRead && onRead(n.id)}>{n.message}</Link> : <span>{n.message}</span>}
          </div>
          <div className="notification-meta">
            <span className="muted small">{formatDateTime(n.createdAt)}</span>
            {!n.isRead && onRead && <button type="button" className="link-btn small" onClick={() => onRead(n.id)}>Mark as read</button>}
          </div>
        </li>
      ))}
    </ul>
  );
}
