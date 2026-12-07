-- Local Supabase grants broad privileges on new tables by default; the cloud
-- project does not. Reset privileges explicitly so both behave the same.
revoke all on public.profiles from anon, authenticated;
revoke all on public.workspaces from anon, authenticated;
revoke all on public.workspace_members from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;

grant select, delete on public.workspaces to authenticated;
grant update (name) on public.workspaces to authenticated;

grant select, delete on public.workspace_members to authenticated;
grant update (role) on public.workspace_members to authenticated;