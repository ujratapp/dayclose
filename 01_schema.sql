-- =====================================================================
-- DayClose  ·  database schema (Phase 1)
-- Run this whole file once in Supabase → SQL Editor → New query → Run
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Units (outlets + store) ----------------------------------
create table if not exists public.outlets (
  id          uuid primary key default gen_random_uuid(),
  code        text unique not null,
  name        text not null,
  kind        text not null default 'outlet' check (kind in ('outlet','store')),
  staff_entry boolean not null default true,     -- true = staff enter data, false = central accountant enters
  active      boolean not null default true,
  sort        int not null default 0
);

-- ---------- People ----------------------------------------------------
create table if not exists public.profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  name       text not null default '',
  role       text not null default 'pending' check (role in ('owner','manager','staff','pending')),
  outlet_id  uuid references public.outlets(id),
  login_id   text,
  created_at timestamptz not null default now()
);

-- ---------- Settings (one row) ----------------------------------------
create table if not exists public.settings (
  id               int primary key default 1 check (id = 1),
  comp_in_petpooja boolean not null default false  -- true if Petpooja's sales total includes complimentary bills
);
insert into public.settings (id) values (1) on conflict do nothing;

-- ---------- Categories, parties, quick buttons ------------------------
create table if not exists public.categories (
  id       uuid primary key default gen_random_uuid(),
  name     text not null unique,
  name_hi  text,
  grp      text not null default 'Other',       -- P&L group, e.g. Raw Material, Staff Welfare, Utilities
  kind     text not null default 'expense' check (kind in ('expense','sale','adjustment')),
  keywords text[] not null default '{}',        -- words that make the app suggest this category
  sort     int not null default 100,
  active   boolean not null default true
);

create table if not exists public.parties (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique,
  category_id  uuid references public.categories(id),
  default_mode text not null default 'cash' check (default_mode in ('cash','wallet')),
  phone        text,
  active       boolean not null default true
);

-- The big buttons staff tap every day
create table if not exists public.quick_items (
  id           uuid primary key default gen_random_uuid(),
  label        text not null,
  label_hi     text,
  kind         text not null check (kind in ('expense','sale','adjustment')),
  sub          text check (sub in ('cash','online','aggregator','cancel','complimentary')),
  category_id  uuid references public.categories(id),
  party_id     uuid references public.parties(id),
  default_mode text not null default 'cash' check (default_mode in ('cash','wallet','online','none')),
  outlet_id    uuid references public.outlets(id),   -- null = shown at every outlet
  keywords     text[] not null default '{}',
  sort         int not null default 100,
  active       boolean not null default true,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);

-- ---------- Days & entries --------------------------------------------
create table if not exists public.days (
  id             uuid primary key default gen_random_uuid(),
  outlet_id      uuid not null references public.outlets(id),
  date           date not null,
  status         text not null default 'open'
                 check (status in ('open','submitted','mismatch','matched','locked')),
  opening_cash   numeric(12,2) not null default 0,
  opening_manual boolean not null default false,
  petpooja_sales numeric(12,2),
  difference     numeric(12,2),       -- + = SHORT, − = EXCESS (Petpooja minus reported)
  submitted_at   timestamptz,
  submitted_by   uuid,
  matched_at     timestamptz,
  matched_by     uuid,
  note           text,
  unique (outlet_id, date)
);

create table if not exists public.entries (
  id            uuid primary key default gen_random_uuid(),
  day_id        uuid not null references public.days(id) on delete cascade,
  outlet_id     uuid not null references public.outlets(id),
  date          date not null,
  kind          text not null check (kind in ('expense','sale','adjustment')),
  sub           text check (sub in ('cash','online','aggregator','cancel','complimentary')),
  mode          text not null default 'cash' check (mode in ('cash','wallet','online','none')),
  category_id   uuid references public.categories(id),
  party_id      uuid references public.parties(id),
  quick_item_id uuid references public.quick_items(id) on delete set null,
  label         text not null,
  amount        numeric(12,2) not null check (amount > 0),
  note          text,
  source        text not null default 'button' check (source in ('button','text','voice','new')),
  needs_review  boolean not null default false,
  client_id     text unique,          -- lets the phone retry safely when the internet drops
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists entries_day_idx on public.entries(day_id);
create index if not exists entries_outlet_date_idx on public.entries(outlet_id, date);

-- Money the owner issues to an outlet's wallet (+) or takes back (−)
create table if not exists public.wallet_txns (
  id         uuid primary key default gen_random_uuid(),
  outlet_id  uuid not null references public.outlets(id),
  date       date not null,
  amount     numeric(12,2) not null check (amount <> 0),
  note       text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- Chat-style messages between manager and outlet (Short/Excess alerts, replies)
create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  outlet_id  uuid not null references public.outlets(id),
  day_id     uuid references public.days(id) on delete cascade,
  from_user  uuid default auth.uid(),
  from_role  text not null default 'staff',
  body       text not null,
  created_at timestamptz not null default now()
);
create index if not exists messages_outlet_idx on public.messages(outlet_id, created_at);

-- =====================================================================
-- Helper functions
-- =====================================================================
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where user_id = auth.uid()
$$;

create or replace function public.my_outlet() returns uuid
language sql stable security definer set search_path = public as $$
  select outlet_id from public.profiles where user_id = auth.uid()
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('owner','manager') from public.profiles where user_id = auth.uid()), false)
$$;

