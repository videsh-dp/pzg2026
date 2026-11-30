# Handoff: PingZest Rentals

_Context from the planning chat (29 Nov 2026), so a Claude Code session can continue the work._

## 1. Background
- **PingZest** is the owner's solo WhatsApp product, similar to SuperLemon (a WhatsApp app for Shopify). The original idea was Shopify/Wix stores; this repo is an **expansion for local businesses with a Google Business Profile**, starting with vehicle rentals in Goa.
- Owner's product philosophy: build real products for problems people actually have; no AI for its own sake.
- **Pilot customer:** a friend's business, *Akshay Taxi & Car Bike Rental Service*, Desai Nagar, Sanquelim, Goa (4.9★, ~154 Google reviews, open 24h; listing had no WhatsApp/chat button and no website). Also listed on Justdial, magicpin, Mappls.

## 2. Key findings from research
- **Google never tells a business who viewed its profile.** The Performance API gives totals only. So "target profile viewers" is impossible; instead, get viewers to message the business.
- Google Business Profile now supports a **WhatsApp chat button** (click-to-chat URL), settable manually or via the GBP API (location attributes). Google's own chat ended July 2024.
- **WhatsApp coexistence** (Cloud API + WhatsApp Business app on the same number) is live in India. Caveats: the app must be opened every 13 days; groups/calls/catalog/status/channels stay app-only.
- **Meta pricing (India, per delivered message, before GST; check Meta's rate card):** marketing ₹0.8631, utility ₹0.115, authentication ₹0.115. Service (free-form replies within 24h) is free for the first 1,000 per number per month, then ₹0.115 (from 1 Oct 2026). Since 1 Oct 2026, utility templates sent inside the 24h window are also charged. Receiving messages, webhooks and API access are free. Messages the owner sends from the phone app (incl. coexistence and our `wa.me` buttons) are free. Rough cost: ~4 utility messages per booking ≈ ₹0.46/booking.
- **Review-request tools are a crowded commodity in India** (₹499/month indie tools, review QR products). Fine as a free feature, weak to charge for.
- **Generic WhatsApp tools (AiSensy, Interakt, Wati) cost ₹2,500–10,000/month** in practice: too much for a 10-vehicle owner and not rental-specific.
- **Goa rental sector, 2026:** crackdown after fatal crashes (speed governors, licence checks), a proposed overhaul (50-car minimum fleet, **mandatory customer verification**), possible curbs on new Thar licences. Owners complain about vehicles returned dirty or damaged, and deposit disputes. Foreign tourists are down sharply; domestic tourists are at a record high (more price-sensitive and more WhatsApp price comparison).
- **Risks:** the 50-car rule could shrink the market of small operators; ID documents bring DPDP obligations; seasonality (Oct–May); this is a separate workflow from the Shopify app.

## 3. Product direction (agreed)
A **WhatsApp-native operations tool for small rental businesses**, with reviews as one step of the loop:
1. Enquiry → quote (auto-reply with rate card; later WhatsApp Flows booking form)
2. Customer verification (licence check; later document upload with consent)
3. Pickup checklist (photos, fuel, km, terms)
4. Return (compare with pickup, deposit refund message)
5. Review request (every customer)
6. Repeat business (next-season offers to opted-in customers)

**Pricing idea:** Free = manual one-tap sends, review link/QR, review tracking. Paid ₹199–999/month = automation (auto-reply, scheduled reminders, Flows). Billing via Razorpay/Cashfree UPI AutoPay (owner prefers no credit cards).

**Validation still to do:** walk through one booking end to end with the friend, then talk to 8–10 other owners (Sanquelim, Mapusa, Anjuna, Calangute). Ask about missed enquiries, how they check and store licences, deposit disputes, current software spend. Signal to build the ops product: 5 or more of 10 raise verification or disputes unprompted.

## 4. Business/admin decisions
- Register **Udyam** (free, Aadhaar + PAN, sole proprietor, trade name "PingZest"), in the owner's own name for now. Udyam is accepted for Meta business verification. GST not needed below ₹20 lakh turnover for services (Goa). Revisit structure (e.g. an LLP) at around ₹5–8 lakh/year revenue with a CA.
- Become a **Meta Tech Provider** (Embedded Signup with coexistence, App Review). Request **GBP API access** early (quota starts at 0).
- Places API needs a billing account (usually a card), so it's skipped for now: review counts are entered manually.

## 5. What's built (this repo)
- `server/`: Express 5 + Mongoose. Models: User, Business (templates), Vehicle, Customer, Booking (status: enquiry → confirmed → picked → returned → closed / cancelled; `pick` and `ret` checklists), Message (log of WhatsApp messages opened), ReviewCount, Photo (compressed JPEGs in MongoDB). JWT auth, `/api/data` single load, seed script.
- `client/`: React owner app ported from an earlier HTML prototype. Screens: Today, Bookings (filters), Fleet, Customers (season offers), Reviews (weekly count, review link + QR, WhatsApp chat link + QR for the Google listing). Sheets: booking detail (progress steps, one-tap `wa.me` messages, activity log), pickup/return checklists with photos, new booking, add vehicle, settings (editable templates).
- **Usability pass (29 Nov):** Today shows only sections with work (plus an all-clear state and tomorrow's pickups); booking cards show the next step; the booking sheet has one main action, a suggested WhatsApp message (confirm → pickup reminder → return reminder → deposit refunded), and folds other messages, checks and history away; edit booking (dates, vehicle, amount, deposit, pickup point); double-booking warning when a vehicle is already booked; simpler new-booking form (optional fields folded, defaults to confirmed, live amount); edit/remove vehicles; search in Bookings and Customers; Settings accepts a Google review link or Place ID.
- **WhatsApp Cloud API (beta, 30 Nov):** signed webhook at `/api/whatsapp/webhook` (verify + events, incl. coexistence `smb_message_echoes`), dedupe by message id, customers auto-created from chats (tagged `google` when the chat starts with the Google pre-fill), auto-replies (welcome for a new chat, night note, quiet for 12h after the owner replies from his phone, never twice within 2 min), WaMessage store with 180-day TTL, Inbox tab (chats + customers), chat thread with "Create booking from this chat", Settings → WhatsApp automation (phone number ID, toggle, welcome/night text, night hours). Single dev token from `.env` for now; per-business tokens come with Embedded Signup. 12 unit tests for the pure logic pass; the webhook/DB path has not run against real Meta yet.
- **Embedded Signup + coexistence (30 Nov):** Settings → Connect WhatsApp Business (Facebook JS SDK, `config_id`, `featureType: whatsapp_business_app_onboarding`, session info v3). Server swaps the code for the business token, checks the number is in the authorised WABA, subscribes the WABA to the app webhook, requests coexistence contact + history sync, stores the token AES-256-GCM encrypted (TOKEN_ENC_KEY). Disconnect unsubscribes and clears. Test number still supported for development. 15 server + 4 client unit tests pass; never run against real Meta yet.
- An earlier single-file prototype (localStorage) was published as a claude.ai artifact for demo purposes; this repo replaces it.
- A Supabase variant was started and **abandoned** in favour of local Node + MongoDB. Later hosting: Render/Railway/VPS + MongoDB Atlas (Supabase doesn't host Node/Mongo).

- **WhatsApp automation (30 Nov 2026):**
  - Cloud API webhook, auto-replies and Inbox.
  - Embedded Signup with coexistence.
  - **Automatic booking messages:** confirmation, licence form, pickup/return reminders, refund, review request. The scheduler uses free text inside the 24h window and utility templates outside it, keeps quiet hours, and never sends the same message twice.
  - **WhatsApp Flows:** a booking form with live prices that creates an Enquiry, and a licence form whose details are deleted 30 days after the trip, through the encrypted endpoint `/api/whatsapp/flow`.
  - **One-tap setup:** creates the forms and templates on the WABA.
  - See the README section "Automatic booking messages and WhatsApp forms".

## 6. Test status
- Server: it starts and connects to MongoDB Atlas (`/api/health` checked on 30 Nov 2026). `npm test` covers the pure logic: signatures, webhook parsing, auto-replies, token encryption, automatic message timing, template params, Flow JSON, forms encryption and form checks. **Not yet tested end to end:** the API routes against a database, and a real Meta round trip (templates approved, forms published, messages delivered). That comes next.
- Client: bundled and click-tested end to end against a mocked API (sign up → setup → booking → pickup with photo → return → review request → closed; review count; settings). No console errors.

## 7. Next steps (in order)
1. Run locally against the owner's MongoDB; fix any server issues. Add basic API tests (e.g. `node --test` + supertest + mongodb-memory-server).
2. Hands-on test with the friend on a phone (same Wi-Fi via Vite network URL). Note friction.
3. **Meta test number** (code built, needs live test): create a Meta developer app (free test number, up to 5 recipients). Add a webhook route (`/api/whatsapp/webhook`, verify token + signature check, respond 200 fast, queue work), auto-reply with rate card, send templates, a scheduler for pickup/return reminders and the review request (+3h after return), and a 24h-window check (free session message vs template).
4. WhatsApp Flows: booking form and verification form.
5. Embedded Signup (coexistence): code built. Test with your own number while the Meta app is in development mode; other businesses need Udyam → Meta business verification → Tech Provider → App Review.
6. GBP API when approved: set the WhatsApp chat URL attribute, review sync and replies, performance stats.
7. Later: licence/ID upload (consent, encryption, retention), staff accounts, UPI deposit collection, vertical presets (homestays, tours).

## 8. Free sign-ups still needed (owner)
GitHub (done) · Meta for Developers (WhatsApp test number) · Udyam · Meta Business portfolio (verify with Udyam) · Google Cloud project (request GBP API) · later Razorpay/Cashfree, domain, hosting + MongoDB Atlas.
