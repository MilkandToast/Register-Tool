-- Access-control and attendance-rule tests. Each check runs as a real
-- database role with a JWT, the same way the API would call it.
--
-- Run on a throwaway database only (it creates users and data):
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/access_control.sql
-- A failed check stops the run with "FAIL: ...".

\set QUIET on
\o /dev/null
set client_min_messages = notice;

create schema tests;
grant usage on schema tests to anon, authenticated;

create table tests.people (name text primary key, id uuid not null);
grant select on tests.people to anon, authenticated;

create function tests.id(p_name text) returns uuid language sql stable as $$
  select id from tests.people where name = p_name;
$$;

create function tests.login(p_name text, p_aal text default 'aal2') returns void
language plpgsql as $$
begin
  if p_name is null then
    perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  else
    perform set_config('request.jwt.claims',
      jsonb_build_object('sub', tests.id(p_name), 'role', 'authenticated', 'aal', p_aal)::text, false);
  end if;
end;
$$;

create function tests.ok(p_cond boolean, p_label text) returns void
language plpgsql as $$
begin
  if p_cond is not true then
    raise exception 'FAIL: %', p_label;
  end if;
  raise notice 'ok - %', p_label;
end;
$$;

-- passes if the statement raises (any error), optionally matching a pattern
create function tests.throws(p_sql text, p_label text, p_like text default null) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if p_like is not null and sqlerrm not ilike p_like then
      raise exception 'FAIL: % (wrong error: %)', p_label, sqlerrm;
    end if;
    raise notice 'ok - % (%)', p_label, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % (no error raised)', p_label;
end;
$$;

-- rows visible to the current role
create function tests.count(p_sql text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || p_sql || ') q' into n;
  return n;
end;
$$;

-- the classroom code currently shown for a register (test helper only)
create function tests.code(p_session_id uuid) returns text
language sql stable security definer as $$
  select private.session_code(p_session_id, private.code_window());
$$;

grant execute on all functions in schema tests to anon, authenticated;

-- ---------- Fixture: people, roles, classes, settings ----------

insert into auth.users (email, raw_user_meta_data) values
  ('super@test.local', '{}'),
  ('manager@test.local', '{}'),
  ('fac.sys@test.local', '{}'),
  ('fac.tech@test.local', '{}'),
  ('stu.sys@test.local', '{"first_name":"Sipho","surname":"Dlamini","employee_number":"00123","cellphone":"+27 82 123 4567"}'),
  ('stu.sys2@test.local', '{"first_name":"Lerato","surname":"Mokoena","employee_number":"00124","cellphone":"+27821234568"}'),
  ('stu.tech@test.local', '{"first_name":"Thabo","surname":"Nkosi","employee_number":"00200","cellphone":"+27821234569"}'),
  ('stu.pending@test.local', '{"first_name":"Pending","surname":"Student","employee_number":"00300","cellphone":"+27821234570"}'),
  ('stu.gone@test.local', '{"first_name":"Gone","surname":"Student","employee_number":"00400","cellphone":"+27821234571"}');

insert into tests.people (name, id)
select split_part(email, '@', 1), id from auth.users;

select tests.ok((select count(*) from public.profiles where status = 'pending') = 9,
  'sign-up trigger creates a pending profile for every new account');
select tests.ok((select cellphone from public.profiles where id = tests.id('stu.sys')) = '+27821234567',
  'cellphone is normalised to +27 format');
select tests.ok((select employee_number from public.profiles where id = tests.id('stu.sys')) = '00123',
  'employee number keeps leading zeroes');

select tests.throws($$insert into auth.users (email, raw_user_meta_data)
  values ('dup@test.local', '{"employee_number":"00123"}')$$,
  'duplicate employee number is rejected at sign-up', '%duplicate%');

-- first super admin via the bootstrap function (SQL editor only)
select private.bootstrap_super_admin('super@test.local');

-- the rest is set up as the super admin, through the real functions
update public.profiles set status = 'active' where id <> tests.id('stu.pending');
update public.profiles set privacy_version = 'test', privacy_accepted_at = now();
delete from public.user_roles where user_id in (tests.id('super'), tests.id('manager'), tests.id('fac.sys'), tests.id('fac.tech')) and role = 'student';

select tests.login('super');
set role authenticated;
select public.set_role(tests.id('manager'), 'manager', true, 'Zamani');
select public.set_role(tests.id('fac.sys'), 'facilitator', true, 'setup');
select public.set_role(tests.id('fac.tech'), 'facilitator', true, 'Miriam');
select public.set_facilitator_class(tests.id('fac.sys'), (select id from public.classes where code = 'SYS'), true);
select public.set_facilitator_class(tests.id('fac.tech'), (select id from public.classes where code = 'TECH'), true);
select public.assign_class(tests.id('stu.sys'), (select id from public.classes where code = 'SYS'));
select public.assign_class(tests.id('stu.sys2'), (select id from public.classes where code = 'SYS'));
select public.assign_class(tests.id('stu.tech'), (select id from public.classes where code = 'TECH'));
select public.assign_class(tests.id('stu.pending'), (select id from public.classes where code = 'SYS'));
select public.assign_class(tests.id('stu.gone'), (select id from public.classes where code = 'SYS'));
-- test-only office point (not TCM's real office)
select public.update_settings(-26.000000, 28.000000, 150, 100, 15, true, true, true, 'test fixture');
reset role;

-- ---------- 1. Anonymous callers ----------

select tests.login(null);
set role anon;
select tests.throws('select * from public.profiles', 'anon cannot read profiles', '%permission denied%');
select tests.throws('select * from public.attendance_entries', 'anon cannot read attendance', '%permission denied%');
select tests.throws('select * from public.system_settings', 'anon cannot read settings', '%permission denied%');
select tests.throws($$select public.sign_attendance(gen_random_uuid(), '0000')$$,
  'anon cannot call sign_attendance', '%permission denied%');
select tests.throws($$select public.open_session(gen_random_uuid())$$,
  'anon cannot call open_session', '%permission denied%');
select tests.throws('select private.is_super_admin()', 'anon cannot call private helpers', '%permission denied%');
reset role;

-- ---------- 2. Facilitators open registers ----------

select tests.login('fac.tech');
set role authenticated;
select tests.throws($$select public.open_session((select id from public.classes where code = 'SYS'))$$,
  'Technical Support facilitator cannot open a System Support register', '%cannot open%');
select tests.ok(tests.count($$select 1 from public.classes where code = 'SYS'$$) = 0,
  'Technical Support facilitator cannot see the System Support class');
reset role;

select tests.login('fac.sys', 'aal1');
set role authenticated;
select tests.throws($$select public.open_session((select id from public.classes where code = 'SYS'))$$,
  'facilitator without two-step sign-in cannot open a register', '%cannot open%');
reset role;

select tests.login('fac.sys');
set role authenticated;
create temp table sys_session as
  select * from public.open_session((select id from public.classes where code = 'SYS'), 'Morning',
    now() - interval '1 hour', 15);
select tests.ok((select count(*) from sys_session) = 1, 'System Support facilitator opens own register');
select tests.throws($$select public.open_session((select id from public.classes where code = 'SYS'))$$,
  'a second open register for the same class is rejected', '%already open%');
reset role;
grant select on sys_session to authenticated;

select tests.login('fac.tech');
set role authenticated;
create temp table tech_session as
  select * from public.open_session((select id from public.classes where code = 'TECH'));
reset role;
grant select on tech_session to authenticated;

-- ---------- 3. Students sign ----------

select tests.login('stu.sys');
set role authenticated;

select tests.throws($$select public.sign_attendance((select id from sys_session), tests.code((select id from sys_session)), -26.0001, 28.0001, 20)$$,
  'signing without an uploaded signature is rejected', '%signature%');

select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('signatures', (select id from sys_session)::text || '/' || tests.id('stu.sys2')::text || '.png')$$,
  'student cannot upload a signature under another student''s name', '%row-level security%');
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('signatures', (select id from tech_session)::text || '/' || tests.id('stu.sys')::text || '.png')$$,
  'student cannot upload a signature for another class''s register', '%row-level security%');

