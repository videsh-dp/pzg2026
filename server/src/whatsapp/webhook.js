// Meta → PingZest webhook. Mounted at /api/whatsapp BEFORE express.json(), because the
// signature check needs the exact raw body bytes.
import express, { Router } from 'express';
import { verifySignature, parseWebhook } from './core.js';
import { handleEvents } from './process.js';

const r = Router();

// One-time verification when you save the callback URL in the Meta app dashboard.
r.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token && token === process.env.WA_VERIFY_TOKEN) return res.status(200).send(String(challenge));
  res.sendStatus(403);
});

r.post('/webhook', express.raw({ type: '*/*', limit: '2mb' }), (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!verifySignature(raw, req.get('x-hub-signature-256'), process.env.WA_APP_SECRET)) {
    console.warn('[whatsapp] rejected webhook: bad or missing signature (check WA_APP_SECRET)');
    return res.sendStatus(401);
  }
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch { return res.sendStatus(400); }
  res.sendStatus(200); // answer Meta fast; do the work after
  setImmediate(() => handleEvents(parseWebhook(body)));
});

export default r;
