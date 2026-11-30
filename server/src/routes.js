import express, { Router } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import {
  User, Business, Vehicle, Customer, Booking, Message, ReviewCount, Photo, WaMessage, BOOKING_STATUSES,
} from './models.js';
import { signToken, requireUser, requireBusiness } from './auth.js';
import { normPhone, httpError, daysBetween, pick, SAMPLE_FLEET } from './util.js';
import { encrypt, decrypt, hasKey } from './secretbox.js';
import { graph, graphVersion, exchangeCode } from './whatsapp/graph.js';
import { env, missingEnv } from './env.js';
import { cleanAutomation } from './whatsapp/automation.js';
import { sendBookingMessage, sendBookingForm } from './whatsapp/outbox.js';
import { setupBusiness, listTemplates, flowEndpointUrl } from './whatsapp/setup.js';
import { flowKeyReady } from './whatsapp/flowkeys.js';
import { wabaFor } from './whatsapp/send.js';
import { kickScheduler } from './whatsapp/scheduler.js';

const r = Router();
const auth = [requireUser, requireBusiness];
const MESSAGE_KINDS = ['confirm', 'pickup', 'ret', 'refund', 'review', 'season'];

r.get('/health', (_req, res) => {
  res.json({ ok: true, db: mongoose.connection.readyState === 1 ? 'connected' : 'not connected' });
});

// ───────────── Auth ─────────────

r.post('/auth/register', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw httpError(400, 'Enter a valid email address');
  if (password.length < 8) throw httpError(400, 'Password must be at least 8 characters');
  if (await User.exists({ email })) throw httpError(409, 'An account with this email already exists. Log in instead.');
  const user = await User.create({ email, passwordHash: await bcrypt.hash(password, 10) });
  res.status(201).json({ token: signToken(user) });
});

r.post('/auth/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const user = await User.findOne({ email });
  const ok = user && (await bcrypt.compare(String(req.body?.password || ''), user.passwordHash));
  if (!ok) throw httpError(401, 'Wrong email or password');
  res.json({ token: signToken(user) });
});

r.get('/me', requireUser, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw httpError(401, 'Please log in again');
  const business = await Business.findOne({ owner: user._id });
  res.json({ user, business });
});

// ───────────── Business ─────────────

r.post('/business', requireUser, async (req, res) => {
  if (await Business.exists({ owner: req.userId })) throw httpError(409, 'Business already set up');
  const b = req.body || {};
  const waPhone = normPhone(b.waPhone);
  if (waPhone.length < 11) throw httpError(400, 'Enter the business WhatsApp number');
  const business = await Business.create({
    owner: req.userId, name: b.name, area: b.area, waPhone, placeId: b.placeId,
  });
  if (b.sampleFleet) {
    await Vehicle.insertMany(SAMPLE_FLEET.map((v) => ({ ...v, businessId: business._id })));
  }
  res.status(201).json(business);
});

r.patch('/business', ...auth, async (req, res) => {
  const up = pick(req.body, ['name', 'area', 'placeId', 'templates']);
  if (up.placeId !== undefined) up.placeId = String(up.placeId).trim().slice(0, 300);
  if (req.body?.waPhone !== undefined) up.waPhone = normPhone(req.body.waPhone);
  if (req.body?.waCloud) {
    const w = req.body.waCloud;
    if (w.phoneNumberId !== undefined) {
      const id = String(w.phoneNumberId).replace(/\D/g, '');
      if (id && (await Business.exists({ _id: { $ne: req.business._id }, 'waCloud.phoneNumberId': id }))) {
        throw httpError(409, 'This WhatsApp number is already connected to another business');
      }
      req.business.set('waCloud.phoneNumberId', id);
      if (!req.business.waCloud?.accessToken) req.business.set('waCloud.mode', id ? 'test' : '');
    }
    if (w.autoReply) {
      const a = pick(w.autoReply, ['enabled', 'welcome', 'night', 'nightFrom', 'nightTo']);
      if (a.enabled !== undefined) a.enabled = !!a.enabled;
      for (const k of ['nightFrom', 'nightTo']) if (a[k] !== undefined) a[k] = Math.min(23, Math.max(0, Math.round(Number(a[k]) || 0)));
      for (const [k, val] of Object.entries(a)) req.business.set(`waCloud.autoReply.${k}`, val);
    }
  }
  if (req.body?.automation) {
    for (const [k, val] of Object.entries(cleanAutomation(req.body.automation))) req.business.set(`automation.${k}`, val);
  }
  Object.assign(req.business, up);
  if (up.templates) req.business.markModified('templates');
  await req.business.save();
  res.json(req.business);
});

