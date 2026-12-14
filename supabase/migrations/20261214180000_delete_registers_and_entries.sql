-- The super admin can delete a register (attendance session) or a single
-- attendance record that was captured by mistake.
--
-- Deleting is a soft delete: the rows stay in the database, marked with who
-- deleted them, when and why, and Row Level Security hides them from every
-- page, history view and export. The super admin can see deleted items and
-- restore them. Every delete and restore is written to the audit log.

alter table public.attendance_sessions
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles (id) on delete restrict,
  add column delete_reason text check (length(delete_reason) <= 500);

alter table public.attendance_entries
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles (id) on delete restrict,
  add column delete_reason text check (length(delete_reason) <= 500);

create index attendance_sessions_deleted on public.attendance_sessions (deleted_at)
  where deleted_at is not null;
create index attendance_entries_deleted on public.attendance_entries (deleted_at)
  where deleted_at is not null;

-- true while the register has not been deleted
create function private.session_live(p_session_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.attendance_sessions
    where id = p_session_id and deleted_at is null
  );
$$;
revoke all on function private.session_live(uuid) from public, anon;
grant execute on function private.session_live(uuid) to authenticated;

-- ---------- Hide deleted rows everywhere ----------

drop policy "sessions: class staff read" on public.attendance_sessions;
drop policy "sessions: students read own class" on public.attendance_sessions;
create policy "sessions: class staff read" on public.attendance_sessions
  for select to authenticated
  using (deleted_at is null and private.can_view_class(class_id));
create policy "sessions: students read own class" on public.attendance_sessions
  for select to authenticated
  using (deleted_at is null and class_id = private.current_class((select auth.uid())));

drop policy "entries: read own" on public.attendance_entries;
drop policy "entries: class staff read" on public.attendance_entries;
create policy "entries: read own" on public.attendance_entries
  for select to authenticated
  using (deleted_at is null and student_id = (select auth.uid())
         and private.session_live(session_id));
create policy "entries: class staff read" on public.attendance_entries
  for select to authenticated
  using (deleted_at is null and private.can_view_class(class_id)
         and private.session_live(session_id));

-- ---------- Delete and restore a register ----------

create function public.admin_delete_session(p_session_id uuid, p_reason text)
returns public.attendance_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_before public.attendance_sessions%rowtype;
  v_after public.attendance_sessions%rowtype;
  v_entries integer;
begin
  perform private.require_super_admin();
  if p_reason is null or length(trim(p_reason)) < 5 then
    raise exception 'A reason of at least 5 characters is required.' using errcode = '22023';
  end if;
  select * into v_before from public.attendance_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Register not found.' using errcode = 'P0002';
  end if;
  if v_before.deleted_at is not null then
    raise exception 'This register is already deleted.' using errcode = '22023';
  end if;
  select count(*) into v_entries from public.attendance_entries
   where session_id = p_session_id and deleted_at is null;

  -- an open register is closed as it is deleted (nobody is marked absent)
  update public.attendance_sessions
     set status = 'closed',
         closed_at = coalesce(closed_at, now()),
         closed_by = case when closed_at is null then auth.uid() else closed_by end,
         deleted_at = now(),
         deleted_by = auth.uid(),
         delete_reason = trim(p_reason)
   where id = p_session_id
  returning * into v_after;

  perform private.write_audit('delete_session', 'attendance_sessions', p_session_id::text,
    to_jsonb(v_before) || jsonb_build_object('records', v_entries),
    jsonb_build_object('deleted_at', v_after.deleted_at), trim(p_reason));
  return v_after;
end;
$$;

create function public.admin_restore_session(p_session_id uuid, p_reason text default null)
returns public.attendance_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_before public.attendance_sessions%rowtype;
  v_after public.attendance_sessions%rowtype;
