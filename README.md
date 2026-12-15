# TCM Digital Classroom Attendance

A phone-first attendance register for TCM's System Support and Technical
Support classes. Students sign the open register with a finger-drawn
signature from inside the office; facilitators watch the register fill in
live; the manager and super administrator see everything and export
PDF/Excel registers with the real signatures.

Workplace interns anywhere in the country use the same app: they sign up
with a TCM email, their region, location, department and manager or
mentor's name, and mark themselves present once a day from any phone or PC
(no classroom code, no location). A weekday without a signature counts as
absent.

| Part | Technology |
| --- | --- |
| Web app | Next.js 16 (App Router, TypeScript, Tailwind) |
| Hosting | Cloudflare Workers Free, via the OpenNext adapter |
| Database, sign-in, files, live updates | Supabase Free (project "Student Register 2.0") |

All security rules live in the database (see [`supabase/README.md`](supabase/README.md)):
the browser only ever uses the public publishable key, and every write goes
through a database function that checks who is calling.

## Screens

| Who | Where | What |
| --- | --- | --- |
| Everyone | `/login`, `/signup`, `/forgot-password`, `/privacy` | Accounts with email verification; privacy policy everyone must accept (`/privacy/accept`) |
| Student | `/student` | Register status, classroom code, signature pad (phone or PC), confirmation, own history |
| Intern | `/intern` | Mark me present for today (declaration and signature), last 30 days as Present or Absent; work details on `/profile` |
| Staff | `/mfa` | Two-step sign-in with an authenticator app (required for staff) |
| Facilitator, super admin | `/staff` | Open/close the register, classroom code (projector view), live roster, corrections, unlock after wrong codes |
| All staff | `/staff/history` | Past registers, search, PDF and Excel export, and the daily backup (every register of one day, plus the intern register by region for the manager and super admin) |
| Manager (read-only), super admin | `/admin` | Approve students, assign classes; Interns tab (approve, edit, filter by region or programme, history, import the intake sheet as the roster, group interns into programmes and delete a completed programme after its final export); Intern reports (day, week and month by region, location, department or mentor, 3+ absences a month flagged, weekly register and monthly Excel per region or national, PDF register with signatures like the class register; super admin can mark a missed intern day present with a reason, or undo it); add or deactivate staff and admins, geofence settings, storage meter, audit log |

## Run it locally

```sh
cp .env.example .env.local   # fill in the URL and publishable key
npm install
npm run dev                  # http://localhost:3000
```

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Deploy to Cloudflare (free)

1. `npx wrangler login` (once).
2. `npm run cf:deploy`. The Worker is called `register-tool` (it must match the Worker name in Cloudflare); the two public
   Supabase values are in `wrangler.jsonc`.
3. In Supabase > Authentication > URL Configuration, set the Site URL to the
   Worker's address and add `https://<that address>/auth/confirm` to the
   redirect URLs, so email links come back to the app.

## Email

TCM sends no email for now (decided 13 Dec 2026): in Supabase,
Authentication → Sign In / Providers → Email, **Confirm email** is off, so
students are signed in as soon as they create an account and the super
admin's approval is the check. Password-reset emails only reach addresses
Supabase's built-in mailer allows, so students who forget their password
ask the super admin, who presses **Reset password** for them in Admin
(Students → Edit, or the Staff tab) and gives them the temporary password.
To turn email on later, add a verified domain in Resend, set it as custom
SMTP in Supabase, and switch **Confirm email** back on.

## First-time setup

1. Create your own account at `/signup` and confirm the email.
2. In the Supabase SQL editor run once:
   `select private.bootstrap_super_admin('you@example.com');`
3. Sign in, set up two-step sign-in, then in **Admin**:
   set the office location (stand in the classroom and press
   "Use this device's current location"), give Miriam and the System Support
   facilitator the facilitator role and their class, give Zamani the manager
   role, then approve students and assign their classes as they sign up.
4. Before launch, fill in the Information Officer's name and email in
   `lib/privacy.ts` and have TCM check the policy text. Changing
   `PRIVACY_VERSION` there makes everyone accept the policy again.

## Free-plan housekeeping

- Supabase keeps no backups on the free plan. The super admin downloads each
  day's registers (History > Daily backup, PDF with signatures and Excel; all groups, one class or one intern region) and
  keeps the files as TCM's backup. Admin and History show a reminder when the
  previous working day's backup (or, from 15:00, today's) hasn't been downloaded.
- When a programme (one intake of interns) is completed, the super admin opens
  Admin > Interns > Programmes, downloads its final Excel export and deletes the
  whole programme: the interns' accounts, attendance days and signature files go
  for good, and only the counts stay in the audit log. A programme that ended
  more than 30 days ago is highlighted as a reminder.
- Supabase pauses a free project after 7 days without activity (for example
  over the December shutdown). The "Keep database awake" GitHub workflow reads
  the region list every Monday and Thursday to prevent that. GitHub turns off
  scheduled workflows in a repo with no commits for 60 days; re-enable it under
  Actions if that happens. A paused project is restored from the Supabase
  dashboard; no data is lost.
- Admin > Settings shows how much of the free file storage (1 GB) and database
  (500 MB) is used, and turns red at 80%. Signatures are saved as small PNGs
  (about 5 KB each), so 1 GB holds well over 100,000 of them.
- The old static check-in app is kept in `legacy-static/` for reference only.
