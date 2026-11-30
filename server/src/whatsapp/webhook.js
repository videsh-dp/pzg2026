// Meta → PingZest. Mounted at /api/whatsapp BEFORE express.json(), because the signature checks
// need the exact raw body bytes.
//   /webhook  messages, statuses, coexistence echoes, finished forms
//   /flow     encrypted endpoint for WhatsApp forms (prices, licence check)
import express, { Router } from 'express';
import { env } from '../env.js';
import { verifySignature, parseWebhook } from './core.js';
import { handleEvents } from './process.js';
import { decryptFlowRequest, encryptFlowResponse } from './flows.js';
import { flowPrivateKey } from './flowkeys.js';
import { handleFlowRequest } from './formflows.js';

const r = Router();

// One-time verification when you save the callback URL in the Meta app dashboard.
r.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token && token === env('WA_VERIFY_TOKEN')) return res.status(200).send(String(challenge));
  res.sendStatus(403);
});

r.post('/webhook', express.raw({ type: '*/*', limit: '2mb' }), (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!verifySignature(raw, req.get('x-hub-signature-256'), env('WA_APP_SECRET'))) {
    console.warn('[whatsapp] rejected webhook: bad or missing signature (check WA_APP_SECRET)');
    return res.sendStatus(401);
  }
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch { return res.sendStatus(400); }
  res.sendStatus(200); // answer Meta fast; do the work after
  setImmediate(() => handleEvents(parseWebhook(body)));
});

r.post('/flow', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!verifySignature(raw, req.get('x-hub-signature-256'), env('WA_APP_SECRET'))) {
    console.warn('[whatsapp] rejected form request: bad or missing signature (check WA_APP_SECRET)');
    return res.sendStatus(432);
  }
  let key;
  try { key = flowPrivateKey(); } catch (e) { console.error('[whatsapp] form key unreadable:', e.message); }
  if (!key) return res.sendStatus(500);

  let dec;
  try {
    dec = decryptFlowRequest(JSON.parse(raw.toString('utf8')), key);
  } catch {
    // 421 tells WhatsApp to fetch our public key again and retry.
    console.warn('[whatsapp] could not decrypt form request (run Set up again if you changed the key)');
    return res.sendStatus(421);
  }
  try {
    const out = await handleFlowRequest(dec.request);
    res.type('text/plain').send(encryptFlowResponse(out, dec.aesKey, dec.iv));
  } catch (err) {
    console.error('[whatsapp] form request failed:', err.message);
    const out = { screen: dec.request?.screen || 'BOOKING', data: { error_message: 'Something went wrong. Please try again.' } };
    res.type('text/plain').send(encryptFlowResponse(out, dec.aesKey, dec.iv));
  }
});

export default r;
