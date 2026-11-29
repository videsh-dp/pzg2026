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
| GET | `/health` | API + DB status |

Every query is scoped to the logged-in owner's business.

## Not in this version yet

- WhatsApp Cloud API (automatic sending, auto-reply, reminders on a schedule). Messages open in the owner's WhatsApp for now
- Google Business Profile API (automatic review counts, review replies)
- Customer licence/ID document storage (only "licence checked" + licence number for now)
- Staff accounts (one owner login per business)
