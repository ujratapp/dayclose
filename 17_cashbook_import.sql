-- =====================================================================
-- DayClose · 17 · Import the CashBook Excel file
--
-- CashBook → All Reports → "Consolidated Company Account Statement" (Excel).
-- In DayClose → Wallets → "Import CashBook file", pick that file.
--   • VA → Wallet       → Wallets · Money issued (+)
--   • Wallet → VA       → Wallets · Money issued (−)
--   • Wallet Spend      → that day's wallet payment
-- Anything already in DayClose is skipped, and a payment / top-up that was
-- already typed by hand (same outlet, same day, same amount) is linked, not
-- added again. Importing the same dates twice is safe.
--
-- Needs 16_cashbook.sql first. Run once in Supabase → SQL Editor.
-- =====================================================================

-- 1. CashBook member name of each outlet wallet (the Excel has names, not phones)
alter table public.cashbook_wallets add column if not exists name text;
update public.cashbook_wallets set name = 'Wrapstick camp'         where phone = '8530371796' and name is null;
update public.cashbook_wallets set name = 'Wrapstickfoods Kondhwa' where phone = '8485020767' and name is null;

-- 2. The worker (new version: finds wallets by name too, links entries made by hand)
create or replace function public.cashbook_apply(p_event_id text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ev      public.cashbook_events;
  v_dt      jsonb;
  v_ph      text;
  v_oid     uuid;
  v_date   date;
  v_amt     numeric;
  v_ttype   text;
  v_merch   text;
  v_label text;
  v_cbcat   text;
  v_note  text;
  v_cat  uuid;
  v_par  uuid;
  v_day   uuid;
  v_prev numeric;
  v_new  uuid;
  v_hay     text;
  v_emp     text;
  v_hay2    text;
  v_rem     text;
  v_rem2    text;
  v_match   uuid;
  v_locked  boolean;
begin
  select * into v_ev from cashbook_events where id = p_event_id for update;
  if not found then return 'missing'; end if;
  if v_ev.status = 'done' then return 'done'; end if;

  v_dt    := v_ev.payload -> 'data';
  v_amt   := nullif(v_dt ->> 'amount', '')::numeric;
  v_ttype := upper(coalesce(v_dt ->> 'txn_type', ''));
  v_ph    := right(regexp_replace(coalesce(v_dt -> 'employee' ->> 'phone', ''), '\D', '', 'g'), 10);
  v_date := (coalesce(nullif(v_dt ->> 'txn_timestamp', ''), v_ev.payload ->> 'event_timestamp')::timestamptz
            at time zone 'Asia/Kolkata')::date;
  v_emp   := lower(trim(coalesce(v_dt -> 'employee' ->> 'name', '')));
  select outlet_id into v_oid from cashbook_wallets
   where (v_ph <> '' and phone = v_ph) or (v_emp <> '' and lower(name) = v_emp) limit 1;

  update cashbook_events set txn_id = v_dt ->> 'txn_id', amount = v_amt, phone = nullif(v_ph, ''),
         outlet_id = v_oid, txn_date = v_date where id = v_ev.id;

  -- Main CashBook account top-up: nothing to enter in DayClose
  if v_ev.type = 'virtual_account.loaded' then
    update cashbook_events set status = 'skipped', info = 'Main CashBook account loaded' where id = v_ev.id;
    return 'skipped';
  end if;

  if v_oid is null then
    update cashbook_events set status = 'skipped',
           info = 'Wallet ' || coalesce(nullif(v_dt -> 'employee' ->> 'name', ''), nullif(v_ph, ''), '?') || ' is not Camp or Kondhwa' where id = v_ev.id;
    return 'skipped';
  end if;

  -- Money issued to / taken back from the outlet wallet
  if v_ev.type in ('virtual_account.transfer.out', 'virtual_account.transfer.in')
     or (v_ev.type = 'wallet.txn' and v_ttype in ('REFUND', 'COLLECT')) then
    if exists (select 1 from wallet_txns where cb_txn_id = v_dt ->> 'txn_id') then
      update cashbook_events set status = 'done', info = 'Already entered' where id = v_ev.id;
      return 'done';
    end if;
    -- Money issued by hand earlier (same wallet, day and amount)? Link it instead of adding again.
    select id into v_match from wallet_txns
     where outlet_id = v_oid and date = v_date and cb_txn_id is null
       and amount = case when v_ev.type = 'virtual_account.transfer.in' then -v_amt else v_amt end
     order by created_at limit 1;
    if v_match is not null then
      update wallet_txns set cb_txn_id = v_dt ->> 'txn_id' where id = v_match;
      update cashbook_events set status = 'done', wallet_txn_id = v_match, info = 'Matched entry made by hand' where id = v_ev.id;
      return 'done';
    end if;
    insert into wallet_txns (outlet_id, date, amount, note, created_by, cb_txn_id)
    values (v_oid, v_date,
            case when v_ev.type = 'virtual_account.transfer.in' then -v_amt else v_amt end,
            case v_ev.type
              when 'virtual_account.transfer.out' then 'CashBook top-up'
              when 'virtual_account.transfer.in'  then 'CashBook · taken back'
              else 'CashBook · ' || lower(v_ttype) || coalesce(' · ' || nullif(v_dt -> 'merchant' ->> 'name', ''), '')
            end,
            null, v_dt ->> 'txn_id')
    on conflict (cb_txn_id) where cb_txn_id is not null do nothing
    returning id into v_new;
    update cashbook_events set status = 'done', wallet_txn_id = v_new,
           info = case when v_new is null then 'Already entered' else null end where id = v_ev.id;
    return 'done';
  end if;

  if v_ev.type not in ('wallet.txn', 'wallet.txn.update') then
    update cashbook_events set status = 'skipped', info = 'Not used: ' || v_ev.type where id = v_ev.id;
    return 'skipped';
  end if;

  -- A wallet payment
  v_merch := nullif(trim(coalesce(v_dt -> 'merchant' ->> 'name', '')), '');
  v_cbcat := nullif(trim(coalesce(v_dt ->> 'category', '')), '');
  -- staff's own words; UPI default texts like "Verified Paytm Merchant" / "Payment By Razorpay" don't count
  v_rem   := nullif(trim(v_dt ->> 'note'), '');
  if v_rem ~* '^(verified|payment (by|to|from)|paid (by|via|to)|upi|pay to|sent using)' or lower(v_rem) = lower(coalesce(v_merch, '')) then v_rem := null; end if;
  v_rem2  := nullif(trim(v_dt ->> 'upi_remark'), '');
  if v_rem2 ~* '^(verified|payment (by|to|from)|paid (by|via|to)|upi|pay to|sent using)' or lower(v_rem2) = lower(coalesce(v_merch, '')) then v_rem2 := null; end if;
  v_label := coalesce(v_rem, v_rem2, v_merch, v_cbcat, 'CashBook payment');
  v_note  := nullif(trim(concat_ws(' · ', 'Paid to ' || v_merch,
               case when v_rem2 is distinct from v_label then v_rem2 end)), '');
  v_hay   := ' ' || regexp_replace(lower(concat_ws(' ', v_rem, v_rem2)), '[^a-z0-9ऀ-ॿ]+', ' ', 'g') || ' ';
  v_hay2  := ' ' || regexp_replace(lower(concat_ws(' ', v_merch, v_cbcat)), '[^a-z0-9ऀ-ॿ]+', ' ', 'g') || ' ';

  -- Party by name, then category by CashBook category name, then by keywords
  select p.id, p.category_id into v_par, v_cat from parties p
   where p.active and v_merch is not null
     and (lower(p.name) = lower(v_merch) or lower(v_merch) like '%' || lower(p.name) || '%'
          or (length(v_merch) >= 5 and lower(p.name) like '%' || lower(v_merch) || '%'))
   order by length(p.name) desc limit 1;
  if v_cat is null then        -- staff's words first ("Staff milk", "Shop rent", "Porter")
    select c.id into v_cat from categories c, unnest(c.keywords) k
     where c.active and c.kind = 'expense' and length(k) >= 3 and v_hay like '% ' || lower(k) || '%'
     order by length(k) desc limit 1;
  end if;
  if v_cat is null and v_cbcat is not null then
    select id into v_cat from categories
     where active and kind = 'expense' and lower(name) = lower(v_cbcat) limit 1;
  end if;
  if v_cat is null then        -- then the shop's name
    select c.id into v_cat from categories c, unnest(c.keywords) k
     where c.active and c.kind = 'expense' and length(k) >= 3 and v_hay2 like '% ' || lower(k) || '%'
     order by length(k) desc limit 1;
  end if;

  -- Update of an entry that already exists
  if exists (select 1 from entries where cb_txn_id = v_dt ->> 'txn_id') then
    if v_ev.type = 'wallet.txn.update' then
      perform set_config('dayclose.cashbook', '1', true);
      update entries set note = left(concat_ws(' · ', v_note, 'CashBook'), 300)
       where cb_txn_id = v_dt ->> 'txn_id' and v_note is not null;
      update entries set category_id = v_cat, party_id = coalesce(v_par, party_id), needs_review = false
       where cb_txn_id = v_dt ->> 'txn_id' and needs_review and v_cat is not null;
      if upper(coalesce(v_dt ->> 'approval_status', '')) = 'REJECTED' then
        update entries set needs_review = true,
               note = concat_ws(' · ', entries.note, 'Rejected in CashBook' || coalesce(': ' || (v_dt ->> 'rejection_reason'), ''))
         where cb_txn_id = v_dt ->> 'txn_id';
      end if;
    end if;
    update cashbook_events set status = 'done', info = 'Updated',
           entry_id = (select id from entries where cb_txn_id = v_dt ->> 'txn_id') where id = v_ev.id;
    return 'done';
  end if;

  if upper(coalesce(v_dt ->> 'approval_status', '')) = 'REJECTED' then
    update cashbook_events set status = 'skipped', info = 'Rejected in CashBook' where id = v_ev.id;
    return 'skipped';
  end if;
  if v_ttype not in ('SPEND', '') or coalesce(v_amt, 0) <= 0 then
    update cashbook_events set status = 'skipped', info = 'Not a payment: ' || v_ttype where id = v_ev.id;
    return 'skipped';
  end if;

  -- The day (create it like open_day does)
  select id into v_day from days where outlet_id = v_oid and date = v_date;
  if v_day is null then
    select closing_cash into v_prev from day_summary
     where outlet_id = v_oid and date < v_date order by date desc limit 1;
    insert into days (outlet_id, date, opening_cash) values (v_oid, v_date, coalesce(v_prev, 0))
      on conflict (outlet_id, date) do nothing;
    select id into v_day from days where outlet_id = v_oid and date = v_date;
  end if;
  if (select status from days where id = v_day) = 'locked' then
    update cashbook_events set status = 'held', info = 'Day is locked — unlock it, then tap "Try again"' where id = v_ev.id;
    perform push_admins('CashBook payment on a locked day',
      (select name from outlets where id = v_oid) || ' · ₹' || v_amt || ' · ' || v_label || ' · ' || to_char(v_date, 'DD Mon'));
    return 'held';
  end if;

  -- Staff already typed this wallet payment by hand (same outlet, day, amount)? Link it.
  select id into v_match from entries
   where outlet_id = v_oid and date = v_date and kind = 'expense' and mode = 'wallet'
     and cb_txn_id is null and amount = v_amt
   order by created_at limit 1;
  if v_match is not null then
    perform set_config('dayclose.cashbook', '1', true);
    update entries set cb_txn_id = v_dt ->> 'txn_id' where id = v_match;
    update cashbook_events set status = 'done', entry_id = v_match, info = 'Matched entry made by hand' where id = v_ev.id;
    return 'done';
  end if;

  perform set_config('dayclose.cashbook', '1', true);
  insert into entries (day_id, outlet_id, date, kind, mode, category_id, party_id, label, amount, note,
                       source, needs_review, client_id, created_by, cb_txn_id)
  values (v_day, v_oid, v_date, 'expense', 'wallet', v_cat, v_par, left(v_label, 120), v_amt,
          left(concat_ws(' · ', v_note, 'CashBook'), 300), 'cashbook', v_cat is null,
          'cb-' || (v_dt ->> 'txn_id'), null, v_dt ->> 'txn_id')
  on conflict do nothing
  returning id into v_new;

  update cashbook_events set status = 'done', entry_id = v_new,
         info = case when v_cat is null then 'Category to choose' end where id = v_ev.id;
  return 'done';
exception when others then
  update cashbook_events set status = 'error', info = left(sqlerrm, 300) where id = p_event_id;
  return 'error';
end $$;
revoke all on function public.cashbook_apply(text) from public, anon, authenticated;
grant execute on function public.cashbook_apply(text) to service_role;


-- 3. The import: rows from the Excel (header → value), one call per file
create or replace function public.cashbook_import(p_rows jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_type text; v_kind text; v_txn text; v_d date; v_t time; v_ts timestamptz;
  v_id text; v_payload jsonb; v_res text; v_from text; v_to text; v_debit numeric; v_credit numeric;
  n_new int := 0; n_old int := 0; n_skip int := 0; ids text[] := '{}'; new_ids text[] := '{}';
  f text;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_type := lower(trim(coalesce(r ->> 'Type', '')));
    v_txn  := nullif(trim(coalesce(r ->> 'Txn Id', '')), '');
    if v_txn is null or upper(coalesce(r ->> 'Payment Status', 'SUCCESS')) <> 'SUCCESS' then
      n_skip := n_skip + 1; continue;
    end if;
    v_from := nullif(trim(r ->> 'From'), '');
    v_to   := nullif(trim(r ->> 'To'), '');
    v_debit  := nullif(regexp_replace(coalesce(r ->> 'Debit', ''), '[^0-9.]', '', 'g'), '')::numeric;
    v_credit := nullif(regexp_replace(coalesce(r ->> 'Credit', ''), '[^0-9.]', '', 'g'), '')::numeric;

    -- date: "01/12/2026" (day first) or an Excel day number
    f := trim(coalesce(r ->> 'Date', ''));
    if f ~ '^\d{1,2}[/-]\d{1,2}[/-]\d{4}$' then v_d := to_date(replace(f, '-', '/'), 'DD/MM/YYYY');
    elsif f ~ '^\d{4}-\d{2}-\d{2}' then v_d := left(f, 10)::date;
    elsif f ~ '^\d+(\.\d+)?$' then v_d := date '1899-12-30' + floor(f::numeric)::int;
    else n_skip := n_skip + 1; continue; end if;
    begin v_t := to_timestamp(trim(coalesce(r ->> 'Time', '12:00 PM')), 'HH12:MI AM')::time;
    exception when others then v_t := time '12:00'; end;
    v_ts := (v_d + v_t) at time zone 'Asia/Kolkata';

    if v_type like '%spend%' then
      v_kind := 'wallet.txn';
      v_payload := jsonb_build_object('amount', v_debit, 'txn_id', v_txn, 'txn_type', 'SPEND', 'txn_timestamp', v_ts,
        'employee', jsonb_build_object('name', v_from), 'merchant', jsonb_build_object('name', v_to),
        'note', nullif(trim(r ->> 'Remark'), ''), 'upi_remark', nullif(trim(r ->> 'Note'), ''),
        'category', nullif(trim(r ->> 'Category'), ''));
    elsif v_type like '%refund%' or v_type like '%collect%' then
      v_kind := 'wallet.txn';
      v_payload := jsonb_build_object('amount', v_credit, 'txn_id', v_txn,
        'txn_type', case when v_type like '%refund%' then 'REFUND' else 'COLLECT' end, 'txn_timestamp', v_ts,
        'employee', jsonb_build_object('name', v_to), 'merchant', jsonb_build_object('name', v_from));
    elsif v_type ~ 'va\s*.\s*wallet' then
      v_kind := 'virtual_account.transfer.out';
      v_payload := jsonb_build_object('amount', v_credit, 'txn_id', v_txn, 'txn_type', 'TRANSFER_OUT', 'txn_timestamp', v_ts,
        'employee', jsonb_build_object('name', v_to));
    elsif v_type ~ 'wallet\s*.\s*va' then
      v_kind := 'virtual_account.transfer.in';
      v_payload := jsonb_build_object('amount', v_debit, 'txn_id', v_txn, 'txn_type', 'TRANSFER_IN', 'txn_timestamp', v_ts,
        'employee', jsonb_build_object('name', v_from));
    else
      n_skip := n_skip + 1; continue;            -- bank → VA, opening / ending balances, blanks
    end if;

    v_id := 'file-' || v_txn;
    insert into cashbook_events (id, type, txn_id, payload, status)
    values (v_id, v_kind, v_txn, jsonb_build_object('id', v_id, 'type', v_kind, 'event_timestamp', v_ts, 'data', v_payload, 'source', 'excel'), 'new')
    on conflict (id) do nothing;
    if found then n_new := n_new + 1; new_ids := new_ids || v_id; else n_old := n_old + 1; end if;
    ids := ids || v_id;
    if (select status from cashbook_events where id = v_id) in ('new', 'held', 'error') then
      v_res := public.cashbook_apply(v_id);
    end if;
  end loop;

  return (select json_build_object(
    'rows', jsonb_array_length(coalesce(p_rows, '[]'::jsonb)),
    'new', n_new, 'seen_before', n_old, 'not_used', n_skip,
    'added',   count(*) filter (where id = any(new_ids) and status = 'done' and coalesce(info, '') not in ('Already entered', 'Matched entry made by hand', 'Updated')),
    'matched', count(*) filter (where id = any(new_ids) and info = 'Matched entry made by hand'),
    'other_wallet', count(*) filter (where id = any(new_ids) and status = 'skipped'),
    'held',    count(*) filter (where status = 'held'),
    'errors',  count(*) filter (where status = 'error'),
    'to_check', count(*) filter (where id = any(new_ids) and info = 'Category to choose'))
    from cashbook_events where id = any(ids));
end $$;
revoke all on function public.cashbook_import(jsonb) from public, anon;
grant execute on function public.cashbook_import(jsonb) to authenticated;

-- 4. A few everyday words staff use in CashBook remarks, so more payments get a category
update public.categories set keywords = keywords || array['lpg']             where name = 'Gas & Fuel'        and not 'lpg'    = any(keywords);
update public.categories set keywords = keywords || array['pani']            where name = 'Water'             and not 'pani'   = any(keywords);
update public.categories set keywords = keywords || array['alloo','aloo']    where name = 'Vegetables'        and not 'aloo'   = any(keywords);
update public.categories set keywords = keywords || array['namak','biscuit'] where name = 'Grocery'           and not 'namak'  = any(keywords);
update public.categories set keywords = keywords || array['sabun']           where name = 'Cleaning'          and not 'sabun'  = any(keywords);
update public.categories set keywords = keywords || array['millk']           where name = 'Staff Tea & Milk'  and not 'millk'  = any(keywords);
update public.categories set keywords = keywords || array['potter']         where name = 'Transport'         and not 'potter' = any(keywords);