create or replace function public.can_use_outlet(p_outlet uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.profiles
                 where user_id = auth.uid() and role = 'staff' and outlet_id = p_outlet)
$$;

-- New login → profile. The very first person becomes Owner; everyone else waits for approval.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, name, role, login_id)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'name', ''),
          case when exists (select 1 from public.profiles where role = 'owner') then 'pending' else 'owner' end,
          split_part(new.email, '@', 1));
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Entries always take outlet/date from their day, and can't be changed once a day is matched/locked
create or replace function public.entries_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare d public.days;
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
  if d.status = 'matched' and not public.is_admin() then
    raise exception 'This day is already matched.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  new.outlet_id := d.outlet_id;
  new.date := d.date;
  return new;
end $$;

drop trigger if exists entries_guard_trg on public.entries;
create trigger entries_guard_trg before insert or update or delete on public.entries
  for each row execute function public.entries_guard();

-- =====================================================================
-- Day summary (the heart of the match)
--   Petpooja should be = Cash(net) + Cash expenses + Online + Aggregator + Cancelled
--                         (+ Complimentary, if Petpooja counts it)
--   difference = Petpooja − that total   →  + SHORT,  − EXCESS
--   Closing cash = Opening cash + Cash(net)
-- =====================================================================
create or replace view public.day_summary with (security_invoker = on) as
select
  d.*,
  o.name  as outlet_name,
  o.code  as outlet_code,
  coalesce(t.cash_net, 0)    as cash_net,
  coalesce(t.online, 0)      as online,
  coalesce(t.aggregator, 0)  as aggregator,
  coalesce(t.cancelled, 0)   as cancelled,
  coalesce(t.comp, 0)        as complimentary,
  coalesce(t.cash_exp, 0)    as cash_expenses,
  coalesce(t.wallet_exp, 0)  as wallet_expenses,
  coalesce(t.other_exp, 0)   as other_expenses,
  coalesce(t.n, 0)           as entry_count,
  coalesce(t.review, 0)      as review_count,
  ( coalesce(t.cash_net,0) + coalesce(t.cash_exp,0) + coalesce(t.online,0)
    + coalesce(t.aggregator,0) + coalesce(t.cancelled,0)
    + case when s.comp_in_petpooja then coalesce(t.comp,0) else 0 end ) as expected_sales,
  case when d.petpooja_sales is null then null else
    d.petpooja_sales - ( coalesce(t.cash_net,0) + coalesce(t.cash_exp,0) + coalesce(t.online,0)
      + coalesce(t.aggregator,0) + coalesce(t.cancelled,0)
      + case when s.comp_in_petpooja then coalesce(t.comp,0) else 0 end )
  end as live_difference,
  d.opening_cash + coalesce(t.cash_net, 0) as closing_cash
from public.days d
join public.outlets o on o.id = d.outlet_id
cross join public.settings s
left join lateral (
  select
    sum(amount) filter (where kind = 'sale' and sub = 'cash')             as cash_net,
    sum(amount) filter (where kind = 'sale' and sub = 'online')           as online,
    sum(amount) filter (where kind = 'sale' and sub = 'aggregator')       as aggregator,
    sum(amount) filter (where kind = 'adjustment' and sub = 'cancel')     as cancelled,
    sum(amount) filter (where kind = 'adjustment' and sub = 'complimentary') as comp,
    sum(amount) filter (where kind = 'expense' and mode = 'cash')         as cash_exp,
    sum(amount) filter (where kind = 'expense' and mode = 'wallet')       as wallet_exp,
    sum(amount) filter (where kind = 'expense' and mode in ('online','none')) as other_exp,
    count(*) as n,
    count(*) filter (where needs_review) as review
  from public.entries e where e.day_id = d.id
) t on true;

-- Wallet balance per outlet up to a date
create or replace function public.wallet_balance(p_outlet uuid, p_date date) returns numeric
language sql stable security invoker set search_path = public as $$
  select coalesce((select sum(amount) from public.wallet_txns where outlet_id = p_outlet and date <= p_date), 0)
       - coalesce((select sum(amount) from public.entries
                   where outlet_id = p_outlet and date <= p_date and kind = 'expense' and mode = 'wallet'), 0)
