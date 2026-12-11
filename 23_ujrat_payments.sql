-- 23. Staff payments made in UJRAT from a wallet → DayClose
--   * "Staff wallet": a normal wallet expense in that staff's outlet day (Camp / Kondhwa), category
--     "Staff Salary & Advance" (the P&L does not count it again: UJRAT already counts salaries).
--   * "Admin wallet": a private payment (admin_settings 'private_pay:YYYY-MM'), only the owner sees it.
-- UJRAT sends the whole list of last + this month's wallet payments; this function adds, changes and removes.

insert into public.categories (name, name_hi, grp, kind, keywords, sort)
select 'Staff Salary & Advance', 'स्टाफ सैलरी / एडवांस', 'Staff', 'expense', array['salary','selery','advance','सैलरी'], 90
where not exists (select 1 from public.categories where name = 'Staff Salary & Advance');

create table if not exists public.ujrat_payment_links (
  ujrat_id   uuid primary key,
  pay_date   date,
  paid_from  text,
  entry_id   uuid,               -- staff wallet → entries.id
  priv_month date,               -- admin wallet → private_pay month
  status     text,               -- done | held
  info       text,
  updated_at timestamptz default now()
);
alter table public.ujrat_payment_links enable row level security;
drop policy if exists upl_admin on public.ujrat_payment_links;
create policy upl_admin on public.ujrat_payment_links for select to authenticated using (public.is_admin());

