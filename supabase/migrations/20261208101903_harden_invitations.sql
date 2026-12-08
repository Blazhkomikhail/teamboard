-- 1 + 2a. accept_invitation: require a confirmed email, no anonymous users,
-- one generic error message, and the inviter must still be allowed to invite.
create or replace function public.accept_invitation(_token uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := (select auth.uid());
  _email text;
  _confirmed timestamptz;
  _inv public.invitations;
begin
  if _uid is null then
    raise exception 'not authenticated';
  end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'anonymous users cannot accept invitations';
  end if;

  select u.email, u.email_confirmed_at into _email, _confirmed
  from auth.users u where u.id = _uid;
  if _email is null or _confirmed is null then
    raise exception 'a confirmed email is required';
  end if;

  select * into _inv from public.invitations
  where token = _token and accepted_at is null and expires_at > now()
  for update;
  if not found or lower(_inv.email) is distinct from lower(_email) then
    raise exception 'invitation not found or expired';
  end if;

  -- The inviter must still hold a role that allows issuing this invitation.
  if not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = _inv.workspace_id
      and m.user_id = _inv.invited_by
      and (m.role = 'owner' or (m.role = 'admin' and _inv.role = 'member'))
  ) then
    raise exception 'invitation not found or expired';
  end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (_inv.workspace_id, _uid, _inv.role)
  on conflict (workspace_id, user_id) do nothing;

  update public.invitations set accepted_at = now() where id = _inv.id;
  return _inv.workspace_id;
end $$;

-- 2b. A removed member's pending invitations are deleted with them.
create function public.drop_pending_invites_on_member_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.invitations i
  using auth.users u
  where u.id = old.user_id
    and i.workspace_id = old.workspace_id
    and i.accepted_at is null
    and i.email = lower(u.email);
  return old;
end $$;

revoke execute on function public.drop_pending_invites_on_member_delete()
  from public, anon, authenticated;

create trigger on_member_deleted
  after delete on public.workspace_members
  for each row execute function public.drop_pending_invites_on_member_delete();

-- 3. Admins only see and revoke "member" invitations; owners see all.
drop policy "Owners and admins can read invitations" on public.invitations;
create policy "Owners read all, admins read member invitations"
  on public.invitations for select to authenticated
  using (
    public.has_workspace_role(workspace_id, array['owner'])
    or (role = 'member' and public.has_workspace_role(workspace_id, array['admin']))
  );

drop policy "Owners and admins can revoke invitations" on public.invitations;
create policy "Owners revoke all, admins revoke member invitations"
  on public.invitations for delete to authenticated
  using (
    public.has_workspace_role(workspace_id, array['owner'])
    or (role = 'member' and public.has_workspace_role(workspace_id, array['admin']))
  );

-- 4 (partial). Bound the display name length.
alter table public.profiles
  add constraint profiles_display_name_len check (char_length(display_name) <= 80);

-- 6. Expired pending invitations no longer block re-inviting the same email.
create function public.purge_expired_invitation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.invitations
  where workspace_id = new.workspace_id
    and email = new.email
    and accepted_at is null
    and expires_at < now();
  return new;
end $$;

revoke execute on function public.purge_expired_invitation()
  from public, anon, authenticated;

create trigger invitations_purge_expired
  before insert on public.invitations
  for each row execute function public.purge_expired_invitation();