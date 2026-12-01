-- Run this once if you already ran schema.sql before fees were added.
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
