-- =====================================================================
-- DayClose · let people correct a scanned bill (items + total)
-- Run once in DayClose's Supabase after 03 and 04. Safe to run again.
-- =====================================================================

-- Bill lines can be corrected by the owner/manager or by whoever scanned the bill
drop policy if exists bitems_update on public.bill_items;
create policy bitems_update on public.bill_items for update to authenticated
  using (public.is_admin() or exists (select 1 from public.bills b where b.id = bill_id and b.created_by = auth.uid()))
  with check (public.is_admin() or exists (select 1 from public.bills b where b.id = bill_id and b.created_by = auth.uid()));

-- A corrected line updates the price list too
drop trigger if exists bill_item_to_price_upd on public.bill_items;
create trigger bill_item_to_price_upd after update of name, qty, unit, rate, amount on public.bill_items
  for each row execute function public.bill_item_to_price();