// Everything the owner app needs in one call. Small businesses = small data.
r.get('/data', ...auth, async (req, res) => {
  const businessId = req.business._id;
  const since = new Date(Date.now() - 400 * 864e5);
  const [vehicles, customers, bookings, messages, reviews] = await Promise.all([
    Vehicle.find({ businessId }).sort({ type: 1, name: 1 }), // includes removed ones so old bookings still show them
    Customer.find({ businessId }).sort({ name: 1 }),
    Booking.find({ businessId, startAt: { $gte: since } }).sort({ startAt: 1 }),
    Message.find({ businessId, sentAt: { $gte: since } }).sort({ sentAt: 1 }),
    ReviewCount.find({ businessId }).sort({ countedAt: 1 }),
  ]);
  res.json({ business: req.business, vehicles, customers, bookings, messages, reviews });
});

// ───────────── Vehicles ─────────────

r.post('/vehicles', ...auth, async (req, res) => {
  const v = await Vehicle.create({
    ...pick(req.body, ['name', 'regNo', 'type', 'dailyRate']), businessId: req.business._id,
  });
  res.status(201).json(v);
});

r.patch('/vehicles/:id', ...auth, async (req, res) => {
  const v = await Vehicle.findOneAndUpdate(
    { _id: req.params.id, businessId: req.business._id },
    pick(req.body, ['name', 'regNo', 'type', 'dailyRate', 'active']),
    { new: true, runValidators: true }
  );
  if (!v) throw httpError(404, 'Vehicle not found');
  res.json(v);
});

// ───────────── Customers ─────────────

async function upsertCustomer(businessId, c) {
  const phone = normPhone(c?.phone);
  if (!c?.name || phone.length < 11) throw httpError(400, 'Add the customer name and WhatsApp number');
  const existing = await Customer.findOne({ businessId, phone });
  if (existing) return existing;
  return Customer.create({
    businessId, phone, name: c.name, source: c.source || 'walkin', marketingOptIn: !!c.marketingOptIn,
  });
}

r.post('/customers', ...auth, async (req, res) => {
  res.status(201).json(await upsertCustomer(req.business._id, req.body));
});

r.patch('/customers/:id', ...auth, async (req, res) => {
  const up = pick(req.body, ['name', 'source', 'marketingOptIn']);
  if (req.body?.phone !== undefined) up.phone = normPhone(req.body.phone);
  const c = await Customer.findOneAndUpdate({ _id: req.params.id, businessId: req.business._id }, up, {
    new: true, runValidators: true,
  });
  if (!c) throw httpError(404, 'Customer not found');
  res.json(c);
});

// ───────────── Bookings ─────────────

r.post('/bookings', ...auth, async (req, res) => {
  const businessId = req.business._id;
  const b = req.body || {};
  const customer = b.newCustomer
    ? await upsertCustomer(businessId, b.newCustomer)
    : await Customer.findOne({ _id: b.customerId, businessId });
  if (!customer) throw httpError(400, 'Choose a customer');
  const vehicle = await Vehicle.findOne({ _id: b.vehicleId, businessId, active: true });
  if (!vehicle) throw httpError(400, 'Choose a vehicle');
  const startAt = new Date(b.startAt);
  const endAt = new Date(b.endAt);
  if (isNaN(startAt) || isNaN(endAt)) throw httpError(400, 'Enter pickup and return times');
  if (endAt <= startAt) throw httpError(400, 'Return must be after pickup');
  const status = ['enquiry', 'confirmed'].includes(b.status) ? b.status : 'enquiry';
  const amount = b.amount ? Number(b.amount) : daysBetween(startAt, endAt) * vehicle.dailyRate;
  const booking = await Booking.create({
    businessId, customerId: customer._id, vehicleId: vehicle._id, startAt, endAt, status,
    pickupPoint: b.pickupPoint, amount, deposit: Number(b.deposit || 0),
  });
  kickScheduler();
  res.status(201).json(booking);
});

