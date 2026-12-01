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