insert into storage.objects (bucket_id, name)
  values ('signatures', (select id from sys_session)::text || '/' || tests.id('stu.sys')::text || '.png');
select tests.ok(true, 'student uploads own signature for own open register');

select tests.ok((public.sign_attendance((select id from sys_session), tests.code((select id from sys_session)), -25.9, 28.0, 20) ->> 'code') = 'outside',
  'signing 11 km from the office is rejected with a reason');
select tests.ok((public.sign_attendance((select id from sys_session), tests.code((select id from sys_session)), -26.0001, 28.0001, 500) ->> 'code') = 'low_accuracy',
  'signing with 500 m GPS accuracy is rejected');
select tests.ok((public.sign_attendance((select id from sys_session), tests.code((select id from sys_session)), null, null, null) ->> 'code') = 'unavailable',
  'signing without location is rejected');

select tests.throws($$select public.sign_attendance((select id from tech_session), tests.code((select id from tech_session)), -26.0001, 28.0001, 20)$$,
  'student cannot sign the other class''s register', '%not for your class%');

select tests.ok((public.sign_attendance((select id from sys_session), tests.code((select id from sys_session)), -26.0003, 28.0003, 20) ->> 'ok')::boolean,
  'student inside the geofence signs successfully');
select tests.ok((select is_late from public.attendance_entries where student_id = tests.id('stu.sys')),
  'entry is marked late from server time (session started 1 hour ago, 15 min grace)');
select tests.throws($$select public.sign_attendance((select id from sys_session), tests.code((select id from sys_session)), -26.0003, 28.0003, 20)$$,
  'second signature for the same register is rejected', '%already signed%');

select tests.throws($$insert into public.attendance_entries (session_id, class_id, student_id, status,
  signed_at, first_name_snapshot, surname_snapshot, signature_path, created_via)
  select id, class_id, tests.id('stu.sys2'), 'signed', now() - interval '2 hours', 'x', 'y', 'z', 'student' from sys_session$$,
  'student cannot insert attendance rows directly', '%permission denied%');
select tests.throws($$update public.attendance_entries set signed_at = now() - interval '3 hours'$$,
  'student cannot change their signing time', '%permission denied%');
select tests.throws($$update public.profiles set employee_number = '99999' where id = auth.uid()$$,
  'student cannot change their own employee number', '%permission denied%');
select tests.throws($$update public.profiles set status = 'active' where id = auth.uid()$$,
  'student cannot change their own account status', '%permission denied%');
select tests.throws($$select public.set_role(auth.uid(), 'super_admin', true)$$,
  'student cannot grant themselves a role', '%super administrator%');
update public.profiles set cellphone = '+27820000000' where id = auth.uid();
select tests.ok((select cellphone from public.profiles where id = auth.uid()) = '+27820000000',
  'student can update their own cellphone');

select tests.ok(tests.count('select 1 from public.profiles') = 1, 'student sees only their own profile');
select tests.ok(tests.count('select 1 from public.attendance_entries') = 1, 'student sees only their own entries');
select tests.ok(tests.count('select 1 from public.location_checks') = 0, 'student cannot read location checks');
select tests.ok(tests.count('select 1 from public.audit_logs') = 0, 'student cannot read the audit log');
select tests.ok(tests.count('select 1 from public.system_settings') = 0, 'student cannot read settings');
select tests.ok(tests.count('select 1 from public.attendance_sessions') = 1, 'student sees only their own class''s registers');
reset role;

-- other student reads
select tests.login('stu.sys2');
set role authenticated;
select tests.ok(tests.count($$select 1 from storage.objects where name like '%' || tests.id('stu.sys')::text || '%'$$) = 0,
  'student cannot read another student''s signature image');
reset role;

-- pending and deactivated students
select tests.login('super');
set role authenticated;
select public.set_account_status(tests.id('stu.gone'), 'deactivated', 'left the programme');
reset role;

select tests.login('stu.pending');
set role authenticated;
select tests.throws($$select public.sign_attendance((select id from sys_session), tests.code((select id from sys_session)), -26.0003, 28.0003, 20)$$,
  'pending (unapproved) student cannot sign', '%not active%');
reset role;
select tests.login('stu.gone');
set role authenticated;
select tests.throws($$select public.sign_attendance((select id from sys_session), tests.code((select id from sys_session)), -26.0003, 28.0003, 20)$$,
  'deactivated student cannot sign', '%not active%');
reset role;

-- ---------- 4. Staff visibility ----------

select tests.login('fac.sys');
set role authenticated;
select tests.ok(tests.count('select 1 from public.attendance_entries') = 1,
  'System Support facilitator sees the signed entry');
select tests.ok(tests.count('select 1 from public.location_checks') = 4,
  'facilitator sees every signing attempt for their class');
select tests.ok(tests.count($$select 1 from public.profiles where id = tests.id('stu.tech')$$) = 0,
  'System Support facilitator cannot see Technical Support students');
select tests.ok(tests.count('select 1 from public.attendance_sessions') = 1,
  'System Support facilitator sees only their class''s registers');
select tests.ok(tests.count('select 1 from public.audit_logs') = 0, 'facilitator cannot read the audit log');
select tests.ok(tests.count($$select 1 from storage.objects where bucket_id = 'signatures'$$) = 1,
  'facilitator can read signatures for their class');
select tests.throws($$select public.update_settings(0, 0, 150, 100, 15, false, false, false)$$,
  'facilitator cannot change settings', '%super administrator%');
select tests.throws($$select public.assign_class(tests.id('stu.tech'), (select id from public.classes where code = 'SYS'))$$,
  'facilitator cannot change class allocation', '%super administrator%');
reset role;

select tests.login('fac.tech');
set role authenticated;
select tests.ok(tests.count('select 1 from public.attendance_entries') = 0,
  'Technical Support facilitator cannot see System Support entries');
select tests.ok(tests.count($$select 1 from storage.objects where bucket_id = 'signatures'$$) = 0,
  'Technical Support facilitator cannot read System Support signatures');
select tests.throws($$select public.close_session((select id from sys_session))$$,
  'Technical Support facilitator cannot close a System Support register', '%cannot close%');
select tests.throws($$select public.correct_entry((select id from sys_session), tests.id('stu.sys'), 'excused', 'testing reason')$$,
  'Technical Support facilitator cannot correct a System Support entry', '%cannot correct%');
reset role;

select tests.login('manager');
set role authenticated;
select tests.ok(tests.count('select 1 from public.attendance_sessions') = 2, 'manager sees registers for both classes');
select tests.ok(tests.count('select 1 from public.attendance_entries') = 1, 'manager sees attendance entries');
select tests.ok(tests.count('select 1 from public.audit_logs') > 0, 'manager can read the audit log');
select tests.throws($$select public.open_session((select id from public.classes where code = 'TECH'))$$,
  'manager cannot open a register', '%cannot open%');
select tests.throws($$select public.close_session((select id from tech_session))$$,
  'manager cannot close a register', '%cannot close%');
select tests.throws($$select public.update_settings(0, 0, 150, 100, 15, false, false, false)$$,
  'manager cannot change settings', '%super administrator%');
select tests.throws($$delete from public.audit_logs$$, 'manager cannot delete audit rows', '%permission denied%');
reset role;

select tests.login('manager', 'aal1');
set role authenticated;
select tests.ok(tests.count('select 1 from public.attendance_entries') = 0,
  'manager without two-step sign-in sees nothing');
reset role;

-- ---------- 5. Closing and corrections ----------

select tests.login('fac.sys');
set role authenticated;
select public.close_session((select id from sys_session));
select tests.ok(
  (select count(*) from public.attendance_entries e join sys_session s on s.id = e.session_id where e.status = 'absent') = 1,
  'closing marks the one active student who did not sign as absent (not pending or deactivated)');
