-- Publish task changes to Realtime (RLS still applies to subscribers).
alter publication supabase_realtime add table public.tasks;