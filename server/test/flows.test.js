// WhatsApp forms: endpoint encryption (as Meta does it), Flow JSON shape, quotes and form checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  decryptFlowRequest, encryptFlowResponse, bookingFlowJson, verifyFlowJson, istDate, todayIST, TIME_SLOTS,
  readBookingForm, buildQuote, readLicenceForm,
} from '../src/whatsapp/flows.js';
import { parseWebhook } from '../src/whatsapp/core.js';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

// What WhatsApp sends to the endpoint.
function metaEncrypt(payload) {
  const aesKey = crypto.randomBytes(16);
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-128-gcm', aesKey, iv);
  const enc = Buffer.concat([c.update(JSON.stringify(payload)), c.final(), c.getAuthTag()]);
  return {
    aesKey, iv,
    body: {
      encrypted_flow_data: enc.toString('base64'),
      encrypted_aes_key: crypto.publicEncrypt({ key: publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, aesKey).toString('base64'),
      initial_vector: iv.toString('base64'),
    },
  };
}
// How WhatsApp reads our response.
function metaDecrypt(b64, aesKey, iv) {
  const buf = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-128-gcm', aesKey, Buffer.from(iv.map((x) => ~x & 0xff)));
  d.setAuthTag(buf.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(0, -16)), d.final()]).toString());
}

test('endpoint decrypts a WhatsApp request and encrypts a response WhatsApp can read', () => {
  const req = { version: '3.0', action: 'data_exchange', screen: 'BOOKING', data: { a: 1 }, flow_token: 'tok' };
  const m = metaEncrypt(req);
  const { request, aesKey, iv } = decryptFlowRequest(m.body, privateKey);
  assert.deepEqual(request, req);
  const out = { screen: 'QUOTE', data: { summary: 'ok ₹' } };
  assert.deepEqual(metaDecrypt(encryptFlowResponse(out, aesKey, iv), m.aesKey, m.iv), out);
});

test('endpoint rejects tampered data or the wrong key', () => {
  const m = metaEncrypt({ action: 'ping' });
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  assert.throws(() => decryptFlowRequest(m.body, other));
  const bad = Buffer.from(m.body.encrypted_flow_data, 'base64');
  bad[0] ^= 1;
  assert.throws(() => decryptFlowRequest({ ...m.body, encrypted_flow_data: bad.toString('base64') }, privateKey));
});

function checkFlow(json) {
  const ids = json.screens.map((s) => s.id);
  assert.deepEqual(Object.keys(json.routing_model).sort(), [...ids].sort());
  for (const s of json.screens) {
    const text = JSON.stringify(s.layout);
    // every ${data.x} used on a screen is declared in its data with an example
    for (const [, k] of text.matchAll(/\$\{data\.(\w+)\}/g)) assert.ok(s.data[k]?.__example__ !== undefined, `${s.id} uses undeclared data.${k}`);
    // every ${form.x} refers to a field on the screen
    const names = new Set([...text.matchAll(/"name":"(\w+)"/g)].map((x) => x[1]));
    for (const [, k] of text.matchAll(/\$\{form\.(\w+)\}/g)) assert.ok(names.has(k), `${s.id} uses unknown form.${k}`);
    assert.match(text, /"type":"Footer"/);
  }
  assert.equal(json.screens.filter((s) => s.terminal).length >= 1, true);
}

test('booking and licence Flow JSON are consistent', () => {
  checkFlow(bookingFlowJson());
  checkFlow(verifyFlowJson());
  assert.equal(bookingFlowJson().screens[1].layout.children[1].children.at(-1)['on-click-action'].name, 'complete');
});

test('IST dates and time slots', () => {
  assert.equal(istDate('2026-12-01', '10:00').toISOString(), '2026-12-01T04:30:00.000Z');
  assert.equal(istDate(String(Date.parse('2026-12-01T00:00:00+05:30')), '10:00').toISOString(), '2026-12-01T04:30:00.000Z');
  assert.equal(istDate('1 Dec', '10:00'), null);
  assert.equal(todayIST(new Date('2026-11-30T20:00:00Z')), '2026-12-01'); // 1:30 am IST
  assert.deepEqual(TIME_SLOTS[0], { id: '07:00', title: '7:00 am' });
  assert.deepEqual(TIME_SLOTS.at(-1), { id: '21:00', title: '9:00 pm' });
});