r.patch('/bookings/:id', ...auth, async (req, res) => {
  const booking = await Booking.findOne({ _id: req.params.id, businessId: req.business._id });
  if (!booking) throw httpError(404, 'Booking not found');
  const up = pick(req.body, ['status', 'pickupPoint', 'amount', 'deposit', 'pick', 'ret', 'startAt', 'endAt', 'vehicleId']);
  if (up.status && !BOOKING_STATUSES.includes(up.status)) throw httpError(400, 'Unknown status');
  if (up.vehicleId && !(await Vehicle.exists({ _id: up.vehicleId, businessId: req.business._id, active: true }))) {
    throw httpError(400, 'Choose a vehicle from your fleet');
  }
  if (up.startAt) up.startAt = new Date(up.startAt);
  if (up.endAt) up.endAt = new Date(up.endAt);
  if ((up.startAt && isNaN(up.startAt)) || (up.endAt && isNaN(up.endAt))) throw httpError(400, 'Enter valid dates');
  for (const k of ['pick', 'ret']) {
    if (up[k] && Array.isArray(up[k].photos)) up[k].photos = up[k].photos.map(String).slice(0, 8);
  }
  Object.assign(booking, up);
  if (booking.endAt <= booking.startAt) throw httpError(400, 'Return must be after pickup');
  await booking.save();
  kickScheduler();
  res.json(booking);
});

// ───────────── Message log (each WhatsApp message the owner opened) ─────────────

r.post('/messages', ...auth, async (req, res) => {
  const businessId = req.business._id;
  const { kind, bookingId, customerId } = req.body || {};
  if (!MESSAGE_KINDS.includes(kind)) throw httpError(400, 'Unknown message type');
  let custId = customerId || null;
  if (bookingId) {
    const bk = await Booking.findOne({ _id: bookingId, businessId });
    if (!bk) throw httpError(404, 'Booking not found');
    custId = bk.customerId;
  } else if (!custId || !(await Customer.exists({ _id: custId, businessId }))) {
    throw httpError(400, 'Choose a customer');
  }
  const m = await Message.create({ businessId, bookingId: bookingId || null, customerId: custId, kind });
  res.status(201).json(m);
});

// ───────────── Google review count (entered weekly for now) ─────────────

r.post('/reviews', ...auth, async (req, res) => {
  const count = Number(req.body?.count);
  if (!Number.isFinite(count) || count < 0) throw httpError(400, 'Enter the review count');
  res.status(201).json(await ReviewCount.create({ businessId: req.business._id, count }));
});

// ───────────── WhatsApp inbox (Cloud API, beta) ─────────────

r.get('/whatsapp/status', ...auth, async (req, res) => {
  const w = req.business.waCloud || {};
  const webhookMissing = missingEnv('WA_APP_SECRET', 'WA_VERIFY_TOKEN');
  const signupMissing = [...missingEnv('META_APP_ID', 'WA_ES_CONFIG_ID', 'WA_APP_SECRET'), ...(hasKey(env('TOKEN_ENC_KEY')) ? [] : ['TOKEN_ENC_KEY'])];
  const formsMissing = [...missingEnv('PUBLIC_BASE_URL', 'WA_APP_SECRET'), ...(flowKeyReady() ? [] : ['WA_FLOW_PRIVATE_KEY_FILE'])];
  const testMissing = w.mode === 'test' ? missingEnv('WA_ACCESS_TOKEN', 'WA_TEST_WABA_ID') : [];
  res.json({
    webhookReady: webhookMissing.length === 0,
    signupReady: signupMissing.length === 0,
    formsReady: formsMissing.length === 0,
    missing: [...new Set([...webhookMissing, ...signupMissing])],
    formsMissing: [...new Set([...formsMissing, ...testMissing])],
    testTokenSet: !!env('WA_ACCESS_TOKEN'),
    appId: env('META_APP_ID'),
    configId: env('WA_ES_CONFIG_ID'),
    graphVersion: graphVersion(),
    flowEndpoint: flowEndpointUrl(),
    wabaId: wabaFor(req.business),
    connection: {
      phoneNumberId: w.phoneNumberId || '', wabaId: w.wabaId || '', displayPhone: w.displayPhone || '',
      verifiedName: w.verifiedName || '', mode: w.mode || '', connectedAt: w.connectedAt || null,
      hasOwnToken: !!w.accessToken,
    },
  });
});

