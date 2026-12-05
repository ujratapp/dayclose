-- =====================================================================
-- DayClose update 13: Petpooja totals filled in automatically
-- A helper on the owner's laptop reads Petpooja and calls these functions with a key.
-- Only days that staff have CLOSED (status = submitted) and that have no Petpooja total
-- are filled. The day is then matched (Short goes to staff as usual) and the owner and
-- manager get a strong alert to check it.
-- =====================================================================
alter table public.outlets add column if not exists petpooja_res_id bigint;
update public.outlets set petpooja_res_id = 350062 where code = 'CAMP' or name ilike 'camp';
update public.outlets set petpooja_res_id = 355147 where code = 'KONDHWA' or name ilike 'kondhwa';

insert into public.admin_settings (key, value) values ('petpooja_key', '__PETPOOJA_KEY__')
on conflict (key) do update set value = excluded.value;

-- alert only owner + manager phones
create or replace function public.push_admins(p_title text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; subs jsonb;
begin
  select * into c from push_config where id = 1;
  if c.function_url is null then return; end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    into subs from push_subs s join profiles p on p.user_id = s.user_id where p.role in ('owner', 'manager');
  if jsonb_array_length(subs) = 0 then return; end if;
  perform net.http_post(url := c.function_url,
    body := jsonb_build_object('title', p_title, 'body', p_body, 'subs', subs),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', c.secret));
exception when others then null;
end $$;
revoke all on function public.push_admins(text, text) from public, anon, authenticated;

create or replace function public.petpooja_key_ok(p_key text) returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from admin_settings where key = 'petpooja_key' and value = p_key and length(p_key) >= 20);
$$;
revoke all on function public.petpooja_key_ok(text) from public, anon, authenticated;

-- which closed days are waiting for a Petpooja total
create or replace function public.petpooja_pending(p_key text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not public.petpooja_key_ok(p_key) then raise exception 'Wrong key'; end if;
  return coalesce((select json_agg(json_build_object('res_id', o.petpooja_res_id, 'date', d.date, 'outlet', o.name) order by d.date)
    from days d join outlets o on o.id = d.outlet_id
   where o.petpooja_res_id is not null and d.status = 'submitted' and d.petpooja_sales is null), '[]'::json);
end $$;

-- fill one day and match it
create or replace function public.petpooja_apply(p_key text, p_res_id bigint, p_date date, p_amount numeric) returns text
language plpgsql security definer set search_path = public as $$
declare o record; d record; s record; diff numeric; res text;
begin
  if not public.petpooja_key_ok(p_key) then raise exception 'Wrong key'; end if;
  select * into o from outlets where petpooja_res_id = p_res_id;
  if not found then return 'no outlet'; end if;
  select * into d from days where outlet_id = o.id and date = p_date;
  if not found or d.status <> 'submitted' or d.petpooja_sales is not null then return 'skipped'; end if;
  perform public.refresh_opening(d.id);
  update days set petpooja_sales = p_amount where id = d.id;
  select * into s from day_summary where id = d.id;
  diff := s.live_difference;
  update days set difference = diff, status = case when diff = 0 then 'matched' else 'mismatch' end, matched_at = now()
   where id = d.id;
  if diff = 0 then
    insert into messages (outlet_id, day_id, from_role, body) values (o.id, d.id, 'manager', 'All matched ✓ · सब सही है');
  elsif diff > 0 then
    insert into messages (outlet_id, day_id, from_role, body)
    values (o.id, d.id, 'manager', '₹' || trim(to_char(diff, 'FM99,99,99,990.##')) || ' Short · कम है — please check cash or missing expense');
  end if;
  res := case when diff = 0 then 'All matched ✓'
              when diff > 0 then '₹' || trim(to_char(diff, 'FM99,99,99,990.##')) || ' Short'
              else '₹' || trim(to_char(-diff, 'FM99,99,99,990.##')) || ' Excess' end;
  perform public.push_admins('DayClose · ' || o.name || ' · ' || to_char(p_date, 'DD Mon'),
    'Petpooja auto-match: ' || res || ' (Petpooja ₹' || trim(to_char(p_amount, 'FM99,99,99,990.##')) || '). Tap to check.');
  return res;
end $$;

-- tell owner/manager when the laptop helper could not read Petpooja
create or replace function public.petpooja_problem(p_key text, p_msg text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.petpooja_key_ok(p_key) then raise exception 'Wrong key'; end if;
  perform public.push_admins('DayClose · Petpooja', 'Petpooja auto-match problem: ' || left(p_msg, 200));
end $$;

grant execute on function public.petpooja_pending(text), public.petpooja_apply(text, bigint, date, numeric),
  public.petpooja_problem(text, text) to anon, authenticated;