test('booking form checks', () => {
  const now = new Date('2026-11-30T06:00:00Z');
  const ok = readBookingForm({ start_date: '2026-12-01', start_time: '10:00', end_date: '2026-12-04', end_time: '10:00' }, now);
  assert.equal(ok.startAt.toISOString(), '2026-12-01T04:30:00.000Z');
  assert.match(readBookingForm({ start_date: '2026-12-04', start_time: '10:00', end_date: '2026-12-01', end_time: '10:00' }, now).error, /after pickup/);
  assert.match(readBookingForm({ start_date: '2026-11-01', start_time: '10:00', end_date: '2026-11-04', end_time: '10:00' }, now).error, /passed/);
  assert.match(readBookingForm({}, now).error, /choose/);
});

test('quote lists free vehicles of the type, cheapest first, with totals', () => {
  const vehicles = [
    { _id: 'a', name: 'Innova', type: 'car', dailyRate: 3500 },
    { _id: 'b', name: 'Swift', type: 'car', dailyRate: 1800 },
    { _id: 'c', name: 'Baleno', type: 'car', dailyRate: 2000 },
    { _id: 'd', name: 'Activa', type: 'bike', dailyRate: 400 },
    { _id: 'e', name: 'Old car', type: 'car', dailyRate: 100, active: false },
  ];
  const bookings = [{ vehicleId: 'c', status: 'confirmed', startAt: '2026-12-02T04:30:00Z', endAt: '2026-12-06T04:30:00Z' }];
  const q = buildQuote({ vehicles, bookings, type: 'car', startAt: new Date('2026-12-01T04:30:00Z'), endAt: new Date('2026-12-04T04:30:00Z') });
  assert.equal(q.days, 3);
  assert.deepEqual(q.options.map((o) => o.id), ['b', 'a', 'any']);
  assert.equal(q.options[0].description, '₹1,800/day · ₹5,400 total');
  const none = buildQuote({ vehicles: [], bookings: [], type: 'car', startAt: new Date('2026-12-01T04:30:00Z'), endAt: new Date('2026-12-02T04:30:00Z') });
  assert.deepEqual(none.options.map((o) => o.id), ['any']);
  assert.match(none.summary, /no car is free/);
});

test('licence form checks', () => {
  const booking = { endAt: '2026-12-05T04:30:00Z' };
  const ok = readLicenceForm({ lic_name: 'Rahul Naik', lic_no: 'ga07 2019-0012345', lic_expiry: '2030-01-01', consent: true }, booking);
  assert.equal(ok.licNo, 'GA0720190012345');
  assert.match(readLicenceForm({ lic_name: 'Rahul', lic_no: 'GA0720190012345', lic_expiry: '2026-12-01', consent: true }, booking).error, /expires before/);
  assert.match(readLicenceForm({ lic_name: 'Rahul', lic_no: 'GA07', lic_expiry: '2030-01-01', consent: true }, booking).error, /full driving licence/);
  assert.match(readLicenceForm({ lic_name: 'Rahul', lic_no: 'GA0720190012345', lic_expiry: '2030-01-01', consent: false }, booking).error, /agree/);
});

test('webhook: a finished form arrives as a customer message with its answers', () => {
  const body = {
    entry: [{ changes: [{ field: 'messages', value: {
      metadata: { phone_number_id: '111' },
      contacts: [{ wa_id: '919812345678', profile: { name: 'Rahul' } }],
      messages: [{ from: '919812345678', id: 'wamid.F', timestamp: '1764500000', type: 'interactive',
        interactive: { type: 'nfm_reply', nfm_reply: { name: 'flow', body: 'Sent', response_json: '{"flow_token":"tok","form":"booking","vehicle":"b","name":"Rahul"}' } } }],
    } }] }],
  };
  const [e] = parseWebhook(body);
  assert.equal(e.kind, 'in');
  assert.equal(e.text, '[Form] Booking request sent');
  assert.deepEqual(e.flow, { flow_token: 'tok', form: 'booking', vehicle: 'b', name: 'Rahul' });
  body.entry[0].changes[0].value.messages[0].interactive.nfm_reply.response_json = 'not json';
  assert.equal(parseWebhook(body)[0].flow, undefined);
});
