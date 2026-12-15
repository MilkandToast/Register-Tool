-- 1. The super admin can mark an intern present for a day they forgot to
--    sign (with a reason), and undo that. These days have no signature.
-- 2. Daily backup downloads are logged, so Admin can remind the super
--    admin when today's backup hasn't been downloaded.

alter table public.intern_days
  add column source text not null default 'signed' check (source in ('signed', 'admin')),
  add column corrected_by uuid references public.profiles (id) on delete set null,
  add column correction_reason text check (correction_reason is null or length(correction_reason) <= 300),
  alter column signature_path drop not null;

alter table public.intern_days
  add constraint intern_days_source_details check (
    (source = 'signed' and signature_path is not null)
    or (source = 'admin' and correction_reason is not null and length(trim(correction_reason)) >= 3)
  );

create function public.admin_mark_intern_present(p_intern_id uuid, p_day date, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_reason text := left(trim(coalesce(p_reason, '')), 300);
  v_row public.intern_days%rowtype;
begin
  perform private.require_super_admin();
  if length(v_reason) < 3 then
    raise exception 'Please give a reason (for example: at work, forgot to sign).' using errcode = '22023';
  end if;
  select * into v_profile from public.profiles where id = p_intern_id;
  if not found or v_profile.participant_type <> 'intern' then
    raise exception 'Intern not found.' using errcode = 'P0002';
  end if;
  if p_day is null or p_day > private.today_sa() then
    raise exception 'You can only mark a day that has already started.' using errcode = '22023';
  end if;
  if extract(isodow from p_day) > 5 then
    raise exception 'Weekends are not working days.' using errcode = '22023';
  end if;
  if p_day < (v_profile.created_at at time zone 'Africa/Johannesburg')::date then
    raise exception 'The intern had no account yet on that day.' using errcode = '22023';
  end if;
  if exists (select 1 from public.intern_days where intern_id = p_intern_id and day = p_day) then
    raise exception 'This intern is already present on that day.' using errcode = '23505';
  end if;

  insert into public.intern_days (
    intern_id, day, signed_at, signature_path, source, corrected_by, correction_reason,
    first_name_snapshot, surname_snapshot, employee_number_snapshot,
    region_id, work_location_snapshot, department_snapshot, mentor_name_snapshot)
  values (
    p_intern_id, p_day, now(), null, 'admin', auth.uid(), v_reason,
    v_profile.first_name, v_profile.surname, v_profile.employee_number,
    v_profile.region_id, v_profile.work_location, v_profile.department, v_profile.mentor_name)
  returning * into v_row;

  perform private.write_audit('admin_mark_intern_present', 'intern_days', v_row.id::text,
    null, jsonb_build_object('intern_id', p_intern_id, 'day', p_day), v_reason);
  return jsonb_build_object('ok', true, 'id', v_row.id);
end;
$$;

-- Only days the admin marked can be undone; a real signature stays.
create function public.admin_unmark_intern_present(p_intern_id uuid, p_day date, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.intern_days%rowtype;
  v_reason text := left(trim(coalesce(p_reason, '')), 300);
begin
  perform private.require_super_admin();
  if length(v_reason) < 3 then
    raise exception 'Please give a reason.' using errcode = '22023';
  end if;
  delete from public.intern_days
   where intern_id = p_intern_id and day = p_day and source = 'admin'
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Only days marked present by an administrator can be undone.' using errcode = 'P0002';
  end if;
  perform private.write_audit('admin_unmark_intern_present', 'intern_days', v_row.id::text,
    jsonb_build_object('intern_id', p_intern_id, 'day', p_day, 'reason', v_row.correction_reason), null, v_reason);
end;
$$;

-- Logged by History > Daily backup. Anyone may call it; it only records
-- downloads by the super admin or a manager (others are ignored).
create function public.record_backup_download(p_day date, p_group text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_view_all() or p_day is null then
    return;
  end if;
  perform private.write_audit('download_backup', 'backup', p_day::text, null,
    jsonb_build_object('group', left(coalesce(p_group, 'all'), 60), 'kind', left(coalesce(p_kind, ''), 10)), null);
end;
$$;

revoke all on function public.admin_mark_intern_present(uuid, date, text) from public, anon;
revoke all on function public.admin_unmark_intern_present(uuid, date, text) from public, anon;
revoke all on function public.record_backup_download(date, text, text) from public, anon;
grant execute on function public.admin_mark_intern_present(uuid, date, text) to authenticated;
grant execute on function public.admin_unmark_intern_present(uuid, date, text) to authenticated;
grant execute on function public.record_backup_download(date, text, text) to authenticated;

-- the reminder looks up today's download quickly
create index audit_logs_backup on public.audit_logs (target_id) where action = 'download_backup';
