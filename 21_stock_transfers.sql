-- 21: stock sent between outlets (no bill), pasted from WhatsApp by the admin + month-end stock reminder push

create table if not exists public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  from_outlet uuid not null references public.outlets(id),
  to_outlet uuid not null references public.outlets(id),
  lines jsonb not null default '[]'::jsonb,   -- [{item_key,name,unit,qty,rate,value,from_text}]
  total_value numeric not null default 0,
  unpriced int not null default 0,
  note text,
  source_text text,
  created_by uuid default auth.uid(),
  created_at timestamptz default now(),
  check (from_outlet <> to_outlet)
);
create index if not exists stock_transfers_date_idx on public.stock_transfers(date);
alter table public.stock_transfers enable row level security;
drop policy if exists st_admin on public.stock_transfers;
create policy st_admin on public.stock_transfers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- last day of the month, 9 PM: remind every outlet phone to send the closing stock count
create or replace function public.month_end_stock_remind() returns void
language plpgsql security definer set search_path = public as $$
declare o record; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if extract(day from today + 1) <> 1 then return; end if;
  for o in select id from outlets where active and kind = 'outlet' loop
    if not exists (select 1 from stock_counts c where c.outlet_id = o.id and c.count_date = today and c.status <> 'draft') then
      perform public.push_outlet(o.id, 'Closing stock · स्टॉक गिनती',
        'Aaj mahine ka aakhri din hai: closing stock gin kar DayClose me bhejein. · Month end: count the closing stock and send it in DayClose.');
    end if;
  end loop;
end $$;
revoke all on function public.month_end_stock_remind() from public, anon, authenticated;
select cron.unschedule('dayclose-month-end-stock') where exists (select 1 from cron.job where jobname = 'dayclose-month-end-stock');
select cron.schedule('dayclose-month-end-stock', '30 15 * * *', 'select public.month_end_stock_remind()');  -- 21:00 IST daily, acts only on the last day
