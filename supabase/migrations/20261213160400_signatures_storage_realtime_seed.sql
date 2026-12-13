-- Signature storage, live updates and starting data.

-- ---------- Private bucket for signature images ----------
-- Path: {session_id}/{student_id}.png, PNG only, max 200 KB.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('signatures', 'signatures', false, 204800, array['image/png'])
on conflict (id) do update
  set public = false, file_size_limit = 204800, allowed_mime_types = array['image/png'];

-- A student may upload (or replace) their own signature for an open
-- register of their class, until they have signed it.
create function private.can_upload_signature(p_name text) returns boolean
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
       and s.class_id = private.current_class(v_uid)
  ) and exists (
    select 1 from public.profiles where id = v_uid and status = 'active'
  ) and not exists (
    select 1 from public.attendance_entries e
     where e.session_id = v_session_id and e.student_id = v_uid
  );
end;
$$;

-- Owner or staff of that class may read a signature.
create function private.can_read_signature(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[] := string_to_array(p_name, '/');
  v_class uuid;
begin
  if array_length(v_parts, 1) <> 2 or v_parts[1] !~ '^[0-9a-f-]{36}$' then
    return false;
  end if;
  if v_parts[2] = auth.uid()::text || '.png' then
    return true;
  end if;
  select class_id into v_class from public.attendance_sessions where id = v_parts[1]::uuid;
  return v_class is not null and private.can_view_class(v_class);
end;
$$;

revoke all on function private.can_upload_signature(text), private.can_read_signature(text)
  from public, anon;
grant execute on function private.can_upload_signature(text), private.can_read_signature(text)
  to authenticated;

create policy "signatures: student upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'signatures' and private.can_upload_signature(name));

create policy "signatures: student replace own before signing" on storage.objects
  for update to authenticated
  using (bucket_id = 'signatures' and private.can_upload_signature(name))
  with check (bucket_id = 'signatures' and private.can_upload_signature(name));

create policy "signatures: owner and class staff read" on storage.objects
  for select to authenticated
  using (bucket_id = 'signatures' and private.can_read_signature(name));

-- ---------- Live register ----------
-- Realtime applies the same RLS, so staff only receive their classes' rows.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.attendance_entries, public.attendance_sessions;
  end if;
end;
$$;

-- ---------- Starting data ----------

insert into public.classes (code, name) values
  ('SYS', 'System Support'),
  ('TECH', 'Technical Support')
on conflict (code) do nothing;

-- coordinates stay null until measured on site
insert into public.system_settings (id) values (true) on conflict (id) do nothing;
