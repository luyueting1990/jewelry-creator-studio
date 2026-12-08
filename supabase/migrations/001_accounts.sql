-- Accounts (M4): shoot history per user, files in a private bucket.
-- Row-level security means each signed-in user can only see and change their own rows and files.

create table if not exists public.shoots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  jewelry_type text not null,
  piece_count int not null default 1,
  brief jsonb not null,
  scale text
);

create table if not exists public.shots (
  id uuid primary key default gen_random_uuid(),
  shoot_id uuid not null references public.shoots on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  slot int not null,
  version int not null default 1,
  path text not null,
  revision text,
  created_at timestamptz not null default now()
);

create index if not exists shoots_user_created on public.shoots (user_id, created_at desc);
create index if not exists shots_shoot on public.shots (shoot_id);

alter table public.shoots enable row level security;
alter table public.shots enable row level security;

drop policy if exists "own shoots" on public.shoots;
create policy "own shoots" on public.shoots for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own shots" on public.shots;
create policy "own shots" on public.shots for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Private bucket; each user's files live under a folder named by their user id.
insert into storage.buckets (id, name, public) values ('shoots', 'shoots', false)
  on conflict (id) do nothing;

drop policy if exists "own shoot files" on storage.objects;
create policy "own shoot files" on storage.objects for all to authenticated
  using (bucket_id = 'shoots' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'shoots' and (storage.foldername(name))[1] = (select auth.uid())::text);
