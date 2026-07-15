-- Admin allowlist + usage analytics, with Row Level Security enforced
-- server-side (not just hidden in the UI).
--
-- HOW TO RUN: Supabase Dashboard -> SQL Editor -> New query -> paste this
-- whole file -> Run. This only needs to be run once. It is NOT auto-applied
-- by Supabase (the Supabase CLI isn't linked to this project), so it's kept
-- here for the record / to re-run against another environment if needed.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.admin_emails (
  email       text primary key,
  added_by    text,
  created_at  timestamptz not null default now()
);

create table public.usage_events (
  id               bigint generated always as identity primary key,
  event_type       text not null,
  user_email       text,
  tier             text,
  sku_count        int,
  locations        int,
  improvement_pct  numeric,
  path             text,
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------

-- SECURITY DEFINER so it can read admin_emails without triggering that
-- table's own RLS policy (which itself calls is_admin) -- avoids infinite
-- recursion. search_path is pinned to '' (with fully-qualified names) to
-- avoid the classic search_path-hijack risk on SECURITY DEFINER functions.
-- Comparison is case-insensitive so a differently-cased auth email doesn't
-- silently lock an admin out.
create or replace function public.is_admin(check_email text)
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_emails
    where lower(email) = lower(check_email)
  );
$$;

revoke all on function public.is_admin(text) from public;
grant execute on function public.is_admin(text) to anon, authenticated;

-- Plain SECURITY INVOKER function: relies on the caller's own RLS access to
-- usage_events (i.e. only returns a real number for admins; non-admins just
-- see 0 rows to count, per the SELECT policy below).
create or replace function public.admin_unique_user_count()
returns bigint
language sql
security invoker
stable
as $$
  select count(distinct user_email) from public.usage_events where user_email is not null;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.admin_emails enable row level security;
alter table public.usage_events  enable row level security;
-- Do NOT add FORCE ROW LEVEL SECURITY -- it would break the is_admin()
-- function's ability to bypass RLS via its owner (postgres).

grant select, insert, delete on public.admin_emails to authenticated;
grant insert                 on public.usage_events  to anon, authenticated;
grant select                 on public.usage_events  to authenticated;

create policy "admins can select admin_emails"
  on public.admin_emails for select
  to authenticated
  using ( public.is_admin(auth.jwt() ->> 'email') );

create policy "admins can insert admin_emails"
  on public.admin_emails for insert
  to authenticated
  with check ( public.is_admin(auth.jwt() ->> 'email') );

create policy "admins can delete admin_emails"
  on public.admin_emails for delete
  to authenticated
  using ( public.is_admin(auth.jwt() ->> 'email') );

create policy "anyone can insert usage_events"
  on public.usage_events for insert
  to anon, authenticated
  with check ( true );

create policy "admins can select usage_events"
  on public.usage_events for select
  to authenticated
  using ( public.is_admin(auth.jwt() ->> 'email') );

-- ---------------------------------------------------------------------------
-- Bootstrap: seed the first admin. Runs as postgres in the SQL Editor, so
-- it bypasses RLS regardless (RLS only applies to the anon/authenticated
-- roles used by the app's Supabase client). After this, admin management
-- happens entirely through the app.
-- ---------------------------------------------------------------------------

insert into public.admin_emails (email, added_by)
values (lower('ghongeaniket24@gmail.com'), 'bootstrap');
