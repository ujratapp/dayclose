-- =====================================================================
-- DayClose update 15: keep bill photos under the free 1 GB storage
--  * payment screenshots are removed after 7 days (the entry stays)
--  * invoice photos: when they reach 600 MB the owner downloads a bundle
--    (outlet + fortnight folders → party folders → dated files); then the
--    photos are removed from storage, except the current month.
--    Bill details (party, number, date, items, totals) always stay.
-- Run once: Supabase → SQL Editor → New query → paste → Run.
-- =====================================================================
alter table public.bills add column if not exists downloaded_at     timestamptz;
alter table public.bills add column if not exists bundle_name       text;
alter table public.bills add column if not exists photos_deleted_at timestamptz;

-- 'fortnight' (keep this month) or 'week' (keep this week)
alter table public.settings add column if not exists bill_bundle_period text not null default 'fortnight';
alter table public.settings add column if not exists bill_bundle_limit_mb int not null default 600;

-- How much the "bills" storage uses (invoice photos and payment screenshots)
create or replace function public.bills_storage() returns json
language plpgsql security definer set search_path = public, storage stable as $$
declare r json;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  select json_build_object(
    'total_mb', round(coalesce(sum((o.metadata->>'size')::bigint), 0) / 1048576.0, 1),
    'proof_mb', round(coalesce(sum((o.metadata->>'size')::bigint) filter (where o.name like '%/proof-%'), 0) / 1048576.0, 1),
    'files', count(*))
  into r from storage.objects o where o.bucket_id = 'bills';
  return r;
end $$;

-- Payment screenshots older than p_days (by the day they belong to)
create or replace function public.old_proofs(p_days int default 7)
returns table (id uuid, proof_path text)
language plpgsql security definer set search_path = public stable as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  return query
    select e.id, e.proof_path from entries e
     where e.proof_path is not null
       and e.date < (now() at time zone 'Asia/Kolkata')::date - p_days
     limit 500;
end $$;

create or replace function public.clear_proofs(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update entries set proof_path = null where id = any(p_ids);
  get diagnostics n = row_count;
  return n;
end $$;

-- Bundle bookkeeping
create or replace function public.bills_mark_downloaded(p_ids uuid[], p_bundle text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update bills set downloaded_at = now(), bundle_name = p_bundle
   where id = any(p_ids) and downloaded_at is null;
end $$;

create or replace function public.bills_mark_photos_deleted(p_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update bills set photos_deleted_at = now() where id = any(p_ids) and photos_deleted_at is null;
end $$;

revoke all on function public.bills_storage(), public.old_proofs(int), public.clear_proofs(uuid[]),
  public.bills_mark_downloaded(uuid[], text), public.bills_mark_photos_deleted(uuid[]) from public, anon;
grant execute on function public.bills_storage(), public.old_proofs(int), public.clear_proofs(uuid[]),
  public.bills_mark_downloaded(uuid[], text), public.bills_mark_photos_deleted(uuid[]) to authenticated;

create index if not exists bills_party_idx on public.bills(outlet_id, party_name, bill_date);
