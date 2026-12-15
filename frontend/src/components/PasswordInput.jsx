import { useState } from 'react';

// Password field with its own Show/Hide toggle inside the input (each field toggles independently).
// Toggling only changes the input type, so the typed password is never changed or cleared.
// strong = all sign-up requirements met (green outline).
export default function PasswordInput({ id, name, value, onChange, autoComplete, invalid, describedBy, strong }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={`password-wrap${invalid ? ' is-invalid' : strong ? ' is-strong' : ''}`}>
      <input
        id={id}
        name={name || id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={invalid ? 'true' : undefined}
        aria-describedby={describedBy}
      />
      <button
        type="button"
        className="pw-toggle"
        onClick={() => setVisible((v) => !v)}
        onMouseDown={(e) => e.preventDefault() /* keep the cursor in the input */}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        aria-controls={id}
      >
        <svg className="pw-eye" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
          <path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          {visible && <path d="M3 3l18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
        </svg>
        <span>{visible ? 'Hide' : 'Show'}</span>
      </button>
    </div>
  );
}
