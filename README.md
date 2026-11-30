# PingZest Rentals (pzg2026)

A WhatsApp-first tool for small vehicle-rental businesses in Goa: bookings, pickup and return checklists, WhatsApp messages with one tap, and more Google reviews.

**Monorepo:** Node.js + Express API · React (Vite) client · MongoDB

```
pzg2026/
├── server/            Express 5 + Mongoose API (port 4000)
│   ├── src/index.js   app entry, error handling, serves client/dist in production
│   ├── src/routes.js  all /api routes
│   ├── src/models.js  MongoDB models
│   ├── src/auth.js    JWT login middleware
│   └── src/seed.js    demo account + sample data
├── client/            React app (port 5173 in dev, proxies /api → :4000)
│   └── src/           App, screens, sheets, components
└── package.json       npm workspaces + root scripts
```

## Run it locally

**Needs:** Node.js 20+ and a MongoDB you can reach (local `mongod` or Atlas).

```bash
git clone https://github.com/videsh-dp/pzg2026.git
cd pzg2026
npm install                         # installs server + client
cp server/.env.example server/.env  # Windows: copy server\.env.example server\.env
```

Edit `server/.env`:

- `MONGODB_URI`: your MongoDB connection string (keep `/pzg2026` as the database name, or pick your own)
- `JWT_SECRET`: any long random string. Generate one with  
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

Then:

```bash
npm run seed   # optional: demo account with sample bookings
npm run dev    # starts API (:4000) and React app (:5173) together
# npm run dev:https  → same, with the app on https://localhost:5173
```

Open **http://localhost:5173**

- Demo login (after `npm run seed`): `demo@pingzest.local` / `demo1234`
- Or create a new account. You'll be asked to set up the business first.

**Try it on your phone:** keep your phone on the same Wi-Fi and open `http://<your-computer-ip>:5173`. The Vite terminal prints this as the "Network" address.

## What to test

