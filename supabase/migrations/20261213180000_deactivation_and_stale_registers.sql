-- 1. Deactivated (or pending) accounts lose every staff power.
-- 2. A register belongs to one day: it cannot be signed after that day,
--    opening a new register closes a forgotten one, and a nightly job
--    closes any register still open at 23:59 South African time.

-- ---------- 1. Staff powers need an active account ----------

create or replace function private.has_role(p_role public.app_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.user_roles r
      join public.profiles p on p.id = r.user_id
     where r.user_id = (select auth.uid())
       and r.role = p_role
       and p.status = 'active'
  );
$$;

-- Giving a staff role to an account that is still waiting for approval
-- activates it, because staff powers now need an active account. A
-- deactivated account stays deactivated until it is reactivated on purpose.
create or replace function public.set_role(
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
    if p_role <> 'student' and exists (
      select 1 from public.profiles where id = p_user_id and status = 'pending'
    ) then
      update public.profiles set status = 'active' where id = p_user_id;
      perform private.write_audit('set_account_status', 'profiles', p_user_id::text,
        jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'active'),
        'Activated when given a staff role');
    end if;
  else
    delete from public.user_roles where user_id = p_user_id and role = p_role;
  end if;
  perform private.write_audit(case when p_granted then 'grant_role' else 'revoke_role' end,
    'user_roles', p_user_id::text, null, jsonb_build_object('role', p_role), p_reason);
end;
$$;

-- ---------- 2. Registers belong to one day ----------

create function private.today_sa() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Africa/Johannesburg')::date;
$$;

-- Closes one register and marks every active class member who did not sign
-- as absent. Callers check permission first. p_actor is null for the
-- nightly job.
create function private.close_session_now(
  p_session_id uuid, p_actor uuid, p_action text
) returns public.attendance_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_session public.attendance_sessions%rowtype;
begin
  update public.attendance_sessions
     set status = 'closed', closed_by = p_actor, closed_at = now()
   where id = p_session_id and status = 'open'
  returning * into v_session;
  if not found then
    raise exception 'This register is already closed.' using errcode = '42501';
  end if;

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

  insert into public.audit_logs (actor_id, action, target_table, target_id, after)
  values (p_actor, p_action, 'attendance_sessions', v_session.id::text, to_jsonb(v_session));
  return v_session;
end;
$$;

create or replace function public.close_session(p_session_id uuid) returns public.attendance_sessions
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
  return private.close_session_now(p_session_id, auth.uid(), 'close_session');
end;
$$;

-- Opening today's register first closes a register left open on an
-- earlier day, so a forgotten register never blocks the class.
create or replace function public.open_session(
  p_class_id uuid,
  p_label text default null,
  p_starts_at timestamptz default null,
  p_grace_minutes integer default null
) returns public.attendance_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_session public.attendance_sessions%rowtype;
  v_stale public.attendance_sessions%rowtype;
begin
  if not private.can_manage_class(p_class_id) then
    raise exception 'You cannot open a register for this class.' using errcode = '42501';
  end if;

  select * into v_stale from public.attendance_sessions
   where class_id = p_class_id and status = 'open' for update;
  if found then
    if v_stale.session_date < private.today_sa() then
      perform private.close_session_now(v_stale.id, auth.uid(), 'close_stale_session');
    else
      raise exception 'A register is already open for this class.' using errcode = '23505';
    end if;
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

-- Nightly: close every register still open from today or earlier.
create function private.close_stale_sessions() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select id from public.attendance_sessions
     where status = 'open' and session_date <= private.today_sa()
     for update skip locked
  loop
    perform private.close_session_now(v_id, null, 'auto_close_session');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Same as before, plus: a register from an earlier day cannot be signed.
create or replace function public.sign_attendance(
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
  if v_session.session_date <> private.today_sa() then
    raise exception 'This register was for an earlier day and is closed. Ask your facilitator to open today''s register.'
      using errcode = '42501';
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

-- Signature uploads follow the same one-day rule.
create or replace function private.can_upload_signature(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[] := string_to_array(p_name, '/');
  v_session_id uuid;
  v_uid uuid := auth.uid();
begin
  if v_uid is null or array_length(v_parts, 1) <> 2
     or v_parts[2] <> v_uid::text || '.png'
     or v_parts[1] !~ '^[0-9a-f-]{36}$' then
    return false;
  end if;
  v_session_id := v_parts[1]::uuid;
  return exists (
    select 1 from public.attendance_sessions s
     where s.id = v_session_id and s.status = 'open'
       and s.session_date = private.today_sa()
       and s.class_id = private.current_class(v_uid)
  ) and exists (
    select 1 from public.profiles where id = v_uid and status = 'active'
  ) and not exists (
    select 1 from public.attendance_entries e
     where e.session_id = v_session_id and e.student_id = v_uid
  );
end;
$$;

-- ---------- Who may call what ----------

revoke all on function
  private.today_sa(),
  private.close_session_now(uuid, uuid, text),
  private.close_stale_sessions()
  from public, anon, authenticated;
-- policies and the student page call today_sa() as the signed-in user
grant execute on function private.today_sa() to authenticated;

-- ---------- Nightly auto-close (23:59 SAST = 21:59 UTC) ----------
-- Only where pg_cron is available (Supabase has it; plain test databases
-- do not).

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('tcm-close-registers-nightly', '59 21 * * *',
      'select private.close_stale_sessions()');
  end if;
end;
$$;