$$;

-- =====================================================================
-- Actions (called from the app)
-- =====================================================================

-- Get today's (or any) day for an outlet, creating it if needed.
-- Opening cash = previous day's closing cash.
create or replace function public.open_day(p_outlet uuid, p_date date) returns public.days
language plpgsql security definer set search_path = public as $$
declare d public.days; prev_close numeric;
begin
  if not public.can_use_outlet(p_outlet) then raise exception 'Not allowed'; end if;
  select * into d from public.days where outlet_id = p_outlet and date = p_date;
  if found then return d; end if;
  select closing_cash into prev_close from public.day_summary
    where outlet_id = p_outlet and date < p_date order by date desc limit 1;
  insert into public.days (outlet_id, date, opening_cash)
    values (p_outlet, p_date, coalesce(prev_close, 0))
    on conflict (outlet_id, date) do nothing;
  select * into d from public.days where outlet_id = p_outlet and date = p_date;
  return d;
end $$;

-- Staff: "Close Day" (also used to re-send after fixing a Short)
create or replace function public.submit_day(p_day uuid) returns public.days
language plpgsql security definer set search_path = public as $$
declare d public.days; who text;
begin
  select * into d from public.days where id = p_day;
  if d.id is null or not public.can_use_outlet(d.outlet_id) then raise exception 'Not allowed'; end if;
  if d.status in ('matched','locked') then return d; end if;
  update public.days set status = 'submitted', submitted_at = now(), submitted_by = auth.uid()
    where id = p_day returning * into d;
  select coalesce(nullif(name,''), login_id) into who from public.profiles where user_id = auth.uid();
  insert into public.messages (outlet_id, day_id, from_role, body)
    values (d.outlet_id, d.id, coalesce(public.my_role(),'staff'),
            'Day closed by ' || coalesce(who,'staff') || ' · दिन बंद किया');
  return d;
end $$;

