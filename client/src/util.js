export const STEPS = [
  ['enquiry', 'Enquiry'],
  ['confirmed', 'Confirmed'],
  ['picked', 'On trip'],
  ['returned', 'Returned'],
  ['closed', 'Closed'],
];
export const STATUS_LABEL = {
  enquiry: 'Enquiry', confirmed: 'Confirmed', picked: 'On trip', returned: 'Returned', closed: 'Closed', cancelled: 'Cancelled',
};

// Default WhatsApp messages. Owners can edit them in Settings (saved per business).
export const TEMPLATES = {
  confirm: ['Booking confirmed', 'Hi {name}, your {vehicle} is booked with {business} from {start} to {end}. Pickup: {pickup}. Please bring your original driving licence and one ID. Deposit: ₹{deposit}.'],
  pickup: ['Pickup reminder', 'Hi {name}, reminder: your {vehicle} pickup is at {start}, {pickup}. Please carry your driving licence. See you soon! – {business}'],
  ret: ['Return reminder', 'Hi {name}, your {vehicle} is due back at {end}. Please return it with the same fuel level. Need more time? Just reply here. – {business}'],
  refund: ['Deposit refunded', 'Hi {name}, thanks for returning the {vehicle}. Your deposit of ₹{refund} has been refunded. – {business}'],
  review: ['Review request', 'Thanks for riding with {business}, {name}! If you enjoyed the trip, could you leave us a quick Google review? It really helps a small local business: {review_link}'],
  season: ['Next season offer', 'Hi {name}, planning another Goa trip? {business} has fresh rates for the season. Reply with your dates and we will keep a vehicle ready for you.'],
};

// Labels for every kind of message in a booking's history (incl. forms sent through the Cloud API).
export const KIND_LABEL = {
  ...Object.fromEntries(Object.entries(TEMPLATES).map(([k, v]) => [k, v[0]])),
  verify: 'Licence details form',
  booking_form: 'Booking form',
};
export const VIA_LABEL = { link: '', app: 'sent from PingZest', auto: 'sent automatically' };

export const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
export const num = (n) => Number(n || 0).toLocaleString('en-IN');
export const fmt = (d) => new Date(d).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const hm = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const dm = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export const sameDay = (d, ref = new Date()) => new Date(d).toDateString() === ref.toDateString();
export const days = (a, b) => Math.max(1, Math.ceil((new Date(b) - new Date(a)) / 864e5));
export const at = (dayOffset, hour) => { const d = new Date(); d.setDate(d.getDate() + dayOffset); d.setHours(hour, 0, 0, 0); return d; };
export const toLocalInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };

export const waLink = (phone, text) => 'https://wa.me/' + String(phone || '').replace(/\D/g, '') + (text ? '?text=' + encodeURIComponent(text) : '');
// Accepts either a Google Place ID (ChIJ…) or a review link copied from the Business Profile (g.page/r/…/review).
export const reviewLink = (biz) => {
  const v = (biz?.placeId || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  return 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(v);
};
export const chatLink = (biz) => waLink(biz?.waPhone, 'Hi, I found you on Google. I need a car/bike from __ to __.');

export const template = (biz, kind) => biz?.templates?.[kind] || TEMPLATES[kind][1];

// Fill a message template for one booking (or a customer with no booking).
export function fillMessage(biz, kind, { customer, vehicle, booking }) {
  const vars = {
    name: (customer?.name || '').split(' ')[0],
    vehicle: vehicle?.name || 'vehicle',
    business: biz?.name || '',
    start: booking ? fmt(booking.startAt) : '',
    end: booking ? fmt(booking.endAt) : '',
    pickup: booking?.pickupPoint || '',
    deposit: num(booking?.deposit),
    refund: num(booking?.ret?.refund ?? booking?.deposit),
    review_link: reviewLink(biz) || '(add your Google Place ID in settings)',
  };
  return template(biz, kind).replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
}

// Shrink a camera photo to ~480px JPEG before upload (keeps MongoDB small, works on slow data).
export function compressImage(file, maxSide = 480, quality = 0.6) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => resolve(b), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

// Do two bookings' time ranges overlap?
export const overlaps = (aStart, aEnd, bStart, bEnd) => new Date(aStart) < new Date(bEnd) && new Date(bStart) < new Date(aEnd);

// Bookings that hold a vehicle during a time range (ignores closed/cancelled and the booking being edited).
export function clashes(bookings, vehicleId, startAt, endAt, exceptId) {
  return bookings.filter((b) => b.vehicleId === vehicleId && b.id !== exceptId
    && ['enquiry', 'confirmed', 'picked'].includes(b.status)
    && overlaps(b.startAt, b.endAt, startAt, endAt));
}

// Which WhatsApp message makes sense next for this booking, if any.
export function suggestedMessage(b, sent) {
  const hoursTo = (d) => (new Date(d) - Date.now()) / 36e5;
  if (b.status === 'confirmed') {
    if (!sent.has('confirm')) return 'confirm';
    if (hoursTo(b.startAt) < 36 && !sent.has('pickup')) return 'pickup';
  }
  if (b.status === 'picked' && hoursTo(b.endAt) < 24 && !sent.has('ret')) return 'ret';
  if (b.status === 'returned' && !sent.has('refund') && (b.ret?.refund ?? 0) > 0) return 'refund';
  return null;
}

export const matches = (q, ...fields) => {
  const s = q.trim().toLowerCase();
  return !s || fields.some((f) => String(f || '').toLowerCase().includes(s));
};
