-- =====================================================================
-- DayClose · price list + month-end stock count
-- Run once in DayClose's Supabase (after 01, 02, 03). Safe to run again.
-- =====================================================================

-- Which outlets share prices, and which Restokk (Tally) party their Store bills go to
alter table public.outlets add column if not exists price_group   text;   -- Camp + Kondhwa = PUNE
alter table public.outlets add column if not exists restokk_party text;   -- e.g. the Pune ledger in Tally
update public.outlets set price_group = 'PUNE' where code in ('CAMP','KONDHWA') and price_group is null;
update public.outlets set price_group = code where price_group is null;

-- Settings only owner/manager can read (e.g. the Restokk key)
create table if not exists public.admin_settings (key text primary key, value text);
alter table public.admin_settings enable row level security;
drop policy if exists admin_settings_all on public.admin_settings;
create policy admin_settings_all on public.admin_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- Price list ----------
create table if not exists public.prices (
  id          uuid primary key default gen_random_uuid(),
  price_group text not null,
  item_key    text not null,                -- lower-case name, used to match
  name        text not null,
  name_hi     text,
  unit        text,
  rate        numeric(12,2),
  source      text not null default 'manual' check (source in ('store','bill','manual')),
  source_ref  text,                         -- Restokk party / supplier name
  last_date   date,
  in_count    boolean not null default true,  -- show on the stock count list
  sort        int not null default 100,
  updated_at  timestamptz not null default now(),
  unique (price_group, item_key)
);
alter table public.prices enable row level security;
drop policy if exists prices_read on public.prices;
create policy prices_read on public.prices for select to authenticated using (public.my_role() <> 'pending');
drop policy if exists prices_admin on public.prices;
create policy prices_admin on public.prices for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Add or update one price; a newer (or same-day) price replaces an older one
create or replace function public.upsert_price(p_group text, p_name text, p_name_hi text, p_unit text, p_rate numeric,
                                               p_source text, p_ref text, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare k text := lower(trim(p_name));
begin
  if k is null or k = '' or p_group is null then return; end if;
  insert into prices (price_group, item_key, name, name_hi, unit, rate, source, source_ref, last_date, updated_at)
  values (p_group, k, trim(p_name), nullif(p_name_hi, ''), nullif(p_unit, ''), p_rate, p_source, p_ref, coalesce(p_date, current_date), now())
  on conflict (price_group, item_key) do update set
    rate       = case when excluded.rate is not null and (prices.last_date is null or excluded.last_date >= prices.last_date) then excluded.rate else prices.rate end,
    source     = case when excluded.rate is not null and (prices.last_date is null or excluded.last_date >= prices.last_date) then excluded.source else prices.source end,
    source_ref = case when excluded.rate is not null and (prices.last_date is null or excluded.last_date >= prices.last_date) then excluded.source_ref else prices.source_ref end,
    last_date  = greatest(coalesce(prices.last_date, excluded.last_date), excluded.last_date),
    name_hi    = coalesce(prices.name_hi, excluded.name_hi),
    unit       = coalesce(prices.unit, excluded.unit),
    updated_at = now();
end $$;

-- Owner/manager: load Store prices fetched from Restokk.
-- p_rows = [{party, item, name, name_hi, unit, rate, last_date}, ...]
create or replace function public.import_store_prices(p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare x jsonb; g text; n int := 0;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    for g in select distinct price_group from outlets where restokk_party is not null and lower(restokk_party) = lower(x->>'party') loop
      perform public.upsert_price(g, coalesce(nullif(x->>'name', ''), x->>'item'), x->>'name_hi', x->>'unit',
                                  nullif(x->>'rate', '')::numeric, 'store', x->>'party', nullif(x->>'last_date', '')::date);
      n := n + 1;
    end loop;
  end loop;
  insert into admin_settings (key, value) values ('restokk_last_import', now()::text)
    on conflict (key) do update set value = excluded.value;
  return n;
end $$;

-- Every item read from a local supplier's bill photo updates that outlet group's price
create or replace function public.bill_item_to_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare g text; bdate date; r numeric;
begin
  select price_group into g from outlets where id = new.outlet_id;
  select coalesce(bill_date, date) into bdate from bills where id = new.bill_id;
  r := coalesce(nullif(new.rate, 0), case when coalesce(new.qty, 0) > 0 and new.amount is not null then round(new.amount / new.qty, 2) end);
  if r is not null and r > 0 then
    perform public.upsert_price(g, new.name, null, new.unit, r, 'bill', new.party_name, coalesce(bdate, new.date));
  end if;
  return new;
end $$;
drop trigger if exists bill_item_to_price_trg on public.bill_items;
create trigger bill_item_to_price_trg after insert on public.bill_items for each row execute function public.bill_item_to_price();

-- ---------- Stock counts ----------
create table if not exists public.stock_counts (
  id           uuid primary key default gen_random_uuid(),
  outlet_id    uuid not null references public.outlets(id),
  count_date   date not null,
  status       text not null default 'draft' check (status in ('draft','submitted','locked')),
  total_value  numeric(14,2),
  item_count   int,
  unpriced     int,
  note         text,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  submitted_by uuid,
  submitted_at timestamptz,
  unique (outlet_id, count_date)
);

create table if not exists public.stock_count_lines (
  id          uuid primary key default gen_random_uuid(),
  count_id    uuid not null references public.stock_counts(id) on delete cascade,
  outlet_id   uuid not null references public.outlets(id),
  item_key    text not null,
  name        text not null,
  name_hi     text,
  unit        text,
  qty         numeric(14,3),
  rate        numeric(12,2),
  value       numeric(14,2) generated always as (round(coalesce(qty, 0) * coalesce(rate, 0), 2)) stored,
  rate_source text,
  rate_fixed  boolean not null default false,   -- manager typed this rate by hand
  sort        int not null default 100,
  updated_at  timestamptz not null default now(),
  unique (count_id, item_key)
);
create index if not exists scl_count_idx on public.stock_count_lines(count_id);

alter table public.stock_counts      enable row level security;
alter table public.stock_count_lines enable row level security;

drop policy if exists sc_read on public.stock_counts;
create policy sc_read on public.stock_counts for select to authenticated using (public.can_use_outlet(outlet_id));
drop policy if exists sc_admin on public.stock_counts;
create policy sc_admin on public.stock_counts for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists scl_read on public.stock_count_lines;
create policy scl_read on public.stock_count_lines for select to authenticated using (public.can_use_outlet(outlet_id));
drop policy if exists scl_write on public.stock_count_lines;
create policy scl_write on public.stock_count_lines for all to authenticated
  using (public.is_admin() or exists (select 1 from public.stock_counts c where c.id = count_id and c.status = 'draft' and public.can_use_outlet(c.outlet_id)))
  with check (public.is_admin() or exists (select 1 from public.stock_counts c where c.id = count_id and c.status = 'draft' and public.can_use_outlet(c.outlet_id)));

-- Lines take outlet from their count; locked counts can't change
create or replace function public.scl_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.stock_counts;
begin
  select * into c from public.stock_counts where id = coalesce(new.count_id, old.count_id);
  if c.status = 'locked' then raise exception 'This stock count is locked.'; end if;
  if c.status = 'submitted' and not public.is_admin() then raise exception 'Stock count already submitted.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  new.outlet_id := c.outlet_id;
  new.item_key := lower(trim(new.name));
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists scl_guard_trg on public.stock_count_lines;
create trigger scl_guard_trg before insert or update or delete on public.stock_count_lines
  for each row execute function public.scl_guard();

-- Open (or create) the count for an outlet and date
create or replace function public.open_count(p_outlet uuid, p_date date) returns public.stock_counts
language plpgsql security definer set search_path = public as $$
declare c public.stock_counts;
begin
  if not public.can_use_outlet(p_outlet) then raise exception 'Not allowed'; end if;
  select * into c from public.stock_counts where outlet_id = p_outlet and count_date = p_date;
  if found then return c; end if;
  insert into public.stock_counts (outlet_id, count_date) values (p_outlet, p_date)
    on conflict (outlet_id, count_date) do nothing;
  select * into c from public.stock_counts where outlet_id = p_outlet and count_date = p_date;
  return c;
end $$;

-- Put today's price on every line (except rates the manager fixed) and total it
create or replace function public.value_count(p_count uuid) returns public.stock_counts
language plpgsql security definer set search_path = public as $$
declare c public.stock_counts; g text;
begin
  select * into c from public.stock_counts where id = p_count;
  if c.id is null or not public.can_use_outlet(c.outlet_id) then raise exception 'Not allowed'; end if;
  if c.status = 'locked' then return c; end if;
  select price_group into g from public.outlets where id = c.outlet_id;
  update public.stock_count_lines l
     set rate = p.rate, rate_source = p.source || coalesce(' · ' || p.source_ref, '') || coalesce(' · ' || to_char(p.last_date, 'DD Mon'), '')
    from public.prices p
   where l.count_id = p_count and not l.rate_fixed and p.price_group = g and p.item_key = l.item_key;
  update public.stock_counts set
    total_value = (select coalesce(sum(value), 0) from public.stock_count_lines where count_id = p_count and coalesce(qty, 0) <> 0),
    item_count  = (select count(*) from public.stock_count_lines where count_id = p_count and coalesce(qty, 0) <> 0),
    unpriced    = (select count(*) from public.stock_count_lines where count_id = p_count and coalesce(qty, 0) <> 0 and coalesce(rate, 0) = 0)
   where id = p_count returning * into c;
  return c;
end $$;

create or replace function public.submit_count(p_count uuid) returns public.stock_counts
language plpgsql security definer set search_path = public as $$
declare c public.stock_counts; who text;
begin
  select * into c from public.stock_counts where id = p_count;
  if c.id is null or not public.can_use_outlet(c.outlet_id) then raise exception 'Not allowed'; end if;
  if c.status <> 'draft' then return c; end if;
  perform public.value_count(p_count);
  update public.stock_counts set status = 'submitted', submitted_by = auth.uid(), submitted_at = now()
   where id = p_count returning * into c;
  select coalesce(nullif(name, ''), login_id) into who from public.profiles where user_id = auth.uid();
  insert into public.messages (outlet_id, from_role, body)
    values (c.outlet_id, coalesce(public.my_role(), 'staff'),
            'Stock count submitted by ' || coalesce(who, 'staff') || ' (' || c.item_count || ' items) · स्टॉक गिनती भेजी');
  return c;
end $$;

create or replace function public.set_count_status(p_count uuid, p_status text) returns public.stock_counts
language plpgsql security definer set search_path = public as $$
declare c public.stock_counts;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if p_status not in ('draft','submitted','locked') then raise exception 'Bad status'; end if;
  if p_status = 'locked' then perform public.value_count(p_count); end if;
  update public.stock_counts set status = p_status where id = p_count returning * into c;
  return c;
end $$;

grant execute on function public.open_count(uuid, date), public.value_count(uuid), public.submit_count(uuid),
  public.set_count_status(uuid, text), public.import_store_prices(jsonb) to authenticated;
revoke all on function public.upsert_price(text, text, text, text, numeric, text, text, date) from public, anon, authenticated;
revoke all on function public.bill_item_to_price() from public, anon, authenticated;
