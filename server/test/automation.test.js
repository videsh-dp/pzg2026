// Automatic booking messages: timing rules, 24h window, message wording and Meta template params.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dueAutoMessages, reminderAt, afterNight, windowOpen, cleanAutomation } from '../src/whatsapp/automation.js';
import { fillText, templateParams, templateDefinition, cleanParam, META_TEMPLATES, reviewLink } from '../src/whatsapp/messages.js';

const H = 36e5;
const night = { from: 22, to: 7 };
const ist = (s) => new Date(`${s}+05:30`).getTime(); // '2026-12-01T10:00:00' → ms
const on = { enabled: true };
const due = (booking, now, extra = {}) =>
  dueAutoMessages({ booking, sent: new Set(extra.sent || []), now, settings: { ...on, ...extra.settings }, night, hasVerifyForm: extra.verifyForm ?? true, hasReviewLink: extra.reviewLink ?? true });

test('nothing is sent while automation is off', () => {
  const b = { status: 'confirmed', confirmedAt: ist('2026-12-01T09:00:00'), startAt: ist('2026-12-03T10:00:00'), endAt: ist('2026-12-05T10:00:00') };
  assert.deepEqual(dueAutoMessages({ booking: b, sent: new Set(), now: ist('2026-12-01T09:01:00'), settings: {}, night, hasVerifyForm: true, hasReviewLink: true }), []);
});

test('confirmation + licence form right after confirming', () => {
  const b = { status: 'confirmed', confirmedAt: ist('2026-12-01T09:00:00'), startAt: ist('2026-12-03T10:00:00'), endAt: ist('2026-12-05T10:00:00') };
  assert.deepEqual(due(b, ist('2026-12-01T09:01:00')), ['confirm', 'verify']);
  assert.deepEqual(due(b, ist('2026-12-01T09:01:00'), { sent: ['confirm'] }), ['verify']);
  assert.deepEqual(due(b, ist('2026-12-01T09:01:00'), { verifyForm: false }), ['confirm']);
  assert.deepEqual(due({ ...b, verify: { licNo: 'X' } }, ist('2026-12-01T09:01:00'), { sent: ['confirm'] }), []);
});

test('old confirmed bookings are not messaged when automation is switched on', () => {
  const b = { status: 'confirmed', confirmedAt: null, createdAt: ist('2026-11-20T09:00:00'), startAt: ist('2026-12-03T10:00:00'), endAt: ist('2026-12-05T10:00:00') };
  assert.deepEqual(due(b, ist('2026-12-01T09:00:00')), []);
  const stale = { ...b, confirmedAt: ist('2026-11-28T09:00:00') };
  assert.deepEqual(due(stale, ist('2026-12-01T09:00:00'), { sent: [] }).includes('confirm'), false);
});

test('pickup reminder: lead hours before, moved to the evening before if that is at night', () => {
  // 10 am pickup, 3h lead → 7 am (not night: night ends at 7)
  assert.equal(reminderAt(ist('2026-12-03T10:00:00'), 3, night), ist('2026-12-03T07:00:00'));
  // 8 am pickup → 5 am is night → step back to 9 pm the evening before
  assert.equal(reminderAt(ist('2026-12-03T08:00:00'), 3, night), ist('2026-12-02T21:00:00'));
  const b = { status: 'confirmed', confirmedAt: ist('2026-12-01T09:00:00'), startAt: ist('2026-12-03T10:00:00'), endAt: ist('2026-12-05T10:00:00') };
  const sent = ['confirm', 'verify'];
  assert.deepEqual(due(b, ist('2026-12-03T06:59:00'), { sent }), []); // too early (and night)
  assert.deepEqual(due(b, ist('2026-12-03T07:00:00'), { sent }), ['pickup']);
  assert.deepEqual(due(b, ist('2026-12-03T10:00:00'), { sent }), []); // pickup time passed
  assert.deepEqual(due(b, ist('2026-12-03T08:00:00'), { sent: [...sent, 'pickup'] }), []);
});

test('no pickup reminder for last-minute bookings or at night', () => {
  const lastMinute = { status: 'confirmed', confirmedAt: ist('2026-12-03T06:00:00'), startAt: ist('2026-12-03T10:00:00'), endAt: ist('2026-12-05T10:00:00') };
  assert.deepEqual(due(lastMinute, ist('2026-12-03T08:00:00'), { sent: ['confirm', 'verify'] }), []);
  const early = { status: 'confirmed', confirmedAt: ist('2026-12-01T09:00:00'), startAt: ist('2026-12-03T08:00:00'), endAt: ist('2026-12-05T10:00:00') };
  assert.deepEqual(due(early, ist('2026-12-02T23:00:00'), { sent: ['confirm', 'verify'] }), []); // due since 9 pm, but it's night now
  assert.deepEqual(due(early, ist('2026-12-03T07:00:00'), { sent: ['confirm', 'verify'] }), ['pickup']);
});

test('return reminder before the vehicle is due back', () => {
  const b = { status: 'picked', startAt: ist('2026-12-03T10:00:00'), endAt: ist('2026-12-05T18:00:00') };
  assert.deepEqual(due(b, ist('2026-12-05T14:59:00')), []);
  assert.deepEqual(due(b, ist('2026-12-05T15:00:00')), ['ret']);
  assert.deepEqual(due(b, ist('2026-12-05T15:00:00'), { settings: { ret: false } }), []);
  assert.deepEqual(due(b, ist('2026-12-05T18:30:00')), []);
});

