-- JaRoddo — database setup
-- Run in Supabase → SQL Editor → New query → paste everything → Run.
--
-- Safe to run more than once, and safe whether or not you already ran the SQL from the
-- original setup chat: it only creates what is missing and replaces the security rules
-- with the same rules (by name).

-- ─────────────────────────────────────────────────────────────
-- 0. Clean up leftovers from the first dashboard draft (schema.sql), if it was ever run.
-- ─────────────────────────────────────────────────────────────
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();

drop policy if exists "profiles: read own or admin" on public.profiles;
drop policy if exists "images: admin insert" on storage.objects;
drop policy if exists "images: admin update" on storage.objects;
drop policy if exists "images: admin delete" on storage.objects;

do $$
begin
  -- Draft tables are only dropped when they're empty, so no data can be lost.
  -- Nested IFs: a query on a missing table fails even behind a false "and".
  if to_regclass('public.items') is not null then
    if not exists (select 1 from public.items) then
      drop table public.items;
    end if;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'collections' and column_name = 'slug') then
    if not exists (select 1 from public.collections) then
      drop table public.collections cascade;
    end if;
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────
-- 1. Tables
-- ─────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text,
  role text not null default 'customer',
  active boolean not null default true,
  created_at timestamptz default now()
);

-- The dashboard's user list shows email addresses, so keep a copy on the profile.
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists active boolean not null default true;
alter table public.profiles alter column full_name drop not null;
alter table public.profiles alter column role set default 'customer';
alter table public.profiles drop constraint if exists profiles_role_check;
update public.profiles set role = 'customer' where role not in ('admin', 'customer');
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'customer'));

-- Every login gets a profile; fill in missing emails.
insert into public.profiles (id, email)
select id, email from auth.users
on conflict (id) do nothing;
update public.profiles p set email = u.email
from auth.users u
where u.id = p.id and p.email is distinct from u.email;

create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  cover_image text,
  published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.collections on delete cascade,
  name text not null,
  description text,
  price numeric(10,2),
  sizes text[] default '{}',
  colors text[] default '{}',
  sort_order int default 0
);

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products on delete cascade,
  storage_path text not null,
  sort_order int default 0
);

create index if not exists products_collection_id_idx on public.products (collection_id);
create index if not exists product_images_product_id_idx on public.product_images (product_id);

-- ─────────────────────────────────────────────────────────────
-- 2. Security rules (Row Level Security)
-- ─────────────────────────────────────────────────────────────
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and active);
$$;

alter table public.profiles       enable row level security;
alter table public.collections    enable row level security;
alter table public.products       enable row level security;
alter table public.product_images enable row level security;

-- service_role is what the admin-users Edge Function uses. Newer projects don't grant
-- table access to it automatically, so do it explicitly.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete
  on public.profiles, public.collections, public.products, public.product_images
  to authenticated, service_role;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists "admin manages profiles" on public.profiles;
create policy "admin manages profiles" on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "read published collections" on public.collections;
create policy "read published collections" on public.collections for select to authenticated
  using (published or public.is_admin());
drop policy if exists "admin manages collections" on public.collections;
create policy "admin manages collections" on public.collections for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "read products" on public.products;
create policy "read products" on public.products for select to authenticated
  using (public.is_admin() or exists (
    select 1 from public.collections c where c.id = collection_id and c.published));
drop policy if exists "admin manages products" on public.products;
create policy "admin manages products" on public.products for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "read images" on public.product_images;
create policy "read images" on public.product_images for select to authenticated
  using (public.is_admin() or exists (
    select 1 from public.products p join public.collections c on c.id = p.collection_id
    where p.id = product_id and c.published));
drop policy if exists "admin manages images" on public.product_images;
create policy "admin manages images" on public.product_images for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- 2b. Updates feed (news, restocks, events, promotions)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.updates (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  summary text not null default '',
  -- Paragraphs separated by a blank line.
  body text not null default '',
  category text not null default 'News'
    check (category in ('News', 'Restock', 'Event', 'Promotion')),
  -- Path inside the product-images bucket.
  image text,
  author text not null default 'Studio JaRoddo',
  published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists updates_published_at_idx on public.updates (published_at desc);

alter table public.updates enable row level security;
grant select, insert, update, delete on public.updates to authenticated, service_role;

drop policy if exists "read published updates" on public.updates;
create policy "read published updates" on public.updates for select to authenticated
  using (published or public.is_admin());
drop policy if exists "admin manages updates" on public.updates;
create policy "admin manages updates" on public.updates for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- 2c. Shop: settings, orders, order lines
--     Orders are only ever created by the create-payment Edge Function (service role),
--     which recalculates every price from the products table. Customers can only read
--     their own orders; admins can read all and update their status.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.shop_settings (
  id int primary key default 1 check (id = 1),           -- exactly one row
  shipping_fee numeric(10,2) not null default 6.95,
  free_shipping_from numeric(10,2) default 150,          -- null = shipping is never free
  pickup_enabled boolean not null default true,
  pickup_address text not null default '',
  updated_at timestamptz not null default now()
);
insert into public.shop_settings (id) values (1) on conflict (id) do nothing;

create sequence if not exists public.order_number_seq start 1001;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number int not null unique default nextval('public.order_number_seq'),
  user_id uuid references auth.users on delete set null,
  email text not null,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'canceled', 'expired', 'shipped', 'completed')),
  delivery_method text not null check (delivery_method in ('shipping', 'pickup')),
  full_name text not null,
  phone text,
  street text,
  postal_code text,
  city text,
  country text,
  note text,
  subtotal numeric(10,2) not null,
  shipping_cost numeric(10,2) not null default 0,
  total numeric(10,2) not null,
  stripe_session_id text unique,       -- Stripe Checkout Session (cs_…)
  stripe_payment_intent text,          -- Stripe payment (pi_…), for refunds in the Stripe dashboard
  payment_method text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  fulfilled_at timestamptz
);

