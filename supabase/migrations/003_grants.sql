-- New Supabase projects don't grant the API roles access to new tables, so grant it explicitly.
-- Row-level security still limits each signed-in user to their own rows.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.shoots to authenticated;
grant select, insert, update, delete on public.shots to authenticated;
grant insert on public.feedback to anon, authenticated;
