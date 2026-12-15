// /api/medicines/*  - browse medicines and compare vendor prices (any logged-in user).
// Information only: no dosage or treatment advice is stored or shown. Products are compared only
// when they are equivalent: same generic name (active ingredient), strength, form and pack size.
const express = require('express');
const pool = require('../config/db');
const env = require('../config/env');
const { authenticate } = require('../middleware/auth');
const { route } = require('../utils/route');
const { positiveInt } = require('../utils/doctorValidators');

const router = express.Router();
router.use(authenticate);

const DISCLAIMER = 'Prices are for information only and may be out of date - confirm with the pharmacy. MedConnect does not recommend medicines or doses. Ask a doctor or pharmacist before taking any medicine, and never take prescription-only medicines without a prescription.';
const n = (v) => (v === null || v === undefined ? null : Number(v));

// GET /api/medicines?q=&category=
router.get('/', route(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().slice(0, 100) : '';
  const where = [];
  const params = [];
  if (q) { where.push('(m.generic_name LIKE ? OR m.brand_name LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
  if (category) { where.push('m.category = ?'); params.push(category); }
  const [rows] = await pool.query(
    `SELECT m.id, m.generic_name AS genericName, m.brand_name AS brandName, m.category, m.strength,
            m.dosage_form AS dosageForm, m.pack_size AS packSize, m.prescription_required AS prescriptionRequired,
            (SELECT MIN(mp.listed_price) FROM medicine_prices mp WHERE mp.medicine_id = m.id AND mp.listed_price IS NOT NULL AND mp.availability <> 'out_of_stock') AS lowestPrice,
            (SELECT COUNT(*) FROM medicine_prices mp WHERE mp.medicine_id = m.id) AS vendorCount
       FROM medicines m
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY m.generic_name, m.strength, m.brand_name LIMIT 300`,
    params
  );
  const [cats] = await pool.query('SELECT DISTINCT category FROM medicines WHERE category IS NOT NULL ORDER BY category');
  res.json({
    medicines: rows.map((r) => ({ ...r, prescriptionRequired: Boolean(Number(r.prescriptionRequired)), lowestPrice: n(r.lowestPrice), vendorCount: Number(r.vendorCount) || 0 })),
    categories: cats.map((c) => c.category),
    disclaimer: DISCLAIMER,
  });
}));

// GET /api/medicines/:id   one product, its vendor prices, equivalent brands and other pack sizes
router.get('/:id', route(async (req, res) => {
  const id = positiveInt(req.params.id);
  const [[m]] = await pool.query(
    `SELECT id, generic_name AS genericName, brand_name AS brandName, category, strength, dosage_form AS dosageForm,
            pack_size AS packSize, pack_quantity AS packQuantity, manufacturer, prescription_required AS prescriptionRequired
       FROM medicines WHERE id = ?`,
    [id || 0]
  );
  if (!m) return res.status(404).json({ message: 'Medicine not found.' });
  m.prescriptionRequired = Boolean(Number(m.prescriptionRequired));

  const [prices] = await pool.query(
    `SELECT v.id AS vendorId, v.name AS vendorName, v.website, v.contact_info AS contactInfo, v.delivery_info AS deliveryInfo,
            mp.listed_price AS listedPrice, mp.delivery_charge AS deliveryCharge, mp.availability, mp.data_source AS dataSource,
            mp.last_updated AS lastUpdated, DATEDIFF(CURDATE(), mp.last_updated) AS daysOld
       FROM medicine_prices mp JOIN vendors v ON v.id = mp.vendor_id
      WHERE mp.medicine_id = ?`,
    [m.id]
  );
  const rows = prices.map((p) => {
    const price = n(p.listedPrice);
    const delivery = n(p.deliveryCharge);
    return {
      ...p,
      listedPrice: price,
      deliveryCharge: delivery,
      totalWithDelivery: price === null ? null : Math.round((price + (delivery || 0)) * 100) / 100,
      unitPrice: price !== null && m.packQuantity ? Math.round((price / m.packQuantity) * 100) / 100 : null,
      daysOld: Number(p.daysOld),
      possiblyOutdated: Number(p.daysOld) > env.priceStaleDays,
    };
  });
  // Cheapest first among usable prices; unavailable/unknown prices go last.
  const usable = (p) => p.listedPrice !== null && p.availability !== 'out_of_stock';
  rows.sort((a, b) => (usable(b) - usable(a)) || ((a.totalWithDelivery ?? Infinity) - (b.totalWithDelivery ?? Infinity)) || a.vendorName.localeCompare(b.vendorName));
  const best = rows.find((p) => usable(p) && !p.possiblyOutdated);
  if (best) best.lowestCurrent = true;

  // Equivalent products from other brands (same ingredient, strength, form, pack) and other pack sizes.
  const [related] = await pool.query(
    `SELECT m.id, m.brand_name AS brandName, m.pack_size AS packSize, m.pack_quantity AS packQuantity,
            (m.pack_size <=> ?) AS samePack,
            (SELECT MIN(mp.listed_price) FROM medicine_prices mp WHERE mp.medicine_id = m.id AND mp.listed_price IS NOT NULL AND mp.availability <> 'out_of_stock') AS lowestPrice
       FROM medicines m
      WHERE m.id <> ? AND m.generic_name = ? AND m.strength <=> ? AND m.dosage_form <=> ?
      ORDER BY m.pack_quantity, m.brand_name`,
    [m.packSize, m.id, m.genericName, m.strength, m.dosageForm]
  );
  const rel = related.map((r) => {
    const low = n(r.lowestPrice);
    return { id: r.id, brandName: r.brandName, packSize: r.packSize, lowestPrice: low, unitPrice: low !== null && r.packQuantity ? Math.round((low / r.packQuantity) * 100) / 100 : null, samePack: Boolean(Number(r.samePack)) };
  });

  res.json({
    medicine: m,
    prices: rows,
    equivalents: rel.filter((r) => r.samePack),
    otherPackSizes: rel.filter((r) => !r.samePack),
    staleAfterDays: env.priceStaleDays,
    currency: 'PKR',
    disclaimer: DISCLAIMER,
  });
}));

module.exports = router;
