import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { formatDate } from '../utils/format.js';
import { pkr, AVAILABILITY } from '../utils/money.js';

// Price comparison for one product: vendors cheapest first, equivalent brands and other pack sizes.
export default function MedicineDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { setData(null); api(`/medicines/${id}`).then(setData).catch((e) => setError(e.message)); }, [id]);

  if (error) return <div className="card narrow"><div className="alert alert-error" role="alert">{error}</div><Link to="/medicines">Back to medicines</Link></div>;
  if (!data) return <p className="center-note">Loading...</p>;
  const m = data.medicine;
  return (
    <>
      <p className="small"><Link to="/medicines">&larr; All medicines</Link></p>
      <div className="card">
        <h2>{m.genericName}{m.brandName ? ` (${m.brandName})` : ''}</h2>
        <dl className="details">
          <dt>Strength / form</dt><dd>{[m.strength, m.dosageForm].filter(Boolean).join(' ') || '-'}</dd>
          <dt>Pack</dt><dd>{m.packSize || '-'}</dd>
          {m.manufacturer && (<><dt>Manufacturer</dt><dd>{m.manufacturer}</dd></>)}
          {m.category && (<><dt>Category</dt><dd>{m.category}</dd></>)}
        </dl>
        {m.prescriptionRequired && <div className="alert alert-warn">Prescription-only medicine. Do not take it without a doctor's prescription.</div>}
        <div className="notice notice-left">{data.disclaimer}</div>
      </div>

      <div className="card table-wrap">
        <h3>Vendor prices</h3>
        {data.prices.length === 0 ? <p className="muted">No vendor prices are listed for this product yet.</p> : (
          <table className="table">
            <thead><tr><th>Vendor</th><th>Price</th><th>Delivery</th><th>Total</th><th>Per unit</th><th>Availability</th><th>Updated</th></tr></thead>
            <tbody>
              {data.prices.map((p) => (
                <tr key={p.vendorId} className={p.lowestCurrent ? 'row-best' : undefined}>
                  <td>{p.website ? <a href={p.website} target="_blank" rel="noopener noreferrer">{p.vendorName}</a> : p.vendorName}
                    {p.lowestCurrent && <> <span className="badge badge-verified">Lowest current price</span></>}
                    {p.deliveryInfo && <div className="small muted">{p.deliveryInfo}</div>}</td>
                  <td>{pkr(p.listedPrice)}</td>
                  <td>{p.deliveryCharge === null ? '-' : pkr(p.deliveryCharge)}</td>
                  <td>{pkr(p.totalWithDelivery)}</td>
                  <td>{pkr(p.unitPrice)}</td>
                  <td>{AVAILABILITY[p.availability] || p.availability}</td>
                  <td>{formatDate(p.lastUpdated)}{p.possiblyOutdated && <div><span className="badge badge-warn">May be outdated</span></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="small muted">Prices older than {data.staleAfterDays} days are marked as possibly outdated. Amounts in {data.currency}.</p>
      </div>

      {(data.equivalents.length > 0 || data.otherPackSizes.length > 0) && (
        <div className="card">
          {data.equivalents.length > 0 && (<>
            <h3>Same medicine from other brands</h3>
            <p className="small muted">Same active ingredient, strength, form and pack size. Ask your doctor or pharmacist before switching brands.</p>
            <ul className="plain-list">{data.equivalents.map((e) => <li key={e.id}><Link to={`/medicines/${e.id}`}>{e.brandName || m.genericName}</Link> - from {pkr(e.lowestPrice)}</li>)}</ul>
          </>)}
          {data.otherPackSizes.length > 0 && (<>
            <h3>Other pack sizes</h3>
            <ul className="plain-list">{data.otherPackSizes.map((e) => <li key={e.id}><Link to={`/medicines/${e.id}`}>{e.brandName || m.genericName}, {e.packSize}</Link> - from {pkr(e.lowestPrice)}{e.unitPrice !== null && ` (${pkr(e.unitPrice)} per unit)`}</li>)}</ul>
          </>)}
        </div>
      )}
    </>
  );
}
