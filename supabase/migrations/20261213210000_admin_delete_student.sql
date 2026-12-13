-- The super admin can permanently delete a student's account and all of the
-- student's attendance records (for example a test account, or a POPIA
-- request to erase personal information). Staff accounts can't be deleted
-- here: remove their staff roles first. The deletion itself is audited.
--
-- Returns the paths of the student's signature images so the app can remove
-- them through the Storage API (Supabase doesn't allow deleting storage rows
-- from SQL).

create function public.admin_delete_student(p_user_id uuid, p_reason text default null)
returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_paths text[];
  v_entries integer;
begin
  perform private.require_super_admin();
  if p_user_id = auth.uid() then
    raise exception 'You can''t delete your own account.' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles where id = p_user_id;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.user_roles where user_id = p_user_id and role <> 'student') then
    raise exception 'This account has staff roles. Remove them before deleting it.' using errcode = '42501';
  end if;

  select coalesce(array_agg(signature_path) filter (where signature_path is not null), '{}')
    into v_paths
    from public.attendance_entries where student_id = p_user_id;
  select count(*) into v_entries from public.attendance_entries where student_id = p_user_id;

  delete from public.attendance_corrections
   where entry_id in (select id from public.attendance_entries where student_id = p_user_id);
  delete from public.attendance_entries where student_id = p_user_id;
  delete from public.location_checks where student_id = p_user_id;
  delete from public.code_attempts where student_id = p_user_id;
  delete from public.class_memberships where student_id = p_user_id;
  delete from public.user_roles where user_id = p_user_id;
  -- keep the audit trail, but without a link to the deleted person
  update public.audit_logs set actor_id = null where actor_id = p_user_id;
  delete from public.profiles where id = p_user_id;
  delete from auth.users where id = p_user_id;

  perform private.write_audit('delete_student', 'profiles', p_user_id::text,
    jsonb_build_object('employee_number', v_profile.employee_number,
                       'entries_deleted', v_entries),
    null, coalesce(p_reason, 'Deleted by super admin'));
  return v_paths;
end;
$$;

revoke all on function public.admin_delete_student(uuid, text) from public, anon;
grant execute on function public.admin_delete_student(uuid, text) to authenticated;

-- lets the super admin remove a deleted student's signature images
create policy "signatures: super admin delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'signatures' and private.is_super_admin());
