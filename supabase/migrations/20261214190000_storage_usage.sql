-- How much of the Supabase Free plan the app uses, for the meter in
-- Admin > Settings: signature images (1 GB file storage on Free) and the
-- database (500 MB on Free). Read-only; super admin and manager only.

create function public.storage_usage()
returns table (signature_files bigint, signature_bytes bigint, database_bytes bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_view_all() then
    raise exception 'Only the super administrator or a manager can see storage use.' using errcode = '42501';
  end if;
  return query
    select count(*),
           coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint,
           pg_catalog.pg_database_size(pg_catalog.current_database())
      from storage.objects o
     where o.bucket_id = 'signatures';
end;
$$;

revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;
