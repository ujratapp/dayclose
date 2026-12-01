-- =====================================================================
-- DayClose · bill photos (scanned by AI)  — run once after 01 and 02
-- =====================================================================

create table if not exists public.bills (
  id          uuid primary key default gen_random_uuid(),
  entry_id    uuid references public.entries(id) on delete cascade,
  outlet_id   uuid not null references public.outlets(id),
  date        date not null,                 -- the DayClose day it was entered
  party_name  text,
  party_id    uuid references public.parties(id),
  bill_no     text,
  bill_date   date,                          -- date printed on the bill
  subtotal    numeric(12,2),
  tax         numeric(12,2),
  discount    numeric(12,2),
  total       numeric(12,2),
  items_total numeric(12,2),                 -- sum of item lines
  adds_up     boolean,                       -- item lines match the bill total
  confidence  text,
  image_path  text,                          -- file in the private "bills" storage bucket
  raw         jsonb,                         -- full AI reading, for checking later
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists bills_entry_idx on public.bills(entry_id);
create index if not exists bills_outlet_date_idx on public.bills(outlet_id, date);

create table if not exists public.bill_items (
  id         uuid primary key default gen_random_uuid(),
  bill_id    uuid not null references public.bills(id) on delete cascade,
  outlet_id  uuid not null references public.outlets(id),
  date       date not null,
  party_name text,
  name       text not null,
  qty        numeric(12,3),
  unit       text,
  rate       numeric(12,2),
  amount     numeric(12,2),
  sort       int not null default 0
);
create index if not exists bill_items_name_idx on public.bill_items(lower(name));
create index if not exists bill_items_outlet_date_idx on public.bill_items(outlet_id, date);

alter table public.bills      enable row level security;
alter table public.bill_items enable row level security;

drop policy if exists bills_read on public.bills;
create policy bills_read on public.bills for select to authenticated using (public.can_use_outlet(outlet_id));
drop policy if exists bills_insert on public.bills;
create policy bills_insert on public.bills for insert to authenticated with check (public.can_use_outlet(outlet_id));
drop policy if exists bills_change on public.bills;
create policy bills_change on public.bills for update to authenticated
  using (public.is_admin() or created_by = auth.uid()) with check (public.is_admin() or created_by = auth.uid());
drop policy if exists bills_delete on public.bills;
create policy bills_delete on public.bills for delete to authenticated using (public.is_admin() or created_by = auth.uid());

drop policy if exists bitems_read on public.bill_items;
create policy bitems_read on public.bill_items for select to authenticated using (public.can_use_outlet(outlet_id));
drop policy if exists bitems_insert on public.bill_items;
create policy bitems_insert on public.bill_items for insert to authenticated with check (public.can_use_outlet(outlet_id));
drop policy if exists bitems_delete on public.bill_items;
create policy bitems_delete on public.bill_items for delete to authenticated using (public.is_admin()
  or exists (select 1 from public.bills b where b.id = bill_id and b.created_by = auth.uid()));

-- Private storage for the photos. Files are saved as <outlet id>/<date>/<file>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bills', 'bills', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "bills photos read" on storage.objects;
create policy "bills photos read" on storage.objects for select to authenticated
  using (bucket_id = 'bills' and (public.is_admin() or (storage.foldername(name))[1] = public.my_outlet()::text));
drop policy if exists "bills photos upload" on storage.objects;
create policy "bills photos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'bills' and (public.is_admin() or (storage.foldername(name))[1] = public.my_outlet()::text));
drop policy if exists "bills photos delete" on storage.objects;
create policy "bills photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'bills' and public.is_admin());
