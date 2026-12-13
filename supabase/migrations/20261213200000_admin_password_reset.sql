-- The super admin can give a student (or a non-admin staff member) a
-- temporary password, because TCM sends no email. The person must choose
-- their own password at their next sign-in, and their other sessions are
-- signed out. The password itself is never written to the audit log.

alter table public.profiles
  add column must_change_password boolean not null default false;

create function public.admin_set_temporary_password(
  p_user_id uuid, p_password text, p_reason text default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_super_admin();
  if p_user_id = auth.uid() then
    raise exception 'Change your own password from your profile instead.' using errcode = '42501';
  end if;
  if exists (select 1 from public.user_roles where user_id = p_user_id and role = 'super_admin') then
    raise exception 'Another super administrator must reset their own password.' using errcode = '42501';
  end if;
  if p_password is null or length(p_password) < 10
     or p_password !~ '[A-Za-z]' or p_password !~ '[0-9]' then
    raise exception 'The temporary password must be at least 10 characters, with letters and numbers.'
      using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;

  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_user_id;
  -- sign the account out everywhere else
  delete from auth.sessions where user_id = p_user_id;
  update public.profiles set must_change_password = true where id = p_user_id;

  perform private.write_audit('set_temporary_password', 'profiles', p_user_id::text,
    null, null, coalesce(p_reason, 'Password reset by super admin'));
end;
$$;

-- the person clears the flag after choosing their own password
create function public.password_changed() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set must_change_password = false where id = auth.uid();
$$;

revoke all on function
  public.admin_set_temporary_password(uuid, text, text),
  public.password_changed()
  from public, anon;
grant execute on function
  public.admin_set_temporary_password(uuid, text, text),
  public.password_changed()
  to authenticated;
