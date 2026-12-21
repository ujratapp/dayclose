-- 21 Dec 2026: lets Restockk's owner-only "local supplier slips" use DayClose's bill reader
-- (edge function read-bill-relay, same Gemini key). The shared link key is in this private
-- table (no access for app users; only the service role inside the function reads it).
create table if not exists public.app_secrets (key text primary key, value text not null);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
-- insert into public.app_secrets (key, value) values ('restockk_relay_key', '<same value as Restockk app_secrets.dayclose_reader_key>');
