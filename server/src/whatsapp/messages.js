// Booking message wording: the owner's own wording (free-form text, inside the 24h window) and the
// fixed Meta templates (needed outside the window). Pure: no database, no network.

export const TZ = 'Asia/Kolkata';

// Same defaults as client/src/util.js TEMPLATES. Owners edit them in Settings → WhatsApp message wording.
export const DEFAULT_TEXTS = {
  confirm: 'Hi {name}, your {vehicle} is booked with {business} from {start} to {end}. Pickup: {pickup}. Please bring your original driving licence and one ID. Deposit: ₹{deposit}.',
  pickup: 'Hi {name}, reminder: your {vehicle} pickup is at {start}, {pickup}. Please carry your driving licence. See you soon! – {business}',
  ret: 'Hi {name}, your {vehicle} is due back at {end}. Please return it with the same fuel level. Need more time? Just reply here. – {business}',
  refund: 'Hi {name}, thanks for returning the {vehicle}. Your deposit of ₹{refund} has been refunded. – {business}',
  review: 'Thanks for riding with {business}, {name}! If you enjoyed the trip, could you leave us a quick Google review? It really helps a small local business: {review_link}',
  verify: 'Hi {name}, to save time at pickup, please share your driving licence details here. It takes one minute.',
};

export const fmtIST = (d) => new Date(d).toLocaleString('en-IN', {
  weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: TZ,
});
export const dayIST = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });
const num = (n) => Number(n || 0).toLocaleString('en-IN');

// Accepts a Google Place ID (ChIJ…) or a review link copied from the Business Profile.
export function reviewLink(biz) {
  const v = String(biz?.placeId || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  return 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(v);
}

export function messageVars({ business, customer, vehicle, booking }) {
  return {
    name: String(customer?.name || '').replace(/^\+\d+$/, '').split(' ')[0] || 'there',
    vehicle: vehicle?.name || 'vehicle',
    business: business?.name || '',
    start: booking ? fmtIST(booking.startAt) : '',
    end: booking ? fmtIST(booking.endAt) : '',
    startDay: booking ? dayIST(booking.startAt) : '',
    pickup: booking?.pickupPoint || 'our shop',
    deposit: num(booking?.deposit),
    refund: num(booking?.ret?.refund ?? booking?.deposit),
    review_link: reviewLink(business),
  };
}

export function fillText(kind, ctx) {
  const tpl = ctx.business?.templates?.[kind] || DEFAULT_TEXTS[kind] || '';
  const vars = messageVars(ctx);
  return tpl.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
}

// Meta template parameters: no newlines or tabs, no 4+ spaces in a row, never empty.
export const cleanParam = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || '-';

// PingZest's standard templates, created on each business's WhatsApp account by "Set up" in Settings.
// Meta rejects a body that starts or ends with a variable, so every body ends with plain words.
export const META_TEMPLATES = {
  confirm: {
    name: 'pz_booking_confirmed',
    body: 'Hi {{1}}, your booking with {{2}} is confirmed.\n\nVehicle: {{3}}\nPickup: {{4}} at {{5}}\nReturn: {{6}}\nDeposit: ₹{{7}}\n\nPlease bring your original driving licence and one photo ID.',
    params: (v) => [v.name, v.business, v.vehicle, v.start, v.pickup, v.end, v.deposit],
    example: ['Rahul', 'Akshay Rentals', 'Maruti Swift', 'Mon, 1 Dec, 10:00 am', 'Sanquelim bus stand', 'Thu, 4 Dec, 10:00 am', '3,000'],
  },
  pickup: {
    name: 'pz_pickup_reminder',
    body: 'Hi {{1}}, a reminder from {{2}}: your {{3}} pickup is at {{4}}, {{5}}.\n\nPlease carry your original driving licence.',
    params: (v) => [v.name, v.business, v.vehicle, v.start, v.pickup],
    example: ['Rahul', 'Akshay Rentals', 'Maruti Swift', 'Mon, 1 Dec, 10:00 am', 'Sanquelim bus stand'],
  },
  ret: {
    name: 'pz_return_reminder',
    body: 'Hi {{1}}, your {{2}} from {{3}} is due back at {{4}}. Please return it with the same fuel level.\n\nNeed more time? Reply to this message.',
    params: (v) => [v.name, v.vehicle, v.business, v.end],
    example: ['Rahul', 'Maruti Swift', 'Akshay Rentals', 'Thu, 4 Dec, 10:00 am'],
  },
  refund: {
    name: 'pz_deposit_refunded',
    body: 'Hi {{1}}, thanks for returning the {{2}}. Your deposit of ₹{{3}} has been refunded by {{4}}.\n\nHave a safe journey!',
    params: (v) => [v.name, v.vehicle, v.refund, v.business],
    example: ['Rahul', 'Maruti Swift', '3,000', 'Akshay Rentals'],
  },
  review: {
    name: 'pz_review_request',
    body: 'Hi {{1}}, thanks for renting with {{2}}. If you enjoyed the trip, could you leave us a quick Google review? It really helps a small local business: {{3}}\n\nThank you!',
    params: (v) => [v.name, v.business, v.review_link],
    example: ['Rahul', 'Akshay Rentals', 'https://g.page/r/example/review'],
  },
  verify: {
    name: 'pz_licence_details',
    body: 'Hi {{1}}, your {{2}} booking with {{3}} starts on {{4}}. To save time at pickup, please share your driving licence details using the button below.',
    params: (v) => [v.name, v.vehicle, v.business, v.startDay],
    example: ['Rahul', 'Maruti Swift', 'Akshay Rentals', 'Mon, 1 Dec'],
    flowButton: { kind: 'verify', text: 'Share licence details', screen: 'VERIFY' },
  },
};
export const TEMPLATE_LANG = 'en';

// Body for POST /{waba-id}/message_templates.
export function templateDefinition(kind, flowId) {
  const t = META_TEMPLATES[kind];
  const components = [{ type: 'BODY', text: t.body, example: { body_text: [t.example] } }];
  if (t.flowButton) {
    components.push({
      type: 'BUTTONS',
      buttons: [{ type: 'FLOW', text: t.flowButton.text, flow_id: flowId, navigate_screen: t.flowButton.screen, flow_action: 'navigate' }],
    });
  }
  return { name: t.name, language: TEMPLATE_LANG, category: 'UTILITY', components };
}

export const templateParams = (kind, ctx) => META_TEMPLATES[kind].params(messageVars(ctx)).map(cleanParam);
