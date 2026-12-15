// Sign-up password requirements, shown live under the password field.
// KEEP IN SYNC with PASSWORD_RULES in backend/src/utils/validators.js — the backend enforces
// the same rules (backend/auth-ui.test.js checks both lists agree).
export const PASSWORD_RULES = [
  { key: 'length', label: 'At least 10 characters', test: (v) => v.length >= 10 },
  { key: 'upper', label: 'One uppercase letter (A-Z)', test: (v) => /[A-Z]/.test(v) },
  { key: 'lower', label: 'One lowercase letter (a-z)', test: (v) => /[a-z]/.test(v) },
  { key: 'number', label: 'One number (0-9)', test: (v) => /[0-9]/.test(v) },
  { key: 'special', label: 'One special character, e.g. ! @ # $ %', test: (v) => /[^A-Za-z0-9\s]/.test(v) },
];

export const MAX_PASSWORD_LENGTH = 72; // bcrypt limit, also enforced by the backend

// { met: {key: bool}, count, allMet, strength: 'weak' | 'medium' | 'strong' | null }
export function checkPassword(value = '') {
  const met = Object.fromEntries(PASSWORD_RULES.map((r) => [r.key, r.test(value)]));
  const count = Object.values(met).filter(Boolean).length;
  const allMet = count === PASSWORD_RULES.length && value.length <= MAX_PASSWORD_LENGTH;
  let strength = null;
  if (value) strength = allMet ? 'strong' : count >= 3 ? 'medium' : 'weak';
  return { met, count, allMet, strength };
}
