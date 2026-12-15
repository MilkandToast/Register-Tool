-- Programmes: each intern belongs to a programme (an intake, for example
-- "Gauteng 2026"). When a programme is completed, the super admin downloads
-- a final export and deletes all its interns' accounts, attendance and
-- signatures in one step. The programme row stays, with only counts.

create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 3 and 80),
  start_date date,
  end_date date,
  status text not null default 'active' check (status in ('active', 'deleted')),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- what was removed, counts only (no personal details)
  deleted_summary jsonb,
  check (end_date is null or start_date is null or end_date >= start_date)
);
create unique index programmes_name on public.programmes (lower(trim(name)));

alter table public.programmes enable row level security;
grant select on public.programmes to authenticated;
create policy "programmes: overseers read" on public.programmes
  for select to authenticated using (private.can_view_all());

alter table public.profiles
  add column programme_id uuid references public.programmes (id) on delete set null;
create index profiles_programme on public.profiles (programme_id) where programme_id is not null;

-- create (p_id null) or edit a programme
create function public.save_programme(p_id uuid, p_name text, p_start date, p_end date)
returns public.programmes
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.programmes;
  v_before public.programmes;
begin
  perform private.require_super_admin();
  if length(trim(coalesce(p_name, ''))) < 3 then
    raise exception 'Give the programme a name of at least 3 characters.' using errcode = '22023';
  end if;
  if p_start is not null and p_end is not null and p_end < p_start then
    raise exception 'The end date is before the start date.' using errcode = '22023';
  end if;
  if exists (select 1 from public.programmes
              where lower(trim(name)) = lower(trim(p_name)) and id is distinct from p_id) then
    raise exception 'There is already a programme with this name.' using errcode = '23505';
  end if;
  if p_id is null then
    insert into public.programmes (name, start_date, end_date)
    values (left(trim(p_name), 80), p_start, p_end) returning * into v_row;
  else
    select * into v_before from public.programmes where id = p_id for update;
    if not found or v_before.status <> 'active' then
      raise exception 'Programme not found.' using errcode = 'P0002';
    end if;
    update public.programmes
       set name = left(trim(p_name), 80), start_date = p_start, end_date = p_end
     where id = p_id returning * into v_row;
  end if;
  perform private.write_audit('save_programme', 'programmes', v_row.id::text,
    case when v_before.id is null then null else to_jsonb(v_before) - 'deleted_summary' end,
    to_jsonb(v_row) - 'deleted_summary', null);
  return v_row;
end;
$$;

-- put interns in a programme (or take them out with null)
create function public.set_intern_programme(p_user_ids uuid[], p_programme_id uuid, p_reason text default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  perform private.require_super_admin();
  if p_programme_id is not null
     and not exists (select 1 from public.programmes where id = p_programme_id and status = 'active') then
    raise exception 'Programme not found.' using errcode = 'P0002';
  end if;
  if coalesce(array_length(p_user_ids, 1), 0) > 2000 then
    raise exception 'Choose at most 2000 interns at a time.' using errcode = '22023';
  end if;
  update public.profiles
     set programme_id = p_programme_id
   where id = any (p_user_ids) and participant_type = 'intern'
     and programme_id is distinct from p_programme_id;
  get diagnostics v_count = row_count;
  perform private.write_audit('set_intern_programme', 'profiles', null, null,
    jsonb_build_object('programme_id', p_programme_id, 'interns', v_count), p_reason);
  return v_count;
end;
$$;

-- Deletes every intern in the programme (accounts, attendance, signature
-- records) and returns the signature files for the app to remove from
-- storage. The programme name must be typed to confirm.
create function public.delete_programme_records(p_programme_id uuid, p_confirm_name text, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prog public.programmes;
  v_id uuid;
  v_paths text[] := '{}';
  v_interns integer := 0;
  v_days integer;
  v_signed integer;
  v_reason text := left(trim(coalesce(p_reason, '')), 300);
begin
  perform private.require_super_admin();
  select * into v_prog from public.programmes where id = p_programme_id for update;
  if not found or v_prog.status <> 'active' then
    raise exception 'Programme not found.' using errcode = 'P0002';
  end if;
  if lower(trim(coalesce(p_confirm_name, ''))) <> lower(trim(v_prog.name)) then
    raise exception 'Type the programme name exactly to confirm.' using errcode = '22023';
  end if;
  if length(v_reason) < 5 then
    raise exception 'Give a reason of at least 5 characters.' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
              where p.programme_id = p_programme_id and r.role <> 'student') then
    raise exception 'Someone in this programme has a staff role. Remove it first.' using errcode = '42501';
  end if;

  select count(*), count(*) filter (where d.signature_path is not null)
    into v_days, v_signed
    from public.intern_days d join public.profiles p on p.id = d.intern_id
   where p.programme_id = p_programme_id;

  for v_id in select id from public.profiles where programme_id = p_programme_id loop
    v_paths := v_paths || public.admin_delete_student(v_id, 'Programme deleted: ' || v_prog.name || ' (' || v_reason || ')');
    v_interns := v_interns + 1;
  end loop;

  update public.programmes
     set status = 'deleted', deleted_at = now(),
         deleted_summary = jsonb_build_object('interns', v_interns, 'days', v_days, 'signatures', v_signed)
   where id = p_programme_id;
  perform private.write_audit('delete_programme_records', 'programmes', p_programme_id::text, null,
    jsonb_build_object('name', v_prog.name, 'interns', v_interns, 'days', v_days, 'signatures', v_signed), v_reason);
  return jsonb_build_object('interns', v_interns, 'days', v_days, 'signatures', v_signed, 'paths', to_jsonb(v_paths));
end;
$$;

revoke all on function
  public.save_programme(uuid, text, date, date),
  public.set_intern_programme(uuid[], uuid, text),
  public.delete_programme_records(uuid, text, text)
  from public, anon;
grant execute on function
  public.save_programme(uuid, text, date, date),
  public.set_intern_programme(uuid[], uuid, text),
  public.delete_programme_records(uuid, text, text)
  to authenticated;
