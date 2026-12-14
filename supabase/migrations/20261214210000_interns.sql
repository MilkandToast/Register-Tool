-- Workplace interns (phase 2 of the nationwide rollout).
--
-- Interns sign themselves in once a day from any phone or PC: there is no
-- register to open, no classroom code and no location rule (many work in
-- the field). A day is Present when they signed and Absent otherwise.
-- At sign-up interns give their region, work location, department and
-- manager or mentor's name. Only TCM email addresses are accepted.
-- Mentors and managers don't use the app; the super admin and the manager
-- see every intern's attendance.

-- ---------- Regions ----------

create table public.regions (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 1 and 60),
  sort_order integer not null default 0,
  active boolean not null default true
);

insert into public.regions (name, sort_order) values
  ('Gauteng', 1), ('Free State', 2), ('Western Cape', 3), ('KZN', 4), ('Eastern Cape', 5);

alter table public.regions enable row level security;
-- the sign-up page lists them before anyone is signed in
grant select on public.regions to anon, authenticated;
create policy "regions: everyone reads" on public.regions
  for select to anon, authenticated using (true);

-- ---------- Interns on profiles ----------

alter table public.profiles
  add column participant_type text not null default 'student'
    check (participant_type in ('student', 'intern')),
  add column region_id uuid references public.regions (id) on delete restrict,
  add column work_location text check (length(work_location) <= 100),
  add column department text check (length(department) <= 100),
  add column mentor_name text check (length(mentor_name) <= 100);

-- An intern has a region, location, department and a mentor's name (a name,
-- never a staff number), and a TCM email address.
alter table public.profiles add constraint profiles_intern_details check (
  participant_type <> 'intern' or (
    region_id is not null
    and length(trim(coalesce(work_location, ''))) > 0
    and length(trim(coalesce(department, ''))) > 0
    and mentor_name ~ '[A-Za-z].*[A-Za-z]' and mentor_name !~ '[0-9]'
    and email ~ '@(tcmacademy|tcm)\.co\.za$'
  )
);

create index profiles_interns on public.profiles (region_id) where participant_type = 'intern';

create function private.is_intern(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
     where id = p_user_id and participant_type = 'intern' and status = 'active'
  );
$$;

-- Sign-up: interns send participant_type 'intern' and their work details.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_require_approval boolean := coalesce(
    (select require_approval from public.system_settings), true);
  v_privacy text := left(nullif(trim(v_meta ->> 'privacy_version'), ''), 20);
  v_intern boolean := (v_meta ->> 'participant_type') = 'intern';
begin
  insert into public.profiles (
    id, first_name, surname, employee_number, cellphone, email, status,
    privacy_version, privacy_accepted_at,
    participant_type, region_id, work_location, department, mentor_name)
  values (
    new.id,
    left(trim(coalesce(v_meta ->> 'first_name', '')), 100),
    left(trim(coalesce(v_meta ->> 'surname', '')), 100),
    nullif(trim(v_meta ->> 'employee_number'), ''),
    case when v_intern then null
         else nullif(regexp_replace(coalesce(v_meta ->> 'cellphone', ''), '[\s()-]', '', 'g'), '') end,
    lower(new.email),
    case when v_require_approval then 'pending' else 'active' end::public.account_status,
    v_privacy,
    case when v_privacy is not null then now() end,
    case when v_intern then 'intern' else 'student' end,
    case when v_intern then nullif(v_meta ->> 'region_id', '')::uuid end,
    case when v_intern then left(trim(v_meta ->> 'work_location'), 100) end,
    case when v_intern then left(trim(v_meta ->> 'department'), 100) end,
    case when v_intern then left(trim(v_meta ->> 'mentor_name'), 100) end
  );
  insert into public.user_roles (user_id, role) values (new.id, 'student');
  return new;
end;
$$;

-- An intern (for themselves) or the super admin changes an intern's region,
-- location, department or mentor. Past days keep what was true when signed.
create function public.update_intern_details(
  p_user_id uuid, p_region_id uuid, p_work_location text, p_department text,
  p_mentor_name text, p_reason text default null
) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_before public.profiles%rowtype;
  v_after public.profiles%rowtype;
begin
  if auth.uid() is null or (p_user_id <> auth.uid() and not private.is_super_admin()) then
    raise exception 'You can only change your own details.' using errcode = '42501';
  end if;
  select * into v_before from public.profiles where id = p_user_id for update;
  if not found or v_before.participant_type <> 'intern' then
    raise exception 'Intern not found.' using errcode = 'P0002';
  end if;
  if coalesce(trim(p_mentor_name), '') ~ '[0-9]' then
    raise exception 'Type your manager or mentor''s name, not their staff number.' using errcode = '22023';
  end if;
  update public.profiles
     set region_id = p_region_id,
         work_location = left(trim(p_work_location), 100),
         department = left(trim(p_department), 100),
         mentor_name = left(trim(p_mentor_name), 100)
   where id = p_user_id returning * into v_after;
  perform private.write_audit('update_intern_details', 'profiles', p_user_id::text,
    jsonb_build_object('region_id', v_before.region_id, 'work_location', v_before.work_location,
                       'department', v_before.department, 'mentor_name', v_before.mentor_name),
    jsonb_build_object('region_id', v_after.region_id, 'work_location', v_after.work_location,
                       'department', v_after.department, 'mentor_name', v_after.mentor_name),
    nullif(trim(coalesce(p_reason, '')), ''));
  return v_after;
end;
$$;

-- ---------- Daily sign-in ----------

