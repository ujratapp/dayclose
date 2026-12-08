-- =====================================================================
-- DayClose · 20 · Let the outlet logins register faces without the ⭐ check
-- (owner can't visit the outlets). Owner switches it off in
-- Settings → Attendance when everyone is registered.
-- =====================================================================
alter table public.settings add column if not exists face_open boolean not null default false;
update public.settings set face_open = true where id = 1;

create or replace function public.att_face_enroll(p_staff uuid, p_descs jsonb, p_registrar jsonb default null)
returns json language plpgsql security definer set search_path = public as $$
declare st outlet_staff; reg record; dup record; by_name text; e jsonb; n int := 0;
begin
  select * into st from outlet_staff where id = p_staff;
  if st.id is null or coalesce(public.my_role(), '') not in ('staff', 'manager', 'owner') then raise exception 'Not allowed'; end if;
  if public.is_admin() then
    select coalesce(nullif(name, ''), login_id, 'owner') into by_name from profiles where user_id = auth.uid();
  elsif coalesce((select face_open from settings where id = 1), false) then
    select 'login ' || coalesce(nullif(login_id, ''), name, '?') into by_name from profiles where user_id = auth.uid();
  else
    if p_registrar is null then raise exception 'The registrar''s face must be checked first'; end if;
    select * into reg from public.face_match(st.outlet_id, public.face_vec(p_registrar), true);
    if reg.staff_id is null or reg.dist > 0.5 then raise exception 'Registrar face not recognised'; end if;
    if reg.staff_id = p_staff then raise exception 'You cannot register your own face — ask the owner or manager'; end if;
    by_name := reg.name;
  end if;
  if jsonb_typeof(p_descs) <> 'array' or jsonb_array_length(p_descs) < 3 then raise exception 'Face not read well enough, try again'; end if;
  select * into dup from public.face_match(st.outlet_id, public.face_vec(p_descs -> 0)) m where m.staff_id <> p_staff;
  if dup.staff_id is not null and dup.dist < 0.42 then
    raise exception 'This face looks like %, who is already registered', dup.name;
  end if;
  delete from face_prints where staff_id = p_staff;
  for e in select value from jsonb_array_elements(p_descs) loop
    insert into face_prints (staff_id, outlet_id, descriptor, registered_by) values (p_staff, st.outlet_id, public.face_vec(e), by_name);
    n := n + 1;
  end loop;
  perform public.push_admins('Face registered', st.name || ' — registered by ' || coalesce(by_name, '?'));
  return json_build_object('ok', true, 'name', st.name, 'prints', n);
end $$;
grant execute on function public.att_face_enroll(uuid, jsonb, jsonb) to authenticated;
