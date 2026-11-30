# CLAUDE.md — PingZest Rentals (pzg2026)

Read `docs/HANDOFF.md` first: it has the product context, decisions made so far, what's built, what's tested, and the next steps.

## What this is
A WhatsApp-first owner app for small vehicle-rental businesses in Goa (cars, bikes, scooters): bookings, pickup/return checklists, one-tap WhatsApp messages, Google review growth. Part of the wider **PingZest** product (WhatsApp tools for small businesses).

## Stack and layout
- npm workspaces monorepo: `server/` (Node 20+, Express 5, Mongoose 8, JWT, ESM) and `client/` (React 19 + Vite 6).
- MongoDB. Connection string lives only in `server/.env` (git-ignored). Never commit secrets.
- Dev: `npm install` → `cp server/.env.example server/.env` → `npm run seed` (optional) → `npm run dev` (API :4000, app :5173, Vite proxies `/api`).
- HTTPS for Facebook login / webhooks: `npm run dev:https` (self-signed, https://localhost:5173) or one fixed ngrok domain to :5173 (Vite proxies `/api`, so the webhook is `https://<domain>/api/whatsapp/webhook`).
- Prod-style: `npm run build && npm start` (API serves `client/dist`).
- Demo login after seed: `demo@pingzest.local` / `demo1234`.

## Conventions
- Every DB query is scoped by `businessId` from `req.business` (set by `requireUser` + `requireBusiness` in `server/src/auth.js`). Keep it that way for every new route.
- Express 5: async handlers may throw `httpError(status, message)`; the error handler in `server/src/index.js` turns errors into `{ error }` JSON.
- Client loads everything with one `GET /api/data`; mutations go through `ctx.run(fn, toastMsg)` in `client/src/App.jsx`, which reloads data after success.
- WhatsApp: `server/src/whatsapp/` (core.js = pure logic with unit tests in `server/test/`, webhook.js mounted before `express.json()` because the signature check needs the raw body, process.js = DB + auto-reply, send.js = Cloud API with per-business token, graph.js = Graph API + code exchange). Embedded Signup: `client/src/esignup.js` + `/api/whatsapp/connect`. Per-business tokens are encrypted with `server/src/secretbox.js` (TOKEN_ENC_KEY) and never sent to the browser. Run `npm test`.
- Automatic messages + forms: `automation.js` (pure timing rules), `messages.js` (owner wording, Meta template bodies/params), `flows.js` (pure: Flow JSON, endpoint AES/RSA, quote, form checks), `outbox.js` (sends: free text inside the 24h window, template outside; logs to Message + WaMessage), `formflows.js` (forms endpoint + finished-form handling), `setup.js` (creates flows/templates on the WABA), `scheduler.js` (every minute; also deletes licence details 30 days after the trip). Read settings with `env()` from `server/src/env.js`: `<placeholder>` values count as unset. Published Flows can't be edited: change the Flow JSON → bump the `_vN` name in `FLOW_DEFS`.
- Phone numbers stored as digits with country code (`919812345678`), as `wa.me` expects. Use `normPhone()`.
- Owner-facing copy: plain, short English. Indian formats (₹, en-IN dates).
- Mobile-first UI (owners use phones). Styles in `client/src/styles.css`. Colours: laterite red `--lat` for actions, sea teal `--sea` for WhatsApp.

## Product rules (decided — don't change without asking the owner)
- Use Meta's official WhatsApp Cloud API only, with **coexistence** so owners keep their WhatsApp Business phone app. Merchants pay Meta directly; PingZest is not a message-routing middleman.
- **No WhatsApp Web automation** (whatsapp-web.js, Baileys, etc.): it breaks WhatsApp's terms and risks bans on the merchant's number.
- Free tier = manual one-tap sends via `wa.me` links. Paid tier (later) = automation.
- Review requests go to every customer equally: no filtering of unhappy customers, no incentives (Google policy).
- Customer licence/ID images are not stored yet. When added: explicit consent, encryption, auto-delete, owner-only access (India DPDP Act).
- Marketing (season offers) only to customers with `marketingOptIn: true`.