begin
  perform private.require_super_admin();
  select * into v_before from public.attendance_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Register not found.' using errcode = 'P0002';
  end if;
  if v_before.deleted_at is null then
    raise exception 'This register is not deleted.' using errcode = '22023';
  end if;
  update public.attendance_sessions
     set deleted_at = null, deleted_by = null, delete_reason = null
   where id = p_session_id
  returning * into v_after;
  perform private.write_audit('restore_session', 'attendance_sessions', p_session_id::text,
    jsonb_build_object('deleted_at', v_before.deleted_at, 'delete_reason', v_before.delete_reason),
    null, coalesce(nullif(trim(p_reason), ''), 'Restored by super admin'));
  return v_after;
end;
$$;

-- ---------- Delete and restore one attendance record ----------

create function public.admin_delete_entry(p_entry_id uuid, p_reason text)
returns public.attendance_entries
language plpgsql security definer set search_path = '' as $$
declare
  v_before public.attendance_entries%rowtype;
  v_after public.attendance_entries%rowtype;
  v_session public.attendance_sessions%rowtype;
begin
  perform private.require_super_admin();
  if p_reason is null or length(trim(p_reason)) < 5 then
    raise exception 'A reason of at least 5 characters is required.' using errcode = '22023';
  end if;
  select * into v_before from public.attendance_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Record not found.' using errcode = 'P0002';
  end if;
  if v_before.deleted_at is not null then
    raise exception 'This record is already deleted.' using errcode = '22023';
  end if;
  select * into v_session from public.attendance_sessions where id = v_before.session_id;
  if v_session.status = 'open' then
    raise exception 'Close the register before deleting a record from it.' using errcode = '22023';
  end if;
  update public.attendance_entries
     set deleted_at = now(), deleted_by = auth.uid(), delete_reason = trim(p_reason)
   where id = p_entry_id
  returning * into v_after;
  perform private.write_audit('delete_entry', 'attendance_entries', p_entry_id::text,
    to_jsonb(v_before), jsonb_build_object('deleted_at', v_after.deleted_at), trim(p_reason));
  return v_after;
end;
$$;

create function public.admin_restore_entry(p_entry_id uuid, p_reason text default null)
returns public.attendance_entries
language plpgsql security definer set search_path = '' as $$
declare
  v_before public.attendance_entries%rowtype;
  v_after public.attendance_entries%rowtype;
begin
  perform private.require_super_admin();
  select * into v_before from public.attendance_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Record not found.' using errcode = 'P0002';
  end if;
  if v_before.deleted_at is null then
    raise exception 'This record is not deleted.' using errcode = '22023';
  end if;
  update public.attendance_entries
     set deleted_at = null, deleted_by = null, delete_reason = null
   where id = p_entry_id
  returning * into v_after;
  perform private.write_audit('restore_entry', 'attendance_entries', p_entry_id::text,
    jsonb_build_object('deleted_at', v_before.deleted_at, 'delete_reason', v_before.delete_reason),
    null, coalesce(nullif(trim(p_reason), ''), 'Restored by super admin'));
  return v_after;
end;
$$;

-- ---------- What has been deleted (super admin only) ----------
-- Deleted registers, and single records deleted from registers that still
-- exist. Records inside a deleted register come back with the register.

