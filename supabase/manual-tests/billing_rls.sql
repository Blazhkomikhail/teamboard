-- Manual RLS regression test: billing tables, plan limit. LOCAL ONLY.
-- Everything is rolled back by the final exception.
do $$
declare
  w  uuid;
  o  uuid := gen_random_uuid();  -- owner
  m  uuid := gen_random_uuid();  -- member
  x  uuid := gen_random_uuid();  -- outsider
  n  int;
  denied boolean;
begin
  insert into auth.users (id, email, email_confirmed_at, aud, role, raw_user_meta_data) values
    (o, 'o@test.local', now(), 'authenticated', 'authenticated', '{}'),
    (m, 'm@test.local', now(), 'authenticated', 'authenticated', '{}'),
    (x, 'x@test.local', now(), 'authenticated', 'authenticated', '{}');

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  w := public.create_workspace('Billing test');
  reset role;

  insert into public.workspace_members (workspace_id, user_id, role) values (w, m, 'member');
  insert into public.workspace_billing (workspace_id, stripe_customer_id, status)
    values (w, 'cus_test', 'active');

  -- ---------- billing visibility ----------
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.workspace_billing where workspace_id = w;
  if n <> 1 then raise exception 'FAIL 1: owner cannot read billing status'; end if;

  denied := false;
  begin
    perform stripe_customer_id from public.workspace_billing where workspace_id = w;
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 2: Stripe customer id is readable by clients'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  select count(*) into n from public.workspace_billing where workspace_id = w;
  if n <> 0 then raise exception 'FAIL 3: plain member can read billing'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  select count(*) into n from public.workspace_billing where workspace_id = w;
  if n <> 0 then raise exception 'FAIL 4: outsider can read billing'; end if;

  -- ---------- clients cannot write billing, events or the plan ----------
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  denied := false;
  begin
    insert into public.workspace_billing (workspace_id, stripe_customer_id) values (w, 'cus_fake');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 5: client inserted billing'; end if;

  denied := false;
  begin
    update public.workspace_billing set status = 'active' where workspace_id = w;
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 6: client updated billing'; end if;

  denied := false;
  begin
    perform 1 from public.stripe_events;
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 7: client can read stripe_events'; end if;

  denied := false;
  begin
    update public.workspaces set plan = 'pro' where id = w;
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 8: owner changed the plan directly'; end if;

  -- ---------- plan limit on boards ----------
  insert into public.boards (workspace_id, name) values (w, 'B1'), (w, 'B2'), (w, 'B3');

  denied := false;
  begin
    insert into public.boards (workspace_id, name) values (w, 'B4');
  exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'FAIL 9: Free workspace exceeded the board limit'; end if;
  reset role;

  -- ---------- the server role can upgrade the plan ----------
  set local role service_role;
  insert into public.stripe_events (id, type) values ('evt_test', 'test');
  update public.workspaces set plan = 'pro' where id = w;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 10: service role could not change the plan'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.boards (workspace_id, name) values (w, 'B4');
  reset role;

  raise exception 'OK: all billing RLS checks passed (changes rolled back)';
end $$;