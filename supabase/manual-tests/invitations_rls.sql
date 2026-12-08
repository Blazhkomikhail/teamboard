-- Manual RLS regression test: invitations, workspace-mate profiles,
-- member role changes and removals, invitation hardening.
-- LOCAL ONLY. Never run in the cloud.
-- Everything is rolled back by the final exception.
do $$
declare
  w    uuid;
  o    uuid := gen_random_uuid();  -- owner
  a    uuid := gen_random_uuid();  -- admin
  a2   uuid := gen_random_uuid();  -- second admin
  m    uuid := gen_random_uuid();  -- member
  x    uuid := gen_random_uuid();  -- outsider
  i    uuid := gen_random_uuid();  -- invitee
  i2   uuid := gen_random_uuid();  -- invitee with expired invitation
  nn   uuid := gen_random_uuid();  -- user without an email
  uu   uuid := gen_random_uuid();  -- user with an unconfirmed email
  d    uuid := gen_random_uuid();  -- invitee of a demoted admin
  tok  uuid;
  tok2 uuid;
  res  uuid;
  n    int;
  denied boolean;
  msg  text;
begin
  -- ---------- setup (as postgres) ----------
  insert into auth.users (id, email, email_confirmed_at, aud, role, raw_user_meta_data) values
    (o,  'o@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (a,  'a@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (a2, 'a2@test.local', now(), 'authenticated', 'authenticated', '{}'),
    (m,  'm@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (x,  'x@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (i,  'i@test.local',  now(), 'authenticated', 'authenticated', '{}'),
    (i2, 'i2@test.local', now(), 'authenticated', 'authenticated', '{}');

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  w := public.create_workspace('RLS test workspace');
  reset role;

  insert into public.workspace_members (workspace_id, user_id, role) values
    (w, a, 'admin'), (w, a2, 'admin'), (w, m, 'member');

  -- ---------- invitations: creating ----------
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.invitations (workspace_id, email, role) values (w, 'i@test.local', 'member');

  denied := false;
  begin
    insert into public.invitations (workspace_id, email, role) values (w, 'z@test.local', 'admin');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 1: admin invited another admin'; end if;

  denied := false;
  begin
    insert into public.invitations (workspace_id, email, role) values (w, 'i@test.local', 'member');
  exception when unique_violation then denied := true; end;
  if not denied then raise exception 'FAIL 2: duplicate pending invitation allowed'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  denied := false;
  begin
    insert into public.invitations (workspace_id, email, role) values (w, 'y@test.local', 'member');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 3: plain member created an invitation'; end if;

  -- ---------- invitations: reading ----------
  select count(*) into n from public.invitations where workspace_id = w;
  if n <> 0 then raise exception 'FAIL 4: plain member can read invitations (%)', n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  select count(*) into n from public.invitations where workspace_id = w;
  if n <> 0 then raise exception 'FAIL 5: outsider can read invitations (%)', n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  select count(*) into n from public.invitations where workspace_id = w;
  if n <> 1 then raise exception 'FAIL 6: owner should see 1 invitation, got %', n; end if;
  reset role;

  select token into tok from public.invitations where email = 'i@test.local';

  -- ---------- accept_invitation ----------
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  set local role authenticated;
  denied := false;
  begin
    perform public.accept_invitation(tok);
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'FAIL 7: wrong email accepted an invitation'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', i, 'role', 'authenticated')::text, true);
  res := public.accept_invitation(tok);
  if res <> w then raise exception 'FAIL 8: accept_invitation returned wrong workspace'; end if;

  select count(*) into n from public.workspace_members
    where workspace_id = w and user_id = i and role = 'member';
  if n <> 1 then raise exception 'FAIL 9: invitee is not a member after accepting'; end if;

  denied := false;
  begin
    perform public.accept_invitation(tok);
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'FAIL 10: invitation accepted twice'; end if;
  reset role;

  select count(*) into n from public.invitations where token = tok and accepted_at is not null;
  if n <> 1 then raise exception 'FAIL 11: accepted_at was not set'; end if;

  -- expired invitation
  insert into public.invitations (workspace_id, email, role, invited_by, expires_at)
    values (w, 'i2@test.local', 'member', o, now() - interval '1 day');
  select token into tok2 from public.invitations where email = 'i2@test.local';

  perform set_config('request.jwt.claims', json_build_object('sub', i2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  denied := false;
  begin
    perform public.accept_invitation(tok2);
  exception when raise_exception then denied := true; end;
  if not denied then raise exception 'FAIL 12: expired invitation was accepted'; end if;

  -- ---------- profiles of workspace mates ----------
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  select count(*) into n from public.profiles where id in (o, a);
  if n <> 2 then raise exception 'FAIL 13: member cannot read mate profiles (%)', n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  select count(*) into n from public.profiles where id = o;
  if n <> 0 then raise exception 'FAIL 14: outsider can read owner profile'; end if;
  select count(*) into n from public.profiles where id = x;
  if n <> 1 then raise exception 'FAIL 15: user cannot read own profile'; end if;

  -- ---------- role changes ----------
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  update public.workspace_members set role = 'admin' where workspace_id = w and user_id = m;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 16: admin changed a role'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  update public.workspace_members set role = 'admin' where workspace_id = w and user_id = m;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 17: owner could not change a role'; end if;

  denied := false;
  begin
    update public.workspace_members set role = 'owner' where workspace_id = w and user_id = m;
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 18: owner promoted someone to owner'; end if;

  update public.workspace_members set role = 'member' where workspace_id = w and user_id = o;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 19: owner role was changed'; end if;

  update public.workspace_members set role = 'member' where workspace_id = w and user_id = m;

  -- ---------- removals ----------
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  delete from public.workspace_members where workspace_id = w and user_id = a2;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 20: admin removed another admin'; end if;

  delete from public.workspace_members where workspace_id = w and user_id = o;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 21: admin removed the owner'; end if;

  delete from public.workspace_members where workspace_id = w and user_id = m;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 22: admin could not remove a plain member'; end if;
  reset role;
  insert into public.workspace_members (workspace_id, user_id, role) values (w, m, 'member');
  set local role authenticated;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  delete from public.workspace_members where workspace_id = w and user_id = a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 23: member removed an admin'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  delete from public.workspace_members where workspace_id = w and user_id = o;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 24: owner removed themselves'; end if;

  delete from public.workspace_members where workspace_id = w and user_id = a2;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 25: owner could not remove an admin'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', i, 'role', 'authenticated')::text, true);
  delete from public.workspace_members where workspace_id = w and user_id = i;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 26: member could not leave'; end if;

  -- ---------- hardening checks ----------
  reset role;

  insert into auth.users (id, email, email_confirmed_at, aud, role, raw_user_meta_data) values
    (nn, null,           now(), 'authenticated', 'authenticated', '{}'),
    (uu, 'u@test.local', null,  'authenticated', 'authenticated', '{}'),
    (d,  'd@test.local', now(), 'authenticated', 'authenticated', '{}');

  -- 27: user without an email cannot accept
  insert into public.invitations (workspace_id, email, role, invited_by)
    values (w, 'n@test.local', 'member', o);
  select token into tok from public.invitations where email = 'n@test.local';
  perform set_config('request.jwt.claims', json_build_object('sub', nn, 'role', 'authenticated')::text, true);
  set local role authenticated;
  msg := null;
  begin
    perform public.accept_invitation(tok);
  exception when raise_exception then msg := sqlerrm; end;
  if msg is distinct from 'a confirmed email is required' then
    raise exception 'FAIL 27: null-email user was not rejected (got %)', msg;
  end if;
  reset role;

  -- 28: user with an unconfirmed email cannot accept
  insert into public.invitations (workspace_id, email, role, invited_by)
    values (w, 'u@test.local', 'member', o);
  select token into tok from public.invitations where email = 'u@test.local';
  perform set_config('request.jwt.claims', json_build_object('sub', uu, 'role', 'authenticated')::text, true);
  set local role authenticated;
  msg := null;
  begin
    perform public.accept_invitation(tok);
  exception when raise_exception then msg := sqlerrm; end;
  if msg is distinct from 'a confirmed email is required' then
    raise exception 'FAIL 28: unconfirmed user was not rejected (got %)', msg;
  end if;
  reset role;

  -- 29: invitation issued by an admin who was later demoted is dead
  insert into public.invitations (workspace_id, email, role, invited_by)
    values (w, 'd@test.local', 'member', a);
  select token into tok from public.invitations where email = 'd@test.local';
  update public.workspace_members set role = 'member' where workspace_id = w and user_id = a;
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  set local role authenticated;
  msg := null;
  begin
    perform public.accept_invitation(tok);
  exception when raise_exception then msg := sqlerrm; end;
  if msg is distinct from 'invitation not found or expired' then
    raise exception 'FAIL 29: demoted inviter invitation still works (got %)', msg;
  end if;
  reset role;
  update public.workspace_members set role = 'admin' where workspace_id = w and user_id = a;

  -- 30: admins cannot see or revoke the owner's admin invitations
  insert into public.invitations (workspace_id, email, role, invited_by)
    values (w, 'e@test.local', 'admin', o);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.invitations where email = 'e@test.local';
  if n <> 0 then raise exception 'FAIL 30a: admin can read an admin invitation'; end if;
  delete from public.invitations where email = 'e@test.local';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 30b: admin revoked an admin invitation'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  select count(*) into n from public.invitations where email = 'e@test.local';
  if n <> 1 then raise exception 'FAIL 30c: owner cannot read an admin invitation'; end if;
  reset role;

  -- 31: removing a member deletes their pending invitations
  insert into public.invitations (workspace_id, email, role, invited_by)
    values (w, 'm@test.local', 'member', o);
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  delete from public.workspace_members where workspace_id = w and user_id = m;
  reset role;
  select count(*) into n from public.invitations
    where email = 'm@test.local' and accepted_at is null;
  if n <> 0 then raise exception 'FAIL 31: pending invitation survived member removal'; end if;

  -- 32: an expired invitation does not block re-inviting the same email
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.invitations (workspace_id, email, role) values (w, 'i2@test.local', 'member');
  reset role;

  raise exception 'OK: all invitation/RLS checks passed (changes rolled back)';
end $$;