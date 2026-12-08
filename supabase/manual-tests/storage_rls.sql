-- Manual RLS regression test: task attachments storage. LOCAL ONLY.
-- Everything is rolled back by the final exception.
do $$
declare
  w  uuid;
  w2 uuid;
  b  uuid;
  t  uuid;
  o  uuid := gen_random_uuid();  -- owner
  a  uuid := gen_random_uuid();  -- admin
  m  uuid := gen_random_uuid();  -- member (uploader)
  m2 uuid := gen_random_uuid();  -- another member
  x  uuid := gen_random_uuid();  -- outsider
  o2 uuid := gen_random_uuid();  -- owner of another workspace
  p1 text;
  p2 text;
  n  int;
  denied boolean;
begin
  -- Storage blocks direct deletes unless this flag is set (test only).
  perform set_config('storage.allow_delete_query', 'true', true);

  insert into auth.users (id, email, email_confirmed_at, aud, role, raw_user_meta_data) values
    (o,  'o@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (a,  'a@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (m,  'm@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (m2, 'm2@test.local', now(), 'authenticated', 'authenticated', '{}'),
    (x,  'x@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (o2, 'o2@test.local', now(), 'authenticated', 'authenticated', '{}');

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  w := public.create_workspace('Workspace one');
  insert into public.boards (workspace_id, name) values (w, 'Main') returning id into b;
  insert into public.tasks (workspace_id, board_id, title) values (w, b, 'Task') returning id into t;
  perform set_config('request.jwt.claims', json_build_object('sub', o2, 'role', 'authenticated')::text, true);
  w2 := public.create_workspace('Workspace two');
  reset role;

  insert into public.workspace_members (workspace_id, user_id, role) values
    (w, a, 'admin'), (w, m, 'member'), (w, m2, 'member');

  p1 := w || '/' || t || '/a.png';
  p2 := w || '/' || t || '/b.png';

  -- ---------- uploading ----------
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into storage.objects (bucket_id, name, owner_id) values ('task-attachments', p1, m::text);

  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  denied := false;
  begin
    insert into storage.objects (bucket_id, name, owner_id)
      values ('task-attachments', w || '/' || t || '/x.png', x::text);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 1: outsider uploaded an attachment'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', o2, 'role', 'authenticated')::text, true);
  denied := false;
  begin
    insert into storage.objects (bucket_id, name, owner_id)
      values ('task-attachments', w2 || '/' || t || '/x.png', o2::text);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 2: attachment placed under a foreign task'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  denied := false;
  begin
    insert into storage.objects (bucket_id, name, owner_id)
      values ('task-attachments', w || '/' || gen_random_uuid() || '/x.png', m::text);
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 3: attachment for a non-existent task'; end if;

  -- ---------- reading ----------
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  select count(*) into n from storage.objects where bucket_id = 'task-attachments' and name = p1;
  if n <> 0 then raise exception 'FAIL 4: outsider can read an attachment'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', o2, 'role', 'authenticated')::text, true);
  select count(*) into n from storage.objects where bucket_id = 'task-attachments' and name = p1;
  if n <> 0 then raise exception 'FAIL 5: member of another workspace can read an attachment'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', m2, 'role', 'authenticated')::text, true);
  select count(*) into n from storage.objects where bucket_id = 'task-attachments' and name = p1;
  if n <> 1 then raise exception 'FAIL 6: workspace member cannot read an attachment'; end if;

  -- ---------- deleting ----------
  delete from storage.objects where bucket_id = 'task-attachments' and name = p1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 7: another member deleted someone else''s attachment'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  delete from storage.objects where bucket_id = 'task-attachments' and name = p1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 8: outsider deleted an attachment'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  insert into storage.objects (bucket_id, name, owner_id) values ('task-attachments', p2, m::text);
  delete from storage.objects where bucket_id = 'task-attachments' and name = p2;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 9: uploader could not delete their attachment'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  delete from storage.objects where bucket_id = 'task-attachments' and name = p1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 10: admin could not delete a member attachment'; end if;

  reset role;
  raise exception 'OK: all storage RLS checks passed (changes rolled back)';
end $$;