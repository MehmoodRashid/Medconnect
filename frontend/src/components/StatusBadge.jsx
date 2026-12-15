// Coloured label for appointment statuses, slot states and doctor verification statuses.
const LABELS = {
  Requested: ['Requested', 'badge-warn'],
  Scheduled: ['Scheduled', 'badge-info'],
  Completed: ['Completed', 'badge-verified'],
  Cancelled: ['Cancelled', 'badge-danger'],
  Rescheduled: ['Rescheduled', 'badge-muted'],
  free: ['Free', 'badge-verified'],
  requested: ['Requested', 'badge-warn'],
  booked: ['Booked', 'badge-info'],
  past: ['Past', 'badge-muted'],
  verified: ['Verified', 'badge-verified'],
  demo: ['DEMO ACCOUNT', 'badge-demo'],
  unverified: ['Awaiting verification', 'badge-warn'],
  rejected: ['Not approved', 'badge-danger'],
};

export default function StatusBadge({ value }) {
  const [text, cls] = LABELS[value] || [value, 'badge-muted'];
  return <span className={`badge ${cls}`}>{text}</span>;
}
