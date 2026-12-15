// Country codes and mobile-number validation for the phone fields, using libphonenumber-js
// (maintained library, all countries). The backend validates with the same library and the same
// "mobile" metadata (backend/src/utils/phoneRules.js). Pakistan +92 is the default.
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, validatePhoneNumberLength } from 'libphonenumber-js/mobile';

export const DEFAULT_COUNTRY = 'PK';

let regionNames = null;
try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { /* very old browser */ }
const flagOf = (iso) => String.fromCodePoint(...[...iso].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));

// [{ iso: 'PK', name: 'Pakistan', dial: '92', flag: '🇵🇰' }, ...]  Pakistan first, then A-Z.
export const COUNTRIES = getCountries()
  .map((iso) => ({ iso, name: (regionNames && regionNames.of(iso)) || iso, dial: getCountryCallingCode(iso), flag: flagOf(iso) }))
  .sort((a, b) => (a.iso === DEFAULT_COUNTRY ? -1 : b.iso === DEFAULT_COUNTRY ? 1 : a.name.localeCompare(b.name)));

export const countryByIso = (iso) => COUNTRIES.find((c) => c.iso === iso) || COUNTRIES[0];

const tooLong = (digits, iso) => digits.length > 0 && validatePhoneNumberLength(digits, iso) === 'TOO_LONG';
const isValid = (digits, iso) => {
  const p = digits ? parsePhoneNumberFromString(digits, iso) : undefined;
  return Boolean(p && p.isValid() && p.country === iso);
};

// Cleans what the user types or pastes into the number box: digits only, no repeated country code
// (e.g. "+92 304..." or "92304..."), no leading trunk 0 (e.g. "0304..."), and not longer than the
// longest number possible for the selected country.
export function normalizeNational(raw, iso) {
  const c = countryByIso(iso);
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith(c.dial) && d.length > c.dial.length) {
    const rest = d.slice(c.dial.length).replace(/^0+/, '');
    if (tooLong(d, c.iso) || isValid(rest, c.iso)) d = rest;
  }
  d = d.replace(/^0+/, '');
  while (tooLong(d, c.iso)) d = d.slice(0, -1);
  return d;
}

// Full international number sent to the backend, e.g. "+923041542526" ('' if empty).
export function toInternational(national, iso) {
  if (!national) return '';
  const p = parsePhoneNumberFromString(national, iso);
  return p && p.isValid() ? p.number : `+${countryByIso(iso).dial}${national}`;
}

// Splits a stored number ("+923041542526", or an older "0300-1234567") back into country + digits.
export function fromStored(value, fallbackIso = DEFAULT_COUNTRY) {
  if (!value) return { country: fallbackIso, national: '' };
  const p = parsePhoneNumberFromString(String(value), fallbackIso);
  if (p && p.country) return { country: p.country, national: String(p.nationalNumber) };
  return { country: fallbackIso, national: normalizeNational(value, fallbackIso) };
}

// Returns an error message, or null if the number is a valid mobile number for the selected country.
export function validateNational(national, iso, { required = true } = {}) {
  if (!national) return required ? 'Enter your mobile number.' : null;
  if (!isValid(national, iso)) return `Enter a valid ${countryByIso(iso).name} mobile number.`;
  return null;
}
