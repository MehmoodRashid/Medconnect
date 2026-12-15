// Mobile number validation with libphonenumber-js (maintained library, all countries).
// The "mobile" metadata only accepts numbers that are valid MOBILE numbers for their country.
// Numbers are stored in international E.164 format, e.g. "+923041542526" (fits VARCHAR(20)).
// The frontend (frontend/src/utils/phoneRules.js) uses the same library and metadata.
const { parsePhoneNumberFromString } = require('libphonenumber-js/mobile');

let regionNames = null;
try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { /* old Node: names not needed */ }
const countryName = (iso) => (regionNames && iso ? regionNames.of(iso) : iso) || 'the selected country';

// Validates "+<country code><number>". Returns { value, country } or { error }.
function validateMobile(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return { error: 'Enter your mobile number.' };
  const v = raw.trim();
  if (!/^\+[1-9]\d{6,14}$/.test(v)) return { error: 'Choose your country code and enter the number using digits only.' };
  const p = parsePhoneNumberFromString(v);
  if (!p || !p.isValid()) {
    const country = p && p.country;
    return { error: country ? `Enter a valid ${countryName(country)} mobile number.` : 'Enter a valid mobile number for the selected country.' };
  }
  return { value: p.number, country: p.country || null };
}

module.exports = { validateMobile };
