# Multi-school support

The app is moving from "one school" to "many schools on one deployment" in phases.
The full plan (in plain language) lives in the project's planning doc. This file records what is
in the code and how to apply each database step.

## Phase 1: schools in the database

`supabase/migrations/20261209000000_schools.sql`

- New `public.schools` table. The school using the app today becomes **School #1** (`school_id = 'SCH-1'`).
- Every app table gets a `school_id` column, filled with `SCH-1` for existing rows, with a foreign key to
  `schools` and an index.
- `school_id` **defaults to `SCH-1`**, so the current app (which does not send `school_id`) keeps working
  and its new rows land in School #1. Phase 2 makes the app set `school_id` and removes the defaults.
- `public.users` is the membership table: one row per person per school. Usernames and auth logins are
  unique per school (`users_school_username_key`, `users_school_auth_key`); setting names are unique per
  school (`school_settings_school_name_key`).
- The app code is unchanged in this phase. `src/lib/repositories/schema.ts` does not list `school_id` yet,
  so reads ignore it and writes rely on the default.

### Test locally (never touches Supabase)

```bash
PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres bash scripts/test-schools-migration.sh
```

It builds a throwaway database from the existing migration, adds fake data, applies the change, checks
the backfill, uniqueness rules and that rows written the old way still work, then runs the undo and
checks the original data is byte-for-byte the same.

### Applying to the live database (only with the owner's go-ahead)

1. Back up: copy every app table into a private schema, e.g.
   `create schema backup_YYYYMMDD; create table backup_YYYYMMDD.<table> as table public.<table>;`
   and compare row counts. (That schema is not exposed through the API.)
2. Apply `supabase/migrations/20261209000000_schools.sql`.
3. Run `supabase/checks/schools_backfill_check.sql`: `rows_without_school` must be 0 and
   `rows_in_school_1` must equal `total_rows` for every table.
4. Smoke test the live site: log in, clock in/out, open students, billing and settings.

**Applied to the live database on 2026-12-09** (backup in schema `backup_20261209`, check passed: every row in `SCH-1`).

### Undo

Run `supabase/rollback/20261209000000_schools_down.sql`. It refuses to run if any row belongs to a school
other than `SCH-1`, then drops the new columns, indexes and the `schools` table. Existing data is not
changed.

## Phase 2: the app is school-aware (switch: `MULTI_SCHOOL`)

With `MULTI_SCHOOL` unset or `false` the app behaves exactly as before (one school, School #1).
With `MULTI_SCHOOL=true`:

- **One place does the separation.** `src/lib/repositories/scoped-driver.ts` wraps the storage driver for
  one school: reads return only that school's rows (Supabase filters with `school_id = ...` in the query,
  and the wrapper filters again in memory), new rows are stamped with the school, and an update of another
  school's row is refused as "not found". Rows without a `school_id` count as School #1.
- **Sessions carry a school.** `Actor.school_id` is set in `getSessionState()` from the person's school
  accounts (`public.users` rows for their login). The `sms_school` cookie only picks among schools the
  person really belongs to; it never grants access.
- **Every request uses `services(actor)`**, which hands out that school's repositories. Sign-in and
  password-reset flows use `authServices()`, which looks a login up across schools through
  `src/lib/repositories/directory.ts` (the only cross-school read) and then writes in the person's school.
- **Sign-in:** e-mail always works. A username that exists in two schools for two different people asks
  the person to use their e-mail. A person in several schools gets the school they used last on that
  device, else the first one (a school picker comes in Phase 4).
- **Shared logins are protected.** If a person's login is also used at another school, a school admin
  cannot reset their password or change their e-mail, and deactivating them only blocks this school.
- The Supabase read cache is kept per table and per school.
- `MULTI_SCHOOL=true` is refused with the Google Sheets backend (it has no school column).

Phase 4 (below) adds the school picker and linking an existing login to another school.

Tests: `tests/multi-school.test.ts` (scoped driver, every service kept inside its school, sign-in rules,
shared-login protection, Supabase query filters and cache).

## Phase 3: the database keeps schools apart too (switch: `DATA_AS_USER`)

`supabase/migrations/20261210000000_school_rls.sql` adds row level security rules for every table, plus
guard triggers for what rules cannot express. They apply to a signed-in person's own login
(role `authenticated`); the server's master key is not affected, so applying the migration changes
nothing until `DATA_AS_USER=true`.

A person's login token is also in their browser, so the rules never let it do more than the app's own
screens allow that person:

