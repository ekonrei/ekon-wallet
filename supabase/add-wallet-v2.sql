-- Wallet v2: admin price list for everything Ready bills, exact Ready usage sync, profit tracking.
-- Run once in Supabase SQL Editor (after schema.sql / add-fees.sql / add-numbers.sql).

-- ---------- Safety: fees + numbers tables (no-op if you already ran those files) ----------
create table if not exists fees (
  id            bigserial primary key,
  location_id   text not null references locations(id),
  name          text not null,
  amount_micros bigint not null,
  every_months  integer,
  next_due      date not null default current_date,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);
create index if not exists fees_due on fees(next_due) where active;
alter table fees enable row level security;

alter table ledger drop constraint if exists ledger_kind_check;
alter table ledger add constraint ledger_kind_check check (kind in ('topup','auto_topup','usage','adjust','refund','fee'));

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

-- ---------- Price list ----------
create table if not exists products (
  key               text primary key,
  name              text not null,
  category          text not null,               -- Texting, Numbers, Registration, iMessage, Usage
  unit              text not null,               -- "per segment", "per month", ...
  billing           text not null check (billing in ('per_unit','monthly','one_time','cost_plus')),
  ready_cost_micros bigint not null default 0,   -- what Ready charges you (for margin math)
  price_micros      bigint not null default 0,   -- what you charge clients (per_unit / monthly / one_time)
  markup_pct        numeric not null default 0,  -- cost_plus only: Ready's cost + this %
  enabled           boolean not null default true,
  auto_add          boolean not null default false, -- monthly/one-time fees every new client gets
  sort              integer not null default 0,
  note              text
);
alter table products enable row level security;

insert into products (key,name,category,unit,billing,ready_cost_micros,price_micros,markup_pct,enabled,auto_add,sort,note) values
 ('sms_out','Text sent (SMS)','Texting','per segment','per_unit',5000,12000,0,true,false,10,'Ready cost shown without carrier fees; exact cost per text is tracked from Ready'),
 ('sms_in','Text received (SMS)','Texting','per segment','per_unit',5000,12000,0,true,false,20,'Set to 0 to not charge for replies'),
 ('mms','Picture message (MMS)','Texting','per message','per_unit',47500,60000,0,true,false,30,null),
 ('phone_number','Phone number','Numbers','per number / month','monthly',1500000,3000000,0,true,false,40,'Charged when a client buys a number, then monthly'),
 ('brand_registration','A2P brand registration','Registration','per month','monthly',5000000,5000000,0,true,true,50,null),
 ('campaign_registration','A2P campaign registration','Registration','per month','monthly',20000000,20000000,0,true,true,60,null),
 ('standard_vetting','Standard vetting','Registration','one time','one_time',79000000,79000000,0,true,true,70,null),
 ('enhanced_vetting','Enhanced vetting','Registration','one time','one_time',179000000,179000000,0,true,false,80,null),
 ('priority_filing','Priority filing','Registration','one time','one_time',49000000,49000000,0,true,false,90,null),
 ('imessage_line','iMessage line','iMessage','per line / month','monthly',99000000,99000000,0,false,false,100,'Add per client from Fees'),
 ('screening','List screening (TCPA scrub + number validation)','Usage','Ready cost + markup','cost_plus',0,0,50,true,false,110,'Charged daily from Ready''s report'),
 ('other_usage','Other Ready usage (local presence, iMessage texts, international, campaigns)','Usage','Ready cost + markup','cost_plus',0,0,30,true,false,120,'Anything else Ready bills for the client, charged daily')
on conflict (key) do nothing;

-- ---------- Locations: per-client override optional, sync + pause state ----------
alter table locations alter column price_sms_micros drop not null;
alter table locations alter column price_sms_micros drop default;
alter table locations alter column price_mms_micros drop not null;
alter table locations alter column price_mms_micros drop default;
update locations set price_mms_micros = null where price_mms_micros = 60000;
alter table locations add column if not exists last_msg_id bigint;            -- newest Ready message already billed
alter table locations add column if not exists pause_state jsonb;             -- what we changed in Ready to pause, to undo on resume
alter table locations add column if not exists sync_running boolean not null default false;
alter table locations add column if not exists sync_again boolean not null default false;
alter table locations add column if not exists sync_started_at timestamptz;
alter table locations add column if not exists last_reconciled date;          -- last day screening/other usage was charged

-- ---------- Usage + ledger: remember what Ready charged you ----------
alter table usage_events add column if not exists ready_cost_micros bigint not null default 0;
alter table usage_events add column if not exists kind text;                  -- sms_out, sms_in, mms
alter table usage_events add column if not exists msg_at timestamptz;
alter table ledger add column if not exists ready_cost_micros bigint not null default 0;
alter table fees add column if not exists product_key text;
alter table fees add column if not exists ready_cost_micros bigint not null default 0;
alter table numbers add column if not exists status text not null default 'active';

