// The RSA key pair for the WhatsApp Flows endpoint. Meta encrypts form data with the public key
// (uploaded per phone number by POST /api/whatsapp/setup); only this server can read it.
//   Create one: npm run flow-keys   (writes server/keys/flow-private.pem, git-ignored)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../env.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let cached = null;

// WA_FLOW_PRIVATE_KEY (PEM, with \n for line breaks) or WA_FLOW_PRIVATE_KEY_FILE (path, relative to server/).
export function flowPrivateKey() {
  if (cached) return cached;
  let pem = env('WA_FLOW_PRIVATE_KEY').replace(/\\n/g, '\n');
  const file = env('WA_FLOW_PRIVATE_KEY_FILE');
  if (!pem && file) {
    const p = path.isAbsolute(file) ? file : path.join(serverDir, file);
    if (!fs.existsSync(p)) return null;
    pem = fs.readFileSync(p, 'utf8');
  }
  if (!pem) return null;
  cached = crypto.createPrivateKey({ key: pem, format: 'pem', passphrase: env('WA_FLOW_PRIVATE_KEY_PASSPHRASE') || undefined });
  return cached;
}

export function flowKeyReady() {
  try { return !!flowPrivateKey(); } catch { return false; }
}

export const flowPublicKeyPem = () => crypto.createPublicKey(flowPrivateKey()).export({ type: 'spki', format: 'pem' });