-- Payments moved from Mollie to Stripe: rename/add the payment columns on existing databases.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'orders' and column_name = 'mollie_payment_id') then
    alter table public.orders rename column mollie_payment_id to stripe_session_id;
  end if;
end $$;
alter table public.orders add column if not exists stripe_session_id text unique;
alter table public.orders add column if not exists stripe_payment_intent text;

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders on delete cascade,
  -- Kept as a snapshot: the line stays readable even if the product is edited or deleted.
  product_id uuid references public.products on delete set null,
  product_name text not null,
  size text,
  color text,
  unit_price numeric(10,2) not null,
  quantity int not null check (quantity between 1 and 99)
);

create index if not exists orders_user_id_idx on public.orders (user_id, created_at desc);
create index if not exists orders_status_idx on public.orders (status, created_at desc);
create index if not exists order_items_order_id_idx on public.order_items (order_id);

alter table public.shop_settings enable row level security;
alter table public.orders        enable row level security;
alter table public.order_items   enable row level security;

grant select, update on public.shop_settings to authenticated;
grant select, update on public.orders to authenticated;
grant select on public.order_items to authenticated;
grant select, insert, update, delete on public.shop_settings, public.orders, public.order_items to service_role;
grant usage, select on sequence public.order_number_seq to service_role;

drop policy if exists "read shop settings" on public.shop_settings;
create policy "read shop settings" on public.shop_settings for select to authenticated using (true);
drop policy if exists "admin updates shop settings" on public.shop_settings;
create policy "admin updates shop settings" on public.shop_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "read own orders" on public.orders;
create policy "read own orders" on public.orders for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "admin updates orders" on public.orders;
create policy "admin updates orders" on public.orders for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "read own order items" on public.order_items;
create policy "read own order items" on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o
                 where o.id = order_id and (o.user_id = auth.uid() or public.is_admin())));

-- ─────────────────────────────────────────────────────────────
-- 2d. Stock per size / colour
--     Only products with track_stock = true are limited. For those, a size/colour without
--     a row counts as 0 in stock. Stock goes down when an order is paid (stripe-webhook).
-- ─────────────────────────────────────────────────────────────
alter table public.products add column if not exists track_stock boolean not null default false;

create table if not exists public.product_stock (
  product_id uuid not null references public.products on delete cascade,
  size text not null default '',      -- '' when the product has no sizes
  color text not null default '',     -- '' when the product has no colours
  quantity int not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key (product_id, size, color)
);

alter table public.product_stock enable row level security;
grant select, insert, update, delete on public.product_stock to authenticated, service_role;

drop policy if exists "read stock" on public.product_stock;
create policy "read stock" on public.product_stock for select to authenticated
  using (public.is_admin() or exists (
    select 1 from public.products p join public.collections c on c.id = p.collection_id
    where p.id = product_id and c.published));
drop policy if exists "admin manages stock" on public.product_stock;
create policy "admin manages stock" on public.product_stock for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Takes the items of a paid order out of stock. Only the stripe-webhook function (service role) calls it.
create or replace function public.take_order_stock(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update product_stock s
     set quantity = greatest(0, s.quantity - oi.qty), updated_at = now()
    from (
      select i.product_id, coalesce(i.size, '') as size, coalesce(i.color, '') as color, sum(i.quantity) as qty
        from order_items i
        join products p on p.id = i.product_id and p.track_stock
       where i.order_id = p_order_id
       group by 1, 2, 3
    ) oi
   where s.product_id = oi.product_id and s.size = oi.size and s.color = oi.color;
end $$;
revoke execute on function public.take_order_stock(uuid) from public, anon, authenticated;
grant execute on function public.take_order_stock(uuid) to service_role;

-- ─────────────────────────────────────────────────────────────
-- 2e. Customer logos: customers can upload a PNG to have printed on a product
-- ─────────────────────────────────────────────────────────────
alter table public.products add column if not exists allow_logo boolean not null default true;
alter table public.products add column if not exists logo_fee numeric(10,2) not null default 0;
alter table public.order_items add column if not exists logo_path text;       -- path in customer-logos
alter table public.order_items add column if not exists logo_placement text;

-- ─────────────────────────────────────────────────────────────
-- 3. Image storage: public bucket, only admins may upload / replace / delete
-- ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;
-- Photos up to 20 MB.
update storage.buckets set file_size_limit = 20 * 1024 * 1024 where id = 'product-images';

-- Customer logos: private, PNG only, max 20 MB. Each customer uploads into a folder named
-- after their user id; they can only see their own logos, admins can see all.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-logos', 'customer-logos', false, 20 * 1024 * 1024, array['image/png'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "customer uploads own logo" on storage.objects;
create policy "customer uploads own logo" on storage.objects for insert to authenticated
  with check (bucket_id = 'customer-logos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "read own logos" on storage.objects;
create policy "read own logos" on storage.objects for select to authenticated
  using (bucket_id = 'customer-logos'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "admin deletes logos" on storage.objects;
create policy "admin deletes logos" on storage.objects for delete to authenticated
  using (bucket_id = 'customer-logos' and public.is_admin());

drop policy if exists "admin upload" on storage.objects;
create policy "admin upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "admin update" on storage.objects;
create policy "admin update" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.is_admin());
drop policy if exists "admin delete" on storage.objects;
create policy "admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- 4. Make yourself admin — change the email, then run just these two lines.
-- ─────────────────────────────────────────────────────────────
-- update public.profiles set role = 'admin', active = true where email = 'you@example.com';
-- select email, role, active from public.profiles;
