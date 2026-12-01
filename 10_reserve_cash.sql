-- =====================================================================
-- DayClose update 10: "Reserve cash" payments (पीछे के कैश में से)
-- Cash expenses are now two kinds:
--   cash    = paid from TODAY's cash   -> counted in the Petpooja match
--   reserve = paid from OLD/reserve cash (e.g. boneless chicken, Anmol Traders)
--             -> NOT counted in the match, but reduces the closing cash
-- Petpooja should = Cash in hand + Online + Ownly + today's-cash payments (+ cancelled / complimentary as before)
-- =====================================================================
-- remove the old "mode" rules (whatever their names), then add the new ones
do $$ declare r record; begin
  for r in select c.conname, t.relname from pg_constraint c join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relnamespace = 'public'::regnamespace
             and t.relname in ('entries','quick_items','parties')
             and pg_get_constraintdef(c.oid) ~ '(default_mode|\(mode)' loop
    execute format('alter table public.%I drop constraint %I', r.relname, r.conname);
  end loop;
end $$;
alter table public.entries add constraint entries_mode_check check (mode in ('cash','reserve','wallet','online','none'));
alter table public.quick_items add constraint quick_items_default_mode_check check (default_mode in ('cash','reserve','wallet','online','none'));
alter table public.parties add constraint parties_default_mode_check check (default_mode in ('cash','reserve','wallet'));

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
  d.opening_cash + coalesce(t.cash_net, 0) - coalesce(t.reserve_exp, 0) as closing_cash,
  coalesce(t.reserve_exp, 0) as reserve_expenses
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
    sum(amount) filter (where kind = 'expense' and mode = 'reserve')      as reserve_exp,
    sum(amount) filter (where kind = 'expense' and mode in ('online','none')) as other_exp,
    count(*) as n,
    count(*) filter (where needs_review) as review
  from public.entries e where e.day_id = d.id
) t on true;

select 'ok' as done;
