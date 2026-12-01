-- EKON Texting Wallet schema. Run once in Supabase SQL editor.
-- Money is stored in MICRO-DOLLARS (1,000,000 = $1.00) so per-text prices like $0.012 stay exact.

create table if not exists locations (
  id                    text primary key,            -- GHL location (sub-account) id
  name                  text not null,
  access_key            text not null,               -- secret in the client's menu link
  ready_sub_account_id  text,
  stripe_customer_id    text,
  default_pm            text,                        -- saved Stripe payment method
  card_brand            text,
  card_last4            text,
  price_sms_micros      integer not null default 12000,
  price_mms_micros      integer not null default 60000,
  balance_micros        bigint  not null default 0,
  auto_recharge         boolean not null default false,
  ar_threshold_micros   bigint  not null default 20000000,  -- $20
  ar_amount_cents       integer not null default 10000,     -- $100
  ar_in_flight          boolean not null default false,
  ar_last_error         text,
  paused                boolean not null default false,
  saved_daily_limit     integer,                     -- Ready daily limit to restore on resume
  usage_cursor          timestamptz,                 -- last usage synced from Ready
  active                boolean not null default true,
  created_at            timestamptz not null default now()
);

create table if not exists ledger (
  id              bigserial primary key,
  location_id     text not null references locations(id),
  kind            text not null check (kind in ('topup','auto_topup','usage','adjust','refund')),
  amount_micros   bigint not null,                   -- + credit, - debit
  balance_after   bigint not null,
  segments        integer,
  description     text not null,
  ref             text unique,                       -- idempotency (Stripe PI id, usage window)
  created_at      timestamptz not null default now()
);
create index if not exists ledger_loc_time on ledger(location_id, created_at desc);

-- Atomic, idempotent balance change. Returns new balance, or NULL if ref was already applied.
create or replace function apply_ledger(
  p_location text, p_kind text, p_amount bigint, p_desc text, p_ref text, p_segments integer default null
) returns bigint language plpgsql as $$
declare new_bal bigint;
begin
  if p_ref is not null and exists (select 1 from ledger where ref = p_ref) then
    return null;
  end if;
  update locations set balance_micros = balance_micros + p_amount
    where id = p_location returning balance_micros into new_bal;
  if new_bal is null then raise exception 'unknown location %', p_location; end if;
  insert into ledger(location_id, kind, amount_micros, balance_after, segments, description, ref)
    values (p_location, p_kind, p_amount, new_bal, p_segments, p_desc, p_ref);
  return new_bal;
end $$;

-- ================= REAL-TIME CHARGING =================
-- One row per billed message, so a message is never charged twice (webhook + backup check).
create table if not exists usage_events (
  message_id    text primary key,
  location_id   text not null references locations(id),
  is_mms        boolean not null default false,
  segments      integer not null default 1,
  cost_micros   bigint not null,
  created_at    timestamptz not null default now()
);
alter table usage_events enable row level security;
alter table ledger add column if not exists mms integer;

-- Charge one message instantly. Rolls into one History line per client per hour.
-- Returns the new balance, or NULL if this message was already charged.
create or replace function charge_message(
  p_location text, p_message text, p_segments integer, p_is_mms boolean, p_cost bigint
) returns bigint language plpgsql as $$
declare new_bal bigint; hour_ref text; seg int; mm int;
begin
  insert into usage_events(message_id, location_id, is_mms, segments, cost_micros)
    values (p_message, p_location, p_is_mms, p_segments, p_cost)
    on conflict (message_id) do nothing;
  if not found then return null; end if;

  update locations set balance_micros = balance_micros - p_cost
    where id = p_location returning balance_micros into new_bal;

  hour_ref := 'usage:' || p_location || ':' || to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24');
  insert into ledger(location_id, kind, amount_micros, balance_after, segments, mms, description, ref)
    values (p_location, 'usage', -p_cost, new_bal,
            case when p_is_mms then 0 else p_segments end, case when p_is_mms then 1 else 0 end, 'Texting', hour_ref)
  on conflict (ref) do update set
    amount_micros = ledger.amount_micros - p_cost,
    balance_after = new_bal,
    segments = coalesce(ledger.segments,0) + case when p_is_mms then 0 else p_segments end,
    mms = coalesce(ledger.mms,0) + case when p_is_mms then 1 else 0 end,
    created_at = now();

  select segments, mms into seg, mm from ledger where ref = hour_ref;
  update ledger set description = 'Texting · ' || to_char(seg, 'FM999,999,999') || ' text segment' || case when seg = 1 then '' else 's' end
    || case when mm > 0 then ' + ' || mm || ' picture message' || case when mm = 1 then '' else 's' end else '' end
    where ref = hour_ref;
  return new_bal;
