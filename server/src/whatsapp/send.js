import { decrypt } from '../secretbox.js';
import { graph } from './graph.js';

// Which token to use for a business: its own (from Embedded Signup), else the dev token in .env (Meta test number).
export function tokenFor(business) {
  const box = business?.waCloud?.accessToken;
  if (box) return decrypt(box);
  return process.env.WA_ACCESS_TOKEN || '';
}

// Sends a free-form text message through the WhatsApp Cloud API.
// Free-form text is only allowed within 24h of the customer's last message (service window).
export async function sendText(business, to, body) {
  const token = tokenFor(business);
  if (!token) throw new Error('No WhatsApp token: connect WhatsApp in Settings, or set WA_ACCESS_TOKEN for the test number');
  const data = await graph('POST', `${business.waCloud.phoneNumberId}/messages`, {
    token,
    body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body } },
  });
  return data.messages?.[0]?.id || null;
}