select tests.throws($$select public.correct_entry((select id from sys_session), tests.id('stu.sys2'), 'excused', 'no')$$,
  'correction without a proper reason is rejected', '%reason%');
select tests.throws($$select public.correct_entry((select id from sys_session), tests.id('stu.sys2'), 'signed', 'was here really')$$,
  'staff cannot mark someone signed without a captured signature', '%no captured signature%');
select public.correct_entry((select id from sys_session), tests.id('stu.sys2'), 'excused', 'Doctor''s note supplied');
select tests.ok(tests.count($$select 1 from public.attendance_corrections where new_status = 'excused'$$) = 1,
  'facilitator correction is recorded with old value, new value and reason');
reset role;

select tests.login('stu.sys2');
set role authenticated;
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('signatures', (select id from sys_session)::text || '/' || tests.id('stu.sys2')::text || '.png')$$,
  'student cannot upload a signature after the register is closed', '%row-level security%');
select tests.throws($$select public.sign_attendance((select id from sys_session), tests.code((select id from sys_session)), -26.0003, 28.0003, 20)$$,
  'student cannot sign a closed register', '%closed%');
reset role;

-- ---------- 6. History survives deactivation ----------

select tests.login('super');
set role authenticated;
select public.set_account_status(tests.id('stu.sys'), 'deactivated', 'left the programme');
select tests.ok(tests.count($$select 1 from public.attendance_entries where student_id = tests.id('stu.sys') and status = 'signed'$$) = 1,
  'deactivating a student keeps their signed history');
select tests.ok(tests.count($$select 1 from public.audit_logs where action in
  ('open_session','close_session','correct_entry','set_account_status','assign_class','update_settings','grant_role')$$) >= 7,
  'privileged actions are written to the audit log');
select tests.throws($$select public.set_account_status(auth.uid(), 'deactivated')$$,
  'super admin cannot lock themselves out', '%own account%');
reset role;

select tests.throws($$delete from public.profiles where id = tests.id('stu.sys')$$,
  'even the database owner cannot delete a student who has attendance history', '%foreign key%');

-- ---------- 7. Deactivated staff lose their powers ----------

select tests.login('super');
set role authenticated;
select public.set_account_status(tests.id('fac.sys'), 'deactivated', 'left TCM');
select public.set_account_status(tests.id('manager'), 'deactivated', 'left TCM');
reset role;

select tests.login('fac.sys');
set role authenticated;
select tests.throws($$select public.open_session((select id from public.classes where code = 'SYS'))$$,
  'deactivated facilitator cannot open a register', '%cannot open%');
select tests.ok(tests.count('select 1 from public.attendance_entries') = 0,
  'deactivated facilitator can no longer read their class''s attendance');
select tests.ok(tests.count($$select 1 from storage.objects where bucket_id = 'signatures'$$) = 0,
  'deactivated facilitator can no longer read signatures');
reset role;

select tests.login('manager');
set role authenticated;
select tests.ok(tests.count('select 1 from public.audit_logs') = 0,
  'deactivated manager can no longer read the audit log');
select tests.ok(tests.count('select 1 from public.attendance_entries') = 0,
  'deactivated manager can no longer read attendance');
reset role;

select tests.login('super');
set role authenticated;
select public.set_account_status(tests.id('fac.sys'), 'active', 'back at TCM');
-- giving a staff role to an account waiting for approval activates it
select public.set_role(tests.id('stu.pending'), 'facilitator', true, 'new facilitator');
select tests.ok((select status from public.profiles where id = tests.id('stu.pending')) = 'active',
  'giving a staff role to a pending account activates it');
select public.set_role(tests.id('stu.pending'), 'facilitator', false, 'undo');
reset role;

-- ---------- 8. A register belongs to one day ----------

select tests.login('fac.sys');
set role authenticated;
create temp table old_session as
  select * from public.open_session((select id from public.classes where code = 'SYS'), 'Forgotten');
reset role;
grant select on old_session to authenticated;
-- pretend it was opened yesterday and never closed
update public.attendance_sessions set session_date = session_date - 1
 where id = (select id from old_session);

select tests.login('stu.sys2');
set role authenticated;
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('signatures', (select id from old_session)::text || '/' || tests.id('stu.sys2')::text || '.png')$$,
  'student cannot upload a signature for yesterday''s open register', '%row-level security%');
reset role;
-- even with a signature in place, signing is refused
insert into storage.objects (bucket_id, name)
  values ('signatures', (select id from old_session)::text || '/' || tests.id('stu.sys2')::text || '.png');
select tests.login('stu.sys2');
set role authenticated;
select tests.throws($$select public.sign_attendance((select id from old_session), tests.code((select id from old_session)), -26.0003, 28.0003, 20)$$,
  'student cannot sign a register left open from an earlier day', '%earlier day%');
reset role;

select tests.login('fac.sys');
set role authenticated;
create temp table new_session as
  select * from public.open_session((select id from public.classes where code = 'SYS'), 'Today');
select tests.ok(true, 'opening today''s register is not blocked by yesterday''s forgotten one');
reset role;
grant select on new_session to authenticated;
select tests.ok((select status from public.attendance_sessions where id = (select id from old_session)) = 'closed',
  'the forgotten register is closed automatically');
select tests.ok((select count(*) from public.attendance_entries
                  where session_id = (select id from old_session) and status = 'absent') >= 1,
  'closing the forgotten register marks absences');
select tests.ok(exists (select 1 from public.audit_logs where action = 'close_stale_session'),
  'the automatic close is in the audit log');

select tests.ok(private.close_stale_sessions() >= 1, 'nightly job closes registers left open');
select tests.ok(not exists (select 1 from public.attendance_sessions where status = 'open'),
  'no register is left open after the nightly job');
select tests.ok((select status from public.attendance_sessions where id = (select id from new_session)) = 'closed'
  and (select closed_by from public.attendance_sessions where id = (select id from new_session)) is null,
  'nightly close is recorded with no staff member as closer');

select tests.login('stu.sys2');
set role authenticated;
select tests.throws($$select private.close_stale_sessions()$$,
  'nobody can run the nightly close through the API', '%permission denied%');
reset role;

-- ---------- 9. Classroom code, optional location, privacy policy ----------

select tests.login('super');
set role authenticated;
select public.update_settings(-26.000000, 28.000000, 150, 100, 15, true, true, false, 'PC signing');
reset role;

select tests.login('fac.tech');
set role authenticated;
create temp table code_session as
  select * from public.open_session((select id from public.classes where code = 'TECH'), 'Code test');
reset role;
grant select on code_session to authenticated;

select tests.login('fac.tech');
set role authenticated;
select tests.ok((public.get_session_code((select id from code_session)) ->> 'code') ~ '^[0-9]{4}$',
  'facilitator gets a 4-digit code for their open register');
select tests.ok((public.get_session_code((select id from code_session)) ->> 'code') = tests.code((select id from code_session)),
  'the code shown is the one students must type');
select tests.ok((public.get_session_code((select id from code_session)) ->> 'expires_at')::timestamptz
  between now() and now() + interval '10 minutes', 'the code changes within 10 minutes');
reset role;

select tests.login('fac.sys');
set role authenticated;
select tests.throws($$select public.get_session_code((select id from code_session))$$,
  'facilitator cannot see another class''s code', '%not found%');
reset role;

select tests.login('stu.tech');
set role authenticated;
select tests.throws($$select public.get_session_code((select id from code_session))$$,
  'student cannot fetch the code', '%not found%');
insert into storage.objects (bucket_id, name)
  values ('signatures', (select id from code_session)::text || '/' || tests.id('stu.tech')::text || '.png');
reset role;

