// Phone numbers are stored as digits with country code (India default), as wa.me expects.
export function normPhone(input) {
  let p = String(input || '').replace(/\D/g, '');
  if (p.length === 10) p = '91' + p;
  if (p.length === 11 && p.startsWith('0')) p = '91' + p.slice(1);
  return p;
}

export const httpError = (status, message) => Object.assign(new Error(message), { status });

export const daysBetween = (a, b) => Math.max(1, Math.ceil((new Date(b) - new Date(a)) / 864e5));

// Copy only allowed keys from an object.
export const pick = (obj, keys) =>
  Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]));

export const SAMPLE_FLEET = [
  { name: 'Maruti Swift', regNo: 'GA-04-X-1123', type: 'car', dailyRate: 1800 },
  { name: 'Maruti Baleno', regNo: 'GA-04-Y-2231', type: 'car', dailyRate: 2000 },
  { name: 'Toyota Innova Crysta', regNo: 'GA-07-T-0907', type: 'car', dailyRate: 3500 },
  { name: 'Honda Activa 6G', regNo: 'GA-04-B-5521', type: 'bike', dailyRate: 400 },
  { name: 'TVS Jupiter', regNo: 'GA-04-B-6618', type: 'bike', dailyRate: 400 },
  { name: 'Royal Enfield Classic 350', regNo: 'GA-04-C-7702', type: 'bike', dailyRate: 1000 },
];
