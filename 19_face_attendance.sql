-- =====================================================================
-- DayClose · 19 · Face punch (selfie) attendance for Camp and Kondhwa
-- Needs 18_staff_attendance.sql first.
--
-- • face_prints    – faceprints (128 numbers each, NOT photos). Staff logins
--                    can never read them; matching happens inside the database.
-- • staff_punches  – who punched IN / OUT and when (face / approved / manual)
-- • Registering faces: owner/manager, or the outlet's "registrar" staff
--   (Camp: Raja Kumar · Kondhwa: Lokeshnath, Rukhsad) after their own face
--   is recognised. The owner gets an alert for every registration.
-- • Camp and Kondhwa share ONE staff pool: a face registered at either outlet
--   is recognised at both, and each punch records WHERE it was made.
-- • Not recognised 3 times → the person picks their name and the punch waits
--   for owner/manager approval.
-- Run once in Supabase → SQL Editor. Safe to run again.
-- =====================================================================

alter table public.outlet_staff add column if not exists can_register boolean not null default false;
update public.outlet_staff s set can_register = true
  from public.outlets o
 where o.id = s.outlet_id and not s.can_register
   and ((o.code = 'CAMP' and s.name in ('Raja Kumar'))
     or (o.code = 'KONDHWA' and s.name in ('Lokeshnath', 'Rukhsad')));

drop policy if exists os_read on public.outlet_staff;
create policy os_read on public.outlet_staff for select to authenticated
  using (public.my_role() in ('staff', 'manager', 'owner'));

create table if not exists public.face_prints (
  id            uuid primary key default gen_random_uuid(),
  staff_id      uuid not null references public.outlet_staff(id) on delete cascade,
  outlet_id     uuid not null references public.outlets(id),
  descriptor    float8[] not null,
  registered_by text,
  created_at    timestamptz not null default now()
);
create index if not exists face_prints_outlet_idx on public.face_prints(outlet_id);
alter table public.face_prints enable row level security;
drop policy if exists fp_admin on public.face_prints;
create policy fp_admin on public.face_prints for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.staff_punches (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid not null references public.outlet_staff(id) on delete cascade,
  outlet_id   uuid not null references public.outlets(id),
  date        date not null,
  kind        text not null check (kind in ('in', 'out')),
  at          timestamptz not null default now(),
  method      text not null default 'face' check (method in ('face', 'approved', 'manual')),
  distance    real,
  status      text not null default 'ok' check (status in ('ok', 'pending', 'rejected')),
  created_by  uuid default auth.uid(),
  decided_by  uuid,
  decided_at  timestamptz
);
create index if not exists staff_punches_day_idx on public.staff_punches(date, outlet_id);
alter table public.staff_punches enable row level security;
drop policy if exists sp_read on public.staff_punches;
create policy sp_read on public.staff_punches for select to authenticated
  using (public.my_role() in ('staff', 'manager', 'owner'));

-- distance between two faceprints (smaller = more alike; same person usually < 0.45)
create or replace function public.face_dist(a float8[], b float8[]) returns float8
language sql immutable as $$
  select sqrt(sum((x - y) * (x - y))) from unnest(a, b) as t(x, y);
$$;

create or replace function public.face_vec(p jsonb) returns float8[]
language plpgsql immutable as $$
declare v float8[];
begin
  select array_agg(value::float8 order by ord) into v from jsonb_array_elements_text(p) with ordinality as t(value, ord);
  if v is null or array_length(v, 1) <> 128 then raise exception 'Face not read correctly, try again'; end if;
  return v;
end $$;

-- best match among ALL working staff (Camp + Kondhwa share one pool)
create or replace function public.face_match(p_outlet uuid, v float8[], p_only_registrars boolean default false)
returns table (staff_id uuid, name text, dist float8, second float8)
language sql stable security definer set search_path = public as $$
  with d as (
    select s.id, s.name, min(public.face_dist(f.descriptor, v)) dist
      from face_prints f join outlet_staff s on s.id = f.staff_id
     where s.active and (not p_only_registrars or s.can_register)
     group by s.id, s.name
  ), r as (select *, row_number() over (order by dist) rn from d)
  select a.id, a.name, a.dist, (select b.dist from r b where b.rn = 2)
    from r a where a.rn = 1;
$$;
revoke all on function public.face_match(uuid, float8[], boolean) from public, anon, authenticated;

-- which people already have a registered face (no faceprints are returned)
create or replace function public.att_face_list(p_outlet uuid)
returns table (staff_id uuid, prints int, registered_at timestamptz)
language sql stable security definer set search_path = public as $$
  select f.staff_id, count(*)::int, max(f.created_at) from face_prints f
   where public.my_role() in ('staff', 'manager', 'owner') group by f.staff_id;
$$;
grant execute on function public.att_face_list(uuid) to authenticated;