-- privacy policy must be accepted before signing
update public.profiles set privacy_version = null, privacy_accepted_at = null where id = tests.id('stu.tech');
select tests.login('stu.tech');
set role authenticated;
select tests.throws($$select public.sign_attendance((select id from code_session), tests.code((select id from code_session)))$$,
  'student who has not accepted the privacy policy cannot sign', '%privacy policy%');
select public.accept_privacy_policy('2026-12-13');
select tests.ok((select privacy_accepted_at is not null and privacy_version = '2026-12-13'
                   from public.profiles where id = auth.uid()),
  'student accepts the privacy policy');

select tests.ok((public.sign_attendance((select id from code_session), '99999') ->> 'code') = 'wrong_code',
  'a wrong code is rejected with a reason');
reset role;
select tests.ok((select failures from public.code_attempts where student_id = tests.id('stu.tech')) = 1,
  'the wrong code is counted');
update public.code_attempts set failures = 10 where student_id = tests.id('stu.tech');

select tests.login('stu.tech');
set role authenticated;
select tests.ok((public.sign_attendance((select id from code_session), tests.code((select id from code_session))) ->> 'code') = 'code_locked',
  'after 10 wrong codes even the right code is refused');
reset role;

select tests.login('fac.sys');
set role authenticated;
select tests.throws($$select public.reset_code_attempts((select id from code_session), tests.id('stu.tech'))$$,
  'facilitator of another class cannot unlock the student', '%cannot change%');
reset role;
select tests.login('fac.tech');
set role authenticated;
select tests.ok(tests.count('select 1 from public.code_attempts where failures >= 10') = 1,
  'facilitator sees the locked student');
select public.reset_code_attempts((select id from code_session), tests.id('stu.tech'));
reset role;

select tests.login('stu.tech');
set role authenticated;
select tests.ok((public.sign_attendance((select id from code_session), tests.code((select id from code_session))) ->> 'ok')::boolean,
  'with the right code a student signs from a PC without location when location is optional');
reset role;
select tests.ok((select result from public.location_checks lc join public.attendance_entries e on e.location_check_id = lc.id
                  where e.session_id = (select id from code_session) and e.student_id = tests.id('stu.tech')) = 'unavailable',
  'the missing location is still recorded for staff to see');

insert into auth.users (email, raw_user_meta_data)
  values ('new@test.local', '{"first_name":"New","surname":"Person","employee_number":"00500","cellphone":"+27821234572","privacy_version":"2026-12-13"}');
select tests.ok((select privacy_accepted_at is not null from public.profiles where email = 'new@test.local'),
  'accepting the privacy policy at sign-up is recorded');

-- ---------- 10. Super admin sets a temporary password ----------

insert into auth.sessions (user_id) values (tests.id('stu.sys2'));

select tests.login('fac.tech');
set role authenticated;
select tests.throws($$select public.admin_set_temporary_password(tests.id('stu.sys2'), 'Temporary123')$$,
  'facilitator cannot reset a password', '%super administrator%');
reset role;

select tests.login('super');
set role authenticated;
select tests.throws($$select public.admin_set_temporary_password(tests.id('stu.sys2'), 'short1')$$,
  'a weak temporary password is rejected', '%at least 10%');
select tests.throws($$select public.admin_set_temporary_password(auth.uid(), 'Temporary123')$$,
  'super admin cannot reset their own password here', '%your own password%');
select public.set_role(tests.id('fac.tech'), 'super_admin', true, 'second admin');
select tests.throws($$select public.admin_set_temporary_password(tests.id('fac.tech'), 'Temporary123')$$,
  'super admin cannot reset another super admin''s password', '%must reset their own%');
select public.set_role(tests.id('fac.tech'), 'super_admin', false, 'undo');
select public.admin_set_temporary_password(tests.id('stu.sys2'), 'Temporary123', 'forgot password');
reset role;

select tests.ok((select encrypted_password = extensions.crypt('Temporary123', encrypted_password)
                   from auth.users where id = tests.id('stu.sys2')),
  'the temporary password is stored hashed and works');
select tests.ok((select must_change_password from public.profiles where id = tests.id('stu.sys2')),
  'the student must choose a new password at next sign-in');
select tests.ok(not exists (select 1 from auth.sessions where user_id = tests.id('stu.sys2')),
  'the student''s other sessions are signed out');
select tests.ok(not exists (select 1 from public.audit_logs
                  where action = 'set_temporary_password' and (coalesce(after::text, '') || coalesce(reason, '')) like '%Temporary123%')
  and exists (select 1 from public.audit_logs where action = 'set_temporary_password'),
  'the reset is audited without the password');

select tests.login('stu.sys2');
set role authenticated;
select public.password_changed();
select tests.ok(not (select must_change_password from public.profiles where id = auth.uid()),
  'the student clears the flag after choosing a password');
reset role;

-- ---------- 11. Super admin deletes a student ----------

select tests.login('fac.tech');
set role authenticated;
select tests.throws($$select public.admin_delete_student(tests.id('stu.tech'))$$,
  'facilitator cannot delete a student', '%super administrator%');
reset role;

select tests.login('super');
set role authenticated;
select tests.throws($$select public.admin_delete_student(auth.uid())$$,
  'super admin cannot delete their own account', '%your own account%');
select tests.throws($$select public.admin_delete_student(tests.id('fac.tech'))$$,
  'a staff account cannot be deleted while it has staff roles', '%staff roles%');
create temp table deleted_paths as select public.admin_delete_student(tests.id('stu.tech'), 'test account') as paths;
reset role;

select tests.ok((select cardinality(paths) >= 1 from deleted_paths),
  'deleting returns the signature images to remove');
select tests.ok(not exists (select 1 from auth.users where id = tests.id('stu.tech'))
  and not exists (select 1 from public.profiles where id = tests.id('stu.tech'))
  and not exists (select 1 from public.attendance_entries where student_id = tests.id('stu.tech'))
  and not exists (select 1 from public.location_checks where student_id = tests.id('stu.tech'))
  and not exists (select 1 from public.class_memberships where student_id = tests.id('stu.tech')),
  'the student''s account and attendance records are gone');
select tests.ok(exists (select 1 from public.audit_logs where action = 'delete_student'),
  'the deletion is audited');

-- ---------- 12. Super admin deletes and restores registers and records ----------

select tests.login('fac.sys');
set role authenticated;
select tests.throws($$select public.admin_delete_session((select id from sys_session), 'wrong register')$$,
  'facilitator cannot delete a register', '%super administrator%');
reset role;
select tests.login('manager');
set role authenticated;
select tests.throws($$select public.admin_delete_session((select id from sys_session), 'wrong register')$$,
  'manager cannot delete a register', '%super administrator%');
select tests.throws($$select * from public.admin_list_deleted()$$,
  'manager cannot list deleted items', '%super administrator%');
reset role;

create temp table sys_entry as
  select id from public.attendance_entries
   where session_id = (select id from sys_session) and student_id = tests.id('stu.sys');
grant select on sys_entry to authenticated;

select tests.login('super');
set role authenticated;
select tests.throws($$select public.admin_delete_session((select id from sys_session), 'no')$$,
  'deleting a register needs a reason', '%reason%');
create temp table open_reg as
  select * from public.open_session((select id from public.classes where code = 'SYS'), 'Open test');
select public.correct_entry((select id from open_reg), tests.id('stu.sys2'), 'excused', 'On leave today');
select tests.throws($$select public.admin_delete_entry((select id from public.attendance_entries where session_id = (select id from open_reg)), 'signed by mistake')$$,
  'a record can''t be deleted from a register that is still open', '%Close the register%');
select public.admin_delete_entry((select id from sys_entry), 'Signed the wrong register');
select tests.throws($$select public.admin_delete_entry((select id from sys_entry), 'again please')$$,
  'a record can''t be deleted twice', '%already deleted%');
select tests.ok((select count(*) from public.admin_list_deleted() where kind = 'record' and id = (select id from sys_entry)) = 1,
  'the deleted record is listed for the super admin');
