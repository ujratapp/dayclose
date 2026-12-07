-- =====================================================================
-- DayClose · 16 · CashBook wallets → DayClose, automatically
--
-- CashBook sends every wallet movement to the "cashbook-webhook" function.
-- That function saves it in cashbook_events and calls cashbook_apply(),
-- which turns it into DayClose entries:
--   • Money sent to Camp / Kondhwa wallet  → Wallets · "Money issued" (+)
--   • Money pulled back from the wallet    → Wallets · "Money issued" (−)
--   • Staff pay someone from the wallet    → that day's wallet expense
--   • Refund / money collected in wallet   → Wallets · "Money issued" (+)
--   • Staff later fix category / note      → the same entry is updated
-- Each CashBook transaction is entered once only (cb_txn_id is unique).
--
-- Run once in Supabase → SQL Editor. Safe to run again.
-- =====================================================================

-- 1. Which CashBook wallet belongs to which outlet (last 10 digits of phone)
create table if not exists public.cashbook_wallets (
  phone     text primary key,                 -- 10 digits, no +91
  outlet_id uuid not null references public.outlets(id),
  note      text
);
insert into public.cashbook_wallets (phone, outlet_id, note)
select '8530371796', id, 'Camp wallet' from public.outlets where code = 'CAMP'
on conflict (phone) do nothing;
insert into public.cashbook_wallets (phone, outlet_id, note)
select '8485020767', id, 'Kondhwa wallet' from public.outlets where code = 'KONDHWA'
on conflict (phone) do nothing;

-- 2. Every message CashBook sends (kept so nothing is lost or doubled)
create table if not exists public.cashbook_events (
  id          text primary key,                 -- CashBook event id (idempotency key)
  type        text not null,
  txn_id      text,
  amount      numeric(12,2),
  phone       text,
  outlet_id   uuid references public.outlets(id),
  txn_date    date,
  payload     jsonb not null,
  status      text not null default 'new',      -- new | done | skipped | held | unverified | error
  info        text,
  entry_id    uuid,
  wallet_txn_id uuid,
  received_at timestamptz not null default now(),
  fixed_at    timestamptz
);
create index if not exists cashbook_events_status_idx on public.cashbook_events(status, received_at desc);
create index if not exists cashbook_events_txn_idx on public.cashbook_events(txn_id);

alter table public.cashbook_events  enable row level security;
alter table public.cashbook_wallets enable row level security;
drop policy if exists cb_events_admin on public.cashbook_events;
create policy cb_events_admin on public.cashbook_events for select using (public.is_admin());
drop policy if exists cb_events_admin_upd on public.cashbook_events;
create policy cb_events_admin_upd on public.cashbook_events for update using (public.is_admin());
drop policy if exists cb_wallets_admin on public.cashbook_wallets;
create policy cb_wallets_admin on public.cashbook_wallets for all using (public.is_admin()) with check (public.is_admin());

-- 3. Link DayClose rows to the CashBook transaction
alter table public.entries     add column if not exists cb_txn_id text;
alter table public.wallet_txns add column if not exists cb_txn_id text;
create unique index if not exists entries_cb_txn_uq     on public.entries(cb_txn_id)     where cb_txn_id is not null;
create unique index if not exists wallet_txns_cb_txn_uq on public.wallet_txns(cb_txn_id) where cb_txn_id is not null;

alter table public.entries drop constraint if exists entries_source_check;
alter table public.entries add constraint entries_source_check
  check (source in ('button','text','voice','new','cashbook'));

