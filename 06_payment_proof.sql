-- DayClose · payment screenshot for wallet payments
-- The picture is kept in the private "bills" storage, under the outlet's folder.
alter table public.entries add column if not exists proof_path text;
