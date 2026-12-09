-- Feedback (M6): anyone can send; nobody can read it through the app (read it in the Supabase dashboard).
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid references auth.users on delete set null,
  email text,
  page text,
  message text not null check (char_length(message) between 1 and 2000)
);
alter table public.feedback enable row level security;
drop policy if exists "send feedback" on public.feedback;
create policy "send feedback" on public.feedback for insert to anon, authenticated with check (true);
