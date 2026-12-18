-- 027: Request access with an account that already exists.
--
-- Supabase Auth on this instance is shared by several projects. Someone whose auth account was
-- created elsewhere (or before taskapp.handle_new_user existed) gets "User already registered"
-- when signing up here, and handle_new_user never ran for them: no profile, no sign-up request.
-- After logging in with their existing password they call this function, which does for them
-- exactly what handle_new_user does for a brand-new account.
--
-- Safe to run more than once. Run in the Supabase SQL Editor.

create or replace function taskapp.request_access(
  p_name text,
  p_job_title text default '',
  p_phone text default '',
  p_message text default ''
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_invited boolean;
begin
  if v_uid is null then
    raise exception 'Log in first.' using errcode = '42501';
  end if;

  -- Already in Task Manager (pending, approved or rejected): nothing to do.
  if exists (select 1 from taskapp.profiles p where p.id = v_uid) then
    return;
  end if;

  select u.email into v_email from auth.users u where u.id = v_uid;
  v_name := coalesce(nullif(trim(p_name), ''), split_part(coalesce(v_email, ''), '@', 1));
  v_invited := exists (
    select 1 from taskapp.invitations i
    where i.email = lower(coalesce(v_email, '')) and i.status = 'pending' and i.expires_at > now());

  insert into taskapp.profiles (id, name, email, approval_status)
  values (v_uid, left(v_name, 120), v_email, 'pending')
  on conflict (id) do nothing;

  -- Invited people are approved when they accept the invite, so no request (as in handle_new_user).
  if not v_invited then
    insert into taskapp.signup_requests (user_id, name, email, job_title, phone, message)
    values (
      v_uid,
      left(v_name, 120),
      coalesce(v_email, ''),
      left(coalesce(p_job_title, ''), 120),
      left(coalesce(p_phone, ''), 40),
      left(coalesce(p_message, ''), 1000)
    )
    on conflict (user_id) do nothing;
  end if;
end;
$function$;

revoke all on function taskapp.request_access(text, text, text, text) from public, anon;
grant execute on function taskapp.request_access(text, text, text, text) to authenticated;

-- Let the API see the new function right away.
notify pgrst, 'reload schema';
