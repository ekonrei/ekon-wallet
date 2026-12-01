-- Wallet v3: detailed client billing pages (usage log with numbers, fast filters). Safe to run more than once.
alter table usage_events add column if not exists peer text;          -- the other phone number on the text
create index if not exists usage_events_loc_time on usage_events(location_id, msg_at desc);
create index if not exists ledger_loc_kind_time on ledger(location_id, kind, created_at desc);

-- Totals by text type for a client and date range (fast even with tens of thousands of texts).
create or replace function usage_summary(p_location text, p_from timestamptz, p_to timestamptz)
returns table(kind text, messages bigint, segments bigint, amount bigint, ready_cost bigint)
language sql stable as $$
  select coalesce(kind, case when is_mms then 'mms' else 'sms_out' end) as kind,
         count(*)::bigint, coalesce(sum(segments),0)::bigint, coalesce(sum(cost_micros),0)::bigint, coalesce(sum(ready_cost_micros),0)::bigint
  from usage_events
  where location_id = p_location and coalesce(msg_at, created_at) >= p_from and coalesce(msg_at, created_at) < p_to
  group by 1
$$;
revoke execute on function usage_summary(text, timestamptz, timestamptz) from public, anon, authenticated;
