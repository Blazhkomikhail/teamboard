-- Private bucket for task attachments.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'task-attachments',
  'task-attachments',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Object path: <workspace_id>/<task_id>/<file name>

create policy "Members can read task attachments"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'task-attachments'
    and public.is_workspace_member(((storage.foldername(name))[1])::uuid)
  );

create policy "Members can upload task attachments"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'task-attachments'
    and exists (
      select 1 from public.tasks t
      where t.id = ((storage.foldername(name))[2])::uuid
        and t.workspace_id = ((storage.foldername(name))[1])::uuid
        and public.is_workspace_member(t.workspace_id)
    )
  );

create policy "Uploaders and admins can delete task attachments"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'task-attachments'
    and (
      owner_id = (select auth.uid())::text
      or public.has_workspace_role(
           ((storage.foldername(name))[1])::uuid, array['owner', 'admin'])
    )
  );