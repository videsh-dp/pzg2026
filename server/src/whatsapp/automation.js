// When to send automatic booking messages. Pure: unit-tested in server/test/automation.test.js.
import { isNight } from './core.js';

const HOUR = 36e5;
const DAY = 24 * HOUR;

export const AUTO_KINDS = ['confirm', 'verify', 'pickup', 'ret', 'refund', 'review'];

export const AUTOMATION_DEFAULTS = {
  enabled: false,
  confirm: true, verify: true, pickup: true, ret: true, refund: true, review: true,
  bookingForm: true, // the welcome auto-reply carries the "Check prices" booking form
  leadHours: 3, // reminders this long before pickup / return
  reviewDelayHours: 3, // review request this long after the return
};

// Free-form messages are allowed for 24h after the customer's last message (5-minute safety margin).
export const windowOpen = (lastInboundAt, now = Date.now()) =>
  !!lastInboundAt && +now - +new Date(lastInboundAt) < DAY - 5 * 60 * 1000;

// Reminder time: `lead` hours before `t`, moved earlier if that falls at night (e.g. 5 am → 9 pm the evening before).
export function reminderAt(t, leadHours, night) {
  let x = +new Date(t) - leadHours * HOUR;
  for (let i = 0; i < 24 && isNight(new Date(x), night.from, night.to); i++) x -= HOUR;
  return x;
}

// First moment at or after `t` that is not at night (e.g. 11 pm → 7 am next morning).
export function afterNight(t, night) {
  let x = +new Date(t);
  for (let i = 0; i < 24 && isNight(new Date(x), night.from, night.to); i++) x += HOUR;
  return x;
}

// Which automatic messages are due for one booking right now, in sending order.
//   sent: Set of message kinds already sent for this booking (by tap, by the app or automatically)
//   settings: business automation settings (AUTOMATION_DEFAULTS shape)
//   night: { from, to } quiet hours (IST)
//   hasVerifyForm / hasReviewLink: what this business has set up
export function dueAutoMessages({ booking: b, sent, now = Date.now(), settings, night, hasVerifyForm, hasReviewLink }) {
  const s = { ...AUTOMATION_DEFAULTS, ...settings };
  if (!s.enabled) return [];
  const t = +now;
  const start = +new Date(b.startAt);
  const end = +new Date(b.endAt);
  const quiet = isNight(new Date(t), night.from, night.to);
  const confirmedAt = b.confirmedAt ? +new Date(b.confirmedAt) : null;
  const returnedAt = b.returnedAt ? +new Date(b.returnedAt) : null;
  const out = [];

  if (b.status === 'confirmed') {
    // Only bookings confirmed recently: turning automation on must not message old bookings.
    if (s.confirm && !sent.has('confirm') && confirmedAt && t - confirmedAt < DAY && t < start) out.push('confirm');
    if (s.verify && hasVerifyForm && !sent.has('verify') && !b.verify && confirmedAt && !quiet && t < start - HOUR) out.push('verify');
    const bookedAt = confirmedAt ?? +new Date(b.createdAt || t);
    if (s.pickup && !sent.has('pickup') && !quiet && start - bookedAt > 6 * HOUR
      && t >= reminderAt(start, s.leadHours, night) && t < start) out.push('pickup');
  }

  if (b.status === 'picked' && s.ret && !sent.has('ret') && !quiet && end - start > 6 * HOUR
    && t >= reminderAt(end, s.leadHours, night) && t < end) out.push('ret');

  if (['returned', 'closed'].includes(b.status) && returnedAt) {
    if (s.refund && !sent.has('refund') && (b.ret?.refund ?? 0) > 0 && t - returnedAt < DAY) out.push('refund');
    if (s.review && hasReviewLink && !sent.has('review') && t - returnedAt < 7 * DAY
      && t >= afterNight(returnedAt + s.reviewDelayHours * HOUR, night)) out.push('review');
  }
  return out;
}

// Clamp owner-entered automation settings.
export function cleanAutomation(input = {}) {
  const out = {};
  for (const k of ['enabled', 'bookingForm', ...AUTO_KINDS]) if (input[k] !== undefined) out[k] = !!input[k];
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || lo)));
  if (input.leadHours !== undefined) out.leadHours = clamp(input.leadHours, 1, 12);
  if (input.reviewDelayHours !== undefined) out.reviewDelayHours = clamp(input.reviewDelayHours, 1, 48);
  return out;
}
