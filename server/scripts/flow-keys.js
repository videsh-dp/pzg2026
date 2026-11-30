// Creates the RSA key pair for WhatsApp forms (Flows endpoint encryption).
//   npm run flow-keys            → server/keys/flow-private.pem (+ flow-public.pem)
//   npm run flow-keys -- --force → replace existing keys (then run Settings → Set up again)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../keys');
const priv = path.join(dir, 'flow-private.pem');
if (fs.existsSync(priv) && !process.argv.includes('--force')) {
  console.log(`Key already exists: ${priv}\nUse --force to replace it.`);
  process.exit(0);
}
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(priv, privateKey, { mode: 0o600 });
fs.writeFileSync(path.join(dir, 'flow-public.pem'), publicKey);
console.log(`Created ${priv}\n\nIn server/.env set:\n  WA_FLOW_PRIVATE_KEY_FILE=keys/flow-private.pem\n\nThen open Settings → WhatsApp automation → Set up messages & forms (uploads the public key to WhatsApp).`);