| Who | Can read | Can write |
|---|---|---|
| Anyone signed out | nothing | nothing |
| Principal / admin | everything at their school | their school's data; only a principal manages principal accounts |
| Teacher | own account, own staff record, own attendance, school settings, their classes' classes/students/student attendance | clock in/out for themselves at the current time (no self-approval unless both GPS checks were verified), their classes' attendance for the last 7 days in their own name, their own "must change password" flag, audit entries in their own name |

Nobody can delete rows or move a row to another school. Helper functions live in the `app_private`
schema, which the Data API does not expose.

With `DATA_AS_USER=true`, `services(actor)` builds that request's repositories on the person's own
request-scoped Supabase client (`supabaseServerClient()`). Sign-in, password reset, the school look-up
at sign-in, staff account creation in Supabase Auth and the keep-alive job keep using the master key.

### Tests

- `scripts/test-school-rls.sh`: 48 checks on a local Postgres that imitates Supabase (roles and
  `auth.uid()`): school separation, every teacher limit, principal-only rules, master key unaffected, undo
  and re-apply.
- `tests/rls-flows.test.ts`: the app's real services (staff creation, settings, classes, students,
  clock-in/out, class attendance, password change, attendance review, billing, payroll) running through
  the rules as each person. Needs a local Postgres:
  `RLS_TEST_PG="postgres://postgres@localhost/postgres?host=/tmp/pg&port=5433" npx vitest run tests/rls-flows.test.ts`

### Going live (only with the owner's go-ahead)

1. Apply `20261210000000_school_rls.sql`. The live app keeps using the master key, so nothing changes yet.
   Run Supabase's security advisor.
2. Set `DATA_AS_USER=true` in Vercel (Production) and redeploy. Sign in as a principal and a teacher and
   try clock-in/out, class attendance, students, billing and settings.

Undo: remove `DATA_AS_USER` and redeploy (immediate). Then, if wanted, run
`supabase/rollback/20261210000000_school_rls_down.sql`.

Known small difference with `DATA_AS_USER=true`: on the class attendance sheet a teacher sees "last saved
by" only when they saved it themselves, because teachers cannot read other staff records.

## Phase 4: choosing a school, the owner console, new schools

Everything here only matters with `MULTI_SCHOOL=true`; with it off the app looks as before, except that the
menu now shows the school's name.

- **Schools list.** `public.schools` is read through the directory (`dir.schools()`); it is not one of the
  per-school tables (`SCHOOLS_TABLE` in `schema.ts`, no Google Sheets tab). A school with status `paused` or
  `closed` cannot be signed in to: sign-in and every request skip it. Nothing is deleted.
- **School picker.** Someone with accounts at several (open) schools gets `/choose-school` after signing in, and
  a "Switch school" link in the menu. Choosing only sets the `sms_school` cookie, and only to a school the
  person really belongs to. The menu shows the current school's name.
- **Owner console** (`/admin/owner`), only for logins listed in `PLATFORM_OWNERS`: every school with its
  principal(s) and counts of active staff, students and classes; create a school; pause or reopen a school
  (not the one you are working in, so you can never lock yourself out). It runs on the server key across
  schools (back-office), and every change is written to that school's admin audit log.
- **Creating a school** asks for its name, a short code (unique), and the first principal's name, e-mail,
  username and a temporary password. The school gets its own settings (named after the school), a principal
  staff record and login. If the e-mail already has a login at another school, that login is added to the new
  school and keeps its password (no temporary password needed); otherwise a new login is made and must change
  its password at first sign-in. The principal then sees a "Get your school started" checklist on the overview
  (location for clock-in, bank account for VietQR, classes, staff, students) until it is done.
- **Adding someone who already works at another school.** When a school adds a staff member whose e-mail
  already has a login at another school, that login is linked instead of refused; they sign in with their
  existing password. The shared-login protections from Phase 2 still apply.

Tests: `tests/owner-console.test.ts` (owner-only access, creating a school and its principal, nothing leaking
into School #1, duplicate codes, linking an existing login, pausing and reopening, a person in two schools
when one is paused, a school linking an existing login).

### Going live (only with the owner's go-ahead)

No database change is needed (the schools table exists since Phase 1).

1. Set `PLATFORM_OWNERS` (the owner's login e-mail) and `MULTI_SCHOOL=true` in Vercel (Production), redeploy.
2. Sign in as the owner: the menu shows "Schools". Check that School #1 looks as before, then create a test
   school, sign in as its principal, and pause it again when done.

Undo: remove `MULTI_SCHOOL` (and `PLATFORM_OWNERS`) and redeploy; the app returns to one school. Schools that
were created stay in the database but nobody can reach them until the switch is back on.