-- Charge one Ready message once. Rolls into one History line per client per hour, and tracks Ready's cost.
drop function if exists charge_message(text, text, integer, boolean, bigint);
create or replace function charge_message(
  p_location text, p_message text, p_segments integer, p_is_mms boolean, p_cost bigint,
  p_ready_cost bigint default 0, p_kind text default null, p_msg_at timestamptz default null
) returns bigint language plpgsql as $$
declare new_bal bigint; hour_ref text; seg int; mm int;
begin
  insert into usage_events(message_id, location_id, is_mms, segments, cost_micros, ready_cost_micros, kind, msg_at)
    values (p_message, p_location, p_is_mms, p_segments, p_cost, p_ready_cost, p_kind, coalesce(p_msg_at, now()))
    on conflict (message_id) do nothing;
  if not found then return null; end if;

  update locations set balance_micros = balance_micros - p_cost
    where id = p_location returning balance_micros into new_bal;

  hour_ref := 'usage:' || p_location || ':' || to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24');
  insert into ledger(location_id, kind, amount_micros, balance_after, segments, mms, description, ref, ready_cost_micros)
    values (p_location, 'usage', -p_cost, new_bal,
            case when p_is_mms then 0 else p_segments end, case when p_is_mms then 1 else 0 end, 'Texting', hour_ref, p_ready_cost)
  on conflict (ref) do update set
    amount_micros = ledger.amount_micros - p_cost,
    balance_after = new_bal,
    segments = coalesce(ledger.segments,0) + case when p_is_mms then 0 else p_segments end,
    mms = coalesce(ledger.mms,0) + case when p_is_mms then 1 else 0 end,
    ready_cost_micros = ledger.ready_cost_micros + p_ready_cost,
    created_at = now();

  select segments, mms into seg, mm from ledger where ref = hour_ref;
  update ledger set description = 'Texting · ' || to_char(seg, 'FM999,999,999') || ' text segment' || case when seg = 1 then '' else 's' end
    || case when mm > 0 then ' + ' || mm || ' picture message' || case when mm = 1 then '' else 's' end else '' end
    where ref = hour_ref;
  return new_bal;
end $$;
revoke execute on function charge_message(text, text, integer, boolean, bigint, bigint, text, timestamptz) from public, anon, authenticated;

-- Ledger entries can carry Ready's cost (fees, screening) for the profit view.
drop function if exists apply_ledger(text, text, bigint, text, text, integer);
create or replace function apply_ledger(
  p_location text, p_kind text, p_amount bigint, p_desc text, p_ref text, p_segments integer default null, p_ready_cost bigint default 0
) returns bigint language plpgsql as $$
declare new_bal bigint;
begin
  if p_ref is not null and exists (select 1 from ledger where ref = p_ref) then
    return null;
  end if;
  update locations set balance_micros = balance_micros + p_amount
    where id = p_location returning balance_micros into new_bal;
  if new_bal is null then raise exception 'unknown location %', p_location; end if;
  insert into ledger(location_id, kind, amount_micros, balance_after, segments, description, ref, ready_cost_micros)
    values (p_location, p_kind, p_amount, new_bal, p_segments, p_desc, p_ref, coalesce(p_ready_cost,0));
  return new_bal;
end $$;
revoke execute on function apply_ledger(text, text, bigint, text, text, integer, bigint) from public, anon, authenticated;

-- One usage sync per client at a time; extra triggers during a sync queue exactly one re-run.
create or replace function claim_sync(p_location text) returns boolean language plpgsql as $$
declare got text;
begin
  update locations set sync_running = true, sync_again = false, sync_started_at = now()
    where id = p_location and (sync_running = false or sync_started_at < now() - interval '2 minutes')
    returning id into got;
  if got is null then
    update locations set sync_again = true where id = p_location;
    return false;
  end if;
  return true;
end $$;
create or replace function finish_sync(p_location text) returns boolean language plpgsql as $$
declare again boolean;
begin
  update locations set sync_running = (sync_again), sync_again = false, sync_started_at = case when sync_again then now() else sync_started_at end
    where id = p_location returning sync_running into again;
  return coalesce(again, false);  -- true = run once more
end $$;
revoke execute on function claim_sync(text) from public, anon, authenticated;
revoke execute on function finish_sync(text) from public, anon, authenticated;

-- Clients imported from Ready keep texting at $0 (balance goes negative = owed) until their first top-up.
alter table locations add column if not exists pause_enabled boolean not null default true;
