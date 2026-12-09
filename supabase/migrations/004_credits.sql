-- Credits (M5): one credit = one shoot (4 photos) or one video. New accounts start with 3.
-- Users can read their own balance; only the server (secret key) can change it, through the two functions.

create table if not exists public.credits (
  user_id uuid primary key references auth.users on delete cascade,
  balance int not null default 3 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  delta int not null,
  reason text not null,
  stripe_session text unique,
  created_at timestamptz not null default now()
);

alter table public.credits enable row level security;
alter table public.credit_events enable row level security;

drop policy if exists "read own credits" on public.credits;
create policy "read own credits" on public.credits for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "read own credit events" on public.credit_events;
create policy "read own credit events" on public.credit_events for select to authenticated
  using (user_id = (select auth.uid()));

grant select on public.credits to authenticated;
grant select on public.credit_events to authenticated;

-- Spend n credits atomically; returns the new balance, or raises 'not_enough_credits'.
create or replace function public.spend_credits(uid uuid, n int, why text)
returns int language plpgsql security definer set search_path = public as $$
declare new_balance int;
begin
  insert into credits (user_id) values (uid) on conflict (user_id) do nothing;
  update credits set balance = balance - n, updated_at = now()
    where user_id = uid and balance >= n
    returning balance into new_balance;
  if new_balance is null then raise exception 'not_enough_credits'; end if;
  insert into credit_events (user_id, delta, reason) values (uid, -n, why);
  return new_balance;
end $$;

-- Add credits once per Stripe checkout session (a repeated webhook adds nothing); returns the balance.
create or replace function public.add_credits(uid uuid, n int, why text, session text)
returns int language plpgsql security definer set search_path = public as $$
declare new_balance int;
begin
  insert into credit_events (user_id, delta, reason, stripe_session) values (uid, n, why, session);
  insert into credits (user_id, balance) values (uid, 3 + n)
    on conflict (user_id) do update set balance = credits.balance + n, updated_at = now()
    returning balance into new_balance;
  return new_balance;
exception when unique_violation then
  select balance into new_balance from credits where user_id = uid;
  return new_balance;
end $$;

revoke all on function public.spend_credits(uuid, int, text) from public, anon, authenticated;
revoke all on function public.add_credits(uuid, int, text, text) from public, anon, authenticated;
grant execute on function public.spend_credits(uuid, int, text) to service_role;
grant execute on function public.add_credits(uuid, int, text, text) to service_role;
