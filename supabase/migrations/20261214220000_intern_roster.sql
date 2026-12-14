-- Intern roster (phase 3 of the nationwide rollout).
--
-- The super admin uploads the intake sheet. Only name, surname, MAN number,
-- TCM email and region are kept (never ID numbers, phone numbers or
-- gender: the browser drops those columns before anything is sent). The
-- roster is a list of who is expected; it never creates accounts.
--
-- * An intern who signs up with an email AND MAN number that are both on
--   the roster (status active) is approved straight away, in the roster's
--   region. Anyone else waits for the super admin as before.
-- * Importing approves waiting interns who match, and deactivates the
--   accounts of people listed as resigned.

create table public.intern_roster (
  id uuid primary key default gen_random_uuid(),
  email text unique check (email = lower(email) and email ~ '^[^@\s]+@(tcmacademy|tcm)\.co\.za$'),
  -- some interns are listed with two addresses (tcmacademy and tcm)
  other_email text check (other_email = lower(other_email) and other_email ~ '^[^@\s]+@(tcmacademy|tcm)\.co\.za$'),
  employee_number text check (length(employee_number) between 1 and 30),
  first_name text not null default '' check (length(first_name) <= 100),
  surname text not null default '' check (length(surname) <= 100),
  region_id uuid references public.regions (id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'resigned')),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  -- a resigned row may have no email; an active one always has one
  check (email is not null or status = 'resigned'),
  check (email is not null or employee_number is not null)
);
create unique index intern_roster_employee_number on public.intern_roster (upper(employee_number))
  where employee_number is not null;

alter table public.intern_roster enable row level security;
grant select on public.intern_roster to authenticated;
create policy "intern roster: overseers read" on public.intern_roster
  for select to authenticated using (private.can_view_all());

-- the roster row that lets this sign-up in, if any
create function private.roster_match(p_email text, p_employee_number text)
returns public.intern_roster
language sql stable security definer set search_path = '' as $$
  select r.* from public.intern_roster r
   where r.status = 'active'
     and lower(trim(p_email)) in (r.email, r.other_email)
     and upper(r.employee_number) = upper(trim(p_employee_number))
   limit 1;
$$;
revoke all on function private.roster_match(text, text) from public, anon, authenticated;

-- Sign-up: as before, plus roster matching for interns.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_require_approval boolean := coalesce(
    (select require_approval from public.system_settings), true);
  v_privacy text := left(nullif(trim(v_meta ->> 'privacy_version'), ''), 20);
  v_intern boolean := (v_meta ->> 'participant_type') = 'intern';
  v_roster public.intern_roster;
begin
  if v_intern then
    v_roster := private.roster_match(new.email, v_meta ->> 'employee_number');
  end if;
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
    case when v_roster.id is not null or not v_require_approval then 'active' else 'pending' end::public.account_status,
    v_privacy,
    case when v_privacy is not null then now() end,
    case when v_intern then 'intern' else 'student' end,
    case when v_intern then coalesce(v_roster.region_id, nullif(v_meta ->> 'region_id', '')::uuid) end,
    case when v_intern then left(trim(v_meta ->> 'work_location'), 100) end,
    case when v_intern then left(trim(v_meta ->> 'department'), 100) end,
    case when v_intern then left(trim(v_meta ->> 'mentor_name'), 100) end
  );
  insert into public.user_roles (user_id, role) values (new.id, 'student');
  if v_roster.id is not null then
    insert into public.audit_logs (actor_id, action, target_table, target_id, after, reason)
    values (null, 'set_account_status', 'profiles', new.id::text,
            jsonb_build_object('status', 'active'), 'Approved: on the intern roster');
  end if;
  return new;
end;
$$;

