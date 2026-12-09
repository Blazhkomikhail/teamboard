-- Stripe billing state. Written only by the server (service role).
create table public.workspace_billing (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  stripe_customer_id text not null unique,
  stripe_subscription_id text unique,
  status text,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.workspace_billing enable row level security;
revoke all on public.workspace_billing from anon, authenticated;

-- Owners may read the status only; Stripe ids stay server-side.
grant select (workspace_id, status, current_period_end)
  on public.workspace_billing to authenticated;

create policy "Owners can read billing status"
  on public.workspace_billing for select to authenticated
  using (public.has_workspace_role(workspace_id, array['owner']));

-- Webhook idempotency log. No policies: only the service role touches it.
create table public.stripe_events (
  id text primary key,
  type text not null,
  processed_at timestamptz not null default now()
);

alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from anon, authenticated;

-- Explicit grants for the server-side role (no auto-grants in the cloud project).
grant select, insert, update, delete on public.workspace_billing to service_role;
grant select, insert on public.stripe_events to service_role;
grant select, update on public.workspaces to service_role;

-- Plan limit: Free workspaces can have at most 3 boards.
create function public.workspace_board_limit_ok(_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select w.plan from public.workspaces w where w.id = _workspace_id), 'free') = 'pro'
    or (select count(*) from public.boards b where b.workspace_id = _workspace_id) < 3;
$$;

revoke execute on function public.workspace_board_limit_ok(uuid) from public, anon;
grant execute on function public.workspace_board_limit_ok(uuid) to authenticated;

drop policy "Owners and admins can create boards" on public.boards;
create policy "Owners and admins can create boards within the plan limit"
  on public.boards for insert to authenticated
  with check (
    public.has_workspace_role(workspace_id, array['owner', 'admin'])
    and public.workspace_board_limit_ok(workspace_id)
  );