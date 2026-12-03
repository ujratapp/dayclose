-- =====================================================================
-- DayClose update 12
-- 1) "Other income" (Oil sale, Gatta/cardboard sale): money coming in that is NOT
--    product sale. Not counted in the Petpooja match. Cash ones add to cash in hand.
-- 2) Excess result is kept with owner/manager only (no message / alert to the outlet).
--    Short and Matched are still sent to the outlet.
-- =====================================================================
do $$ declare r record; begin
  for r in select c.conname, t.relname from pg_constraint c join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relnamespace = 'public'::regnamespace
             and t.relname in ('entries','quick_items')
             and pg_get_constraintdef(c.oid) ~ '\(sub' loop
    execute format('alter table public.%I drop constraint %I', r.relname, r.conname);
  end loop;
end $$;
alter table public.entries add constraint entries_sub_check check (sub in ('cash','online','aggregator','cancel','complimentary','other'));
alter table public.quick_items add constraint quick_items_sub_check check (sub in ('cash','online','aggregator','cancel','complimentary','other'));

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
  d.opening_cash + coalesce(t.cash_net, 0) + coalesce(t.other_cash, 0) - coalesce(t.reserve_exp, 0) as closing_cash,
  coalesce(t.reserve_exp, 0) as reserve_expenses,
  coalesce(t.other_cash, 0) as other_income_cash,
  coalesce(t.other_online, 0) as other_income_online
from public.days d
join public.outlets o on o.id = d.outlet_id
cross join public.settings s
left join lateral (
  select
    sum(amount) filter (where kind = 'sale' and sub = 'cash')             as cash_net,
    sum(amount) filter (where kind = 'sale' and sub = 'online')           as online,
    sum(amount) filter (where kind = 'sale' and sub = 'aggregator')       as aggregator,
    sum(amount) filter (where kind = 'adjustment' and sub = 'cancel')     as cancelled,
    sum(amount) filter (where kind = 'sale' and sub = 'other' and mode = 'cash') as other_cash,
    sum(amount) filter (where kind = 'sale' and sub = 'other' and mode <> 'cash') as other_online,
    sum(amount) filter (where kind = 'adjustment' and sub = 'complimentary') as comp,
    sum(amount) filter (where kind = 'expense' and mode = 'cash')         as cash_exp,
    sum(amount) filter (where kind = 'expense' and mode = 'wallet')       as wallet_exp,
    sum(amount) filter (where kind = 'expense' and mode = 'reserve')      as reserve_exp,
    sum(amount) filter (where kind = 'expense' and mode in ('online','none')) as other_exp,
    count(*) as n,
    count(*) filter (where needs_review) as review
  from public.entries e where e.day_id = d.id
) t on true;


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
    else null   -- Excess: stays with owner/manager, no message to the outlet
  end;
  if msg is not null then
    insert into public.messages (outlet_id, day_id, from_role, body) values (s.outlet_id, p_day, 'manager', msg);
  end if;
  select * into s from public.day_summary where id = p_day;
  return row_to_json(s);
end $$;

-- Buttons for the other income (all outlets)
insert into public.quick_items (label, label_hi, kind, sub, default_mode, keywords, sort)
select x.label, x.hi, 'sale', 'other', 'cash', x.kw, x.sort
from (values ('Oil sale', 'तेल बिक्री', array['oil','tel','तेल'], 80),
             ('Gatta sale', 'गत्ता बिक्री', array['gatta','cardboard','carton','गत्ता'], 81)) as x(label, hi, kw, sort)
where not exists (select 1 from public.quick_items q where lower(q.label) = lower(x.label));
select 'ok' as done;
