// Sends booking messages and forms through the Cloud API, picking the cheapest allowed way:
//   customer messaged in the last 24h → free-form text / interactive form (owner's own wording)
//   otherwise                           → approved Meta template (fixed wording)
// Every send is logged in Message (booking history) and WaMessage (Inbox chat).
import crypto from 'node:crypto';
import { Customer, Vehicle, Message, WaMessage, FlowSession } from '../models.js';
import { httpError } from '../util.js';
import { windowOpen } from './automation.js';
import { fillText, templateParams, META_TEMPLATES } from './messages.js';
import { FLOW_DEFS, TIME_SLOTS, TYPE_LABEL, todayIST, shortPeriod } from './flows.js';
import { sendText, sendTemplate, sendFlow } from './send.js';

const log = (...a) => console.log('[whatsapp]', ...a);

export async function lastInboundAt(businessId, customerId) {
  const m = await WaMessage.findOne({ businessId, customerId, direction: 'in' }).sort({ at: -1 }).select('at').lean();
  return m?.at || null;
}

async function newSession(biz, customerId, kind, bookingId = null) {
  const token = crypto.randomBytes(18).toString('base64url');
  await FlowSession.create({
    token, businessId: biz._id, customerId, bookingId, kind,
    expiresAt: new Date(Date.now() + 14 * 864e5),
  });
  return token;
}

// First-screen data for each form.
export async function formData(kind, biz, { booking, vehicle } = {}) {
  if (kind === 'booking') {
    const types = await Vehicle.distinct('type', { businessId: biz._id, active: true });
    return {
      business: biz.name,
      min_date: todayIST(),
      types: (types.length ? types : ['car', 'bike']).sort().map((t) => ({ id: t, title: TYPE_LABEL[t] || t })),
      times: TIME_SLOTS,
    };
  }
  return {
    summary: `${vehicle?.name || 'Your booking'} · ${shortPeriod(booking.startAt, booking.endAt)}`,
    consent: `${biz.name} keeps these details until 30 days after your trip, as Goa rental rules require. Show your original licence at pickup.`,
    min_date: todayIST(),
  };
}

function recordChat(biz, customerId, { text, type = 'text', id, source = 'auto' }) {
  return WaMessage.create({
    businessId: biz._id, customerId, direction: 'out', source, type, text,
    waMessageId: id || undefined, status: 'sent', at: new Date(),
  });
}

// Send one booking message (confirm, verify, pickup, ret, refund, review).
//   via 'auto' (scheduler) is claimed first, so it is never sent twice; via 'app' = owner pressed Send.
// Returns the Message log entry, or null if another run already claimed it.
export async function sendBookingMessage(biz, booking, kind, { via = 'app' } = {}) {
  if (!META_TEMPLATES[kind]) throw httpError(400, 'Unknown message type');
  const formId = biz.waCloud?.flows?.verify;
  if (kind === 'verify' && !formId) throw httpError(400, 'Set up WhatsApp forms first (Settings → WhatsApp automation)');

  let entry;
  try {
    entry = await Message.create({
      businessId: biz._id, bookingId: booking._id, customerId: booking.customerId, kind, via, status: 'sending',
    });
  } catch (e) {
    if (e.code === 11000) return null; // already sent automatically
    throw e;
  }

  try {
    const [customer, vehicle] = await Promise.all([Customer.findById(booking.customerId), Vehicle.findById(booking.vehicleId)]);
    if (!customer) throw new Error('Customer not found');
    const ctx = { business: biz, customer, vehicle, booking };
    const open = windowOpen(await lastInboundAt(biz._id, customer._id));
    let id;
    let text;

    if (kind === 'verify') {
      const token = await newSession(biz, customer._id, 'verify', booking._id);
      const data = await formData('verify', biz, { booking, vehicle });
      if (open) {
        text = fillText('verify', ctx);
        id = await sendFlow(biz, customer.phone, { flowId: formId, token, cta: FLOW_DEFS.verify.cta, body: text, screen: 'VERIFY', data });
      } else {
        id = await sendTemplate(biz, customer.phone, META_TEMPLATES.verify.name, templateParams('verify', ctx), { flow: { token, data } });
        text = '[Template] Licence details form';
      }
    } else if (open) {
      text = fillText(kind, ctx);
      id = await sendText(biz, customer.phone, text);
    } else {
      id = await sendTemplate(biz, customer.phone, META_TEMPLATES[kind].name, templateParams(kind, ctx));
      text = `[Template] ${META_TEMPLATES[kind].name}`;
    }

    entry.set({ status: 'sent', waMessageId: id || undefined, sentAt: new Date() });
    await entry.save();
    await recordChat(biz, customer._id, { text, id, type: kind === 'verify' && open ? 'interactive' : open ? 'text' : 'template', source: via === 'auto' ? 'auto' : 'phone' });
    log(`sent ${kind} (${open ? 'in 24h window' : 'template'}, ${via}) to ${customer.name}`);
    return entry;
  } catch (err) {
    entry.set({ status: 'failed', error: String(err.message || err).slice(0, 300) });
    await entry.save();
    log(`could not send ${kind} for booking ${booking._id}: ${err.message}`);
    if (via === 'auto') return entry;
    throw httpError(502, `WhatsApp did not accept the message: ${err.message}`);
  }
}

// Send the "Check prices" booking form. Only inside the 24h window (there is no template for it).
export async function sendBookingForm(biz, customer, { body, via = 'app' } = {}) {
  const formId = biz.waCloud?.flows?.booking;
  if (!formId) throw httpError(400, 'Set up WhatsApp forms first (Settings → WhatsApp automation)');
  if (!windowOpen(await lastInboundAt(biz._id, customer._id))) {
    throw httpError(400, "WhatsApp only allows forms within 24 hours of the customer's last message. Ask them to message you first.");
  }
  const token = await newSession(biz, customer._id, 'booking');
  const text = body || `Hi! Tap below to check prices and availability at ${biz.name}. Or just type your dates.`;
  const id = await sendFlow(biz, customer.phone, {
    flowId: formId, token, cta: FLOW_DEFS.booking.cta, body: text, screen: 'BOOKING', data: await formData('booking', biz),
  });
  await Message.create({ businessId: biz._id, customerId: customer._id, kind: 'booking_form', via, status: 'sent', waMessageId: id || undefined });
  await recordChat(biz, customer._id, { text, id, type: 'interactive', source: via === 'auto' ? 'auto' : 'phone' });
  log(`sent booking form (${via}) to ${customer.name}`);
  return id;
}
