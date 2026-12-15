// Emergency / urgent / crisis guidance. The text comes from the backend definition so it is
// kept in one place (backend/src/questionnaire/definition.js).
export default function SafetyNotice({ safety }) {
  if (!safety || !safety.level) return null;
  const emergency = safety.level === 'emergency';
  return (
    <div className={`alert ${emergency ? 'alert-error' : 'alert-warn'} safety`} role="alert">
      <strong>{safety.crisis ? 'Please get support now' : emergency ? 'This may be an emergency' : 'Please get checked promptly'}</strong>
      {safety.reasons && safety.reasons.length > 0 && (
        <ul>{safety.reasons.map((r) => <li key={r.key}>{r.message}</li>)}</ul>
      )}
      {safety.crisisGuidance && <p>{safety.crisisGuidance}</p>}
      {safety.guidance && <p className="safety-guidance">{safety.guidance}</p>}
    </div>
  );
}
