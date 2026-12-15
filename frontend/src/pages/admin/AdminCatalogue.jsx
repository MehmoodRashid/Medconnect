import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import Field from '../../components/Field.jsx';
import { formatDate } from '../../utils/format.js';
import { AVAILABILITY } from '../../utils/money.js';

const EMPTY_MED = { genericName: '', brandName: '', category: '', strength: '', dosageForm: '', packSize: '', packQuantity: '', manufacturer: '', prescriptionRequired: false };
const EMPTY_VENDOR = { name: '', website: '', contactInfo: '', deliveryInfo: '' };
const toForm = (obj, empty) => Object.fromEntries(Object.keys(empty).map((k) => [k, obj[k] ?? empty[k]]));

// Admin: medicines, vendors and each vendor's price for a medicine.
// Product facts and prices only - no dosage or treatment information is stored.
export default function AdminCatalogue() {
  const [tab, setTab] = useState('medicines');
  const [meds, setMeds] = useState(null);
  const [vendors, setVendors] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [medForm, setMedForm] = useState(null); // { id?, ...fields }
  const [vendorForm, setVendorForm] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [pricesFor, setPricesFor] = useState(null); // medicine detail with prices
  const [priceEdit, setPriceEdit] = useState({});
  const [busy, setBusy] = useState(false);

  const loadMeds = () => api('/admin/medicines').then((d) => setMeds(d.medicines)).catch((e) => setError(e.message));
  const loadVendors = () => api('/admin/vendors').then((d) => setVendors(d.vendors)).catch((e) => setError(e.message));
  useEffect(() => { loadMeds(); loadVendors(); }, []);

  const save = async (kind) => {
    const isMed = kind === 'medicine';
    const form = isMed ? medForm : vendorForm;
    setBusy(true); setFormErrors({}); setNotice({ type: '', text: '' });
    try {
      const path = isMed ? '/admin/medicines' : '/admin/vendors';
      const body = isMed ? { ...form, packQuantity: form.packQuantity === '' ? null : Number(form.packQuantity) } : form;
      await api(form.id ? `${path}/${form.id}` : path, { method: form.id ? 'PUT' : 'POST', body });
      setNotice({ type: 'success', text: `${isMed ? 'Medicine' : 'Vendor'} saved.` });
      if (isMed) { setMedForm(null); loadMeds(); } else { setVendorForm(null); loadVendors(); }
    } catch (e) { setFormErrors(e.fieldErrors || {}); setNotice({ type: 'error', text: e.message }); }
    finally { setBusy(false); }
  };

  const openPrices = async (m, keepNotice = false) => {
    if (!keepNotice) setNotice({ type: '', text: '' });
    try {
      const d = await api(`/medicines/${m.id}`);
      setPricesFor(d);
      const byVendor = Object.fromEntries(d.prices.map((p) => [p.vendorId, p]));
      setPriceEdit(Object.fromEntries((vendors || []).map((v) => {
        const p = byVendor[v.id];
        return [v.id, { listed: Boolean(p), listedPrice: p?.listedPrice ?? '', deliveryCharge: p?.deliveryCharge ?? '', availability: p?.availability || 'unknown', lastUpdated: p?.lastUpdated || null }];
      })));
    } catch (e) { setNotice({ type: 'error', text: e.message }); }
  };
  const savePrice = async (vendorId) => {
    const p = priceEdit[vendorId];
    setBusy(true); setNotice({ type: '', text: '' });
    try {
      await api(`/admin/medicines/${pricesFor.medicine.id}/prices/${vendorId}`, { method: 'PUT', body: { listedPrice: p.listedPrice === '' ? null : Number(p.listedPrice), deliveryCharge: p.deliveryCharge === '' ? null : Number(p.deliveryCharge), availability: p.availability } });
      await openPrices(pricesFor.medicine, true); loadMeds(); loadVendors();
      setNotice({ type: 'success', text: 'Price saved (dated today).' });
    } catch (e) { setNotice({ type: 'error', text: Object.values(e.fieldErrors || {})[0] || e.message }); }
    finally { setBusy(false); }
  };
  const removePrice = async (vendorId) => {
    setBusy(true);
    try {
      await api(`/admin/medicines/${pricesFor.medicine.id}/prices/${vendorId}`, { method: 'DELETE' });
      await openPrices(pricesFor.medicine, true); loadMeds(); loadVendors();
      setNotice({ type: 'success', text: 'Price removed.' });
    } catch (e) { setNotice({ type: 'error', text: e.message }); }
    finally { setBusy(false); }
  };

  const input = (form, setForm, key, label, extra = {}) => (
    <Field label={label} name={`c-${key}`} error={formErrors[key]}>
      <input id={`c-${key}`} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...extra} />
    </Field>
  );

  return (
    <>
      <h1>Medicine catalogue</h1>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'medicines'} className={`tab${tab === 'medicines' ? ' active' : ''}`} onClick={() => setTab('medicines')}>Medicines and prices</button>
        <button role="tab" aria-selected={tab === 'vendors'} className={`tab${tab === 'vendors' ? ' active' : ''}`} onClick={() => setTab('vendors')}>Vendors</button>
      </div>
      {notice.text && <div className={`alert alert-${notice.type}`} role="alert">{notice.text}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {tab === 'medicines' && (<>
        {medForm ? (
          <div className="card">
            <h3>{medForm.id ? 'Edit medicine' : 'New medicine'}</h3>
            <form onSubmit={(e) => { e.preventDefault(); save('medicine'); }} noValidate>
              <div className="grid2">{input(medForm, setMedForm, 'genericName', 'Generic name (active ingredient)')}{input(medForm, setMedForm, 'brandName', 'Brand name (optional)')}</div>
              <div className="grid3">{input(medForm, setMedForm, 'strength', 'Strength, e.g. 500 mg')}{input(medForm, setMedForm, 'dosageForm', 'Form, e.g. Tablet')}{input(medForm, setMedForm, 'category', 'Category')}</div>
              <div className="grid3">{input(medForm, setMedForm, 'packSize', 'Pack size, e.g. 20 tablets')}{input(medForm, setMedForm, 'packQuantity', 'Units per pack', { type: 'number', min: 1 })}{input(medForm, setMedForm, 'manufacturer', 'Manufacturer')}</div>
              <label className="check-inline"><input type="checkbox" checked={medForm.prescriptionRequired} onChange={(e) => setMedForm({ ...medForm, prescriptionRequired: e.target.checked })} /> Prescription required</label>
              <div className="actions"><button className="btn" disabled={busy}>Save</button><button type="button" className="btn btn-outline" onClick={() => { setMedForm(null); setFormErrors({}); }}>Cancel</button></div>
            </form>
          </div>
        ) : <p><button className="btn btn-sm" onClick={() => { setMedForm({ ...EMPTY_MED }); setPricesFor(null); }}>Add medicine</button></p>}

        {pricesFor && (
          <div className="card table-wrap">
            <div className="card-head"><h3>Prices: {pricesFor.medicine.genericName} {pricesFor.medicine.strength} {pricesFor.medicine.brandName ? `(${pricesFor.medicine.brandName})` : ''}</h3><button className="link-btn" onClick={() => setPricesFor(null)}>Close</button></div>
            <p className="small muted">Saving a price records it as vendor-provided data, dated today.</p>
            <table className="table">
              <thead><tr><th>Vendor</th><th>Price (PKR)</th><th>Delivery (PKR)</th><th>Availability</th><th>Last updated</th><th /></tr></thead>
              <tbody>
                {(vendors || []).map((v) => {
                  const p = priceEdit[v.id] || {};
                  const setP = (k, val) => setPriceEdit({ ...priceEdit, [v.id]: { ...p, [k]: val } });
                  return (
                    <tr key={v.id}>
                      <td>{v.name}</td>
                      <td><input aria-label={`Price at ${v.name}`} type="number" min="0" step="0.01" value={p.listedPrice} onChange={(e) => setP('listedPrice', e.target.value)} /></td>
                      <td><input aria-label={`Delivery at ${v.name}`} type="number" min="0" step="0.01" value={p.deliveryCharge} onChange={(e) => setP('deliveryCharge', e.target.value)} /></td>
                      <td><select aria-label={`Availability at ${v.name}`} value={p.availability} onChange={(e) => setP('availability', e.target.value)}>{Object.entries(AVAILABILITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
                      <td>{p.listed ? formatDate(p.lastUpdated) : <span className="muted">Not listed</span>}</td>
                      <td className="actions nowrap"><button className="btn btn-sm" disabled={busy} onClick={() => savePrice(v.id)}>Save</button>{p.listed && <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => removePrice(v.id)}>Remove</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!meds ? <p>Loading...</p> : (
          <div className="card table-wrap">
            <table className="table">
              <thead><tr><th>Medicine</th><th>Strength / form</th><th>Pack</th><th>Rx</th><th>Prices</th><th /></tr></thead>
              <tbody>
                {meds.length === 0 && <tr><td colSpan="6" className="muted">No medicines yet.</td></tr>}
                {meds.map((m) => (
                  <tr key={m.id}>
                    <td><strong>{m.genericName}</strong>{m.brandName && <div className="small muted">{m.brandName}</div>}</td>
                    <td>{[m.strength, m.dosageForm].filter(Boolean).join(' ')}</td>
                    <td>{m.packSize || '-'}</td>
                    <td>{m.prescriptionRequired ? 'Yes' : 'No'}</td>
                    <td>{m.priceCount}</td>
                    <td className="actions"><button className="btn btn-outline btn-sm" onClick={() => { setMedForm({ id: m.id, ...toForm(m, EMPTY_MED) }); setFormErrors({}); }}>Edit</button><button className="btn btn-sm" onClick={() => { setMedForm(null); openPrices(m); }}>Prices</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </>)}

      {tab === 'vendors' && (<>
        {vendorForm ? (
          <div className="card narrow">
            <h3>{vendorForm.id ? 'Edit vendor' : 'New vendor'}</h3>
            <form onSubmit={(e) => { e.preventDefault(); save('vendor'); }} noValidate>
              {input(vendorForm, setVendorForm, 'name', 'Name')}
              {input(vendorForm, setVendorForm, 'website', 'Website (https://...)')}
              {input(vendorForm, setVendorForm, 'contactInfo', 'Contact')}
              {input(vendorForm, setVendorForm, 'deliveryInfo', 'Delivery information')}
              <div className="actions"><button className="btn" disabled={busy}>Save</button><button type="button" className="btn btn-outline" onClick={() => { setVendorForm(null); setFormErrors({}); }}>Cancel</button></div>
            </form>
          </div>
        ) : <p><button className="btn btn-sm" onClick={() => setVendorForm({ ...EMPTY_VENDOR })}>Add vendor</button></p>}
        {!vendors ? <p>Loading...</p> : (
          <div className="card table-wrap">
            <table className="table">
              <thead><tr><th>Vendor</th><th>Website</th><th>Delivery</th><th>Prices listed</th><th /></tr></thead>
              <tbody>
                {vendors.map((v) => (
                  <tr key={v.id}>
                    <td><strong>{v.name}</strong>{v.contactInfo && <div className="small muted">{v.contactInfo}</div>}</td>
                    <td>{v.website ? <a href={v.website} target="_blank" rel="noopener noreferrer">{v.website}</a> : '-'}</td>
                    <td>{v.deliveryInfo || '-'}</td>
                    <td>{v.priceCount}</td>
                    <td><button className="btn btn-outline btn-sm" onClick={() => { setVendorForm({ id: v.id, ...toForm(v, EMPTY_VENDOR) }); setFormErrors({}); }}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </>)}
    </>
  );
}