reset role;

select tests.login('fac.sys');
set role authenticated;
select tests.ok(tests.count($$select 1 from public.attendance_entries where id = (select id from sys_entry)$$) = 0,
  'facilitator no longer sees the deleted record');
select tests.throws($$select public.correct_entry((select id from sys_session), tests.id('stu.sys'), 'absent', 'fix the record')$$,
  'a deleted record can''t be corrected', '%was deleted%');
select tests.throws($$select * from public.admin_list_deleted()$$,
  'facilitator cannot list deleted items', '%super administrator%');
reset role;
select tests.login('stu.sys');
set role authenticated;
select tests.ok(tests.count($$select 1 from public.attendance_entries where id = (select id from sys_entry)$$) = 0,
  'student no longer sees the deleted record');
reset role;

select tests.login('super');
set role authenticated;
select public.admin_restore_entry((select id from sys_entry));
select tests.ok(tests.count($$select 1 from public.attendance_entries where id = (select id from sys_entry)$$) = 1,
  'a restored record is visible again');

create temp table sys_counts as
  select count(*) as n from public.attendance_entries where session_id = (select id from sys_session);
select public.admin_delete_session((select id from sys_session), 'Opened for the wrong class');
select tests.ok(tests.count($$select 1 from public.attendance_sessions where id = (select id from sys_session)$$) = 0,
  'a deleted register is hidden, even from the super admin''s normal views');
select tests.ok((select records from public.admin_list_deleted() where kind = 'register' and id = (select id from sys_session)) = (select n from sys_counts),
  'the deleted register is listed with its number of records');
-- deleting today's open register closes it, so a fresh one can be opened
select tests.ok((select status from public.admin_delete_session((select id from open_reg), 'Test register')) = 'closed'
  and (select count(*) from public.open_session((select id from public.classes where code = 'SYS'), 'Redo')) = 1,
  'an open register is closed when deleted, and a new one can be opened in its place');
reset role;

select tests.login('fac.sys');
set role authenticated;
select tests.ok(tests.count($$select 1 from public.attendance_sessions where id = (select id from sys_session)$$) = 0
  and tests.count($$select 1 from public.attendance_entries where session_id = (select id from sys_session)$$) = 0,
  'facilitator sees neither the deleted register nor its records');
select tests.throws($$select public.correct_entry((select id from sys_session), tests.id('stu.sys2'), 'absent', 'fix the record')$$,
  'a deleted register can''t be corrected', '%was deleted%');
reset role;
select tests.login('manager');
set role authenticated;
select tests.ok(tests.count($$select 1 from public.attendance_entries where session_id = (select id from sys_session)$$) = 0,
  'manager does not see records of a deleted register');
reset role;
select tests.login('stu.sys');
set role authenticated;
select tests.ok(tests.count($$select 1 from public.attendance_entries where session_id = (select id from sys_session)$$) = 0,
  'student does not see their record in a deleted register');
reset role;

select tests.login('super');
set role authenticated;
select public.admin_restore_session((select id from sys_session), 'Deleted by mistake');
select tests.ok(tests.count($$select 1 from public.attendance_entries where session_id = (select id from sys_session)$$) = (select n from sys_counts),
  'restoring a register brings back all of its records');
reset role;
select tests.ok((select count(*) from public.audit_logs
                  where action in ('delete_entry', 'restore_entry', 'delete_session', 'restore_session')) = 5,
  'every delete and restore is audited');

-- ---------- Storage meter ----------

insert into storage.objects (bucket_id, name, metadata) values
  ('signatures', 'meter-test/a.png', '{"size": 4000}'),
  ('signatures', 'meter-test/b.png', '{"size": 6000}');

select tests.login('super');
set role authenticated;
select tests.ok((select signature_bytes from public.storage_usage()) = 10000
  and (select signature_files from public.storage_usage()) >= 2
  and (select database_bytes from public.storage_usage()) > 0,
  'super admin sees signature storage and database size');
reset role;
select tests.login('manager');
set role authenticated;
select tests.throws('select * from public.storage_usage()', 'deactivated manager cannot see storage use', '%super administrator or a manager%');
reset role;
select tests.login('super');
set role authenticated;
select public.set_account_status(tests.id('manager'), 'active', 'back at TCM');
reset role;
select tests.login('manager');
set role authenticated;
select tests.ok((select signature_bytes from public.storage_usage()) = 10000, 'manager sees storage use');
reset role;
select tests.login('fac.sys');
set role authenticated;
select tests.throws('select * from public.storage_usage()', 'facilitator cannot see storage use', '%super administrator or a manager%');
reset role;
select tests.login('stu.sys');
set role authenticated;
select tests.throws('select * from public.storage_usage()', 'student cannot see storage use', '%super administrator or a manager%');
reset role;
select tests.login(null);
set role anon;
select tests.throws('select * from public.storage_usage()', 'anon cannot see storage use', '%permission denied%');
reset role;

-- ---------- 13. Workplace interns ----------

select tests.login(null);
set role anon;
select tests.ok(tests.count('select 1 from public.regions') = 5, 'the sign-up page can list the regions');
reset role;

select tests.throws($$insert into auth.users (email, raw_user_meta_data) values ('intern@gmail.com',
  jsonb_build_object('participant_type','intern','first_name','A','surname','B','employee_number','I900',
    'region_id',(select id from public.regions where name = 'Gauteng'),'work_location','Midrand','department','IT','mentor_name','Jane Doe'))$$,
  'an intern must use a TCM email address', '%profiles_intern_details%');
select tests.throws($$insert into auth.users (email, raw_user_meta_data) values ('intern.x@tcm.co.za',
  jsonb_build_object('participant_type','intern','first_name','A','surname','B','employee_number','I901',
    'region_id',(select id from public.regions where name = 'Gauteng'),'work_location','Midrand','department','IT','mentor_name','MAN12345'))$$,
  'a manager or mentor is a name, not a staff number', '%profiles_intern_details%');
select tests.throws($$insert into auth.users (email, raw_user_meta_data) values ('intern.y@tcm.co.za',
  jsonb_build_object('participant_type','intern','first_name','A','surname','B','employee_number','I902',
    'work_location','Midrand','department','IT','mentor_name','Jane Doe'))$$,
  'an intern must choose a region', '%profiles_intern_details%');

insert into auth.users (email, raw_user_meta_data) values
  ('Intern.GP@TCMAcademy.co.za', jsonb_build_object('participant_type','intern','first_name','Naledi','surname','Khumalo',
    'employee_number','MAN001','cellphone','+27820000001',
    'region_id',(select id from public.regions where name = 'Gauteng'),'work_location',' Midrand ','department','Service Desk','mentor_name','Jane Doe')),
  ('intern.kzn@tcm.co.za', jsonb_build_object('participant_type','intern','first_name','Ayanda','surname','Zulu',
    'employee_number','MAN002',
    'region_id',(select id from public.regions where name = 'KZN'),'work_location','Durban','department','Field Support','mentor_name','John Smith'));
insert into tests.people (name, id)
select lower(split_part(email, '@', 1)), id from auth.users where email ilike 'intern.%';

select tests.ok((select participant_type = 'intern' and cellphone is null and work_location = 'Midrand'
                   and email = 'intern.gp@tcmacademy.co.za' and status = 'pending'
                 from public.profiles where id = tests.id('intern.gp')),
  'intern sign-up keeps work details, stores no cellphone and waits for approval');
select tests.ok((select participant_type from public.profiles where id = tests.id('stu.sys')) = 'student',
  'existing accounts stay classroom learners');

-- pending intern cannot sign
select tests.login('intern.gp');
set role authenticated;
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('signatures', 'intern/' || private.today_sa() || '/' || auth.uid() || '.png')$$,
  'a pending intern cannot upload a signature', '%row-level security%');
select tests.throws('select public.sign_intern_day()', 'a pending intern cannot sign', '%not active%');
reset role;

