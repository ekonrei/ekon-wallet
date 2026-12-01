-- Run once (after add-fees.sql) to enable the Buy a Number page.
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
