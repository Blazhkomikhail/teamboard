-- Manual RLS regression test: boards and tasks. LOCAL ONLY.
-- Everything is rolled back by the final exception.
do $$
declare
  w  uuid;
  w2 uuid;
  o  uuid := gen_random_uuid();  -- owner of workspace 1
  a  uuid := gen_random_uuid();  -- admin of workspace 1
  m  uuid := gen_random_uuid();  -- member of workspace 1
  x  uuid := gen_random_uuid();  -- outsider
  o2 uuid := gen_random_uuid();  -- owner of workspace 2
  b  uuid;
  t  uuid;
  t2 uuid;
  t3 uuid;
  s  uuid;
  n  int;
  denied boolean;
begin
  -- ---------- setup (as postgres) ----------
  insert into auth.users (id, email, email_confirmed_at, aud, role, raw_user_meta_data) values
    (o,  'o@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (a,  'a@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (m,  'm@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (x,  'x@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (o2, 'o2@test.local', now(), 'authenticated', 'authenticated', '{}');

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  w := public.create_workspace('Workspace one');
  perform set_config('request.jwt.claims', json_build_object('sub', o2, 'role', 'authenticated')::text, true);
  w2 := public.create_workspace('Workspace two');
  reset role;

  insert into public.workspace_members (workspace_id, user_id, role) values
    (w, a, 'admin'), (w, m, 'member');

  -- ---------- boards ----------
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  set local role authenticated;
  denied := false;
  begin
    insert into public.boards (workspace_id, name) values (w, 'Nope');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 1: member created a board'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.boards (workspace_id, name) values (w, 'Main') returning id into b;

  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  select count(*) into n from public.boards where id = b;
  if n <> 0 then raise exception 'FAIL 2: outsider can read a board'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  select count(*) into n from public.boards where id = b;
  if n <> 1 then raise exception 'FAIL 3: member cannot read a board'; end if;

  -- ---------- creating tasks ----------
  insert into public.tasks (workspace_id, board_id, title) values (w, b, 'First task')
    returning id into t;
  select created_by into s from public.tasks where id = t;
  if s is distinct from m then raise exception 'FAIL 4: created_by was not set to the author'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  denied := false;
  begin
    insert into public.tasks (workspace_id, board_id, title) values (w, b, 'Outsider task');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 5: outsider created a task'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  denied := false;
  begin
    insert into public.tasks (workspace_id, board_id, title) values (w2, b, 'Wrong workspace');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 6: member created a task in a foreign workspace'; end if;

  -- owner of another workspace tries to put a task on our board
  perform set_config('request.jwt.claims', json_build_object('sub', o2, 'role', 'authenticated')::text, true);
  denied := false;
  begin
    insert into public.tasks (workspace_id, board_id, title) values (w2, b, 'Cross-workspace');
  exception when foreign_key_violation then denied := true; end;
  if not denied then raise exception 'FAIL 7: task attached to a board of another workspace'; end if;

  -- ---------- updating tasks ----------
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  denied := false;
  begin
    update public.tasks set assignee_id = x where id = t;
  exception when foreign_key_violation then denied := true; end;
  if not denied then raise exception 'FAIL 8: non-member assigned to a task'; end if;

  update public.tasks set assignee_id = a, status = 'in_progress' where id = t;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 9: member could not assign a task to a workspace member'; end if;

  denied := false;
  begin
    update public.tasks set created_by = x where id = t;
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 10: created_by is writable'; end if;

  denied := false;
  begin
    update public.tasks set workspace_id = w2 where id = t;
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 11: workspace_id is writable'; end if;

  denied := false;
  begin
    update public.tasks set status = 'bogus' where id = t;
  exception when check_violation then denied := true; end;
  if not denied then raise exception 'FAIL 12: invalid status accepted'; end if;

  -- ---------- deleting tasks ----------
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.tasks (workspace_id, board_id, title) values (w, b, 'Admin task')
    returning id into t2;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  delete from public.tasks where id = t2;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 13: member deleted someone else''s task'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  delete from public.tasks where id = t2;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 14: author could not delete their task'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  insert into public.tasks (workspace_id, board_id, title) values (w, b, 'Member task')
    returning id into t3;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  delete from public.tasks where id = t3;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 15: admin could not delete a member task'; end if;

  -- ---------- board management ----------
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  update public.boards set name = 'Renamed' where id = b;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 16: member renamed a board'; end if;
  delete from public.boards where id = b;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 17: member deleted a board'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  update public.boards set name = 'Renamed' where id = b;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 18: admin could not rename a board'; end if;

  -- ---------- cascades ----------
  reset role;
  delete from public.workspace_members where workspace_id = w and user_id = a;
  select assignee_id into s from public.tasks where id = t;
  if s is not null then raise exception 'FAIL 19: assignee was not cleared after the member was removed'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  delete from public.boards where id = b;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 20: owner could not delete a board'; end if;
  reset role;
  select count(*) into n from public.tasks where board_id = b;
  if n <> 0 then raise exception 'FAIL 21: tasks survived board deletion'; end if;

  raise exception 'OK: all boards/tasks RLS checks passed (changes rolled back)';
end $$;