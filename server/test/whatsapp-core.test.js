// Run: npm test -w server   (uses Node's built-in test runner, no extra packages)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifySignature, parseWebhook, decideAutoReply, isNight, fromGoogle, fillBusiness } from '../src/whatsapp/core.js';

const H = 36e5;
// 2026-11-30 15:00 IST = 09:30 UTC (day); 2026-11-30 23:30 IST = 18:00 UTC (night)
const DAY = Date.parse('2026-11-30T09:30:00Z');
const NIGHT = Date.parse('2026-11-30T18:00:00Z');
const settings = { enabled: true, welcome: 'Hi from {business}', night: 'Closed now', nightFrom: 22, nightTo: 7 };

test('verifySignature accepts a valid Meta signature and rejects others', () => {
  const body = Buffer.from('{"a":1}');
  const sig = 'sha256=' + crypto.createHmac('sha256', 'secret').update(body).digest('hex');
  assert.equal(verifySignature(body, sig, 'secret'), true);
  assert.equal(verifySignature(body, sig, 'other'), false);
  assert.equal(verifySignature(body, 'sha256=abc', 'secret'), false);
  assert.equal(verifySignature(body, undefined, 'secret'), false);
  assert.equal(verifySignature(body, sig, ''), false);
});

test('parseWebhook reads customer messages, names, statuses and coexistence echoes', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [
        {
          field: 'messages',
          value: {
            metadata: { phone_number_id: '111' },
            contacts: [{ wa_id: '919800000001', profile: { name: 'Ravi' } }],
            messages: [
              { from: '919800000001', id: 'wamid.A', timestamp: '1795960000', type: 'text', text: { body: 'Hi, I found you on Google. I need a car' } },
              { from: '919800000001', id: 'wamid.B', timestamp: '1795960010', type: 'image', image: { caption: 'licence' } },
              { from: '919800000001', id: 'wamid.R', timestamp: '1795960011', type: 'reaction', reaction: { emoji: '👍' } },
            ],
            statuses: [{ id: 'wamid.OUT', status: 'read', recipient_id: '919800000001' }],
          },
        },
        {
          field: 'smb_message_echoes',
          value: { metadata: { phone_number_id: '111' }, message_echoes: [{ to: '919800000001', id: 'wamid.E', timestamp: '1795960020', type: 'text', text: { body: 'Yes available' } }] },
        },
      ],
    }],
  };
  const ev = parseWebhook(payload);
  assert.equal(ev.length, 4); // reaction skipped
  assert.deepEqual(ev.map((e) => e.kind), ['in', 'in', 'status', 'echo']);
  assert.equal(ev[0].name, 'Ravi');
  assert.equal(ev[0].phoneNumberId, '111');
  assert.equal(ev[1].text, '[Photo] licence');
  assert.equal(ev[2].status, 'read');
  assert.equal(ev[3].text, 'Yes available');
  assert.equal(ev[3].waId, '919800000001');
  assert.equal(fromGoogle(ev[0].text), true);
  assert.equal(fromGoogle('hello'), false);
});

test('parseWebhook tolerates empty or odd payloads', () => {
  assert.deepEqual(parseWebhook(null), []);
  assert.deepEqual(parseWebhook({ entry: [{ changes: [{ field: 'account_update', value: {} }] }] }), []);
});

test('isNight handles windows that cross midnight (IST)', () => {
  assert.equal(isNight(new Date(DAY), 22, 7), false);
  assert.equal(isNight(new Date(NIGHT), 22, 7), true);
  assert.equal(isNight(new Date(Date.parse('2026-11-30T01:00:00Z')), 22, 7), true); // 06:30 IST
  assert.equal(isNight(new Date(Date.parse('2026-11-30T02:00:00Z')), 22, 7), false); // 07:30 IST
});

test('auto-reply: off when disabled', () => {
  assert.equal(decideAutoReply({ now: DAY, settings: { ...settings, enabled: false }, prior: [] }), null);
});

test('auto-reply: welcome for a new conversation in the day', () => {
  const d = decideAutoReply({ now: DAY, settings, prior: [] });
  assert.deepEqual(d, { kind: 'welcome', text: 'Hi from {business}' });
  assert.equal(fillBusiness(d.text, { name: 'Sunny Tours' }), 'Hi from Sunny Tours');
});

test('auto-reply: welcome plus night note for a new conversation at night', () => {
  const d = decideAutoReply({ now: NIGHT, settings, prior: [] });
  assert.equal(d.kind, 'welcome');
  assert.equal(d.text, 'Hi from {business}\n\nClosed now');
});

test('auto-reply: quiet when the owner replied from his phone recently', () => {
  const prior = [
    { direction: 'in', source: 'customer', at: DAY - 3 * H },
    { direction: 'out', source: 'phone', at: DAY - 2 * H },
  ];
  assert.equal(decideAutoReply({ now: DAY, settings, prior }), null);
  assert.equal(decideAutoReply({ now: NIGHT, settings, prior: [{ direction: 'out', source: 'phone', at: NIGHT - H }] }), null);
});

test('auto-reply: no second welcome in an ongoing day conversation', () => {
  const prior = [
    { direction: 'in', source: 'customer', at: DAY - 10 * 60e3 },
    { direction: 'out', source: 'auto', at: DAY - 9 * 60e3 },
  ];
  assert.equal(decideAutoReply({ now: DAY, settings, prior }), null);
});

test('auto-reply: never twice within 2 minutes', () => {
  const prior = [
    { direction: 'in', source: 'customer', at: NIGHT - 30 * H },
    { direction: 'out', source: 'auto', at: NIGHT - 60e3 },
  ];
  assert.equal(decideAutoReply({ now: NIGHT, settings, prior }), null);
});

test('auto-reply: night note in an ongoing conversation, at most every 6h', () => {
  const ongoing = [{ direction: 'in', source: 'customer', at: NIGHT - H }];
  assert.deepEqual(decideAutoReply({ now: NIGHT, settings, prior: ongoing }), { kind: 'night', text: 'Closed now' });
  const recentNight = [...ongoing, { direction: 'out', source: 'auto', at: NIGHT - 30 * 60e3 }];
  assert.equal(decideAutoReply({ now: NIGHT, settings, prior: recentNight }), null);
});

test('auto-reply: owner reply older than 12h does not block a new welcome', () => {
  const prior = [
    { direction: 'in', source: 'customer', at: DAY - 30 * H },
    { direction: 'out', source: 'phone', at: DAY - 29 * H },
  ];
  assert.equal(decideAutoReply({ now: DAY, settings, prior })?.kind, 'welcome');
});