-- register / re-register a face
create or replace function public.att_face_enroll(p_staff uuid, p_descs jsonb, p_registrar jsonb default null)
returns json language plpgsql security definer set search_path = public as $$
declare st outlet_staff; reg record; dup record; v float8[]; by_name text; e jsonb; n int := 0;
begin
  select * into st from outlet_staff where id = p_staff;
  if st.id is null or coalesce(public.my_role(), '') not in ('staff', 'manager', 'owner') then raise exception 'Not allowed'; end if;
  if public.is_admin() then
    select coalesce(nullif(name, ''), login_id, 'owner') into by_name from profiles where user_id = auth.uid();
  else
    if p_registrar is null then raise exception 'The registrar''s face must be checked first'; end if;
    select * into reg from public.face_match(st.outlet_id, public.face_vec(p_registrar), true);
    if reg.staff_id is null or reg.dist > 0.5 then raise exception 'Registrar face not recognised'; end if;
    if reg.staff_id = p_staff then raise exception 'You cannot register your own face — ask the owner or manager'; end if;
    by_name := reg.name;
  end if;
  if jsonb_typeof(p_descs) <> 'array' or jsonb_array_length(p_descs) < 3 then raise exception 'Face not read well enough, try again'; end if;
  -- the new face must not already belong to someone else
  select * into dup from public.face_match(st.outlet_id, public.face_vec(p_descs -> 0)) m where m.staff_id <> p_staff;
  if dup.staff_id is not null and dup.dist < 0.42 then
    raise exception 'This face looks like %, who is already registered', dup.name;
  end if;
  delete from face_prints where staff_id = p_staff;
  for e in select value from jsonb_array_elements(p_descs) loop
    insert into face_prints (staff_id, outlet_id, descriptor, registered_by) values (p_staff, st.outlet_id, public.face_vec(e), by_name);
    n := n + 1;
  end loop;
  perform public.push_admins('Face registered',
                             st.name || ' — registered by ' || coalesce(by_name, '?'));
  return json_build_object('ok', true, 'name', st.name, 'prints', n);
end $$;
grant execute on function public.att_face_enroll(uuid, jsonb, jsonb) to authenticated;