// Embedded Signup finished in the browser: swap the code for the business's token and link the number.
r.post('/whatsapp/connect', ...auth, async (req, res) => {
  if (missingEnv('META_APP_ID', 'WA_ES_CONFIG_ID', 'WA_APP_SECRET').length || !hasKey(env('TOKEN_ENC_KEY'))) {
    throw httpError(503, 'WhatsApp signup is not set up on the server yet');
  }
  const code = String(req.body?.code || '');
  const phoneNumberId = String(req.body?.phoneNumberId || '').replace(/\D/g, '');
  const wabaId = String(req.body?.wabaId || '').replace(/\D/g, '');
  const coexistence = req.body?.mode !== 'cloud';
  if (!code || !phoneNumberId || !wabaId) throw httpError(400, 'Signup did not finish. Please try again.');
  if (await Business.exists({ _id: { $ne: req.business._id }, 'waCloud.phoneNumberId': phoneNumberId })) {
    throw httpError(409, 'This WhatsApp number is already connected to another business');
  }

  const token = await exchangeCode(code);

  // Make sure the number really belongs to the account the owner just authorised.
  const numbers = await graph('GET', `${wabaId}/phone_numbers`, { token, query: { fields: 'id,display_phone_number,verified_name' } });
  const num = (numbers.data || []).find((n) => String(n.id) === phoneNumberId);
  if (!num) throw httpError(400, 'That phone number is not part of the WhatsApp account you authorised');

  // Receive this account's webhooks in our app.
  await graph('POST', `${wabaId}/subscribed_apps`, { token });

  const warnings = [];
  if (coexistence) {
    // Ask Meta to sync the Business app's contacts and recent chat history (allowed within 24h of onboarding).
    for (const syncType of ['smb_app_state_sync', 'history']) {
      try { await graph('POST', `${phoneNumberId}/smb_app_data`, { token, body: { messaging_product: 'whatsapp', sync_type: syncType } }); }
      catch (e) { warnings.push(`${syncType}: ${e.message}`); }
    }
  }

  Object.entries({
    phoneNumberId, wabaId,
    displayPhone: num.display_phone_number || '', verifiedName: num.verified_name || '',
    mode: coexistence ? 'coexistence' : 'cloud', connectedAt: new Date(), accessToken: encrypt(token),
  }).forEach(([k, v]) => req.business.set(`waCloud.${k}`, v));
  await req.business.save();
  if (warnings.length) console.warn('[whatsapp] connected with warnings:', warnings.join(' | '));
  res.json({ ok: true, displayPhone: num.display_phone_number, verifiedName: num.verified_name, warnings });
});

r.post('/whatsapp/disconnect', ...auth, async (req, res) => {
  const w = req.business.waCloud || {};
  if (w.accessToken && w.wabaId) {
    try { await graph('DELETE', `${w.wabaId}/subscribed_apps`, { token: decrypt(w.accessToken) }); }
    catch (e) { console.warn('[whatsapp] could not unsubscribe on disconnect:', e.message); }
  }
  for (const k of ['phoneNumberId', 'wabaId', 'displayPhone', 'verifiedName', 'mode', 'accessToken', 'flows.booking', 'flows.verify']) req.business.set(`waCloud.${k}`, '');
  req.business.set('waCloud.connectedAt', null);
  req.business.set('waCloud.setupAt', null);
  req.business.set('waCloud.autoReply.enabled', false);
  req.business.set('automation.enabled', false);
  await req.business.save();
  res.json({ ok: true });
});

