-- =====================================================================
-- DayClose · starting data (outlets, categories, parties, quick buttons)
-- Run once after 01_schema.sql. Everything can be edited later in the app.
-- =====================================================================

insert into public.outlets (code, name, kind, staff_entry, sort) values
  ('CAMP',      'Camp',      'outlet', true,  1),
  ('KONDHWA',   'Kondhwa',   'outlet', true,  2),
  ('WRAPSTICK', 'Wrapstick', 'outlet', false, 3),
  ('QSR',       'QSR',       'outlet', false, 4),
  ('STORE',     'Store',     'store',  false, 5)
on conflict (code) do nothing;

insert into public.categories (name, name_hi, grp, kind, keywords, sort) values
  -- Sales & adjustments
  ('Cash Sale (net)',        'नकद बिक्री',        'Sales',            'sale',       '{cash,cih,नकद,कैश}', 1),
  ('Online Sale',            'ऑनलाइन बिक्री',     'Sales',            'sale',       '{pp,phonepe,online,upi,gpay,paytm,card}', 2),
  ('Aggregator Sale',        'ऑनलाइन ऑर्डर',      'Sales',            'sale',       '{ownly,rapido,zomato,swiggy}', 3),
  ('Cancelled Bill',         'कैंसिल बिल',        'Sales Adjustment', 'adjustment', '{cancel,cancelled,कैंसिल}', 4),
  ('Staff Food (Complimentary)', 'स्टाफ खाना (कॉम्प)', 'Staff Welfare', 'adjustment', '{complimentary,comp,breakfast}', 5),
  -- Expenses
  ('Staff Tea & Milk',       'स्टाफ चाय-दूध',     'Staff Welfare',    'expense', '{milk,tea,doodh,दूध,चाय}', 10),
  ('Staff Food',             'स्टाफ खाना',        'Staff Welfare',    'expense', '{staff veg,staff food,staff vegetable}', 11),
  ('Vegetables',             'सब्ज़ी',            'Raw Material',     'expense', '{veg,vegetable,lettuce,onion,tomato,potato,cabbage,capsicum,sabzi,सब्ज़ी,प्याज}', 20),
  ('Grocery',                'किराना',            'Raw Material',     'expense', '{oil,salt,sugar,masala,atta,rice,maida,besan,spice}', 21),
  ('Dairy & Bakery',         'डेयरी-बेकरी',       'Raw Material',     'expense', '{bun,bread,paneer,cheese,butter,curd,pav}', 22),
  ('Meat & Frozen',          'चिकन-फ्रोज़न',      'Raw Material',     'expense', '{chicken,boneless,frozen,egg,fries,nuggets}', 23),
  ('Disposables & Packaging','डिस्पोज़ेबल',        'Packaging',        'expense', '{disposable,box,cup,foil,container,bag,tissue,straw,butter paper}', 30),
  ('Electricity',            'बिजली',             'Utilities',        'expense', '{electricity,light bill,msedcl,bijli}', 40),
  ('Gas & Fuel',             'गैस',               'Utilities',        'expense', '{gas,cylinder,coal,fuel}', 41),
  ('Water',                  'पानी',              'Utilities',        'expense', '{water,jar,tanker}', 42),
  ('Rent',                   'किराया',            'Rent',             'expense', '{rent,kiraya}', 50),
  ('Repairs & Maintenance',  'रिपेयर',            'Repairs',          'expense', '{repair,plumber,electrician,bulb,service,maintenance}', 60),
  ('Cleaning',               'सफ़ाई',             'Housekeeping',     'expense', '{phenyl,broom,soap,harpic,vim,mop,cleaning}', 61),
  ('Stationery',             'स्टेशनरी',          'Admin',            'expense', '{marker,pen,register,tape,paper,roll,stapler,printer}', 70),
  ('Transport',              'भाड़ा',             'Transport',        'expense', '{auto,rickshaw,porter,petrol,delivery,transport,tempo}', 71),
  ('Supplier Payment',       'सप्लायर भुगतान',    'Raw Material',     'expense', '{supplier,enterprises,traders,party}', 80),
  ('Other',                  'अन्य',              'Other',            'expense', '{}', 99)
on conflict (name) do nothing;

insert into public.parties (name, category_id, default_mode)
select 'Maitri Enterprises', id, 'wallet' from public.categories where name = 'Meat & Frozen'
on conflict (name) do nothing;

-- Quick buttons (shown at every outlet unless outlet_id is set)
with c as (select name, id from public.categories)
insert into public.quick_items (label, label_hi, kind, sub, category_id, default_mode, keywords, sort)
select v.label, v.label_hi, v.kind, v.sub, c.id, v.mode, v.kw, v.sort
from (values
  ('Cash',             'नकद',          'sale',       'cash',          'Cash Sale (net)',           'cash',   '{cash,cih}'::text[],               1),
  ('Online / PP',      'ऑनलाइन',       'sale',       'online',        'Online Sale',               'online', '{pp,online,phonepe,upi}'::text[],  2),
  ('Ownly',            'ओनली',         'sale',       'aggregator',    'Aggregator Sale',           'online', '{ownly,rapido}'::text[],           3),
  ('Cancel bill',      'कैंसिल',       'adjustment', 'cancel',        'Cancelled Bill',            'none',   '{cancel}'::text[],                 4),
  ('Staff food (comp)','स्टाफ खाना',   'adjustment', 'complimentary', 'Staff Food (Complimentary)','none',   '{complimentary,comp}'::text[],     5),
  ('Staff Milk',       'स्टाफ दूध',    'expense',    null,            'Staff Tea & Milk',          'cash',   '{milk,tea}'::text[],               10),
  ('Staff Veg',        'स्टाफ सब्ज़ी', 'expense',    null,            'Staff Food',                'cash',   '{staff veg,staff vegetable}'::text[], 11),
  ('Shop Veg',         'दुकान सब्ज़ी', 'expense',    null,            'Vegetables',                'cash',   '{veg,vegetable,sabzi}'::text[],    12),
  ('Lettuce',          'लेट्यूस',      'expense',    null,            'Vegetables',                'cash',   '{lettuce}'::text[],                13),
  ('Disposables',      'डिस्पोज़ेबल',   'expense',    null,            'Disposables & Packaging',   'cash',   '{disposable}'::text[],             14),
  ('Bun',              'बन',           'expense',    null,            'Dairy & Bakery',            'cash',   '{bun,pav}'::text[],                15),
  ('Boneless Chicken', 'बोनलेस चिकन',  'expense',    null,            'Meat & Frozen',             'cash',   '{boneless,chicken}'::text[],       16),
  ('Electricity bill', 'बिजली बिल',    'expense',    null,            'Electricity',               'wallet', '{electricity,light bill}'::text[], 40),
  ('Rent',             'किराया',       'expense',    null,            'Rent',                      'wallet', '{rent}'::text[],                   41)
) as v(label, label_hi, kind, sub, cat, mode, kw, sort)
join c on c.name = v.cat
where not exists (select 1 from public.quick_items q where q.label = v.label and q.outlet_id is null);

-- Party button
insert into public.quick_items (label, kind, category_id, party_id, default_mode, keywords, sort)
select p.name, 'expense', p.category_id, p.id, p.default_mode, '{maitri}', 30
from public.parties p where p.name = 'Maitri Enterprises'
  and not exists (select 1 from public.quick_items q where q.party_id = p.id);
