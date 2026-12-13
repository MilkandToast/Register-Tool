-- TCM Digital Classroom Attendance: core tables.
-- History is never cascade-deleted: foreign keys to people, classes and
-- sessions use ON DELETE RESTRICT. Accounts are deactivated, not deleted.

create schema if not exists private;

create type public.app_role as enum ('super_admin', 'manager', 'facilitator', 'student');
create type public.account_status as enum ('pending', 'active', 'deactivated');
create type public.session_status as enum ('open', 'closed');
create type public.entry_status as enum ('signed', 'absent', 'excused');
create type public.location_result as enum ('inside', 'outside', 'low_accuracy', 'unavailable', 'not_configured');

-- ---------- People ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  first_name text not null default '' check (length(first_name) <= 100),
  surname text not null default '' check (length(surname) <= 100),
  -- text so leading zeroes survive; null only for staff accounts
  employee_number text unique check (employee_number ~ '^[A-Za-z0-9-]{1,30}$'),
  -- E.164, e.g. +27821234567
  cellphone text check (cellphone ~ '^\+[1-9][0-9]{7,14}$'),
  email text not null unique,
  status public.account_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid not null references public.profiles (id) on delete restrict,
  role public.app_role not null,
  granted_by uuid references public.profiles (id) on delete restrict,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

-- ---------- Classes ----------

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{2,10}$'),
  name text not null unique check (length(name) between 1 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.class_memberships (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete restrict,
  class_id uuid not null references public.classes (id) on delete restrict,
  valid_from timestamptz not null default now(),
  valid_to timestamptz,
  assigned_by uuid references public.profiles (id) on delete restrict,
  check (valid_to is null or valid_to > valid_from)
);
-- one current class per student
create unique index class_memberships_one_current
  on public.class_memberships (student_id) where valid_to is null;
create index class_memberships_class on public.class_memberships (class_id) where valid_to is null;

create table public.facilitator_class_access (
  facilitator_id uuid not null references public.profiles (id) on delete restrict,
  class_id uuid not null references public.classes (id) on delete restrict,
  granted_by uuid references public.profiles (id) on delete restrict,
  granted_at timestamptz not null default now(),
  primary key (facilitator_id, class_id)
);

-- ---------- Sessions and attendance ----------

create table public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete restrict,
  session_date date not null default ((now() at time zone 'Africa/Johannesburg')::date),
  label text check (length(label) <= 100),
  starts_at timestamptz,
  grace_minutes integer not null default 15 check (grace_minutes between 0 and 240),
  status public.session_status not null default 'open',
  opened_by uuid not null references public.profiles (id) on delete restrict,
  opened_at timestamptz not null default now(),
  closed_by uuid references public.profiles (id) on delete restrict,
  closed_at timestamptz,
  check ((status = 'closed') = (closed_at is not null))
);
-- at most one open register per class at any time
create unique index attendance_sessions_one_open
  on public.attendance_sessions (class_id) where status = 'open';
create index attendance_sessions_class_date on public.attendance_sessions (class_id, session_date desc);

-- every signing attempt, accepted or rejected
create table public.location_checks (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions (id) on delete restrict,
  class_id uuid not null references public.classes (id) on delete restrict,
  student_id uuid not null references public.profiles (id) on delete restrict,
  latitude double precision,
  longitude double precision,
  accuracy_m double precision,
  distance_m double precision,
  result public.location_result not null,
  checked_at timestamptz not null default now()
);
create index location_checks_session on public.location_checks (session_id);

create table public.attendance_entries (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions (id) on delete restrict,
  class_id uuid not null references public.classes (id) on delete restrict,
  student_id uuid not null references public.profiles (id) on delete restrict,
  status public.entry_status not null,
  signed_at timestamptz,
  is_late boolean,
  -- identity as it was at signing, used for historical exports
  first_name_snapshot text not null,
  surname_snapshot text not null,
  employee_number_snapshot text,
  signature_path text,
  location_check_id uuid references public.location_checks (id) on delete restrict,
  created_via text not null check (created_via in ('student', 'close', 'correction')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, student_id),
  check (status <> 'signed' or (signed_at is not null and signature_path is not null))
);
create index attendance_entries_student on public.attendance_entries (student_id);
create index attendance_entries_class on public.attendance_entries (class_id);

create table public.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.attendance_entries (id) on delete restrict,
  class_id uuid not null references public.classes (id) on delete restrict,
  old_status public.entry_status,
  new_status public.entry_status not null,
  reason text not null check (length(trim(reason)) >= 5),
  corrected_by uuid not null references public.profiles (id) on delete restrict,
  corrected_at timestamptz not null default now()
);

-- ---------- Audit and settings ----------

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id) on delete restrict,
  action text not null,
  target_table text,
  target_id text,
  before jsonb,
  after jsonb,
  reason text,
  created_at timestamptz not null default now()
);
create index audit_logs_created on public.audit_logs (created_at desc);

-- single row; coordinates stay null until measured on site
create table public.system_settings (
  id boolean primary key default true check (id),
  office_latitude double precision check (office_latitude between -90 and 90),
  office_longitude double precision check (office_longitude between -180 and 180),
  radius_m integer not null default 150 check (radius_m between 10 and 5000),
  max_accuracy_m integer not null default 100 check (max_accuracy_m between 5 and 1000),
  timezone text not null default 'Africa/Johannesburg',
  default_grace_minutes integer not null default 15 check (default_grace_minutes between 0 and 240),
  require_approval boolean not null default true,
  require_staff_mfa boolean not null default true,
  updated_by uuid references public.profiles (id) on delete restrict,
  updated_at timestamptz not null default now()
);

-- ---------- Housekeeping triggers ----------

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger attendance_entries_touch before update on public.attendance_entries
  for each row execute function private.touch_updated_at();
