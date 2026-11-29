// Encrypts secrets (e.g. each business's WhatsApp token) before they go into MongoDB.
// AES-256-GCM with a 32-byte key from TOKEN_ENC_KEY (64 hex chars).
//   Generate one: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
import crypto from 'node:crypto';

function key(hex = process.env.TOKEN_ENC_KEY) {
  if (!hex || !/^[0-9a-f]{64}$/i.test(hex)) throw new Error('TOKEN_ENC_KEY must be 64 hex characters (see server/.env.example)');
  return Buffer.from(hex, 'hex');
}

export const hasKey = (hex = process.env.TOKEN_ENC_KEY) => !!hex && /^[0-9a-f]{64}$/i.test(hex);

// → "v1.<iv>.<tag>.<ciphertext>" (base64url parts)
export function encrypt(plain, hex) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(hex), iv);
  const data = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decrypt(box, hex) {
  if (!box) return '';
  const [v, iv, tag, data] = String(box).split('.');
  if (v !== 'v1' || !iv || !tag || data === undefined) throw new Error('Unreadable secret');
  const d = crypto.createDecipheriv('aes-256-gcm', key(hex), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}
