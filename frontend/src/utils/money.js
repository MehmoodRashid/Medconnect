// PKR amounts from the medicine price endpoints (numbers or null).
export const pkr = (v) => (v === null || v === undefined ? '-' : `Rs ${Number(v).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`);
export const AVAILABILITY = { in_stock: 'In stock', out_of_stock: 'Out of stock', unknown: 'Availability unknown' };
