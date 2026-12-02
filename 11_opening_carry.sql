-- DayClose update 11: changing a day's opening cash also updates the following days
create or replace function public.set_opening(p_day uuid, p_amount numeric) returns public.days
language plpgsql security definer set search_path = public as $$
declare d public.days; r record;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update public.days set opening_cash = p_amount, opening_manual = true where id = p_day returning * into d;
  -- carry the new closing cash forward to the following days (oldest first)
  for r in select id from public.days where outlet_id = d.outlet_id and date > d.date order by date loop
    perform public.refresh_opening(r.id);
  end loop;
  return d;
end $$;
