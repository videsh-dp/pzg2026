// WhatsApp forms, database side:
//   handleFlowRequest: the encrypted endpoint Meta calls while the customer is inside a form
//   handleFlowReply:   the finished form, delivered through the normal webhook (nfm_reply)
import mongoose from 'mongoose';
import { Business, Booking, Vehicle, FlowSession } from '../models.js';
import { readBookingForm, buildQuote, readLicenceForm, FLOW_DEFS, TYPE_LABEL, shortPeriod } from './flows.js';
import { formData } from './outbox.js';
import { sendText } from './send.js';

const log = (...a) => console.log('[whatsapp]', ...a);
const OPEN = ['enquiry', 'confirmed', 'picked'];
const expired = (screen, data = {}) => ({
  screen, data: { ...data, error_message: 'This form has expired. Send us a WhatsApp message and we will send a new one.' },
});

// Returns the (unencrypted) response for one endpoint request.
export async function handleFlowRequest(req) {
  const { action, screen, data = {}, flow_token: token } = req || {};
  if (action === 'ping') return { data: { status: 'active' } };
  if (data?.error) { // Meta reporting a problem with one of our earlier responses
    log('form error reported by WhatsApp:', data.error, data.error_message || '');
    return { data: { acknowledged: true } };
  }

  const session = token ? await FlowSession.findOne({ token }) : null;
  const biz = session && (await Business.findById(session.businessId));
  if (!session || !biz) return expired(screen || 'BOOKING');
  const first = FLOW_DEFS[session.kind].firstScreen;
  const booking = session.bookingId ? await Booking.findOne({ _id: session.bookingId, businessId: biz._id }) : null;
  const vehicle = booking ? await Vehicle.findById(booking.vehicleId) : null;
  const firstData = () => formData(session.kind, biz, { booking, vehicle });
  if (session.usedAt) return expired(first, await firstData());

  if (action === 'INIT' || action === 'BACK') return { screen: first, data: await firstData() };
  if (action !== 'data_exchange') return { screen: first, data: await firstData() };

  if (session.kind === 'booking') {
    const r = readBookingForm(data);
    if (r.error) return { screen: 'BOOKING', data: { ...(await firstData()), error_message: r.error } };
    const [vehicles, bookings] = await Promise.all([
      Vehicle.find({ businessId: biz._id, active: true }).lean(),
      Booking.find({ businessId: biz._id, status: { $in: OPEN }, startAt: { $lt: r.endAt }, endAt: { $gt: r.startAt } }).lean(),
    ]);
    const q = buildQuote({ vehicles, bookings, type: data.vehicle_type, startAt: r.startAt, endAt: r.endAt });
    return {
      screen: 'QUOTE',
      data: {
        summary: q.summary,
        vehicles: q.options,
        start_at: r.startAt.toISOString(),
        end_at: r.endAt.toISOString(),
        pickup_point: String(data.pickup_point || '').slice(0, 120),
        vehicle_type: String(data.vehicle_type || ''),
      },
    };
  }

  // Licence form: validate and save straight onto the booking.
  if (!booking || ['closed', 'cancelled'].includes(booking.status)) return expired('VERIFY', await firstData());
  const r = readLicenceForm(data, booking);
  if (r.error) return { screen: 'VERIFY', data: { ...(await firstData()), error_message: r.error } };
  booking.verify = { ...r, at: new Date() };
  booking.markModified('verify');
  await booking.save();
  session.usedAt = new Date();
  await session.save();
  log(`licence details saved for booking ${booking._id}`);
  return { screen: 'SUCCESS', data: { extension_message_response: { params: { flow_token: token, form: 'verify' } } } };
}

const truthy = (v) => v === true || v === 'true';

// Pick the vehicle for a booking request: the customer's choice if still free, else any free one of the type.
async function chooseVehicle(biz, choice, type, startAt, endAt) {
  const vehicles = await Vehicle.find({ businessId: biz._id, active: true }).lean();
  if (!vehicles.length) return null;
  const bookings = await Booking.find({ businessId: biz._id, status: { $in: OPEN }, startAt: { $lt: endAt }, endAt: { $gt: startAt } }).lean();
  const free = buildQuote({ vehicles, bookings, type, startAt, endAt }).free;
  return free.find((v) => String(v._id) === choice)
    || free[0]
    || vehicles.find((v) => String(v._id) === choice)
    || vehicles.find((v) => v.type === type)
    || vehicles[0];
}

// A finished form arrived in the webhook. Returns the text we replied with (or null).
export async function handleFlowReply(biz, customer, reply) {
  const session = reply?.flow_token ? await FlowSession.findOne({ token: reply.flow_token, businessId: biz._id }) : null;
  if (!session || String(session.customerId) !== String(customer._id)) return null;

  if (session.kind === 'verify') {
    const text = 'Thanks! Your licence details are saved. Please bring the original licence at pickup.';
    await sendText(biz, customer.phone, text);
    return text;
  }

  if (session.usedAt) return null; // Meta may resend the same reply
  session.usedAt = new Date();
  await session.save();

  const startAt = new Date(reply.start_at);
  const endAt = new Date(reply.end_at);
  if (isNaN(startAt) || isNaN(endAt) || endAt <= startAt) return null;
  const name = String(reply.name || '').trim().slice(0, 80);
  if (name && (customer.name.startsWith('+') || !(await Booking.exists({ customerId: customer._id })))) customer.name = name;
  if (truthy(reply.offers)) customer.marketingOptIn = true;
  await customer.save();

  const choice = mongoose.isValidObjectId(reply.vehicle) ? String(reply.vehicle) : '';
  const vehicle = await chooseVehicle(biz, choice, reply.vehicle_type, startAt, endAt);
  const first = customer.name.split(' ')[0];
  const period = shortPeriod(startAt, endAt);
  if (!vehicle) {
    const text = `Thanks ${first}! We got your request for ${period}. ${biz.name} will reply shortly.`;
    await sendText(biz, customer.phone, text);
    return text;
  }
  const n = Math.max(1, Math.ceil((endAt - startAt) / 864e5));
  const booking = await Booking.create({
    businessId: biz._id, customerId: customer._id, vehicleId: vehicle._id, startAt, endAt, status: 'enquiry',
    pickupPoint: String(reply.pickup_point || '').slice(0, 120), amount: n * vehicle.dailyRate, createdVia: 'whatsapp_form',
  });
  log(`booking request from form: ${customer.name}, ${vehicle.name}, ${period} (booking ${booking._id})`);
  const what = choice ? vehicle.name : TYPE_LABEL[reply.vehicle_type]?.toLowerCase() || 'vehicle';
  const text = `Thanks ${first}! We got your request for a ${what}, ${period}. ${biz.name} will confirm availability shortly.`;
  await sendText(biz, customer.phone, text);
  return text;
}

