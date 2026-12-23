-- Tiny public function used by a scheduled GitHub Action to keep the free
-- Supabase project from being paused. It returns the current time only.
create or replace function public.keep_alive()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select now();
$$;

revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;