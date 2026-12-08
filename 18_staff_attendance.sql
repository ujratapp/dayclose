-- =====================================================================
-- DayClose · 18 · Staff attendance for outlets without a working thumb machine
--
-- • outlet_staff      – the people working at an outlet (owner/manager add them
--                       in Settings → Attendance)
-- • staff_attendance  – one line per person per day: P present / A absent / O off
-- • At 11:00 AM the outlet's DayClose phones get an alert to mark attendance;
--   at 12:00 owner/manager get a summary.
-- Run once in Supabase → SQL Editor. Safe to run again.
-- =====================================================================

create table if not exists public.outlet_staff (
  id         uuid primary key default gen_random_uuid(),
  outlet_id  uuid not null references public.outlets(id),
  name       text not null,
  active     boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists outlet_staff_outlet_idx on public.outlet_staff(outlet_id, active, sort);

create table if not exists public.staff_attendance (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references public.outlet_staff(id) on delete cascade,
  outlet_id  uuid not null references public.outlets(id),
  date       date not null,
  status     text not null check (status in ('P', 'A', 'O')),
  marked_by  uuid default auth.uid(),
  marked_at  timestamptz not null default now(),
  unique (staff_id, date)
);
create index if not exists staff_attendance_day_idx on public.staff_attendance(date, outlet_id);

alter table public.outlet_staff     enable row level security;
alter table public.staff_attendance enable row level security;

drop policy if exists os_read on public.outlet_staff;
create policy os_read on public.outlet_staff for select to authenticated using (public.can_use_outlet(outlet_id));
drop policy if exists os_admin on public.outlet_staff;
create policy os_admin on public.outlet_staff for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists sa_read on public.staff_attendance;
create policy sa_read on public.staff_attendance for select to authenticated using (public.can_use_outlet(outlet_id));

-- Mark one person for one day (staff: today or yesterday only; owner/manager: any day)
create or replace function public.att_mark(p_staff uuid, p_date date, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare st public.outlet_staff; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into st from outlet_staff where id = p_staff;
  if st.id is null or not public.can_use_outlet(st.outlet_id) then raise exception 'Not allowed'; end if;
  if not public.is_admin() and p_date not between today - 1 and today then
    raise exception 'Only today''s attendance can be changed';
  end if;
  if p_status is null or p_status = '' then
    delete from staff_attendance where staff_id = p_staff and date = p_date;
    return;
  end if;
  if p_status not in ('P', 'A', 'O') then raise exception 'Wrong status'; end if;
  insert into staff_attendance (staff_id, outlet_id, date, status, marked_by, marked_at)
  values (p_staff, st.outlet_id, p_date, p_status, auth.uid(), now())
  on conflict (staff_id, date) do update
    set status = excluded.status, marked_by = excluded.marked_by, marked_at = now();
end $$;
revoke all on function public.att_mark(uuid, date, text) from public, anon;
grant execute on function public.att_mark(uuid, date, text) to authenticated;

-- Alerts to one outlet's DayClose phones
create or replace function public.push_outlet(p_outlet uuid, p_title text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; subs jsonb;
begin
  select * into c from push_config where id = 1;
  if c.function_url is null then return; end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    into subs from push_subs s join profiles p on p.user_id = s.user_id
   where p.role = 'staff' and p.outlet_id = p_outlet;
  if jsonb_array_length(subs) = 0 then return; end if;
  perform net.http_post(url := c.function_url,
    body := jsonb_build_object('title', p_title, 'body', p_body, 'subs', subs),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', c.secret));
exception when others then null;
end $$;
revoke all on function public.push_outlet(uuid, text, text) from public, anon, authenticated;

-- 11:00 AM: ask outlets that have not marked everyone yet
create or replace function public.att_remind() returns void
language plpgsql security definer set search_path = public as $$
declare o record; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  for o in
    select s.outlet_id, count(*) n, count(a.id) marked
      from outlet_staff s left join staff_attendance a on a.staff_id = s.id and a.date = today
     where s.active group by s.outlet_id
  loop
    if o.marked < o.n then
      perform public.push_outlet(o.outlet_id, 'Staff attendance · हाज़िरी',
        'Mark today''s staff present / absent in DayClose · आज की हाज़िरी लगाएँ');
    end if;
  end loop;
end $$;

-- 12:00: summary to owner / manager
create or replace function public.att_summary() returns void
language plpgsql security definer set search_path = public as $$
declare o record; today date := (now() at time zone 'Asia/Kolkata')::date; msg text := '';
begin
  for o in
    select ot.name,
           count(*) n,
           count(a.id) filter (where a.status = 'P') p,
           count(a.id) filter (where a.status = 'A') ab,
           count(a.id) marked,
           string_agg(s.name, ', ') filter (where a.status = 'A') absent_names
      from outlet_staff s join outlets ot on ot.id = s.outlet_id
      left join staff_attendance a on a.staff_id = s.id and a.date = today
     where s.active group by ot.name, ot.sort order by ot.sort
  loop
    msg := msg || o.name || ': ' ||
      case when o.marked = 0 then 'not marked'
           else o.p || ' present' || case when o.ab > 0 then ', ' || o.ab || ' absent (' || o.absent_names || ')' else '' end
                || case when o.marked < o.n then ', ' || (o.n - o.marked) || ' not marked' else '' end
      end || E'\n';
  end loop;
  if msg <> '' then perform public.push_admins('Staff attendance today', trim(msg)); end if;
end $$;
revoke all on function public.att_remind() from public, anon, authenticated;
revoke all on function public.att_summary() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname in ('dayclose-att-remind', 'dayclose-att-summary');
select cron.schedule('dayclose-att-remind',  '30 5 * * *', 'select public.att_remind()');   -- 11:00 IST
select cron.schedule('dayclose-att-summary', '30 6 * * *', 'select public.att_summary()');  -- 12:00 IST

-- The people working today (owner can change this list in Settings → Attendance)
insert into public.outlet_staff (outlet_id, name, sort)
select o.id, v.name, v.sort
  from (values ('CAMP', 'Raja Kumar', 1), ('CAMP', 'Sohail', 2),
               ('KONDHWA', 'Lokeshnath', 1), ('KONDHWA', 'Rukhsad', 2), ('KONDHWA', 'Subhash', 3),
               ('KONDHWA', 'Tulsi', 4), ('KONDHWA', 'Dilkhush Thakur', 5), ('KONDHWA', 'Subaish', 6)) v(code, name, sort)
  join public.outlets o on o.code = v.code
 where not exists (select 1 from public.outlet_staff s where s.outlet_id = o.id and lower(s.name) = lower(v.name));
