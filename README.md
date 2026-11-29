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

## WhatsApp automation (beta): try it with Meta's free test number

Customers' WhatsApp messages arrive in the **Inbox** tab, new chats get an instant auto-reply, and chats that start with "Hi, I found you on Google…" are tagged **Google**. The owner keeps replying from his WhatsApp Business app; PingZest stays quiet once he replies.

**Cost:** receiving messages is free. Auto-replies are service messages (1,000 free per number per month in India, then ~₹0.115 each).

1. **Meta app** (free): developers.facebook.com → My Apps → Create app (Business) → add **WhatsApp**. You get a **test number** and its **Phone number ID** (WhatsApp → API Setup). Add your own phone as a recipient there.
2. **Token and secret:** create a **System user** in business.facebook.com → Business settings → System users, assign the app, and generate a token with `whatsapp_business_messaging` and `whatsapp_business_management`. The **App secret** is in App settings → Basic.
3. **server/.env:** fill in `WA_ACCESS_TOKEN`, `WA_APP_SECRET`, and a `WA_VERIFY_TOKEN` of your choice. Restart `npm run dev`.
4. **Public URL for your laptop** (Meta must reach your webhook over HTTPS). Use a tunnel, e.g. [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/):
   ```bash
   cloudflared tunnel --url http://localhost:4000
   ```
   It prints a `https://….trycloudflare.com` address (it changes each time you restart it).
5. **Meta → WhatsApp → Configuration → Webhook:** Callback URL `https://<tunnel>/api/whatsapp/webhook`, Verify token = your `WA_VERIFY_TOKEN` → Verify and save. Under webhook fields, subscribe to **messages** (and **smb_message_echoes** once you connect a real number with coexistence).
6. **In the app:** Settings → **WhatsApp automation (beta)** → paste the Phone number ID → tick **Send instant auto-replies** → Save.
7. **Test:** from your phone, message the test number "Hi, I found you on Google. I need a car from 2 Dec to 5 Dec". You should get the welcome reply, and the chat appears in **Inbox → WhatsApp chats** tagged Google. Tap it → **Create booking from this chat**.

The API terminal logs each step with a `[whatsapp]` prefix (new customer, auto-reply sent, rejected signature, unknown phone number ID).

**Connecting a real number later:** use a spare, business-only number on the WhatsApp Business app and connect it with **Embedded Signup + coexistence** (next step to build). Don't add it via "API Setup → Add phone number", which moves it to API-only and the phone app stops working.

**Logic tests:** `npm test -w server` (signature check, payload parsing, auto-reply rules).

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
| GET | `/whatsapp/status` | is the server configured for WhatsApp |
| GET | `/inbox`, `/inbox/:customerId` | WhatsApp chats list and one chat |
| GET | `/health` | API + DB status |

Every query is scoped to the logged-in owner's business.

## Not in this version yet

- Embedded Signup with coexistence (connecting a real business number from the app); scheduled template reminders. Auto-reply and inbox work with Meta's test number
- Google Business Profile API (automatic review counts, review replies)
- Customer licence/ID document storage (only "licence checked" + licence number for now)
- Staff accounts (one owner login per business)
