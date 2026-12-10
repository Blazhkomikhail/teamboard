do $$
declare
  u1 uuid;
  u2 uuid;
  w1 uuid;
  n int;
begin
  select id into u1 from public.profiles where display_name = 'test1';
  select id into u2 from public.profiles where display_name = 'test2';

  -- CI starts with an empty database: create the test users when missing.
  -- Everything is rolled back at the end of the test.
  if u1 is null then
    u1 := gen_random_uuid();
    insert into auth.users (id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (u1, 'authenticated', 'authenticated', 'rls-test1@example.com', now(),
            '{}'::jsonb, '{}'::jsonb, now(), now());
    insert into public.profiles (id, display_name) values (u1, 'test1')
    on conflict (id) do update set display_name = 'test1';
  end if;

  if u2 is null then
    u2 := gen_random_uuid();
    insert into auth.users (id, aud, role, email, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (u2, 'authenticated', 'authenticated', 'rls-test2@example.com', now(),
            '{}'::jsonb, '{}'::jsonb, now(), now());
    insert into public.profiles (id, display_name) values (u2, 'test2')
    on conflict (id) do update set display_name = 'test2';
  end if;

  -- 1. test1 creates a workspace and sees it
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  w1 := public.create_workspace('Alpha');
  select count(*) into n from public.workspaces where id = w1;
  if n <> 1 then raise exception 'FAIL 1: owner cannot see own workspace'; end if;

  -- 2. test2 (not a member) sees and changes nothing
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  select count(*) into n from public.workspaces where id = w1;
  if n <> 0 then raise exception 'FAIL 2a: outsider sees workspace'; end if;
  select count(*) into n from public.workspace_members where workspace_id = w1;
  if n <> 0 then raise exception 'FAIL 2b: outsider sees members'; end if;
  update public.workspaces set name = 'hacked' where id = w1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 2c: outsider updated workspace'; end if;
  delete from public.workspaces where id = w1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 2d: outsider deleted workspace'; end if;

  -- 3. nobody can insert members directly
  begin
    insert into public.workspace_members (workspace_id, user_id, role) values (w1, u2, 'admin');
    raise exception 'FAIL 3: direct member insert was allowed';
  exception when insufficient_privilege then null;
  end;

  -- 4. owner can rename but cannot change the plan
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  update public.workspaces set name = 'Alpha 2' where id = w1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 4a: owner cannot rename'; end if;
  begin
    update public.workspaces set plan = 'pro' where id = w1;
    raise exception 'FAIL 4b: owner changed the plan';
  exception when insufficient_privilege then null;
  end;

  -- 5. owner cannot remove himself
  delete from public.workspace_members where workspace_id = w1 and user_id = u1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 5: owner membership was deleted'; end if;

  -- 6. test2 becomes a plain member (added as admin of the test, bypassing RLS)
  reset role;
  insert into public.workspace_members (workspace_id, user_id, role) values (w1, u2, 'member');
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.workspaces where id = w1;
  if n <> 1 then raise exception 'FAIL 6a: member cannot see workspace'; end if;
  update public.workspaces set name = 'hacked' where id = w1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 6b: member renamed workspace'; end if;
  update public.workspace_members set role = 'admin' where workspace_id = w1 and user_id = u2;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 6c: member promoted himself'; end if;
  delete from public.workspace_members where workspace_id = w1 and user_id = u1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 6d: member removed the owner'; end if;

  -- 7. member can leave, owner can delete the workspace
  delete from public.workspace_members where workspace_id = w1 and user_id = u2;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 7a: member cannot leave'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  delete from public.workspaces where id = w1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 7b: owner cannot delete workspace'; end if;

  raise exception 'OK: all RLS checks passed (changes rolled back)';
end $$;