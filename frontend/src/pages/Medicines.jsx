import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { pkr } from '../utils/money.js';

// Browse medicines and see the lowest listed price. Information only - no dosage advice.
export default function Medicines() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (category) params.set('category', category);
      setError('');
      api(`/medicines?${params}`).then(setData).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [q, category]);

  return (
    <>
      <h1>Medicines and prices</h1>
      {data && <div className="notice notice-left">{data.disclaimer}</div>}
      <div className="card filters">
        <div className="grid2">
          <div className="field"><label htmlFor="med-q">Search by generic or brand name</label><input id="med-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Paracetamol" /></div>
          <div className="field"><label htmlFor="med-cat">Category</label>
            <select id="med-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {(data?.categories || []).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!data && !error && <p>Loading...</p>}
      {data && data.medicines.length === 0 && <div className="card"><p className="muted">No medicines match your search.</p></div>}
      {data && data.medicines.length > 0 && (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>Medicine</th><th>Strength / form</th><th>Pack</th><th>Lowest price</th><th>Vendors</th><th /></tr></thead>
            <tbody>
              {data.medicines.map((m) => (
                <tr key={m.id}>
                  <td><strong>{m.genericName}</strong>{m.brandName && <div className="small muted">{m.brandName}</div>}{m.prescriptionRequired && <span className="badge badge-warn">Prescription only</span>}</td>
                  <td>{[m.strength, m.dosageForm].filter(Boolean).join(' ')}</td>
                  <td>{m.packSize || '-'}</td>
                  <td>{pkr(m.lowestPrice)}</td>
                  <td>{m.vendorCount}</td>
                  <td><Link to={`/medicines/${m.id}`}>Compare prices</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
