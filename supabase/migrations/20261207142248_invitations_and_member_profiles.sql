-- Invitations: owners/admins invite people by email; the invitee accepts with a token.

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 254),
  role text not null check (role in ('admin', 'member')),
  token uuid not null unique default gen_random_uuid(),
  invited_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create index invitations_workspace_id_idx on public.invitations (workspace_id);
create unique index invitations_pending_unique
  on public.invitations (workspace_id, email) where accepted_at is null;

alter table public.invitations enable row level security;

revoke all on public.invitations from anon, authenticated;
grant select, delete on public.invitations to authenticated;
grant insert (workspace_id, email, role) on public.invitations to authenticated;

create policy "Owners and admins can read invitations"
  on public.invitations for select to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']));

create policy "Owners invite anyone, admins invite members"
  on public.invitations for insert to authenticated
  with check (
    public.has_workspace_role(workspace_id, array['owner'])
    or (public.has_workspace_role(workspace_id, array['admin']) and role = 'member')
  );

create policy "Owners and admins can revoke invitations"
  on public.invitations for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']));

-- Accepting an invitation: the only way to join a workspace you were invited to.
create function public.accept_invitation(_token uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := (select auth.uid());
  _email text;
  _inv public.invitations;
begin
  if _uid is null then
    raise exception 'not authenticated';
  end if;

  select email into _email from auth.users where id = _uid;

  select * into _inv
  from public.invitations
  where token = _token and accepted_at is null and expires_at > now()
  for update;

  if not found then
    raise exception 'invitation not found or expired';
  end if;

  if lower(_inv.email) <> lower(_email) then
    raise exception 'invitation was sent to a different email';
  end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (_inv.workspace_id, _uid, _inv.role)
  on conflict (workspace_id, user_id) do nothing;

  update public.invitations set accepted_at = now() where id = _inv.id;

  return _inv.workspace_id;
end;
$$;

revoke execute on function public.accept_invitation(uuid) from public, anon;
grant execute on function public.accept_invitation(uuid) to authenticated;

-- Profiles of people who share a workspace with me.
create function public.shares_workspace_with(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members a
    join public.workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = (select auth.uid())
      and b.user_id = _user_id
  );
$$;

revoke execute on function public.shares_workspace_with(uuid) from public, anon;
grant execute on function public.shares_workspace_with(uuid) to authenticated;

create policy "Members can read profiles of their workspace mates"
  on public.profiles for select to authenticated
  using (public.shares_workspace_with(id));

-- Make sure every existing user has a profile before adding the foreign key.
insert into public.profiles (id, display_name)
select id, split_part(email, '@', 1) from auth.users
on conflict (id) do nothing;

-- Lets PostgREST embed profiles when selecting workspace_members.
alter table public.workspace_members
  add constraint workspace_members_user_id_profiles_fkey
  foreign key (user_id) references public.profiles (id) on delete cascade;