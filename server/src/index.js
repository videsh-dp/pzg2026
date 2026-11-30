import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import routes from './routes.js';
import whatsappWebhook from './whatsapp/webhook.js';
import { startScheduler } from './whatsapp/scheduler.js';

const { MONGODB_URI, JWT_SECRET, PORT = 4000 } = process.env;
if (!MONGODB_URI || !JWT_SECRET) {
  console.error('\n  Missing settings. Copy server/.env.example to server/.env and fill in MONGODB_URI and JWT_SECRET.\n');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.use('/api/whatsapp', whatsappWebhook); // webhook + forms endpoint: raw body for signature checks, so before express.json
app.use(express.json({ limit: '200kb' }));
app.use('/api', routes);

// Unknown API route
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// In production (`npm run build && npm start`) the API also serves the built React app.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(dist, 'index.html')) : next()));
}

// Errors → JSON with a readable message
app.use((err, _req, res, _next) => {
  let status = err.status || 500;
  let message = err.message || 'Something went wrong';
  if (err.name === 'ValidationError') {
    status = 400;
    message = Object.values(err.errors)[0]?.message || 'Some details are missing';
  } else if (err.name === 'CastError') {
    status = 400;
    message = 'Invalid id';
  } else if (err.code === 11000) {
    status = 409;
    message = 'This already exists';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'File is too large';
  }
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : message });
});

mongoose.set('strictQuery', true);
mongoose
  .connect(MONGODB_URI)
  .then(() => {
    console.log(`MongoDB connected (${mongoose.connection.name})`);
    app.listen(PORT, () => console.log(`API running at http://localhost:${PORT}/api`));
    if (process.env.AUTOMATION !== 'off') startScheduler();
  })
  .catch((err) => {
    console.error('\n  Could not connect to MongoDB. Check MONGODB_URI in server/.env\n ', err.message, '\n');
    process.exit(1);
  });
