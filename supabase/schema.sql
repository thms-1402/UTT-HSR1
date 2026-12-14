-- Run this script in Supabase SQL Editor:
-- https://supabase.com/dashboard/project/dgxkiqgaevpkscconyvc/sql

create extension if not exists pgcrypto;

-- 1. User schema with two user types: 'normal' (Normal user) and 'admin' (Admin user)
create table if not exists public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  role text not null default 'normal' check (role in ('normal', 'admin')),
  auth_provider text not null default 'google' check (auth_provider in ('google', 'zalo')),
  full_name text not null default '',
  avatar_url text not null default '',
  phone text not null default '',
  email text not null default '',
  is_temporary boolean not null default false,
  disabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.users add column if not exists is_temporary boolean not null default false;
alter table public.users add column if not exists disabled_at timestamptz;

create index if not exists idx_public_users_role on public.users (role);

-- 1b. Temporary account groups (bulk schedule control for activation & expiration)
create table if not exists public.temporary_account_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  activation_at timestamptz,
  expires_at timestamptz not null,
  note text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1c. Temporary accounts with optional activation_at (blank = anytime before expires_at) and expiration
create table if not exists public.temporary_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  group_id uuid references public.temporary_account_groups (id) on delete set null,
  group_name text not null default '',
  username text not null unique,
  display_name text not null default '',
  role text not null default 'normal' check (role in ('normal', 'admin')),
  activation_at timestamptz,
  expires_at timestamptz not null,
  activated_at timestamptz,
  advanced_security boolean not null default false,
  max_sessions integer not null default 1 check (max_sessions >= 1),
  session_ttl_minutes integer not null default 480 check (session_ttl_minutes >= 1),
  is_revoked boolean not null default false,
  note text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.temporary_accounts add column if not exists advanced_security boolean not null default false;
alter table public.temporary_accounts add column if not exists group_id uuid references public.temporary_account_groups (id) on delete set null;
alter table public.temporary_accounts add column if not exists group_name text not null default '';

create index if not exists idx_temporary_accounts_expires_at on public.temporary_accounts (expires_at);
create index if not exists idx_temporary_accounts_group_id on public.temporary_accounts (group_id);

-- 2. Server-verified sessions stored in Supabase Database (no localStorage)
create table if not exists public.app_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  oauth_provider text not null default '',
  oauth_access_token text not null default '',
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_app_sessions_user_id on public.app_sessions (user_id);
create index if not exists idx_app_sessions_expires_at on public.app_sessions (expires_at);

-- 3. OAuth PKCE, pending first-time signup, and post-signup link flows stored in Supabase Database
create table if not exists public.oauth_flows (
  id uuid primary key default gen_random_uuid(),
  flow_type text not null check (flow_type in ('pkce', 'signup', 'link')),
  provider text not null check (provider in ('google', 'zalo')),
  registered_provider text not null default '',
  user_id uuid references auth.users (id) on delete cascade,
  state text not null default '',
  code_verifier text not null default '',
  intent text not null default 'signin' check (intent in ('signin', 'signup', 'link')),
  provider_id text not null default '',
  email text not null default '',
  name text not null default '',
  avatar text not null default '',
  phone text not null default '',
  oauth_access_token text not null default '',
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.oauth_flows add column if not exists registered_provider text not null default '';
alter table public.oauth_flows add column if not exists user_id uuid references auth.users (id) on delete cascade;
alter table public.oauth_flows add column if not exists phone text not null default '';
alter table public.oauth_flows drop constraint if exists oauth_flows_flow_type_check;
alter table public.oauth_flows add constraint oauth_flows_flow_type_check check (flow_type in ('pkce', 'signup', 'link'));
alter table public.oauth_flows drop constraint if exists oauth_flows_intent_check;
alter table public.oauth_flows add constraint oauth_flows_intent_check check (intent in ('signin', 'signup', 'link'));

create index if not exists idx_oauth_flows_expires_at on public.oauth_flows (expires_at);

-- 4. Support tickets table
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_code text not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  username text not null,
  user_name text not null default '',
  subject text not null,
  category text not null default 'technical' check (category in ('technical', 'account', 'simulation', 'other')),
  description text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'answered', 'closed')),
  admin_touched boolean not null default false,
  status_locked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.support_tickets add column if not exists admin_touched boolean not null default false;
alter table public.support_tickets add column if not exists status_locked boolean not null default false;

create index if not exists idx_support_tickets_user_id on public.support_tickets (user_id, created_at desc);
create index if not exists idx_support_tickets_status on public.support_tickets (status, created_at desc);