create or replace function public.ujrat_payments(p_key text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  ok boolean; since date := coalesce((p_data->>'since')::date, current_date - 62);
  x jsonb; v_id uuid; v_date date; v_amt numeric; v_from text; v_oid uuid; v_day uuid; v_entry uuid; v_label text;
  v_cat uuid; lk record; ids uuid[] := '{}'; n_add int := 0; n_held int := 0; n_del int := 0;
  m date; lst jsonb; pkey text;
begin
  select exists(select 1 from private.link_keys
                 where name = 'ujrat' and key_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex')) into ok;
  if not ok then raise exception 'Not allowed'; end if;
  perform set_config('dayclose.cashbook', '1', true);   -- may add to a matched day (wallet doesn't change cash)
  select id into v_cat from categories where name = 'Staff Salary & Advance';

  for x in select * from jsonb_array_elements(coalesce(p_data->'payments', '[]')) loop
    v_id := (x->>'id')::uuid; v_date := (x->>'date')::date; v_amt := (x->>'amount')::numeric; v_from := x->>'from';
    ids := ids || v_id;
    v_label := coalesce(nullif(x->>'purpose', ''), 'Salary') || ' · ' || coalesce(x->>'staff', '') || ' (UJRAT)';
    select * into lk from ujrat_payment_links where ujrat_id = v_id;

    -- remove the old copy if where/what changed
    if lk.ujrat_id is not null and (lk.paid_from is distinct from v_from or lk.pay_date is distinct from v_date) then
      if lk.entry_id is not null then
        begin delete from entries where id = lk.entry_id; exception when others then null; end;
      end if;
      if lk.priv_month is not null then
        pkey := 'private_pay:' || to_char(lk.priv_month, 'YYYY-MM');
        select coalesce((select value::jsonb from admin_settings where key = pkey), '[]'::jsonb) into lst;
        update admin_settings set value = (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(lst) e where e->>'id' <> 'ujrat-' || v_id)::text where key = pkey;
      end if;
      delete from ujrat_payment_links where ujrat_id = v_id;
      lk := null;
    end if;

    if v_from = 'staff_wallet' then
      select id into v_oid from outlets where kind = 'outlet' and lower(name) = lower(coalesce(x->>'outlet', ''));
      if v_oid is null then
        insert into ujrat_payment_links (ujrat_id, pay_date, paid_from, status, info) values (v_id, v_date, v_from, 'held', 'No DayClose outlet called "' || coalesce(x->>'outlet','') || '"')
        on conflict (ujrat_id) do update set status = 'held', info = excluded.info, updated_at = now();
        n_held := n_held + 1; continue;
      end if;
      insert into days (outlet_id, date) values (v_oid, v_date) on conflict (outlet_id, date) do nothing;
      select id into v_day from days where outlet_id = v_oid and date = v_date;
      if (select status from days where id = v_day) = 'locked' then
        insert into ujrat_payment_links (ujrat_id, pay_date, paid_from, status, info) values (v_id, v_date, v_from, 'held', 'Day is locked — unlock it, it will be added within the hour')
        on conflict (ujrat_id) do update set status = 'held', info = excluded.info, updated_at = now();
        n_held := n_held + 1; continue;
      end if;
      if lk.entry_id is not null and exists (select 1 from entries where id = lk.entry_id) then
        update entries set amount = v_amt, label = left(v_label, 120), note = nullif(x->>'note', '') where id = lk.entry_id;
        v_entry := lk.entry_id;
      else
        -- staff may already have typed it (same outlet, day, amount, wallet): link instead of adding again
        select id into v_entry from entries
         where outlet_id = v_oid and date = v_date and kind = 'expense' and mode = 'wallet' and amount = v_amt
           and (category_id = v_cat or label ~* 'sal|sel|advance')
           and id not in (select entry_id from ujrat_payment_links where entry_id is not null)
         order by created_at limit 1;
        if v_entry is not null then
          update entries set category_id = v_cat where id = v_entry;
        else
          insert into entries (day_id, outlet_id, date, kind, mode, category_id, label, amount, note, source, client_id, created_by)
          values (v_day, v_oid, v_date, 'expense', 'wallet', v_cat, left(v_label, 120), v_amt, nullif(x->>'note', ''), 'cashbook', 'ujrat-' || v_id, null)
          on conflict (client_id) do update set amount = excluded.amount, label = excluded.label
          returning id into v_entry;
          n_add := n_add + 1;
        end if;
      end if;
      insert into ujrat_payment_links (ujrat_id, pay_date, paid_from, entry_id, status, info) values (v_id, v_date, v_from, v_entry, 'done', null)
      on conflict (ujrat_id) do update set entry_id = excluded.entry_id, pay_date = excluded.pay_date, paid_from = excluded.paid_from, status = 'done', info = null, updated_at = now();

    elsif v_from = 'admin_wallet' then
      m := date_trunc('month', v_date)::date;
      pkey := 'private_pay:' || to_char(m, 'YYYY-MM');
      select coalesce((select value::jsonb from admin_settings where key = pkey), '[]'::jsonb) into lst;
      lst := (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(lst) e where e->>'id' <> 'ujrat-' || v_id)
             || jsonb_build_array(jsonb_build_object('id', 'ujrat-' || v_id, 'date', v_date,
                  'place', coalesce((select id::text from outlets where lower(name) = lower(coalesce(x->>'outlet',''))), 'family'),
                  'kind', 'advance', 'label', v_label, 'amount', v_amt, 'note', coalesce(x->>'note', ''), 'at', now(), 'from', 'ujrat'));
      insert into admin_settings (key, value) values (pkey, lst::text) on conflict (key) do update set value = excluded.value;
      if lk.ujrat_id is null then n_add := n_add + 1; end if;
      insert into ujrat_payment_links (ujrat_id, pay_date, paid_from, priv_month, status, info) values (v_id, v_date, v_from, m, 'done', null)
      on conflict (ujrat_id) do update set priv_month = m, pay_date = excluded.pay_date, paid_from = excluded.paid_from, status = 'done', info = null, updated_at = now();
    end if;
  end loop;

  -- payments deleted in UJRAT (or no longer from a wallet): remove their DayClose copy
  for lk in select * from ujrat_payment_links where pay_date >= since and not (ujrat_id = any(ids)) loop
    if lk.entry_id is not null then
      begin delete from entries where id = lk.entry_id and client_id = 'ujrat-' || lk.ujrat_id; exception when others then null; end;
      -- a hand-typed entry that was only linked stays (staff entered it themselves)
    end if;
    if lk.priv_month is not null then
      pkey := 'private_pay:' || to_char(lk.priv_month, 'YYYY-MM');
      select coalesce((select value::jsonb from admin_settings where key = pkey), '[]'::jsonb) into lst;
      update admin_settings set value = (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(lst) e where e->>'id' <> 'ujrat-' || lk.ujrat_id)::text where key = pkey;
    end if;
    delete from ujrat_payment_links where ujrat_id = lk.ujrat_id;
    n_del := n_del + 1;
  end loop;

  perform public.link_ping('ujrat_payments', true, null, jsonb_build_object('added', n_add, 'held', n_held, 'removed', n_del));
  return jsonb_build_object('added', n_add, 'held', n_held, 'removed', n_del);
end $$;
revoke all on function public.ujrat_payments(text, jsonb) from public;
grant execute on function public.ujrat_payments(text, jsonb) to anon, authenticated;