create or replace function public.att_face_forget(p_staff uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  delete from face_prints where staff_id = p_staff;
end $$;
grant execute on function public.att_face_forget(uuid) to authenticated;

-- next punch kind for a person today at this outlet (in → out → in ...)
drop function if exists public.att_next_kind(uuid, date);
create or replace function public.att_next_kind(p_staff uuid, p_date date, p_outlet uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when (select kind from staff_punches where staff_id = p_staff and date = p_date and outlet_id = p_outlet
                       and status <> 'rejected' order by at desc limit 1) = 'in' then 'out' else 'in' end;
$$;

-- face punch: the database finds who it is
create or replace function public.att_face_punch(p_outlet uuid, p_desc jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare m record; today date := (now() at time zone 'Asia/Kolkata')::date; k text; last_p staff_punches; t timestamptz := now();
begin
  if not public.can_use_outlet(p_outlet) then raise exception 'Not allowed'; end if;
  select * into m from public.face_match(p_outlet, public.face_vec(p_desc));
  if m.staff_id is null or m.dist > 0.5 or (m.second is not null and m.second - m.dist < 0.05) then
    return json_build_object('status', 'unknown', 'dist', round(coalesce(m.dist, 9)::numeric, 3));
  end if;
  select * into last_p from staff_punches where staff_id = m.staff_id and date = today and status <> 'rejected' order by at desc limit 1;
  if last_p.id is not null and last_p.at > t - interval '3 minutes' then
    return json_build_object('status', 'repeat', 'name', m.name, 'kind', last_p.kind, 'at', last_p.at);
  end if;
  k := public.att_next_kind(m.staff_id, today, p_outlet);
  insert into staff_punches (staff_id, outlet_id, date, kind, at, method, distance, status)
  values (m.staff_id, p_outlet, today, k, t, 'face', m.dist, 'ok');
  return json_build_object('status', 'ok', 'name', m.name, 'kind', k, 'at', t);
end $$;
grant execute on function public.att_face_punch(uuid, jsonb) to authenticated;

-- not recognised: person picks their name; owner / manager approves later
drop function if exists public.att_punch_request(uuid);
create or replace function public.att_punch_request(p_staff uuid, p_outlet uuid) returns json
language plpgsql security definer set search_path = public as $$
declare st outlet_staff; today date := (now() at time zone 'Asia/Kolkata')::date; k text;
begin
  select * into st from outlet_staff where id = p_staff;
  if st.id is null or not public.can_use_outlet(p_outlet) then raise exception 'Not allowed'; end if;
  if exists (select 1 from staff_punches where staff_id = p_staff and status = 'pending' and at > now() - interval '3 minutes') then
    return json_build_object('status', 'repeat', 'name', st.name);
  end if;
  k := public.att_next_kind(p_staff, today, p_outlet);
  insert into staff_punches (staff_id, outlet_id, date, kind, method, status)
  values (p_staff, p_outlet, today, k, 'approved', 'pending');
  perform public.push_admins('Punch needs your OK · ' || (select name from outlets where id = p_outlet),
    st.name || ' ' || upper(k) || ' at ' || to_char(now() at time zone 'Asia/Kolkata', 'HH12:MI AM') || ' — face not recognised');
  return json_build_object('status', 'pending', 'name', st.name, 'kind', k);
end $$;
grant execute on function public.att_punch_request(uuid, uuid) to authenticated;

create or replace function public.att_punch_decide(p_id uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update staff_punches set status = case when p_ok then 'ok' else 'rejected' end, decided_by = auth.uid(), decided_at = now()
   where id = p_id and status = 'pending';
end $$;
grant execute on function public.att_punch_decide(uuid, boolean) to authenticated;

-- owner / manager adds or removes a punch by hand (e.g. phone was broken)
drop function if exists public.att_punch_manual(uuid, date, text, text);
create or replace function public.att_punch_manual(p_staff uuid, p_outlet uuid, p_date date, p_kind text, p_time text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if p_kind not in ('in', 'out') then raise exception 'Wrong kind'; end if;
  insert into staff_punches (staff_id, outlet_id, date, kind, at, method, status, decided_by, decided_at)
  values (p_staff, p_outlet, p_date, p_kind, ((p_date::text || ' ' || p_time)::timestamp at time zone 'Asia/Kolkata'), 'manual', 'ok', auth.uid(), now());
end $$;
grant execute on function public.att_punch_manual(uuid, uuid, date, text, text) to authenticated;
create or replace function public.att_punch_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  delete from staff_punches where id = p_id;
end $$;
grant execute on function public.att_punch_delete(uuid) to authenticated;

-- 11:00 reminder and 12:00 summary (one pool: "in" anywhere counts)
create or replace function public.att_remind() returns void
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date; names text; o record;
begin
  select string_agg(s.name, ', ' order by s.name) into names
    from outlet_staff s
   where s.active
     and not exists (select 1 from staff_punches p where p.staff_id = s.id and p.date = today and p.kind = 'in' and p.status <> 'rejected')
     and not exists (select 1 from staff_attendance a where a.staff_id = s.id and a.date = today and a.status in ('P', 'O'));
  if names is null then return; end if;
  for o in select distinct outlet_id from outlet_staff where active loop
    perform public.push_outlet(o.outlet_id, 'Punch in · हाज़िरी', 'Not punched in yet: ' || names || ' · सेल्फी से पंच करें');
  end loop;
end $$;

create or replace function public.att_summary() returns void
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date; msg text := ''; o record; absent text;
begin
  for o in
    select ot.name, string_agg(s.name, ', ' order by s.name) who
      from (select distinct on (p.staff_id) p.staff_id, p.outlet_id from staff_punches p
             where p.date = today and p.kind = 'in' and p.status = 'ok' order by p.staff_id, p.at desc) x
      join outlet_staff s on s.id = x.staff_id join outlets ot on ot.id = x.outlet_id
     group by ot.name, ot.sort order by ot.sort
  loop
    msg := msg || o.name || ': ' || o.who || E'\n';
  end loop;
  select string_agg(s.name, ', ' order by s.name) into absent from outlet_staff s
   where s.active
     and not exists (select 1 from staff_punches p where p.staff_id = s.id and p.date = today and p.kind = 'in' and p.status = 'ok')
     and not exists (select 1 from staff_attendance a where a.staff_id = s.id and a.date = today and a.status in ('P', 'O'));
  if absent is not null then msg := msg || 'Absent: ' || absent; end if;
  if msg <> '' then perform public.push_admins('Staff at 12 noon', trim(msg)); end if;
end $$;
revoke all on function public.att_remind() from public, anon, authenticated;
revoke all on function public.att_summary() from public, anon, authenticated;

-- Present / Absent / Off by hand is now only for owner / manager (backup when a phone camera fails)
create or replace function public.att_mark(p_staff uuid, p_date date, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare st public.outlet_staff;
begin
  if not public.is_admin() then raise exception 'Only the owner or manager can mark by hand'; end if;
  select * into st from outlet_staff where id = p_staff;
  if st.id is null then raise exception 'Not found'; end if;
  if p_status is null or p_status = '' then
    delete from staff_attendance where staff_id = p_staff and date = p_date;
    return;
  end if;
  if p_status not in ('P', 'A', 'O') then raise exception 'Wrong status'; end if;
  insert into staff_attendance (staff_id, outlet_id, date, status, marked_by, marked_at)
  values (p_staff, st.outlet_id, p_date, p_status, auth.uid(), now())
  on conflict (staff_id, date) do update set status = excluded.status, marked_by = excluded.marked_by, marked_at = now();
end $$;