-- 5. Ticket replies table
create table if not exists public.ticket_replies (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  author_name text not null,
  author_role text not null default 'normal' check (author_role in ('normal', 'admin')),
  message text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.ticket_replies add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_ticket_replies_ticket_id on public.ticket_replies (ticket_id, created_at asc);

-- 5b. Ticket action logs (audit trail between user and admin)
create table if not exists public.ticket_logs (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  actor_name text not null default '',
  actor_role text not null default 'normal' check (actor_role in ('normal', 'admin')),
  action text not null,
  detail text not null default '',
  target_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ticket_logs_ticket_id on public.ticket_logs (ticket_id, created_at asc);

-- 6. Updated-at helper trigger
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_public_users_updated_at on public.users;
create trigger trg_public_users_updated_at
before update on public.users
for each row execute function public.touch_updated_at();

drop trigger if exists trg_app_sessions_updated_at on public.app_sessions;
create trigger trg_app_sessions_updated_at
before update on public.app_sessions
for each row execute function public.touch_updated_at();

drop trigger if exists trg_support_tickets_updated_at on public.support_tickets;
create trigger trg_support_tickets_updated_at
before update on public.support_tickets
for each row execute function public.touch_updated_at();

drop trigger if exists trg_temporary_accounts_updated_at on public.temporary_accounts;
create trigger trg_temporary_accounts_updated_at
before update on public.temporary_accounts
for each row execute function public.touch_updated_at();

drop trigger if exists trg_temporary_account_groups_updated_at on public.temporary_account_groups;
create trigger trg_temporary_account_groups_updated_at
before update on public.temporary_account_groups
for each row execute function public.touch_updated_at();

-- 7. Sync new auth.users automatically into public.users
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_provider text;
  v_username text;
begin
  v_role := case
    when coalesce(new.raw_app_meta_data ->> 'role', 'normal') = 'admin' then 'admin'
    else 'normal'
  end;
  v_provider := case
    when coalesce(new.raw_app_meta_data ->> 'registered_provider', '') in ('google', 'zalo')
      then new.raw_app_meta_data ->> 'registered_provider'
    when coalesce(new.raw_app_meta_data ->> 'zalo_id', '') <> '' then 'zalo'
    when coalesce(new.raw_app_meta_data ->> 'provider', 'google') = 'zalo' then 'zalo'
    else 'google'
  end;
  v_username := coalesce(
    nullif(new.raw_app_meta_data ->> 'username', ''),
    nullif(new.raw_app_meta_data ->> 'phone', ''),
    nullif(new.raw_user_meta_data ->> 'username', ''),
    nullif(new.email, ''),
    new.id::text
  );

  insert into public.users (id, username, role, auth_provider, full_name, avatar_url, phone, email)
  values (
    new.id,
    v_username,
    v_role,
    v_provider,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', ''),
    coalesce(new.raw_app_meta_data ->> 'phone', new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.raw_app_meta_data ->> 'google_email', new.email, '')
  )
  on conflict (id) do update set
    username = excluded.username,
    role = excluded.role,
    auth_provider = excluded.auth_provider,
    full_name = excluded.full_name,
    avatar_url = excluded.avatar_url,
    phone = excluded.phone,
    email = excluded.email;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- 8. Security-definer admin check (avoids RLS recursion)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users u
    where u.id = auth.uid() and u.role = 'admin'
  );
$$;

-- 9. Grants & Row Level Security
grant usage on schema public to anon, authenticated, service_role;

grant all privileges on table public.users to service_role;
grant all privileges on table public.app_sessions to service_role;
grant all privileges on table public.oauth_flows to service_role;
grant all privileges on table public.support_tickets to service_role;
grant all privileges on table public.ticket_replies to service_role;
grant all privileges on table public.temporary_accounts to service_role;
grant all privileges on table public.temporary_account_groups to service_role;

grant select on table public.users to authenticated;
grant select, insert, update on table public.support_tickets to authenticated;
grant select, insert on table public.ticket_replies to authenticated;

grant execute on function public.is_admin() to authenticated, service_role;

alter table public.users enable row level security;
alter table public.app_sessions enable row level security;
alter table public.oauth_flows enable row level security;
alter table public.support_tickets enable row level security;
alter table public.ticket_replies enable row level security;
alter table public.ticket_logs enable row level security;
alter table public.temporary_accounts enable row level security;
alter table public.temporary_account_groups enable row level security;

drop policy if exists "Admin read all temporary accounts" on public.temporary_accounts;
create policy "Admin read all temporary accounts"
on public.temporary_accounts for select
using (public.is_admin());

drop policy if exists "Admin read all temporary groups" on public.temporary_account_groups;
create policy "Admin read all temporary groups"
on public.temporary_account_groups for select
using (public.is_admin());

drop policy if exists "Users read own or admin all" on public.users;
create policy "Users read own or admin all"
on public.users for select
using (id = auth.uid() or public.is_admin());

drop policy if exists "Tickets read own or admin all" on public.support_tickets;
create policy "Tickets read own or admin all"
on public.support_tickets for select
using (user_id = auth.uid() or public.is_admin());

drop policy if exists "Tickets insert own" on public.support_tickets;
create policy "Tickets insert own"
on public.support_tickets for insert
with check (user_id = auth.uid());

drop policy if exists "Tickets update own close or admin all" on public.support_tickets;
create policy "Tickets update own close or admin all"
on public.support_tickets for update
using (user_id = auth.uid() or public.is_admin());

drop policy if exists "Replies read own ticket or admin all" on public.ticket_replies;
create policy "Replies read own ticket or admin all"
on public.ticket_replies for select
using (
  public.is_admin()
  or exists (
    select 1 from public.support_tickets t
    where t.id = ticket_id and t.user_id = auth.uid()
  )
);

drop policy if exists "Replies insert own ticket or admin all" on public.ticket_replies;
create policy "Replies insert own ticket or admin all"
on public.ticket_replies for insert
with check (
  author_id = auth.uid()
  and (
    public.is_admin()
    or exists (
      select 1 from public.support_tickets t
      where t.id = ticket_id and t.user_id = auth.uid()
    )
  )
);

drop policy if exists "Admin read all ticket logs" on public.ticket_logs;
create policy "Admin read all ticket logs"
on public.ticket_logs for select
using (public.is_admin());

-- To promote an existing account to Admin user, run:
-- update public.users set role = 'admin' where username = 'your_gmail_or_phone';
-- update auth.users
--   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
--   where id = (select id from public.users where username = 'your_gmail_or_phone');