-- 4. Let CashBook add a wallet payment to a day that is already matched
--    (wallet payments don't change the cash match). Locked days stay closed.
create or replace function public.entries_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare d public.days; from_cb boolean := coalesce(current_setting('dayclose.cashbook', true), '') = '1';
begin
  if tg_op = 'DELETE' then
    select * into d from public.days where id = old.day_id;
  else
    select * into d from public.days where id = new.day_id;
  end if;
  if d.id is null then
    raise exception 'Day not found';
  end if;
  if d.status = 'locked' then
    raise exception 'This day is locked. Ask the manager to unlock it.';
  end if;
  if d.status = 'matched' and not public.is_admin() and not from_cb then
    raise exception 'This day is already matched.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  new.outlet_id := d.outlet_id;
  new.date := d.date;
  return new;
end $$;

-- 5. The worker
create or replace function public.cashbook_apply(p_event_id text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ev      public.cashbook_events;
  v_dt      jsonb;
  v_ph      text;
  v_oid     uuid;
  v_date   date;
  v_amt     numeric;
  v_ttype   text;
  v_merch   text;
  v_label text;
  v_cbcat   text;
  v_note  text;
  v_cat  uuid;
  v_par  uuid;
  v_day   uuid;
  v_prev numeric;
  v_new  uuid;
  v_hay     text;
begin
  select * into v_ev from cashbook_events where id = p_event_id for update;
  if not found then return 'missing'; end if;
  if v_ev.status = 'done' then return 'done'; end if;

  v_dt    := v_ev.payload -> 'data';
  v_amt   := nullif(v_dt ->> 'amount', '')::numeric;
  v_ttype := upper(coalesce(v_dt ->> 'txn_type', ''));
  v_ph    := right(regexp_replace(coalesce(v_dt -> 'employee' ->> 'phone', ''), '\D', '', 'g'), 10);
  v_date := (coalesce(nullif(v_dt ->> 'txn_timestamp', ''), v_ev.payload ->> 'event_timestamp')::timestamptz
            at time zone 'Asia/Kolkata')::date;
  select outlet_id into v_oid from cashbook_wallets where phone = v_ph;

  update cashbook_events set txn_id = v_dt ->> 'txn_id', amount = v_amt, phone = nullif(v_ph, ''),
         outlet_id = v_oid, txn_date = v_date where id = v_ev.id;

  -- Main CashBook account top-up: nothing to enter in DayClose
  if v_ev.type = 'virtual_account.loaded' then
    update cashbook_events set status = 'skipped', info = 'Main CashBook account loaded' where id = v_ev.id;
    return 'skipped';
  end if;

  if v_oid is null then
    update cashbook_events set status = 'skipped',
           info = 'Wallet ' || coalesce(nullif(v_ph, ''), '?') || ' is not Camp or Kondhwa' where id = v_ev.id;
    return 'skipped';
  end if;

  -- Money issued to / taken back from the outlet wallet
  if v_ev.type in ('virtual_account.transfer.out', 'virtual_account.transfer.in')
     or (v_ev.type = 'wallet.txn' and v_ttype in ('REFUND', 'COLLECT')) then
    insert into wallet_txns (outlet_id, date, amount, note, created_by, cb_txn_id)
    values (v_oid, v_date,
            case when v_ev.type = 'virtual_account.transfer.in' then -v_amt else v_amt end,
            case v_ev.type
              when 'virtual_account.transfer.out' then 'CashBook top-up'
              when 'virtual_account.transfer.in'  then 'CashBook · taken back'
              else 'CashBook · ' || lower(v_ttype) || coalesce(' · ' || nullif(v_dt -> 'merchant' ->> 'name', ''), '')
            end,
            null, v_dt ->> 'txn_id')
    on conflict (cb_txn_id) where cb_txn_id is not null do nothing
    returning id into v_new;
    update cashbook_events set status = 'done', wallet_txn_id = v_new,
           info = case when v_new is null then 'Already entered' else null end where id = v_ev.id;
    return 'done';
  end if;

  if v_ev.type not in ('wallet.txn', 'wallet.txn.update') then
    update cashbook_events set status = 'skipped', info = 'Not used: ' || v_ev.type where id = v_ev.id;
    return 'skipped';
  end if;

  -- A wallet payment
  v_merch := nullif(trim(coalesce(v_dt -> 'merchant' ->> 'name', '')), '');
  v_cbcat := nullif(trim(coalesce(v_dt ->> 'category', '')), '');
  v_note  := nullif(trim(concat_ws(' · ', nullif(v_dt ->> 'note', ''), nullif(v_dt ->> 'upi_remark', ''))), '');
  v_label := coalesce(v_merch, nullif(v_dt ->> 'upi_remark', ''), nullif(v_dt ->> 'note', ''), v_cbcat, 'CashBook payment');
  v_hay   := ' ' || regexp_replace(lower(concat_ws(' ', v_merch, v_dt ->> 'note', v_dt ->> 'upi_remark', v_cbcat)), '[^a-z0-9ऀ-ॿ]+', ' ', 'g') || ' ';

  -- Party by name, then category by CashBook category name, then by keywords
  select p.id, p.category_id into v_par, v_cat from parties p
   where p.active and v_merch is not null
     and (lower(p.name) = lower(v_merch) or lower(v_merch) like '%' || lower(p.name) || '%'
          or (length(v_merch) >= 5 and lower(p.name) like '%' || lower(v_merch) || '%'))
   order by length(p.name) desc limit 1;
  if v_par is not null then select name into v_label from parties where id = v_par; end if;
  if v_cat is null and v_cbcat is not null then
    select id into v_cat from categories
     where active and kind = 'expense' and lower(name) = lower(v_cbcat) limit 1;
  end if;
  if v_cat is null then
    select c.id into v_cat from categories c, unnest(c.keywords) k
     where c.active and c.kind = 'expense' and length(k) >= 3
       and v_hay like '% ' || lower(k) || ' %'
     order by length(k) desc limit 1;
  end if;

  -- Update of an entry that already exists
  if exists (select 1 from entries where cb_txn_id = v_dt ->> 'txn_id') then
    if v_ev.type = 'wallet.txn.update' then
      perform set_config('dayclose.cashbook', '1', true);
      update entries set note = left(concat_ws(' · ', v_note, 'CashBook'), 300)
       where cb_txn_id = v_dt ->> 'txn_id' and v_note is not null;
      update entries set category_id = v_cat, party_id = coalesce(v_par, party_id), needs_review = false
       where cb_txn_id = v_dt ->> 'txn_id' and needs_review and v_cat is not null;
      if upper(coalesce(v_dt ->> 'approval_status', '')) = 'REJECTED' then
        update entries set needs_review = true,
               note = concat_ws(' · ', entries.note, 'Rejected in CashBook' || coalesce(': ' || (v_dt ->> 'rejection_reason'), ''))
         where cb_txn_id = v_dt ->> 'txn_id';
      end if;
    end if;
    update cashbook_events set status = 'done', info = 'Updated',
           entry_id = (select id from entries where cb_txn_id = v_dt ->> 'txn_id') where id = v_ev.id;
    return 'done';
  end if;

  if upper(coalesce(v_dt ->> 'approval_status', '')) = 'REJECTED' then
    update cashbook_events set status = 'skipped', info = 'Rejected in CashBook' where id = v_ev.id;
    return 'skipped';
  end if;
  if v_ttype not in ('SPEND', '') or coalesce(v_amt, 0) <= 0 then
    update cashbook_events set status = 'skipped', info = 'Not a payment: ' || v_ttype where id = v_ev.id;
    return 'skipped';
  end if;

  -- The day (create it like open_day does)
  select id into v_day from days where outlet_id = v_oid and date = v_date;
  if v_day is null then
    select closing_cash into v_prev from day_summary
     where outlet_id = v_oid and date < v_date order by date desc limit 1;
    insert into days (outlet_id, date, opening_cash) values (v_oid, v_date, coalesce(v_prev, 0))
      on conflict (outlet_id, date) do nothing;
    select id into v_day from days where outlet_id = v_oid and date = v_date;
  end if;
  if (select status from days where id = v_day) = 'locked' then
    update cashbook_events set status = 'held', info = 'Day is locked — unlock it, then tap "Try again"' where id = v_ev.id;
    perform push_admins('CashBook payment on a locked day',
      (select name from outlets where id = v_oid) || ' · ₹' || v_amt || ' · ' || v_label || ' · ' || to_char(v_date, 'DD Mon'));
    return 'held';
  end if;

  perform set_config('dayclose.cashbook', '1', true);
  insert into entries (day_id, outlet_id, date, kind, mode, category_id, party_id, label, amount, note,
                       source, needs_review, client_id, created_by, cb_txn_id)
  values (v_day, v_oid, v_date, 'expense', 'wallet', v_cat, v_par, left(v_label, 120), v_amt,
          left(concat_ws(' · ', v_note, 'CashBook'), 300), 'cashbook', v_cat is null,
          'cb-' || (v_dt ->> 'txn_id'), null, v_dt ->> 'txn_id')
  on conflict do nothing
  returning id into v_new;

  update cashbook_events set status = 'done', entry_id = v_new,
         info = case when v_cat is null then 'Category to choose' end where id = v_ev.id;
  return 'done';
exception when others then
  update cashbook_events set status = 'error', info = left(sqlerrm, 300) where id = p_event_id;
  return 'error';
end $$;
revoke all on function public.cashbook_apply(text) from public, anon, authenticated;
grant execute on function public.cashbook_apply(text) to service_role;

-- 6. "Try again" button for owner / manager (held or error events)
create or replace function public.cashbook_retry(p_event_id text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update cashbook_events set status = 'new', info = null where id = p_event_id and status in ('held', 'error');
  return public.cashbook_apply(p_event_id);
end $$;
revoke all on function public.cashbook_retry(text) from public, anon;
grant execute on function public.cashbook_retry(text) to authenticated;

-- 7. Owner marks an event as handled by hand
create or replace function public.cashbook_dismiss(p_event_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update cashbook_events set status = 'skipped', info = coalesce(info, '') || ' · dismissed', fixed_at = now()
   where id = p_event_id;
end $$;
revoke all on function public.cashbook_dismiss(text) from public, anon;
grant execute on function public.cashbook_dismiss(text) to authenticated;