create table public.intern_days (
  id uuid primary key default gen_random_uuid(),
  intern_id uuid not null references public.profiles (id) on delete restrict,
  day date not null,
  signed_at timestamptz not null default now(),
  signature_path text not null,
  -- recorded when the device shares it, for reference only
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  accuracy_m double precision check (accuracy_m >= 0),
  -- the intern's details when they signed
  first_name_snapshot text not null,
  surname_snapshot text not null,
  employee_number_snapshot text,
  region_id uuid references public.regions (id) on delete restrict,
  work_location_snapshot text,
  department_snapshot text,
  mentor_name_snapshot text,
  unique (intern_id, day)
);
create index intern_days_day on public.intern_days (day);

alter table public.intern_days enable row level security;
grant select on public.intern_days to authenticated;
create policy "intern days: read own or overseers" on public.intern_days
  for select to authenticated
  using (intern_id = (select auth.uid()) or private.can_view_all());

-- The intern signs for today (South African date). The signature PNG must
-- already be uploaded to signatures/intern/{date}/{intern_id}.png.
create function public.sign_intern_day(
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_m double precision default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_day date := private.today_sa();
  v_path text;
  v_row public.intern_days%rowtype;
begin
  if v_uid is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  -- the row lock makes a double tap wait for the first one
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found or v_profile.participant_type <> 'intern' then
    raise exception 'Only interns sign in here.' using errcode = '42501';
  end if;
  if v_profile.status <> 'active' then
    raise exception 'Your account is not active yet. Ask an administrator to approve it.'
      using errcode = '42501';
  end if;
  if v_profile.privacy_accepted_at is null then
    raise exception 'Please accept the privacy policy before signing.' using errcode = '42501';
  end if;
  if exists (select 1 from public.intern_days where intern_id = v_uid and day = v_day) then
    return jsonb_build_object('ok', false, 'code', 'already_signed',
      'message', 'You are already marked present for today.');
  end if;

  v_path := 'intern/' || v_day::text || '/' || v_uid::text || '.png';
  if not exists (
    select 1 from storage.objects where bucket_id = 'signatures' and name = v_path
  ) then
    raise exception 'Signature upload not found. Please sign again.' using errcode = 'P0002';
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    p_latitude := null;
    p_longitude := null;
    p_accuracy_m := null;
  elsif p_accuracy_m < 0 then
    p_accuracy_m := null;
  end if;

  insert into public.intern_days (
    intern_id, day, signature_path, latitude, longitude, accuracy_m,
    first_name_snapshot, surname_snapshot, employee_number_snapshot,
    region_id, work_location_snapshot, department_snapshot, mentor_name_snapshot)
  values (
    v_uid, v_day, v_path, p_latitude, p_longitude, p_accuracy_m,
    v_profile.first_name, v_profile.surname, v_profile.employee_number,
    v_profile.region_id, v_profile.work_location, v_profile.department, v_profile.mentor_name)
  returning * into v_row;

  return jsonb_build_object('ok', true, 'day', v_row.day, 'signed_at', v_row.signed_at);
end;
$$;

-- ---------- Signature images for interns ----------
-- Path: intern/{date}/{intern_id}.png. An active intern uploads (or
-- replaces) today's own image until they have signed.

create function private.can_upload_intern_signature(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and p_name = 'intern/' || private.today_sa()::text || '/' || auth.uid()::text || '.png'
     and private.is_intern(auth.uid())
     and not exists (
       select 1 from public.intern_days
        where intern_id = auth.uid() and day = private.today_sa()
     );
$$;

-- the intern themselves, the super admin and the manager
create function private.can_read_intern_signature(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_name like 'intern/%'
     and (split_part(p_name, '/', 3) = auth.uid()::text || '.png' or private.can_view_all());
$$;

revoke all on function
  private.is_intern(uuid),
  private.can_upload_intern_signature(text),
  private.can_read_intern_signature(text)
  from public, anon;
grant execute on function
  private.is_intern(uuid),
  private.can_upload_intern_signature(text),
  private.can_read_intern_signature(text)
  to authenticated;

create policy "signatures: intern upload own today" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'signatures' and private.can_upload_intern_signature(name));
create policy "signatures: intern replace own today" on storage.objects
  for update to authenticated
  using (bucket_id = 'signatures' and private.can_upload_intern_signature(name))
  with check (bucket_id = 'signatures' and private.can_upload_intern_signature(name));
create policy "signatures: intern own and overseers read" on storage.objects
  for select to authenticated
  using (bucket_id = 'signatures' and private.can_read_intern_signature(name));

-- ---------- Deleting an account also removes intern days ----------

create or replace function public.admin_delete_student(p_user_id uuid, p_reason text default null)
returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_paths text[];
  v_entries integer;
  v_days integer;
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
  select v_paths || coalesce(array_agg(signature_path), '{}')
    into v_paths
    from public.intern_days where intern_id = p_user_id;
  select count(*) into v_entries from public.attendance_entries where student_id = p_user_id;
  select count(*) into v_days from public.intern_days where intern_id = p_user_id;

  delete from public.attendance_corrections
   where entry_id in (select id from public.attendance_entries where student_id = p_user_id);
  delete from public.attendance_entries where student_id = p_user_id;
  delete from public.intern_days where intern_id = p_user_id;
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
                       'participant_type', v_profile.participant_type,
                       'entries_deleted', v_entries,
                       'intern_days_deleted', v_days),
    null, coalesce(p_reason, 'Deleted by super admin'));
  return v_paths;
end;
$$;

-- ---------- Who may call what ----------

revoke all on function
  public.update_intern_details(uuid, uuid, text, text, text, text),
  public.sign_intern_day(double precision, double precision, double precision)
  from public, anon;
grant execute on function
  public.update_intern_details(uuid, uuid, text, text, text, text),
  public.sign_intern_day(double precision, double precision, double precision)
  to authenticated;
