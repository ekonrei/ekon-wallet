# EKON CRM · Texting Wallet

Prepaid texting wallet for EKON CRM clients. Runs inside HighLevel as a menu link.

- Client page:  /wallet?loc=<GHL location id>&k=<access key>
- Preview:      /wallet?demo=1   (&state=paused / &state=new)
- Numbers page: /numbers?loc=...&k=...  (buy/release local numbers, $3/mo each from the wallet)
- Contracts:    /contracts?loc=...&k=...  (Seller PSA + Assignment, built-in e-signing, Status)
- Signing page: /sign/<token>  (public link sent to sellers / end buyers; preview at /sign/demo)
- Admin:        /admin  (add clients, copy their wallet links)

## How money flows
Client card → your Stripe (top-ups, auto-recharge) → wallet balance.
REAL-TIME: Ready notifies /api/ready/webhook on every delivered text and reply; the app charges it instantly.
A backup check every 10 min catches anything a webhook missed (each message is only ever charged once).
At $0 it sets the client's Ready daily limit to 0 (paused); adding funds restores it. The screen updates every 3s.
In Ready, keep "Bill my sub-accounts" OFF so Ready only bills you.

## Deploy (Vercel)
1. Supabase: new project → SQL Editor → run supabase/schema.sql
2. Vercel: import this repo, add the environment variables below, deploy
3. Stripe → Developers → Webhooks → add endpoint  https://<your-domain>/api/stripe/webhook
   events: checkout.session.completed, payment_intent.succeeded, payment_intent.payment_failed
   → copy the signing secret into STRIPE_WEBHOOK_SECRET and redeploy
4. Open /admin, add a client, paste their link into a HighLevel Custom Menu Link (open in iframe)

## Environment variables
SUPABASE_URL                 Supabase → Project Settings → API → Project URL
SUPABASE_SERVICE_ROLE_KEY    same page → service_role key (secret)
STRIPE_SECRET_KEY            sk_test_... for testing, sk_live_... for real
STRIPE_WEBHOOK_SECRET        whsec_... from step 3
READY_API_KEY                rsms_test_... / rsms_...
APP_URL                      https://<your vercel domain>   (no trailing slash)
ADMIN_SECRET                 any long random password, for /admin
CRON_SECRET                  any long random string (Vercel sends it to the cron)
DEFAULT_PRICE_SMS_MICROS     12000  (= $0.012 per segment)
DEFAULT_PRICE_MMS_MICROS     60000  (= $0.06)
MIN_TOPUP_CENTS              2500   (= $25)
READY_WEBHOOK_SECRET         from /admin → "Connect Ready webhooks" (shown once)
BILL_INBOUND                 1 to charge for received texts, 0 to not
ALLOW_SIMULATE               1 while testing (admin "Simulate texts" button + fake numbers without Ready), set 0 when live
NUMBER_PRICE_CENTS           300    (= $3.00 per number per month)

## Waiting on Ready
lib/ready.ts holds the Ready details still to confirm: webhook payload + signature header, message listing params, daily-limit endpoint.
Everything else is final. The 10-minute backup cron needs Vercel Pro.

## Contracts
Templates live in lib/contracts/templates.ts (generic, unbranded; have an attorney review before use).
The client signs first (typed signature) when creating a contract; the seller/end buyer gets a private link,
reviews the contract, agrees to sign electronically, draws or types a signature and initials.
Every view and signature is logged with time, IP and device. When everyone has signed, the final PDF
(with initials on every page and a Signature Certificate page) is saved to Supabase Storage (bucket "contracts").
Run supabase/add-contracts.sql once to create the tables and the storage bucket.