test('refund note at once, review request after the delay (never at night)', () => {
  const b = { status: 'returned', startAt: ist('2026-12-03T10:00:00'), endAt: ist('2026-12-05T18:00:00'), returnedAt: ist('2026-12-05T17:00:00'), ret: { refund: 3000 } };
  assert.deepEqual(due(b, ist('2026-12-05T17:01:00')), ['refund']);
  assert.deepEqual(due(b, ist('2026-12-05T20:00:00'), { sent: ['refund'] }), ['review']);
  assert.deepEqual(due({ ...b, ret: { refund: 0 } }, ist('2026-12-05T17:01:00')), []);
  assert.deepEqual(due(b, ist('2026-12-05T20:00:00'), { sent: ['refund'], reviewLink: false }), []);
  assert.deepEqual(due(b, ist('2026-12-05T20:00:00'), { sent: ['refund', 'review'] }), []); // owner already asked
  // returned at 9 pm → 3h later is midnight → waits for 7 am
  const late = { ...b, returnedAt: ist('2026-12-05T21:00:00') };
  assert.equal(afterNight(ist('2026-12-06T00:00:00'), night), ist('2026-12-06T07:00:00'));
  assert.deepEqual(due(late, ist('2026-12-06T00:30:00'), { sent: ['refund'] }), []);
  assert.deepEqual(due(late, ist('2026-12-06T07:00:00'), { sent: ['refund'] }), ['review']);
  // closed bookings still get the review request, but not after a week
  assert.deepEqual(due({ ...b, status: 'closed' }, ist('2026-12-05T20:00:00'), { sent: ['refund'] }), ['review']);
  assert.deepEqual(due(b, ist('2026-12-13T12:00:00'), { sent: ['refund'] }), []);
});

test('cancelled bookings get nothing', () => {
  const b = { status: 'cancelled', confirmedAt: ist('2026-12-01T09:00:00'), startAt: ist('2026-12-03T10:00:00'), endAt: ist('2026-12-05T10:00:00') };
  assert.deepEqual(due(b, ist('2026-12-01T09:01:00')), []);
});

test('24h customer service window', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  assert.equal(windowOpen(null, now), false);
  assert.equal(windowOpen(new Date(now - 2 * H), now), true);
  assert.equal(windowOpen(new Date(now - 23.97 * H), now), false); // 5-minute safety margin
  assert.equal(windowOpen(new Date(now - 25 * H), now), false);
});

test('cleanAutomation clamps owner input', () => {
  assert.deepEqual(cleanAutomation({ enabled: 'yes', leadHours: 99, reviewDelayHours: 0, junk: 1 }), { enabled: true, leadHours: 12, reviewDelayHours: 1 });
});

const ctx = {
  business: { name: 'Akshay Rentals', placeId: 'ChIJabc', templates: { pickup: 'Pickup {start} at {pickup}, {name}!' } },
  customer: { name: 'Rahul Naik' },
  vehicle: { name: 'Maruti Swift' },
  booking: { startAt: '2026-12-03T04:30:00Z', endAt: '2026-12-05T04:30:00Z', pickupPoint: '', deposit: 3000, ret: { refund: 2500 } },
};

test('free-form text uses the owner\'s own wording, in IST', () => {
  assert.match(fillText('pickup', ctx), /^Pickup .*10:00 am at our shop, Rahul!$/);
  assert.match(fillText('refund', ctx), /₹2,500 has been refunded/);
  assert.match(fillText('review', ctx), /placeid=ChIJabc/);
  assert.equal(fillText('confirm', { ...ctx, customer: { name: '+919812345678' } }).startsWith('Hi there,'), true);
});

test('template params are clean and match each body', () => {
  for (const kind of Object.keys(META_TEMPLATES)) {
    const n = (META_TEMPLATES[kind].body.match(/\{\{\d+\}\}/g) || []).length;
    assert.equal(templateParams(kind, ctx).length, n, kind);
    assert.equal(META_TEMPLATES[kind].example.length, n, `${kind} example`);
    assert.doesNotMatch(META_TEMPLATES[kind].body, /^\{\{|\}\}$/, `${kind} must not start/end with a variable`);
    assert.match(META_TEMPLATES[kind].name, /^[a-z0-9_]+$/);
  }
  assert.equal(cleanParam('a\nb\t c      d'), 'a b c d');
  assert.equal(cleanParam(''), '-');
  assert.deepEqual(templateParams('refund', ctx), ['Rahul', 'Maruti Swift', '2,500', 'Akshay Rentals']);
});

test('licence template carries a FLOW button', () => {
  const def = templateDefinition('verify', '123');
  assert.equal(def.category, 'UTILITY');
  assert.deepEqual(def.components[1].buttons[0], { type: 'FLOW', text: 'Share licence details', flow_id: '123', navigate_screen: 'VERIFY', flow_action: 'navigate' });
  assert.equal(templateDefinition('confirm').components.length, 1);
});

test('review link accepts a Place ID or a pasted link', () => {
  assert.equal(reviewLink({ placeId: 'https://g.page/r/x/review' }), 'https://g.page/r/x/review');
  assert.equal(reviewLink({ placeId: '' }), '');
});
