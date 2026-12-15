// Full-name rule for sign-up and profile forms. KEEP IN SYNC with validateName in
// backend/src/utils/validators.js (backend/auth-ui.test.js checks both agree).
// Letters (any language), spaces, digits mixed with letters, and . ' - ( ) are allowed;
// names made only of numbers, or with other special characters, are rejected.
const NAME_RE = /^(?=.*\p{L})[\p{L}\p{M}0-9 .'()-]{2,120}$/u;

export function validateName(value) {
  if (typeof value !== 'string' || !value.trim()) return 'Enter your full name.';
  const v = value.trim();
  if (v.length < 2 || v.length > 120) return 'Name must be 2-120 characters.';
  if (/^[\d\s.'()-]+$/.test(v)) return 'Name cannot be only numbers.';
  if (!NAME_RE.test(v)) return "Name can contain letters, numbers, spaces and . ' - ( ) only.";
  return null;
}
