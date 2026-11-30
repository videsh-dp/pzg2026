// Pure WhatsApp helpers: no database, no network. Unit-tested in server/test/whatsapp-core.test.js.
import crypto from 'node:crypto';

const HOUR = 36e5;

// Meta signs every webhook POST with your App Secret: header "X-Hub-Signature-256: sha256=<hex>".
export function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const given = header.slice(7);
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
}

// The WhatsApp button on the Google listing pre-fills "Hi, I found you on Google…".
export const fromGoogle = (text) => /^\s*hi,?\s+i\s+found\s+you\s+on\s+google/i.test(text || '');

export function messageText(m) {
  switch (m?.type) {
    case 'text': return m.text?.body || '';
    case 'button': return m.button?.text || '';
    case 'interactive':
      if (m.interactive?.type === 'nfm_reply') return '[Form] ' + (flowReply(m)?.form === 'verify' ? 'Licence details sent' : 'Booking request sent');
      return m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '[Reply]';
    case 'image': return '[Photo]' + (m.image?.caption ? ' ' + m.image.caption : '');
    case 'video': return '[Video]' + (m.video?.caption ? ' ' + m.video.caption : '');
    case 'document': return '[Document]' + (m.document?.filename ? ' ' + m.document.filename : '');
    case 'audio': return '[Voice note]';
    case 'sticker': return '[Sticker]';
    case 'location': return '[Location]' + (m.location?.name ? ' ' + m.location.name : '');
    case 'contacts': return '[Contact card]';
    case 'reaction': return m.reaction?.emoji ? `[Reaction ${m.reaction.emoji}]` : '[Reaction]';
    default: return `[${m?.type || 'message'}]`;
  }
}

// A finished WhatsApp form: interactive.nfm_reply.response_json is a JSON string with flow_token + the answers.
export function flowReply(m) {
  const raw = m?.interactive?.type === 'nfm_reply' ? m.interactive.nfm_reply?.response_json : null;
  if (!raw) return null;
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return data && typeof data === 'object' && data.flow_token ? data : null;
  } catch {
    return null;
  }
}

const tsToDate = (ts) => (ts ? new Date(Number(ts) * 1000) : new Date());

// Flatten a webhook payload into simple events:
//   { kind: 'in' }     a customer messaged the business (with `flow` when it is a finished form)
//   { kind: 'echo' }   the owner sent a message from the WhatsApp Business app (coexistence)
//   { kind: 'status' } delivery/read status of a message we sent through the API
export function parseWebhook(body) {
  const events = [];
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const phoneNumberId = v.metadata?.phone_number_id;
      if (change.field === 'messages') {
        const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile?.name || '']));
        for (const m of v.messages || []) {
          if (m.type === 'reaction' || m.type === 'unsupported' || m.type === 'system') continue;
          const ev = { kind: 'in', phoneNumberId, waId: m.from, name: names[m.from] || '', id: m.id, at: tsToDate(m.timestamp), type: m.type, text: messageText(m) };
          const flow = flowReply(m);
          if (flow) ev.flow = flow;
          events.push(ev);
        }
        for (const s of v.statuses || []) {
          events.push({ kind: 'status', phoneNumberId, id: s.id, status: s.status, waId: s.recipient_id });
        }
      } else if (change.field === 'smb_message_echoes') {
        for (const m of v.message_echoes || []) {
          events.push({ kind: 'echo', phoneNumberId, waId: m.to, id: m.id, at: tsToDate(m.timestamp), type: m.type, text: messageText(m) });
        }
      }
    }
  }
  return events;
}

export function hourIn(date, timeZone = 'Asia/Kolkata') {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(date));
}

// Night window may cross midnight (e.g. 22 → 7).
export function isNight(date, from = 22, to = 7, timeZone = 'Asia/Kolkata') {
  const h = hourIn(date, timeZone);
  if (from === to) return false;
  return from > to ? h >= from || h < to : h >= from && h < to;
}

const findLast = (arr, fn) => { for (let i = arr.length - 1; i >= 0; i--) if (fn(arr[i])) return arr[i]; return null; };
const ago = (now, d) => now - new Date(d).getTime();

// Decide whether PingZest should auto-reply to a customer's new message.
//   prior: this customer's earlier messages (oldest first), each { direction: 'in'|'out', source: 'customer'|'phone'|'auto', at }
// Rules:
//   • off unless enabled
//   • stay quiet if the owner replied from his phone in the last 12h (he's handling it)
//   • never two auto-replies within 2 minutes (customer sending several messages in a row)
//   • new conversation (no customer message in 12h) → welcome message (+ night note at night)
//   • ongoing conversation at night → night note, at most once every 6h
export function decideAutoReply({ now = Date.now(), settings, prior = [] }) {
  const t = typeof now === 'number' ? now : now.getTime();
  if (!settings?.enabled) return null;
  const lastPhone = findLast(prior, (m) => m.direction === 'out' && m.source === 'phone');
  if (lastPhone && ago(t, lastPhone.at) < 12 * HOUR) return null;
  const lastAuto = findLast(prior, (m) => m.source === 'auto');
  if (lastAuto && ago(t, lastAuto.at) < 2 * 60 * 1000) return null;
  const lastIn = findLast(prior, (m) => m.direction === 'in');
  const night = isNight(new Date(t), settings.nightFrom ?? 22, settings.nightTo ?? 7, settings.timeZone);
  const welcome = (settings.welcome || '').trim();
  const nightText = (settings.night || '').trim();
  const isNew = !lastIn || ago(t, lastIn.at) > 12 * HOUR;
  if (isNew && welcome) return { kind: 'welcome', text: night && nightText ? `${welcome}\n\n${nightText}` : welcome };
  if (night && nightText && (!lastAuto || ago(t, lastAuto.at) > 6 * HOUR)) return { kind: 'night', text: nightText };
  return null;
}

export const fillBusiness = (text, business) => String(text || '').replace(/\{business\}/g, business?.name || '');

export const DEFAULT_WELCOME = 'Hi! Thanks for messaging {business}. To check availability, please send:\n1. Pickup date and time\n2. Return date and time\n3. Car or bike/scooter\n4. Pickup point\nWe will reply with the rate shortly.';
export const DEFAULT_NIGHT = "We're closed for the night and will reply by 8 am. Meanwhile, share your dates and the vehicle you need.";
