// Run: npm test -w client
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSignupMessage } from '../src/esignup.js';

const FB = 'https://www.facebook.com';

test('ignores messages from other sites or other types', () => {
  assert.equal(parseSignupMessage('https://evil.example', { type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH' }), null);
  assert.equal(parseSignupMessage('https://notfacebook.com', { type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH' }), null);
  assert.equal(parseSignupMessage(FB, { type: 'OTHER' }), null);
  assert.equal(parseSignupMessage(FB, 'not json'), null);
  assert.equal(parseSignupMessage('garbage', {}), null);
});

test('reads a coexistence finish (string payload)', () => {
  const data = JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING', data: { phone_number_id: '111', waba_id: '222', business_id: '333' } });
  assert.deepEqual(parseSignupMessage(FB, data), { finished: true, event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING', phoneNumberId: '111', wabaId: '222', businessId: '333', coexistence: true });
});

test('reads a normal finish from a facebook subdomain', () => {
  const r = parseSignupMessage('https://business.facebook.com', { type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH', data: { phone_number_id: '1', waba_id: '2' } });
  assert.equal(r.finished, true);
  assert.equal(r.coexistence, false);
});

test('reads cancel and error', () => {
  assert.deepEqual(parseSignupMessage(FB, { type: 'WA_EMBEDDED_SIGNUP', event: 'CANCEL', data: { current_step: 'PHONE_NUMBER_SETUP' } }), { cancelled: true, step: 'PHONE_NUMBER_SETUP', error: '' });
  assert.deepEqual(parseSignupMessage(FB, { type: 'WA_EMBEDDED_SIGNUP', event: 'ERROR', data: { error_message: 'Number in use' } }), { error: 'Number in use' });
});
