// Runs every minute: sends automatic booking messages that are due, and deletes old licence details.
import { Business, Booking, Message } from '../models.js';
import { env } from '../env.js';
import { dueAutoMessages } from './automation.js';
import { reviewLink } from './messages.js';
import { sendBookingMessage } from './outbox.js';

const DAY = 864e5;
let running = false;
let kickTimer = null;

async function runForBusiness(biz, now) {
  const bookings = await Booking.find({
    businessId: biz._id,
    status: { $in: ['confirmed', 'picked', 'returned', 'closed'] },
    endAt: { $gte: new Date(+now - 8 * DAY) },
    startAt: { $lte: new Date(+now + 60 * DAY) },
  });
  if (!bookings.length) return;
  const msgs = await Message.find({ businessId: biz._id, bookingId: { $in: bookings.map((b) => b._id) }, status: { $ne: 'failed' } })
    .select('bookingId kind via').lean();
  // Failed automatic sends still count, so a broken template doesn't retry every minute.
  const failedAuto = await Message.find({ businessId: biz._id, bookingId: { $in: bookings.map((b) => b._id) }, status: 'failed', via: 'auto' })
    .select('bookingId kind').lean();
  const sentBy = new Map();
  for (const m of [...msgs, ...failedAuto]) {
    const k = String(m.bookingId);
    if (!sentBy.has(k)) sentBy.set(k, new Set());
    sentBy.get(k).add(m.kind);
  }
  const a = biz.waCloud?.autoReply || {};
  const night = { from: a.nightFrom ?? 22, to: a.nightTo ?? 7 };
  for (const b of bookings) {
    const due = dueAutoMessages({
      booking: b, sent: sentBy.get(String(b._id)) || new Set(), now, settings: biz.automation?.toObject?.() || biz.automation,
      night, hasVerifyForm: !!biz.waCloud?.flows?.verify, hasReviewLink: !!reviewLink(biz),
    });
    for (const kind of due) await sendBookingMessage(biz, b, kind, { via: 'auto' });
  }
}

// Licence details: kept until 30 days after the trip (DPDP data minimisation).
async function purgeLicenceDetails(now) {
  const r = await Booking.updateMany({ verify: { $ne: null }, endAt: { $lt: new Date(+now - 30 * DAY) } }, { $set: { verify: null } });
  if (r.modifiedCount) console.log(`[whatsapp] deleted licence details from ${r.modifiedCount} old booking(s)`);
}

export async function tick(now = new Date()) {
  if (running) return;
  running = true;
  try {
    const businesses = await Business.find({ 'automation.enabled': true, 'waCloud.phoneNumberId': { $nin: ['', null] } });
    for (const biz of businesses) {
      try { await runForBusiness(biz, now); } catch (e) { console.error(`[whatsapp] automation failed for ${biz.name}:`, e.message); }
    }
    await purgeLicenceDetails(now);
  } catch (e) {
    console.error('[whatsapp] scheduler error:', e.message);
  } finally {
    running = false;
  }
}

// Run soon after a booking changes (e.g. confirmed → send the confirmation now, not in a minute).
export function kickScheduler() {
  clearTimeout(kickTimer);
  kickTimer = setTimeout(tick, 1500);
  kickTimer.unref?.();
}

export function startScheduler() {
  const secs = Math.max(15, Number(env('AUTOMATION_TICK_SECONDS')) || 60);
  setInterval(tick, secs * 1000).unref();
  setTimeout(tick, 5000).unref();
  console.log(`Automatic WhatsApp messages: checking every ${secs}s`);
}
