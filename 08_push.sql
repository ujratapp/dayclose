-- =====================================================================
-- DayClose · alerts that arrive even when the app is closed (web push)
-- When a message is added (Day closed / ₹300 Short / Matched / Stock count),
-- the database calls the "notify" function, which sends the alert to the
-- right phones: staff → owner/manager, manager → that outlet's staff.
-- Run once. Replace __PUSH_SECRET__ with the secret saved in Edge Functions → Secrets
-- (never commit the real secret to GitHub).
-- =====================================================================

create extension if not exists pg_net with schema extensions;

create table if not exists public.push_subs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists push_subs_own on public.push_subs;
create policy push_subs_own on public.push_subs for select to authenticated using (user_id = auth.uid());

-- Save this phone for the logged-in person (a phone belongs to one login at a time)
create or replace function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(public.my_role(), 'pending') = 'pending' then raise exception 'Not allowed'; end if;
  delete from push_subs where endpoint = p_endpoint;
  insert into push_subs (user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth);
end $$;
create or replace function public.drop_push_sub(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;
grant execute on function public.save_push_sub(text, text, text), public.drop_push_sub(text) to authenticated;

-- Where to send (only the database itself can read this)
create table if not exists public.push_config (id int primary key default 1 check (id = 1), function_url text, secret text);
alter table public.push_config enable row level security;

create or replace function public.messages_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare c record; subs jsonb; oname text; to_admins boolean;
begin
  select * into c from push_config where id = 1;
  if c.function_url is null then return new; end if;
  to_admins := coalesce(new.from_role, 'staff') not in ('owner', 'manager');
  select name into oname from outlets where id = new.outlet_id;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    into subs
    from push_subs s join profiles p on p.user_id = s.user_id
   where s.user_id is distinct from new.from_user
     and ((to_admins and p.role in ('owner', 'manager'))
       or (not to_admins and p.role = 'staff' and p.outlet_id = new.outlet_id));
  if jsonb_array_length(subs) = 0 then return new; end if;
  perform net.http_post(
    url := c.function_url,
    body := jsonb_build_object('title', 'DayClose · ' || coalesce(oname, ''), 'body', new.body, 'subs', subs),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', c.secret));
  return new;
exception when others then
  return new;   -- an alert problem must never stop the day close
end $$;

drop trigger if exists messages_push_trg on public.messages;
create trigger messages_push_trg after insert on public.messages for each row execute function public.messages_push();

insert into public.push_config (id, function_url, secret)
values (1, 'https://yrqvvtnrxecrogtadbqw.supabase.co/functions/v1/notify', '__PUSH_SECRET__')
on conflict (id) do update set function_url = excluded.function_url, secret = excluded.secret;