-- Recalculate opening cash from the previous day (unless set by hand)
create or replace function public.refresh_opening(p_day uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d public.days; prev_close numeric;
begin
  select * into d from public.days where id = p_day;
  if d.opening_manual then return; end if;
  select closing_cash into prev_close from public.day_summary
    where outlet_id = d.outlet_id and date < d.date order by date desc limit 1;
  update public.days set opening_cash = coalesce(prev_close, 0) where id = p_day;
end $$;

-- Manager: enter Petpooja total → result + message to the outlet
create or replace function public.match_day(p_day uuid, p_petpooja numeric) returns json
language plpgsql security definer set search_path = public as $$
declare s record; diff numeric; msg text;
begin
  if not public.is_admin() then raise exception 'Only manager or owner can match'; end if;
  perform public.refresh_opening(p_day);
  update public.days set petpooja_sales = p_petpooja where id = p_day;
  select * into s from public.day_summary where id = p_day;
  diff := s.live_difference;
  update public.days
     set difference = diff,
         status = case when diff = 0 then 'matched' else 'mismatch' end,
         matched_at = now(), matched_by = auth.uid()
   where id = p_day;
  msg := case
    when diff = 0 then 'All matched ✓ · सब सही है'
    when diff > 0 then '₹' || trim(to_char(diff, 'FM99,99,99,990.##')) || ' Short · कम है — please check cash or missing expense'
    else '₹' || trim(to_char(-diff, 'FM99,99,99,990.##')) || ' Excess · ज़्यादा है — please check unbilled sale or wrong entry'
  end;
  insert into public.messages (outlet_id, day_id, from_role, body) values (s.outlet_id, p_day, 'manager', msg);
  select * into s from public.day_summary where id = p_day;
  return row_to_json(s);
end $$;

-- Manager: accept the day as final (even with a difference; it is recorded)
create or replace function public.lock_day(p_day uuid, p_note text default null) returns public.days
language plpgsql security definer set search_path = public as $$
declare d public.days;
begin
  if not public.is_admin() then raise exception 'Only manager or owner can lock'; end if;
  update public.days set status = 'locked', note = coalesce(p_note, note) where id = p_day returning * into d;
  return d;
end $$;

create or replace function public.unlock_day(p_day uuid) returns public.days
language plpgsql security definer set search_path = public as $$
declare d public.days;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update public.days set status = 'submitted' where id = p_day returning * into d;
  return d;
end $$;

create or replace function public.set_opening(p_day uuid, p_amount numeric) returns public.days
language plpgsql security definer set search_path = public as $$
declare d public.days;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update public.days set opening_cash = p_amount, opening_manual = true where id = p_day returning * into d;
  return d;
end $$;

-- Owner/manager: set a person's name, role and outlet
create or replace function public.set_profile(p_user uuid, p_name text, p_role text, p_outlet uuid) returns public.profiles
language plpgsql security definer set search_path = public as $$
declare me text := public.my_role(); target public.profiles;
begin
  if me not in ('owner','manager') then raise exception 'Not allowed'; end if;
  select * into target from public.profiles where user_id = p_user;
  if target.role = 'owner' and me <> 'owner' then raise exception 'Only the owner can change an owner'; end if;
  if p_role in ('owner','manager') and me <> 'owner' then raise exception 'Only the owner can make managers'; end if;
  if p_role not in ('owner','manager','staff','pending') then raise exception 'Bad role'; end if;
  update public.profiles
     set name = coalesce(p_name, name), role = p_role,
         outlet_id = case when p_role = 'staff' then p_outlet else null end
   where user_id = p_user returning * into target;
  return target;
end $$;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.outlets     enable row level security;
alter table public.profiles    enable row level security;
alter table public.settings    enable row level security;
alter table public.categories  enable row level security;
alter table public.parties     enable row level security;
alter table public.quick_items enable row level security;
alter table public.days        enable row level security;
alter table public.entries     enable row level security;
alter table public.wallet_txns enable row level security;
alter table public.messages    enable row level security;

-- Reference data: everyone signed in (and approved) can read; owner/manager can change
do $$
declare t text;
begin
  foreach t in array array['outlets','settings','categories','parties'] loop
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select to authenticated using (public.my_role() <> ''pending'')', t, t);
    execute format('drop policy if exists %I_write on public.%I', t, t);
    execute format('create policy %I_write on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t, t);
  end loop;
end $$;

-- Quick buttons: read all; staff may add buttons for their own outlet (from "New item")
drop policy if exists qi_read on public.quick_items;
create policy qi_read on public.quick_items for select to authenticated using (public.my_role() <> 'pending');
drop policy if exists qi_admin on public.quick_items;
create policy qi_admin on public.quick_items for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists qi_staff_add on public.quick_items;
create policy qi_staff_add on public.quick_items for insert to authenticated
  with check (public.my_role() = 'staff' and outlet_id = public.my_outlet() and kind = 'expense');

-- Profiles: see yourself; owner/manager see everyone (changes go through set_profile)
drop policy if exists prof_read on public.profiles;
create policy prof_read on public.profiles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Days: own outlet or admin; changes only through the functions above
drop policy if exists days_read on public.days;
create policy days_read on public.days for select to authenticated using (public.can_use_outlet(outlet_id));
drop policy if exists days_admin on public.days;
create policy days_admin on public.days for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Entries
drop policy if exists ent_read on public.entries;
create policy ent_read on public.entries for select to authenticated using (public.can_use_outlet(outlet_id));
drop policy if exists ent_insert on public.entries;
create policy ent_insert on public.entries for insert to authenticated
  with check (exists (select 1 from public.days d where d.id = day_id and public.can_use_outlet(d.outlet_id)));
drop policy if exists ent_update on public.entries;
create policy ent_update on public.entries for update to authenticated
  using (public.is_admin() or (created_by = auth.uid() and public.can_use_outlet(outlet_id)))
  with check (public.is_admin() or (created_by = auth.uid() and public.can_use_outlet(outlet_id)));
drop policy if exists ent_delete on public.entries;
create policy ent_delete on public.entries for delete to authenticated
  using (public.is_admin() or (created_by = auth.uid() and public.can_use_outlet(outlet_id)));

-- Wallet: outlet can see; only owner/manager add
drop policy if exists wal_read on public.wallet_txns;
create policy wal_read on public.wallet_txns for select to authenticated using (public.can_use_outlet(outlet_id));
drop policy if exists wal_admin on public.wallet_txns;
create policy wal_admin on public.wallet_txns for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Messages
drop policy if exists msg_read on public.messages;
create policy msg_read on public.messages for select to authenticated using (public.can_use_outlet(outlet_id));
drop policy if exists msg_insert on public.messages;
create policy msg_insert on public.messages for insert to authenticated
  with check (public.can_use_outlet(outlet_id) and from_user = auth.uid());

-- Function permissions
revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.open_day(uuid, date), public.submit_day(uuid), public.match_day(uuid, numeric),
  public.lock_day(uuid, text), public.unlock_day(uuid), public.set_opening(uuid, numeric),
  public.set_profile(uuid, text, text, uuid), public.wallet_balance(uuid, date), public.refresh_opening(uuid)
  to authenticated;
grant select on public.day_summary to authenticated;

-- Live updates on phones (Supabase Realtime)
do $$
begin
  alter publication supabase_realtime add table public.messages, public.days, public.entries;
exception when others then
  raise notice 'Realtime publication not changed: %', sqlerrm;
end $$;
