-- Each user's own programme: the exercises on each of the three days, edited in the app.
-- No row means the built-in programme.

create table public.programmes (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- {"1": [...], "2": [...], "3": [...]}, each item a 5/3/1 lift or a fixed exercise
  days       jsonb not null check (jsonb_typeof(days) = 'object' and octet_length(days::text) <= 20000),
  updated_at timestamptz not null default now()
);

alter table public.programmes enable row level security;

create policy "Users read their own programme"
  on public.programmes for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users add their own programme"
  on public.programmes for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users edit their own programme"
  on public.programmes for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
