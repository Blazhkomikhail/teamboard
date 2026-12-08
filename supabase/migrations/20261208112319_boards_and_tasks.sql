-- Boards and tasks for the Kanban view.

create table public.boards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Target of the composite foreign key from tasks.
  unique (id, workspace_id)
);

create index boards_workspace_id_idx on public.boards (workspace_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  board_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 5000),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  position double precision not null default 0,
  assignee_id uuid,
  due_date date,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A task can only point to a board of its own workspace.
  foreign key (board_id, workspace_id)
    references public.boards (id, workspace_id) on delete cascade,
  -- An assignee must be a member of the same workspace.
  foreign key (workspace_id, assignee_id)
    references public.workspace_members (workspace_id, user_id)
    on delete set null (assignee_id)
);

create index tasks_board_status_position_idx on public.tasks (board_id, status, position);
create index tasks_workspace_assignee_idx on public.tasks (workspace_id, assignee_id);

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end $$;

revoke execute on function public.set_updated_at() from public, anon, authenticated;

create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

alter table public.boards enable row level security;
alter table public.tasks enable row level security;

-- Explicit grants only (the cloud project has no auto-grants).
revoke all on public.boards from anon, authenticated;
revoke all on public.tasks from anon, authenticated;

grant select, delete on public.boards to authenticated;
grant insert (workspace_id, name) on public.boards to authenticated;
grant update (name) on public.boards to authenticated;

grant select, delete on public.tasks to authenticated;
grant insert (workspace_id, board_id, title, description, status, position, assignee_id, due_date)
  on public.tasks to authenticated;
grant update (title, description, status, position, assignee_id, due_date)
  on public.tasks to authenticated;

-- boards: everyone in the workspace reads, owners and admins manage.
create policy "Members can read boards"
  on public.boards for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "Owners and admins can create boards"
  on public.boards for insert to authenticated
  with check (public.has_workspace_role(workspace_id, array['owner', 'admin']));

create policy "Owners and admins can rename boards"
  on public.boards for update to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']))
  with check (public.has_workspace_role(workspace_id, array['owner', 'admin']));

create policy "Owners and admins can delete boards"
  on public.boards for delete to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']));

-- tasks: members read and write, authors and owners/admins delete.
create policy "Members can read tasks"
  on public.tasks for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "Members can create tasks"
  on public.tasks for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "Members can update tasks"
  on public.tasks for update to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

create policy "Authors and admins can delete tasks"
  on public.tasks for delete to authenticated
  using (
    created_by = (select auth.uid())
    or public.has_workspace_role(workspace_id, array['owner', 'admin'])
  );