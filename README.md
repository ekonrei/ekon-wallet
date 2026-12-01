# EKON CRM · Texting Wallet

Prepaid texting wallet for EKON CRM clients. Runs inside HighLevel as a menu link.

- Client page:  /wallet?loc=<GHL location id>&k=<access key>
- Preview:      /wallet?demo=1   (&state=paused / &state=new)
- Numbers page: /numbers?loc=...&k=...  (buy/release local numbers, $3/mo each from the wallet)
- Admin:        /admin  (add clients, copy their wallet links)

## Client wallet tabs
Overview (spend vs last month, daily chart, top products, recent activity) · Wallet & Recharge · Transactions
(date/type/product/search filters, CSV export, Stripe receipts) · Usage Log (every text, filter by type/number, CSV) · Pricing
(their rates + recurring charges). Preview: /wallet?demo=1

## How money flows
Client card → your Stripe (top-ups, auto-recharge) → wallet balance (Supabase keeps score).
Ready bills only you (sub-accounts on agency billing: "Bill my sub-accounts" OFF in Ready).
- Texts: Ready notifies /api/ready/webhook; the app pulls that client's new messages from Ready
  (exact segments + Ready's cost) and charges them at your price. Keyed by Ready's message id, never twice.
- Numbers, A2P registration, vetting: monthly / one-time fees from the price list.
- List screening + anything else Ready bills: charged daily at Ready's cost + your markup.
- At $0 texting pauses in Ready (shared capacity off + texting off on the client's numbers); adding funds resumes it.
All prices: /admin → Pricing. Profit per client: /admin → Profit.

## Deploy (Vercel)
1. Supabase: new project → SQL Editor → run supabase/schema.sql
2. Vercel: import this repo, add the environment variables below, deploy
3. Stripe → Developers → Webhooks → add endpoint  https://<your-domain>/api/stripe/webhook
   events: checkout.session.completed, payment_intent.succeeded, payment_intent.payment_failed
   → copy the signing secret into STRIPE_WEBHOOK_SECRET and redeploy
4. Open /admin, add a client, paste their link into a HighLevel Custom Menu Link (open in iframe)

## Database
Fresh install: run supabase/schema.sql, then supabase/add-wallet-v2.sql, then supabase/add-wallet-v3.sql.
Existing install: run supabase/add-wallet-v2.sql, then supabase/add-wallet-v3.sql (both safe to run more than once).

## Environment variables
See .env.example. Prices are NOT env vars any more; set them in /admin → Pricing.

## Ready notes
- A test key (rsms_test_) can read but not change anything in Ready: connecting webhooks, pausing at $0,
  and buying numbers need a live key.
- The daily job (vercel.json) catches missed texts, charges screening/other usage, and charges due fees.
  On Vercel Pro you can run it more often.
