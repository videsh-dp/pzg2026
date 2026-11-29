import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { encrypt, decrypt, hasKey } from '../src/secretbox.js';

const KEY = crypto.randomBytes(32).toString('hex');

test('secretbox round-trips and hides the token', () => {
  const box = encrypt('EAAG-secret-token', KEY);
  assert.match(box, /^v1\./);
  assert.ok(!box.includes('EAAG'));
  assert.equal(decrypt(box, KEY), 'EAAG-secret-token');
  assert.notEqual(encrypt('same', KEY), encrypt('same', KEY)); // random IV
});

test('secretbox rejects a wrong key or a tampered box', () => {
  const box = encrypt('token', KEY);
  assert.throws(() => decrypt(box, crypto.randomBytes(32).toString('hex')));
  const parts = box.split('.');
  parts[3] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => decrypt(parts.join('.'), KEY));
});

test('secretbox key validation', () => {
  assert.equal(hasKey(KEY), true);
  assert.equal(hasKey('short'), false);
  assert.equal(hasKey(''), false);
  assert.throws(() => encrypt('x', 'short'), /TOKEN_ENC_KEY/);
  assert.equal(decrypt('', KEY), '');
});
