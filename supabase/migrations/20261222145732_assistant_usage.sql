-- Per-user daily counter for AI assistant commands.
create table public.assistant_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default ((now() at time zone 'utc')::date),
  count integer not null default 0 check (count >= 0),
  primary key (user_id, day)
);

alter table public.assistant_usage enable row level security;

-- No direct access for clients. The counter is changed only through the function below.
revoke all on table public.assistant_usage from public, anon, authenticated;

create or replace function public.consume_assistant_quota(p_limit integer)
returns table (allowed boolean, used integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_day date := (now() at time zone 'utc')::date;
  v_count integer;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_limit is null or p_limit < 1 then
    raise exception 'invalid limit';
  end if;

  -- Atomic: the row is incremented only while it is below the limit.
  insert into public.assistant_usage as u (user_id, day, count)
  values (v_user, v_day, 1)
  on conflict (user_id, day) do update
    set count = u.count + 1
    where u.count < p_limit
  returning u.count into v_count;

  if v_count is null then
    select a.count into v_count
    from public.assistant_usage a
    where a.user_id = v_user and a.day = v_day;
    return query select false, v_count;
  end if;

  return query select true, v_count;
end;
$$;

revoke all on function public.consume_assistant_quota(integer) from public, anon;
grant execute on function public.consume_assistant_quota(integer) to authenticated;