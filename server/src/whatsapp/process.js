import { Business, Customer, WaMessage } from '../models.js';
import { normPhone } from '../util.js';
import { decideAutoReply, fillBusiness, fromGoogle } from './core.js';
import { sendText } from './send.js';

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

  const decision = decideAutoReply({ now: Date.now(), settings: biz.waCloud?.autoReply, prior });
  if (!decision) return;
  const text = fillBusiness(decision.text, biz);
  const id = await sendText(e.phoneNumberId, e.waId, text);
  await WaMessage.create({
    businessId, customerId: customer._id, direction: 'out', source: 'auto', type: 'text', text,
    waMessageId: id || undefined, status: 'sent', at: new Date(),
  });
  log(`auto-replied (${decision.kind}) to ${customer.name}`);
}
