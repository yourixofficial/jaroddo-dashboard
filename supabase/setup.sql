-- Jaroddo — database setup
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
  author text not null default 'Studio Jaroddo',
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
-- 3. Image storage: public bucket, only admins may upload / replace / delete
-- ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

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
