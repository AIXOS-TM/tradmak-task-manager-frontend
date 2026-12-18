-- 028: The website admin can delete any organization (Admin → Settings → Danger zone).
--
-- Until now only an organization's owner could delete it. This adds a second delete policy;
-- Postgres combines policies with OR, so owners keep their access and the website admin
-- (taskapp.is_site_admin(), migration 026) gets it too. Deleting an organization removes its
-- projects, tasks, meetings and history through the existing foreign keys, exactly as when
-- the owner deletes it.
--
-- Safe to run more than once. Run in the Supabase SQL Editor.

drop policy if exists workspaces_delete_site_admin on taskapp.workspaces;

create policy workspaces_delete_site_admin
  on taskapp.workspaces
  for delete
  to authenticated
  using (taskapp.is_site_admin());
