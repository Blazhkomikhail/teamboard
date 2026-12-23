-- Checks consume_assistant_quota: counting, limit, and access rules.
-- Ends with an intentional exception so that nothing is committed.
do $$
declare
  v_user uuid;
  r record;
begin
  select id into v_user from auth.users limit 1;
  if v_user is null then
    v_user := gen_random_uuid();
    insert into auth.users (id, aud, role, email)
    values (v_user, 'authenticated', 'authenticated', 'quota-test@example.com');
  end if;

  -- 1. No user: the call must be rejected.
  begin
    perform set_config('request.jwt.claims', '', true);
    perform public.consume_assistant_quota(2);
    raise exception 'FAIL: call without a user must be rejected';
  exception when sqlstate '28000' then
    null;
  end;

  -- 2. Signed-in user: counts up to the limit, then refuses.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text,
    true
  );
  set local role authenticated;

  select * into r from public.consume_assistant_quota(2);
  if not (r.allowed and r.used = 1) then
    raise exception 'FAIL: first call, got allowed=% used=%', r.allowed, r.used;
  end if;

  select * into r from public.consume_assistant_quota(2);
  if not (r.allowed and r.used = 2) then
    raise exception 'FAIL: second call, got allowed=% used=%', r.allowed, r.used;
  end if;

  select * into r from public.consume_assistant_quota(2);
  if r.allowed or r.used <> 2 then
    raise exception 'FAIL: third call must be refused, got allowed=% used=%', r.allowed, r.used;
  end if;

  -- 3. Clients cannot read or change the counter table directly.
  begin
    perform 1 from public.assistant_usage;
    raise exception 'FAIL: authenticated must not read assistant_usage';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.assistant_usage set count = 0;
    raise exception 'FAIL: authenticated must not update assistant_usage';
  exception when insufficient_privilege then
    null;
  end;

  -- 4. Anonymous role cannot call the function at all.
  reset role;
  set local role anon;
  begin
    perform public.consume_assistant_quota(2);
    raise exception 'FAIL: anon must not execute the function';
  exception when insufficient_privilege then
    null;
  end;

  raise exception 'OK: assistant quota works';
end $$;