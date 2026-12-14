# Database (Supabase)

The TCM attendance database is defined entirely by the SQL files in
`migrations/`, applied in filename order. Do not change tables in the
Supabase dashboard; add a new migration instead.

| File | What it does |
| --- | --- |
| `20261213160000_archive_legacy_checkin.sql` | Moves the old code-based check-in tables (a few test rows) into a `legacy` schema the API cannot reach |
| `20261213160100_core_schema.sql` | Tables for people, roles, classes, registers, attendance, location checks, corrections, audit log, settings |
| `20261213160200_access_helpers_and_rls.sql` | Role checks and Row Level Security: who can read what |
| `20261213160300_attendance_functions.sql` | Every write: signing, opening/closing registers, corrections, admin actions |
| `20261213160400_signatures_storage_realtime_seed.sql` | Private signature bucket, live updates, the two classes and the settings row |
| `20261213180000_deactivation_and_stale_registers.sql` | Deactivated or pending accounts lose staff powers; a register can only be signed on its own day, and a forgotten one is closed when the next is opened or by the nightly 23:59 job (pg_cron) |
| `20261213190000_class_code_and_privacy.sql` | 4-digit classroom code per register (changes every 10 minutes, 10 wrong tries lock a student until unlocked); location optional via `require_location`; privacy policy acceptance |
| `20261213200000_admin_password_reset.sql` | Super admin gives a student or non-admin staff member a temporary password (no email needed); they must choose their own at next sign-in |
| `20261213210000_admin_delete_student.sql` | Super admin permanently deletes a student account and its attendance (test accounts, POPIA erasure requests) |
| `20261214180000_delete_registers_and_entries.sql` | Super admin deletes a register or a single attendance record captured by mistake (soft delete: hidden everywhere, listed under Deleted items, restorable, audited) |
| `20261214190000_storage_usage.sql` | Storage meter: how much of the free plan's file storage (signature images) and database the app uses; super admin and manager only |
| `20261214220000_intern_roster.sql` | Intern roster: `intern_roster` (name, MAN number, TCM email(s), region, active/resigned; no ID or phone numbers), `import_intern_roster` (super admin), sign-up auto-approval when email and MAN number are on the roster |
| `20261214210000_interns.sql` | Workplace interns: `regions`, intern fields on `profiles` (region, location, department, mentor name), `intern_days` (one signature a day), `sign_intern_day`, `update_intern_details`, intern signature storage rules; deleting an account also removes intern days |

## Rules the database enforces

- Students can only sign the open register of their own class, once, inside
  the office geofence, with their own uploaded signature. The signing time is
  the database's clock, never the phone's.
- Facilitators only see and run their assigned classes. The Manager can read
  everything but change nothing. Only the Super Administrator changes
  people, roles, classes and settings.
- Staff powers need an active account. Deactivating a staff member removes
  their access straight away, even with a session that is still signed in.
- A register can only be signed on the day it was opened (South African
  time). Every register still open at 23:59 is closed automatically, and
  students who did not sign are marked absent. The super admin can close
  any class's register at any time from the Live register page.
- Students must type the classroom code shown in the room. The code comes
  from a secret the API cannot read, and only the class's staff can fetch it.
  The current and the previous code are accepted.
- Location is recorded whenever the device shares it, but only enforced when
  `require_location` is on (off by default, so students can sign from a PC).
- Nobody can sign before accepting the privacy policy.
- Interns must have a @tcmacademy.co.za or @tcm.co.za email, a region,
  location, department and a manager or mentor given by name (no digits, so
  never a MAN number). They sign once per South African day, with their own
  signature uploaded to `intern/{date}/{their id}.png`; the day keeps their
  details as they were when signed. Only they, the manager and the super
  admin can see their days and signatures; facilitators can't see interns.
- An intern whose email and MAN number are both on the imported roster is
  approved at sign-up, in the roster's region. Importing approves waiting
  interns who match and deactivates people listed as resigned (their
  records stay). Only the super admin imports; the manager can read it.
- Staff powers need two-step sign-in (authenticator app) while
  `require_staff_mfa` is on.
- Accounts are normally deactivated, and history is protected by foreign
  keys. Only the Super Administrator can delete: a student account
  (permanent), or a register or attendance record (soft delete, hidden by
  Row Level Security and restorable). Privileged actions are written to
  `audit_logs`.

## First-time setup

1. Sign up (or invite) the super administrator's account in Supabase Auth.
2. In the SQL editor, run once:
   `select private.bootstrap_super_admin('their@email');`
3. In the app, as super admin: measure the office on site and set the
   coordinates and radius, grant roles, and assign facilitators to classes.

## Tests

`tests/access_control.sql` runs 199 checks as real database roles (anon,
each student, each facilitator, manager, super admin). On plain PostgreSQL:

```sh
psql "$DB_URL" -f tests/local_stub.sql      # only on a throwaway, non-Supabase database
for f in migrations/*.sql; do psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$f"; done
psql "$DB_URL" -v ON_ERROR_STOP=1 -f tests/access_control.sql
```

GitHub Actions runs the same steps on every pull request that touches
`supabase/`. Never run the tests against the live project: they create users.
