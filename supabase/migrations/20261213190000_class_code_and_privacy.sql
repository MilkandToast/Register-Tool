-- 1. Classroom code: each open register has a 4-digit code that changes
--    every 10 minutes. The facilitator shows it in the room and students
--    type it when they sign. 10 wrong codes lock a student out of that
--    register until a facilitator unlocks them.
-- 2. Location becomes optional (setting require_location, off by default)
--    so students can sign from a PC. It is still recorded when available.
-- 3. Privacy policy: every account must accept the current version before
--    signing.

-- ---------- Settings ----------

alter table public.system_settings
  add column require_location boolean not null default false;

-- ---------- Privacy policy acceptance ----------

alter table public.profiles
  add column privacy_version text check (length(privacy_version) <= 20),
  add column privacy_accepted_at timestamptz;

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_require_approval boolean := coalesce(
    (select require_approval from public.system_settings), true);
  v_privacy text := left(nullif(trim(v_meta ->> 'privacy_version'), ''), 20);
begin
  insert into public.profiles (
    id, first_name, surname, employee_number, cellphone, email, status,
    privacy_version, privacy_accepted_at)
  values (
    new.id,
    left(trim(coalesce(v_meta ->> 'first_name', '')), 100),
    left(trim(coalesce(v_meta ->> 'surname', '')), 100),
    nullif(trim(v_meta ->> 'employee_number'), ''),
    nullif(regexp_replace(coalesce(v_meta ->> 'cellphone', ''), '[\s()-]', '', 'g'), ''),
    lower(new.email),
    case when v_require_approval then 'pending' else 'active' end::public.account_status,
    v_privacy,
    case when v_privacy is not null then now() end
  );
  insert into public.user_roles (user_id, role) values (new.id, 'student');
  return new;
end;
$$;