1. **Today**: pickups, returns due, overdue returns, customers waiting for a review request
2. **+ (new booking)**: new or existing customer, dates, vehicle (warns if it's already booked), pickup point. The amount is worked out from the daily rate. Deposit, status and source are under "More options"
   - Open a booking → **Edit** to change dates, vehicle, amount or deposit
3. **Booking → Confirm → Pickup checklist**: fuel, km, licence checked, photos (compressed in the browser and stored privately in MongoDB)
4. **Return checklist**: compare against pickup readings, deposit refund
5. **Ask for Google review & close**: opens WhatsApp with the message ready
6. **Suggested message** on each booking (confirmation → pickup reminder → return reminder → deposit refunded). Other messages are under "Other WhatsApp messages". Every tap is logged in the message history
   - **Fleet**: tap a vehicle to edit its rate or remove it · **Search** in Bookings and Customers
7. **Reviews tab**: weekly review count, review QR (paste your Google review link in Settings), WhatsApp-chat link + QR for the Google listing
8. **Settings**: business details and editable message templates

## HTTPS on your laptop (for Facebook login and Meta webhooks)

Everything runs locally, but two things need HTTPS: **Facebook login** (the Connect WhatsApp button) and **Meta's webhooks** (Meta has to reach your laptop from the internet). Pick one:

### Option A: one fixed ngrok domain (recommended, covers both)
The React app forwards `/api` to the server, so a single tunnel to port 5173 serves the app **and** the webhook.

1. Sign up free at ngrok.com, install it, and run `ngrok config add-authtoken <your-token>` (from the ngrok dashboard).
2. In the ngrok dashboard → **Domains**, claim your free static domain, e.g. `pingzest-dev.ngrok-free.app`.
3. Run the app normally and the tunnel in a second terminal:
   ```bash
   npm run dev
   ngrok http --url=pingzest-dev.ngrok-free.app 5173
   ```
4. Use **one address everywhere**, and it never changes:
   - Open the app: `https://pingzest-dev.ngrok-free.app`
   - Meta webhook callback: `https://pingzest-dev.ngrok-free.app/api/whatsapp/webhook`
   - Facebook Login for Business → Allowed domains: `https://pingzest-dev.ngrok-free.app`

ngrok's free plan shows a one-time "You are about to visit" page in browsers; click **Visit Site**. Meta's webhook calls are not affected.

### Option B: HTTPS only on localhost (Facebook login, no webhooks)
```bash
npm run dev:https
```
Opens `https://localhost:5173` with a self-signed certificate. Your browser warns once; choose **Advanced → Proceed**. Add `https://localhost:5173` to Facebook Login's allowed domains. Webhooks still need a tunnel (Option A, or `cloudflared tunnel --url http://localhost:4000`, whose address changes on every restart).

**While testing locally:** keep the laptop awake and the tunnel running, or chats and auto-replies will be delayed. For daily use by a real business, host it (later step).

## WhatsApp automation (beta): try it with Meta's free test number

Customers' WhatsApp messages arrive in the **Inbox** tab, new chats get an instant auto-reply, and chats that start with "Hi, I found you on Google…" are tagged **Google**. The owner keeps replying from his WhatsApp Business app; PingZest stays quiet once he replies.

**Cost:** receiving messages is free. Auto-replies are service messages (1,000 free per number per month in India, then ~₹0.115 each).

1. **Meta app** (free): developers.facebook.com → My Apps → Create app (Business) → add **WhatsApp**. You get a **test number** and its **Phone number ID** (WhatsApp → API Setup). Add your own phone as a recipient there.
2. **Token and secret:** create a **System user** in business.facebook.com → Business settings → System users, assign the app, and generate a token with `whatsapp_business_messaging` and `whatsapp_business_management`. The **App secret** is in App settings → Basic.
3. **server/.env:** fill in `WA_ACCESS_TOKEN`, `WA_APP_SECRET`, and a `WA_VERIFY_TOKEN` of your choice. Restart `npm run dev`.
4. **Public HTTPS URL for your laptop:** set up the fixed ngrok domain from the HTTPS section above.
5. **Meta → WhatsApp → Configuration → Webhook:** Callback URL `https://<your-ngrok-domain>/api/whatsapp/webhook`, Verify token = your `WA_VERIFY_TOKEN` → Verify and save. Under webhook fields, subscribe to **messages** (and **smb_message_echoes** once you connect a real number with coexistence).
6. **In the app:** Settings → **WhatsApp automation (beta)** → paste the Phone number ID → tick **Send instant auto-replies** → Save.
7. **Test:** from your phone, message the test number "Hi, I found you on Google. I need a car from 2 Dec to 5 Dec". You should get the welcome reply, and the chat appears in **Inbox → WhatsApp chats** tagged Google. Tap it → **Create booking from this chat**.

The API terminal logs each step with a `[whatsapp]` prefix (new customer, auto-reply sent, rejected signature, unknown phone number ID).

**Connecting a real number:** see the next section. Don't add a real number via "API Setup → Add phone number": that moves it to API-only and the phone app stops working on it.

**Tests:** `npm test` (server: signature check, payload parsing, auto-reply rules, token encryption, automatic message timing, template params, forms encryption and Flow JSON; client: signup message parsing).

## Connect a real WhatsApp Business number (Embedded Signup + coexistence)

Settings → **WhatsApp automation** → **Connect WhatsApp Business**. The owner logs in with Facebook, picks or creates his WhatsApp business account, and (coexistence) scans a QR code from his **WhatsApp Business app**. His phone app keeps working, his chats sync into the Inbox, and PingZest gets his own token (encrypted in MongoDB).

**One-time Meta setup for PingZest** (in your Meta app):
1. Add the products **WhatsApp** and **Facebook Login for Business**.
2. **Facebook Login for Business → Configurations → Create configuration:** choose the **WhatsApp Embedded Signup** login variation, select WhatsApp accounts as the asset, and the permissions `whatsapp_business_management` and `whatsapp_business_messaging`. Copy the **Configuration ID**.
3. **Facebook Login for Business → Settings:** turn on *Login with the JavaScript SDK* and add your app's HTTPS address to *Allowed domains*: your ngrok domain (Option A) or `https://localhost:5173` (Option B, `npm run dev:https`).
4. **server/.env:** `META_APP_ID` (App settings → Basic), `WA_ES_CONFIG_ID` (step 2), `WA_APP_SECRET`, `WA_VERIFY_TOKEN`, and a new `TOKEN_ENC_KEY`:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
5. **Webhook** (as in the test-number section) with fields **messages** and **smb_message_echoes**. `history` and `smb_app_state_sync` can be subscribed too; they're logged and ignored for now.

**What happens on Connect:** the browser gets a short-lived code plus the phone number ID and account ID from Meta → the server swaps the code for the business's token, checks the number belongs to that account, subscribes the account to PingZest's webhook, and (coexistence) asks Meta to sync the Business app's contacts and recent chats.

**Who can connect:**
- While your Meta app is in **development mode**, only people with a role on the app (admin, developer, tester) can finish signup. Fine for your own number and Sunny Tours (add the owner as a tester).
- To let any business connect: **Meta business verification** (Udyam is accepted), become a **Tech Provider**, and pass **App Review** for advanced access to both permissions.

**Coexistence needs:** a recent WhatsApp Business app on the phone, a number already active there, and the app opened at least once every 13 days. Use a business-only number. Groups, calls and the catalog stay in the phone app.

## Automatic booking messages and WhatsApp forms

Once a number is connected (test number or real), Settings → **WhatsApp automation** has two more parts.

**Message templates & forms → Set up messages & forms** (safe to run again) creates on the business's WhatsApp account:
- **Two forms (WhatsApp Flows)** that open inside the chat:
  - **Booking form** (`pingzest_booking_v1`): dates, hourly times, car or bike, pickup point → **live prices** for free vehicles (from the fleet and bookings) → name + offers opt-in → an **Enquiry** booking appears in the app, and the customer gets a thank-you message.
  - **Licence form** (`pingzest_licence_v1`): name on licence, licence number, valid-until date, consent. It's checked on the server (e.g. expiry before the trip ends is refused) and saved on the booking. It's pre-filled in the pickup checklist and **deleted automatically 30 days after the trip**. No photos are collected.
- **Six utility templates** (`pz_booking_confirmed`, `pz_pickup_reminder`, `pz_return_reminder`, `pz_deposit_refunded`, `pz_review_request`, `pz_licence_details` with a form button). Meta reviews them, usually within minutes. Status shows under the button.

**Automatic booking messages** (off by default; one switch per message):

| Message | When |
|---|---|
| Booking confirmation | as soon as the owner confirms (only bookings confirmed in the last 24h, so switching on never messages old bookings) |
| Licence form | after confirming, if the licence isn't on file |
| Pickup reminder | N hours before pickup (default 3); if that's at night, the evening before. Skipped for last-minute bookings |
| Return reminder | N hours before the vehicle is due back |
| Deposit refunded | right after the return checklist, if a refund was entered |
| Google review request | N hours after the return (default 3), never at night, only within 7 days; sent to every customer equally |

- **How each message is sent:** if the customer wrote in the last 24 hours, the owner's own wording goes as free text (free). Otherwise the approved template is used (a paid utility message, about ₹0.15).
- **Quiet hours** are the auto-reply night hours. Nothing is sent twice, and a message the owner already sent by tap counts as sent.
- **Every send shows in the booking's message history** as "sent automatically", with delivered/read/failed status.
- **New chats:** when forms are set up, the welcome auto-reply carries the booking form ("Check prices").
- **Owner buttons:** **Send booking form** in a chat, and **Send licence form** on a booking (under Other WhatsApp messages).

**Server setup** (in `server/.env`; placeholders in `<angle brackets>` count as not set):
1. `npm run flow-keys -w server` creates `server/keys/flow-private.pem` (git-ignored). Set `WA_FLOW_PRIVATE_KEY_FILE=keys/flow-private.pem`. Back the key up for production.
2. `PUBLIC_BASE_URL=https://<your-ngrok-domain>`. WhatsApp calls the forms endpoint at `<PUBLIC_BASE_URL>/api/whatsapp/flow` (signed and encrypted, no login).
3. For the **test number**, also set `WA_TEST_WABA_ID` (WhatsApp → API Setup → WhatsApp Business Account ID): templates and forms live on that account.
4. Restart, then press **Set up messages & forms**. The scheduler checks every `AUTOMATION_TICK_SECONDS` (default 60). Set `AUTOMATION=off` on extra server copies so only one sends.

## Production-style run (one process)

```bash
npm run build   # builds client/dist
npm start       # API on :4000 also serves the React app
```

## API (all under `/api`, JSON, `Authorization: Bearer <token>`)

| Method | Path | What |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | returns `{ token }` |
| GET | `/me` | user + business |
| POST / PATCH | `/business` | set up / update business, templates |
| GET | `/data` | everything the app needs in one call |
| POST / PATCH | `/vehicles`, `/vehicles/:id` | fleet |
| POST / PATCH | `/customers`, `/customers/:id` | customers |
| POST / PATCH | `/bookings`, `/bookings/:id` | bookings, status, pickup/return checklists |
| POST | `/messages` | log a WhatsApp message the owner opened |
| POST | `/reviews` | record the Google review count |
| POST / GET | `/photos?bookingId=`, `/photos/:id` | private vehicle photos |
| GET / POST | `/whatsapp/webhook` | Meta webhook (verify + events, signed; no login) |
| GET | `/whatsapp/status` | WhatsApp setup and connection status (incl. what forms still need) |
| POST | `/whatsapp/flow` | WhatsApp forms endpoint (encrypted, signed; no login) |
| POST | `/whatsapp/setup` | create forms + templates on the business's WhatsApp account |
| GET | `/whatsapp/templates` | approval status of PingZest's templates |
| POST | `/whatsapp/send` | `{ bookingId, kind }` send one booking message now (template if the 24h window is closed) |
| POST | `/whatsapp/booking-form` | `{ customerId }` send the booking form (24h window only) |
| POST | `/whatsapp/connect`, `/whatsapp/disconnect` | Embedded Signup result → link number / unlink |
| GET | `/inbox`, `/inbox/:customerId` | WhatsApp chats list and one chat |
| GET | `/health` | API + DB status |

Every query is scoped to the logged-in owner's business.

## Not in this version yet

- Handling `history` / `smb_app_state_sync` webhooks (synced past chats and contacts)
- Google Business Profile API (automatic review counts, review replies)
- Customer licence/ID **images** (the licence form collects text details only)
- Season offers by template (marketing; still a manual tap, opted-in customers only)
- Staff accounts (one owner login per business)