-- Super admin imports the roster. p_rows is a JSON array of
-- {email, other_email, employee_number, first_name, surname, region, status}, where
-- region is a region name and status is 'active' or 'resigned'.
-- Rows are matched to the roster by email, or by MAN number when there is
-- no email. Returns counts of what changed.
create function public.import_intern_roster(p_rows jsonb, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb;
  v_email text;
  v_other text;
  v_emp text;
  v_status text;
  v_region uuid;
  v_existing public.intern_roster;
  v_added integer := 0;
  v_updated integer := 0;
  v_unchanged integer := 0;
  v_approved integer := 0;
  v_deactivated integer := 0;
  v_reason text := coalesce(nullif(trim(p_reason), ''), 'Roster import');
  v_id uuid;
begin
  perform private.require_super_admin();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'Send the roster as a list of at most 2000 rows.' using errcode = '22023';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_email := nullif(lower(trim(v_row ->> 'email')), '');
    v_other := nullif(lower(trim(v_row ->> 'other_email')), '');
    v_emp := nullif(upper(trim(v_row ->> 'employee_number')), '');
    v_status := coalesce(v_row ->> 'status', 'active');
    if v_status not in ('active', 'resigned') then
      raise exception 'Unknown status "%".', v_status using errcode = '22023';
    end if;
    select id into v_region from public.regions where lower(name) = lower(trim(v_row ->> 'region'));

    v_existing := null;
    if v_email is not null then
      select * into v_existing from public.intern_roster where email = v_email;
    end if;
    if v_existing.id is null and v_emp is not null then
      select * into v_existing from public.intern_roster where upper(employee_number) = v_emp;
    end if;

    if v_existing.id is null then
      insert into public.intern_roster (email, other_email, employee_number, first_name, surname, region_id, status, updated_by)
      values (v_email, v_other, v_emp, left(trim(coalesce(v_row ->> 'first_name', '')), 100),
              left(trim(coalesce(v_row ->> 'surname', '')), 100), v_region, v_status, auth.uid());
      v_added := v_added + 1;
    elsif (v_existing.email, v_existing.other_email, v_existing.employee_number, v_existing.first_name, v_existing.surname,
           v_existing.region_id, v_existing.status)
          is distinct from
          (coalesce(v_email, v_existing.email), v_other, coalesce(v_emp, v_existing.employee_number),
           left(trim(coalesce(v_row ->> 'first_name', '')), 100), left(trim(coalesce(v_row ->> 'surname', '')), 100),
           coalesce(v_region, v_existing.region_id), v_status) then
      update public.intern_roster
         set email = coalesce(v_email, email),
             other_email = v_other,
             employee_number = coalesce(v_emp, employee_number),
             first_name = left(trim(coalesce(v_row ->> 'first_name', '')), 100),
             surname = left(trim(coalesce(v_row ->> 'surname', '')), 100),
             region_id = coalesce(v_region, region_id),
             status = v_status,
             updated_at = now(),
             updated_by = auth.uid()
       where id = v_existing.id;
      v_updated := v_updated + 1;
    else
      v_unchanged := v_unchanged + 1;
    end if;
  end loop;

  -- waiting interns whose email and MAN number are on the roster
  for v_id in
    select p.id from public.profiles p
      join public.intern_roster r
        on r.status = 'active' and p.email in (r.email, r.other_email)
       and upper(r.employee_number) = upper(p.employee_number)
     where p.participant_type = 'intern' and p.status = 'pending'
  loop
    update public.profiles set status = 'active' where id = v_id;
    perform private.write_audit('set_account_status', 'profiles', v_id::text,
      jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'active'),
      'Approved: on the intern roster');
    v_approved := v_approved + 1;
  end loop;

  -- interns listed as resigned lose access (their records stay)
  for v_id in
    select distinct p.id from public.profiles p
      join public.intern_roster r
        on r.status = 'resigned'
       and (p.email in (r.email, r.other_email) or upper(r.employee_number) = upper(p.employee_number))
     where p.participant_type = 'intern' and p.status <> 'deactivated'
  loop
    update public.profiles set status = 'deactivated' where id = v_id;
    perform private.write_audit('set_account_status', 'profiles', v_id::text,
      null, jsonb_build_object('status', 'deactivated'), 'Resigned (intern roster)');
    v_deactivated := v_deactivated + 1;
  end loop;

  perform private.write_audit('import_intern_roster', 'intern_roster', null, null,
    jsonb_build_object('added', v_added, 'updated', v_updated, 'unchanged', v_unchanged,
                       'approved', v_approved, 'deactivated', v_deactivated),
    v_reason);
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'unchanged', v_unchanged,
                            'approved', v_approved, 'deactivated', v_deactivated);
end;
$$;

revoke all on function public.import_intern_roster(jsonb, text) from public, anon;
grant execute on function public.import_intern_roster(jsonb, text) to authenticated;
