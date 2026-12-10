-- 22: System health card + monthly P&L (profit & loss) wizard support

-- each automatic link records when it last worked
create table if not exists public.link_pings (
  name text primary key,
  last_ok timestamptz,
  last_error timestamptz,
  error_text text,
  detail jsonb
);
alter table public.link_pings enable row level security;
drop policy if exists lp_admin on public.link_pings;
create policy lp_admin on public.link_pings for select to authenticated using (public.is_admin());

create or replace function public.link_ping(p_name text, p_ok boolean, p_msg text default null, p_detail jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into link_pings(name, last_ok, last_error, error_text, detail)
  values (p_name, case when p_ok then now() end, case when not p_ok then now() end, case when not p_ok then left(p_msg, 300) end, p_detail)
  on conflict (name) do update set
    last_ok = case when p_ok then now() else link_pings.last_ok end,
    last_error = case when p_ok then link_pings.last_error else now() end,
    error_text = case when p_ok then link_pings.error_text else left(p_msg, 300) end,
    detail = coalesce(p_detail, link_pings.detail);
$$;
revoke all on function public.link_ping(text, boolean, text, jsonb) from public, anon, authenticated;

-- Petpooja helper (owner's laptop): asking for pending days = it is alive; problems are recorded
create or replace function public.petpooja_pending(p_key text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not public.petpooja_key_ok(p_key) then raise exception 'Wrong key'; end if;
  perform public.link_ping('petpooja', true);
  return coalesce((select json_agg(json_build_object('res_id', o.petpooja_res_id, 'date', d.date, 'outlet', o.name) order by d.date)
    from days d join outlets o on o.id = d.outlet_id
   where o.petpooja_res_id is not null and d.status = 'submitted' and d.petpooja_sales is null), '[]'::json);
end $$;
create or replace function public.petpooja_problem(p_key text, p_msg text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.petpooja_key_ok(p_key) then raise exception 'Wrong key'; end if;
  perform public.link_ping('petpooja', false, p_msg);
  perform public.push_admins('DayClose · Petpooja', 'Petpooja auto-match problem: ' || left(p_msg, 200));
end $$;

-- UJRAT reads face punches = face link alive
create or replace function public.ujrat_export(p_key text, p_from date)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare ok boolean;
begin
  select exists(select 1 from private.link_keys
                 where name = 'ujrat' and key_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex')) into ok;
  if not ok then raise exception 'Not allowed'; end if;
  perform public.link_ping('face_to_ujrat', true);
  return jsonb_build_object(
    'from', p_from,
    'to', (now() at time zone 'Asia/Kolkata')::date,
    'punches', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'name', s.name, 'outlet', o.name, 'date', p.date,
               'kind', p.kind, 'at', p.at, 'method', p.method, 'status', p.status)
             order by p.at)
        from staff_punches p join outlet_staff s on s.id = p.staff_id left join outlets o on o.id = p.outlet_id
       where p.date >= p_from), '[]'::jsonb),
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object('name', s.name, 'outlet', o.name, 'active', s.active))
        from outlet_staff s left join outlets o on o.id = s.outlet_id), '[]'::jsonb)
  );
end $$;

-- UJRAT sends here (hourly): staff days worked per outlet + monthly salary, and its thumb-machine status
create table if not exists public.ujrat_salaries (
  month date not null,              -- 1st of the month
  staff_name text not null,
  outlet text not null,             -- outlet name as in UJRAT (CAMP, KONDHWA, QSR, 1 No. Wrapstick, Store & Workshop)
  days numeric not null default 0,  -- days present at this outlet in the month
  month_days numeric not null default 0, -- days present anywhere in the month
  monthly_salary numeric not null default 0,
  paid numeric,                     -- salary actually paid for the month, when UJRAT has it
  updated_at timestamptz default now(),
  primary key (month, staff_name, outlet)
);
alter table public.ujrat_salaries enable row level security;
drop policy if exists us_admin on public.ujrat_salaries;
create policy us_admin on public.ujrat_salaries for select to authenticated using (public.is_admin());

create or replace function public.ujrat_feed(p_key text, p_data jsonb)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare ok boolean; m date;
begin
  select exists(select 1 from private.link_keys
                 where name = 'ujrat' and key_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex')) into ok;
  if not ok then raise exception 'Not allowed'; end if;
  for m in select distinct (x->>'month')::date from jsonb_array_elements(coalesce(p_data->'salaries', '[]')) x loop
    delete from ujrat_salaries where month = m;
  end loop;
  insert into ujrat_salaries(month, staff_name, outlet, days, month_days, monthly_salary, paid)
  select (x->>'month')::date, x->>'staff', x->>'outlet', coalesce((x->>'days')::numeric, 0), coalesce((x->>'month_days')::numeric, 0),
         coalesce((x->>'monthly_salary')::numeric, 0), (x->>'paid')::numeric
    from jsonb_array_elements(coalesce(p_data->'salaries', '[]')) x
  on conflict (month, staff_name, outlet) do update set days = excluded.days, month_days = excluded.month_days,
    monthly_salary = excluded.monthly_salary, paid = excluded.paid, updated_at = now();
  perform public.link_ping('ujrat_feed', true, null, p_data->'health');
  if (p_data->'health'->>'etime_last_ok') is not null then
    perform public.link_ping('thumb_machine', true, null, p_data->'health');
  end if;
end $$;
revoke all on function public.ujrat_feed(text, jsonb) from public;
grant execute on function public.ujrat_feed(text, jsonb) to anon, authenticated;

-- P&L wizard: amounts the owner types (paid by owner, rent, GST payable, Camp share of Kondhwa purchases...)
create table if not exists public.pl_inputs (
  month date not null,
  outlet_id uuid not null references public.outlets(id),
  key text not null,          -- e.g. 'owner:Staff ration', 'gst_payable', 'shift_from:<outlet id>'
  label text,
  amount numeric not null default 0,
  updated_at timestamptz default now(),
  primary key (month, outlet_id, key)
);
alter table public.pl_inputs enable row level security;
drop policy if exists pli_admin on public.pl_inputs;
create policy pli_admin on public.pl_inputs for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- saved P&L reports (one per month, per outlet, as generated)
create table if not exists public.pl_reports (
  month date not null,
  outlet_id uuid not null references public.outlets(id),
  data jsonb not null,
  generated_at timestamptz default now(),
  primary key (month, outlet_id)
);
alter table public.pl_reports enable row level security;
drop policy if exists plr_admin on public.pl_reports;
create policy plr_admin on public.pl_reports for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- health of DayClose's own links, for the card on the admin home
create or replace function public.system_health() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'pings', coalesce((select jsonb_object_agg(name, jsonb_build_object('last_ok', last_ok, 'last_error', last_error, 'error', error_text, 'detail', detail)) from link_pings), '{}'::jsonb),
    'cashbook_last', (select max(received_at) from cashbook_events),
    'petpooja_waiting', (select count(*) from days d join outlets o on o.id = d.outlet_id
                          where o.petpooja_res_id is not null and d.status = 'submitted' and d.petpooja_sales is null and d.date < (now() at time zone 'Asia/Kolkata')::date - 1),
    'now', now()
  );
end $$;
grant execute on function public.system_health() to authenticated;