select tests.login('super');
set role authenticated;
select public.set_account_status(tests.id('intern.gp'), 'active', 'approved');
select public.set_account_status(tests.id('intern.kzn'), 'active', 'approved');
reset role;
update public.profiles set privacy_version = 'test', privacy_accepted_at = now()
 where id in (tests.id('intern.gp'), tests.id('intern.kzn'));

select tests.login('intern.gp');
set role authenticated;
select tests.throws('select public.sign_intern_day()', 'signing without an uploaded signature is rejected', '%upload not found%');
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('signatures', 'intern/' || private.today_sa() || '/' || tests.id('intern.kzn') || '.png')$$,
  'an intern cannot upload a signature under another intern''s name', '%row-level security%');
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('signatures', 'intern/' || (private.today_sa() - 1) || '/' || auth.uid() || '.png')$$,
  'an intern cannot upload a signature for another day', '%row-level security%');
select tests.throws($$insert into storage.objects (bucket_id, name)
  values ('signatures', (select id from public.attendance_sessions limit 1)::text || '/' || auth.uid() || '.png')$$,
  'an intern cannot upload to a classroom register', '%row-level security%');
insert into storage.objects (bucket_id, name)
  values ('signatures', 'intern/' || private.today_sa() || '/' || auth.uid() || '.png');
select tests.ok(true, 'an intern uploads their own signature for today');
select tests.ok((public.sign_intern_day(-26.1, 28.05, 30) ->> 'ok')::boolean, 'an intern signs in from anywhere');
select tests.ok((public.sign_intern_day() ->> 'code') = 'already_signed', 'an intern signs only once a day');
select tests.ok((select department_snapshot = 'Service Desk' and mentor_name_snapshot = 'Jane Doe'
                   and region_id = (select id from public.regions where name = 'Gauteng')
                 from public.intern_days where intern_id = auth.uid()),
  'the day keeps the intern''s details when they signed');
with u as (update storage.objects set metadata = '{}'
  where name = 'intern/' || private.today_sa() || '/' || auth.uid() || '.png' returning 1)
select tests.ok(count(*) = 0, 'after signing, the signature cannot be replaced') from u;
select tests.ok(tests.count($$select 1 from storage.objects where name like 'intern/%'$$) = 1,
  'an intern can read only their own signature image');
select tests.throws($$select public.sign_attendance((select id from public.attendance_sessions limit 1), '0000', null, null, null)$$,
  'an intern cannot sign a classroom register');
select tests.throws($$insert into public.intern_days (intern_id, day, signature_path, first_name_snapshot, surname_snapshot)
  values (auth.uid(), private.today_sa() - 1, 'x', 'a', 'b')$$,
  'an intern cannot add days directly', '%permission denied%');
select tests.throws($$update public.profiles set mentor_name = 'Someone' where id = auth.uid()$$,
  'an intern cannot change work details directly', '%permission denied%');
select tests.throws($$select public.update_intern_details(auth.uid(), (select id from public.regions where name = 'KZN'), 'Durban', 'IT', '12345')$$,
  'a staff number is refused as a mentor name', '%not their staff number%');
select public.update_intern_details(auth.uid(), (select id from public.regions where name = 'Gauteng'), 'Rosebank', 'Service Desk', 'Mary Jones');
select tests.ok((select work_location = 'Rosebank' and mentor_name = 'Mary Jones' from public.profiles where id = auth.uid()),
  'an intern updates their own work details');
select tests.ok((select mentor_name_snapshot from public.intern_days where intern_id = auth.uid()) = 'Jane Doe',
  'changing details does not rewrite signed days');
select tests.throws($$select public.update_intern_details(tests.id('intern.kzn'), (select id from public.regions where name = 'KZN'), 'X', 'Y', 'Some One')$$,
  'an intern cannot change another intern''s details', '%your own details%');
reset role;

select tests.login('intern.kzn');
set role authenticated;
select tests.ok(tests.count('select 1 from public.intern_days') = 0, 'an intern cannot see other interns'' days');
select tests.ok(tests.count($$select 1 from storage.objects where name like 'intern/%'$$) = 0,
  'an intern cannot read other interns'' signatures');
reset role;

select tests.login('fac.sys');
set role authenticated;
select tests.ok(tests.count('select 1 from public.intern_days') = 0, 'a facilitator cannot see intern days');
select tests.ok(tests.count($$select 1 from public.profiles where participant_type = 'intern'$$) = 0,
  'a facilitator cannot see intern profiles');
select tests.ok(tests.count($$select 1 from storage.objects where name like 'intern/%'$$) = 0,
  'a facilitator cannot read intern signatures');
reset role;

select tests.login('manager');
set role authenticated;
select tests.ok(tests.count('select 1 from public.intern_days') = 1, 'the manager sees intern days');
select tests.ok(tests.count($$select 1 from storage.objects where name like 'intern/%'$$) = 1,
  'the manager can read intern signatures');
reset role;

select tests.login('super');
set role authenticated;
select tests.ok(tests.count('select 1 from public.intern_days') = 1
  and tests.count($$select 1 from public.profiles where participant_type = 'intern'$$) = 2,
  'the super admin sees every intern and their days');
select public.update_intern_details(tests.id('intern.kzn'), (select id from public.regions where name = 'KZN'), 'Pietermaritzburg', 'Field Support', 'John Smith', 'moved site');
select tests.throws($$select public.update_intern_details(tests.id('stu.sys'), (select id from public.regions where name = 'KZN'), 'X', 'Y', 'Some One')$$,
  'intern details cannot be set on a classroom learner', '%intern not found%');
create temp table intern_deleted as select public.admin_delete_student(tests.id('intern.gp'), 'programme completed') as paths;
reset role;
select tests.ok((select paths = array['intern/' || private.today_sa() || '/' || tests.id('intern.gp') || '.png'] from intern_deleted),
  'deleting an intern returns their signature images to remove');
select tests.ok(not exists (select 1 from public.intern_days where intern_id = tests.id('intern.gp'))
  and not exists (select 1 from public.profiles where id = tests.id('intern.gp')),
  'deleting an intern removes their account and days');
select tests.ok((select (before ->> 'intern_days_deleted')::int = 1 from public.audit_logs
                  where action = 'delete_student' and target_id = tests.id('intern.gp')::text),
  'the intern deletion is audited with the number of days removed');
select tests.ok(exists (select 1 from public.audit_logs where action = 'update_intern_details' and reason = 'moved site'),
  'changes to intern details are audited');

-- deactivated interns cannot sign
select tests.login('super');
set role authenticated;
select public.set_account_status(tests.id('intern.kzn'), 'deactivated', 'left');
reset role;
select tests.login('intern.kzn');
set role authenticated;
select tests.throws('select public.sign_intern_day()', 'a deactivated intern cannot sign', '%not active%');
reset role;

-- ---------- 14. Intern roster ----------

-- a waiting intern who is on the sheet, one who isn't, one who will resign
insert into auth.users (email, raw_user_meta_data) values
  ('roster.wait@tcmacademy.co.za', jsonb_build_object('participant_type','intern','first_name','Wait','surname','Ing',
    'employee_number','RW100','region_id',(select id from public.regions where name = 'KZN'),
    'work_location','Durban','department','IT','mentor_name','Jane Doe')),
  ('roster.none@tcmacademy.co.za', jsonb_build_object('participant_type','intern','first_name','Not','surname','Listed',
    'employee_number','RN100','region_id',(select id from public.regions where name = 'KZN'),
    'work_location','Durban','department','IT','mentor_name','Jane Doe')),
  ('roster.quit@tcm.co.za', jsonb_build_object('participant_type','intern','first_name','Will','surname','Quit',
    'employee_number','RQ100','region_id',(select id from public.regions where name = 'Gauteng'),
    'work_location','Midrand','department','IT','mentor_name','Jane Doe'));
