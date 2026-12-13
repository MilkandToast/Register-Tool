-- Access helpers live in the `private` schema, which the Data API does not
-- expose, so nobody can call them over REST. RLS policies call them.
-- Staff powers require two-step sign-in (aal2) when require_staff_mfa is on.

create function private.has_role(p_role public.app_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles
    where user_id = (select auth.uid()) and role = p_role
  );
$$;

create function private.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select not require_staff_mfa from public.system_settings), false)
      or coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2';
$$;

create function private.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role('super_admin') and private.mfa_ok();
$$;

create function private.is_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role('manager') and private.mfa_ok();
$$;

-- super admin or manager: organisation-wide read access
create function private.can_view_all() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin() or private.is_manager();
$$;

-- may open/close registers and correct entries for this class
create function private.can_manage_class(p_class_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_super_admin()
      or (
        private.has_role('facilitator') and private.mfa_ok()
        and exists (
          select 1 from public.facilitator_class_access
          where facilitator_id = (select auth.uid()) and class_id = p_class_id
        )
      );
$$;

create function private.can_view_class(p_class_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_manage_class(p_class_id) or private.is_manager();
$$;

-- the class a student currently belongs to (null if unassigned)
create function private.current_class(p_user_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select class_id from public.class_memberships
  where student_id = p_user_id and valid_to is null;
$$;

create function private.write_audit(
  p_action text, p_table text, p_target_id text,
  p_before jsonb, p_after jsonb, p_reason text
) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (actor_id, action, target_table, target_id, before, after, reason)
  values ((select auth.uid()), p_action, p_table, p_target_id, p_before, p_after, p_reason);
$$;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon;
grant execute on function
  private.has_role(public.app_role), private.mfa_ok(), private.is_super_admin(),
  private.is_manager(), private.can_view_all(), private.can_manage_class(uuid),
  private.can_view_class(uuid), private.current_class(uuid)
  to authenticated;

-- ---------- Table privileges: read-only for signed-in users ----------
-- All writes go through the functions in the next migration, except a
-- user's own cellphone number.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, public;

grant select on
  public.profiles, public.user_roles, public.classes, public.class_memberships,
  public.facilitator_class_access, public.attendance_sessions, public.location_checks,
  public.attendance_entries, public.attendance_corrections, public.audit_logs,
  public.system_settings
  to authenticated;
grant update (cellphone) on public.profiles to authenticated;

-- ---------- Row Level Security ----------

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.classes enable row level security;
alter table public.class_memberships enable row level security;
alter table public.facilitator_class_access enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.location_checks enable row level security;
alter table public.attendance_entries enable row level security;
alter table public.attendance_corrections enable row level security;
alter table public.audit_logs enable row level security;
alter table public.system_settings enable row level security;

-- profiles
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: staff read" on public.profiles
  for select to authenticated using (
    private.can_view_all()
    or exists (
      select 1 from public.class_memberships m
      where m.student_id = profiles.id and m.valid_to is null
        and private.can_view_class(m.class_id)
    )
  );
create policy "profiles: update own cellphone" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- user_roles
create policy "user_roles: read own or all for overseers" on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or private.can_view_all());

-- classes
create policy "classes: read permitted" on public.classes
  for select to authenticated using (
    private.can_view_all()
    or private.can_view_class(id)
    or id = private.current_class((select auth.uid()))
  );

-- class_memberships
create policy "memberships: read own or class staff" on public.class_memberships
  for select to authenticated
  using (student_id = (select auth.uid()) or private.can_view_class(class_id));

-- facilitator_class_access
create policy "facilitator access: read own or overseers" on public.facilitator_class_access
  for select to authenticated
  using (facilitator_id = (select auth.uid()) or private.can_view_all());

-- attendance_sessions
create policy "sessions: class staff read" on public.attendance_sessions
  for select to authenticated using (private.can_view_class(class_id));
create policy "sessions: students read own class" on public.attendance_sessions
  for select to authenticated
  using (class_id = private.current_class((select auth.uid())));

-- attendance_entries
create policy "entries: read own" on public.attendance_entries
  for select to authenticated using (student_id = (select auth.uid()));
create policy "entries: class staff read" on public.attendance_entries
  for select to authenticated using (private.can_view_class(class_id));

-- location_checks, corrections: staff of that class only
create policy "location checks: class staff read" on public.location_checks
  for select to authenticated using (private.can_view_class(class_id));
create policy "corrections: class staff read" on public.attendance_corrections
  for select to authenticated using (private.can_view_class(class_id));

-- audit_logs, settings: super admin and manager only
create policy "audit: overseers read" on public.audit_logs
  for select to authenticated using (private.can_view_all());
create policy "settings: overseers read" on public.system_settings
  for select to authenticated using (private.can_view_all());
