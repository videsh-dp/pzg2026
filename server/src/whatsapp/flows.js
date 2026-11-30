// WhatsApp Flows (forms inside WhatsApp): Flow JSON, endpoint encryption, and the booking quote.
// Pure: no database, no network. Unit-tested in server/test/flows.test.js.
import crypto from 'node:crypto';
import { dayIST, fmtIST, TZ } from './messages.js';

export const FLOW_JSON_VERSION = '6.0';

// Published flows can't be edited, so a changed form gets a new name (bump the suffix).
export const FLOW_DEFS = {
  booking: { name: 'pingzest_booking_v1', categories: ['APPOINTMENT_BOOKING'], firstScreen: 'BOOKING', cta: 'Check prices' },
  verify: { name: 'pingzest_licence_v1', categories: ['OTHER'], firstScreen: 'VERIFY', cta: 'Share licence' },
};

// ───────────── Endpoint encryption (Meta's data_exchange protocol) ─────────────
// Request:  RSA-OAEP(SHA-256) wraps a 128-bit AES key; the body is AES-GCM with a 16-byte tag appended.
// Response: AES-GCM with the same key and the request IV with every bit flipped; base64 text.

export function decryptFlowRequest(body, privateKey) {
  const aesKey = crypto.privateDecrypt(
    { key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(body.encrypted_aes_key, 'base64')
  );
  const iv = Buffer.from(body.initial_vector, 'base64');
  const data = Buffer.from(body.encrypted_flow_data, 'base64');
  const d = crypto.createDecipheriv(`aes-${aesKey.length * 8}-gcm`, aesKey, iv);
  d.setAuthTag(data.subarray(-16));
  const json = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]).toString('utf8');
  return { request: JSON.parse(json), aesKey, iv };
}

