-- Workspaces and their members. The owner is the member with role 'owner'.

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  plan text not null default 'free' check (plan in ('free', 'pro')),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- The primary key covers lookups by workspace; this one covers lookups by user.
create index workspace_members_user_id_idx on public.workspace_members (user_id);

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;

-- Helper functions used by policies. security definer lets them read
-- workspace_members without triggering its own RLS (avoids recursion).
create function public.is_workspace_member(_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = _workspace_id
      and m.user_id = (select auth.uid())
  );
$$;

create function public.has_workspace_role(_workspace_id uuid, _roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = _workspace_id
      and m.user_id = (select auth.uid())
      and m.role = any (_roles)
  );
$$;

-- Creates a workspace and makes the caller its owner, in one transaction.
create function public.create_workspace(_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := (select auth.uid());
  _id uuid;
begin
  if _uid is null then
    raise exception 'not authenticated';
  end if;

  insert into public.workspaces (name) values (_name) returning id into _id;
  insert into public.workspace_members (workspace_id, user_id, role)
  values (_id, _uid, 'owner');

  return _id;
end;
$$;

-- Only signed-in users may call these functions.
revoke execute on function public.is_workspace_member(uuid) from public, anon;
revoke execute on function public.has_workspace_role(uuid, text[]) from public, anon;
revoke execute on function public.create_workspace(text) from public, anon;
grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.has_workspace_role(uuid, text[]) to authenticated;
grant execute on function public.create_workspace(text) to authenticated;

-- Table privileges (explicit, column-level where it matters).
grant select, delete on public.workspaces to authenticated;
grant update (name) on public.workspaces to authenticated;
grant select, delete on public.workspace_members to authenticated;
grant update (role) on public.workspace_members to authenticated;

-- workspaces policies
create policy "Members can read their workspaces"
  on public.workspaces for select to authenticated
  using (public.is_workspace_member(id));

create policy "Owners can rename their workspaces"
  on public.workspaces for update to authenticated
  using (public.has_workspace_role(id, array['owner']))
  with check (public.has_workspace_role(id, array['owner']));

create policy "Owners can delete their workspaces"
  on public.workspaces for delete to authenticated
  using (public.has_workspace_role(id, array['owner']));

-- workspace_members policies
create policy "Members can read members of their workspaces"
  on public.workspace_members for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "Owners can change roles of other members"
  on public.workspace_members for update to authenticated
  using (
    public.has_workspace_role(workspace_id, array['owner'])
    and role <> 'owner'
  )
  with check (role in ('admin', 'member'));

create policy "Admins can remove members and members can leave"
  on public.workspace_members for delete to authenticated
  using (
    role <> 'owner'
    and (
      user_id = (select auth.uid())
      or public.has_workspace_role(workspace_id, array['owner', 'admin'])
    )
  );