insert into tests.people (name, id)
select split_part(email, '@', 1), id from auth.users where email like 'roster.%';
update public.profiles set status = 'active' where id = tests.id('roster.quit');

select tests.login('fac.sys');
set role authenticated;
select tests.throws($$select public.import_intern_roster('[]'::jsonb)$$, 'a facilitator cannot import the roster', '%super administrator%');
select tests.ok(tests.count('select 1 from public.intern_roster') = 0, 'a facilitator cannot read the roster');
reset role;
select tests.login('manager');
set role authenticated;
select tests.throws($$select public.import_intern_roster('[]'::jsonb)$$, 'the manager cannot import the roster', '%super administrator%');
reset role;
select tests.login(null);
set role anon;
select tests.throws($$select public.import_intern_roster('[]'::jsonb)$$, 'anon cannot import the roster', '%permission denied%');
reset role;

select tests.login('super');
set role authenticated;
select tests.throws($$select public.import_intern_roster('[{"email":"x@gmail.com","employee_number":"X1","status":"active"}]'::jsonb)$$,
  'the roster only takes TCM email addresses', '%intern_roster_email_check%');
create temp table import1 as select public.import_intern_roster(jsonb_build_array(
  jsonb_build_object('email','Roster.Wait@TCMAcademy.co.za','employee_number','rw100','first_name','Wait','surname','Ing','region','Gauteng','status','active'),
  jsonb_build_object('email','roster.new@tcmacademy.co.za','employee_number','RNEW1','first_name','New','surname','Person','region','Western Cape','status','active'),
  jsonb_build_object('email',null,'employee_number','RQ100','first_name','Will','surname','Quit','region','Gauteng','status','resigned')
), 'December sheet') as r;
reset role;
select tests.ok((select (r ->> 'added')::int = 3 and (r ->> 'approved')::int = 1 and (r ->> 'deactivated')::int = 1 from import1),
  'import adds rows, approves a matching waiting intern and deactivates a resigned one');
select tests.ok((select status = 'active' from public.profiles where id = tests.id('roster.wait')),
  'a waiting intern on the roster is approved');
select tests.ok((select status = 'pending' from public.profiles where id = tests.id('roster.none')),
  'an intern who is not on the roster still waits for approval');
select tests.ok((select status = 'deactivated' from public.profiles where id = tests.id('roster.quit')),
  'a resigned intern is deactivated (matched by MAN number)');
select tests.ok((select email from public.intern_roster where employee_number = 'RW100') = 'roster.wait@tcmacademy.co.za',
  'roster emails and MAN numbers are normalised');
select tests.ok(exists (select 1 from public.audit_logs where action = 'import_intern_roster' and reason = 'December sheet'),
  'the import is audited');

select tests.login('super');
set role authenticated;
create temp table import2 as select public.import_intern_roster(jsonb_build_array(
  jsonb_build_object('email','roster.wait@tcmacademy.co.za','employee_number','RW100','first_name','Wait','surname','Ing','region','Gauteng','status','active'),
  jsonb_build_object('email','roster.new@tcmacademy.co.za','employee_number','RNEW1','first_name','New','surname','Persons','region','Western Cape','status','active')
)) as r;
reset role;
select tests.ok((select (r ->> 'added')::int = 0 and (r ->> 'updated')::int = 1 and (r ->> 'unchanged')::int = 1 from import2),
  're-importing adds nothing twice and only updates what changed');

-- sign-up matching: email and MAN number must both match
insert into auth.users (email, raw_user_meta_data) values
  ('roster.new@tcmacademy.co.za', jsonb_build_object('participant_type','intern','first_name','New','surname','Person',
    'employee_number','rnew1','region_id',(select id from public.regions where name = 'KZN'),
    'work_location','Cape Town CBD','department','IT','mentor_name','Jane Doe'));
select tests.ok((select status = 'active' and region_id = (select id from public.regions where name = 'Western Cape')
                 from public.profiles where email = 'roster.new@tcmacademy.co.za'),
  'signing up with an email and MAN number on the roster is approved straight away, in the roster''s region');
delete from public.intern_roster where email = 'roster.wait@tcmacademy.co.za';
insert into public.intern_roster (email, employee_number, region_id) values
  ('roster.other@tcm.co.za', 'ROTH1', (select id from public.regions where name = 'KZN'));
insert into auth.users (email, raw_user_meta_data) values
  ('roster.other@tcm.co.za', jsonb_build_object('participant_type','intern','first_name','Other','surname','One',
    'employee_number','WRONG1','region_id',(select id from public.regions where name = 'KZN'),
    'work_location','Durban','department','IT','mentor_name','Jane Doe'));
select tests.ok((select status = 'pending' from public.profiles where email = 'roster.other@tcm.co.za'),
  'a roster email with a different MAN number is not approved automatically');
insert into auth.users (email, raw_user_meta_data) values
  ('roster.student@tcmacademy.co.za', jsonb_build_object('first_name','Class','surname','Room','employee_number','ROTH2','cellphone','+27821230000'));
select tests.ok((select status = 'pending' and participant_type = 'student' from public.profiles where email = 'roster.student@tcmacademy.co.za'),
  'classroom sign-ups are not affected by the roster');
insert into public.intern_roster (email, other_email, employee_number, region_id) values
  ('roster.two@tcmacademy.co.za', 'roster.two@tcm.co.za', 'RTWO1', (select id from public.regions where name = 'KZN'));
insert into auth.users (email, raw_user_meta_data) values
  ('roster.two@tcm.co.za', jsonb_build_object('participant_type','intern','first_name','Two','surname','Mails',
    'employee_number','RTWO1','region_id',(select id from public.regions where name = 'KZN'),
    'work_location','Durban','department','IT','mentor_name','Jane Doe'));
select tests.ok((select status = 'active' from public.profiles where email = 'roster.two@tcm.co.za'),
  'an intern listed with two email addresses is matched on either');

-- the super admin marks a missed intern day present, with a reason
insert into auth.users (email, raw_user_meta_data) values
  ('intern.fix@tcmacademy.co.za', jsonb_build_object('participant_type','intern','first_name','Naledi','surname','Fix',
    'employee_number','FX101','region_id',(select id from public.regions where name = 'Gauteng'),
    'work_location','Midrand','department','IT','mentor_name','Jane Doe'));
insert into tests.people (name, id) select 'intern.fix', id from auth.users where email = 'intern.fix@tcmacademy.co.za';
update public.profiles set created_at = now() - interval '30 days', status = 'active' where id = tests.id('intern.fix');
create temp table missed as select date_trunc('week', private.today_sa() - 7)::date as d;
grant select on missed to authenticated;
select tests.login('intern.fix');
set role authenticated;
select tests.throws($$select public.admin_mark_intern_present(tests.id('intern.fix'), (select d from missed), 'forgot')$$,
  'an intern cannot mark themselves present', '%super administrator%');
reset role;
select tests.login('manager');
set role authenticated;
select tests.throws($$select public.admin_mark_intern_present(tests.id('intern.fix'), (select d from missed), 'forgot')$$,
  'a manager cannot mark an intern present');
reset role;
select tests.login('super');
set role authenticated;
select tests.throws($$select public.admin_mark_intern_present(tests.id('intern.fix'), (select d from missed), ' ')$$,
  'marking present needs a reason', '%reason%');
select tests.throws($$select public.admin_mark_intern_present(tests.id('intern.fix'), private.today_sa() + 1, 'forgot')$$,
  'a future day cannot be marked', '%already started%');
select tests.throws($$select public.admin_mark_intern_present(tests.id('intern.fix'), (select d from missed) - 1, 'forgot')$$,
  'a weekend cannot be marked', '%weekend%');
select tests.throws($$select public.admin_mark_intern_present(tests.id('intern.fix'), private.today_sa() - 60, 'forgot')$$,
  'a day before the intern joined cannot be marked', '%no account%');
