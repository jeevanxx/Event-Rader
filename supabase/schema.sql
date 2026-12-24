-- Event Radar backend. Run this once in your Supabase project: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again: it only creates what is missing and refreshes the rules.

-- One row per signed-in person: their marks, notes, registration details and prompt settings.
create table if not exists public.user_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  statuses   jsonb not null default '{}'::jsonb,   -- event id -> interested | registered | skipped
  notes      jsonb not null default '{}'::jsonb,   -- event id -> note text
  profile    jsonb not null default '{}'::jsonb,   -- name, email, phone, college, course, city
  ask_cfg    jsonb not null default '{}'::jsonb,   -- { minFit, askOn }
  asked      jsonb not null default '{}'::jsonb,   -- event id -> date you said "Not now"
  updated_at timestamptz not null default now()
);

-- Devices that should get personal reminders and the daily alert.
create table if not exists public.push_subscriptions (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint     text not null,
  subscription jsonb not null,                     -- the browser's PushSubscription (endpoint + keys)
  device       text,
  created_at   timestamptz not null default now(),
  unique (user_id, endpoint)
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- Row level security: each person can only see and change their own rows.
-- The daily GitHub Action uses the secret (service role) key, which bypasses these rules on purpose.
alter table public.user_state enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists "read own state" on public.user_state;
drop policy if exists "add own state" on public.user_state;
drop policy if exists "change own state" on public.user_state;
drop policy if exists "delete own state" on public.user_state;
create policy "read own state" on public.user_state for select to authenticated using ((select auth.uid()) = user_id);
create policy "add own state" on public.user_state for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own state" on public.user_state for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own state" on public.user_state for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "read own devices" on public.push_subscriptions;
drop policy if exists "add own devices" on public.push_subscriptions;
drop policy if exists "change own devices" on public.push_subscriptions;
drop policy if exists "delete own devices" on public.push_subscriptions;
create policy "read own devices" on public.push_subscriptions for select to authenticated using ((select auth.uid()) = user_id);
create policy "add own devices" on public.push_subscriptions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own devices" on public.push_subscriptions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own devices" on public.push_subscriptions for delete to authenticated using ((select auth.uid()) = user_id);

-- Only signed-in people get table access; anonymous visitors get none.
revoke all on public.user_state, public.push_subscriptions from anon;
grant select, insert, update, delete on public.user_state, public.push_subscriptions to authenticated;
