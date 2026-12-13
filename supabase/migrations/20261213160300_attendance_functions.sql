-- Every write in the app goes through one of these functions. Each checks the
-- caller's permission itself, uses server time, and writes an audit row for
-- privileged actions in the same transaction.

-- ---------- New account → profile + student role ----------

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_require_approval boolean := coalesce(
    (select require_approval from public.system_settings), true);
begin
  insert into public.profiles (id, first_name, surname, employee_number, cellphone, email, status)
  values (
    new.id,
    left(trim(coalesce(v_meta ->> 'first_name', '')), 100),
    left(trim(coalesce(v_meta ->> 'surname', '')), 100),
    nullif(trim(v_meta ->> 'employee_number'), ''),
    nullif(regexp_replace(coalesce(v_meta ->> 'cellphone', ''), '[\s()-]', '', 'g'), ''),
    lower(new.email),
    case when v_require_approval then 'pending' else 'active' end::public.account_status
  );
  insert into public.user_roles (user_id, role) values (new.id, 'student');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Run once from the SQL editor (as postgres) to make the first super admin
-- out of an existing account. Not reachable through the API.
create function private.bootstrap_super_admin(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user auth.users%rowtype;
begin
  select * into v_user from auth.users where lower(email) = lower(p_email);
  if not found then
    raise exception 'No auth user with email %', p_email;
  end if;
  insert into public.profiles (id, email, status)
  values (v_user.id, lower(v_user.email), 'active')
  on conflict (id) do update set status = 'active';
  insert into public.user_roles (user_id, role)
  values (v_user.id, 'super_admin') on conflict do nothing;
  insert into public.audit_logs (actor_id, action, target_table, target_id, reason)
  values (null, 'bootstrap_super_admin', 'profiles', v_user.id::text, 'initial setup');
end;
$$;

-- ---------- Distance ----------

create function private.distance_m(
  lat1 double precision, lng1 double precision,
  lat2 double precision, lng2 double precision
) returns double precision
language sql immutable set search_path = '' as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

-- ---------- Student signs the open register ----------
-- Location failures return ok=false (so the attempt stays logged); other
-- failures raise. The signature PNG must already be uploaded to
-- signatures/{session_id}/{student_id}.png.

create function public.sign_attendance(
  p_session_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m double precision
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_session public.attendance_sessions%rowtype;
  v_settings public.system_settings%rowtype;
  v_distance double precision;
  v_result public.location_result;
  v_check_id uuid;
  v_path text;
  v_entry public.attendance_entries%rowtype;
  v_class_name text;
begin
  if v_uid is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or not exists (
    select 1 from public.user_roles where user_id = v_uid and role = 'student'
  ) then
    raise exception 'Only student accounts can sign a register.' using errcode = '42501';
  end if;
  if v_profile.status <> 'active' then
    raise exception 'Your account is not active yet. Ask an administrator to approve it.'
      using errcode = '42501';
  end if;

  -- lock the session so a close and a sign cannot interleave
  select * into v_session from public.attendance_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Register not found.' using errcode = 'P0002';
  end if;
  if v_session.status <> 'open' then
    raise exception 'This register is closed.' using errcode = '42501';
  end if;
  if private.current_class(v_uid) is distinct from v_session.class_id then
    raise exception 'This register is not for your class.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.attendance_entries where session_id = p_session_id and student_id = v_uid
  ) then
    raise exception 'You have already signed this register.' using errcode = '23505';
  end if;

  v_path := p_session_id::text || '/' || v_uid::text || '.png';
  if not exists (
    select 1 from storage.objects where bucket_id = 'signatures' and name = v_path
  ) then
    raise exception 'Signature upload not found. Please sign again.' using errcode = 'P0002';
  end if;

  -- geofence
  select * into v_settings from public.system_settings;
  if v_settings.office_latitude is null or v_settings.office_longitude is null then
    v_result := 'not_configured';
  elsif p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    v_result := 'unavailable';
  elsif p_accuracy_m is null or p_accuracy_m <= 0 or p_accuracy_m > v_settings.max_accuracy_m then
    v_result := 'low_accuracy';
  else
    v_distance := private.distance_m(
      v_settings.office_latitude, v_settings.office_longitude, p_latitude, p_longitude);
    v_result := case when v_distance <= v_settings.radius_m then 'inside' else 'outside' end;
  end if;

  insert into public.location_checks
    (session_id, class_id, student_id, latitude, longitude, accuracy_m, distance_m, result)
  values
    (p_session_id, v_session.class_id, v_uid, p_latitude, p_longitude, p_accuracy_m,
     round(v_distance::numeric, 1), v_result)
  returning id into v_check_id;

  if v_result <> 'inside' then
    return jsonb_build_object(
      'ok', false,
      'code', v_result,
      'message', case v_result
        when 'not_configured' then 'The office location has not been set up yet. Tell your facilitator.'
        when 'unavailable' then 'We could not read your location. Turn on location and try again.'
        when 'low_accuracy' then format(
          'Your location is not accurate enough (%s m). Move near a window or outside and try again.',
          round(p_accuracy_m::numeric))
        else format('You are %s m from the office. You must be within %s m to sign.',
          round(v_distance::numeric), v_settings.radius_m)
      end
    );
  end if;

  insert into public.attendance_entries (
    session_id, class_id, student_id, status, signed_at, is_late,
    first_name_snapshot, surname_snapshot, employee_number_snapshot,
    signature_path, location_check_id, created_via
  ) values (
    p_session_id, v_session.class_id, v_uid, 'signed', now(),
    case when v_session.starts_at is null then null
         else now() > v_session.starts_at + make_interval(mins => v_session.grace_minutes) end,
    v_profile.first_name, v_profile.surname, v_profile.employee_number,
    v_path, v_check_id, 'student'
  ) returning * into v_entry;

  select name into v_class_name from public.classes where id = v_session.class_id;

  return jsonb_build_object(
    'ok', true,
    'entry_id', v_entry.id,
    'class', v_class_name,
    'session_date', v_session.session_date,
    'signed_at', v_entry.signed_at,
    'is_late', v_entry.is_late
  );
end;
$$;

-- ---------- Facilitator opens and closes a register ----------

create function public.open_session(
  p_class_id uuid,
  p_label text default null,
  p_starts_at timestamptz default null,
  p_grace_minutes integer default null
) returns public.attendance_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_session public.attendance_sessions%rowtype;
begin
  if not private.can_manage_class(p_class_id) then
    raise exception 'You cannot open a register for this class.' using errcode = '42501';
  end if;
  if exists (select 1 from public.attendance_sessions where class_id = p_class_id and status = 'open') then
    raise exception 'A register is already open for this class.' using errcode = '23505';
  end if;

  insert into public.attendance_sessions (class_id, label, starts_at, grace_minutes, opened_by)
  values (
    p_class_id, p_label, p_starts_at,
    coalesce(p_grace_minutes, (select default_grace_minutes from public.system_settings), 15),
    auth.uid()
  ) returning * into v_session;

  perform private.write_audit('open_session', 'attendance_sessions', v_session.id::text,
    null, to_jsonb(v_session), null);
  return v_session;
end;
$$;

-- Closing writes an 'absent' entry for every active class member who did
-- not sign, so the day's roster is fixed for exports.
create function public.close_session(p_session_id uuid) returns public.attendance_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_session public.attendance_sessions%rowtype;
begin
  select * into v_session from public.attendance_sessions where id = p_session_id for update;
  if not found then
    raise exception 'Register not found.' using errcode = 'P0002';
  end if;
  if not private.can_manage_class(v_session.class_id) then
    raise exception 'You cannot close this register.' using errcode = '42501';
  end if;
  if v_session.status <> 'open' then
    raise exception 'This register is already closed.' using errcode = '42501';
  end if;

  update public.attendance_sessions
     set status = 'closed', closed_by = auth.uid(), closed_at = now()
   where id = p_session_id
  returning * into v_session;

  insert into public.attendance_entries (
    session_id, class_id, student_id, status,
    first_name_snapshot, surname_snapshot, employee_number_snapshot, created_via)
  select v_session.id, v_session.class_id, p.id, 'absent',
         p.first_name, p.surname, p.employee_number, 'close'
    from public.class_memberships m
    join public.profiles p on p.id = m.student_id
   where m.class_id = v_session.class_id
     and m.valid_to is null
     and p.status = 'active'
     and not exists (
       select 1 from public.attendance_entries e
        where e.session_id = v_session.id and e.student_id = p.id);

  perform private.write_audit('close_session', 'attendance_sessions', v_session.id::text,
    null, to_jsonb(v_session), null);
  return v_session;
end;
$$;

-- ---------- Corrections (class facilitator or super admin) ----------
-- Staff may mark an entry absent or excused, or restore 'signed' only where
-- a real signature exists. A signature is never fabricated.

create function public.correct_entry(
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
  if p_reason is null or length(trim(p_reason)) < 5 then
    raise exception 'A reason of at least 5 characters is required.' using errcode = '22023';
  end if;

  select * into v_entry from public.attendance_entries
   where session_id = p_session_id and student_id = p_student_id for update;

  if found then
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

-- ---------- Super admin: people, roles, classes, settings ----------

create function private.require_super_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_super_admin() then
    raise exception 'Only the super administrator can do this.' using errcode = '42501';
  end if;
end;
$$;

create function public.set_account_status(
  p_user_id uuid, p_status public.account_status, p_reason text default null
) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_before public.profiles%rowtype;
  v_after public.profiles%rowtype;
begin
  perform private.require_super_admin();
  if p_user_id = auth.uid() and p_status <> 'active' then
    raise exception 'You cannot deactivate your own account.' using errcode = '42501';
  end if;
  select * into v_before from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
  update public.profiles set status = p_status where id = p_user_id returning * into v_after;
  perform private.write_audit('set_account_status', 'profiles', p_user_id::text,
    jsonb_build_object('status', v_before.status), jsonb_build_object('status', v_after.status), p_reason);
  return v_after;
end;
$$;

-- Corrects a student's name, employee number or cellphone. Past attendance
-- keeps its snapshot.
create function public.update_student_details(
  p_user_id uuid,
  p_first_name text, p_surname text, p_employee_number text, p_cellphone text,
  p_reason text
) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_before public.profiles%rowtype;
  v_after public.profiles%rowtype;
begin
  perform private.require_super_admin();
  if p_reason is null or length(trim(p_reason)) < 5 then
    raise exception 'A reason of at least 5 characters is required.' using errcode = '22023';
  end if;
  select * into v_before from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
  update public.profiles
     set first_name = trim(p_first_name), surname = trim(p_surname),
         employee_number = nullif(trim(p_employee_number), ''),
         cellphone = nullif(trim(p_cellphone), '')
   where id = p_user_id returning * into v_after;
  perform private.write_audit('update_student_details', 'profiles', p_user_id::text,
    to_jsonb(v_before), to_jsonb(v_after), trim(p_reason));
  return v_after;
end;
$$;

create function public.assign_class(
  p_student_id uuid, p_class_id uuid, p_reason text default null
) returns public.class_memberships
language plpgsql security definer set search_path = '' as $$
declare
  v_old uuid;
  v_row public.class_memberships%rowtype;
begin
  perform private.require_super_admin();
  if not exists (select 1 from public.user_roles where user_id = p_student_id and role = 'student') then
    raise exception 'That account is not a student.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.classes where id = p_class_id and active) then
    raise exception 'Class not found.' using errcode = 'P0002';
  end if;
  v_old := private.current_class(p_student_id);
  if v_old = p_class_id then
    raise exception 'The student is already in this class.' using errcode = '23505';
  end if;
  update public.class_memberships set valid_to = now()
   where student_id = p_student_id and valid_to is null;
  insert into public.class_memberships (student_id, class_id, assigned_by)
  values (p_student_id, p_class_id, auth.uid()) returning * into v_row;
  perform private.write_audit('assign_class', 'class_memberships', p_student_id::text,
    jsonb_build_object('class_id', v_old), jsonb_build_object('class_id', p_class_id), p_reason);
  return v_row;
end;
$$;

create function public.set_role(
  p_user_id uuid, p_role public.app_role, p_granted boolean, p_reason text default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_super_admin();
  if p_user_id = auth.uid() and p_role = 'super_admin' and not p_granted then
    raise exception 'You cannot remove your own super administrator role.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
  if p_granted then
    insert into public.user_roles (user_id, role, granted_by)
    values (p_user_id, p_role, auth.uid()) on conflict do nothing;
  else
    delete from public.user_roles where user_id = p_user_id and role = p_role;
  end if;
  perform private.write_audit(case when p_granted then 'grant_role' else 'revoke_role' end,
    'user_roles', p_user_id::text, null, jsonb_build_object('role', p_role), p_reason);
end;
$$;

create function public.set_facilitator_class(
  p_facilitator_id uuid, p_class_id uuid, p_granted boolean, p_reason text default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_super_admin();
  if p_granted then
    if not exists (select 1 from public.user_roles where user_id = p_facilitator_id and role = 'facilitator') then
      raise exception 'That account does not have the facilitator role.' using errcode = '22023';
    end if;
    insert into public.facilitator_class_access (facilitator_id, class_id, granted_by)
    values (p_facilitator_id, p_class_id, auth.uid()) on conflict do nothing;
  else
    delete from public.facilitator_class_access
     where facilitator_id = p_facilitator_id and class_id = p_class_id;
  end if;
  perform private.write_audit(case when p_granted then 'grant_class_access' else 'revoke_class_access' end,
    'facilitator_class_access', p_facilitator_id::text, null,
    jsonb_build_object('class_id', p_class_id), p_reason);
end;
$$;

create function public.update_settings(
  p_office_latitude double precision,
  p_office_longitude double precision,
  p_radius_m integer,
  p_max_accuracy_m integer,
  p_default_grace_minutes integer,
  p_require_approval boolean,
  p_require_staff_mfa boolean,
  p_reason text default null
) returns public.system_settings
language plpgsql security definer set search_path = '' as $$
declare
  v_before public.system_settings%rowtype;
  v_after public.system_settings%rowtype;
begin
  perform private.require_super_admin();
  select * into v_before from public.system_settings for update;
  update public.system_settings set
    office_latitude = p_office_latitude,
    office_longitude = p_office_longitude,
    radius_m = p_radius_m,
    max_accuracy_m = p_max_accuracy_m,
    default_grace_minutes = p_default_grace_minutes,
    require_approval = p_require_approval,
    require_staff_mfa = p_require_staff_mfa,
    updated_by = auth.uid(),
    updated_at = now()
  where id returning * into v_after;
  perform private.write_audit('update_settings', 'system_settings', 'singleton',
    to_jsonb(v_before), to_jsonb(v_after), p_reason);
  return v_after;
end;
$$;

-- ---------- Who may call what ----------

revoke all on function
  private.handle_new_user(), private.bootstrap_super_admin(text),
  private.distance_m(double precision, double precision, double precision, double precision),
  private.require_super_admin(), private.write_audit(text, text, text, jsonb, jsonb, text)
  from public, anon, authenticated;

revoke all on function
  public.sign_attendance(uuid, double precision, double precision, double precision),
  public.open_session(uuid, text, timestamptz, integer),
  public.close_session(uuid),
  public.correct_entry(uuid, uuid, public.entry_status, text),
  public.set_account_status(uuid, public.account_status, text),
  public.update_student_details(uuid, text, text, text, text, text),
  public.assign_class(uuid, uuid, text),
  public.set_role(uuid, public.app_role, boolean, text),
  public.set_facilitator_class(uuid, uuid, boolean, text),
  public.update_settings(double precision, double precision, integer, integer, integer, boolean, boolean, text)
  from public, anon;

grant execute on function
  public.sign_attendance(uuid, double precision, double precision, double precision),
  public.open_session(uuid, text, timestamptz, integer),
  public.close_session(uuid),
  public.correct_entry(uuid, uuid, public.entry_status, text),
  public.set_account_status(uuid, public.account_status, text),
  public.update_student_details(uuid, text, text, text, text, text),
  public.assign_class(uuid, uuid, text),
  public.set_role(uuid, public.app_role, boolean, text),
  public.set_facilitator_class(uuid, uuid, boolean, text),
  public.update_settings(double precision, double precision, integer, integer, integer, boolean, boolean, text)
  to authenticated;
