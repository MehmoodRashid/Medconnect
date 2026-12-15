import { useEffect, useMemo, useRef, useState } from 'react';
import { COUNTRIES, countryByIso, normalizeNational } from '../utils/phoneRules.js';

// Country code (searchable list with flags, names and calling codes; Pakistan +92 first) and the
// mobile number typed as digits only. The parent keeps { country, national } and sends
// toInternational(...) to the backend.
export default function PhoneInput({ id, country, national, onChange, invalid, describedBy }) {
  const c = countryByIso(country);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);
  const listId = `${id}-countries`;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\+/, '');
    if (!q) return COUNTRIES;
    return COUNTRIES.filter((k) => k.name.toLowerCase().includes(q) || k.iso.toLowerCase() === q || k.dial.startsWith(q));
  }, [query]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useEffect(() => { if (open && searchRef.current) searchRef.current.focus(); }, [open]);
  useEffect(() => {
    const el = listRef.current && listRef.current.children[active];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (k) => {
    onChange({ country: k.iso, national: normalizeNational(national, k.iso) });
    setOpen(false); setQuery(''); setActive(0);
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, matches.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); if (matches[active]) choose(matches[active]); }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
  };

  return (
    <div className={`phone-input${invalid ? ' is-invalid' : ''}`} ref={wrapRef}>
      <div className="phone-country">
        <button type="button" className="phone-country-btn" aria-haspopup="listbox" aria-expanded={open}
          aria-label={`Country code: ${c.name} +${c.dial}. Change country`} onClick={() => setOpen((o) => !o)}>
          <span className="phone-flag" aria-hidden="true">{c.flag}</span> +{c.dial} <span className="phone-caret" aria-hidden="true">&#9662;</span>
        </button>
        {open && (
          <div className="country-pop">
            <input ref={searchRef} type="search" className="country-search" placeholder="Search country or code" value={query}
              role="combobox" aria-expanded="true" aria-controls={listId} aria-label="Search country"
              aria-activedescendant={matches[active] ? `${listId}-${matches[active].iso}` : undefined}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} />
            <ul id={listId} role="listbox" className="country-list" ref={listRef} aria-label="Countries">
              {matches.length === 0 && <li className="country-empty">No matching country</li>}
              {matches.map((k, i) => (
                <li key={k.iso} id={`${listId}-${k.iso}`} role="option" aria-selected={k.iso === c.iso}
                  className={`${i === active ? 'active' : ''}${k.iso === c.iso ? ' selected' : ''}`}
                  onMouseDown={(e) => { e.preventDefault(); choose(k); }} onMouseEnter={() => setActive(i)}>
                  <span className="phone-flag" aria-hidden="true">{k.flag}</span>
                  <span className="country-name">{k.name}</span>
                  <span className="country-dial">+{k.dial}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        placeholder="Mobile number"
        value={national}
        onChange={(e) => onChange({ country: c.iso, national: normalizeNational(e.target.value, c.iso) })}
        aria-invalid={invalid ? 'true' : undefined}
        aria-describedby={describedBy}
      />
    </div>
  );
}
