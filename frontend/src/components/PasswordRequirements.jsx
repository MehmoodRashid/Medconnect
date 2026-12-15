import { PASSWORD_RULES, checkPassword } from '../utils/passwordRules.js';

// Live checklist + strength meter shown under the sign-up password field.
const STRENGTH_LABEL = { weak: 'Weak', medium: 'Medium', strong: 'Strong' };
const STRENGTH_BARS = { weak: 1, medium: 2, strong: 3 };

export default function PasswordRequirements({ id, value }) {
  const { met, strength } = checkPassword(value);
  const bars = strength ? STRENGTH_BARS[strength] : 0;
  return (
    <div id={id} className="pw-help">
      <div className={`pw-strength${strength ? ` is-${strength}` : ''}`} aria-live="polite">
        <div className="pw-bars" aria-hidden="true">
          {[1, 2, 3].map((n) => <span key={n} className={n <= bars ? 'on' : ''} />)}
        </div>
        <span className="pw-strength-label">{strength ? `Strength: ${STRENGTH_LABEL[strength]}` : 'Strength: -'}</span>
      </div>
      <ul className="pw-reqs">
        {PASSWORD_RULES.map((r) => (
          <li key={r.key} className={met[r.key] ? 'met' : value ? 'unmet' : ''}>
            <span className="pw-mark" aria-hidden="true">{met[r.key] ? '✓' : '•'}</span>
            {r.label}
            <span className="visually-hidden">{met[r.key] ? ' (done)' : ' (not yet)'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
