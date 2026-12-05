-- 14_pos_name.sql
-- Label the POS source per outlet, so the match screen shows the right name.
-- Camp / Kondhwa / Wrapstick / Store -> 'Petpooja' (default)
-- QSR -> 'Dwell'  (manual entry from the Dwell dashboard for now; auto later)

alter table public.outlets
  add column if not exists pos_name text not null default 'Petpooja';

update public.outlets
  set pos_name = 'Dwell'
  where code = 'QSR' or name ilike '%qsr%';