create function public.accept_privacy_policy(p_version text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  if p_version is null or length(trim(p_version)) not between 1 and 20 then
    raise exception 'Unknown privacy policy version.' using errcode = '22023';
  end if;
  update public.profiles
     set privacy_version = trim(p_version), privacy_accepted_at = now()
   where id = auth.uid();
  perform private.write_audit('accept_privacy_policy', 'profiles', auth.uid()::text,
    null, jsonb_build_object('privacy_version', trim(p_version)), null);
end;
$$;

-- ---------- Classroom codes ----------

-- the secret behind each register's codes; not reachable through the API
create table private.session_secrets (
  session_id uuid primary key references public.attendance_sessions (id) on delete restrict,
  secret text not null default gen_random_uuid()::text
);
revoke all on private.session_secrets from public, anon, authenticated;

insert into private.session_secrets (session_id)
select id from public.attendance_sessions where status = 'open'
on conflict do nothing;

-- current 10-minute window number
create function private.code_window(p_at timestamptz default now()) returns bigint
language sql stable set search_path = '' as $$
  select floor(extract(epoch from p_at) / 600)::bigint;
$$;

create function private.session_code(p_session_id uuid, p_window bigint) returns text
language sql stable security definer set search_path = '' as $$
  select lpad(
    ((('x' || substr(md5(s.secret || ':' || p_window::text), 1, 8))::bit(32)::bigint) % 10000)::text,
    4, '0')
  from private.session_secrets s where s.session_id = p_session_id;
$$;

-- wrong-code counter per student per register (staff can see and reset it)
create table public.code_attempts (
  session_id uuid not null references public.attendance_sessions (id) on delete restrict,
  class_id uuid not null references public.classes (id) on delete restrict,
  student_id uuid not null references public.profiles (id) on delete restrict,
  failures integer not null default 0,
  last_failed_at timestamptz,
  primary key (session_id, student_id)
);
alter table public.code_attempts enable row level security;
revoke all on public.code_attempts from anon, authenticated;
grant select on public.code_attempts to authenticated;
create policy "code attempts: own or class staff read" on public.code_attempts
  for select to authenticated
  using (student_id = (select auth.uid()) or private.can_view_class(class_id));

-- The code to show in the room, and when it changes.
create function public.get_session_code(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_session public.attendance_sessions%rowtype;
  v_window bigint := private.code_window();
begin
  select * into v_session from public.attendance_sessions where id = p_session_id;
  if not found or not private.can_view_class(v_session.class_id) then
    raise exception 'Register not found.' using errcode = 'P0002';
  end if;
  if v_session.status <> 'open' then
    raise exception 'This register is closed.' using errcode = '42501';
  end if;
  insert into private.session_secrets (session_id) values (p_session_id)
  on conflict do nothing;
  return jsonb_build_object(
    'code', private.session_code(p_session_id, v_window),
    'expires_at', to_timestamp((v_window + 1) * 600)
  );
end;
$$;

create function public.reset_code_attempts(p_session_id uuid, p_student_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_class uuid;
begin
  select class_id into v_class from public.attendance_sessions where id = p_session_id;
  if v_class is null or not private.can_manage_class(v_class) then
    raise exception 'You cannot change this register.' using errcode = '42501';
  end if;
  update public.code_attempts set failures = 0
   where session_id = p_session_id and student_id = p_student_id;
  perform private.write_audit('reset_code_attempts', 'code_attempts', p_student_id::text,
    null, jsonb_build_object('session_id', p_session_id), null);
end;
$$;

-- every new register gets its own code secret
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
  insert into private.session_secrets (session_id) values (v_session.id);

  perform private.write_audit('open_session', 'attendance_sessions', v_session.id::text,
    null, to_jsonb(v_session), null);
  return v_session;
end;
$$;

-- ---------- Signing: code required, location optional ----------

drop function public.sign_attendance(uuid, double precision, double precision, double precision);

create function public.sign_attendance(
  p_session_id uuid,
  p_code text,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_m double precision default null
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
  v_window bigint := private.code_window();
  v_failures integer;
  v_max_failures constant integer := 10;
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
  if v_profile.privacy_accepted_at is null then
    raise exception 'Please accept the privacy policy before signing.' using errcode = '42501';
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

  -- classroom code (the current one, or the one just before it, so a code
  -- typed as it changes still counts)
  select failures into v_failures from public.code_attempts
   where session_id = p_session_id and student_id = v_uid;
  if coalesce(v_failures, 0) >= v_max_failures then
    return jsonb_build_object('ok', false, 'code', 'code_locked',
      'message', 'Too many wrong codes. Ask your facilitator to unlock you.');
  end if;
  if coalesce(trim(p_code), '') not in (
    coalesce(private.session_code(p_session_id, v_window), '-'),
    coalesce(private.session_code(p_session_id, v_window - 1), '-')
  ) then
    insert into public.code_attempts (session_id, class_id, student_id, failures, last_failed_at)
    values (p_session_id, v_session.class_id, v_uid, 1, now())
    on conflict (session_id, student_id) do update
      set failures = public.code_attempts.failures + 1, last_failed_at = now();
    return jsonb_build_object('ok', false, 'code', 'wrong_code',
      'message', format('That code is not right. Check the code on the screen in class (%s tries left).',
        v_max_failures - coalesce(v_failures, 0) - 1));
  end if;

  v_path := p_session_id::text || '/' || v_uid::text || '.png';
  if not exists (
    select 1 from storage.objects where bucket_id = 'signatures' and name = v_path
  ) then
    raise exception 'Signature upload not found. Please sign again.' using errcode = 'P0002';
  end if;

  -- location: always recorded when given; only enforced when required
  select * into v_settings from public.system_settings;
  if v_settings.office_latitude is null or v_settings.office_longitude is null then
    v_result := 'not_configured';
  elsif p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    v_result := 'unavailable';
  elsif p_accuracy_m is null or p_accuracy_m <= 0 or p_accuracy_m > v_settings.max_accuracy_m then
    v_result := 'low_accuracy';
    v_distance := private.distance_m(
      v_settings.office_latitude, v_settings.office_longitude, p_latitude, p_longitude);
  else
    v_distance := private.distance_m(
      v_settings.office_latitude, v_settings.office_longitude, p_latitude, p_longitude);
    v_result := case when v_distance <= v_settings.radius_m then 'inside' else 'outside' end;
  end if;

  insert into public.location_checks
    (session_id, class_id, student_id, latitude, longitude, accuracy_m, distance_m, result)
  values
    (p_session_id, v_session.class_id, v_uid,
     case when p_latitude between -90 and 90 then p_latitude end,
     case when p_longitude between -180 and 180 then p_longitude end,
     p_accuracy_m, round(v_distance::numeric, 1), v_result)
  returning id into v_check_id;

  if v_settings.require_location and v_result <> 'inside' then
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

-- ---------- Settings: add require_location ----------

drop function public.update_settings(double precision, double precision, integer, integer, integer, boolean, boolean, text);

create function public.update_settings(
  p_office_latitude double precision,
  p_office_longitude double precision,
  p_radius_m integer,
  p_max_accuracy_m integer,
  p_default_grace_minutes integer,
  p_require_approval boolean,
  p_require_staff_mfa boolean,
  p_require_location boolean,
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
    require_location = p_require_location,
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
  private.code_window(timestamptz),
  private.session_code(uuid, bigint)
  from public, anon, authenticated;

revoke all on function
  public.accept_privacy_policy(text),
  public.get_session_code(uuid),
  public.reset_code_attempts(uuid, uuid),
  public.sign_attendance(uuid, text, double precision, double precision, double precision),
  public.update_settings(double precision, double precision, integer, integer, integer, boolean, boolean, boolean, text)
  from public, anon;

grant execute on function
  public.accept_privacy_policy(text),
  public.get_session_code(uuid),
  public.reset_code_attempts(uuid, uuid),
  public.sign_attendance(uuid, text, double precision, double precision, double precision),
  public.update_settings(double precision, double precision, integer, integer, integer, boolean, boolean, boolean, text)
  to authenticated;