// Create the message templates and forms on the business's WhatsApp account (safe to run again).
r.post('/whatsapp/setup', ...auth, async (req, res) => {
  res.json(await setupBusiness(req.business));
});

// Approval status of PingZest's templates on this account.
r.get('/whatsapp/templates', ...auth, async (req, res) => {
  res.json(await listTemplates(req.business));
});

// Owner presses Send in the app: one booking message through the Cloud API (template if the 24h window is closed).
r.post('/whatsapp/send', ...auth, async (req, res) => {
  const booking = await Booking.findOne({ _id: req.body?.bookingId, businessId: req.business._id });
  if (!booking) throw httpError(404, 'Booking not found');
  if (!req.business.waCloud?.phoneNumberId) throw httpError(400, 'Connect WhatsApp first');
  const m = await sendBookingMessage(req.business, booking, String(req.body?.kind || ''), { via: 'app' });
  res.status(201).json(m);
});

// Send the "Check prices" booking form to a customer who messaged in the last 24h.
r.post('/whatsapp/booking-form', ...auth, async (req, res) => {
  const customer = await Customer.findOne({ _id: req.body?.customerId, businessId: req.business._id });
  if (!customer) throw httpError(404, 'Customer not found');
  if (!req.business.waCloud?.phoneNumberId) throw httpError(400, 'Connect WhatsApp first');
  await sendBookingForm(req.business, customer, { via: 'app' });
  res.status(201).json({ ok: true });
});

// One row per customer chat, newest first.
r.get('/inbox', ...auth, async (req, res) => {
  const rows = await WaMessage.aggregate([
    { $match: { businessId: req.business._id } },
    { $sort: { at: -1 } },
    {
      $group: {
        _id: '$customerId',
        last: { $first: { text: '$text', direction: '$direction', source: '$source', at: '$at' } },
        count: { $sum: 1 },
        lastIn: { $max: { $cond: [{ $eq: ['$direction', 'in'] }, '$at', null] } },
        lastPhone: { $max: { $cond: [{ $eq: ['$source', 'phone'] }, '$at', null] } },
      },
    },
    { $sort: { 'last.at': -1 } },
    { $limit: 100 },
    { $lookup: { from: 'customers', localField: '_id', foreignField: '_id', as: 'c' } },
    { $set: { c: { $first: '$c' } } },
  ]);
  res.json(rows.filter((x) => x.c).map((x) => ({
    customerId: String(x._id),
    name: x.c.name, phone: x.c.phone, source: x.c.source,
    last: x.last, count: x.count, lastIn: x.lastIn,
    needsReply: !!x.lastIn && (!x.lastPhone || x.lastPhone < x.lastIn),
  })));
});

r.get('/inbox/:customerId', ...auth, async (req, res) => {
  const customer = await Customer.findOne({ _id: req.params.customerId, businessId: req.business._id });
  if (!customer) throw httpError(404, 'Customer not found');
  const messages = (await WaMessage.find({ businessId: req.business._id, customerId: customer._id }).sort({ at: -1 }).limit(100)).reverse();
  res.json({ customer, messages });
});

// ───────────── Photos ─────────────

r.post(
  '/photos',
  ...auth,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' }),
  async (req, res) => {
    const businessId = req.business._id;
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw httpError(400, 'No photo received');
    const booking = await Booking.findOne({ _id: req.query.bookingId, businessId });
    if (!booking) throw httpError(404, 'Booking not found');
    const p = await Photo.create({
      businessId, bookingId: booking._id, contentType: req.get('content-type'), data: req.body,
    });
    res.status(201).json({ id: String(p._id) });
  }
);

r.get('/photos/:id', ...auth, async (req, res) => {
  const p = await Photo.findOne({ _id: req.params.id, businessId: req.business._id });
  if (!p) throw httpError(404, 'Photo not found');
  res.set('Content-Type', p.contentType).set('Cache-Control', 'private, max-age=86400').send(p.data);
});

export default r;
