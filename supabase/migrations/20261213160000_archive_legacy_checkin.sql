-- Archive the legacy code-based check-in schema (Student Register 2.0).
-- Its tables held a few test rows from 6-9 Nov 2026, so instead of dropping
-- them they move to a `legacy` schema that the API cannot reach. Drop that
-- schema once nobody needs the old rows. Auth users are not touched.

create schema if not exists legacy;
revoke all on schema legacy from public, anon, authenticated;

alter view if exists public.attendance_report set schema legacy;
alter table if exists public.attendance set schema legacy;
alter table if exists public.sessions set schema legacy;
alter table if exists public.learners set schema legacy;
alter table if exists public.profiles set schema legacy;
alter table if exists public.classes set schema legacy;
do $$
declare f record;
begin
  -- ALTER FUNCTION has no IF EXISTS, so move each one only if present
  if to_regprocedure('public.check_in(text, text, text, text)') is not null then
    alter function public.check_in(text, text, text, text) set schema legacy;
  end if;
  if to_regprocedure('public.is_super_admin()') is not null then
    alter function public.is_super_admin() set schema legacy;
  end if;
  if to_regprocedure('public.is_admin()') is not null then
    alter function public.is_admin() set schema legacy;
  end if;

  for f in
    select p.oid::regprocedure as sig from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'legacy'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end;
$$;