export function encryptFlowResponse(response, aesKey, iv) {
  const flipped = Buffer.from(iv.map((b) => ~b & 0xff));
  const c = crypto.createCipheriv(`aes-${aesKey.length * 8}-gcm`, aesKey, flipped);
  return Buffer.concat([c.update(JSON.stringify(response), 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}

// ───────────── Dates and times (customers pick IST dates and hourly slots) ─────────────

export const todayIST = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now); // YYYY-MM-DD

export const TIME_SLOTS = Array.from({ length: 15 }, (_, i) => {
  const h = i + 7; // 7 am – 9 pm
  return { id: `${String(h).padStart(2, '0')}:00`, title: `${h % 12 || 12}:00 ${h < 12 ? 'am' : 'pm'}` };
});

// "2026-12-01" + "10:00" → Date at 10:00 IST. Accepts a date as "YYYY-MM-DD" or epoch milliseconds (older Flow versions).
export function istDate(date, time) {
  let ymd = String(date ?? '');
  if (/^\d{10,}$/.test(ymd)) ymd = todayIST(new Date(Number(ymd)));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !/^\d{2}:\d{2}$/.test(String(time ?? ''))) return null;
  const d = new Date(`${ymd}T${time}:00+05:30`);
  return isNaN(d) ? null : d;
}

export const TYPE_LABEL = { car: 'Car', bike: 'Bike / scooter' };

// ───────────── Booking quote ─────────────

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const days = (a, b) => Math.max(1, Math.ceil((b - a) / 864e5));
const overlaps = (aS, aE, bS, bE) => new Date(aS) < new Date(bE) && new Date(bS) < new Date(aE);

// Check what the customer entered on the BOOKING screen. Returns { error } or { startAt, endAt }.
export function readBookingForm(f, now = new Date()) {
  const startAt = istDate(f.start_date, f.start_time);
  const endAt = istDate(f.end_date, f.end_time);
  if (!startAt || !endAt) return { error: 'Please choose pickup and return dates and times.' };
  if (startAt < new Date(+now - 36e5)) return { error: 'Pickup time has already passed. Please choose a later time.' };
  if (endAt <= startAt) return { error: 'Return must be after pickup.' };
  if (endAt - startAt > 60 * 864e5) return { error: 'For trips over 60 days, please message us directly.' };
  return { startAt, endAt };
}

// Vehicles of the chosen type that are free for the whole trip, with prices.
//   vehicles: active vehicles of the business; bookings: its open bookings (enquiry/confirmed/picked)
export function buildQuote({ vehicles, bookings, type, startAt, endAt }) {
  const n = days(+startAt, +endAt);
  const free = vehicles
    .filter((v) => v.active !== false && (!type || v.type === type))
    .filter((v) => !bookings.some((b) => String(b.vehicleId) === String(v._id ?? v.id)
      && ['enquiry', 'confirmed', 'picked'].includes(b.status) && overlaps(b.startAt, b.endAt, startAt, endAt)))
    .sort((a, b) => a.dailyRate - b.dailyRate);
  const period = `${fmtIST(startAt)} → ${fmtIST(endAt)} · ${n} day${n > 1 ? 's' : ''}`;
  const options = free.slice(0, 19).map((v) => ({
    id: String(v._id ?? v.id),
    title: v.name.slice(0, 30),
    description: `${inr(v.dailyRate)}/day · ${inr(v.dailyRate * n)} total`,
  }));
  options.push({
    id: 'any',
    title: free.length ? 'Any of these is fine' : 'Suggest something for me',
    description: free.length ? 'We will pick the best one for you' : 'Nothing free for these exact times',
  });
  const summary = free.length
    ? `${period}\n\nPrices for the whole trip. Pick one and we will confirm on WhatsApp.`
    : `${period}\n\nSorry, no ${TYPE_LABEL[type]?.toLowerCase() || 'vehicle'} is free for these exact times. Send the request anyway and we will suggest options.`;
  return { days: n, free, options, summary };
}

export const shortPeriod = (startAt, endAt) => `${dayIST(startAt)} → ${dayIST(endAt)}`;

// ───────────── Flow JSON ─────────────

const items = (example) => ({
  type: 'array',
  items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' } } },
  __example__: example,
});
const str = (example) => ({ type: 'string', __example__: example });

export function bookingFlowJson() {
  return {
    version: FLOW_JSON_VERSION,
    data_api_version: '3.0',
    routing_model: { BOOKING: ['QUOTE'], QUOTE: [] },
    screens: [
      {
        id: 'BOOKING',
        title: 'Check prices',
        data: {
          business: str('Akshay Rentals'),
          min_date: str('2026-12-01'),
          types: items([{ id: 'car', title: 'Car' }]),
          times: items([{ id: '10:00', title: '10:00 am' }]),
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            { type: 'TextSubheading', text: '${data.business}' },
            {
              type: 'Form',
              name: 'booking',
              children: [
                { type: 'DatePicker', name: 'start_date', label: 'Pickup date', 'min-date': '${data.min_date}', required: true },
                { type: 'Dropdown', name: 'start_time', label: 'Pickup time', 'data-source': '${data.times}', required: true },
                { type: 'DatePicker', name: 'end_date', label: 'Return date', 'min-date': '${data.min_date}', required: true },
                { type: 'Dropdown', name: 'end_time', label: 'Return time', 'data-source': '${data.times}', required: true },
                { type: 'RadioButtonsGroup', name: 'vehicle_type', label: 'Vehicle', 'data-source': '${data.types}', required: true },
                { type: 'TextInput', name: 'pickup_point', label: 'Pickup point (hotel or area)', 'input-type': 'text', required: false },
                {
                  type: 'Footer',
                  label: 'See prices',
                  'on-click-action': {
                    name: 'data_exchange',
                    payload: {
                      start_date: '${form.start_date}', start_time: '${form.start_time}',
                      end_date: '${form.end_date}', end_time: '${form.end_time}',
                      vehicle_type: '${form.vehicle_type}', pickup_point: '${form.pickup_point}',
                    },
                  },
                },
              ],
            },
          ],
        },
      },
      {
        id: 'QUOTE',
        title: 'Prices',
        terminal: true,
        success: true,
        data: {
          summary: str('Mon, 1 Dec, 10:00 am → Thu, 4 Dec, 10:00 am · 3 days'),
          vehicles: items([{ id: 'any', title: 'Maruti Swift', description: '₹1,800/day · ₹5,400 total' }]),
          start_at: str('2026-12-01T04:30:00.000Z'),
          end_at: str('2026-12-04T04:30:00.000Z'),
          pickup_point: str('Calangute'),
          vehicle_type: str('car'),
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            { type: 'TextBody', text: '${data.summary}' },
            {
              type: 'Form',
              name: 'quote',
              children: [
                { type: 'RadioButtonsGroup', name: 'vehicle', label: 'Choose a vehicle', 'data-source': '${data.vehicles}', required: true },
                { type: 'TextInput', name: 'name', label: 'Your name', 'input-type': 'text', required: true },
                { type: 'OptIn', name: 'offers', label: 'Send me offers for my next Goa trip', required: false },
                {
                  type: 'Footer',
                  label: 'Send booking request',
                  'on-click-action': {
                    name: 'complete',
                    payload: {
                      form: 'booking', vehicle: '${form.vehicle}', name: '${form.name}', offers: '${form.offers}',
                      start_at: '${data.start_at}', end_at: '${data.end_at}',
                      pickup_point: '${data.pickup_point}', vehicle_type: '${data.vehicle_type}',
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    ],
  };
}

export function verifyFlowJson() {
  return {
    version: FLOW_JSON_VERSION,
    data_api_version: '3.0',
    routing_model: { VERIFY: [] },
    screens: [
      {
        id: 'VERIFY',
        title: 'Licence details',
        terminal: true,
        success: true,
        data: {
          summary: str('Maruti Swift · Mon, 1 Dec → Thu, 4 Dec'),
          consent: str('Akshay Rentals keeps these details until 30 days after your trip, as Goa rental rules require. Show the original licence at pickup.'),
          min_date: str('2026-12-01'),
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            { type: 'TextBody', text: '${data.summary}' },
            {
              type: 'Form',
              name: 'licence',
              children: [
                { type: 'TextInput', name: 'lic_name', label: 'Name as on licence', 'input-type': 'text', required: true },
                { type: 'TextInput', name: 'lic_no', label: 'Driving licence number', 'input-type': 'text', required: true, 'helper-text': 'e.g. GA0720190012345' },
                { type: 'DatePicker', name: 'lic_expiry', label: 'Valid until', 'min-date': '${data.min_date}', required: true },
                { type: 'TextCaption', text: '${data.consent}' },
                { type: 'OptIn', name: 'consent', label: 'I agree', required: true },
                {
                  type: 'Footer',
                  label: 'Submit',
                  'on-click-action': {
                    name: 'data_exchange',
                    payload: { lic_name: '${form.lic_name}', lic_no: '${form.lic_no}', lic_expiry: '${form.lic_expiry}', consent: '${form.consent}' },
                  },
                },
              ],
            },
          ],
        },
      },
    ],
  };
}

export const flowJson = (kind) => (kind === 'booking' ? bookingFlowJson() : verifyFlowJson());

// Check the licence form. Returns { error } or the cleaned details.
export function readLicenceForm(f, booking) {
  const licName = String(f.lic_name || '').trim().slice(0, 80);
  const licNo = String(f.lic_no || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  const expiry = istDate(f.lic_expiry, '23:59');
  if (!f.consent || f.consent === 'false') return { error: 'Please tick "I agree" to share your details.' };
  if (licName.length < 2) return { error: 'Enter your name as written on the licence.' };
  if (licNo.length < 8) return { error: 'Enter the full driving licence number.' };
  if (!expiry) return { error: 'Choose the date your licence is valid until.' };
  if (booking && expiry < new Date(booking.endAt)) return { error: 'Your licence expires before the trip ends. Please message us.' };
  return { licName, licNo, licExpiry: expiry };
}
