-- Owners remove any non-owner; admins remove only plain members;
-- anyone (except the owner) can remove themselves.
drop policy "Admins can remove members and members can leave"
  on public.workspace_members;

create policy "Owners and admins remove members, members can leave"
  on public.workspace_members
  for delete to authenticated
  using (
    role <> 'owner'
    and (
      user_id = (select auth.uid())
      or public.has_workspace_role(workspace_id, array['owner'])
      or (role = 'member' and public.has_workspace_role(workspace_id, array['admin']))
    )
  );