end $$;

revoke execute on function charge_message from public, anon, authenticated;

-- ================= FEES (phone numbers, A2P registration, vetting) =================
-- Monthly or one-time charges that come out of the wallet, so everything Ready bills you is passed on.
create table if not exists fees (
  id            bigserial primary key,
  location_id   text not null references locations(id),
  name          text not null,
  amount_micros bigint not null,
  every_months  integer,                 -- 1 = monthly, null = one time
  next_due      date not null default current_date,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
create index if not exists fees_due on fees(next_due) where active;
alter table fees enable row level security;

alter table ledger drop constraint if exists ledger_kind_check;
alter table ledger add constraint ledger_kind_check check (kind in ('topup','auto_topup','usage','adjust','refund','fee'));

-- ================= PHONE NUMBERS =================
create table if not exists numbers (
  id              bigserial primary key,
  location_id     text not null references locations(id),
  ready_number_id text,
  phone           text not null,
  area_code       text,
  fee_id          bigint references fees(id),
  released_at     timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists numbers_loc on numbers(location_id) where released_at is null;
alter table numbers enable row level security;
-- Run once to enable the Contracts app (PSA + Assignment with built-in e-signing).
alter table locations add column if not exists company jsonb;

create table if not exists contracts (
  id            uuid primary key default gen_random_uuid(),
  location_id   text not null references locations(id),
  kind          text not null check (kind in ('psa','assignment')),
  status        text not null default 'sent' check (status in ('sent','viewed','partially_signed','completed','void')),
  title         text not null,
  data          jsonb not null,
  company       jsonb not null,           -- buyer/assignor details frozen at send time
  content_hash  text not null,            -- sha256 of the contract terms, printed on the certificate
  pdf_path      text,
  pdf_sha256    text,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz
);
create index if not exists contracts_loc on contracts(location_id, created_at desc);

create table if not exists contract_signers (
  id             uuid primary key default gen_random_uuid(),
  contract_id    uuid not null references contracts(id) on delete cascade,
  role           text not null,           -- buyer, seller, seller2, assignor, assignee
  role_label     text not null,
  name           text not null,
  email          text,
  phone          text,
  token          text unique,             -- secret signing link (null for the sender, who signs at send time)
  status         text not null default 'pending' check (status in ('pending','viewed','signed')),
  signature_png  text,                    -- data URL of drawn signature, or null if typed
  signature_text text,                    -- typed signature
  initials       text,
  signed_at      timestamptz,
  viewed_at      timestamptz,
  ip             text,
  user_agent     text,
  sort           integer not null default 0
);
create index if not exists signers_contract on contract_signers(contract_id);

create table if not exists contract_events (
  id           bigserial primary key,
  contract_id  uuid not null references contracts(id) on delete cascade,
  signer_id    uuid,
  event        text not null,             -- created, signed_by_sender, viewed, consented, signed, completed, voided
  detail       text,
  ip           text,
  user_agent   text,
  at           timestamptz not null default now()
);
create index if not exists events_contract on contract_events(contract_id, at);

alter table contracts enable row level security;
alter table contract_signers enable row level security;
alter table contract_events enable row level security;

-- Private file storage for signed PDFs
insert into storage.buckets (id, name, public) values ('contracts', 'contracts', false)
  on conflict (id) do nothing;
