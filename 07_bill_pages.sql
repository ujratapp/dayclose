-- DayClose · bills with several pages (all page photos are kept)
alter table public.bills add column if not exists image_paths text[];