select tests.throws($$select public.admin_mark_intern_present(tests.id('fac.sys'), (select d from missed), 'forgot')$$,
  'only interns can be marked', '%Intern not found%');
select public.admin_mark_intern_present(tests.id('intern.fix'), (select d from missed), 'At work, forgot to sign');
select tests.throws($$select public.admin_mark_intern_present(tests.id('intern.fix'), (select d from missed), 'again')$$,
  'a day cannot be marked twice', '%already present%');
reset role;
select tests.ok((select source = 'admin' and signature_path is null and correction_reason = 'At work, forgot to sign'
                   and corrected_by = tests.id('super') and first_name_snapshot = 'Naledi'
                 from public.intern_days where intern_id = tests.id('intern.fix') and day = (select d from missed)),
  'the marked day records who marked it, why, and the intern''s details');
select tests.ok(exists (select 1 from public.audit_logs where action = 'admin_mark_intern_present' and reason = 'At work, forgot to sign'),
  'marking present is audited');
select tests.throws($$insert into public.intern_days (intern_id, day, signature_path, source, first_name_snapshot, surname_snapshot)
                      values (tests.id('intern.kzn'), current_date - 100, null, 'signed', 'A', 'B')$$,
  'a signed day must have a signature');
select tests.login('intern.fix');
set role authenticated;
select tests.ok((select count(*) = 1 from public.intern_days where day = (select d from missed)),
  'the intern sees the day marked present');
select tests.throws($$select public.admin_unmark_intern_present(tests.id('intern.fix'), (select d from missed), 'mistake')$$,
  'an intern cannot undo a marked day', '%super administrator%');
reset role;
select tests.login('super');
set role authenticated;
select tests.throws($$select public.admin_unmark_intern_present(tests.id('intern.fix'), private.today_sa() - 200, 'mistake')$$,
  'only admin-marked days can be undone', '%Only days marked%');
select public.admin_unmark_intern_present(tests.id('intern.fix'), (select d from missed), 'Marked the wrong day');
reset role;
select tests.ok(not exists (select 1 from public.intern_days where intern_id = tests.id('intern.fix') and day = (select d from missed)),
  'undo removes the marked day');
select tests.ok(exists (select 1 from public.audit_logs where action = 'admin_unmark_intern_present' and reason = 'Marked the wrong day'),
  'undo is audited');

-- daily backup downloads are logged for the reminder
select tests.login('fac.sys');
set role authenticated;
select public.record_backup_download(private.today_sa(), 'class:x', 'pdf');
reset role;
select tests.ok(not exists (select 1 from public.audit_logs where action = 'download_backup'),
  'a facilitator''s download is not logged as the daily backup');
select tests.login('super');
set role authenticated;
select public.record_backup_download(private.today_sa(), 'all', 'pdf');
select tests.ok(exists (select 1 from public.audit_logs where action = 'download_backup' and target_id = private.today_sa()::text),
  'the super admin sees today''s backup download');
reset role;
select tests.login(null);
set role anon;
select tests.throws($$select public.record_backup_download(current_date, 'all', 'pdf')$$, 'anon cannot log backups');
select tests.throws($$select public.admin_mark_intern_present(gen_random_uuid(), current_date, 'xxx')$$, 'anon cannot mark interns present');
reset role;

-- programmes: tag interns, then delete a completed programme in one step
insert into auth.users (email, raw_user_meta_data) values
  ('intern.p1@tcmacademy.co.za', jsonb_build_object('participant_type','intern','first_name','Pro','surname','One',
    'employee_number','PR101','region_id',(select id from public.regions where name = 'Gauteng'),
    'work_location','Midrand','department','IT','mentor_name','Jane Doe')),
  ('intern.p2@tcmacademy.co.za', jsonb_build_object('participant_type','intern','first_name','Pro','surname','Two',
    'employee_number','PR102','region_id',(select id from public.regions where name = 'Gauteng'),
    'work_location','Midrand','department','IT','mentor_name','Jane Doe'));
insert into tests.people (name, id) select lower(split_part(email, '@', 1)), id from auth.users where email in ('intern.p1@tcmacademy.co.za', 'intern.p2@tcmacademy.co.za');
update public.profiles set created_at = now() - interval '30 days', status = 'active' where id in (tests.id('intern.p1'), tests.id('intern.p2'));
insert into public.intern_days (intern_id, day, signature_path, first_name_snapshot, surname_snapshot)
values (tests.id('intern.p1'), private.today_sa() - 3, 'intern/x/p1.png', 'Pro', 'One'),
       (tests.id('intern.p2'), private.today_sa() - 3, 'intern/x/p2.png', 'Pro', 'Two');

select tests.login('manager');
set role authenticated;
select tests.throws($$select public.save_programme(null, 'Gauteng 2026', null, null)$$, 'a manager cannot create programmes', '%super administrator%');
reset role;
select tests.login('super');
set role authenticated;
select tests.throws($$select public.save_programme(null, 'GP', null, null)$$, 'a programme needs a real name', '%at least 3%');
select tests.throws($$select public.save_programme(null, 'Gauteng 2026', '2026-12-01', '2026-01-01')$$, 'end date before start is refused', '%before the start%');
create temp table prog as select (public.save_programme(null, 'Gauteng 2026', '2026-01-12', '2026-12-11')).id as id;
grant select on prog to authenticated;
select tests.throws($$select public.save_programme(null, ' gauteng 2026 ', null, null)$$, 'programme names are unique', '%already a programme%');
select tests.ok(public.set_intern_programme(array[tests.id('intern.p1'), tests.id('intern.p2'), tests.id('fac.sys')], (select id from prog), 'intake') = 2,
  'interns (only) are put in a programme');
reset role;
select tests.login('intern.p1');
set role authenticated;
select tests.ok(tests.count($$select 1 from public.programmes$$) = 0, 'an intern cannot list programmes');
select tests.throws($$select public.set_intern_programme(array[tests.id('intern.p1')], null)$$, 'an intern cannot change their programme', '%super administrator%');
select tests.throws($$update public.profiles set programme_id = null where id = tests.id('intern.p1')$$, 'an intern cannot write their programme directly');
select tests.throws($$select public.delete_programme_records((select id from prog), 'Gauteng 2026', 'finished')$$, 'an intern cannot delete a programme', '%super administrator%');
reset role;
select tests.login('super');
set role authenticated;
select tests.throws($$select public.delete_programme_records((select id from prog), 'Gauteng', 'finished')$$, 'the programme name must be typed exactly', '%Type the programme name%');
select tests.throws($$select public.delete_programme_records((select id from prog), 'Gauteng 2026', 'x')$$, 'deleting a programme needs a reason', '%reason%');
create temp table progdel as select public.delete_programme_records((select id from prog), 'gauteng 2026', 'Programme completed') as r;
reset role;
select tests.ok((select (r ->> 'interns')::int = 2 and (r ->> 'days')::int = 2 and jsonb_array_length(r -> 'paths') = 2 from progdel),
  'deleting a programme reports its interns, days and signature files');
select tests.ok(not exists (select 1 from public.profiles where id in (tests.id('intern.p1'), tests.id('intern.p2')))
                and not exists (select 1 from auth.users where id in (tests.id('intern.p1'), tests.id('intern.p2')))
                and not exists (select 1 from public.intern_days where intern_id in (tests.id('intern.p1'), tests.id('intern.p2'))),
  'the programme''s accounts and attendance are gone');
select tests.ok((select status = 'deleted' and (deleted_summary ->> 'interns')::int = 2 from public.programmes where id = (select id from prog)),
  'the programme stays with counts only');
select tests.ok(exists (select 1 from public.audit_logs where action = 'delete_programme_records' and reason = 'Programme completed'),
  'deleting a programme is audited');
select tests.ok(exists (select 1 from public.profiles where id = tests.id('intern.fix')), 'interns outside the programme are untouched');

\o
\echo 'All access-control tests passed.'
