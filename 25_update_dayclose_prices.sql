-- =====================================================================
-- Restockk update 25: price list for the DayClose app (READ-ONLY)
--  DayClose (the outlets' daily accounts app) values each outlet's month-end stock count.
--  It needs the latest rate the Store charged each outlet for each item. This adds two
--  read-only functions that return ONLY that. They cannot change orders, bills, stock or anything else.
--  Access needs a secret key (made below) that only the DayClose manager has.
-- Run in Restockk's Supabase: SQL Editor -> paste ALL of this -> Run. Safe to run again.
-- At the end it shows the key: copy it and paste it into DayClose -> Stock -> Restokk link.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

insert into public.settings (key, value)
values ('dayclose_key', encode(extensions.gen_random_bytes(18), 'hex'))
on conflict (key) do nothing;

-- Outlets (parties) that received Store bills, newest first
create or replace function public.dayclose_parties(p_key text)
returns table (party text, last_bill date, bills int)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_key is null or p_key <> (select value from settings where key = 'dayclose_key') then
    raise exception 'Wrong DayClose key';
  end if;
  return query
    select p.tally_ledger, max(e.vch_date), count(*)::int
      from party_entries e join parties p on p.id = e.party_id
     where e.debit > 0 and jsonb_typeof(e.items) = 'array' and jsonb_array_length(e.items) > 0
       and p.tally_ledger is not null
     group by p.tally_ledger
     order by max(e.vch_date) desc;
end $$;

-- Latest rate per outlet + item from Store bills in the last p_days days
create or replace function public.dayclose_prices(p_key text, p_parties text[] default null, p_days int default 120)
returns table (party text, item text, name text, name_hi text, unit text, rate numeric, qty_total numeric, last_date date)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_key is null or p_key <> (select value from settings where key = 'dayclose_key') then
    raise exception 'Wrong DayClose key';
  end if;
  return query
    with lines as (
      select p.tally_ledger as l_party, e.vch_date as l_date, e.synced_at as l_synced,
             trim(li->>'name') as l_item,
             nullif(trim(li->>'unit'), '') as l_unit,
             nullif(li->>'rate', '')::numeric as l_rate,
             coalesce(nullif(li->>'qty', '')::numeric, 0) as l_qty,
             coalesce(nullif(li->>'amount', '')::numeric, 0) as l_amount
        from party_entries e
        join parties p on p.id = e.party_id
        cross join lateral jsonb_array_elements(e.items) li
       where e.debit > 0
         and jsonb_typeof(e.items) = 'array'
         and coalesce((li->>'charge')::boolean, false) = false
         and e.vch_date >= current_date - greatest(p_days, 1)
         and (p_parties is null or p.tally_ledger = any (p_parties))
    ),
    priced as (
      select l.*, coalesce(nullif(l.l_rate, 0), case when l.l_qty > 0 then round(l.l_amount / l.l_qty, 2) end) as l_eff
        from lines l where l.l_item <> ''
    ),
    latest as (
      select distinct on (pr.l_party, lower(pr.l_item)) pr.l_party, pr.l_item, pr.l_unit, pr.l_eff, pr.l_date
        from priced pr where pr.l_eff is not null and pr.l_eff > 0
       order by pr.l_party, lower(pr.l_item), pr.l_date desc, pr.l_synced desc
    ),
    totals as (
      select pr.l_party as t_party, lower(pr.l_item) as t_key, sum(pr.l_qty) as t_qty
        from priced pr group by pr.l_party, lower(pr.l_item)
    )
    select lt.l_party, lt.l_item,
           coalesce(it.i_name, lt.l_item), it.i_hi,
           coalesce(lt.l_unit, it.i_unit), lt.l_eff, t.t_qty, lt.l_date
      from latest lt
      left join totals t on t.t_party = lt.l_party and t.t_key = lower(lt.l_item)
      left join lateral (select i.name as i_name, i.name_hi as i_hi, i.unit as i_unit from items i
                          where lower(i.tally_name) = lower(lt.l_item) limit 1) it on true
     order by lt.l_party, coalesce(it.i_name, lt.l_item);
end $$;

revoke all on function public.dayclose_parties(text) from public;
revoke all on function public.dayclose_prices(text, text[], int) from public;
grant execute on function public.dayclose_parties(text) to anon, authenticated;
grant execute on function public.dayclose_prices(text, text[], int) to anon, authenticated;

-- The key to paste into DayClose (keep it private):
select value as dayclose_key from public.settings where key = 'dayclose_key';
