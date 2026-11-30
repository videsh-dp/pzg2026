import { Business, Customer, Message, WaMessage } from '../models.js';
import { normPhone } from '../util.js';
import { decideAutoReply, fillBusiness, fromGoogle, isNight } from './core.js';
import { sendText } from './send.js';
import { sendBookingForm } from './outbox.js';
import { handleFlowReply } from './formflows.js';

const log = (...a) => console.log('[whatsapp]', ...a);

export async function handleEvents(events) {
  for (const e of events) {
    try {
      await handleOne(e);
    } catch (err) {
      console.error('[whatsapp] failed to handle event', e.kind, e.id, '-', err.message);
    }
  }
}

async function handleOne(e) {
  if (!e.phoneNumberId) return;
  const biz = await Business.findOne({ 'waCloud.phoneNumberId': e.phoneNumberId });
  if (!biz) return log(`no business has phone number ID ${e.phoneNumberId}. Add it in Settings → WhatsApp automation.`);
  const businessId = biz._id;

  if (e.kind === 'status') {
    await WaMessage.updateOne({ businessId, waMessageId: e.id }, { status: e.status });
    await Message.updateOne({ businessId, waMessageId: e.id }, { status: e.status });
    return;
  }
  if (e.id && (await WaMessage.exists({ waMessageId: e.id }))) return; // Meta may resend the same event

  const phone = normPhone(e.waId);
  let customer = await Customer.findOne({ businessId, phone });
  if (!customer) {
    customer = await Customer.create({
      businessId, phone, name: e.name || `+${phone}`,
      source: e.kind === 'in' && fromGoogle(e.text) ? 'google' : 'whatsapp',
    });
    log(`new customer ${customer.name} (${customer.source})`);
  } else if (e.kind === 'in' && e.name && customer.name.startsWith('+')) {
    customer.name = e.name;
    await customer.save();
  }

  const prior = (await WaMessage.find({ businessId, customerId: customer._id }).sort({ at: -1 }).limit(50).lean()).reverse();

  await WaMessage.create({
    businessId, customerId: customer._id,
    direction: e.kind === 'in' ? 'in' : 'out',
    source: e.kind === 'in' ? 'customer' : 'phone',
    type: e.type, text: e.text, waMessageId: e.id, at: e.at,
  });
  if (e.kind !== 'in') return;

  // A finished form: create the booking request / thank them. No auto-reply on top.
  if (e.flow) {
    const text = await handleFlowReply(biz, customer, e.flow);
    if (text) await WaMessage.create({ businessId, customerId: customer._id, direction: 'out', source: 'auto', type: 'text', text, status: 'sent', at: new Date() });
    return;
  }

  const decision = decideAutoReply({ now: Date.now(), settings: biz.waCloud?.autoReply, prior });
  if (!decision) return;

  // New chat + forms set up: the welcome carries the "Check prices" booking form.
  if (decision.kind === 'welcome' && biz.waCloud?.flows?.booking && biz.automation?.bookingForm !== false) {
    const a = biz.waCloud.autoReply || {};
    let body = `Hi! Thanks for messaging ${biz.name}. Tap below to check prices and availability, or just type your dates.`;
    if (a.night && isNight(new Date(), a.nightFrom ?? 22, a.nightTo ?? 7)) body += `\n\n${fillBusiness(a.night, biz)}`;
    try {
      await sendBookingForm(biz, customer, { body, via: 'auto' });
      return log(`auto-replied (welcome with booking form) to ${customer.name}`);
    } catch (err) {
      log(`booking form failed, sending text welcome instead: ${err.message}`);
    }
  }

  const text = fillBusiness(decision.text, biz);
  const id = await sendText(biz, e.waId, text);
  await WaMessage.create({
    businessId, customerId: customer._id, direction: 'out', source: 'auto', type: 'text', text,
    waMessageId: id || undefined, status: 'sent', at: new Date(),
  });
  log(`auto-replied (${decision.kind}) to ${customer.name}`);
}