create function public.admin_list_deleted()
returns table (
  kind text,
  id uuid,
  session_id uuid,
  class_id uuid,
  session_date date,
  label text,
  student_name text,
  employee_number text,
  status public.entry_status,
  records integer,
  deleted_at timestamptz,
  deleted_by_name text,
  delete_reason text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_super_admin();
  return query
    select 'register'::text, s.id, s.id, s.class_id, s.session_date, s.label,
           null::text, null::text, null::public.entry_status,
           (select count(*)::integer from public.attendance_entries e
             where e.session_id = s.id and e.deleted_at is null),
           s.deleted_at,
           coalesce(nullif(trim(p.first_name || ' ' || p.surname), ''), p.email),
           s.delete_reason
      from public.attendance_sessions s
      left join public.profiles p on p.id = s.deleted_by
     where s.deleted_at is not null
    union all
    select 'record'::text, e.id, e.session_id, e.class_id, s.session_date, s.label,
           trim(e.first_name_snapshot || ' ' || e.surname_snapshot), e.employee_number_snapshot,
           e.status, null::integer,
           e.deleted_at,
           coalesce(nullif(trim(p.first_name || ' ' || p.surname), ''), p.email),
           e.delete_reason
      from public.attendance_entries e
      join public.attendance_sessions s on s.id = e.session_id
      left join public.profiles p on p.id = e.deleted_by
     where e.deleted_at is not null and s.deleted_at is null
    order by 11 desc;
end;
$$;

-- ---------- Corrections can't touch deleted rows ----------

create or replace function public.correct_entry(
  p_session_id uuid,
  p_student_id uuid,
  p_new_status public.entry_status,
  p_reason text
) returns public.attendance_entries
language plpgsql security definer set search_path = '' as $$
declare
  v_session public.attendance_sessions%rowtype;
  v_entry public.attendance_entries%rowtype;
  v_before jsonb;
  v_profile public.profiles%rowtype;
begin
  select * into v_session from public.attendance_sessions where id = p_session_id;
  if not found then
    raise exception 'Register not found.' using errcode = 'P0002';
  end if;
  if not private.can_manage_class(v_session.class_id) then
    raise exception 'You cannot correct this register.' using errcode = '42501';
  end if;
  if v_session.deleted_at is not null then
    raise exception 'This register was deleted. Restore it before correcting it.' using errcode = '22023';
  end if;
  if p_reason is null or length(trim(p_reason)) < 5 then
    raise exception 'A reason of at least 5 characters is required.' using errcode = '22023';
  end if;

  select * into v_entry from public.attendance_entries
   where session_id = p_session_id and student_id = p_student_id for update;

  if found then
    if v_entry.deleted_at is not null then
      raise exception 'This record was deleted. Restore it before correcting it.' using errcode = '22023';
    end if;
    if p_new_status = 'signed' and v_entry.signature_path is null then
      raise exception 'Cannot mark as signed: this student has no captured signature.'
        using errcode = '22023';
    end if;
    v_before := to_jsonb(v_entry);
    update public.attendance_entries set status = p_new_status
     where id = v_entry.id returning * into v_entry;
    insert into public.attendance_corrections
      (entry_id, class_id, old_status, new_status, reason, corrected_by)
    values (v_entry.id, v_entry.class_id, (v_before ->> 'status')::public.entry_status,
            p_new_status, trim(p_reason), auth.uid());
  else
    if p_new_status = 'signed' then
      raise exception 'Cannot mark as signed: this student has no captured signature.'
        using errcode = '22023';
    end if;
    select * into v_profile from public.profiles where id = p_student_id;
    if not found or private.current_class(p_student_id) is distinct from v_session.class_id then
      raise exception 'That student is not in this class.' using errcode = '22023';
    end if;
    insert into public.attendance_entries (
      session_id, class_id, student_id, status,
      first_name_snapshot, surname_snapshot, employee_number_snapshot, created_via)
    values (p_session_id, v_session.class_id, p_student_id, p_new_status,
            v_profile.first_name, v_profile.surname, v_profile.employee_number, 'correction')
    returning * into v_entry;
    insert into public.attendance_corrections
      (entry_id, class_id, old_status, new_status, reason, corrected_by)
    values (v_entry.id, v_entry.class_id, null, p_new_status, trim(p_reason), auth.uid());
  end if;

  perform private.write_audit('correct_entry', 'attendance_entries', v_entry.id::text,
    v_before, to_jsonb(v_entry), trim(p_reason));
  return v_entry;
end;
$$;

revoke all on function
  public.admin_delete_session(uuid, text), public.admin_restore_session(uuid, text),
  public.admin_delete_entry(uuid, text), public.admin_restore_entry(uuid, text),
  public.admin_list_deleted()
  from public, anon;
grant execute on function
  public.admin_delete_session(uuid, text), public.admin_restore_session(uuid, text),
  public.admin_delete_entry(uuid, text), public.admin_restore_entry(uuid, text),
  public.admin_list_deleted()
  to authenticated;
