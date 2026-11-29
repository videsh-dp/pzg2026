// Sends a free-form text message through the WhatsApp Cloud API.
// Free-form text is only allowed within 24h of the customer's last message (service window).
export async function sendText(phoneNumberId, to, body) {
  const token = process.env.WA_ACCESS_TOKEN;
  if (!token) throw new Error('WA_ACCESS_TOKEN is not set in server/.env');
  const version = process.env.WA_GRAPH_VERSION || 'v23.0';
  const res = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body } }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || `WhatsApp API error ${res.status}`);
  return data.messages?.[0]?.id || null;
}
